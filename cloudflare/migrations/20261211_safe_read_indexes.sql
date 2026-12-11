-- Optional additive indexes for the existing IMED Manager D1 database.
-- Keep the four-level matching data and receiver codes unchanged.
-- Existing PRIMARY KEY(run_id,kind,row_id) on mihan_v10_review_rows is already indexed.
-- Existing PK(stock_id) on mihan_tree_inbound_20261210 is already indexed.
CREATE INDEX IF NOT EXISTS idx_mihan_inbound_distribution_date
  ON mihan_inbound_default_20261210(distribution_date,line_id);
CREATE INDEX IF NOT EXISTS idx_mihan_inbound_document_number
  ON mihan_inbound_default_20261210(json_extract(payload,'$.document_no'))
  WHERE json_valid(payload);
CREATE INDEX IF NOT EXISTS idx_imed_invoice_lines_invoice_id
  ON invoice_lines(invoice_id);
