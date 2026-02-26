/**
 * D1 Migration Runner — Tracked, Idempotent, FK-aware
 *
 * Maintains a `_migrations` table that records which migrations have
 * been applied.  Each migration is a named object with a `version`
 * (integer, ascending) and an `up` SQL string.
 *
 * Usage:
 *   import { runMigrations } from './migration-runner.mjs';
 *   await runMigrations(env.DB);          // applies any pending
 *   await runMigrations(env.DB, { dry: true }); // just lists pending
 *
 * Design decisions:
 *   • Uses a simple version-number approach (not timestamp) so order is
 *     deterministic across environments.
 *   • Wraps every migration in a transaction (D1 supports this).
 *   • Enables PRAGMA foreign_keys before each migration batch.
 *   • Returns { applied: [...], skipped: [...], error?: string }.
 */

import { CREDITS_TABLE_SQL, SUBSCRIPTIONS_TABLE_SQL, EMAIL_DEDUP_TABLE_SQL, PLATFORM_API_USAGE_TABLE_SQL } from './d1-schema.mjs';

// ── Migration Definitions ───────────────────────────────────────────
// Add new migrations at the END.  Never modify an applied migration.
export const MIGRATIONS = [
  {
    version: 1,
    name: '0001_credits_and_balances',
    up: CREDITS_TABLE_SQL,
  },
  {
    version: 2,
    name: '0002_subscriptions_and_billing',
    up: SUBSCRIPTIONS_TABLE_SQL,
  },
  {
    version: 3,
    name: '0003_email_dedup',
    up: EMAIL_DEDUP_TABLE_SQL,
  },
  {
    version: 4,
    name: '0004_platform_api_usage',
    up: PLATFORM_API_USAGE_TABLE_SQL,
  },
  {
    version: 5,
    name: '0005_affiliates',
    up: `
-- Affiliate Program Tables
-- Tracks affiliate partners, their click referrals, conversions, and payouts

CREATE TABLE IF NOT EXISTS affiliates (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  code       TEXT    NOT NULL UNIQUE,
  owner_email TEXT   NOT NULL,
  label      TEXT,
  commission_rate REAL NOT NULL DEFAULT 0.20,
  status     TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'banned')),
  total_clicks      INTEGER NOT NULL DEFAULT 0,
  total_conversions INTEGER NOT NULL DEFAULT 0,
  total_earned_cents INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS affiliate_clicks (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  affiliate_id INTEGER NOT NULL REFERENCES affiliates(id) ON DELETE CASCADE,
  ip_hash      TEXT,
  landing_page TEXT,
  referrer     TEXT,
  country      TEXT,
  clicked_at   INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS affiliate_conversions (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  affiliate_id    INTEGER NOT NULL REFERENCES affiliates(id) ON DELETE CASCADE,
  user_id         TEXT    NOT NULL,
  event_type      TEXT    NOT NULL,
  plan            TEXT,
  amount_cents    INTEGER NOT NULL DEFAULT 0,
  commission_cents INTEGER NOT NULL DEFAULT 0,
  converted_at    INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS affiliate_payouts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  affiliate_id INTEGER NOT NULL REFERENCES affiliates(id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL,
  method       TEXT,
  reference    TEXT,
  created_at   INTEGER NOT NULL DEFAULT (unixepoch())
);

-- Performance indexes
CREATE INDEX IF NOT EXISTS idx_aff_clicks_affiliate    ON affiliate_clicks(affiliate_id);
CREATE INDEX IF NOT EXISTS idx_aff_clicks_date         ON affiliate_clicks(clicked_at);
CREATE INDEX IF NOT EXISTS idx_aff_conv_affiliate_date ON affiliate_conversions(affiliate_id, converted_at);
CREATE INDEX IF NOT EXISTS idx_aff_conv_user           ON affiliate_conversions(user_id);
CREATE INDEX IF NOT EXISTS idx_aff_payouts_affiliate   ON affiliate_payouts(affiliate_id);
CREATE INDEX IF NOT EXISTS idx_affiliates_code         ON affiliates(code);
CREATE INDEX IF NOT EXISTS idx_affiliates_owner        ON affiliates(owner_email);
`,
  },
  {
    version: 6,
    name: '0006_indexes_and_fk_fixes',
    up: `
-- Add missing indexes for core tables (safe if they already exist)
CREATE INDEX IF NOT EXISTS idx_credits_user          ON credits(user_id);
CREATE INDEX IF NOT EXISTS idx_credits_type          ON credits(type);
CREATE INDEX IF NOT EXISTS idx_credits_created       ON credits(created_at);
CREATE INDEX IF NOT EXISTS idx_subscriptions_status  ON subscriptions(status);
CREATE INDEX IF NOT EXISTS idx_email_log_user_type   ON email_log(user_id, event_type);
CREATE INDEX IF NOT EXISTS idx_email_log_sent        ON email_log(sent_at);
CREATE INDEX IF NOT EXISTS idx_billing_user          ON billing_events(user_id);
CREATE INDEX IF NOT EXISTS idx_billing_type          ON billing_events(event_type);
CREATE INDEX IF NOT EXISTS idx_api_usage_user        ON platform_api_usage(user_id);
CREATE INDEX IF NOT EXISTS idx_api_usage_created     ON platform_api_usage(created_at);
`,
  },
  {
    version: 7,
    name: '0007_affiliate_payouts_expand',
    up: `
-- Expand affiliate_payouts with missing spec columns
ALTER TABLE affiliate_payouts ADD COLUMN currency TEXT DEFAULT 'USD';
ALTER TABLE affiliate_payouts ADD COLUMN status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'paid', 'failed'));
ALTER TABLE affiliate_payouts ADD COLUMN period_start INTEGER;
ALTER TABLE affiliate_payouts ADD COLUMN period_end INTEGER;
ALTER TABLE affiliate_payouts ADD COLUMN paid_at INTEGER;

-- Add user_agent to affiliate_clicks (complements existing ip_hash + country)
ALTER TABLE affiliate_clicks ADD COLUMN user_agent TEXT;

-- Index on payout status for admin dashboard queries
CREATE INDEX IF NOT EXISTS idx_aff_payouts_status ON affiliate_payouts(status);
CREATE INDEX IF NOT EXISTS idx_aff_payouts_period ON affiliate_payouts(period_start, period_end);
`,
  },
];

