CREATE TABLE IF NOT EXISTS mihan_receipt_review_source (
 row_id TEXT PRIMARY KEY,
 receipt_key TEXT NOT NULL,
 document_no TEXT NOT NULL,
 document_date TEXT NOT NULL,
 product_code TEXT NOT NULL,
 item_name TEXT NOT NULL,
 counterparty TEXT NOT NULL,
 payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS mihan_receipt_review_source_key ON mihan_receipt_review_source(receipt_key);
CREATE INDEX IF NOT EXISTS mihan_receipt_review_source_no ON mihan_receipt_review_source(document_no);