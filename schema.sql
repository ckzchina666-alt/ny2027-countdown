CREATE TABLE IF NOT EXISTS danmaku (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  ip_hash TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_danmaku_created ON danmaku(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_danmaku_ip_time ON danmaku(ip_hash, created_at DESC);
