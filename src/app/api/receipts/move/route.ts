import { NextRequest, NextResponse } from "next/server";
import { google } from "googleapis";
import { supabase } from "@/lib/supabase";
import { DriveScopeError, chooseMonth, getFolderLineage, moveDriveFile } from "@/lib/drive-move";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// ドライブのAPIに一度に送る件数
const CHUNK_SIZE = 5;
// .in() に一度に渡す件数（URLが長くなりすぎるのを避ける）
const ID_BATCH = 100;

/**
 * 選んだ領収書のファイルを、Googleドライブ上で別のフォルダに移す
 * body: { ids, folderId, folderName, allowUnlinked? }
 * 移動先がどの連携フォルダにも入っていない場合は一覧から消すので、
 * allowUnlinked がなければ何も移さずに needsConfirm を返す
 */
export async function POST(req: NextRequest) {
  const accessToken = req.headers.get("x-google-token");
  if (!accessToken) return NextResponse.json({ error: "Google連携してください" }, { status: 401 });

  const { ids, folderId, folderName, allowUnlinked } = await req.json();
  if (!Array.isArray(ids) || ids.length === 0 || !folderId || !folderName) {
    return NextResponse.json({ error: "ids, folderId and folderName required" }, { status: 400 });
  }

  const linksRes = await supabase.from("linked_folders").select("folder_id, month").eq("type", "receipt");
  if (linksRes.error) return NextResponse.json({ error: linksRes.error.message }, { status: 500 });

  const rows: { id: string; product_name: string; drive_file_id: string | null; issue_date: string }[] = [];
  for (let i = 0; i < ids.length; i += ID_BATCH) {
    const { data, error } = await supabase
      .from("receipts")
      .select("id, product_name, drive_file_id, issue_date")
      .in("id", ids.slice(i, i + ID_BATCH));
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    rows.push(...(data || []));
  }

  const auth = new google.auth.OAuth2();
  auth.setCredentials({ access_token: accessToken });
  const drive = google.drive({ version: "v3", auth });

  let lineage: string[];
  try {
    lineage = await getFolderLineage(drive, folderId);
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message, needsReconnect: err instanceof DriveScopeError },
      { status: 400 }
    );
  }

  // マイドライブ直下は "root" で選ばれるので、実際のフォルダIDに置き換える
  const destinationId = lineage[0];
  const linkedMonths = [
    ...new Set((linksRes.data || []).filter((l) => lineage.includes(l.folder_id)).map((l) => l.month as string)),
  ];
  if (linkedMonths.length === 0 && !allowUnlinked) {
    return NextResponse.json({ needsConfirm: true });
  }

  const targets = rows.filter((r) => r.drive_file_id);
  const failed: { name: string; reason: string }[] = rows
    .filter((r) => !r.drive_file_id)
    .map((r) => ({ name: r.product_name, reason: "手動で追加した領収書なので、ドライブにファイルがありません" }));

  const unlinked = linkedMonths.length === 0;
  let moved = 0;
  let needsReconnect = false;
  const otherMonths = new Set<string>();

  for (let i = 0; i < targets.length && !needsReconnect; i += CHUNK_SIZE) {
    await Promise.all(
      targets.slice(i, i + CHUNK_SIZE).map(async (row) => {
        try {
          await moveDriveFile(drive, row.drive_file_id!, destinationId);
        } catch (err) {
          if (err instanceof DriveScopeError) needsReconnect = true;
          failed.push({ name: row.product_name, reason: (err as Error).message });
          return;
        }

        // ドライブで移せたものだけ、一覧に反映する
        // 連携フォルダの外なら一覧から消し、中ならフォルダ名（必要なら月も）を合わせる
        const currentMonth = String(row.issue_date).slice(0, 7);
        const month = chooseMonth(currentMonth, linkedMonths);
        const { error } = unlinked
          ? await supabase.from("receipts").delete().eq("id", row.id)
          : await supabase
              .from("receipts")
              .update({ source_folder: folderName, ...(month !== currentMonth ? { issue_date: `${month}-01` } : {}) })
              .eq("id", row.id);
        if (error) {
          failed.push({ name: row.product_name, reason: `ドライブでは移しましたが、一覧を更新できませんでした（${error.message}）` });
          return;
        }
        moved++;
        if (month !== currentMonth) otherMonths.add(month);
      })
    );
  }

  return NextResponse.json({ moved, failed, needsReconnect, removedFromList: unlinked && moved > 0, otherMonths: [...otherMonths].sort() });
}
