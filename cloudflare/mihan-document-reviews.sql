-- Private ledger. Do not edit source stock, invoices or official IMED status.
CREATE TABLE IF NOT EXISTS mihan_document_reviews (
 document_key TEXT PRIMARY KEY,
 direction TEXT NOT NULL CHECK(direction IN ('inbound','outbound')),
 document_no TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pending','confirmed')),
 evidence TEXT NOT NULL,
 reviewer_id INTEGER NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS mihan_document_review_claims (
 claim_key TEXT PRIMARY KEY,
 document_key TEXT NOT NULL REFERENCES mihan_document_reviews(document_key),
 invoice_key TEXT,
 source_row_id TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS mihan_document_review_invoice ON mihan_document_review_claims(invoice_key);
