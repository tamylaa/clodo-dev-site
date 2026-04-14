/**
 * D1 Schema — Transactional Data (Credits, Subscriptions)
 *
 * Cloudflare D1 provides ACID transactions, making it ideal for
 * monetary and subscription data that must never become corrupt
 * or double-count.
 *
 * Migration strategy:
 *   1. Create D1 database in wrangler.toml
 *   2. Add binding: [[env.production.d1_databases]]
 *   3. Run migrations (this SQL)
 *   4. Migrate existing KV data to D1 (one-time script)
 *   5. Update credit-handler.mjs to read/write D1 instead of KV
 */

/**
 * Credits Table — Track all credit transactions (atomic).
 */
export const CREDITS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS credits (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('purchase', 'consumption', 'refund', 'adjustment', 'trial_bonus')),
  reason TEXT,
  metadata TEXT,
  balance_after INTEGER,
  status TEXT DEFAULT 'completed' CHECK (status IN ('completed', 'pending', 'failed')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS credit_balance (
  user_id TEXT PRIMARY KEY,
  balance INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  last_transaction_id TEXT
);
`;

/**
 * Subscriptions Table — Track plan changes and billing cycles.
 */
export const SUBSCRIPTIONS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  plan TEXT NOT NULL CHECK (plan IN ('free', 'trial', 'starter', 'growth', 'base', 'pro', 'enterprise')),
  credit_limit INTEGER NOT NULL DEFAULT 0,
  activated_at INTEGER NOT NULL,
  expires_at INTEGER,
  status TEXT DEFAULT 'active' CHECK (status IN ('active', 'cancelled', 'expired')),
  stripe_subscription_id TEXT,
  metadata TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (user_id)
);

CREATE TABLE IF NOT EXISTS billing_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('payment', 'refund', 'plan_change', 'renewal')),
  amount_cents INTEGER,
  subscription_id TEXT,
  metadata JSON,
  created_at INTEGER NOT NULL,
  INDEX idx_user_id (user_id),
  INDEX idx_event_type (event_type)
);
`;

/**
 * Email Dedup Table — Prevent duplicate notifications/sends.
 */
export const EMAIL_DEDUP_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS email_log (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  email_address TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('weekly', 'monthly', 'alert', 'billing')),
  sent_at INTEGER NOT NULL,
  status TEXT DEFAULT 'sent' CHECK (status IN ('sent', 'failed', 'bounced')),
  metadata TEXT
);
`;

/**
 * Platform API Usage Table — Track company-paid API calls for users.
 */
export const PLATFORM_API_USAGE_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS platform_api_usage (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  api_type TEXT NOT NULL CHECK (api_type IN ('ai_enrichment', 'pagespeed', 'ai_welcome')),
  provider TEXT NOT NULL,
  tokens_used INTEGER DEFAULT 0,
  cost_estimate_usd REAL DEFAULT 0,
  context TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
`;

/**
 * Reseller Billing System-of-Record Tables — versioned partner price books and
 * generated downstream invoice export records for white-label billing workflows.
 */
export const RESELLER_PRICE_BOOKS_TABLE_SQL = `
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
`;

export const RESELLER_PRICE_BOOK_ITEMS_TABLE_SQL = `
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
`;

export const DOWNSTREAM_INVOICE_EXPORTS_TABLE_SQL = `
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
`;

export const RESELLER_BILLING_TABLES_SQL = [
  RESELLER_PRICE_BOOKS_TABLE_SQL,
  RESELLER_PRICE_BOOK_ITEMS_TABLE_SQL,
  DOWNSTREAM_INVOICE_EXPORTS_TABLE_SQL,
].join('\n');

/**
 * Migration: All tables
 */
export const ALL_MIGRATIONS = [
  CREDITS_TABLE_SQL,
  SUBSCRIPTIONS_TABLE_SQL,
  EMAIL_DEDUP_TABLE_SQL,
  PLATFORM_API_USAGE_TABLE_SQL,
  RESELLER_BILLING_TABLES_SQL,
];

/**
 * SQL Queries — Credit Management
 */
