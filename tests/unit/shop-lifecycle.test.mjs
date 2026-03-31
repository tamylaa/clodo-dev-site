import { describe, it, expect } from 'vitest';

import { ShopLifecycle } from '../../src/platform/shop-lifecycle.mjs';

function createMockKV() {
    const store = new Map();
    return {
        async get(key) {
            return store.has(key) ? store.get(key) : null;
        },
        async put(key, value) {
            store.set(key, value);
        },
        async delete(key) {
            store.delete(key);
        },
        async list({ prefix = '' } = {}) {
            const keys = [];
            for (const key of store.keys()) {
                if (key.startsWith(prefix)) {
                    keys.push({ name: key });
                }
            }
            return { keys };
        },
        _store: store,
    };
}

function createMockDB() {
    const lifecycleRows = new Map();
    const policyRows = new Map();

    function normalize(sql) {
        return String(sql).replace(/\s+/g, ' ').trim();
    }

    function mapLifecycleFromParams(params) {
        return {
            shop_id: params[0],
            state: params[1],
            uninstalled_at: params[2],
            purge_scheduled_at: params[3],
            purged_at: params[4],
            reinstalled_at: params[5],
            gdpr_received_at: params[6],
            metadata: params[7],
        };
    }

    function mapPolicyFromParams(params) {
        return {
            id: params[0],
            site_id: params[1],
            enabled: params[2],
            timezone: params[3],
            quiet_hours_start: params[4],
            quiet_hours_end: params[5],
            cooldown_minutes: params[6],
            max_actions_per_day: params[7],
            manual_pause_until: params[8],
            manual_pause_reason: params[9],
            created_by: params[10],
            updated_by: params[11],
            created_at: params[12],
            updated_at: params[13],
        };
    }

    return {
        prepare(sql) {
            const query = normalize(sql);
            let bound = [];

            const statement = {
                bind(...params) {
                    bound = params;
                    return statement;
                },
                async first() {
                    if (query.includes('FROM shop_lifecycle')) {
                        return lifecycleRows.get(bound[0]) || null;
                    }

                    if (query.includes('FROM automation_policies')) {
                        return policyRows.get(bound[0]) || null;
                    }

                    if (query.includes('COUNT(*) as count') && query.includes('FROM policy_decisions')) {
                        return { count: 0 };
                    }

                    return null;
                },
                async all() {
                    if (query.includes('FROM shop_lifecycle') && query.includes('WHERE state = ?')) {
                        const state = bound[0];
                        const beforeEpoch = Number(bound[1]);
                        const limit = Number(bound[2]);
                        const matches = [...lifecycleRows.values()]
                            .filter((row) => row.state === state)
                            .filter((row) => row.purge_scheduled_at != null && Number(row.purge_scheduled_at) < beforeEpoch)
                            .filter((row) => row.gdpr_received_at == null)
                            .sort((a, b) => Number(a.purge_scheduled_at) - Number(b.purge_scheduled_at))
                            .slice(0, limit);
                        return { results: matches };
                    }
                    return { results: [] };
                },
                async run() {
                    if (query.startsWith('INSERT INTO shop_lifecycle')) {
                        const row = mapLifecycleFromParams(bound);
                        lifecycleRows.set(row.shop_id, row);
                        return { success: true };
                    }

                    if (query.startsWith('INSERT INTO automation_policies')) {
                        const next = mapPolicyFromParams(bound);
                        const existing = policyRows.get(next.site_id);
                        if (query.includes('DO NOTHING')) {
                            if (!existing) {
                                policyRows.set(next.site_id, next);
                            }
                        } else {
                            const merged = {
                                ...(existing || {}),
                                ...next,
                            };
                            policyRows.set(next.site_id, merged);
                        }
                        return { success: true };
                    }

                    return { success: true };
                },
            };

            return statement;
        },
        getPolicy(siteId) {
            return policyRows.get(siteId) || null;
        },
        getLifecycle(shopId) {
            return lifecycleRows.get(shopId) || null;
        },
    };
}

