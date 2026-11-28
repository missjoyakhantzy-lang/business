-- AirVane Business — D1 schema.
-- The Pages Functions auto-create this on first request (ensureSchema),
-- so running it manually is OPTIONAL. Provided for reference / manual setup:
--   wrangler d1 execute airvane_business --remote --file business/schema.sql

CREATE TABLE IF NOT EXISTS businesses (
  ref         TEXT PRIMARY KEY,
  shop_name   TEXT NOT NULL,
  owner_name  TEXT NOT NULL,
  email       TEXT NOT NULL,
  mobile      TEXT NOT NULL,
  whatsapp    TEXT,
  address     TEXT NOT NULL,
  city        TEXT NOT NULL,
  state       TEXT NOT NULL,
  pin         TEXT NOT NULL,
  category    TEXT NOT NULL,
  description TEXT NOT NULL,
  logo        TEXT,
  status      TEXT NOT NULL DEFAULT 'pending',
  created_at  TEXT NOT NULL,
  decided_at  TEXT,
  ip          TEXT
);

CREATE INDEX IF NOT EXISTS idx_biz_status  ON businesses(status);
CREATE INDEX IF NOT EXISTS idx_biz_created ON businesses(created_at);
CREATE INDEX IF NOT EXISTS idx_biz_ip      ON businesses(ip, created_at);
