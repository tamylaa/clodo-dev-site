import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * Staleness Guard — Unit Tests
 *
 * Tests the cron:last-daily-success KV tracking and staleness warning
 * in the scheduled handler (index-notification.mjs).
 */

let scheduled;

// We need to mock the heavy imports that scheduled() pulls in.
// The function lives in index-notification.mjs — we mock at the module level.
beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();

  // Pin time to 09:00 UTC so _isTenantDailyScheduleNow() returns true for daily cron
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-02-22T09:00:00Z'));

  // Mock the framework logger
  vi.doMock('@tamyla/clodo-framework', () => ({
    createLogger: () => ({
      info: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
    }),
  }));

  // Mock orchestrator
  vi.doMock('../../src/ai/analytics-orchestrator.mjs', () => ({
    createAnalyticsOrchestrator: () => ({
      executeWorkflow: vi.fn(async () => ({})),
    }),
  }));

  // Mock feature flags
  vi.doMock('../../src/ai/feature-flags.mjs', () => ({
    createAnalyticsFeatureFlags: () => ({
      shouldUseParallelProcessing: vi.fn(async () => false),
    }),
  }));

  // Mock config manager
  vi.doMock('../../src/ai/config-manager.mjs', () => ({
    createAnalyticsConfigManager: () => ({
      getSiteConfig: vi.fn(async () => ({ siteUrl: 'https://test.dev', contacts: [] })),
    }),
  }));

  // Mock notifications
  vi.doMock('../../src/notifications/index.js', () => ({
    parseContactsFromEnv: () => [],
  }));

  // Mock action tracker
  vi.doMock('../../src/ai/action-tracker.mjs', () => ({
    createActionTracker: () => ({}),
  }));

  // Mock dashboard-actions, api-routes, admin-routes
  vi.doMock('../../src/api/dashboard-actions.mjs', () => ({
    handleDashboardActions: vi.fn(),
  }));
  vi.doMock('../../src/workers/routes/api-routes.mjs', () => ({
    handleActionRoutes: vi.fn(),
    handleFeedbackRoutes: vi.fn(),
    handleAnalyticsAPI: vi.fn(),
    handleAIRoutes: vi.fn(),
    loadLatestAnalyticsData: vi.fn(),
  }));
  vi.doMock('../../src/workers/routes/admin-routes.mjs', () => ({
    handleDataManagementRoutes: vi.fn(),
    handleTestRoutes: vi.fn(),
    handleLegacyDashboard: vi.fn(),
  }));

  // Content analyzer mock (for auto-crawl)
  vi.doMock('../../src/extractors/content-analyzer.mjs', () => ({
    analyzePages: vi.fn(async () => ({})),
  }));

  // Mock OAuth handler
  vi.doMock('../../src/auth/oauth-handler.mjs', () => ({
    handleOAuthRoutes: vi.fn(),
  }));

  // Mock payment handler
  vi.doMock('../../src/api/payment-handler.mjs', () => ({
    handleBillingPage: vi.fn(),
    handleCheckout: vi.fn(),
    handlePaymentVerify: vi.fn(),
    handleCouponValidate: vi.fn(),
    handlePortal: vi.fn(),
    handleStripeWebhook: vi.fn(),
    handleRazorpayWebhook: vi.fn(),
    handleBillingStatus: vi.fn(),
    checkSubscriptionStatus: vi.fn(),
    consumeCredits: vi.fn(),
    getCredits: vi.fn(),
  }));

  // Mock auth gate page
  vi.doMock('../../src/render/shared/auth-gate-entry.mjs', () => ({
    serveAuthGatePage: vi.fn(),
  }));

  // Mock session
  vi.doMock('../../src/workers/session.mjs', () => ({
    getSessionUser: vi.fn(async () => null),
    createSession: vi.fn(),
    destroySession: vi.fn(),
    userSiteId: vi.fn(() => 'test-site'),
  }));

  // Mock tenant context — return a single test tenant
  vi.doMock('@internal/cloudflare-wl-platform/tenancy', () => ({
    resolveTenantContext: vi.fn(),
    resolveTenantContextForSite: vi.fn(async (env, siteId) => ({
      siteId,
      domain: 'test.dev',
      displayName: 'Test Site',
      env,
      config: {},
      deployMode: 'dedicated',
      kvKey: (k) => k,
      kvGet: async (k, type) => env.KV_ANALYTICS.get(k, type),
      kvPut: async (k, v, opts) => env.KV_ANALYTICS.put(k, v, opts),
      kvDelete: async (k) => env.KV_ANALYTICS.delete(k),
      getSiteUrl: () => 'https://test.dev',
    })),
    listAllTenants: vi.fn(async () => ['test.dev']),
  }));

  // Mock tenant API
  vi.doMock('../../src/tenancy/tenant-api.mjs', () => ({
    handleTenantRoutes: vi.fn(),
  }));

  // Mock lifecycle emails / user comms
  vi.doMock('../../src/notifications/lifecycle-emails.mjs', () => ({}));
  vi.doMock('../../src/notifications/user-comms.mjs', () => ({
    processLifecycleEmails: vi.fn(async () => ({})),
    sendWelcomeEmail: vi.fn(async () => ({})),
    saveEmailPreferences: vi.fn(async () => ({})),
    getEmailPreferences: vi.fn(async () => ({})),
  }));

  // Mock discovery + enrichment (avoid real HTTP calls during tests)
  vi.doMock('../../src/outbound/prospect-discovery.mjs', () => ({
    runDiscovery: vi.fn(async () => ({
      batchId: 'disc-mock',
      totalFound: 0,
      totalStored: 0,
      totalDuplicates: 0,
      totalErrors: 0,
      durationMs: 1,
      sources: {},
    })),
  }));
  vi.doMock('../../src/outbound/prospect-enrichment.mjs', () => ({
    enrichBatch: vi.fn(async () => ({
      enriched: 0,
      total: 0,
      emailsFound: 0,
      qualified: 0,
    })),
  }));

  const mod = await import('../../src/workers/index-notification.mjs');
  scheduled = mod.scheduled;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function makeEnv(kvOverrides = {}) {
  const store = new Map();
  return {
    SITE_URL: 'https://test.dev',
    ADMIN_TOKEN: 'tok',
    KV_ANALYTICS: {
      get: vi.fn(async (k, format) => {
        const val = store.get(k) ?? null;
        if (format === 'json' && val) return JSON.parse(val);
        return val;
      }),
      put: vi.fn(async (k, v, opts) => store.set(k, v)),
      delete: vi.fn(async (k) => store.delete(k)),
      list: vi.fn(async () => ({ keys: [] })),
      _store: store,
      ...kvOverrides,
    },
    R2_ANALYTICS: {
      get: vi.fn(async () => null),
      put: vi.fn(async () => { }),
      list: vi.fn(async () => ({ objects: [], truncated: false })),
    },
  };
}

