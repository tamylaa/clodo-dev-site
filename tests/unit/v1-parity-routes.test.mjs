import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockState = vi.hoisted(() => ({
    tier: 'starter',
}));

const automationPolicyState = vi.hoisted(() => ({
    getPolicyError: null,
    listDecisionsError: null,
    clearPauseError: null,
}));

vi.mock('../../src/api/agent-auth.mjs', () => ({
    agentAuthMiddleware: () => async (c, next) => {
        const forcedAuth = c.req.raw.headers.get('x-test-auth');
        const actorEmail = c.req.raw.headers.get('x-test-email') || 'user@example.com';

        if (forcedAuth === 'none') {
            return c.json({ ok: false, error: 'Unauthorized' }, 401);
        }

        if (forcedAuth) {
            c.set('authMethod', forcedAuth);
            c.set(
                'agentEmail',
                forcedAuth === 'admin_token'
                    ? '__admin__'
                    : forcedAuth === 'service_binding'
                        ? '__service__'
                        : actorEmail
            );
            await next();
            return;
        }

        const auth = c.req.raw.headers.get('Authorization') || '';
        if (auth.startsWith('Bearer ')) {
            c.set('authMethod', 'api_key');
            c.set('agentEmail', actorEmail);
            await next();
            return;
        }

        const cookie = c.req.raw.headers.get('Cookie') || '';
        if (cookie) {
            c.set('authMethod', 'session');
            c.set('agentEmail', actorEmail);
            await next();
            return;
        }

        return c.json({ ok: false, error: 'Unauthorized' }, 401);
    },
    generateAgentKey: vi.fn(async () => ({
        key: 'mock-key',
        keyId: 'mock-key-id',
        expiresAt: Math.floor(Date.now() / 1000) + 86400,
    })),
    resolveAgentKey: vi.fn(async () => ({ valid: false })),
}));

vi.mock('../../src/workers/payment-handler.mjs', () => ({
    checkSubscriptionStatus: vi.fn(async () => ({
        active: mockState.tier !== 'free',
        plan: mockState.tier,
    })),
    handleTierInfo: vi.fn(async () => new Response(JSON.stringify({ tiers: [] }, null, 2), {
        headers: { 'Content-Type': 'application/json' },
    })),
    handleBillingStatus: vi.fn(async () => new Response(JSON.stringify({ plan: mockState.tier }, null, 2), {
        headers: { 'Content-Type': 'application/json' },
    })),
}));

vi.mock('../../src/platform/automation-policy.mjs', () => ({
    isAutomationPolicyGateEnabled: vi.fn((env) => env?.FF_AUTOMATION_POLICY_GATE === 'true' || env?.FF_AUTOMATION_POLICY_GATE === true),
    resolveAutomationPolicySiteId: vi.fn((_authMethod, _actorEmail, requestedSiteId, fallbackSiteId) => requestedSiteId || fallbackSiteId || 'site-test'),
    normalizeEpochSeconds: vi.fn((value, fallback) => {
        const n = Number(value);
        return Number.isFinite(n) && n > 0 ? n : fallback;
    }),
    getAutomationPolicy: vi.fn(async (_env, { siteId }) => {
        if (automationPolicyState.getPolicyError) {
            throw new Error(automationPolicyState.getPolicyError);
        }
        return { siteId, enabled: true };
    }),
    listPolicyDecisions: vi.fn(async (_env, { page, limit }) => {
        if (automationPolicyState.listDecisionsError) {
            throw new Error(automationPolicyState.listDecisionsError);
        }
        return { items: [], total: 0, page, limit };
    }),
    upsertAutomationPolicy: vi.fn(async (_env, { siteId, patch }) => ({ siteId, ...patch })),
    setAutomationPause: vi.fn(async (_env, { siteId, untilEpochSeconds }) => ({ siteId, manualPauseUntil: untilEpochSeconds })),
    clearAutomationPause: vi.fn(async (_env, { siteId }) => {
        if (automationPolicyState.clearPauseError) {
            throw new Error(automationPolicyState.clearPauseError);
        }
        return { siteId, manualPauseUntil: null };
    }),
}));

function createKVStore() {
    const store = new Map();

    return {
        async get(key, type) {
            const val = store.get(key);
            if (val == null) {
                return null;
            }
            if (type === 'json') {
                try {
                    return JSON.parse(val);
                } catch {
                    return null;
                }
            }
            return val;
        },
        async put(key, value) {
            store.set(key, typeof value === 'string' ? value : JSON.stringify(value));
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
            return { keys, list_complete: true };
        },
        _raw: store,
    };
}

function createEnv(overrides = {}) {
    const KV_ANALYTICS = createKVStore();
    return {
        KV_ANALYTICS,
        SITE_ID: 'site-test',
        FF_AUTOMATION_POLICY_GATE: 'false',
        FF_AGENT_KEY_ROTATION_ENDPOINTS: 'false',
        FF_V1_PARITY_ENDPOINTS: 'true',
        ...overrides,
    };
}

