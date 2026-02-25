import { describe, it, expect, vi, beforeEach } from 'vitest';
import { runMigrations, getMigrationStatus, MIGRATIONS } from '../../src/database/migration-runner.mjs';

/**
 * Tests for D1 Migration Runner
 *
 * Uses a lightweight D1 mock that tracks exec/prepare calls
 * and stores migration records in memory.
 */

function createD1Mock() {
  const tables = {};       // tableName -> row[]
  const execLog = [];      // SQL strings passed to exec()

  // Fake _migrations table data
  const migrations = [];   // { version, name, applied_at }

  return {
    _execLog: execLog,
    _migrations: migrations,

    exec: vi.fn(async (sql) => {
      execLog.push(sql);
      // Simulate CREATE TABLE IF NOT EXISTS _migrations
      if (sql.includes('_migrations')) {
        // bootstrap — no-op; table "exists" in our mock
      }
      // Simulate PRAGMA
      if (sql.includes('PRAGMA')) {
        // no-op
      }
      // All other exec() calls succeed (CREATE TABLE, CREATE INDEX, etc.)
      return { success: true };
    }),

    prepare: vi.fn((sql) => {
      return {
        bind: vi.fn(function (...args) {
          this._args = args;
          return this;
        }),
        all: vi.fn(async function () {
          // SELECT version FROM _migrations
          if (sql.includes('SELECT version FROM _migrations')) {
            return { results: migrations.map(m => ({ version: m.version })) };
          }
          // SELECT version, name, applied_at FROM _migrations
          if (sql.includes('SELECT version, name, applied_at FROM _migrations')) {
            return { results: [...migrations] };
          }
          return { results: [] };
        }),
        run: vi.fn(async function () {
          // INSERT INTO _migrations
          if (sql.includes('INSERT INTO _migrations')) {
            migrations.push({ version: this._args[0], name: this._args[1], applied_at: this._args[2] });
          }
          return { success: true };
        }),
        first: vi.fn(async () => null),
      };
    }),
  };
}

