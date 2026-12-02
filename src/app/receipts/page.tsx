"use client";

import { useEffect, useState, useCallback } from "react";
import { useSession } from "next-auth/react";
import type { Receipt } from "@/types";
import { formatCurrency, getCurrentMonth, generateMonthOptions } from "@/lib/utils";
import LinkedFolders from "@/components/LinkedFolders";
import ReceiptModal from "@/components/ReceiptModal";
import SortableHeader from "@/components/SortableHeader";
import { useMoveToFolder } from "@/components/useMoveToFolder";

export default function ReceiptsPage() {
  const { data: session } = useSession();
  const accessToken = (session as unknown as Record<string, string>)?.accessToken || null;

  const [allReceipts, setAllReceipts] = useState<Receipt[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonth());
  const [sortKey, setSortKey] = useState("");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkActing, setBulkActing] = useState(false);
  const monthOptions = generateMonthOptions();

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir(sortDir === "asc" ? "desc" : "asc");
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  };

  const fetchReceipts = useCallback(() => {
    fetch(`/api/receipts?month=${selectedMonth}`)
      .then((res) => res.json())
      .then((data) => {
        // エラー時（テーブル未作成など）は配列でない値が返るので空として扱う
        setAllReceipts(Array.isArray(data) ? data : []);
        setLoadError(Array.isArray(data) ? null : data?.error || "読み込みに失敗しました");
        setLoading(false);
      });
  }, [selectedMonth]);

  useEffect(() => {
    fetchReceipts();
  }, [fetchReceipts]);

  const handleAdd = async (data: { productName: string; amount: number; issueDate: string; memo: string }) => {
    const res = await fetch("/api/receipts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      alert(`追加できませんでした: ${(await res.json()).error}`);
      return;
    }
    setModalOpen(false);
    fetchReceipts();
  };

  const handleCommentChange = async (id: string, memo: string) => {
    await fetch("/api/receipts", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, memo }),
    });
    setAllReceipts((prev) => prev.map((r) => r.id === id ? { ...r, memo } : r));
  };

  const handleDelete = async (id: string) => {
    if (!confirm("この領収書を削除しますか？")) return;
    await fetch(`/api/receipts?id=${id}`, { method: "DELETE" });
    fetchReceipts();
  };

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    if (!confirm(`${selectedIds.size}件の領収書を削除しますか？`)) return;
    setBulkActing(true);
    await fetch(`/api/receipts?ids=${Array.from(selectedIds).join(",")}`, { method: "DELETE" });
    setSelectedIds(new Set());
    setBulkActing(false);
    fetchReceipts();
  };

  const { moving, clearMoveMessage, moveButton, moveMessage, movePicker } = useMoveToFolder({
    type: "receipt",
    accessToken,
    selectedIds,
    onMoved: () => setSelectedIds(new Set()),
    onFinished: fetchReceipts,
  });

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // 月を素早く切り替えて前の月の結果が後から届いても、別の月の領収書を表示しない
  const receipts = allReceipts.filter((r) => r.issueDate.startsWith(selectedMonth));
  if (sortKey) {
    receipts.sort((a, b) => {
      let cmp = 0;
      if (sortKey === "productName") cmp = a.productName.localeCompare(b.productName, "ja");
      else if (sortKey === "amount") cmp = a.amount - b.amount;
      else if (sortKey === "sourceFolder") cmp = (a.sourceFolder || "").localeCompare(b.sourceFolder || "", "ja");
      return sortDir === "desc" ? -cmp : cmp;
    });
  }
  const totalAmount = receipts.reduce((sum, r) => sum + r.amount, 0);

  const toggleSelectAll = () => {
    if (selectedIds.size === receipts.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(receipts.map((r) => r.id)));
    }
  };

  // 当月を見ているときは今日、それ以外の月ではその月の1日を初期値にする（見ている月に追加されるように）
  const now = new Date();
  const initialDate = selectedMonth === getCurrentMonth()
    ? `${selectedMonth}-${String(now.getDate()).padStart(2, "0")}`
    : `${selectedMonth}-01`;

  return (
    <div className="p-4 md:p-8 max-w-6xl">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-gray-800">領収書</h1>
          <p className="text-sm text-gray-400 mt-1">
            合計 {formatCurrency(totalAmount)} / {receipts.length}件
          </p>
        </div>
        <div className="flex items-center gap-2 md:gap-3 flex-wrap">
          {selectedIds.size > 0 && (
            <>
              {moveButton}
              <button
                onClick={handleBulkDelete}
                disabled={bulkActing || moving}
                className="px-3 md:px-4 py-2 md:py-2.5 bg-red-500 text-white rounded-xl text-xs md:text-sm font-medium hover:bg-red-600 transition-colors shadow-sm disabled:opacity-50"
              >
                {selectedIds.size}件を削除
              </button>
            </>
          )}
          <select
            value={selectedMonth}
            onChange={(e) => {
              setLoading(true);
              setSelectedIds(new Set());
              clearMoveMessage();
              setSelectedMonth(e.target.value);
            }}
            className="px-4 py-2.5 bg-white border border-gray-200 rounded-xl text-sm font-medium text-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-200 transition-all cursor-pointer"
          >
            {monthOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
          <button
            onClick={() => setModalOpen(true)}
            className="px-5 py-2.5 bg-blue-600 text-white rounded-xl text-sm font-medium hover:bg-blue-700 transition-colors shadow-sm"
          >
            + 新規作成
          </button>
        </div>
      </div>

      {/* Linked Folders */}
      <LinkedFolders
        type="receipt"
        month={selectedMonth}
        accessToken={accessToken}
        onSync={fetchReceipts}
      />

      {moveMessage}

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <div className="text-gray-400 text-sm">読み込み中...</div>
        </div>
      ) : loadError ? (
        <div className="bg-white rounded-2xl p-8 shadow-sm border border-gray-100 text-center">
          <p className="text-red-500 text-sm">読み込みエラー: {loadError}</p>
        </div>
      ) : receipts.length === 0 ? (
        <div className="bg-white rounded-2xl p-16 shadow-sm border border-gray-100 text-center">
          <p className="text-gray-400 text-sm">領収書がありません</p>
          <p className="text-gray-300 text-xs mt-1">「+ 新規作成」またはフォルダ連携で追加</p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-x-auto">
          <table className="w-full min-w-[800px]">
            <thead>
              <tr className="border-b border-gray-100">
                <th className="px-6 py-4 w-10">
                  <input
                    type="checkbox"
                    checked={selectedIds.size === receipts.length}
                    onChange={toggleSelectAll}
                    className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                  />
                </th>
                <SortableHeader label="商品名" sortKey="productName" currentSort={sortKey} currentDir={sortDir} onSort={handleSort} />
                <SortableHeader label="金額" sortKey="amount" currentSort={sortKey} currentDir={sortDir} onSort={handleSort} align="right" />
                <SortableHeader label="フォルダ" sortKey="sourceFolder" currentSort={sortKey} currentDir={sortDir} onSort={handleSort} />
                <th className="text-left text-xs font-medium text-gray-400 px-6 py-4">コメント</th>
                <th className="text-right text-xs font-medium text-gray-400 px-6 py-4"></th>
              </tr>
            </thead>
            <tbody>
              {receipts.map((r) => (
                <tr key={r.id} className={`border-b border-gray-50 hover:bg-gray-50/50 transition-colors ${selectedIds.has(r.id) ? "bg-blue-50/50" : ""}`}>
                  <td className="px-6 py-4">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(r.id)}
                      onChange={() => toggleSelect(r.id)}
                      className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                    />
                  </td>
                  <td className="px-6 py-4">
                    {r.driveFileId ? (
                      <a href={`https://drive.google.com/file/d/${r.driveFileId}/view`} target="_blank" rel="noopener noreferrer" className="text-sm font-medium text-blue-600 hover:text-blue-800 hover:underline">{r.productName}</a>
                    ) : (
                      <div className="text-sm font-medium text-gray-800">{r.productName}</div>
                    )}
                    {r.pdfFileName && <div className="text-xs text-gray-400 mt-0.5">{r.pdfFileName}</div>}
                  </td>
                  <td className="px-6 py-4 text-right text-sm font-semibold text-gray-800 whitespace-nowrap">{formatCurrency(r.amount)}</td>
                  <td className="px-6 py-4 text-sm text-gray-500">{r.sourceFolder || "-"}</td>
                  <td className="px-6 py-4">
                    <input
                      type="text"
                      defaultValue={r.memo || ""}
                      onBlur={(e) => {
                        if (e.target.value !== (r.memo || "")) handleCommentChange(r.id, e.target.value);
                      }}
                      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                      placeholder="..."
                      className="w-full text-xs text-gray-600 bg-transparent border-b border-transparent hover:border-gray-200 focus:border-blue-400 focus:outline-none py-1 transition-colors"
                    />
                  </td>
                  <td className="px-6 py-4 text-right">
                    <button onClick={() => handleDelete(r.id)} className="text-gray-300 hover:text-red-400 transition-colors">
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {movePicker}

      {modalOpen && <ReceiptModal initialDate={initialDate} onClose={() => setModalOpen(false)} onSubmit={handleAdd} />}
    </div>
  );
}
