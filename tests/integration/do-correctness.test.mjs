import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { RateLimiterDO } from '../../src/durables/rate-limiter-do.mjs';
import { CreditLedgerDO } from '../../src/durables/credit-ledger-do.mjs';
import {
    clearCreditTables,
    createD1Harness,
    getBalanceRow,
    seedCreditBalance,
} from '../helpers/credit-test-utils.mjs';

class TtlAwareDOStorage {
    constructor(nowFn = () => Date.now()) {
        this._nowFn = nowFn;
        this._data = new Map();
        this._alarmAt = null;
        this._tail = Promise.resolve();
    }

    _purgeExpired() {
        const now = this._nowFn();
        for (const [key, row] of this._data.entries()) {
            if (row.expiresAt !== null && row.expiresAt <= now) {
                this._data.delete(key);
            }
        }
    }

    transaction(callback) {
        const run = this._tail.then(() => {
            this._purgeExpired();
            return callback(this);
        });
        this._tail = Promise.resolve(run).catch(() => { });
        return run;
    }

    get(key) {
        this._purgeExpired();
        const row = this._data.get(key);
        return row ? row.value : undefined;
    }

    put(key, value, options = {}) {
        const ttlSeconds = Number(options?.expirationTtl || 0);
        const expiresAt = ttlSeconds > 0 ? this._nowFn() + ttlSeconds * 1000 : null;
        this._data.set(key, { value, expiresAt });
    }

    async delete(key) {
        this._data.delete(key);
    }

    async deleteAll() {
        this._data.clear();
        this._alarmAt = null;
    }

    async setAlarm(at) {
        this._alarmAt = at;
    }

    async getAlarm() {
        return this._alarmAt;
    }
}

async function withMockedNow(nowMs, run) {
    const realNow = Date.now;
    Date.now = () => nowMs;
    try {
        return await run();
    } finally {
        Date.now = realNow;
    }
}

function createRateLimiterHarness(storage) {
    const state = { storage };
    const env = {};
    return new RateLimiterDO(state, env);
}

function createCreditLedgerHarness(db, storage) {
    const state = { storage };
    const env = { DB: db };
    return new CreditLedgerDO(state, env);
}

async function callRateLimiter(instance, limit, windowSeconds) {
    const response = await instance.fetch(new Request('https://rate-limiter/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit, windowSeconds }),
    }));
    return response.json();
}

function createDelayedDebitDb(db) {
    let releaseDelay;
    const gate = new Promise((resolve) => {
        releaseDelay = resolve;
    });
    let delayedOnce = false;

    const proxyDb = new Proxy(db, {
        get(target, prop, receiver) {
            if (prop !== 'prepare') {
                return Reflect.get(target, prop, receiver);
            }

            return (sql) => {
                const stmt = target.prepare(sql);
                const shouldDelay =
                    typeof sql === 'string' &&
                    sql.includes('SET balance = balance - ?') &&
                    sql.includes('RETURNING balance');

                if (!shouldDelay) {
                    return stmt;
                }

                return {
                    bind(...args) {
                        const bound = stmt.bind(...args);
                        return {
                            ...bound,
                            async first(...firstArgs) {
                                if (!delayedOnce) {
                                    delayedOnce = true;
                                    await gate;
                                }
                                return bound.first(...firstArgs);
                            },
                        };
                    },
                };
            };
        },
    });

    return {
        db: proxyDb,
        release: () => releaseDelay(),
    };
}

