import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CreditLedgerDO } from '../../src/durables/credit-ledger-do.mjs';
import { consumeCredits } from '../../src/database/credit-manager.mjs';
import {
    clearCreditTables,
    countRowsByTxId,
    createD1Harness,
    getBalanceRow,
    seedCreditBalance,
} from '../helpers/credit-test-utils.mjs';

class InMemoryDOStorage {
    constructor() {
        this._data = new Map();
        this._tail = Promise.resolve();
    }

    transaction(callback) {
        const run = this._tail.then(() => callback(this));
        this._tail = Promise.resolve(run).catch(() => { });
        return run;
    }

    async get(key) {
        return this._data.has(key) ? this._data.get(key) : undefined;
    }

    async put(key, value) {
        this._data.set(key, value);
    }

    async delete(key) {
        this._data.delete(key);
    }

    async deleteAll() {
        this._data.clear();
    }
}

function createCreditLedgerDO(db) {
    const storage = new InMemoryDOStorage();
    const state = { storage };
    const env = { DB: db };
    return {
        instance: new CreditLedgerDO(state, env),
        storage,
    };
}

describe('CreditLedgerDO (T5-04)', () => {
    let harness;
    let db;

    beforeAll(async () => {
        harness = await createD1Harness('DB');
        db = harness.db;
    });

    afterAll(async () => {
        await harness?.mf?.dispose?.();
    });

    beforeEach(async () => {
        await clearCreditTables(db);
        await db.prepare(`
      CREATE TABLE IF NOT EXISTS shadow_comparisons (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        endpoint TEXT,
        shop_id TEXT,
        kv_result INTEGER,
        do_result INTEGER,
        match INTEGER,
        created_at INTEGER
      )
    `).run();
    });

    it('TEST A - concurrent debit race for single user', async () => {
        await seedCreditBalance(db, 'test-1', 1, 1000);
        const { instance } = createCreditLedgerDO(db);

        const results = await Promise.all(
            Array.from({ length: 50 }, (_, index) => instance.debit({
                amount: 1,
                idempotencyKey: `t5-04-a-${index + 1}`,
                userId: 'test-1',
                txMeta: { reason: 't5-04-a' },
            }))
        );

        const succeeded = results.filter((result) => result.success === true).length;
        const insufficient = results.filter((result) => result.reason === 'INSUFFICIENT_CREDITS').length;
        const balanceRow = await getBalanceRow(db, 'test-1');

        expect(succeeded).toBe(1);
        expect(insufficient).toBe(49);
        expect(Number(balanceRow?.balance ?? 0)).toBe(0);
    });

    it('TEST B - idempotency prevents double debit', async () => {
        await seedCreditBalance(db, 'test-2', 10, 1000);
        const { instance } = createCreditLedgerDO(db);

        const first = await instance.debit({
            amount: 1,
            idempotencyKey: 'idem-abc',
            userId: 'test-2',
            txMeta: { reason: 't5-04-b' },
        });

        const second = await instance.debit({
            amount: 1,
            idempotencyKey: 'idem-abc',
            userId: 'test-2',
            txMeta: { reason: 't5-04-b' },
        });

        const balanceRow = await getBalanceRow(db, 'test-2');
        const bucket = Math.floor(Math.floor(Date.now() / 1000) / (24 * 60 * 60));
        const txId = `tx_test-2_idem-abc_${bucket}`;
        const ledgerRows = await countRowsByTxId(db, txId);

        expect(first.success).toBe(true);
        expect(second.success).toBe(true);
        expect(second.idempotent).toBe(true);
        expect(second.balance).toBe(first.balance);
        expect(Number(balanceRow?.balance ?? 0)).toBe(9);
        expect(ledgerRows).toBe(1);
    });

    it('TEST C - enforce requires atomic SQL flag', async () => {
        const dbSpy = {
            prepare: vi.fn(() => {
                throw new Error('DB access should not happen when enforce guard fails');
            }),
        };

        const env = {
            FF_DO_CREDIT_LEDGER_ENFORCE: 'true',
            FF_CREDIT_ATOMIC_SQL: 'false',
            CREDIT_LEDGER: {
                idFromName: vi.fn((name) => name),
                get: vi.fn(() => ({
                    fetch: vi.fn(async () => Response.json({ success: true, balance: 0 })),
                })),
            },
        };

        await expect(
            consumeCredits(
                dbSpy,
                'guard-user',
                1,
                't5-04-c',
                { idempotencyKey: 'guard-idem-1' },
                env
            )
        ).rejects.toThrow('CreditLedgerDO enforce requires FF_CREDIT_ATOMIC_SQL=true');

        expect(dbSpy.prepare).not.toHaveBeenCalled();
    });

    it('TEST D - shadow logs mismatch without failing request', async () => {
        await seedCreditBalance(db, 'test-4', 10, 1000);

        const env = {
            DB: db,
            FF_CREDIT_ATOMIC_SQL: 'true',
            FF_DO_CREDIT_LEDGER_SHADOW: 'true',
            FF_DO_CREDIT_LEDGER_ENFORCE: 'false',
            CREDIT_LEDGER: {
                idFromName: vi.fn((name) => name),
                get: vi.fn(() => ({
                    fetch: vi.fn(async () => Response.json({
                        success: false,
                        reason: 'INSUFFICIENT_CREDITS',
                        balance: 0,
                        requested: 1,
                    })),
                })),
            },
            KV_ANALYTICS: {
                put: vi.fn(async () => { }),
            },
        };

        const result = await consumeCredits(
            db,
            'test-4',
            1,
            't5-04-d',
            { idempotencyKey: 'shadow-idem-1', requestId: 'shadow-req-1' },
            env
        );

        const comparison = await db
            .prepare(`
        SELECT type, match, kv_result, do_result
        FROM shadow_comparisons
        WHERE type = ?
        ORDER BY created_at DESC
        LIMIT 1
      `)
            .bind('credit_ledger_shadow')
            .first();

        expect(result.allowed).toBe(true);
        expect(comparison?.type).toBe('credit_ledger_shadow');
        expect(Number(comparison?.match ?? 1)).toBe(0);
        expect(Number(comparison?.kv_result ?? 0)).toBe(1);
        expect(Number(comparison?.do_result ?? 1)).toBe(0);
    });
});
