import type { drive_v3 } from "googleapis";

// 使うのは files.get / files.update だけ
export type DriveFilesClient = { files: Pick<drive_v3.Resource$Files, "get" | "update"> };

// Google連携の権限が足りない（「フォルダを移す」の権限が付く前の連携のまま）
export class DriveScopeError extends Error {}

const MAX_DEPTH = 30;
// 場所を確かめるとき、一度に送る件数
const CHECK_CHUNK_SIZE = 10;

function parseGoogleError(err: unknown): { status: number; reason: string; message: string } {
  const e = err as {
    status?: number;
    code?: number | string;
    message?: string;
    response?: { status?: number; data?: { error?: { message?: string; errors?: { reason?: string }[]; details?: { reason?: string }[] } } };
  };
  const detail = e.response?.data?.error;
  return {
    status: Number(e.response?.status ?? e.status ?? e.code) || 0,
    reason: [detail?.errors?.[0]?.reason, detail?.details?.[0]?.reason].filter(Boolean).join(","),
    message: detail?.message || e.message || String(err),
  };
}

// Googleのエラーを、画面に出せる日本語にする
export function toDriveError(err: unknown): Error {
  const { status, reason, message } = parseGoogleError(err);
  if (status === 401) return new DriveScopeError("Google連携の期限が切れています");
  if (status === 403 && /insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT|appNotAuthorizedToFile/.test(reason)) {
    return new DriveScopeError("Google連携にファイルを移す権限がありません");
  }
  if (status === 403) return new Error(`ドライブ側で移動が許可されていません（${message}）`);
  if (status === 404) return new Error("ファイルまたはフォルダが見つかりません");
  return new Error(message);
}

/**
 * フォルダ自身と、その上のフォルダのIDをすべて返す（連携フォルダの中かどうかの判定用）
 * 上のフォルダを見る権限がない場合は、見えるところまで返す
 */
export async function getFolderLineage(drive: DriveFilesClient, folderId: string): Promise<string[]> {
  const lineage: string[] = [];
  let current: string | undefined = folderId;

  while (current && lineage.length < MAX_DEPTH) {
    let file: drive_v3.Schema$File;
    try {
      const res = await drive.files.get({ fileId: current, fields: "id, mimeType, parents", supportsAllDrives: true });
      file = res.data as drive_v3.Schema$File;
    } catch (err) {
      // 移動先そのものが見えない場合はエラー、上のフォルダが見えないだけなら打ち切る
      if (lineage.length === 0) throw toDriveError(err);
      break;
    }
    if (lineage.length === 0 && file.mimeType !== "application/vnd.google-apps.folder") {
      throw new Error("移動先がフォルダではありません");
    }
    if (lineage.includes(file.id!)) break;
    lineage.push(file.id!);
    current = file.parents?.[0];
  }

  return lineage;
}

/**
 * ファイルを元のフォルダから外し、移動先のフォルダに入れる（ファイルIDは変わらない）
 * 移動先にだけ入っていることを確認できなければエラーにする
 */
export async function moveDriveFile(drive: DriveFilesClient, fileId: string, destinationId: string): Promise<void> {
  try {
    const before = await drive.files.get({ fileId, fields: "parents", supportsAllDrives: true });
    const parents = (before.data as drive_v3.Schema$File).parents || [];
    if (parents.length === 1 && parents[0] === destinationId) return;

    const oldParents = parents.filter((p) => p !== destinationId);
    // 元のフォルダが分からないまま進めると、元から消えずに両方に残るおそれがある
    if (oldParents.length === 0) throw new Error("元のフォルダを確認できないため移せません");

    const after = await drive.files.update({
      fileId,
      addParents: destinationId,
      removeParents: oldParents.join(","),
      fields: "id, parents",
      supportsAllDrives: true,
    });
    const newParents = (after.data as drive_v3.Schema$File).parents || [];
    if (!newParents.includes(destinationId) || newParents.some((p) => oldParents.includes(p))) {
      throw new Error("移動の結果を確認できませんでした。ドライブを確認してください");
    }
  } catch (err) {
    if (err instanceof Error && !("response" in err) && !("status" in err) && !("code" in err)) throw err;
    throw toDriveError(err);
  }
}

/**
 * ファイルが今、同期したフォルダのどれかに本当に入っているか
 * ドライブのフォルダ一覧は、移した直後は古いままのことがあるので、ファイル自体を見て確かめる
 * 確かめられないときは unknown（呼び出し側は、消さない・そのまま扱う）
 */
export async function findCurrentFolder(
  drive: DriveFilesClient,
  fileId: string,
  folders: Map<string, string>
): Promise<{ status: "inside"; folderName: string } | { status: "outside" | "unknown" }> {
  // マイドライブ全体（"root"）を連携している場合は、実際のIDと比べられない
  if (folders.has("root")) return { status: "unknown" };
  try {
    const res = await drive.files.get({ fileId, fields: "parents, trashed", supportsAllDrives: true });
    const file = res.data as drive_v3.Schema$File;
    if (file.trashed) return { status: "outside" };
    if (!file.parents || file.parents.length === 0) return { status: "unknown" };
    const parent = file.parents.find((p) => folders.has(p));
    return parent ? { status: "inside", folderName: folders.get(parent)! } : { status: "outside" };
  } catch {
    return { status: "unknown" };
  }
}

/**
 * 表とドライブの一覧が食い違う行について、本当の場所を確かめて直す内容を返す
 * 対象: 一覧にない行（消す前の確認）と、フォルダ名が一覧と違う行
 * - 同期したフォルダの外に出ていれば removedIds（表から消す）
 * - 中にあってフォルダ名が違えば renames（フォルダ名を直す。元のフォルダに戻した場合など）
 * - 確かめられなければ、一覧にない行は消し（ファイルが削除された場合）、一覧にある行はそのままにする
 */
export async function planFolderFixes(
  drive: DriveFilesClient,
  rows: { id: string; drive_file_id: string; source_folder: string | null }[],
  listed: Map<string, { sourceFolder: string }>,
  folders: Map<string, string>
): Promise<{ removedIds: string[]; renames: { id: string; folderName: string }[] }> {
  const mismatched = rows.filter((row) => {
    const file = listed.get(row.drive_file_id);
    return !file || file.sourceFolder !== row.source_folder;
  });

  const removedIds: string[] = [];
  const renames: { id: string; folderName: string }[] = [];
  for (let i = 0; i < mismatched.length; i += CHECK_CHUNK_SIZE) {
    await Promise.all(
      mismatched.slice(i, i + CHECK_CHUNK_SIZE).map(async (row) => {
        const current = await findCurrentFolder(drive, row.drive_file_id, folders);
        const goneFromList = !listed.has(row.drive_file_id);
        if (current.status === "outside" || (current.status === "unknown" && goneFromList)) removedIds.push(row.id);
        else if (current.status === "inside" && current.folderName !== row.source_folder) {
          renames.push({ id: row.id, folderName: current.folderName });
        }
      })
    );
  }
  return { removedIds, renames };
}

/**
 * 移したあと、一覧のどの月に入れるか
 * - 移動先が同じ月の連携フォルダの中なら、今の月のまま
 * - 別の月の連携フォルダの中なら、その月（複数あれば新しい月）
 * - どの連携フォルダにも入っていなければ、今の月のまま
 */
export function chooseMonth(currentMonth: string, linkedMonths: string[]): string {
  if (linkedMonths.length === 0 || linkedMonths.includes(currentMonth)) return currentMonth;
  return [...linkedMonths].sort().at(-1)!;
}