function bearerHeaders(extra = {}) {
    return {
        Authorization: 'Bearer test-key',
        ...extra,
    };
}

async function callV1(v1Routes, env, path, { method = 'GET', body, headers = {} } = {}) {
    const init = {
        method,
        headers: {
            ...headers,
        },
    };

    if (body !== undefined) {
        init.headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
    }

    const req = new Request(`https://test.local${path}`, init);
    return v1Routes.fetch(req, env);
}

describe('v1 high-priority parity routes', () => {
    let v1Routes;
    let env;

    beforeEach(async () => {
        vi.resetModules();
        mockState.tier = 'starter';
        automationPolicyState.getPolicyError = null;
        automationPolicyState.listDecisionsError = null;
        automationPolicyState.clearPauseError = null;
        env = createEnv();
        ({ v1Routes } = await import('../../src/api/v1-routes.mjs'));
    });

    it('GET /user/settings returns settings envelope (happy path)', async () => {
        const res = await callV1(v1Routes, env, '/user/settings', {
            headers: bearerHeaders(),
        });
        expect(res.status).toBe(200);

        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.data.userEmail).toBe('user@example.com');
        expect(body.data.siteId).toBe('site-test');
        expect(body.data.settings).toEqual({});
    });

    it('GET /user/settings rejects session fallback auth (error path)', async () => {
        const res = await callV1(v1Routes, env, '/user/settings', {
            headers: { 'x-test-auth': 'session', Cookie: 'sid=abc123' },
        });
        expect(res.status).toBe(401);
        const body = await res.json();
        expect(body.ok).toBe(false);
    });

    it('PUT /user/settings persists validated payload (happy path)', async () => {
        const putRes = await callV1(v1Routes, env, '/user/settings', {
            method: 'PUT',
            headers: bearerHeaders(),
            body: {
                timezone: 'Asia/Kolkata',
                reportHour: 7,
                emailPrefs: {
                    lifecycle: true,
                    productUpdates: false,
                    seoTips: true,
                    creditAlerts: true,
                },
                settings: {
                    dashboardLayout: 'compact',
                },
            },
        });

        expect(putRes.status).toBe(200);
        const putBody = await putRes.json();
        expect(putBody.ok).toBe(true);
        expect(putBody.data.success).toBe(true);

        const getRes = await callV1(v1Routes, env, '/user/settings', {
            headers: bearerHeaders(),
        });
        const getBody = await getRes.json();
        expect(getBody.ok).toBe(true);
        expect(getBody.data.settings.timezone).toBe('Asia/Kolkata');
        expect(getBody.data.schedule.reportHour).toBe(7);
        expect(getBody.data.emailPrefs.productUpdates).toBe(false);
    });

    it('PUT /user/settings rejects unsupported fields (error path)', async () => {
        const res = await callV1(v1Routes, env, '/user/settings', {
            method: 'PUT',
            headers: bearerHeaders(),
            body: {
                timezone: 'UTC',
                badField: true,
            },
        });

        expect(res.status).toBe(400);
        const body = await res.json();
        expect(body.ok).toBe(false);
    });

    it('GET /shares lists shares and limits (happy path)', async () => {
        const res = await callV1(v1Routes, env, '/shares', {
            headers: bearerHeaders(),
        });

        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(Array.isArray(body.data.shares)).toBe(true);
        expect(body.data.tier).toBe('starter');
        expect(body.data.limits.maxActiveShares).toBeGreaterThan(0);
    });

    it('GET /shares rejects session fallback auth (error path)', async () => {
        const res = await callV1(v1Routes, env, '/shares', {
            headers: { 'x-test-auth': 'session', Cookie: 'sid=abc123' },
        });

        expect(res.status).toBe(401);
        const body = await res.json();
        expect(body.ok).toBe(false);
    });

    it('POST /shares creates share token (happy path)', async () => {
        const res = await callV1(v1Routes, env, '/shares', {
            method: 'POST',
            headers: bearerHeaders(),
            body: {
                scopes: ['pulse'],
                role: 'viewer',
                label: 'Team read-only',
            },
        });

        expect(res.status).toBe(201);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.data.token).toMatch(/^vs_/);
    });

    it('POST /shares validates scopes payload (error path)', async () => {
        const res = await callV1(v1Routes, env, '/shares', {
            method: 'POST',
            headers: bearerHeaders(),
            body: {
                scopes: 'pulse',
                role: 'viewer',
            },
        });

        expect(res.status).toBe(400);
        const body = await res.json();
        expect(body.ok).toBe(false);
    });

    it('DELETE /shares/:token revokes existing token (happy path)', async () => {
        const createRes = await callV1(v1Routes, env, '/shares', {
            method: 'POST',
            headers: bearerHeaders(),
            body: {
                scopes: ['pulse'],
                role: 'viewer',
            },
        });
        const created = await createRes.json();
        const token = created.data.token;

        const deleteRes = await callV1(v1Routes, env, `/shares/${token}`, {
            method: 'DELETE',
            headers: bearerHeaders(),
        });

        expect(deleteRes.status).toBe(200);
        const deleted = await deleteRes.json();
        expect(deleted.ok).toBe(true);
        expect(deleted.data.revoked).toBe(true);
    });

    it('DELETE /shares/:token validates token format (error path)', async () => {
        const res = await callV1(v1Routes, env, '/shares/not-a-token', {
            method: 'DELETE',
            headers: bearerHeaders(),
        });

        expect(res.status).toBe(400);
        const body = await res.json();
        expect(body.ok).toBe(false);
    });

    it('PATCH /shares/:token/pause toggles pause (happy path)', async () => {
        const createRes = await callV1(v1Routes, env, '/shares', {
            method: 'POST',
            headers: bearerHeaders(),
            body: {
                scopes: ['pulse'],
                role: 'viewer',
            },
        });
        const created = await createRes.json();
        const token = created.data.token;

        const pauseRes = await callV1(v1Routes, env, `/shares/${token}/pause`, {
            method: 'PATCH',
            headers: bearerHeaders(),
            body: { paused: true },
        });

        expect(pauseRes.status).toBe(200);
        const paused = await pauseRes.json();
        expect(paused.ok).toBe(true);
        expect(paused.data.paused).toBe(true);
    });

    it('PATCH /shares/:token/pause validates paused field (error path)', async () => {
        const res = await callV1(v1Routes, env, '/shares/vs_0123456789abcdef0123456789abcdef/pause', {
            method: 'PATCH',
            headers: bearerHeaders(),
            body: { paused: 'yes' },
        });

        expect(res.status).toBe(400);
        const body = await res.json();
        expect(body.ok).toBe(false);
    });

    it('FF_V1_PARITY_ENDPOINTS=OFF returns 404 for high-priority parity endpoints', async () => {
        const offEnv = createEnv({ FF_V1_PARITY_ENDPOINTS: 'false' });

        const requests = [
            () => callV1(v1Routes, offEnv, '/user/settings', { headers: bearerHeaders() }),
            () => callV1(v1Routes, offEnv, '/user/settings', { method: 'PUT', headers: bearerHeaders(), body: { timezone: 'UTC' } }),
            () => callV1(v1Routes, offEnv, '/shares', { headers: bearerHeaders() }),
            () => callV1(v1Routes, offEnv, '/shares', { method: 'POST', headers: bearerHeaders(), body: { scopes: ['pulse'], role: 'viewer' } }),
            () => callV1(v1Routes, offEnv, '/shares/vs_0123456789abcdef0123456789abcdef', { method: 'DELETE', headers: bearerHeaders() }),
            () => callV1(v1Routes, offEnv, '/shares/vs_0123456789abcdef0123456789abcdef/pause', { method: 'PATCH', headers: bearerHeaders(), body: { paused: true } }),
        ];

        for (const run of requests) {
            const res = await run();
            expect(res.status).toBe(404);
        }
    });

    it('GET /automation/policy hides internal error details on failure', async () => {
        automationPolicyState.getPolicyError = 'db read exploded with internals';
        const policyEnv = createEnv({ FF_AUTOMATION_POLICY_GATE: 'true' });

        const res = await callV1(v1Routes, policyEnv, '/automation/policy', {
            headers: bearerHeaders(),
        });

        expect(res.status).toBe(500);
        const body = await res.json();
        expect(body.ok).toBe(false);
        expect(body.error).toBe('Failed to load automation policy');
        expect(body.error).not.toContain('internals');
    });

    it('GET /automation/policy/decisions hides internal error details on failure', async () => {
        automationPolicyState.listDecisionsError = 'sql timeout internals';
        const policyEnv = createEnv({ FF_AUTOMATION_POLICY_GATE: 'true' });

        const res = await callV1(v1Routes, policyEnv, '/automation/policy/decisions?page=2&limit=25', {
            headers: bearerHeaders(),
        });

        expect(res.status).toBe(500);
        const body = await res.json();
        expect(body.ok).toBe(false);
        expect(body.error).toBe('Failed to list automation policy decisions');
        expect(body.error).not.toContain('internals');
    });

    it('POST /automation/policy/unpause hides internal error details on failure', async () => {
        automationPolicyState.clearPauseError = 'manual pause clear failed internals';
        const policyEnv = createEnv({ FF_AUTOMATION_POLICY_GATE: 'true' });

        const res = await callV1(v1Routes, policyEnv, '/automation/policy/unpause', {
            method: 'POST',
            headers: bearerHeaders(),
            body: {},
        });

        expect(res.status).toBe(500);
        const body = await res.json();
        expect(body.ok).toBe(false);
        expect(body.error).toBe('Failed to clear automation pause');
        expect(body.error).not.toContain('internals');
    });
});