describe('migration-runner.mjs', () => {
  let db;

  beforeEach(() => {
    db = createD1Mock();
  });

  describe('runMigrations()', () => {
    it('applies all migrations when DB is fresh', async () => {
      const result = await runMigrations(db);

      expect(result.error).toBeUndefined();
      expect(result.applied.length).toBe(MIGRATIONS.length);
      expect(result.skipped.length).toBe(0);
      // Each migration name should appear in applied
      for (const m of MIGRATIONS) {
        expect(result.applied).toContain(m.name);
      }
    });

    it('skips already-applied migrations', async () => {
      // Pre-populate first 3 as "applied"
      db._migrations.push(
        { version: 1, name: '0001_credits_and_balances', applied_at: 1000 },
        { version: 2, name: '0002_subscriptions_and_billing', applied_at: 1001 },
        { version: 3, name: '0003_email_dedup', applied_at: 1002 },
      );

      const result = await runMigrations(db);

      expect(result.error).toBeUndefined();
      expect(result.skipped.length).toBe(3);
      expect(result.applied.length).toBe(MIGRATIONS.length - 3);
      expect(result.applied).not.toContain('0001_credits_and_balances');
    });

    it('returns empty applied when all migrations already applied', async () => {
      for (const m of MIGRATIONS) {
        db._migrations.push({ version: m.version, name: m.name, applied_at: 1000 });
      }

      const result = await runMigrations(db);

      expect(result.applied.length).toBe(0);
      expect(result.skipped.length).toBe(MIGRATIONS.length);
      expect(result.error).toBeUndefined();
    });

    it('enables PRAGMA foreign_keys by default', async () => {
      await runMigrations(db);

      const pragmaCalls = db._execLog.filter(s => s.includes('PRAGMA foreign_keys'));
      expect(pragmaCalls.length).toBeGreaterThanOrEqual(1);
    });

    it('skips PRAGMA when fkOn=false', async () => {
      await runMigrations(db, { fkOn: false });

      const pragmaCalls = db._execLog.filter(s => s.includes('PRAGMA foreign_keys'));
      expect(pragmaCalls.length).toBe(0);
    });

    it('dry run lists pending without applying', async () => {
      const result = await runMigrations(db, { dry: true });

      expect(result.applied.length).toBe(MIGRATIONS.length);
      expect(result.applied.every(name => name.startsWith('[DRY]'))).toBe(true);
      // Should not have inserted any migration records
      expect(db._migrations.length).toBe(0);
    });

    it('stops on first failure and reports error', async () => {
      let callCount = 0;
      db.exec = vi.fn(async (sql) => {
        // Let bootstrap and pragma pass, fail on 2nd migration SQL
        if (!sql.includes('_migrations') && !sql.includes('PRAGMA')) {
          callCount++;
          if (callCount === 2) throw new Error('Disk full');
        }
        return { success: true };
      });

      const result = await runMigrations(db);

      expect(result.error).toContain('failed');
      expect(result.error).toContain('Disk full');
      // First migration should have succeeded
      expect(result.applied.length).toBe(1);
    });

    it('records applied_at timestamp near current time', async () => {
      const before = Math.floor(Date.now() / 1000);
      await runMigrations(db);
      const after = Math.floor(Date.now() / 1000) + 1;

      for (const m of db._migrations) {
        expect(m.applied_at).toBeGreaterThanOrEqual(before);
        expect(m.applied_at).toBeLessThanOrEqual(after);
      }
    });
  });

  describe('getMigrationStatus()', () => {
    it('returns all pending when DB is fresh', async () => {
      const status = await getMigrationStatus(db);

      expect(status.applied.length).toBe(0);
      expect(status.pending.length).toBe(MIGRATIONS.length);
    });

    it('returns correct split when some are applied', async () => {
      db._migrations.push(
        { version: 1, name: '0001_credits_and_balances', applied_at: 1000 },
      );

      const status = await getMigrationStatus(db);

      expect(status.applied.length).toBe(1);
      expect(status.pending.length).toBe(MIGRATIONS.length - 1);
      expect(status.pending[0].version).toBe(2);
    });

    it('handles DB error gracefully', async () => {
      db.exec = vi.fn(async () => { throw new Error('Connection refused'); });

      const status = await getMigrationStatus(db);

      expect(status.error).toContain('Connection refused');
      expect(status.pending.length).toBe(MIGRATIONS.length);
    });
  });

  describe('MIGRATIONS array integrity', () => {
    it('has sequential version numbers', () => {
      for (let i = 0; i < MIGRATIONS.length; i++) {
        expect(MIGRATIONS[i].version).toBe(i + 1);
      }
    });

    it('has unique version numbers', () => {
      const versions = MIGRATIONS.map(m => m.version);
      expect(new Set(versions).size).toBe(versions.length);
    });

    it('has unique names', () => {
      const names = MIGRATIONS.map(m => m.name);
      expect(new Set(names).size).toBe(names.length);
    });

    it('each has non-empty up SQL', () => {
      for (const m of MIGRATIONS) {
        expect(m.up.trim().length).toBeGreaterThan(0);
      }
    });

    it('includes affiliate tables in migration 5', () => {
      const affMigration = MIGRATIONS.find(m => m.name.includes('affiliate'));
      expect(affMigration).toBeDefined();
      expect(affMigration.up).toContain('CREATE TABLE IF NOT EXISTS affiliates');
      expect(affMigration.up).toContain('affiliate_clicks');
      expect(affMigration.up).toContain('affiliate_conversions');
      expect(affMigration.up).toContain('affiliate_payouts');
      expect(affMigration.up).toContain('REFERENCES affiliates(id)');
      expect(affMigration.up).toContain('idx_aff_conv_affiliate_date');
    });
  });
});
