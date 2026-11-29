-- Iqqille Maatiyaa — Cloudflare D1 schema
-- Run:  wrangler d1 execute iqqille --remote --file=schema.sql

CREATE TABLE IF NOT EXISTS members (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS payments (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  eth_year  INTEGER NOT NULL,           -- Ethiopian year, e.g. 2019
  eth_month INTEGER NOT NULL,           -- 1..13 (1 = Fulbaana/Meskerem, 13 = Qaammee/Pagume)
  eth_day   INTEGER NOT NULL,           -- 1..30 (13th month: 1..6)
  amount    REAL NOT NULL,              -- birr
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE (member_id, eth_year, eth_month)  -- one payment per member per month
);

CREATE INDEX IF NOT EXISTS idx_payments_ym ON payments (eth_year, eth_month);
