-- v9: HighTore事業の支払い請求書に「申請」（未申請 / 申請済み）を追加
-- Supabase SQL Editor で実行してください（すでにある請求書は、すべて「未申請」になります）

ALTER TABLE hightore_payment_invoices
  ADD COLUMN IF NOT EXISTS application_status TEXT NOT NULL DEFAULT 'not_applied'
  CHECK (application_status IN ('not_applied', 'applied'));
