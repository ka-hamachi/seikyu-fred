import type { drive_v3 } from "googleapis";

// 使うのは files.get / files.update だけ
export type DriveFilesClient = { files: Pick<drive_v3.Resource$Files, "get" | "update"> };

// Google連携の権限が足りない（「フォルダを移す」の権限が付く前の連携のまま）
export class DriveScopeError extends Error {}

const MAX_DEPTH = 30;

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
 * 移したあと、一覧のどの月に入れるか
 * - 移動先が同じ月の連携フォルダの中なら、今の月のまま
 * - 別の月の連携フォルダの中なら、その月（複数あれば新しい月）
 * - どの連携フォルダにも入っていなければ、今の月のまま
 */
export function chooseMonth(currentMonth: string, linkedMonths: string[]): string {
  if (linkedMonths.length === 0 || linkedMonths.includes(currentMonth)) return currentMonth;
  return [...linkedMonths].sort().at(-1)!;
}
