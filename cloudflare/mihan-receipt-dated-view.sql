CREATE VIEW IF NOT EXISTS mihan_receipt_review_dated AS
SELECT row_id, receipt_key || ':' || replace(document_date,'/','') || ':' || hex(counterparty) AS receipt_key,
 receipt_key AS legacy_receipt_key, document_no,document_date,product_code,item_name,counterparty,
 json_set(payload,'$.receipt_key',receipt_key || ':' || replace(document_date,'/','') || ':' || hex(counterparty)) AS payload
FROM mihan_receipt_review_source;