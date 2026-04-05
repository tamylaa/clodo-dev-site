import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkRateLimit } from '../../src/workers/middleware.mjs';
import {
    addCredits,
    consumeCredits,
    initializeCredits,
} from '../../src/database/credit-manager.mjs';
import { runCreditReconciliation } from '../../src/workers/credit-reconciler.mjs';
import { RateLimiterDO } from '../../src/durables/rate-limiter-do.mjs';
import { CreditLedgerDO } from '../../src/durables/credit-ledger-do.mjs';
import {
    clearCreditTables,
    createD1Harness,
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

function createMockKV() {
    const store = new Map();

    return {
        store,
        get: vi.fn(async (key, type) => {
            if (!store.has(key)) {
                return null;
            }
            const raw = store.get(key);
            if (type === 'json') {
                try {
                    return JSON.parse(raw);
                } catch {
                    return null;
                }
            }
            return raw;
        }),
        put: vi.fn(async (key, value) => {
            const normalized = typeof value === 'string' ? value : JSON.stringify(value);
            store.set(key, normalized);
        }),
        delete: vi.fn(async (key) => {
            store.delete(key);
        }),
    };
}

function createRateLimiterBinding() {
    const instances = new Map();

    return {
        idFromName(name) {
            return name;
        },
        get(id) {
            if (!instances.has(id)) {
                instances.set(id, new RateLimiterDO({ storage: new TtlAwareDOStorage() }, {}));
            }
            const instance = instances.get(id);
            return {
                fetch: (input, init) => {
                    const request = input instanceof Request ? input : new Request(input, init);
                    return instance.fetch(request);
                },
            };
        },
    };
}

function createThrowingRateLimiterBinding() {
    return {
        idFromName(name) {
            return name;
        },
        get() {
            return {
                async fetch(_input, _init) {
                    throw new Error('forced-do-unavailable');
                },
            };
        },
    };
}

function createCreditLedgerBinding(db) {
    const instances = new Map();

    return {
        idFromName(name) {
            return name;
        },
        get(id) {
            if (!instances.has(id)) {
                instances.set(id, new CreditLedgerDO({ storage: new TtlAwareDOStorage() }, { DB: db }));
            }
            const instance = instances.get(id);
            return {
                fetch: (input, init) => {
                    const request = input instanceof Request ? input : new Request(input, init);
                    return instance.fetch(request);
                },
            };
        },
    };
}

function createBaseRateLimitEnv(db, kv, overrides = {}) {
    return {
        KV_CACHE: kv,
        DB: db,
        RATE_LIMITER: createRateLimiterBinding(),
        FF_DO_RATE_LIMITER_SHADOW: 'false',
        FF_DO_RATE_LIMITER_ENFORCE: 'false',
        FF_RATE_LIMIT_FAIL_CLOSED: 'false',
        ...overrides,
    };
}

function createRateLimitRequest(overrides = {}) {
    return {
        key: 'migration-gate:shop-gate',
        maxRequests: 10,
        windowSeconds: 60,
        ...overrides,
    };
}

async function runRateCheck(env, request) {
    return checkRateLimit(env, request.key, request.maxRequests, request.windowSeconds);
}

async function ensureShadowTables(db) {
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
}

describe('T5-07 - Migration gate validation', () => {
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
        await ensureShadowTables(db);
        await db.prepare('DELETE FROM shadow_comparisons').run();
    });

    it('G1 - shadow mode never blocks, logs DO error entries', async () => {
        const kv = createMockKV();
        const env = createBaseRateLimitEnv(db, kv, {
            RATE_LIMITER: createThrowingRateLimiterBinding(),
            FF_DO_RATE_LIMITER_SHADOW: 'true',
            FF_DO_RATE_LIMITER_ENFORCE: 'false',
        });

        const settled = [];
        for (let index = 0; index < 100; index++) {
            settled.push(await Promise.resolve(runRateCheck(env, createRateLimitRequest()))
                .then((value) => ({ status: 'fulfilled', value }))
                .catch((reason) => ({ status: 'rejected', reason })));
        }

        const fulfilled = settled.filter((row) => row.status === 'fulfilled');
        const rejected = settled.filter((row) => row.status === 'rejected');
        const allowedCount = fulfilled.filter((row) => row.value.allowed).length;

        const comparisons = await db
            .prepare(`
        SELECT COUNT(*) AS total,
               SUM(CASE WHEN do_result IS NULL THEN 1 ELSE 0 END) AS error_entries
        FROM shadow_comparisons
         WHERE type = 'rate_limiter_shadow'
      `)
            .first();

        expect(rejected).toHaveLength(0);
        expect(fulfilled).toHaveLength(100);
        expect(allowedCount).toBe(10);
        expect(Number(comparisons?.total ?? 0)).toBe(100);
        expect(Number(comparisons?.error_entries ?? 0)).toBeGreaterThan(0);
    });

    it('G2 - shadow mode writes complete comparison entries', async () => {
        const kv = createMockKV();
        const env = createBaseRateLimitEnv(db, kv, {
            FF_DO_RATE_LIMITER_SHADOW: 'true',
            FF_DO_RATE_LIMITER_ENFORCE: 'false',
        });

        const requests = 50;
        await Promise.all(
            Array.from({ length: requests }, (_, index) =>
                runRateCheck(
                    env,
                    createRateLimitRequest({
                        key: `migration-g2:${index}`,
                        maxRequests: 5,
                        windowSeconds: 60,
                    })
                )
            )
        );

        const row = await db
            .prepare(`
        SELECT COUNT(*) AS total,
               SUM(CASE WHEN endpoint IS NULL OR endpoint = '' THEN 1 ELSE 0 END) AS missing_endpoint,
               SUM(CASE WHEN shop_id IS NULL OR shop_id = '' THEN 1 ELSE 0 END) AS missing_shop,
               SUM(CASE WHEN kv_result IS NULL THEN 1 ELSE 0 END) AS missing_kv
        FROM shadow_comparisons
         WHERE type = 'rate_limiter_shadow'
      `)
            .first();

        expect(Number(row?.total ?? 0)).toBe(requests);
        expect(Number(row?.missing_endpoint ?? -1)).toBe(0);
        expect(Number(row?.missing_shop ?? -1)).toBe(0);
        expect(Number(row?.missing_kv ?? -1)).toBe(0);
    });

    it('G3 - mismatch rate stays below 0.001 under load', async () => {
        const kv = createMockKV();
        const env = createBaseRateLimitEnv(db, kv, {
            FF_DO_RATE_LIMITER_SHADOW: 'true',
            FF_DO_RATE_LIMITER_ENFORCE: 'false',
        });

        await Promise.all(
            Array.from({ length: 1000 }, (_, index) =>
                runRateCheck(
                    env,
                    createRateLimitRequest({
                        key: `migration-g3:${index}`,
                        maxRequests: 1,
                        windowSeconds: 60,
                    })
                )
            )
        );

        const row = await db
            .prepare(`
        SELECT COUNT(*) AS total,
               SUM(CASE WHEN match = 0 THEN 1 ELSE 0 END) AS mismatches
        FROM shadow_comparisons
         WHERE type = 'rate_limiter_shadow'
      `)
            .first();

        const total = Number(row?.total ?? 0);
        const mismatches = Number(row?.mismatches ?? 0);
        const ratio = total > 0 ? mismatches / total : 0;

        expect(total).toBe(1000);
        expect(ratio).toBeLessThan(0.001);
    }, 120000);

    it('G4 - enforce mode decision sequence matches KV-only baseline', async () => {
        const kvOnlyEnv = createBaseRateLimitEnv(db, createMockKV(), {
            FF_DO_RATE_LIMITER_SHADOW: 'false',
            FF_DO_RATE_LIMITER_ENFORCE: 'false',
        });

        const doOnlyEnv = createBaseRateLimitEnv(db, createMockKV(), {
            FF_DO_RATE_LIMITER_SHADOW: 'false',
            FF_DO_RATE_LIMITER_ENFORCE: 'true',
        });

        const sequenceLength = 30;
        const kvResults = [];
        const doResults = [];

        for (let index = 0; index < sequenceLength; index++) {
            const request = createRateLimitRequest({
                key: 'migration-g4:shop',
                maxRequests: 10,
                windowSeconds: 60,
            });

            const kvDecision = await runRateCheck(kvOnlyEnv, request);
            const doDecision = await runRateCheck(doOnlyEnv, request);

            kvResults.push(Boolean(kvDecision.allowed));
            doResults.push(Boolean(doDecision.allowed));
        }

        expect(doResults).toEqual(kvResults);
    });

    it('G5 - enforce mode handles DO unavailability with fail-open behavior', async () => {
        // Rationale: fail-open avoids global traffic outages during transient DO outages,
        // while preserving observability via logs and alerts for operator intervention.
        const env = createBaseRateLimitEnv(db, createMockKV(), {
            RATE_LIMITER: createThrowingRateLimiterBinding(),
            FF_DO_RATE_LIMITER_ENFORCE: 'true',
            FF_DO_RATE_LIMITER_SHADOW: 'false',
            FF_RATE_LIMIT_FAIL_CLOSED: 'false',
        });

        const results = await Promise.all(
            Array.from({ length: 20 }, () =>
                runRateCheck(
                    env,
                    createRateLimitRequest({
                        key: 'migration-g5:shop',
                        maxRequests: 1,
                        windowSeconds: 60,
                    })
                )
            )
        );

        expect(results.every((row) => row.allowed === true)).toBe(true);
    });

    it('G6 - enforce mode keeps all rate-limit state in DO with no KV writes', async () => {
        const kv = createMockKV();
        const env = createBaseRateLimitEnv(db, kv, {
            FF_DO_RATE_LIMITER_ENFORCE: 'true',
            FF_DO_RATE_LIMITER_SHADOW: 'false',
        });

        const responses = await Promise.all(
            Array.from({ length: 100 }, () =>
                runRateCheck(
                    env,
                    createRateLimitRequest({
                        key: 'migration-g6:shop',
                        maxRequests: 20,
                        windowSeconds: 60,
                    })
                )
            )
        );

        const allowedCount = responses.filter((row) => row.allowed).length;

        expect(allowedCount).toBe(20);
        expect(kv.put).toHaveBeenCalledTimes(0);
        expect(kv.get).toHaveBeenCalledTimes(0);
    });

    it('G7 - credit path runs via DO and D1 without KV fallback', async () => {
        const userId = 'gate-credit-user';
        const creditBinding = createCreditLedgerBinding(db);

        await initializeCredits(db, userId, 0, {
            source: 'migration-gate',
            reason: 'g7-init',
        });

        await addCredits(db, userId, 25, 'purchase', 'g7-add', {
            source: 'migration-gate',
            requestId: 'g7-add-req',
        });

        const env = {
            DB: db,
            CREDIT_LEDGER: creditBinding,
            FF_DO_CREDIT_LEDGER_ENFORCE: 'true',
            FF_DO_CREDIT_LEDGER_SHADOW: 'false',
            FF_CREDIT_ATOMIC_SQL: 'true',
        };

        const debitOk = await consumeCredits(
            db,
            userId,
            10,
            'do-usage',
            {
                source: 'migration-gate',
                reason: 'g7-debit-ok',
                idempotencyKey: 'g7-debit-ok',
            },
            env
        );

        const debitInsufficient = await consumeCredits(
            db,
            userId,
            100,
            'do-usage',
            {
                source: 'migration-gate',
                reason: 'g7-debit-insufficient',
                idempotencyKey: 'g7-debit-insufficient',
            },
            env
        );

        const reconciliation = await runCreditReconciliation(db, {
            mode: 'audit',
            threshold: 0,
            persistRun: true,
            enforce: false,
            source: 'g7-test',
        });

        const balanceRow = await db
            .prepare('SELECT balance FROM credit_balance WHERE user_id = ?')
            .bind(userId)
            .first();

        expect(debitOk.success).toBe(true);
        expect(debitInsufficient.success).toBe(false);
        expect(debitInsufficient.reason).toBe('INSUFFICIENT_CREDITS');
        expect(Number(balanceRow?.balance ?? -1)).toBe(15);
        expect(Number(reconciliation?.summary?.mismatches_found ?? -1)).toBe(0);
    });
});
