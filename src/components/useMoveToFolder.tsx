"use client";

import { useState } from "react";
import type { LinkedFolderType } from "@/types";
import DriveImportModal from "./DriveImportModal";

interface UseMoveToFolderOptions {
  type: LinkedFolderType;
  accessToken: string | null;
  selectedIds: Set<string>;
  onMoved: () => void; // 1件以上移せたとき
  onFinished: () => void; // 成功・失敗にかかわらず、処理が終わったとき
}

/**
 * 選んだ書類のファイルを、Googleドライブ上で別のフォルダに移す（領収書・支払い請求書で共通）
 * moveButton はチェックがあるときに、moveMessage と movePicker は画面のどこかに置く
 */
export function useMoveToFolder({ type, accessToken, selectedIds, onMoved, onFinished }: UseMoveToFolderOptions) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [moving, setMoving] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  const handleMove = async (folderId: string, folderName: string, folderPath: string) => {
    const ids = Array.from(selectedIds);
    if (!accessToken || ids.length === 0) return;
    if (!confirm(
      `${ids.length}件を「${folderPath}」に移しますか？\n` +
      "Googleドライブでも、元のフォルダからなくなります。\n" +
      "連携していないフォルダに移すと、この一覧からも消えます。"
    )) return;

    setMoving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/drive/move", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-google-token": accessToken },
        body: JSON.stringify({ type, ids, folderId, folderName }),
      });
      const data = await res.json();

      if (data.error && !data.needsReconnect) {
        setMessage({ text: `移せませんでした: ${data.error}`, isError: true });
      } else {
        const failed: { name: string; reason: string }[] = data.failed || [];
        const parts: string[] = [];
        if (data.moved > 0) parts.push(`${data.moved}件を「${folderName}」に移しました`);
        if (data.removedFromList) parts.push("連携フォルダの外なので、この一覧からは消えました");
        if (data.otherMonths?.length > 0) parts.push(`移した先の月（${data.otherMonths.join("、")}）に表示されます`);
        if (data.needsReconnect) {
          parts.push("Google連携をいったん解除して、もう一度連携してください");
        } else if (failed.length > 0) {
          parts.push(`${failed.length}件は移せませんでした: ${failed.map((f) => `${f.name}（${f.reason}）`).join("、")}`);
        }
        setMessage({ text: parts.join(" / "), isError: failed.length > 0 || Boolean(data.needsReconnect) });
        if (data.moved > 0) onMoved();
      }
    } catch (err) {
      setMessage({ text: `通信エラー: ${String(err)}（ドライブでは移っている可能性があります）`, isError: true });
    }
    setMoving(false);
    onFinished();
  };

  const handleClick = () => {
    if (!accessToken) {
      setMessage({ text: "フォルダを移すには、先にGoogle連携をしてください", isError: true });
      return;
    }
    setPickerOpen(true);
  };

  return {
    moving,
    clearMoveMessage: () => setMessage(null),
    moveButton: (
      <button
        onClick={handleClick}
        disabled={moving}
        className="px-3 md:px-4 py-2 md:py-2.5 bg-blue-500 text-white rounded-xl text-xs md:text-sm font-medium hover:bg-blue-600 transition-colors shadow-sm disabled:opacity-50"
      >
        {moving ? "移しています..." : "フォルダを移す"}
      </button>
    ),
    moveMessage: message && (
      <div className={`mb-6 px-4 py-3 rounded-xl text-sm ${message.isError ? "bg-red-50 text-red-600" : "bg-blue-50 text-blue-600"}`}>
        {message.text}
      </div>
    ),
    movePicker: (
      <DriveImportModal
        isOpen={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={handleMove}
        accessToken={accessToken}
      />
    ),
  };
}
