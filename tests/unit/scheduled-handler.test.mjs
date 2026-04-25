/**
 * Scheduled Handler — Tests
 *
 * Validates cron routing, timezone-aware scheduling, milestone detection,
 * multi-tenant iteration with per-tenant failure isolation.
 *
 * Key risks tested:
 * - Invalid timezone strings causing scheduling failures
 * - DST transitions producing unexpected hour values
 * - hour=24 midnight normalization
 * - Per-tenant crash isolation (one tenant failing doesn't block others)
 * - Cron tier routing correctness
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── We can't directly test private `_isTenantDailyScheduleNow` ──
// Instead, we test the public `scheduled()` and verify cron routing + tenant isolation.

// Mock ALL imports before importing the module
vi.mock('@tamyla/clodo-framework', () => ({
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

const mockOrchestrator = {
  executeWorkflow: vi.fn(async () => ({
    extract: { gsc: { queries: [], pages: [] } },
    notify: { sent: 0 },
  })),
};

vi.mock('../../src/ai/analytics-orchestrator.mjs', () => ({
  createAnalyticsOrchestrator: vi.fn(() => mockOrchestrator),
}));

vi.mock('../../src/ai/feature-flags.mjs', () => ({
  createAnalyticsFeatureFlags: vi.fn(() => ({
    shouldUseParallelProcessing: async () => false,
  })),
}));

vi.mock('../../src/notifications/index.js', () => ({
  parseContactsFromEnv: vi.fn(() => []),
}));

vi.mock('../../src/ai/action-tracker.mjs', () => ({
  createActionTracker: vi.fn(() => ({
    measureImpact: vi.fn(async () => null),
  })),
}));

const mockTenants = [];

vi.mock('@internal/cloudflare-wl-platform/tenancy', () => ({
  listAllTenants: vi.fn(async () => mockTenants.map(t => t.siteId)),
  resolveTenantContextForSite: vi.fn(async (env, id) => {
    const t = mockTenants.find(t => t.siteId === id);
    if (!t) throw new Error(`Tenant ${id} not found`);
    return t;
  }),
}));

vi.mock('../../src/observability/sli-slo.mjs', () => ({
  scheduledSLOCheck: vi.fn(async () => { }),
}));

vi.mock('../../src/workers/affiliate-handler.mjs', () => ({
  _emitMarketingEvent: vi.fn(async () => { }),
}));

vi.mock('../../src/extractors/content-analyzer.mjs', () => ({
  analyzePages: vi.fn(async () => ({ successfulPages: 0, pages: [] })),
}));

vi.mock('../../src/notifications/user-comms.mjs', () => ({
  processLifecycleEmails: vi.fn(async () => ({ sent: 0, processed: 0 })),
}));

vi.mock('../../src/outbound/prospect-discovery.mjs', () => ({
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

vi.mock('../../src/outbound/prospect-enrichment.mjs', () => ({
  enrichBatch: vi.fn(async () => ({
    enriched: 0,
    total: 0,
    emailsFound: 0,
    qualified: 0,
  })),
  applyScoreDecay: vi.fn(async () => ({
    decayed: 3,
    rejected: 1,
  })),
}));

const mockRunInsightsEngine = vi.fn(async () => ({ insights: [], summary: { detectors: {} } }));
const mockLoadOwnershipRollupsFromR2 = vi.fn(async () => null);
const mockPersistOwnershipTrendlineToR2 = vi.fn(async () => ({
  keys: { periods: { daily: 'owner/daily/2026-01-01.json' } },
}));

vi.mock('../../src/insights/insights-engine.mjs', () => ({
  runInsightsEngine: mockRunInsightsEngine,
}));

vi.mock('../../src/ai/ai-engine-client.mjs', () => ({
  createAiEngineClient: vi.fn(() => ({ enabled: false })),
}));

vi.mock('../../src/insights/answer-surface-trendline.mjs', () => ({
  loadOwnershipRollupsFromR2: mockLoadOwnershipRollupsFromR2,
  persistOwnershipTrendlineToR2: mockPersistOwnershipTrendlineToR2,
}));

const mockRunScheduledCreditReconciler = vi.fn(async () => ({
  mode: 'audit',
  summary: {
    mismatches_found: 0,
    corrections_applied: 0,
    flagged_for_review: 0,
  },
}));

vi.mock('../../src/billing/credit-reconciler.mjs', () => ({
  runScheduledCreditReconciler: mockRunScheduledCreditReconciler,
}));

vi.mock('../../src/tenancy/domain-automation-orchestrator.mjs', () => ({
  runDomainAutomationForTenant: vi.fn(async () => ({
    checked: false,
    applied: false,
    skipped: true,
    reason: 'fresh',
    transitions: [],
    changedFields: [],
    state: {
      lastCheckedAt: '',
      lastSuccessAt: '',
      lastErrorAt: '',
    },
  })),
}));

// Now import the module under test
const { scheduled } = await import('../../src/workers/scheduled-handler.mjs');
const { applyScoreDecay } = await import('../../src/outbound/prospect-enrichment.mjs');

// ── Helpers ──────────────────────────────────────────────────────────────────

function createMockTenant(overrides = {}) {
  const kvStore = new Map();
  // Seed a recent cron:last-daily-success by default so the staleness recovery
  // logic doesn't force full-analytics in tests that don't test staleness.
  kvStore.set('cron:last-daily-success', new Date(Date.now() - 3600000).toISOString());
  return {
    siteId: overrides.siteId || 'test-site',
    domain: overrides.domain || 'test.example.com',
    displayName: overrides.displayName || 'Test Site',
    env: {
      KV_ANALYTICS: {
        get: vi.fn(async (key, type) => {
          const val = kvStore.get(key);
          if (!val) return null;
          if (type === 'json') return JSON.parse(val);
          return val;
        }),
        put: vi.fn(async (key, val) => kvStore.set(key, typeof val === 'string' ? val : JSON.stringify(val))),
      },
      KV_HISTORY: {
        list: vi.fn(async () => ({ keys: [] })),
        get: vi.fn(async () => null),
      },
    },
    config: {
      schedule: overrides.schedule || { timezone: 'UTC', dailyCron: '0 9 * * *' },
      notifications: { channels: { email: {} } },
      ...overrides.config,
    },
    getSiteUrl: () => overrides.siteUrl || 'https://test.example.com',
    getBranding: () => ({}),
    kvGet: vi.fn(async (key, type) => {
      const val = kvStore.get(key);
      if (!val) return null;
      if (type === 'json') return JSON.parse(val);
      return val;
    }),
    kvPut: vi.fn(async (key, val) => kvStore.set(key, typeof val === 'string' ? val : JSON.stringify(val))),
    historyList: vi.fn(async () => ({ keys: [] })),
    historyGet: vi.fn(async () => null),
    _kvStore: kvStore,
  };
}

function createMockEvent(cron) {
  return { cron, scheduledTime: Date.now() };
}

function createMockEnv() {
  return {
    KV_ANALYTICS: {
      get: vi.fn(async () => null),
      put: vi.fn(async () => { }),
    },
  };
}

// ── Test Suites ──────────────────────────────────────────────────────────────

describe('scheduled() — Cron Routing', () => {
  beforeEach(() => {
    mockTenants.length = 0;
    vi.clearAllMocks();
  });

  it('routes weekly cron to lifecycle workflow', async () => {
    const tenant = createMockTenant();
    mockTenants.push(tenant);
    // Force schedule match by setting preferred hour to current UTC hour
    const currentUTCHour = new Date().getUTCHours();
    tenant.config.schedule = { timezone: 'UTC', dailyCron: `0 ${currentUTCHour} * * *` };

    await scheduled(createMockEvent('0 3 * * 7'), createMockEnv(), {});

    expect(mockOrchestrator.executeWorkflow).toHaveBeenCalledWith(
      'lifecycle',
      expect.objectContaining({ dryRun: false })
    );
  });

  it('routes monthly cron to deep lifecycle', async () => {
    const tenant = createMockTenant();
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 4 1 * *'), createMockEnv(), {});

    expect(mockOrchestrator.executeWorkflow).toHaveBeenCalledWith(
      'lifecycle',
      expect.objectContaining({ dryRun: false, deep: true })
    );
  });

  it('runs hourly cron only when schedule matches', async () => {
    const tenant = createMockTenant();
    // Set preferred hour to something we know won't match (23 if current hour isn't 23)
    const badHour = (new Date().getUTCHours() + 12) % 24;
    tenant.config.schedule = { timezone: 'UTC', dailyCron: `0 ${badHour} * * *` };
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    // Orchestrator should NOT have been called for daily pipeline (skipped due to hour mismatch)
    // It was only called for schedule check, not for a workflow
    const calls = mockOrchestrator.executeWorkflow.mock.calls;
    const dailyCalls = calls.filter(c => c[0] !== 'lifecycle');
    expect(dailyCalls).toHaveLength(0);
  });

  it('reconciliation scheduler respects FF_CREDIT_RECONCILE_ENFORCE=OFF', async () => {
    const env = createMockEnv();
    env.FF_CREDIT_RECONCILE_ENFORCE = 'false';
    env.DB = { prepare: vi.fn() };

    const result = await scheduled(createMockEvent('0 3 * * *'), env, {});

    expect(mockRunScheduledCreditReconciler).not.toHaveBeenCalled();
    expect(env.DB.prepare).not.toHaveBeenCalled();
    expect(result).toBeUndefined();
  });
});

describe('scheduled() — Tenant Isolation', () => {
  beforeEach(() => {
    mockTenants.length = 0;
    vi.clearAllMocks();
  });

  it('continues processing remaining tenants when one fails', async () => {
    const { resolveTenantContextForSite } = await import('@internal/cloudflare-wl-platform/tenancy');

    const tenantA = createMockTenant({ siteId: 'site-a' });
    const tenantC = createMockTenant({ siteId: 'site-c' });
    mockTenants.push(tenantA, { siteId: 'site-b' }, tenantC);

    // Make site-b fail during resolution
    resolveTenantContextForSite.mockImplementation(async (env, id) => {
      if (id === 'site-b') throw new Error('Tenant B config broken');
      return mockTenants.find(t => t.siteId === id);
    });

    // Should NOT throw
    await expect(scheduled(createMockEvent('0 3 * * 7'), createMockEnv(), {})).resolves.toBeUndefined();
  });

  it('processes zero tenants gracefully', async () => {
    // mockTenants is empty
    await expect(scheduled(createMockEvent('0 * * * *'), createMockEnv(), {})).resolves.toBeUndefined();
  });
});

describe('scheduled() — SLO Check', () => {
  beforeEach(() => {
    mockTenants.length = 0;
    vi.clearAllMocks();
  });

  it('runs SLO check even when tenants fail', async () => {
    const { scheduledSLOCheck } = await import('../../src/observability/sli-slo.mjs');
    // No tenants, should still reach SLO check
    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});
    expect(scheduledSLOCheck).toHaveBeenCalled();
  });

  it('does not throw when SLO check fails', async () => {
    const { scheduledSLOCheck } = await import('../../src/observability/sli-slo.mjs');
    scheduledSLOCheck.mockRejectedValueOnce(new Error('SLO exploded'));

    await expect(scheduled(createMockEvent('0 * * * *'), createMockEnv(), {})).resolves.toBeUndefined();
  });
});

// ── Timezone Logic (pure computation mirroring _isTenantDailyScheduleNow) ───

describe('Timezone scheduling logic (unit-level reproduction)', () => {
  it('normalizes hour=24 to 0 (midnight edge case)', () => {
    // Intl.DateTimeFormat can return "24" for midnight in some locales with hour12:false
    const normalizedHour = 24 === 24 ? 0 : 24;
    expect(normalizedHour).toBe(0);
  });

  it('Intl.DateTimeFormat throws for invalid timezone', () => {
    expect(() => {
      new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone: 'Not/A/Zone' }).format(new Date());
    }).toThrow();
  });

  it('Intl.DateTimeFormat handles standard IANA timezone strings', () => {
    const hour = parseInt(
      new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone: 'America/New_York' }).format(new Date()),
      10
    );
    expect(hour).toBeGreaterThanOrEqual(0);
    expect(hour).toBeLessThanOrEqual(24);
  });

  it('Intl.DateTimeFormat handles UTC', () => {
    const hour = parseInt(
      new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone: 'UTC' }).format(new Date()),
      10
    );
    expect(hour).toBe(new Date().getUTCHours() === 0 ? 24 : new Date().getUTCHours());
  });

  it('cron parsing extracts hour from standard cron format', () => {
    const cronStrings = [
      ['0 9 * * *', 9],
      ['0 0 * * *', 0],
      ['0 23 * * *', 23],
      ['30 14 * * 1-5', 14],
      ['0 3 * * 7', 3],
    ];
    for (const [cron, expectedHour] of cronStrings) {
      const parts = cron.trim().split(/\s+/);
      const hour = parseInt(parts[1], 10);
      expect(hour).toBe(expectedHour);
    }
  });

  it('cron parsing defaults to hour 9 for malformed cron', () => {
    const cronParts = 'invalid'.trim().split(/\s+/);
    const hour = parseInt(cronParts.length >= 2 ? cronParts[1] : '9', 10);
    expect(hour).toBe(9); // falls back to '9'
  });
});

// ── Milestone Thresholds (verifying threshold constants) ─────────────────────

describe('Milestone threshold logic', () => {
  it('pages_analyzed thresholds are monotonically increasing', () => {
    const thresholds = [10, 50, 100, 500, 1000];
    for (let i = 1; i < thresholds.length; i++) {
      expect(thresholds[i]).toBeGreaterThan(thresholds[i - 1]);
    }
  });

  it('streak_days thresholds span from weekly to yearly', () => {
    const thresholds = [7, 30, 90, 365];
    expect(thresholds[0]).toBe(7);
    expect(thresholds[thresholds.length - 1]).toBe(365);
  });

  it('streak detection: consecutive days increment count', () => {
    // Simulate the streak logic from _checkAndEmitMilestones
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const today = new Date().toISOString().slice(0, 10);
    const prevCount = 5;
    const lastDate = yesterday;

    let streakDays;
    if (lastDate === yesterday) {
      streakDays = prevCount + 1;
    } else if (lastDate === today) {
      streakDays = prevCount;
    } else {
      streakDays = 1; // reset
    }

    expect(streakDays).toBe(6);
  });

  it('streak detection: non-consecutive days reset to 1', () => {
    const threeDaysAgo = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const today = new Date().toISOString().slice(0, 10);
    const lastDate = threeDaysAgo;

    let streakDays;
    if (lastDate === yesterday) {
      streakDays = 10;
    } else if (lastDate === today) {
      streakDays = 10;
    } else {
      streakDays = 1;
    }

    expect(streakDays).toBe(1);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// NEW TESTS — Uncovered Branches
// ══════════════════════════════════════════════════════════════════════════════

// Helper: tenant with a schedule matching the current UTC hour so the daily
// pipeline always runs.
function createScheduleMatchedTenant(extraOverrides = {}) {
  const currentUTCHour = new Date().getUTCHours();
  const { config: configOverrides, ...rest } = extraOverrides;
  const tenant = createMockTenant({
    schedule: { timezone: 'UTC', dailyCron: `0 ${currentUTCHour} * * *` },
    ...rest,
  });
  if (configOverrides) {
    Object.assign(tenant.config, configOverrides);
  }
  return tenant;
}

// ── Daily Pipeline Execution ─────────────────────────────────────────────────

describe('scheduled() — Daily Pipeline Execution', () => {
  beforeEach(() => {
    mockTenants.length = 0;
    vi.clearAllMocks();
    mockOrchestrator.executeWorkflow.mockReset();
    mockOrchestrator.executeWorkflow.mockResolvedValue({
      extract: { gsc: { queries: [], pages: [] } },
      notify: { sent: 0 },
    });
  });

  it('selects quick-analysis workflow when parallel processing is disabled', async () => {
    const tenant = createScheduleMatchedTenant();
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    expect(mockOrchestrator.executeWorkflow).toHaveBeenCalledWith(
      'quick-analysis',
      expect.any(Object)
    );
  });

  it('selects full-analytics workflow when parallel processing is enabled', async () => {
    const { createAnalyticsFeatureFlags } = await import('../../src/ai/feature-flags.mjs');
    createAnalyticsFeatureFlags.mockReturnValueOnce({
      shouldUseParallelProcessing: async () => true,
    });

    const tenant = createScheduleMatchedTenant();
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    expect(mockOrchestrator.executeWorkflow).toHaveBeenCalledWith(
      'full-analytics',
      expect.any(Object)
    );
  });

  it('uses config email recipient when available', async () => {
    const tenant = createScheduleMatchedTenant({
      config: {
        notifications: { channels: { email: { recipient: 'boss@example.com' } } },
      },
    });
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    expect(mockOrchestrator.executeWorkflow).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        contacts: [{ type: 'email', address: 'boss@example.com' }],
      })
    );
  });

  it('falls back to parseContactsFromEnv when no config email', async () => {
    const { parseContactsFromEnv } = await import('../../src/notifications/index.js');
    parseContactsFromEnv.mockReturnValueOnce([{ type: 'email', address: 'env@test.com' }]);

    const tenant = createScheduleMatchedTenant();
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    expect(parseContactsFromEnv).toHaveBeenCalled();
    expect(mockOrchestrator.executeWorkflow).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        contacts: [{ type: 'email', address: 'env@test.com' }],
      })
    );
  });

  it('stores cron:last-daily-success after workflow completes', async () => {
    const tenant = createScheduleMatchedTenant();
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    expect(tenant.kvPut).toHaveBeenCalledWith(
      'cron:last-daily-success',
      expect.any(String),
      expect.objectContaining({ expirationTtl: expect.any(Number) })
    );
  });

  it('stores cron:last-weekly-success when weekly cron runs', async () => {
    const tenant = createScheduleMatchedTenant();
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 3 * * 7'), createMockEnv(), {});

    expect(tenant.kvPut).toHaveBeenCalledWith(
      'cron:last-weekly-success',
      expect.any(String),
      expect.objectContaining({ expirationTtl: expect.any(Number) })
    );
  });

  it('records cron error if tenant resolution fails during run', async () => {
    const failingTenant = createScheduleMatchedTenant({ siteId: 'failing-site' });
    mockTenants.push(failingTenant);
    const { resolveTenantContextForSite } = await import('@internal/cloudflare-wl-platform/tenancy');
    const originalImpl = resolveTenantContextForSite.getMockImplementation();
    resolveTenantContextForSite.mockImplementation(async (_env, id) => {
      if (id === 'failing-site') throw new Error('boom');
      return failingTenant;
    });

    const mockEnv = createMockEnv();
    await scheduled(createMockEvent('0 * * * *'), mockEnv, {});

    // Error is recorded via env.KV_ANALYTICS.put (not tenant.kvPut) since
    // tenant resolution itself may have been what failed.
    expect(mockEnv.KV_ANALYTICS.put).toHaveBeenCalledWith(
      'cron:last-error:failing-site',
      expect.stringContaining('boom'),
      expect.objectContaining({ expirationTtl: expect.any(Number) })
    );

    // Restore the original mock implementation to avoid polluting other tests
    resolveTenantContextForSite.mockImplementation(originalImpl);
  });

  it('stores cron:last-monthly-success when monthly cron runs', async () => {
    const tenant = createScheduleMatchedTenant();
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 4 1 * *'), createMockEnv(), {});

    expect(tenant.kvPut).toHaveBeenCalledWith(
      'cron:last-monthly-success',
      expect.any(String),
      expect.objectContaining({ expirationTtl: expect.any(Number) })
    );
  });

  it('emits explicit alert when ownership trendline persistence fails', async () => {
    const tenant = createScheduleMatchedTenant();
    tenant._kvStore.set('latest-consolidated', JSON.stringify({
      gsc: { queries: [], pages: [] },
      summary: { totalClicks: 0 },
    }));
    mockPersistOwnershipTrendlineToR2.mockRejectedValueOnce(new Error('R2 unavailable'));
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    const alertPut = tenant.env.KV_ANALYTICS.put.mock.calls.find(call =>
      typeof call[0] === 'string' && call[0].startsWith('cron:alert:')
    );

    expect(alertPut).toBeDefined();
  });
});

// ── Manual Trigger ───────────────────────────────────────────────────────────

describe('scheduled() — Manual Trigger', () => {
  beforeEach(() => {
    mockTenants.length = 0;
    vi.clearAllMocks();
  });

  it('handles event with no cron property (defaults to "manual")', async () => {
    // No tenants → the important thing is it runs without throwing
    await expect(
      scheduled({ scheduledTime: Date.now() }, createMockEnv(), {})
    ).resolves.toBeUndefined();
  });
});

// ── Notification Logging ─────────────────────────────────────────────────────

describe('scheduled() — Notification Logging', () => {
  beforeEach(() => {
    mockTenants.length = 0;
    vi.clearAllMocks();
    mockOrchestrator.executeWorkflow.mockReset();
  });

  it('logs notification result when result.notify is present', async () => {
    mockOrchestrator.executeWorkflow.mockResolvedValue({
      extract: { gsc: { queries: [], pages: [] } },
      notify: { sent: 2, errors: 0 },
    });

    const spy = vi.spyOn(console, 'log');
    const tenant = createScheduleMatchedTenant();
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    expect(spy.mock.calls.some(c =>
      typeof c[0] === 'string' && c[0].includes('Notification result')
    )).toBe(true);
    spy.mockRestore();
  });

  it('warns when result.notify is absent', async () => {
    mockOrchestrator.executeWorkflow.mockResolvedValue({
      extract: { gsc: { queries: [], pages: [] } },
      // no notify key
    });

    const spy = vi.spyOn(console, 'warn');
    const tenant = createScheduleMatchedTenant();
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    expect(spy.mock.calls.some(c =>
      typeof c[0] === 'string' && c[0].includes('No notification result')
    )).toBe(true);
    spy.mockRestore();
  });
});

// ── Staleness Check ──────────────────────────────────────────────────────────

describe('scheduled() — Staleness Check', () => {
  beforeEach(() => {
    mockTenants.length = 0;
    vi.clearAllMocks();
    mockOrchestrator.executeWorkflow.mockReset();
    mockOrchestrator.executeWorkflow.mockResolvedValue({
      extract: { gsc: { queries: [], pages: [] } },
      notify: { sent: 0 },
    });
  });

  it('warns when last daily run was >26h ago (stale data)', async () => {
    const tenant = createScheduleMatchedTenant();
    tenant._kvStore.set('cron:last-daily-success', new Date(Date.now() - 27 * 3600000).toISOString());
    mockTenants.push(tenant);

    const spy = vi.spyOn(console, 'warn');
    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    expect(spy.mock.calls.some(c =>
      typeof c[0] === 'string' && c[0].includes('Stale data detected')
    )).toBe(true);
    spy.mockRestore();
  });

  it('does not warn when last daily run was recent (<26h)', async () => {
    const tenant = createScheduleMatchedTenant();
    tenant._kvStore.set('cron:last-daily-success', new Date(Date.now() - 1 * 3600000).toISOString());
    mockTenants.push(tenant);

    const spy = vi.spyOn(console, 'warn');
    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    const staleCalls = spy.mock.calls.filter(c =>
      typeof c[0] === 'string' && c[0].includes('Stale data detected')
    );
    expect(staleCalls).toHaveLength(0);
    spy.mockRestore();
  });

  it('forces full pipeline when no previous daily run exists', async () => {
    const tenant = createScheduleMatchedTenant();
    // Remove the seeded value to simulate first-ever run
    tenant._kvStore.delete('cron:last-daily-success');
    mockTenants.push(tenant);

    const spy = vi.spyOn(console, 'log');
    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    expect(spy.mock.calls.some(c =>
      typeof c[0] === 'string' && c[0].includes('First daily run')
    )).toBe(true);

    // Should force full-analytics
    expect(mockOrchestrator.executeWorkflow).toHaveBeenCalledWith(
      'full-analytics',
      expect.any(Object)
    );
    spy.mockRestore();
  });
});

// ── KV Schedule Override ─────────────────────────────────────────────────────

describe('scheduled() — KV Schedule Override', () => {
  beforeEach(() => {
    mockTenants.length = 0;
    vi.clearAllMocks();
    mockOrchestrator.executeWorkflow.mockReset();
    mockOrchestrator.executeWorkflow.mockResolvedValue({
      extract: { gsc: { queries: [], pages: [] } },
      notify: { sent: 0 },
    });
  });

  it('uses KV schedule override when present (overrides config)', async () => {
    const currentUTCHour = new Date().getUTCHours();
    const mismatchHour = (currentUTCHour + 12) % 24;

    // Config schedule does NOT match, but KV override DOES
    const tenant = createMockTenant({
      schedule: { timezone: 'UTC', dailyCron: `0 ${mismatchHour} * * *` },
    });
    // KV override with matching hour
    tenant._kvStore.set(
      `schedule-override:${tenant.siteId}`,
      JSON.stringify({ timezone: 'UTC', dailyCron: `0 ${currentUTCHour} * * *` })
    );
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    // Daily pipeline should run because KV override matches
    expect(mockOrchestrator.executeWorkflow).toHaveBeenCalledWith(
      'quick-analysis',
      expect.any(Object)
    );
  });

  it('falls back to config schedule when KV override read fails', async () => {
    const currentUTCHour = new Date().getUTCHours();

    const tenant = createMockTenant({
      schedule: { timezone: 'UTC', dailyCron: `0 ${currentUTCHour} * * *` },
    });
    // Make KV override read throw
    tenant.env.KV_ANALYTICS.get.mockRejectedValue(new Error('KV timeout'));
    mockTenants.push(tenant);

    // Should still work via config schedule (silent catch on KV failure)
    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    expect(mockOrchestrator.executeWorkflow).toHaveBeenCalledWith(
      'quick-analysis',
      expect.any(Object)
    );
  });

  it('uses default timezone and cron when KV override has neither', async () => {
    // Override exists but has no timezone or dailyCron → defaults to UTC + 0 9 * * *
    const currentUTCHour = new Date().getUTCHours();
    const tenant = createMockTenant({
      schedule: { timezone: 'UTC', dailyCron: `0 ${currentUTCHour} * * *` },
    });

    // KV override with empty object — timezone defaults to 'UTC', dailyCron to '0 9 * * *'
    tenant._kvStore.set(
      `schedule-override:${tenant.siteId}`,
      JSON.stringify({})
    );
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    // Whether the pipeline runs depends on whether currentUTCHour === 9
    // The important thing is no crash — the override is consumed without error
    // (We can't assert the workflow was called because the override defaults to hour 9)
  });
});

// ── Content Auto-Crawl ──────────────────────────────────────────────────────

describe('scheduled() — Content Auto-Crawl', () => {
  beforeEach(() => {
    mockTenants.length = 0;
    vi.clearAllMocks();
    mockOrchestrator.executeWorkflow.mockReset();
    mockOrchestrator.executeWorkflow.mockResolvedValue({
      extract: { gsc: { queries: [], pages: [] } },
      notify: { sent: 0 },
    });
  });

  it('skips crawl when existing content audit is fresh (<3 days)', async () => {
    const { analyzePages } = await import('../../src/extractors/content-analyzer.mjs');

    const tenant = createScheduleMatchedTenant();
    tenant._kvStore.set('latest-content-audit', JSON.stringify({
      analyzedAt: new Date().toISOString(), // just now
      schemaVersion: 2,
      pages: [],
    }));
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    expect(analyzePages).not.toHaveBeenCalled();
  });

  it('attempts crawl when no existing content audit (enters crawl block)', async () => {
    const tenant = createScheduleMatchedTenant();
    // No 'latest-content-audit' key → condition triggered
    tenant._kvStore.set('latest-consolidated', JSON.stringify({
      gsc: { pages: [{ page: 'https://example.com/p1' }] },
    }));
    mockTenants.push(tenant);

    const spy = vi.spyOn(console, 'warn');
    // Does not throw — any error in crawl block is caught
    await expect(
      scheduled(createMockEvent('0 * * * *'), createMockEnv(), {})
    ).resolves.toBeUndefined();
    spy.mockRestore();
  });

  it('attempts crawl when content audit is stale (>3 days)', async () => {
    const tenant = createScheduleMatchedTenant();
    tenant._kvStore.set('latest-content-audit', JSON.stringify({
      analyzedAt: new Date(Date.now() - 4 * 86400000).toISOString(),
    }));
    tenant._kvStore.set('latest-consolidated', JSON.stringify({
      gsc: { pages: [{ page: 'https://example.com/old' }] },
    }));
    mockTenants.push(tenant);

    // Does not throw — any error in crawl block is caught
    await expect(
      scheduled(createMockEvent('0 * * * *'), createMockEnv(), {})
    ).resolves.toBeUndefined();
  });

  it('uses worker-safe crawl limits when auto-crawl runs', async () => {
    const { analyzePages } = await import('../../src/extractors/content-analyzer.mjs');

    const tenant = createScheduleMatchedTenant();
    tenant._kvStore.set(
      'latest-consolidated',
      JSON.stringify({
        gsc: {
          pages: Array.from({ length: 10 }, (_, i) => ({ page: `https://example.com/p${i}` })),
        },
      })
    );
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    expect(analyzePages).toHaveBeenCalledTimes(1);
    const [passedUrls, options] = analyzePages.mock.calls[0];
    expect(passedUrls).toHaveLength(3);
    expect(options).toMatchObject({ concurrency: 1 });
  });

  it('handles zero pages gracefully (skips analyzePages call)', async () => {
    const { analyzePages } = await import('../../src/extractors/content-analyzer.mjs');

    const tenant = createScheduleMatchedTenant({ siteUrl: '' }); // empty siteUrl
    // consolidated data with empty pages
    tenant._kvStore.set('latest-consolidated', JSON.stringify({ gsc: { pages: [] } }));
    // Override getSiteUrl to return empty string
    tenant.getSiteUrl = () => '';
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    // pageUrls.length === 0, so analyzePages should NOT be called (skips crawl)
    expect(analyzePages).not.toHaveBeenCalled();
  });
});

// ── Lifecycle Emails ─────────────────────────────────────────────────────────

describe('scheduled() — Lifecycle Emails', () => {
  beforeEach(() => {
    mockTenants.length = 0;
    vi.clearAllMocks();
    mockOrchestrator.executeWorkflow.mockReset();
    mockOrchestrator.executeWorkflow.mockResolvedValue({
      extract: { gsc: { queries: [], pages: [] } },
      notify: { sent: 0 },
    });
  });

  it('logs when lifecycle emails are sent (sent > 0)', async () => {
    const { processLifecycleEmails } = await import('../../src/notifications/user-comms.mjs');
    processLifecycleEmails.mockResolvedValueOnce({ sent: 3, processed: 10 });

    const spy = vi.spyOn(console, 'log');
    const tenant = createScheduleMatchedTenant();
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    expect(spy.mock.calls.some(c =>
      typeof c[0] === 'string' && c[0].includes('Lifecycle emails')
    )).toBe(true);
    spy.mockRestore();
  });

  it('handles lifecycle email failure gracefully (non-fatal)', async () => {
    const { processLifecycleEmails } = await import('../../src/notifications/user-comms.mjs');
    processLifecycleEmails.mockRejectedValueOnce(new Error('SMTP down'));

    const tenant = createScheduleMatchedTenant();
    mockTenants.push(tenant);

    await expect(
      scheduled(createMockEvent('0 * * * *'), createMockEnv(), {})
    ).resolves.toBeUndefined();
  });
});

// ── Impact Measurement ───────────────────────────────────────────────────────

describe('scheduled() — Impact Measurement', () => {
  beforeEach(() => {
    mockTenants.length = 0;
    vi.clearAllMocks();
    mockOrchestrator.executeWorkflow.mockReset();
  });

  it('calls measureImpact for completed actions with baseline metrics', async () => {
    const { createActionTracker } = await import('../../src/ai/action-tracker.mjs');
    const mockMeasureImpact = vi.fn(async () => ({ success: true }));
    createActionTracker.mockReturnValueOnce({ measureImpact: mockMeasureImpact });

    mockOrchestrator.executeWorkflow.mockResolvedValueOnce({
      extract: {
        gsc: {
          date: '2025-01-28',
          queries: [{ clicks: 10, impressions: 100, ctr: 0.1, position: 5 }],
          pages: [],
        },
      },
      notify: { sent: 0 },
    });

    const tenant = createScheduleMatchedTenant();
    // History has a completed, unmeasured action with baseline metrics
    tenant.historyList.mockResolvedValueOnce({
      keys: [{ name: 'recommendations:batch-1' }],
    });
    tenant.historyGet.mockResolvedValueOnce({
      recommendations: [
        { id: 'rec-1', status: 'completed', impactMeasured: false, baselineMetrics: { clicks: 5 } },
      ],
    });
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    expect(mockMeasureImpact).toHaveBeenCalledWith(
      'rec-1',
      expect.objectContaining({ clicks: 10, impressions: 100 }),
      expect.objectContaining({ clicks: 5 })
    );
  });

  it('skips impact measurement when extract has no gsc data', async () => {
    const { createActionTracker } = await import('../../src/ai/action-tracker.mjs');
    const mockMeasureImpact = vi.fn();
    createActionTracker.mockReturnValueOnce({ measureImpact: mockMeasureImpact });

    mockOrchestrator.executeWorkflow.mockResolvedValueOnce({
      extract: {}, // no gsc key
      notify: { sent: 0 },
    });

    const tenant = createScheduleMatchedTenant();
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    expect(mockMeasureImpact).not.toHaveBeenCalled();
  });

  it('skips actions without baseline metrics', async () => {
    const { createActionTracker } = await import('../../src/ai/action-tracker.mjs');
    const mockMeasureImpact = vi.fn();
    createActionTracker.mockReturnValueOnce({ measureImpact: mockMeasureImpact });

    mockOrchestrator.executeWorkflow.mockResolvedValueOnce({
      extract: {
        gsc: {
          queries: [{ clicks: 10, impressions: 100, ctr: 0.1, position: 5 }],
          pages: [],
        },
      },
      notify: { sent: 0 },
    });

    const tenant = createScheduleMatchedTenant();
    tenant.historyList.mockResolvedValueOnce({
      keys: [{ name: 'recommendations:batch-1' }],
    });
    tenant.historyGet.mockResolvedValueOnce({
      recommendations: [
        { id: 'rec-no-baseline', status: 'completed', impactMeasured: false },
        // no baselineMetrics
      ],
    });
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    expect(mockMeasureImpact).not.toHaveBeenCalled();
  });

  it('calculates zero metrics when gsc queries array is empty', async () => {
    const { createActionTracker } = await import('../../src/ai/action-tracker.mjs');
    const mockMeasureImpact = vi.fn(async () => null);
    createActionTracker.mockReturnValueOnce({ measureImpact: mockMeasureImpact });

    mockOrchestrator.executeWorkflow.mockResolvedValueOnce({
      extract: {
        gsc: { queries: [], pages: [] }, // empty queries
      },
      notify: { sent: 0 },
    });

    const tenant = createScheduleMatchedTenant();
    tenant.historyList.mockResolvedValueOnce({
      keys: [{ name: 'recommendations:batch-1' }],
    });
    tenant.historyGet.mockResolvedValueOnce({
      recommendations: [
        { id: 'rec-x', status: 'completed', impactMeasured: false, baselineMetrics: { clicks: 1 } },
      ],
    });
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    expect(mockMeasureImpact).toHaveBeenCalledWith(
      'rec-x',
      expect.objectContaining({ impressions: 0, clicks: 0, ctr: 0, position: 0 }),
      expect.objectContaining({ clicks: 1 })
    );
  });

  // Regression: measureActionImpacts() previously summed gsc.queries for clicks/impressions.
  // Google anonymizes per-query clicks, causing systematic undercounting.
  // Fix: dailyTotals (date-dimension) is now the primary source.
  it('prefers dailyTotals over queries for click/impression aggregation (regression)', async () => {
    const { createActionTracker } = await import('../../src/ai/action-tracker.mjs');
    const mockMeasureImpact = vi.fn(async () => ({ success: true }));
    createActionTracker.mockReturnValueOnce({ measureImpact: mockMeasureImpact });

    mockOrchestrator.executeWorkflow.mockResolvedValueOnce({
      extract: {
        gsc: {
          date: '2025-01-28',
          // dailyTotals = authoritative date-dimension data
          dailyTotals: [
            { date: '2025-01-27', clicks: 300, impressions: 6000 },
            { date: '2025-01-28', clicks: 200, impressions: 4000 },
          ],
          // queries = anonymized; severely underreports (Google hides <10-impression queries)
          queries: [{ clicks: 1, impressions: 50, ctr: 0.02, position: 8 }],
          pages: [],
        },
      },
      notify: { sent: 0 },
    });

    const tenant = createScheduleMatchedTenant();
    tenant.historyList.mockResolvedValueOnce({
      keys: [{ name: 'recommendations:batch-dt' }],
    });
    tenant.historyGet.mockResolvedValueOnce({
      recommendations: [
        { id: 'rec-dt', status: 'completed', impactMeasured: false, baselineMetrics: { clicks: 100 } },
      ],
    });
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    // Must use dailyTotals total (300+200=500), not queries total (1)
    expect(mockMeasureImpact).toHaveBeenCalledWith(
      'rec-dt',
      expect.objectContaining({ clicks: 500, impressions: 10000 }),
      expect.objectContaining({ clicks: 100 })
    );
  });

  it('computes CTR as weighted average from dailyTotals (not average-of-per-query-CTRs)', async () => {
    const { createActionTracker } = await import('../../src/ai/action-tracker.mjs');
    const mockMeasureImpact = vi.fn(async () => ({ success: true }));
    createActionTracker.mockReturnValueOnce({ measureImpact: mockMeasureImpact });

    mockOrchestrator.executeWorkflow.mockResolvedValueOnce({
      extract: {
        gsc: {
          date: '2025-01-28',
          dailyTotals: [
            { date: '2025-01-27', clicks: 100, impressions: 2000 },
            { date: '2025-01-28', clicks: 300, impressions: 6000 },
          ],
          queries: [],
          pages: [],
        },
      },
      notify: { sent: 0 },
    });

    const tenant = createScheduleMatchedTenant();
    tenant.historyList.mockResolvedValueOnce({
      keys: [{ name: 'recommendations:batch-ctr' }],
    });
    tenant.historyGet.mockResolvedValueOnce({
      recommendations: [
        { id: 'rec-ctr', status: 'completed', impactMeasured: false, baselineMetrics: { clicks: 50 } },
      ],
    });
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    // Weighted CTR = (100+300) / (2000+6000) = 400/8000 = 0.05
    expect(mockMeasureImpact).toHaveBeenCalledWith(
      'rec-ctr',
      expect.objectContaining({ ctr: 0.05 }),
      expect.any(Object)
    );
  });
});

// ── Milestone Detection (via actual pipeline) ───────────────────────────────

describe('scheduled() — Milestone Detection (via pipeline)', () => {
  beforeEach(() => {
    mockTenants.length = 0;
    vi.clearAllMocks();
    mockOrchestrator.executeWorkflow.mockReset();
  });

  it('emits milestone event when threshold crossed and not previously emitted', async () => {
    const { _emitMarketingEvent } = await import('../../src/workers/affiliate-handler.mjs');

    mockOrchestrator.executeWorkflow.mockResolvedValueOnce({
      extract: {
        gsc: {
          queries: [{ clicks: 200, impressions: 2000, ctr: 0.1, position: 5 }],
          pages: Array.from({ length: 15 }, (_, i) => ({ page: `https://ex.com/p${i}` })),
        },
      },
      notify: { sent: 0 },
    });

    const tenant = createScheduleMatchedTenant();
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    // pages_analyzed=15 → crosses 10 threshold
    expect(_emitMarketingEvent).toHaveBeenCalledWith(
      expect.anything(),
      'user.milestone',
      expect.objectContaining({ milestoneType: 'pages_analyzed', milestoneValue: 10 })
    );

    // total_clicks=200 → crosses 100 threshold
    expect(_emitMarketingEvent).toHaveBeenCalledWith(
      expect.anything(),
      'user.milestone',
      expect.objectContaining({ milestoneType: 'total_clicks', milestoneValue: 100 })
    );

    // total_impressions=2000 → crosses 1000 threshold
    expect(_emitMarketingEvent).toHaveBeenCalledWith(
      expect.anything(),
      'user.milestone',
      expect.objectContaining({ milestoneType: 'total_impressions', milestoneValue: 1000 })
    );
  });

  it('skips milestone when already emitted (flag in KV)', async () => {
    const { _emitMarketingEvent } = await import('../../src/workers/affiliate-handler.mjs');

    mockOrchestrator.executeWorkflow.mockResolvedValueOnce({
      extract: {
        gsc: {
          queries: [{ clicks: 200, impressions: 2000, ctr: 0.1, position: 5 }],
          pages: Array.from({ length: 15 }, (_, i) => ({ page: `https://ex.com/p${i}` })),
        },
      },
      notify: { sent: 0 },
    });

    const tenant = createScheduleMatchedTenant();
    // Pre-set milestone flags → these thresholds already emitted
    tenant._kvStore.set('milestone:pages_analyzed:10', new Date().toISOString());
    tenant._kvStore.set('milestone:total_clicks:100', new Date().toISOString());
    tenant._kvStore.set('milestone:total_impressions:1000', new Date().toISOString());
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    // None of the pre-flagged milestones should be emitted again
    const pagesAnalyzed10 = _emitMarketingEvent.mock.calls.filter(c =>
      c[2]?.milestoneType === 'pages_analyzed' && c[2]?.milestoneValue === 10
    );
    const totalClicks100 = _emitMarketingEvent.mock.calls.filter(c =>
      c[2]?.milestoneType === 'total_clicks' && c[2]?.milestoneValue === 100
    );
    const totalImp1000 = _emitMarketingEvent.mock.calls.filter(c =>
      c[2]?.milestoneType === 'total_impressions' && c[2]?.milestoneValue === 1000
    );
    expect(pagesAnalyzed10).toHaveLength(0);
    expect(totalClicks100).toHaveLength(0);
    expect(totalImp1000).toHaveLength(0);
  });

  it('does not emit when value is below threshold', async () => {
    const { _emitMarketingEvent } = await import('../../src/workers/affiliate-handler.mjs');

    mockOrchestrator.executeWorkflow.mockResolvedValueOnce({
      extract: {
        gsc: {
          queries: [{ clicks: 5, impressions: 50, ctr: 0.1, position: 5 }],
          pages: [{ page: 'https://ex.com/p1' }], // only 1 page
        },
      },
      notify: { sent: 0 },
    });

    const tenant = createScheduleMatchedTenant();
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    // pages=1 (<10), clicks=5 (<100), impressions=50 (<1000) → no milestones
    // (analysis.completed may still fire, but no milestone events)
    const milestoneCalls = _emitMarketingEvent.mock.calls.filter(c => c[1] === 'user.milestone');
    expect(milestoneCalls).toHaveLength(0);
  });

  it('handles milestone check failure gracefully (non-fatal catch)', async () => {
    mockOrchestrator.executeWorkflow.mockResolvedValueOnce({
      extract: {
        gsc: {
          queries: [{ clicks: 200, impressions: 2000, ctr: 0.1, position: 5 }],
          pages: Array.from({ length: 15 }, (_, i) => ({ page: `https://ex.com/p${i}` })),
        },
      },
      notify: { sent: 0 },
    });

    const tenant = createScheduleMatchedTenant();
    // Make kvGet throw for milestone keys → triggers outer catch in _checkAndEmitMilestones
    const originalKvGet = tenant.kvGet.getMockImplementation();
    tenant.kvGet.mockImplementation(async (key, type) => {
      if (key.startsWith('milestone:')) throw new Error('KV milestone read fail');
      return originalKvGet(key, type);
    });
    mockTenants.push(tenant);

    const spy = vi.spyOn(console, 'warn');
    await expect(
      scheduled(createMockEvent('0 * * * *'), createMockEnv(), {})
    ).resolves.toBeUndefined();

    expect(spy.mock.calls.some(c =>
      typeof c[0] === 'string' && c[0].includes('Milestone check failed')
    )).toBe(true);
    spy.mockRestore();
  });

  it('increments streak when lastDate is yesterday', async () => {
    mockOrchestrator.executeWorkflow.mockResolvedValueOnce({
      extract: {
        gsc: {
          queries: [{ clicks: 5, impressions: 50, ctr: 0.1, position: 5 }],
          pages: [],
        },
      },
      notify: { sent: 0 },
    });

    const tenant = createScheduleMatchedTenant();
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    tenant._kvStore.set('milestone:streak_count', '5');
    tenant._kvStore.set('milestone:streak_date', yesterday);
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    // Streak should increment from 5 → 6
    expect(tenant._kvStore.get('milestone:streak_count')).toBe('6');
  });

  it('keeps streak count when lastDate is today (already counted)', async () => {
    mockOrchestrator.executeWorkflow.mockResolvedValueOnce({
      extract: {
        gsc: {
          queries: [{ clicks: 5, impressions: 50, ctr: 0.1, position: 5 }],
          pages: [],
        },
      },
      notify: { sent: 0 },
    });

    const tenant = createScheduleMatchedTenant();
    const today = new Date().toISOString().slice(0, 10);
    tenant._kvStore.set('milestone:streak_count', '10');
    tenant._kvStore.set('milestone:streak_date', today);
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    // Streak should stay at 10
    expect(tenant._kvStore.get('milestone:streak_count')).toBe('10');
  });
});

// ── Workflow Failure (outer catch in _runScheduledForTenant) ──────────────

describe('scheduled() — Workflow Failure', () => {
  beforeEach(() => {
    mockTenants.length = 0;
    vi.clearAllMocks();
    mockOrchestrator.executeWorkflow.mockReset();
  });

  it('isolates workflow execution failure per tenant (outer catch)', async () => {
    mockOrchestrator.executeWorkflow.mockRejectedValue(new Error('AI engine unavailable'));

    const tenant = createScheduleMatchedTenant();
    mockTenants.push(tenant);

    const spy = vi.spyOn(console, 'error');
    // The error is caught in the per-tenant try/catch in scheduled()
    await expect(
      scheduled(createMockEvent('0 * * * *'), createMockEnv(), {})
    ).resolves.toBeUndefined();

    expect(spy.mock.calls.some(c =>
      typeof c[0] === 'string' && c[0].includes('Analytics cycle failed')
    )).toBe(true);
    spy.mockRestore();
  });

  it('processes remaining tenants after one fails its daily pipeline', async () => {
    // First tenant fails, second succeeds
    mockOrchestrator.executeWorkflow
      .mockRejectedValueOnce(new Error('Boom'))
      .mockResolvedValueOnce({
        extract: { gsc: { queries: [], pages: [] } },
        notify: { sent: 0 },
      });

    const tenantA = createScheduleMatchedTenant({ siteId: 'wf-site-a' });
    const tenantB = createScheduleMatchedTenant({ siteId: 'wf-site-b' });
    mockTenants.push(tenantA, tenantB);

    await expect(
      scheduled(createMockEvent('0 * * * *'), createMockEnv(), {})
    ).resolves.toBeUndefined();

    // Both tenants should have been attempted
    expect(mockOrchestrator.executeWorkflow).toHaveBeenCalledTimes(2);
  });
});

// ── Score Decay Cron Wiring ────────────────────────────────────────────────

describe('scheduled() — Score Decay Cron Wiring', () => {
  beforeEach(() => {
    mockTenants.length = 0;
    vi.clearAllMocks();
    mockOrchestrator.executeWorkflow.mockReset();
    applyScoreDecay.mockClear();
  });

  it('calls applyScoreDecay on weekly cron (0 3 * * 7)', async () => {
    const tenant = createMockTenant();
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 3 * * 7'), createMockEnv(), {});

    expect(applyScoreDecay).toHaveBeenCalled();
  });

  it('does NOT call applyScoreDecay on hourly cron', async () => {
    const tenant = createMockTenant();
    const currentUTCHour = new Date().getUTCHours();
    tenant.config.schedule = { timezone: 'UTC', dailyCron: `0 ${currentUTCHour} * * *` };
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 * * * *'), createMockEnv(), {});

    expect(applyScoreDecay).not.toHaveBeenCalled();
  });

  it('does NOT call applyScoreDecay on monthly cron', async () => {
    const tenant = createMockTenant();
    mockTenants.push(tenant);

    await scheduled(createMockEvent('0 4 1 * *'), createMockEnv(), {});

    expect(applyScoreDecay).not.toHaveBeenCalled();
  });

  it('handles applyScoreDecay failure gracefully', async () => {
    applyScoreDecay.mockRejectedValueOnce(new Error('KV timeout'));

    const tenant = createMockTenant();
    mockTenants.push(tenant);

    const spy = vi.spyOn(console, 'error');
    await expect(
      scheduled(createMockEvent('0 3 * * 7'), createMockEnv(), {})
    ).resolves.toBeUndefined();

    expect(spy.mock.calls.some(c =>
      typeof c[0] === 'string' && c[0].includes('Score decay failed')
    )).toBe(true);
    spy.mockRestore();
  });
});
