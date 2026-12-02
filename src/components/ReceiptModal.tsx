"use client";

import { useState } from "react";

interface ReceiptModalProps {
  initialDate: string;
  onClose: () => void;
  onSubmit: (data: { productName: string; amount: number; issueDate: string; memo: string }) => void;
}

const inputClass =
  "w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-200 focus:border-blue-400 transition-all";

export default function ReceiptModal({ initialDate, onClose, onSubmit }: ReceiptModalProps) {
  const [productName, setProductName] = useState("");
  const [amount, setAmount] = useState("");
  const [issueDate, setIssueDate] = useState(initialDate);
  const [memo, setMemo] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({ productName, amount: Number(amount.replace(/,/g, "")) || 0, issueDate, memo });
  };

  return (
    <div className="fixed inset-0 bg-black/20 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md" onClick={(e) => e.stopPropagation()}>
        <div className="p-6 border-b border-gray-100">
          <h2 className="text-lg font-semibold text-gray-800">領収書を追加</h2>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-600 mb-1.5">商品名</label>
            <input type="text" value={productName} onChange={(e) => setProductName(e.target.value)} required className={inputClass} placeholder="コピー用紙 A4" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-600 mb-1.5">金額</label>
              <input type="text" value={amount} onChange={(e) => setAmount(e.target.value)} required className={inputClass} placeholder="1,000" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-600 mb-1.5">日付</label>
              <input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} required className={inputClass} />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-600 mb-1.5">コメント</label>
            <input type="text" value={memo} onChange={(e) => setMemo(e.target.value)} className={inputClass} placeholder="備考..." />
          </div>
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2.5 border border-gray-200 text-gray-600 rounded-xl text-sm font-medium hover:bg-gray-50 transition-colors"
            >
              キャンセル
            </button>
            <button
              type="submit"
              className="flex-1 px-4 py-2.5 bg-blue-600 text-white rounded-xl text-sm font-medium hover:bg-blue-700 transition-colors shadow-sm"
            >
              保存
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
