import type { LinkedFolderType } from "@/types";

// 連携フォルダの種別ごとの、取り込み先テーブル
export const TABLE_BY_TYPE: Record<LinkedFolderType, string> = {
  sales: "sales_invoices",
  payment: "payment_invoices",
  hightore_payment: "hightore_payment_invoices",
  receipt: "receipts",
};

// 「フォルダを移す」を使える種別
export const MOVABLE_TYPES: LinkedFolderType[] = ["payment", "hightore_payment", "receipt"];