export const QUERIES = {
  // ─ Credits
  insertCredit: `
    INSERT INTO credits (id, user_id, amount, type, reason, metadata, balance_after, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,

  getCreditTransactionById: `
    SELECT id, user_id, amount, type, reason, metadata, balance_after, status, created_at, updated_at
    FROM credits
    WHERE id = ?
  `,

  setCreditTransactionOutcome: `
    UPDATE credits
    SET status = ?, balance_after = ?, updated_at = ?
    WHERE id = ?
  `,

  consumeCreditBalanceIfEnough: `
    UPDATE credit_balance
    SET balance = balance - ?, updated_at = ?, last_transaction_id = ?
    WHERE user_id = ? AND balance >= ?
    RETURNING balance
  `,

  getCreditBalance: `
    SELECT balance FROM credit_balance WHERE user_id = ?
  `,

  setCreditBalance: `
    UPDATE credit_balance SET balance = ?, updated_at = ?, last_transaction_id = ?
    WHERE user_id = ?
  `,

  initCreditBalance: `
    INSERT OR IGNORE INTO credit_balance (user_id, balance, updated_at)
    VALUES (?, ?, ?)
  `,

  getCreditHistory: `
    SELECT id, amount, type, reason, status, created_at
    FROM credits
    WHERE user_id = ?
    ORDER BY created_at DESC
    LIMIT ? OFFSET ?
  `,

  // ─ Subscriptions
  getSubscription: `
    SELECT id, plan, credit_limit, activated_at, expires_at, status, stripe_subscription_id, metadata
    FROM subscriptions
    WHERE user_id = ?
  `,

  upsertSubscription: `
    INSERT OR REPLACE INTO subscriptions
    (id, user_id, plan, credit_limit, activated_at, expires_at, status, stripe_subscription_id, metadata, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,

  setSubscriptionExpired: `
    UPDATE subscriptions SET status = 'expired', updated_at = ?
    WHERE status = 'active' AND expires_at IS NOT NULL AND expires_at <= ?
  `,

  // ─ Email Dedup
  logEmailSent: `
    INSERT INTO email_log (id, user_id, email_address, event_type, sent_at, status, metadata)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `,

  checkEmailSentToday: `
    SELECT COUNT(*) as count FROM email_log
    WHERE user_id = ? AND event_type = ? AND sent_at > ?
  `,

  // ─ Billing Events
  insertBillingEvent: `
    INSERT INTO billing_events (id, user_id, event_type, amount_cents, currency, subscription_id, metadata, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `,

  getRecentBillingEvents: `
    SELECT id, user_id, event_type, amount_cents, currency, metadata, created_at
    FROM billing_events
    WHERE user_id = ?
    ORDER BY created_at DESC
    LIMIT ? OFFSET ?
  `,

  // ─ Platform API Usage
  insertPlatformApiUsage: `
    INSERT INTO platform_api_usage (id, user_id, api_type, provider, tokens_used, cost_estimate_usd, context, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `,

  getPlatformApiUsageByUser: `
    SELECT api_type, provider, tokens_used, cost_estimate_usd, context, created_at
    FROM platform_api_usage
    WHERE user_id = ?
    ORDER BY created_at DESC
    LIMIT ?
  `,

  getPlatformApiUsageSummary: `
    SELECT api_type, COUNT(*) as call_count, SUM(tokens_used) as total_tokens, SUM(cost_estimate_usd) as total_cost
    FROM platform_api_usage
    WHERE created_at > ?
    GROUP BY api_type
  `,

  // ─ Reseller Billing System of Record
  upsertResellerPriceBook: `
    INSERT INTO reseller_price_books (
      id, site_id, name, currency, status, notes, effective_from, effective_to, created_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      currency = excluded.currency,
      status = excluded.status,
      notes = excluded.notes,
      effective_from = excluded.effective_from,
      effective_to = excluded.effective_to,
      created_by = excluded.created_by,
      updated_at = excluded.updated_at
  `,

  archiveOtherActiveResellerPriceBooks: `
    UPDATE reseller_price_books
    SET status = 'archived', updated_at = ?
    WHERE site_id = ? AND id <> ? AND status = 'active'
  `,

  getResellerPriceBookOwner: `
    SELECT id, site_id
    FROM reseller_price_books
    WHERE id = ?
    LIMIT 1
  `,

  deleteResellerPriceBookItems: `
    DELETE FROM reseller_price_book_items
    WHERE price_book_id IN (
      SELECT id
      FROM reseller_price_books
      WHERE site_id = ? AND id = ?
      LIMIT 1
    )
  `,

  insertResellerPriceBookItem: `
    INSERT INTO reseller_price_book_items (
      id, price_book_id, metric_code, billing_unit, unit_price_cents, included_units, display_name, metadata, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,

  insertResellerPriceBookItemScoped: `
    INSERT INTO reseller_price_book_items (
      id, price_book_id, metric_code, billing_unit, unit_price_cents, included_units, display_name, metadata, created_at, updated_at
    )
    SELECT ?, p.id, ?, ?, ?, ?, ?, ?, ?, ?
    FROM reseller_price_books p
    WHERE p.site_id = ? AND p.id = ?
    LIMIT 1
  `,

  getResellerPriceBookById: `
    SELECT id, site_id, name, currency, status, notes, effective_from, effective_to, created_by, created_at, updated_at
    FROM reseller_price_books
    WHERE site_id = ? AND id = ?
    LIMIT 1
  `,

  getLatestResellerPriceBook: `
    SELECT id, site_id, name, currency, status, notes, effective_from, effective_to, created_by, created_at, updated_at
    FROM reseller_price_books
    WHERE site_id = ?
    ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END, updated_at DESC
    LIMIT 1
  `,

  listResellerPriceBooks: `
    SELECT id, site_id, name, currency, status, notes, effective_from, effective_to, created_by, created_at, updated_at
    FROM reseller_price_books
    WHERE site_id = ?
    ORDER BY updated_at DESC
    LIMIT ?
  `,

  listResellerPriceBookItems: `
    SELECT i.id, i.price_book_id, i.metric_code, i.billing_unit, i.unit_price_cents, i.included_units, i.display_name, i.metadata, i.created_at, i.updated_at
    FROM reseller_price_book_items i
    INNER JOIN reseller_price_books p ON p.id = i.price_book_id
    WHERE p.site_id = ? AND i.price_book_id = ?
    ORDER BY i.metric_code ASC, i.created_at ASC
  `,

  insertDownstreamInvoiceExport: `
    INSERT INTO downstream_invoice_exports (
      id, site_id, price_book_id, invoice_format, status, period_start, period_end, currency,
      estimated_wholesale_cents, estimated_retail_cents, estimated_margin_cents,
      usage_snapshot, export_payload, created_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,

  getDownstreamInvoiceExportById: `
    SELECT id, site_id, price_book_id, invoice_format, status, period_start, period_end, currency,
           estimated_wholesale_cents, estimated_retail_cents, estimated_margin_cents,
           usage_snapshot, export_payload, created_by, created_at, updated_at
    FROM downstream_invoice_exports
    WHERE site_id = ? AND id = ?
    LIMIT 1
  `,

  getDownstreamInvoiceExportByPeriod: `
    SELECT id, site_id, price_book_id, invoice_format, status, period_start, period_end, currency,
           estimated_wholesale_cents, estimated_retail_cents, estimated_margin_cents,
           usage_snapshot, export_payload, created_by, created_at, updated_at
    FROM downstream_invoice_exports
    WHERE site_id = ? AND period_start = ? AND period_end = ?
    ORDER BY created_at DESC
    LIMIT 1
  `,

  listDownstreamInvoiceExports: `
    SELECT id, site_id, price_book_id, invoice_format, status, period_start, period_end, currency,
           estimated_wholesale_cents, estimated_retail_cents, estimated_margin_cents,
           usage_snapshot, export_payload, created_by, created_at, updated_at
    FROM downstream_invoice_exports
    WHERE site_id = ?
    ORDER BY created_at DESC
    LIMIT ?
  `,

  // ─ Keyword Position History
  upsertKeywordPosition: `
    INSERT INTO keyword_positions (site_id, query, date, position, clicks, impressions, ctr, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(site_id, query, date) DO UPDATE SET
      position = excluded.position,
      clicks = excluded.clicks,
      impressions = excluded.impressions,
      ctr = excluded.ctr
  `,

  getKeywordHistory: `
    SELECT date, position, clicks, impressions, ctr
    FROM keyword_positions
    WHERE site_id = ? AND query = ?
    ORDER BY date ASC
    LIMIT ?
  `,

  getKeywordHistoryRange: `
    SELECT date, position, clicks, impressions, ctr
    FROM keyword_positions
    WHERE site_id = ? AND query = ? AND date >= ? AND date <= ?
    ORDER BY date ASC
  `,

  getTopMovers: `
    SELECT kp1.query,
           kp1.position AS current_position,
           kp2.position AS previous_position,
           (kp2.position - kp1.position) AS position_change,
           kp1.clicks, kp1.impressions
    FROM keyword_positions kp1
    JOIN keyword_positions kp2
      ON kp1.site_id = kp2.site_id AND kp1.query = kp2.query
    WHERE kp1.site_id = ? AND kp1.date = ? AND kp2.date = ?
    ORDER BY ABS(kp2.position - kp1.position) DESC
    LIMIT ?
  `,

  getKeywordsByDate: `
    SELECT query, position, clicks, impressions, ctr
    FROM keyword_positions
    WHERE site_id = ? AND date = ?
    ORDER BY impressions DESC
    LIMIT ?
  `,

  deleteOldPositions: `
    DELETE FROM keyword_positions
    WHERE site_id = ? AND date < ?
  `,
};
