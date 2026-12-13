CREATE TABLE IF NOT EXISTS mihan_push_devices (
 endpoint TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 last_status INTEGER,last_attempt TEXT
);
CREATE TABLE IF NOT EXISTS mihan_push_deliveries (
 endpoint TEXT NOT NULL REFERENCES mihan_push_devices(endpoint) ON DELETE CASCADE,
 document_no TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','sending','sent')),
 attempts INTEGER NOT NULL DEFAULT 0, attempted_at TEXT, claim TEXT,
 PRIMARY KEY(endpoint,document_no)
);