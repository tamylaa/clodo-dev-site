import { Miniflare } from 'miniflare';
import { expect } from 'vitest';

const CREDIT_BALANCE_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS credit_balance (
    user_id TEXT PRIMARY KEY,
    balance INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    last_transaction_id TEXT
  )
`;

const CREDITS_TABLE_SQL = `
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
  )
`;

const TEST_WORKER_SCRIPT = `
export default {
  async fetch() {
    return new Response('ok');
  }
};
`;

export async function createD1Harness(bindingName = 'DB') {
    const mf = new Miniflare({
        modules: true,
        script: TEST_WORKER_SCRIPT,
        compatibilityDate: '2024-01-01',
        d1Databases: {
            [bindingName]: `${bindingName}-local`,
        },
    });

    const db = await mf.getD1Database(bindingName);
    await ensureCreditTables(db);

    return { mf, db };
}

export async function ensureCreditTables(db) {
    await db.prepare(CREDIT_BALANCE_TABLE_SQL).run();
    await db.prepare(CREDITS_TABLE_SQL).run();
}

export async function clearCreditTables(db) {
    await db.prepare('DELETE FROM credits').run();
    await db.prepare('DELETE FROM credit_balance').run();
}

export async function seedCreditBalance(db, userId, amount, now = 1) {
    await db
        .prepare(`
      INSERT INTO credit_balance (user_id, balance, updated_at, last_transaction_id)
      VALUES (?, ?, ?, NULL)
      ON CONFLICT(user_id) DO UPDATE SET
        balance = excluded.balance,
        updated_at = excluded.updated_at,
        last_transaction_id = NULL
    `)
        .bind(userId, amount, now)
        .run();
}

export async function getBalanceRow(db, userId) {
    return db
        .prepare('SELECT user_id, balance, updated_at, last_transaction_id FROM credit_balance WHERE user_id = ?')
        .bind(userId)
        .first();
}

export async function countLedgerRows(db, userId) {
    const row = await db
        .prepare('SELECT COUNT(*) AS count FROM credits WHERE user_id = ?')
        .bind(userId)
        .first();
    return Number(row?.count ?? 0);
}

export async function getConsumedAmountTotal(db, userId) {
    const row = await db
        .prepare(`
      SELECT COALESCE(SUM(amount), 0) AS consumed
      FROM credits
      WHERE user_id = ? AND type = 'consumption' AND status = 'completed'
    `)
        .bind(userId)
        .first();
    return Number(row?.consumed ?? 0);
}

export async function countRowsByTxId(db, txId) {
    const row = await db
        .prepare('SELECT COUNT(*) AS count FROM credits WHERE id = ?')
        .bind(txId)
        .first();
    return Number(row?.count ?? 0);
}

export async function insertLedgerRow(db, txId, userId, amount, type, reason, balanceAfter, now = 1) {
    await db
        .prepare(`
      INSERT INTO credits (id, user_id, amount, type, reason, metadata, balance_after, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)
    `)
        .bind(txId, userId, amount, type, reason, '{}', balanceAfter, now, now)
        .run();
}

export async function getCreditLedger(db, userId) {
    const result = await db
        .prepare(`
      SELECT id, amount, type, reason, balance_after, status, created_at, updated_at
      FROM credits
      WHERE user_id = ?
      ORDER BY created_at ASC, id ASC
    `)
        .bind(userId)
        .all();
    return result?.results || [];
}

export async function addCreditsDeterministic(db, userId, amount, txId, reason, now = 1) {
    const row = await db
        .prepare(`
      UPDATE credit_balance
      SET balance = balance + ?, updated_at = ?, last_transaction_id = ?
      WHERE user_id = ?
      RETURNING balance
    `)
        .bind(amount, now, txId, userId)
        .first();

    if (!row) {
        return { success: false, reason: 'ADD_FAILED', txId };
    }

    await db
        .prepare(`
      INSERT INTO credits (id, user_id, amount, type, reason, metadata, balance_after, status, created_at, updated_at)
      VALUES (?, ?, ?, 'adjustment', ?, '{}', ?, 'completed', ?, ?)
    `)
        .bind(txId, userId, amount, reason, Number(row.balance), now, now)
        .run();

    return { success: true, newBalance: Number(row.balance), txId };
}

export function createDeterministicTxId(prefix, index) {
    return `${prefix}-${String(index).padStart(4, '0')}`;
}

export function createReadBarrierProxy(db, requiredReads) {
    let readCount = 0;
    let releaseGate;
    const gate = new Promise((resolve) => {
        releaseGate = resolve;
    });

    if (requiredReads === 0) {
        releaseGate();
    }

    return new Proxy(db, {
        get(target, prop, receiver) {
            if (prop !== 'prepare') {
                return Reflect.get(target, prop, receiver);
            }

            return (sql) => {
                const stmt = target.prepare(sql);
                const isBalanceSelect = typeof sql === 'string' && /SELECT\s+balance\s+FROM\s+credit_balance/i.test(sql);

                if (!isBalanceSelect) {
                    return stmt;
                }

                return {
                    bind(...args) {
                        const bound = stmt.bind(...args);
                        const run = bound.run ? bound.run.bind(bound) : undefined;
                        const all = bound.all ? bound.all.bind(bound) : undefined;
                        const first = bound.first ? bound.first.bind(bound) : undefined;

                        return {
                            run: (...firstArgs) => (run ? run(...firstArgs) : Promise.resolve(null)),
                            all: (...firstArgs) => (all ? all(...firstArgs) : Promise.resolve({ results: [] })),
                            async first(...firstArgs) {
                                readCount += 1;
                                if (readCount >= requiredReads) {
                                    releaseGate();
                                }
                                await gate;
                                return first ? first(...firstArgs) : null;
                            },
                        };
                    },
                };
            };
        },
    });
}

export async function assertLedgerIntegrity(db, userId, options = {}) {
    const { initialBalance = 0, enforce = true } = options;

    const duplicate = await db
        .prepare(`
      SELECT COUNT(*) AS duplicate_count
      FROM (
        SELECT id
        FROM credits
        WHERE user_id = ?
        GROUP BY id
        HAVING COUNT(*) > 1
      )
    `)
        .bind(userId)
        .first();

    const rollup = await db
        .prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN status = 'completed' AND type = 'consumption' THEN amount ELSE 0 END), 0) AS consumed_total,
        COALESCE(SUM(CASE WHEN status = 'completed' AND type <> 'consumption' THEN amount ELSE 0 END), 0) AS added_total
      FROM credits
      WHERE user_id = ?
    `)
        .bind(userId)
        .first();

    const negativeBalanceRows = await db
        .prepare(`
      SELECT COUNT(*) AS negative_count
      FROM credits
      WHERE user_id = ?
        AND status = 'completed'
        AND balance_after IS NOT NULL
        AND balance_after < 0
    `)
        .bind(userId)
        .first();

    const current = await getBalanceRow(db, userId);

    const duplicateTxIds = Number(duplicate?.duplicate_count ?? 0);
    const consumedTotal = Number(rollup?.consumed_total ?? 0);
    const addedTotal = Number(rollup?.added_total ?? 0);
    const negativeRows = Number(negativeBalanceRows?.negative_count ?? 0);
    const currentBalance = Number(current?.balance ?? 0);
    const expectedBalance = Number(initialBalance + addedTotal - consumedTotal);

    const report = {
        duplicateTxIds,
        consumedTotal,
        addedTotal,
        negativeRows,
        currentBalance,
        expectedBalance,
        consistent: duplicateTxIds === 0 && negativeRows === 0 && currentBalance >= 0 && currentBalance === expectedBalance,
    };

    if (enforce) {
        expect(report.duplicateTxIds).toBe(0);
        expect(report.negativeRows).toBe(0);
        expect(report.currentBalance).toBeGreaterThanOrEqual(0);
        expect(report.currentBalance).toBe(report.expectedBalance);
    }

    return report;
}
