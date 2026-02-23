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
  type TEXT NOT NULL CHECK (type IN ('purchase', 'consumption', 'refund', 'adjustment')),
  reason TEXT,
  metadata JSON,
  balance_after INTEGER,
  status TEXT DEFAULT 'completed' CHECK (status IN ('completed', 'pending', 'failed')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  INDEX idx_user_id (user_id),
  INDEX idx_created_at (created_at)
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
  plan TEXT NOT NULL CHECK (plan IN ('free', 'pro', 'enterprise')),
  credit_limit INTEGER NOT NULL,
  activated_at INTEGER NOT NULL,
  expires_at INTEGER,
  status TEXT DEFAULT 'active' CHECK (status IN ('active', 'cancelled', 'expired')),
  stripe_subscription_id TEXT,
  metadata JSON,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (user_id),
  INDEX idx_plan (plan),
  INDEX idx_status (status)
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
  metadata JSON,
  INDEX idx_user_id_type (user_id, event_type),
  INDEX idx_sent_at (sent_at)
);
`;

/**
 * Migration: All tables
 */
export const ALL_MIGRATIONS = [
  CREDITS_TABLE_SQL,
  SUBSCRIPTIONS_TABLE_SQL,
  EMAIL_DEDUP_TABLE_SQL,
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

  getCreditBalance: `
    SELECT balance FROM credit_balance WHERE user_id = ?
  `,

  setCreditBalance: `
    UPDATE credit_balance SET balance = ?, updated_at = ?, last_transaction_id = ?
    WHERE user_id = ?
  `,

  initCreditBalance: `
    INSERT OR REPLACE INTO credit_balance (user_id, balance, updated_at)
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
    SELECT id, plan, credit_limit, activated_at, expires_at, status
    FROM subscriptions
    WHERE user_id = ?
  `,

  upsertSubscription: `
    INSERT OR REPLACE INTO subscriptions
    (id, user_id, plan, credit_limit, activated_at, expires_at, status, stripe_subscription_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,

  setSubscriptionExpired: `
    UPDATE subscriptions SET status = 'expired', updated_at = ?
    WHERE user_id = ? AND status = 'active' AND expires_at <= ?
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
};