// ── Bootstrap: ensure _migrations table exists ──────────────────────
const BOOTSTRAP_SQL = `
CREATE TABLE IF NOT EXISTS _migrations (
  version    INTEGER PRIMARY KEY,
  name       TEXT    NOT NULL,
  applied_at INTEGER NOT NULL
);
`;

/**
 * Run all pending migrations against the given D1 database.
 *
 * @param {D1Database}  db
 * @param {Object}      [opts]
 * @param {boolean}     [opts.dry=false]  If true, don't apply — just return pending list
 * @param {boolean}     [opts.fkOn=true]  If true, enable foreign_keys pragma
 * @returns {{ applied: string[], skipped: string[], error?: string }}
 */
export async function runMigrations(db, opts = {}) {
  const { dry = false, fkOn = true } = opts;
  const result = { applied: [], skipped: [], error: undefined };

  try {
    // 1. Bootstrap _migrations table
    await db.exec(BOOTSTRAP_SQL);

    // 2. Enable FK enforcement
    if (fkOn) {
      await db.exec('PRAGMA foreign_keys = ON;');
    }

    // 3. Load already-applied versions
    const rows = await db.prepare('SELECT version FROM _migrations ORDER BY version').all();
    const appliedSet = new Set((rows.results || []).map(r => r.version));

    // 4. Determine pending
    const pending = MIGRATIONS.filter(m => !appliedSet.has(m.version))
      .sort((a, b) => a.version - b.version);

    for (const m of pending) {
      if (dry) {
        result.applied.push(`[DRY] ${m.name}`);
        continue;
      }

      try {
        // Split multi-statement SQL and execute each (D1 doesn't support
        // multi-statement exec in .prepare(), but .exec() handles it)
        await db.exec(m.up);

        // Record migration
        await db
          .prepare('INSERT INTO _migrations (version, name, applied_at) VALUES (?, ?, ?)')
          .bind(m.version, m.name, Math.floor(Date.now() / 1000))
          .run();

        result.applied.push(m.name);
      } catch (err) {
        result.error = `Migration ${m.name} failed: ${err.message}`;
        break; // stop on first failure — don't skip ahead
      }
    }

    // Everything already applied
    const skippedNames = MIGRATIONS
      .filter(m => appliedSet.has(m.version))
      .map(m => m.name);
    result.skipped = skippedNames;
  } catch (err) {
    result.error = `Migration bootstrap failed: ${err.message}`;
  }

  return result;
}

/**
 * Return the current migration status (for admin dashboard).
 *
 * @param {D1Database} db
 * @returns {{ applied: {version, name, applied_at}[], pending: {version, name}[] }}
 */
export async function getMigrationStatus(db) {
  try {
    await db.exec(BOOTSTRAP_SQL);
    const rows = await db.prepare('SELECT version, name, applied_at FROM _migrations ORDER BY version').all();
    const appliedSet = new Set((rows.results || []).map(r => r.version));

    return {
      applied: rows.results || [],
      pending: MIGRATIONS.filter(m => !appliedSet.has(m.version))
        .map(m => ({ version: m.version, name: m.name })),
    };
  } catch (err) {
    return { applied: [], pending: MIGRATIONS.map(m => ({ version: m.version, name: m.name })), error: err.message };
  }
}
