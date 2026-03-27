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
  plan TEXT NOT NULL CHECK (plan IN ('free', 'trial', 'base', 'pro', 'enterprise')),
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
 * Migration: All tables
 */
export const ALL_MIGRATIONS = [
  CREDITS_TABLE_SQL,
  SUBSCRIPTIONS_TABLE_SQL,
  EMAIL_DEDUP_TABLE_SQL,
  PLATFORM_API_USAGE_TABLE_SQL,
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
