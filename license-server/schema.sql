-- Multi-product license CMS schema (Cloudflare D1 / SQLite).
-- Apply locally:  wrangler d1 execute ppmcp-license-db --local  --file schema.sql
-- Apply to prod:  wrangler d1 execute ppmcp-license-db --remote --file schema.sql
-- Idempotent (IF NOT EXISTS) — safe to re-run.

CREATE TABLE IF NOT EXISTS licenses (
  key         TEXT PRIMARY KEY,
  product     TEXT NOT NULL CHECK (product IN ('premiere','ae','all')),
  email       TEXT NOT NULL,
  plan        TEXT NOT NULL DEFAULT 'standard',
  issued_at   TEXT NOT NULL,              -- ISO8601 UTC
  expires_at  TEXT,                        -- ISO8601 UTC, NULL = perpetual
  revoked     INTEGER NOT NULL DEFAULT 0,  -- 0 / 1
  note        TEXT
);
CREATE INDEX IF NOT EXISTS idx_lic_email   ON licenses(email);
CREATE INDEX IF NOT EXISTS idx_lic_product ON licenses(product);
CREATE INDEX IF NOT EXISTS idx_lic_issued  ON licenses(issued_at);

-- One row per (key, machine) — bounded by device count, not request count.
-- Lets the CMS spot key-sharing (many machines on one key) without an
-- append-only log that would blow the D1 free-tier write budget.
CREATE TABLE IF NOT EXISTS devices (
  key         TEXT NOT NULL,
  machine_id  TEXT NOT NULL,
  product     TEXT,
  first_seen  TEXT NOT NULL,
  last_seen   TEXT NOT NULL,
  hits        INTEGER NOT NULL DEFAULT 1,
  last_ip     TEXT,
  last_result TEXT,
  PRIMARY KEY (key, machine_id)
);
CREATE INDEX IF NOT EXISTS idx_dev_key ON devices(key);