describe('T5-07 - Durable Objects correctness', () => {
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
    });

    describe('SUITE 1 - RateLimiterDO ordering and consistency', () => {
        it('TEST 1.1 - exact count under high concurrency', async () => {
            const storage = new TtlAwareDOStorage();
            const instance = createRateLimiterHarness(storage);

            const settled = await Promise.allSettled(
                Array.from({ length: 1000 }, () => callRateLimiter(instance, 100, 60))
            );

            const fulfilled = settled.filter((row) => row.status === 'fulfilled');
            const rejected = settled.filter((row) => row.status === 'rejected');
            const allowed = fulfilled.filter((row) => row.value.allowed).length;

            expect(rejected).toHaveLength(0);
            expect(fulfilled).toHaveLength(1000);
            expect(allowed).toBe(100);
            expect(storage.get('count')).toBe(100);
        });

        it('TEST 1.2 - no double-allow on window boundary', async () => {
            const storage = new TtlAwareDOStorage();
            const instance = createRateLimiterHarness(storage);
            const t0 = 1_700_000_000_000;

            const firstWindow = await withMockedNow(t0, () =>
                Promise.all(Array.from({ length: 5 }, () => callRateLimiter(instance, 5, 1)))
            );
            const stillSameWindow = await withMockedNow(t0 + 999, () =>
                Promise.all(Array.from({ length: 5 }, () => callRateLimiter(instance, 5, 1)))
            );
            const nextWindow = await withMockedNow(t0 + 1001, () =>
                Promise.all(Array.from({ length: 5 }, () => callRateLimiter(instance, 5, 1)))
            );

            const allowed = [...firstWindow, ...stillSameWindow, ...nextWindow]
                .filter((row) => row.allowed).length;

            expect(firstWindow.every((row) => row.allowed)).toBe(true);
            expect(stillSameWindow.every((row) => !row.allowed)).toBe(true);
            expect(nextWindow.every((row) => row.allowed)).toBe(true);
            expect(allowed).toBe(10);
        });

        it('TEST 1.3 - alarm reset restores capacity after expiry', async () => {
            const storage = new TtlAwareDOStorage();
            const instance = createRateLimiterHarness(storage);

            const first = await Promise.all(
                Array.from({ length: 3 }, () => callRateLimiter(instance, 3, 1))
            );
            await instance.alarm();
            const second = await Promise.all(
                Array.from({ length: 3 }, () => callRateLimiter(instance, 3, 1))
            );

            expect(first.every((row) => row.allowed)).toBe(true);
            expect(second.every((row) => row.allowed)).toBe(true);
            expect([...first, ...second].filter((row) => row.allowed)).toHaveLength(6);
        });
    });

    describe('SUITE 2 - CreditLedgerDO ordering and consistency', () => {
        it('TEST 2.1 - strict ordering preserves non-negative balances', async () => {
            await seedCreditBalance(db, 't5-07-credit-1', 100, 1000);

            const storage = new TtlAwareDOStorage();
            const instance = createCreditLedgerHarness(db, storage);

            const results = await Promise.all(
                Array.from({ length: 100 }, (_, index) =>
                    instance.debit({
                        amount: 1,
                        userId: 't5-07-credit-1',
                        idempotencyKey: `ord-${index + 1}`,
                        txMeta: { reason: 't5-07-2.1' },
                    })
                )
            );

            const successCount = results.filter((row) => row.success === true).length;
            const finalBalance = await getBalanceRow(db, 't5-07-credit-1');
            const ledger = await db
                .prepare(`
          SELECT balance_after
          FROM credits
          WHERE user_id = ? AND status = 'completed'
          ORDER BY created_at ASC, id ASC
        `)
                .bind('t5-07-credit-1')
                .all();

            expect(successCount).toBe(100);
            expect(Number(finalBalance?.balance ?? -1)).toBe(0);
            for (const row of ledger.results || []) {
                expect(Number(row.balance_after)).toBeGreaterThanOrEqual(0);
            }
        }, 90000);

        it('TEST 2.2 - mixed credit/debit ordering remains consistent', async () => {
            await seedCreditBalance(db, 't5-07-credit-2', 0, 1000);

            const storage = new TtlAwareDOStorage();
            const instance = createCreditLedgerHarness(db, storage);

            const creditCalls = Array.from({ length: 50 }, (_, index) =>
                instance.credit({
                    amount: 10,
                    reason: 't5-07-credit',
                    userId: 't5-07-credit-2',
                    idempotencyKey: `credit-${index + 1}`,
                    txMeta: { type: 'adjustment', reason: 't5-07-credit' },
                })
            );

            const debitCalls = Array.from({ length: 200 }, (_, index) =>
                instance.debit({
                    amount: 1,
                    userId: 't5-07-credit-2',
                    idempotencyKey: `debit-${index + 1}`,
                    txMeta: { reason: 't5-07-debit' },
                })
            );

            const settled = await Promise.all([...creditCalls, ...debitCalls]);
            const successfulDebits = settled.filter((row) => row.debited === 1 && row.success).length;
            const successfulCredits = settled.filter((row) => row.credited === 10 && row.success).length;

            const finalBalanceRow = await getBalanceRow(db, 't5-07-credit-2');
            const finalBalance = Number(finalBalanceRow?.balance ?? 0);

            expect(successfulCredits).toBe(50);
            expect(successfulDebits).toBeLessThanOrEqual(500);
            expect(successfulDebits).toBeLessThanOrEqual(successfulCredits * 10);
            expect(finalBalance).toBe((successfulCredits * 10) - successfulDebits);
            expect(finalBalance).toBeGreaterThanOrEqual(0);
        }, 90000);

        it('TEST 2.3 - idempotency key expires after 24 hours', async () => {
            await seedCreditBalance(db, 't5-07-credit-3', 10, 1000);

            const clock = { now: 1_700_000_000_000 };
            const storage = new TtlAwareDOStorage(() => clock.now);
            const instance = createCreditLedgerHarness(db, storage);

            const first = await withMockedNow(clock.now, () =>
                instance.debit({
                    amount: 1,
                    userId: 't5-07-credit-3',
                    idempotencyKey: 'ttl-test',
                    txMeta: { reason: 't5-07-2.3' },
                })
            );

            clock.now += 25 * 60 * 60 * 1000;
            const second = await withMockedNow(clock.now, () =>
                instance.debit({
                    amount: 2,
                    userId: 't5-07-credit-3',
                    idempotencyKey: 'ttl-test',
                    txMeta: { reason: 't5-07-2.3-second' },
                })
            );

            const balanceRow = await getBalanceRow(db, 't5-07-credit-3');

            expect(first.success).toBe(true);
            expect(second.success).toBe(true);
            expect(Boolean(second.idempotent || second.idempotentReplay)).toBe(false);
            expect(Number(balanceRow?.balance ?? -1)).toBe(7);
        });
    });

    describe('SUITE 3 - Restart and recovery', () => {
        it('TEST 3.1 - RateLimiterDO restart preserves state', async () => {
            const storage = new TtlAwareDOStorage();
            const firstInstance = createRateLimiterHarness(storage);

            const initial = await Promise.all(
                Array.from({ length: 5 }, () => callRateLimiter(firstInstance, 5, 60))
            );

            const restarted = createRateLimiterHarness(storage);
            const postRestart = await callRateLimiter(restarted, 5, 60);

            expect(initial.every((row) => row.allowed)).toBe(true);
            expect(postRestart.allowed).toBe(false);
            expect(storage.get('count')).toBe(5);
        });

        it('TEST 3.2 - CreditLedgerDO restart keeps idempotency cache', async () => {
            await seedCreditBalance(db, 't5-07-credit-4', 5, 1000);

            const storage = new TtlAwareDOStorage();
            const firstInstance = createCreditLedgerHarness(db, storage);

            const first = await firstInstance.debit({
                amount: 2,
                userId: 't5-07-credit-4',
                idempotencyKey: 'restart-test',
                txMeta: { reason: 't5-07-3.2' },
            });

            const restarted = createCreditLedgerHarness(db, storage);
            const second = await restarted.debit({
                amount: 2,
                userId: 't5-07-credit-4',
                idempotencyKey: 'restart-test',
                txMeta: { reason: 't5-07-3.2' },
            });

            const txCount = await db
                .prepare("SELECT COUNT(*) AS count FROM credits WHERE id LIKE 'tx_t5-07-credit-4_restart-test_%'")
                .first();
            const balanceRow = await getBalanceRow(db, 't5-07-credit-4');

            expect(first.success).toBe(true);
            expect(second.success).toBe(true);
            expect(Boolean(second.idempotent || second.idempotentReplay)).toBe(true);
            expect(Number(txCount?.count ?? 0)).toBe(1);
            expect(Number(balanceRow?.balance ?? -1)).toBe(3);
        });

        it('TEST 3.3 - restart during in-flight debit remains consistent', async () => {
            await seedCreditBalance(db, 't5-07-credit-5', 5, 1000);

            const delayed = createDelayedDebitDb(db);
            const storage = new TtlAwareDOStorage();
            const firstInstance = createCreditLedgerHarness(delayed.db, storage);

            const inFlight = firstInstance.debit({
                amount: 2,
                userId: 't5-07-credit-5',
                idempotencyKey: 'restart-mid-flight',
                txMeta: { reason: 't5-07-3.3' },
            });

            await new Promise((resolve) => setTimeout(resolve, 5));

            const restarted = createCreditLedgerHarness(delayed.db, storage);
            delayed.release();

            const firstResult = await inFlight;
            const retryResult = await restarted.debit({
                amount: 2,
                userId: 't5-07-credit-5',
                idempotencyKey: 'restart-mid-flight',
                txMeta: { reason: 't5-07-3.3' },
            });

            const txRow = await db
                .prepare("SELECT status FROM credits WHERE id LIKE 'tx_t5-07-credit-5_restart-mid-flight_%' LIMIT 1")
                .first();
            const txCount = await db
                .prepare("SELECT COUNT(*) AS count FROM credits WHERE id LIKE 'tx_t5-07-credit-5_restart-mid-flight_%'")
                .first();
            const balanceRow = await getBalanceRow(db, 't5-07-credit-5');

            expect(['completed', 'failed']).toContain(String(txRow?.status || ''));
            expect(Number(txCount?.count ?? 0)).toBe(1);
            expect(Number(balanceRow?.balance ?? -1)).toBeGreaterThanOrEqual(0);
            expect(firstResult.success).toBe(true);
            expect(retryResult.success).toBe(true);
            expect(Boolean(retryResult.idempotent || retryResult.idempotentReplay)).toBe(true);
        });
    });
});
