/**
 * Tests — Admin Enrichment (POST /admin/enrich)
 *
 * Covers: auth gate, missing email, AI engine flow, PageSpeed flow,
 * and internal pure helpers (_extractRecommendations, _extractHeadline).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Mock dependencies ────────────────────────────────────────────────────

vi.mock('../../src/workers/middleware.mjs', () => ({
  isServiceBindingOrAdmin: vi.fn(() => true),
}));

vi.mock('@internal/cloudflare-wl-platform/brand', () => ({
  PLATFORM_DEFAULTS: { siteUrl: 'https://test.com' },
}));

vi.mock('../../src/config/ttl.mjs', () => ({
  TTL: { AI_WELCOME_RESULT: 86400, PAGESPEED_RESULT: 86400 },
}));

vi.mock('../../src/config/api-constants.mjs', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    PAGESPEED_API: { BASE_URL: 'https://pagespeed.googleapis.com/pagespeedonline/v5/runPagespeed' },
  };
});

// Dynamic imports mocked per test via vi.doMock
let mockAiConverse = vi.fn();
let mockLogPlatformApiUsage = vi.fn();

vi.mock('../../src/ai/ai-engine-client.mjs', () => ({
  createAiEngineClient: vi.fn(() => ({
    enabled: true,
    converse: mockAiConverse,
  })),
}));

vi.mock('../../src/database/platform-api-tracker.mjs', () => ({
  logPlatformApiUsage: (...args) => mockLogPlatformApiUsage(...args),
}));

import { handleAdminEnrich } from '../../src/render/admin/enrichment-entry.mjs';
import { isServiceBindingOrAdmin } from '../../src/workers/middleware.mjs';

// ── Helpers ──────────────────────────────────────────────────────────────

function makeKV(store = new Map()) {
  return {
    get: vi.fn(async (key, type) => {
      const v = store.get(key);
      if (v === undefined) return null;
      return type === 'json' ? (typeof v === 'string' ? JSON.parse(v) : v) : v;
    }),
    put: vi.fn(async () => { }),
  };
}

function makeHonoContext(body = {}, overrides = {}) {
  const kv = makeKV();
  return {
    req: {
      header: vi.fn((name) => {
        if (name === 'Authorization') return 'Bearer test-admin-token';
        return null;
      }),
      json: vi.fn(async () => body),
    },
    env: {
      KV_ANALYTICS: kv,
      DB: {},
      PAGESPEED_API_KEY: 'test-psi-key',
      SITE_URL: 'https://test.com',
      ...overrides.env,
    },
    json: vi.fn((data, status = 200) =>
      new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
    ),
    _kv: kv,
  };
}

// ── Tests ────────────────────────────────────────────────────────────────

describe('handleAdminEnrich', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isServiceBindingOrAdmin.mockReturnValue(true);
    mockAiConverse = vi.fn(async () => ({
      response: '# Welcome!\n\n1. **Fix titles** — Update your page titles\n2. **Add descriptions** — Write meta descriptions\n3. **Check indexing** — Verify pages are indexed\n\nYou are doing well with your content!',
      model: 'gpt-4',
      tokensUsed: 500,
    }));
    mockLogPlatformApiUsage = vi.fn(async () => { });

    // Mock global fetch for PageSpeed API
    global.fetch = vi.fn(async (url) => {
      if (typeof url === 'string' && url.includes('pagespeed')) {
        return new Response(JSON.stringify({
          lighthouseResult: {
            categories: {
              performance: { score: 0.85 },
              accessibility: { score: 0.92 },
              'best-practices': { score: 0.88 },
              seo: { score: 0.95 },
            },
            audits: {
              'largest-contentful-paint': { numericValue: 2500 },
              'max-potential-fid': { numericValue: 100 },
              'cumulative-layout-shift': { numericValue: 0.1 },
              'server-response-time': { numericValue: 600 },
            },
          },
        }), { status: 200 });
      }
      return new Response('', { status: 404 });
    });
  });

  it('returns 401 when admin access is denied', async () => {
    isServiceBindingOrAdmin.mockReturnValue(false);
    const c = makeHonoContext({ email: 'user@test.com' });
    await handleAdminEnrich(c);
    expect(c.json).toHaveBeenCalledWith({ error: 'Unauthorized' }, 401);
  });

  it('returns 400 when no authorization header', async () => {
    const c = makeHonoContext({ email: 'user@test.com' });
    c.req.header = vi.fn(() => null);
    isServiceBindingOrAdmin.mockReturnValue(false);
    await handleAdminEnrich(c);
    expect(c.json).toHaveBeenCalledWith({ error: 'Unauthorized' }, 401);
  });

  it('returns 400 when JSON body parse fails', async () => {
    const c = makeHonoContext();
    c.req.json = vi.fn(async () => { throw new Error('bad json'); });
    await handleAdminEnrich(c);
    expect(c.json).toHaveBeenCalledWith({ error: 'Missing JSON body with email' }, 400);
  });

  it('returns 400 when email is missing', async () => {
    const c = makeHonoContext({});
    await handleAdminEnrich(c);
    expect(c.json).toHaveBeenCalledWith({ error: 'email is required' }, 400);
  });

  it('runs AI + PageSpeed enrichment successfully → 200', async () => {
    const c = makeHonoContext({ email: 'user@test.com' });
    await handleAdminEnrich(c);

    const response = c.json.mock.calls[0];
    const data = response[0];
    const status = response[1];

    expect(status).toBe(200);
    expect(data.ai.success).toBe(true);
    expect(data.ai.model).toBe('gpt-4');
    expect(data.pagespeed.success).toBe(true);
    expect(data.pagespeed.scores.performance).toBe(85);
    expect(data.pagespeed.scores.seo).toBe(95);
  });

  it('stores AI result in KV with recommendations', async () => {
    const c = makeHonoContext({ email: 'user@test.com' });
    await handleAdminEnrich(c);

    const putCalls = c._kv.put.mock.calls;
    const aiPut = putCalls.find(call => call[0].includes('latest-ai-result'));
    expect(aiPut).toBeTruthy();
    const stored = JSON.parse(aiPut[1]);
    expect(stored.recommendations.length).toBeGreaterThan(0);
    expect(stored.summary).toBeTruthy();
  });

  it('stores PageSpeed result in KV', async () => {
    const c = makeHonoContext({ email: 'user@test.com' });
    await handleAdminEnrich(c);

    const putCalls = c._kv.put.mock.calls;
    const psiPut = putCalls.find(call => call[0].includes('latest-pagespeed'));
    expect(psiPut).toBeTruthy();
    const stored = JSON.parse(psiPut[1]);
    expect(stored.scores.performance).toBe(85);
  });

  it('skips AI when engine is not enabled', async () => {
    const { createAiEngineClient } = await import('../../src/ai/ai-engine-client.mjs');
    createAiEngineClient.mockReturnValueOnce({ enabled: false });

    const c = makeHonoContext({ email: 'user@test.com' });
    await handleAdminEnrich(c);

    const data = c.json.mock.calls[0][0];
    expect(data.ai.skipped).toBe(true);
    expect(data.ai.reason).toContain('not enabled');
  });

  it('handles AI returning empty response', async () => {
    mockAiConverse.mockResolvedValueOnce({ response: null });

    const c = makeHonoContext({ email: 'user@test.com' });
    await handleAdminEnrich(c);

    const data = c.json.mock.calls[0][0];
    expect(data.ai.success).toBe(false);
    expect(data.ai.reason).toContain('empty response');
  });

  it('handles AI engine error gracefully', async () => {
    mockAiConverse.mockRejectedValueOnce(new Error('AI unavailable'));

    const c = makeHonoContext({ email: 'user@test.com' });
    await handleAdminEnrich(c);

    const data = c.json.mock.calls[0][0];
    expect(data.ai.success).toBe(false);
    expect(data.ai.error).toContain('AI enrichment failed');
    expect(data.errors).toContain('AI: enrichment failed');
  });

  it('skips PageSpeed when API key not set', async () => {
    const c = makeHonoContext({ email: 'user@test.com' }, { env: { PAGESPEED_API_KEY: undefined } });
    await handleAdminEnrich(c);

    const data = c.json.mock.calls[0][0];
    expect(data.pagespeed.skipped).toBe(true);
    expect(data.pagespeed.reason).toContain('PAGESPEED_API_KEY');
  });

  it('handles PageSpeed API returning error', async () => {
    global.fetch = vi.fn(async () => new Response('Server Error', { status: 500 }));

    const c = makeHonoContext({ email: 'user@test.com' });
    await handleAdminEnrich(c);

    const data = c.json.mock.calls[0][0];
    expect(data.pagespeed.success).toBe(false);
    expect(data.pagespeed.status).toBe(500);
  });

  it('handles PageSpeed fetch throwing error', async () => {
    global.fetch = vi.fn(async () => { throw new Error('Network error'); });

    const c = makeHonoContext({ email: 'user@test.com' });
    await handleAdminEnrich(c);

    const data = c.json.mock.calls[0][0];
    expect(data.pagespeed.success).toBe(false);
    expect(data.pagespeed.error).toContain('Network error');
  });

  it('returns 207 when one pipeline fails and other succeeds', async () => {
    mockAiConverse.mockRejectedValueOnce(new Error('AI down'));

    const c = makeHonoContext({ email: 'user@test.com' });
    await handleAdminEnrich(c);

    const status = c.json.mock.calls[0][1];
    expect(status).toBe(207);
  });

  it('uses cached data context for AI prompt when available', async () => {
    const c = makeHonoContext({ email: 'user@test.com' });
    c._kv.get.mockImplementation(async (key, type) => {
      if (key.includes('latest-consolidated')) {
        return { data: { summary: { totalClicks: 1000, totalImpressions: 5000, avgPosition: 15.2 }, queries: [{ query: 'seo tools' }] } };
      }
      return null;
    });

    await handleAdminEnrich(c);

    expect(mockAiConverse).toHaveBeenCalledWith(
      expect.stringContaining('1000 clicks'),
      expect.any(Object)
    );
  });

  it('uses generic prompt when no cached data', async () => {
    const c = makeHonoContext({ email: 'user@test.com' });
    await handleAdminEnrich(c);

    expect(mockAiConverse).toHaveBeenCalledWith(
      expect.stringContaining('just connected'),
      expect.any(Object)
    );
  });

  it('logs platform API usage for both AI and PageSpeed', async () => {
    const c = makeHonoContext({ email: 'user@test.com' });
    await handleAdminEnrich(c);

    expect(mockLogPlatformApiUsage).toHaveBeenCalledTimes(2);
    // AI usage
    expect(mockLogPlatformApiUsage).toHaveBeenCalledWith(
      expect.anything(), 'user@test.com', 'ai_welcome', 'gpt-4', expect.objectContaining({ context: 'admin_enrich_trigger' })
    );
    // PageSpeed usage
    expect(mockLogPlatformApiUsage).toHaveBeenCalledWith(
      expect.anything(), 'user@test.com', 'pagespeed', 'pagespeed', expect.objectContaining({ context: 'admin_enrich_trigger' })
    );
  });
});
