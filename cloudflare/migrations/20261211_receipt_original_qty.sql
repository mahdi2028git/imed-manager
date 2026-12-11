-- Additive, source-verified receipt quantity read model for Mihan graph.
-- The «مقدار-اصلی» column in the original Sepidar receipt is imported as
-- «مقدار» in factors_all.xlsx / quantity in MongoDB sepidar_document_lines.
-- This table NEVER replaces actual Sepidar invoices or IMED inventory.
-- Populate only rows verified to be STORE + رسید + positive quantity.
CREATE TABLE IF NOT EXISTS mihan_sepidar_receipt_qty (
  receipt_id TEXT PRIMARY KEY,
  original_qty REAL NOT NULL CHECK(original_qty>0),
  document_no TEXT,
  source_file TEXT,
  source_row INTEGER,
  source TEXT NOT NULL DEFAULT 'STORE' CHECK(source='STORE'),
  quantity_column TEXT NOT NULL DEFAULT 'مقدار اصلی',
  verified_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