describe('ShopLifecycle', () => {
    it('TEST 1 — Uninstall immediately pauses automation', async () => {
        const db = createMockDB();
        const kv = createMockKV();
        const kvSessions = createMockKV();
        const lifecycle = new ShopLifecycle(db, kv, 'alpha-shop', { kvSessions, env: {} });

        const result = await lifecycle.onUninstall('merchant_action');
        const policy = db.getPolicy('alpha-shop');

        expect(result.state).toBe('uninstalled');
        expect(policy).toBeTruthy();
        expect(policy.manual_pause_until).toBeGreaterThan(0);
    });

    it('TEST 2 — Reinstall from uninstalled restores state', async () => {
        const db = createMockDB();
        const kv = createMockKV();
        const kvSessions = createMockKV();
        const lifecycle = new ShopLifecycle(db, kv, 'beta-shop', { kvSessions, env: {} });

        await lifecycle.onUninstall('shopify_webhook');
        const reinstall = await lifecycle.onReinstall();
        const policy = db.getPolicy('beta-shop');

        expect(reinstall.state).toBe('reinstalled');
        expect(policy).toBeTruthy();
        expect(policy.manual_pause_until).toBeNull();

        const state = await lifecycle.getState();
        expect(state.state).toBe('reinstalled');
    });

    it('TEST 3 — GDPR redact transitions to purged', async () => {
        const db = createMockDB();
        const kv = createMockKV();
        const kvSessions = createMockKV();
        await kv.put('shop:gamma-shop:settings', JSON.stringify({ ownerEmail: 'owner@gamma.test' }));
        await kv.put('shop:gamma-shop:analytics-data', JSON.stringify({ piiEmail: 'owner@gamma.test' }));
        await kvSessions.put('shop-session:gamma-shop', 'session-data');

        const lifecycle = new ShopLifecycle(db, kv, 'gamma-shop', { kvSessions, env: {} });

        const result = await lifecycle.onGDPRRequest('shop/redact', {
            shopKeys: ['settings', 'analytics-data'],
        });

        expect(result.state).toBe('purged');
        expect(await kv.get('shop:gamma-shop:settings')).toBeNull();
        expect(await kv.get('shop:gamma-shop:analytics-data')).toBeNull();
        expect(await kvSessions.get('shop-session:gamma-shop')).toBeNull();
    });

    it('TEST 4 — Purged shop cannot restore old data on reinstall', async () => {
        const db = createMockDB();
        const kv = createMockKV();
        const kvSessions = createMockKV();
        const lifecycle = new ShopLifecycle(db, kv, 'delta-shop', { kvSessions, env: {} });

        await lifecycle.onUninstall('merchant_action');
        await lifecycle.onGDPRRequest('shop/redact', { shopKeys: [] });
        const reinstall = await lifecycle.onReinstall();

        expect(reinstall.state).toBe('reinstalled');
        expect(reinstall.dataRestored).toBe(false);

        const state = await lifecycle.getState();
        expect(state.state).toBe('reinstalled');
        expect(state.metadata.dataRestored).toBe(false);
    });

    it('TEST 5 — GDPR request explicitly asserts no customer data retention', async () => {
        const db = createMockDB();
        const kv = createMockKV();
        const kvSessions = createMockKV();

        // Simulate shop with customer data
        kv._store.set('customer:epsilon-shop:user-123', 'some-user-data');
        kv._store.set('customer:epsilon-shop:user-456', 'other-user-data');

        const lifecycle = new ShopLifecycle(db, kv, 'epsilon-shop', { kvSessions, env: {} });
        const purgeResult = await lifecycle.onGDPRRequest('shop/redact', { shopKeys: [] });

        expect(purgeResult).toBeDefined();

        // Verify no customer:* keys remain
        const remainingKeys = [...kv._store.keys()];
        const customerKeys = remainingKeys.filter(key => key.startsWith('customer:epsilon-shop:'));
        expect(customerKeys).toHaveLength(0);
    });
});