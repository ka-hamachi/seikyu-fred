-- v8: 領収書テーブルを追加
-- Supabase SQL Editor で実行してください

CREATE TABLE receipts (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  product_name TEXT NOT NULL DEFAULT '',   -- 頼んだ商品名
  amount INTEGER NOT NULL DEFAULT 0,       -- 金額（税込・円）
  issue_date DATE NOT NULL DEFAULT CURRENT_DATE,
  pdf_file_name TEXT,
  drive_file_id TEXT,
  source_folder TEXT,
  memo TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (drive_file_id, issue_date)       -- 同じ月に同じファイルを二重登録しない
);

CREATE INDEX receipts_issue_date_idx ON receipts (issue_date);

GRANT ALL ON receipts TO anon, authenticated, service_role;

ALTER TABLE receipts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow all access" ON receipts FOR ALL USING (true) WITH CHECK (true);

-- linked_folders.type に 'receipt' を追加
ALTER TABLE linked_folders DROP CONSTRAINT IF EXISTS linked_folders_type_check;
ALTER TABLE linked_folders ADD CONSTRAINT linked_folders_type_check
  CHECK (type IN ('sales', 'payment', 'hightore_payment', 'receipt'));
