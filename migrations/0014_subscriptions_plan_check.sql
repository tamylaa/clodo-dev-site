-- Migration 0014: Widen subscriptions.plan CHECK constraint
-- Adds 'starter' and 'growth' tiers which the pricing engine uses
-- but the original schema omitted.
--
-- SQLite does not support ALTER TABLE ... ALTER COLUMN or DROP CONSTRAINT.
-- The safe approach: recreate the table with the corrected constraint.

-- 1. Create new table with correct constraint
CREATE TABLE IF NOT EXISTS subscriptions_new (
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

-- 2. Copy existing data
INSERT OR IGNORE INTO subscriptions_new
  SELECT id, user_id, plan, credit_limit, activated_at, expires_at, status,
         stripe_subscription_id, metadata, created_at, updated_at
  FROM subscriptions;

-- 3. Drop old table and rename
DROP TABLE IF EXISTS subscriptions;
ALTER TABLE subscriptions_new RENAME TO subscriptions;
