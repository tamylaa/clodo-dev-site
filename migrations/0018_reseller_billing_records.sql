-- Migration 0018: Reseller billing system-of-record tables
-- Adds versioned partner price books and downstream invoice export records.

CREATE TABLE IF NOT EXISTS reseller_price_books (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  name TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'archived')),
  notes TEXT,
  effective_from TEXT,
  effective_to TEXT,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reseller_price_books_site_status
  ON reseller_price_books(site_id, status, updated_at);

CREATE TABLE IF NOT EXISTS reseller_price_book_items (
  id TEXT PRIMARY KEY,
  price_book_id TEXT NOT NULL,
  metric_code TEXT NOT NULL CHECK (metric_code IN ('base_monthly', 'ai_call', 'ai_1k_token', 'seat', 'overage_flat')),
  billing_unit TEXT NOT NULL DEFAULT 'flat' CHECK (billing_unit IN ('flat', 'month', 'call', '1k_tokens', 'seat')),
  unit_price_cents INTEGER NOT NULL DEFAULT 0,
  included_units INTEGER NOT NULL DEFAULT 0,
  display_name TEXT,
  metadata TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (price_book_id) REFERENCES reseller_price_books(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_reseller_price_book_items_price_book_id
  ON reseller_price_book_items(price_book_id, metric_code);

CREATE TABLE IF NOT EXISTS downstream_invoice_exports (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  price_book_id TEXT,
  invoice_format TEXT NOT NULL DEFAULT 'json' CHECK (invoice_format IN ('none', 'csv', 'json', 'pdf')),
  status TEXT NOT NULL DEFAULT 'generated' CHECK (status IN ('generated', 'exported', 'failed')),
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  estimated_wholesale_cents INTEGER NOT NULL DEFAULT 0,
  estimated_retail_cents INTEGER NOT NULL DEFAULT 0,
  estimated_margin_cents INTEGER NOT NULL DEFAULT 0,
  usage_snapshot TEXT,
  export_payload TEXT,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (price_book_id) REFERENCES reseller_price_books(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_downstream_invoice_exports_site_period
  ON downstream_invoice_exports(site_id, period_start, period_end, created_at);
