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
  vi.doMock('../../src/workers/dashboard-actions.mjs', () => ({
    handleDashboardActions: vi.fn(),
  }));
  vi.doMock('../../src/workers/api-routes.mjs', () => ({
    handleActionRoutes: vi.fn(),
    handleFeedbackRoutes: vi.fn(),
    handleAnalyticsAPI: vi.fn(),
    handleAIRoutes: vi.fn(),
    loadLatestAnalyticsData: vi.fn(),
  }));
  vi.doMock('../../src/workers/admin-routes.mjs', () => ({
    handleDataManagementRoutes: vi.fn(),
    handleTestRoutes: vi.fn(),
    handleLegacyDashboard: vi.fn(),
  }));

  // Content analyzer mock (for auto-crawl)
  vi.doMock('../../src/extractors/content-analyzer.mjs', () => ({
    analyzePages: vi.fn(async () => ({})),
  }));

  const mod = await import('../../src/workers/index-notification.mjs');
  scheduled = mod.scheduled;
});

afterEach(() => {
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
      put: vi.fn(async () => {}),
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
    // Should have a TTL
    expect(successPut[2]?.expirationTtl).toBe(86400 * 7);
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
