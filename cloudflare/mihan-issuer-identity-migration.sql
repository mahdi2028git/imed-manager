ALTER TABLE mihan_supplier_invoice_links ADD COLUMN issuer_name TEXT NOT NULL DEFAULT '';
ALTER TABLE mihan_supplier_invoice_links ADD COLUMN issuer_mapping_reason TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX IF NOT EXISTS mihan_issuer_invoice_matched ON mihan_supplier_invoice_links(issuer_name,original_invoice_no) WHERE status='matched' AND issuer_name<>'';