CREATE TABLE IF NOT EXISTS mihan_receipt_suppliers (name_key TEXT PRIMARY KEY, supplier_code TEXT NOT NULL UNIQUE, supplier_name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS mihan_supplier_invoice_links (
 imed_document_no TEXT PRIMARY KEY,
 supplier_code TEXT NOT NULL,
 supplier_name TEXT NOT NULL,
 original_invoice_no TEXT NOT NULL,
 receipt_keys TEXT NOT NULL DEFAULT '[]',
 status TEXT NOT NULL CHECK(status IN ('pending','matched','duplicate')),
 previous_imed_no TEXT,
 reviewer_id INTEGER NOT NULL,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS mihan_supplier_invoice_matched ON mihan_supplier_invoice_links(supplier_code,original_invoice_no) WHERE status='matched';
CREATE INDEX IF NOT EXISTS mihan_supplier_invoice_search ON mihan_supplier_invoice_links(supplier_code,original_invoice_no);