-- IMED official coding reference, source snapshot recovered from private backup.
CREATE TABLE IF NOT EXISTS imed_distribution_types(type_id TEXT PRIMARY KEY,label TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS imed_receiver_coding(receiver_code TEXT PRIMARY KEY,name TEXT NOT NULL,name_key TEXT NOT NULL,nature TEXT,province TEXT,city TEXT,university TEXT,status TEXT,replacement_code TEXT,type_id_candidate TEXT,source_row INTEGER NOT NULL,eligible_reference INTEGER NOT NULL CHECK(eligible_reference IN(0,1)),FOREIGN KEY(type_id_candidate) REFERENCES imed_distribution_types(type_id));
CREATE INDEX IF NOT EXISTS idx_imed_coding_name ON imed_receiver_coding(name_key);
CREATE INDEX IF NOT EXISTS idx_imed_coding_nature_status ON imed_receiver_coding(nature,status);
