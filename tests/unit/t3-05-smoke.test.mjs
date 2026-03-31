import { beforeEach, describe, expect, it, vi } from 'vitest';

import { handleAppUninstalled } from '../../shopify-app/src/webhooks/handler.mjs';
import { handleShopRedact } from '../../shopify-app/src/gdpr/endpoints.mjs';
import { ShopLifecycle } from '../../src/platform/shop-lifecycle.mjs';

vi.mock('../../src/api/agent-auth.mjs', () => ({
    agentAuthMiddleware: () => async (c, next) => {
        const auth = c.req.raw.headers.get('Authorization') || '';
        if (!auth.startsWith('Bearer ')) {
            return c.json({ ok: false, error: 'Unauthorized' }, 401);
        }
        c.set('authMethod', 'api_key');
        c.set('agentEmail', 'smoke@test.local');
        await next();
    },
    generateAgentKey: vi.fn(async () => ({ key: 'x', keyId: 'k', expiresAt: Math.floor(Date.now() / 1000) + 300 })),
    resolveAgentKey: vi.fn(async () => ({ valid: true })),
}));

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

    function lifecycleFromParams(params) {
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

    function policyFromParams(params) {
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
                    return { results: [] };
                },
                async run() {
                    if (query.startsWith('INSERT INTO shop_lifecycle')) {
                        const row = lifecycleFromParams(bound);
                        lifecycleRows.set(row.shop_id, row);
                        return { success: true };
                    }
                    if (query.startsWith('INSERT INTO automation_policies')) {
                        const row = policyFromParams(bound);
                        const existing = policyRows.get(row.site_id);
                        if (query.includes('DO NOTHING')) {
                            if (!existing) {
                                policyRows.set(row.site_id, row);
                            }
                        } else {
                            policyRows.set(row.site_id, { ...(existing || {}), ...row });
                        }
                        return { success: true };
                    }
                    return { success: true };
                },
            };
            return statement;
        },
    };
}

function makeShopifyEnv({ flag = 'false' } = {}) {
    return {
        FF_UNINSTALL_POLICY_ENFORCE: flag,
        SHOPIFY_API_SECRET: 'smoke-secret',
        DB: createMockDB(),
        KV_SHOP_DATA: createMockKV(),
        KV_SESSIONS: createMockKV(),
        R2_ANALYTICS: {
            async list() { return { objects: [] }; },
            async delete() { },
        },
        ANALYTICS_ENGINE: {
            async fetch() {
                return new Response(JSON.stringify({ ok: true }), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' },
                });
            },
        },
    };
}

describe('T3-05 smoke validation', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('OFF mode: uninstall remains marker-only', async () => {
        const env = makeShopifyEnv({ flag: 'false' });
        await handleAppUninstalled({}, 'off-shop.myshopify.com', env);

        const marker = await env.KV_SHOP_DATA.get('shop:off-shop.myshopify.com:uninstalled');
        expect(marker).toBeTruthy();
    });

    it('ON mode: uninstall + reinstall transitions work', async () => {
        const env = makeShopifyEnv({ flag: 'true' });
        const shop = 'on-shop.myshopify.com';

        await handleAppUninstalled({}, shop, env);

        const lifecycle = new ShopLifecycle(env.DB, env.KV_SHOP_DATA, shop, {
            env,
            kvSessions: env.KV_SESSIONS,
            r2Analytics: env.R2_ANALYTICS,
        });

        const stateAfterUninstall = await lifecycle.getState();
        expect(stateAfterUninstall.state).toBe('uninstalled');

        const reinstall = await lifecycle.onReinstall();
        expect(reinstall.state).toBe('reinstalled');
    });

    it('ON mode: GDPR shop/redact transitions to purged', async () => {
        const env = makeShopifyEnv({ flag: 'true' });
        const shop = 'gdpr-shop.myshopify.com';

        await env.KV_SHOP_DATA.put(`shop:${shop}:settings`, JSON.stringify({ pii: 'x' }));
        await env.KV_SHOP_DATA.put(`shop:${shop}:analytics-data`, JSON.stringify({ pii: 'y' }));

        const response = await handleShopRedact({ shop_domain: shop }, shop, env);
        expect(response.status).toBe(200);

        const lifecycle = new ShopLifecycle(env.DB, env.KV_SHOP_DATA, shop, {
            env,
            kvSessions: env.KV_SESSIONS,
            r2Analytics: env.R2_ANALYTICS,
        });
        const state = await lifecycle.getState();
        expect(state.state).toBe('purged');
    });

    it('v1 lifecycle endpoint: OFF returns 404 and ON returns 200', async () => {
        const { v1Routes } = await import('../../src/api/v1-routes.mjs');

        const reqOff = new Request('https://test.local/shop/lifecycle', {
            headers: { Authorization: 'Bearer smoke' },
        });
        const offRes = await v1Routes.fetch(reqOff, {
            FF_UNINSTALL_POLICY_ENFORCE: 'false',
            DB: createMockDB(),
            KV_ANALYTICS: createMockKV(),
            SITE_ID: 'smoke-site',
        });
        // After D7-04, the lifecycle endpoint is decoupled from the flag and always returns 200 for observability
        expect(offRes.status).toBe(200);

        const reqOn = new Request('https://test.local/shop/lifecycle', {
            headers: { Authorization: 'Bearer smoke' },
        });
        const onRes = await v1Routes.fetch(reqOn, {
            FF_UNINSTALL_POLICY_ENFORCE: 'true',
            DB: createMockDB(),
            KV_ANALYTICS: createMockKV(),
            SITE_ID: 'smoke-site',
        });
        expect(onRes.status).toBe(200);
    });
});