describe('Staleness Guard (scheduled handler)', () => {
  it('reads cron:last-daily-success before running daily workflow', async () => {
    const env = makeEnv();
    const ctx = { waitUntil: vi.fn() };

    await scheduled({ cron: '0 9 * * *' }, env, ctx);

    // KV.get should have been called with 'cron:last-daily-success'
    const getCalls = env.KV_ANALYTICS.get.mock.calls.map(c => c[0]);
    expect(getCalls).toContain('cron:last-daily-success');
  });

  it('writes cron:last-daily-success after successful daily run', async () => {
    const env = makeEnv();
    const ctx = { waitUntil: vi.fn() };

    await scheduled({ cron: '0 9 * * *' }, env, ctx);

    // Check that put was called with the key
    const putCalls = env.KV_ANALYTICS.put.mock.calls;
    const successPut = putCalls.find(c => c[0] === 'cron:last-daily-success');
    expect(successPut).toBeDefined();
    // Value should be an ISO timestamp
    expect(successPut[1]).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    // Should have a TTL (30 days — P1 fix for cron tracking TTL)
    expect(successPut[2]?.expirationTtl).toBe(86400 * 30);
  });

  it('logs warning when last run was more than 26 hours ago', async () => {
    const env = makeEnv();
    const ctx = { waitUntil: vi.fn() };
    const warnSpy = vi.spyOn(console, 'warn');

    // Set last run to 30 hours ago
    const staleDate = new Date(Date.now() - 30 * 60 * 60 * 1000).toISOString();
    env.KV_ANALYTICS._store.set('cron:last-daily-success', staleDate);

    await scheduled({ cron: '0 9 * * *' }, env, ctx);

    // Should have logged a staleness warning
    const warnings = warnSpy.mock.calls.map(c => c[0]);
    expect(warnings.some(w => typeof w === 'string' && w.includes('Stale data detected'))).toBe(true);
  });

  it('does not log warning when last run was recent', async () => {
    const env = makeEnv();
    const ctx = { waitUntil: vi.fn() };
    const warnSpy = vi.spyOn(console, 'warn');

    // Set last run to 23 hours ago (within threshold)
    const recentDate = new Date(Date.now() - 23 * 60 * 60 * 1000).toISOString();
    env.KV_ANALYTICS._store.set('cron:last-daily-success', recentDate);

    await scheduled({ cron: '0 9 * * *' }, env, ctx);

    const warnings = warnSpy.mock.calls.map(c => c[0]);
    expect(warnings.some(w => typeof w === 'string' && w.includes('Stale data detected'))).toBe(false);
  });

  it('does not check staleness for weekly/monthly cron', async () => {
    const env = makeEnv();
    const ctx = { waitUntil: vi.fn() };

    await scheduled({ cron: '0 3 * * 7' }, env, ctx);

    const getCalls = env.KV_ANALYTICS.get.mock.calls.map(c => c[0]);
    expect(getCalls).not.toContain('cron:last-daily-success');
  });
});
