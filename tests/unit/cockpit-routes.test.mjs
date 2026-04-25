/**
 * Cockpit Routes — Tests
 *
 * Validates data flow through cockpit and dashboard route handlers.
 *
 * Key risks tested:
 * - Null/empty rawData from analytics loader
 * - Contract factory receives correct pipeline context
 * - Branding injection from tenant
 * - Error fallback to dashboard on cockpit render failure
 * - Error fallback to legacy dashboard on dashboard render failure
 * - Content-Type and Cache-Control headers
 * - Stream response from cockpit renderer
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Mocks ────────────────────────────────────────────────────────────────────

let mockAnalyticsData = {};
let mockDashboardHTML = '<html>dashboard</html>';
let mockCockpitStreamResponse = null;
let mockBuildContractsResult = null;
let shouldCockpitRenderFail = false;
let shouldDashboardRenderFail = false;
let shouldLoadDataFail = false;

vi.mock('../../src/workers/routes/api-routes.mjs', () => ({
  loadLatestAnalyticsData: vi.fn(async () => {
    if (shouldLoadDataFail) throw new Error('Data load failed');
    return { ...mockAnalyticsData };
  }),
}));

vi.mock('../../src/workers/routes/admin-routes.mjs', () => ({
  handleLegacyDashboard: vi.fn(async () =>
    new Response('<html>legacy</html>', {
      status: 200,
      headers: { 'Content-Type': 'text/html' },
    })
  ),
}));

vi.mock('../../src/contracts/index.mjs', () => ({
  buildContracts: vi.fn((rawData, opts) => {
    if (mockBuildContractsResult) return mockBuildContractsResult;
    return {
      analyticsData: { ...rawData },
      appState: { role: opts.role, pipeline: opts.pipeline },
    };
  }),
}));

vi.mock('../../src/config/ttl.mjs', () => ({
  TTL: { CACHE_MICRO: 60, CACHE_SHORT: 300 },
}));

vi.mock('../../src/render/dashboard/dashboard-renderer.mjs', () => ({
  renderDashboard: vi.fn((data, branding) => {
    if (shouldDashboardRenderFail) throw new Error('Dashboard render failed');
    return mockDashboardHTML;
  }),
}));

vi.mock('../../src/visualization/cockpit/cockpit-renderer.mjs', () => ({
  renderCockpit: vi.fn(() => '<html>cockpit</html>'),
  computeCockpitData: vi.fn(() => ({
    kpis: { clicks: 0, impressions: 0, page1Keywords: 0 },
    health: { score: 0 },
    siteStats: { cfVisitors: 0, totalVisitors: 0 },
  })),
  streamRenderCockpit: vi.fn((data, recMap, opts) => {
    if (shouldCockpitRenderFail) throw new Error('Stream render failed');
    if (mockCockpitStreamResponse) return mockCockpitStreamResponse;
    return new Response('<html>cockpit-stream</html>', {
      status: 200,
      headers: {
        'Content-Type': 'text/html',
        ...(opts?.headers || {}),
      },
    });
  }),
}));

const { handleCockpit, handleVisualizationDashboard } = await import('../../src/workers/routes/cockpit-routes.mjs');

// ── Helpers ──────────────────────────────────────────────────────────────────

function createMockRequest(path = '/cockpit') {
  return new Request(`https://app.example.com${path}`);
}

function createMockEnv() {
  return {
    KV_ANALYTICS: {
      get: vi.fn(async () => null),
      put: vi.fn(async () => { }),
    },
  };
}

function createMockTenant(overrides = {}) {
  return {
    siteId: overrides.siteId || 'test-site',
    domain: overrides.domain || 'test.example.com',
    displayName: overrides.displayName || 'Test Site',
    getBranding: () => overrides.branding || { primaryColor: '#007bff', logo: '/logo.png' },
    ...overrides,
  };
}

// ── handleCockpit ────────────────────────────────────────────────────────────

describe('handleCockpit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAnalyticsData = { gsc: { queries: [] }, pages: [] };
    mockCockpitStreamResponse = null;
    mockBuildContractsResult = null;
    shouldCockpitRenderFail = false;
    shouldDashboardRenderFail = false;
    shouldLoadDataFail = false;
  });

  it('returns streamed HTML response', async () => {
    const resp = await handleCockpit(createMockRequest(), createMockEnv(), createMockTenant());
    expect(resp.status).toBe(200);
    const body = await resp.text();
    expect(body).toContain('cockpit');
  });

  it('passes rawData through buildContracts with admin pipeline', async () => {
    const { buildContracts } = await import('../../src/contracts/index.mjs');

    await handleCockpit(createMockRequest(), createMockEnv(), createMockTenant());

    expect(buildContracts).toHaveBeenCalledWith(
      expect.objectContaining({ gsc: expect.any(Object) }),
      expect.objectContaining({
        role: 'admin',
        pipeline: 'admin',
        isAuthenticated: false,
      })
    );
  });

  it('injects tenant branding into rawData', async () => {
    const { buildContracts } = await import('../../src/contracts/index.mjs');
    const tenant = createMockTenant({ branding: { primaryColor: '#ff0000' } });

    await handleCockpit(createMockRequest(), createMockEnv(), tenant);

    const rawData = buildContracts.mock.calls[0][0];
    expect(rawData.branding).toEqual({ primaryColor: '#ff0000' });
  });

  it('injects tenant info into rawData', async () => {
    const { buildContracts } = await import('../../src/contracts/index.mjs');
    const tenant = createMockTenant({
      siteId: 'my-site',
      domain: 'my.example.com',
      displayName: 'My Site',
    });

    await handleCockpit(createMockRequest(), createMockEnv(), tenant);

    const rawData = buildContracts.mock.calls[0][0];
    expect(rawData.tenantInfo).toEqual({
      siteId: 'my-site',
      domain: 'my.example.com',
      displayName: 'My Site',
    });
  });

  it('falls back to dashboard when cockpit render fails', async () => {
    shouldCockpitRenderFail = true;

    const resp = await handleCockpit(createMockRequest(), createMockEnv(), createMockTenant());

    // Should fall back to dashboard
    expect(resp.status).toBe(200);
    const body = await resp.text();
    expect(body).toContain('dashboard');
  });

  it('falls back to dashboard when data load fails', async () => {
    shouldLoadDataFail = true;

    const resp = await handleCockpit(createMockRequest(), createMockEnv(), createMockTenant());

    // Should fall back to dashboard
    expect(resp.status).toBe(200);
  });

  it('handles null tenant gracefully', async () => {
    const resp = await handleCockpit(createMockRequest(), createMockEnv(), null);
    expect(resp.status).toBe(200);
  });

  it('uses public snapshot precomputed data when usePublicSnapshot=true', async () => {
    const { loadLatestAnalyticsData } = await import('../../src/workers/routes/api-routes.mjs');
    const { streamRenderCockpit } = await import('../../src/visualization/cockpit/cockpit-renderer.mjs');

    await handleCockpit(createMockRequest(), createMockEnv(), createMockTenant(), { usePublicSnapshot: true });

    expect(loadLatestAnalyticsData).not.toHaveBeenCalled();
    expect(streamRenderCockpit).toHaveBeenCalled();
    const precomputed = streamRenderCockpit.mock.calls[0][1];
    expect(precomputed.kpis.clicks).toBe(1);
    expect(precomputed.kpis.impressions).toBe(523);
    expect(precomputed.kpis.page1Keywords).toBe(28);
    expect(precomputed.health.score).toBe(51);
    expect(precomputed.siteStats.cfVisitors).toBe(15207);
  });

  it('uses live loader and null precomputed when usePublicSnapshot is false', async () => {
    const { loadLatestAnalyticsData } = await import('../../src/workers/routes/api-routes.mjs');
    const { streamRenderCockpit } = await import('../../src/visualization/cockpit/cockpit-renderer.mjs');

    await handleCockpit(createMockRequest(), createMockEnv(), createMockTenant(), { usePublicSnapshot: false });

    expect(loadLatestAnalyticsData).toHaveBeenCalled();
    expect(streamRenderCockpit).toHaveBeenCalled();
    expect(streamRenderCockpit.mock.calls[0][1]).toBeNull();
  });
});

// ── handleVisualizationDashboard ─────────────────────────────────────────────

describe('handleVisualizationDashboard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAnalyticsData = { gsc: {}, pages: [] };
    shouldDashboardRenderFail = false;
    shouldLoadDataFail = false;
  });

  it('returns HTML response with correct content-type', async () => {
    const resp = await handleVisualizationDashboard(createMockRequest('/dashboard'), createMockEnv(), createMockTenant());
    expect(resp.status).toBe(200);
    expect(resp.headers.get('Content-Type')).toBe('text/html');
  });

  it('includes cache-control header', async () => {
    const resp = await handleVisualizationDashboard(createMockRequest('/dashboard'), createMockEnv(), createMockTenant());
    expect(resp.headers.get('Cache-Control')).toContain('max-age=');
  });

  it('passes branding to dashboard renderer', async () => {
    const { renderDashboard } = await import('../../src/render/dashboard/dashboard-renderer.mjs');
    const tenant = createMockTenant({ branding: { logo: '/custom-logo.png' } });

    await handleVisualizationDashboard(createMockRequest('/dashboard'), createMockEnv(), tenant);

    expect(renderDashboard).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({ logo: '/custom-logo.png' })
    );
  });

  it('falls back to legacy dashboard on render error', async () => {
    shouldDashboardRenderFail = true;
    const { handleLegacyDashboard } = await import('../../src/workers/routes/admin-routes.mjs');

    await handleVisualizationDashboard(createMockRequest('/dashboard'), createMockEnv(), createMockTenant());

    expect(handleLegacyDashboard).toHaveBeenCalled();
  });

  it('falls back to legacy dashboard on data load error', async () => {
    shouldLoadDataFail = true;
    const { handleLegacyDashboard } = await import('../../src/workers/routes/admin-routes.mjs');

    await handleVisualizationDashboard(createMockRequest('/dashboard'), createMockEnv(), createMockTenant());

    expect(handleLegacyDashboard).toHaveBeenCalled();
  });
});
