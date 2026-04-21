import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function createKvMock() {
    const store = new Map();
    return {
        get: vi.fn(async (key, format) => {
            const value = store.get(key);
            if (value === undefined) {
                return null;
            }
            if (format === 'json') {
                try {
                    return JSON.parse(value);
                } catch {
                    return null;
                }
            }
            return value;
        }),
        put: vi.fn(async (key, value) => {
            store.set(key, typeof value === 'string' ? value : JSON.stringify(value));
        }),
        delete: vi.fn(async (key) => {
            store.delete(key);
        }),
        _store: store,
    };
}

describe('OAuth callback runtime enrichment markers', () => {
    let handleOAuthRoutes;
    let env;
    let tenant;
    let pendingWaitUntil;
    let executeWorkflowMock;

    beforeEach(async () => {
        vi.resetModules();
        pendingWaitUntil = [];

        vi.doMock('../../src/oauth/oauth-integration.mjs', () => ({
            OAuthIntegration: class {
                async handleCallback() {
                    return {
                        success: true,
                        provider: 'gsc',
                        userId: 'user@test.com',
                        tokenBundle: JSON.stringify({
                            encryptedTokens: 'enc-token-bundle',
                            expiresAt: Date.now() + 3600000,
                            userId: 'user@test.com',
                            scope: 'https://www.googleapis.com/auth/webmasters.readonly',
                            connectedAt: new Date().toISOString(),
                        }),
                    };
                }
            },
            formatOAuthSuccessResponse: () => ({
                status: 200,
                html: '<html>ok</html>',
                json: { success: true },
            }),
            formatOAuthErrorResponse: ({ code, message }, { status = 400 } = {}) => ({
                status,
                html: `<html>${code}:${message}</html>`,
                json: { error: code, message },
            }),
        }));

        vi.doMock('../../src/oauth/audit-logger.mjs', () => ({
            OAuthAuditLogger: class {
                async log() { }
            },
        }));

        vi.doMock('../../src/workers/session.mjs', () => ({
            createSession: vi.fn(async () => ({
                sessionId: 'session-1',
                cookieHeader: 'sessionId=session-1; Path=/; HttpOnly',
            })),
            destroySession: vi.fn(async () => 'sessionId=; Max-Age=0; Path=/'),
            getSessionUser: vi.fn(async () => null),
            userSiteId: (email) => `user:${email}`,
            createRememberCookie: vi.fn(async () => 'remember=1; Path=/; Max-Age=2592000'),
            clearRememberCookie: vi.fn(async () => 'remember=; Max-Age=0; Path=/'),
        }));

        vi.doMock('../../src/workers/payment-handler.mjs', () => ({
            fulfillPurchase: vi.fn(async () => ({ success: true })),
            getSubscription: vi.fn(async () => null),
        }));

        vi.doMock('../../src/workers/journey-tracker.mjs', () => ({
            logJourneyEvent: vi.fn(async () => { }),
            JOURNEY_EVENTS: {
                OAUTH_STARTED: 'oauth_started',
                OAUTH_FAILED: 'oauth_failed',
                SESSION_CREATED: 'session_created',
                OAUTH_COMPLETED: 'oauth_completed',
                DISCONNECT: 'disconnect',
            },
        }));

        vi.doMock('../../src/workers/affiliate-handler.mjs', () => ({
            _emitMarketingEvent: vi.fn(async () => { }),
        }));

        vi.doMock('../../src/sharing/share-events.mjs', () => ({
            getShareAttribution: vi.fn(() => null),
            clearShareAttributionCookie: vi.fn(() => 'share_ref=; Max-Age=0; Path=/'),
            emitShareEvent: vi.fn(async () => { }),
        }));

        vi.doMock('../../src/ai/analytics-orchestrator.mjs', () => ({
            createAnalyticsOrchestrator: vi.fn(() => ({
                executeWorkflow: executeWorkflowMock,
            })),
        }));

        vi.doMock('../../src/database/platform-api-tracker.mjs', () => ({
            isWithinPlatformBudget: vi.fn(async () => true),
            logPlatformApiUsage: vi.fn(async () => { }),
        }));

        vi.doMock('../../src/ai/ai-engine-client.mjs', () => ({
            createAiEngineClient: vi.fn(() => ({
                enabled: false,
            })),
        }));

        const kv = createKvMock();
        executeWorkflowMock = vi.fn(async () => { });
        env = {
            KV_ANALYTICS: kv,
            KV_SESSIONS: kv,
            DB: {},
        };

        tenant = {
            siteId: 'test-site-001',
            config: {},
            getSiteUrl() {
                return 'sc-domain:test.example.com';
            },
        };

        const mod = await import('../../src/workers/oauth-handler.mjs');
        handleOAuthRoutes = mod.handleOAuthRoutes;
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('writes done and timestamp markers and clears pending after callback runtime flow', async () => {
        await env.KV_ANALYTICS.put('user:user@test.com:first-connect-enrichment-pending', '1');

        const ctx = {
            waitUntil: vi.fn((promise) => {
                pendingWaitUntil.push(Promise.resolve(promise));
            }),
        };

        const request = new Request('https://test.example.com/api/oauth/google/callback?code=code-1&state=state-1', {
            method: 'GET',
            headers: {
                Accept: 'application/json',
            },
        });

        const response = await handleOAuthRoutes(request, env, tenant, false, ctx);
        expect(response.status).toBe(200);
        expect(ctx.waitUntil).toHaveBeenCalled();

        await Promise.all(pendingWaitUntil);

        const done = await env.KV_ANALYTICS.get('user:user@test.com:first-connect-enrichment-done');
        const ts = await env.KV_ANALYTICS.get('user:user@test.com:first-connect-enrichment-ts');
        const pending = await env.KV_ANALYTICS.get('user:user@test.com:first-connect-enrichment-pending');

        expect(done).toBe('1');
        expect(typeof ts).toBe('string');
        expect(ts.length).toBeGreaterThan(0);
        expect(pending).toBeNull();
    });

    it('keeps pending marker and writes incomplete status when budget is unavailable', async () => {
        await env.KV_ANALYTICS.put('user:user@test.com:first-connect-enrichment-pending', '1');

        const tracker = await import('../../src/database/platform-api-tracker.mjs');
        tracker.isWithinPlatformBudget.mockResolvedValue(false);

        const ctx = {
            waitUntil: vi.fn((promise) => {
                pendingWaitUntil.push(Promise.resolve(promise));
            }),
        };

        const request = new Request('https://test.example.com/api/oauth/google/callback?code=code-1&state=state-1', {
            method: 'GET',
            headers: {
                Accept: 'application/json',
            },
        });

        const response = await handleOAuthRoutes(request, env, tenant, false, ctx);
        expect(response.status).toBe(200);

        await Promise.all(pendingWaitUntil);

        const done = await env.KV_ANALYTICS.get('user:user@test.com:first-connect-enrichment-done');
        const pending = await env.KV_ANALYTICS.get('user:user@test.com:first-connect-enrichment-pending');
        const status = await env.KV_ANALYTICS.get('user:user@test.com:first-connect-enrichment-status', 'json');

        expect(done).toBeNull();
        expect(pending).toBe('1');
        expect(status?.completed).toBe(false);
        expect(status?.reason).toBe('budget_unavailable');
    });

    it('persists canonical encrypted token bundle for user-scoped key', async () => {
        const ctx = {
            waitUntil: vi.fn((promise) => {
                pendingWaitUntil.push(Promise.resolve(promise));
            }),
        };

        const request = new Request('https://test.example.com/api/oauth/google/callback?code=code-1&state=state-1', {
            method: 'GET',
            headers: {
                Accept: 'application/json',
            },
        });

        const response = await handleOAuthRoutes(request, env, tenant, false, ctx);
        expect(response.status).toBe(200);

        const stored = await env.KV_ANALYTICS.get('user:user@test.com:oauth:gsc:tokens', 'json');
        expect(stored).toBeTruthy();
        expect(stored.encryptedTokens).toBeDefined();
        expect(stored.access_token).toBeUndefined();
        expect(stored.refresh_token).toBeUndefined();
        expect(stored.accessToken).toBeUndefined();
        expect(stored.refreshToken).toBeUndefined();
    });

    it('skips host-tenant refresh-only extraction in saas mode', async () => {
        env.DEPLOY_MODE = 'saas';

        const ctx = {
            waitUntil: vi.fn((promise) => {
                pendingWaitUntil.push(Promise.resolve(promise));
            }),
        };

        const request = new Request('https://test.example.com/api/oauth/google/callback?code=code-1&state=state-1', {
            method: 'GET',
            headers: {
                Accept: 'application/json',
            },
        });

        const response = await handleOAuthRoutes(request, env, tenant, false, ctx);
        expect(response.status).toBe(200);

        await Promise.all(pendingWaitUntil);

        expect(executeWorkflowMock).not.toHaveBeenCalledWith('refresh-only', expect.anything());
    });
});
