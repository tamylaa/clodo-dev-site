import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Mock dependencies ──────────────────────────────────────────────────

const mockRewriteContent = vi.fn().mockResolvedValue({
  rewrites: [
    { url: 'https://example.com/page1', title: 'New Title', description: 'New desc', reasoning: 'Better CTR' },
  ]
});
const mockRunPSI = vi.fn().mockResolvedValue({
  pages: [{ url: 'https://example.com/', performanceScore: 85 }],
  successfulPages: 1,
  failedPages: 0,
  errors: [],
  summary: { avgPerformanceScore: 85, cwvPassing: 1, cwvFailing: 0, topIssues: [] },
  auditedAt: '2026-02-24T00:00:00Z',
  strategy: 'mobile',
  totalPages: 1,
});
const mockAnalyzeBacklinks = vi.fn().mockResolvedValue({
  mode: 'estimated',
  estimatedAuthority: 'medium',
  authorityScore: 35,
  referringDomains: 42,
});
const mockGenerateContentBriefs = vi.fn().mockReturnValue({
  briefs: [{ title: 'SEO Guide', trafficPotential: 500 }],
  summary: { estimatedTotalTrafficPotential: 500 },
});

vi.mock('../../src/extractors/pagespeed.mjs', () => ({
  runPageSpeedAudit: (...a) => mockRunPSI(...a),
}));
vi.mock('../../src/extractors/backlinks.mjs', () => ({
  analyzeBacklinks: (...a) => mockAnalyzeBacklinks(...a),
}));
vi.mock('../../src/analysis/content-briefs.mjs', () => ({
  generateContentBriefs: (...a) => mockGenerateContentBriefs(...a),
}));
vi.mock('../../src/config/ttl.mjs', () => ({
  TTL: {
    AI_RECOMMENDATIONS: 86400,
    AI_FORECAST: 86400,
    CONTENT_AUDIT: 86400,
    CONTENT_AUDIT_EMPTY: 3600,
    PROGRESS_SNAPSHOT: 86400,
  }
}));

import {
  runContentRewrites,
  runPageSpeedAudit,
  runBacklinkAnalysis,
  storeBacklinkTrend,
  runContentBriefGeneration,
} from '../../src/ai/orchestrator-content.mjs';

// ── Helpers ─────────────────────────────────────────────────────────────

function createMockCtx(overrides = {}) {
  return {
    env: {
      KV_ANALYTICS: { get: vi.fn().mockResolvedValue(null), put: vi.fn().mockResolvedValue(undefined) },
      PAGESPEED_API_KEY: 'test-key',
      ...overrides.env,
    },
    siteUrl: 'https://example.com',
    tenant: 'test-tenant',
    kvGet: vi.fn().mockResolvedValue(null),
    kvPut: vi.fn().mockResolvedValue(undefined),
    getAiEngineClient: vi.fn().mockResolvedValue({
      enabled: true,
      rewriteContent: mockRewriteContent,
    }),
    ...overrides,
  };
}

function makeConsolidated(overrides = {}) {
  return {
    gsc: {
      pages: [
        { page: 'https://example.com/page1', clicks: 50, impressions: 500 },
        { page: 'https://example.com/page2', clicks: 30, impressions: 300 },
      ],
      queryPageMap: [
        { query: 'seo tool', page: 'https://example.com/page1', impressions: 500, clicks: 50 },
      ],
      ...overrides.gsc,
    },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

// ── _rwStr (tested indirectly through runContentRewrites) ──────────────

// ── runContentRewrites ────────────────────────────────────────────────

describe('runContentRewrites', () => {
  it('generates and stores content rewrites', async () => {
    const ctx = createMockCtx();
    ctx.kvGet.mockResolvedValueOnce({
      pages: [
        { url: 'https://example.com/page1', elements: { title: 'Old Title', metaDescription: 'Old desc', h1s: ['H1'], wordCount: 800, h2s: ['A', 'B'] } },
      ]
    });
    const result = await runContentRewrites(ctx, makeConsolidated());
    expect(mockRewriteContent).toHaveBeenCalled();
    expect(ctx.kvPut).toHaveBeenCalledWith(
      'latest-content-rewrites',
      expect.any(String),
      expect.objectContaining({ expirationTtl: expect.any(Number) }),
    );
  });

  it('skips when AI Engine is not available', async () => {
    const ctx = createMockCtx();
    ctx.getAiEngineClient.mockResolvedValueOnce({ enabled: false });
    const result = await runContentRewrites(ctx, makeConsolidated());
    expect(result).toBeNull();
    expect(mockRewriteContent).not.toHaveBeenCalled();
  });

  it('skips when no content audit data', async () => {
    const ctx = createMockCtx();
    ctx.kvGet.mockResolvedValueOnce(null);
    const result = await runContentRewrites(ctx, makeConsolidated());
    expect(result).toBeNull();
  });

  it('skips when content audit has empty pages', async () => {
    const ctx = createMockCtx();
    ctx.kvGet.mockResolvedValueOnce({ pages: [] });
    const result = await runContentRewrites(ctx, makeConsolidated());
    expect(result).toBeNull();
  });

  it('normalizes nested rewrite objects to plain strings', async () => {
    mockRewriteContent.mockResolvedValueOnce({
      rewrites: [
        {
          url: 'https://example.com/page1',
          title: { suggested: 'Suggested Title', reasoning: 'better' },
          description: { suggested: 'Suggested Desc' },
          reasoning: { text: 'Reasoning text' },
        }
      ]
    });
    const ctx = createMockCtx();
    ctx.kvGet.mockResolvedValueOnce({
      pages: [{ url: 'https://example.com/page1', elements: { title: 'Old Title', metaDescription: 'Old desc' } }],
    });
    await runContentRewrites(ctx, makeConsolidated());
    const storedCall = ctx.kvPut.mock.calls.find(c => c[0] === 'latest-content-rewrites');
    expect(storedCall).toBeTruthy();
    const stored = JSON.parse(storedCall[1]);
    expect(stored.rewrites[0].title).toBe('Suggested Title');
    expect(stored.rewrites[0].description).toBe('Suggested Desc');
    expect(stored.rewrites[0].reasoning).toBe('Reasoning text');
  });

  it('returns null on error', async () => {
    const ctx = createMockCtx();
    ctx.kvGet.mockRejectedValueOnce(new Error('KV fail'));
    const result = await runContentRewrites(ctx, makeConsolidated());
    expect(result).toBeNull();
  });

  it('pairs rewrites with original page data by index', async () => {
    mockRewriteContent.mockResolvedValueOnce({
      rewrites: [
        { url: '', title: 'Rewritten', description: 'New desc' },
      ]
    });
    const ctx = createMockCtx();
    ctx.kvGet.mockResolvedValueOnce({
      pages: [{ url: 'https://example.com/page1', elements: { title: 'Original Title', metaDescription: 'Original Desc' } }],
    });
    await runContentRewrites(ctx, makeConsolidated());
    const storedCall = ctx.kvPut.mock.calls.find(c => c[0] === 'latest-content-rewrites');
    const stored = JSON.parse(storedCall[1]);
    // originalTitle should come from the original page
    expect(stored.rewrites[0].originalTitle).toBe('Original Title');
    expect(stored.rewrites[0].url).toBe('https://example.com/page1');
  });
});

// ── runPageSpeedAudit ─────────────────────────────────────────────────

describe('runPageSpeedAudit', () => {
  it('audits top pages by clicks and stores result', async () => {
    const ctx = createMockCtx();
    const appendHistory = vi.fn().mockResolvedValue(undefined);
    const result = await runPageSpeedAudit(ctx, makeConsolidated(), appendHistory);
    expect(mockRunPSI).toHaveBeenCalled();
    expect(result.successfulPages).toBe(1);
    expect(ctx.kvPut).toHaveBeenCalledWith('latest-pagespeed', expect.any(String), expect.any(Object));
  });

  it('falls back to impressions when no clicked pages', async () => {
    const ctx = createMockCtx();
    const consolidated = makeConsolidated({
      gsc: { pages: [{ page: 'https://example.com/imp', clicks: 0, impressions: 100 }], queryPageMap: [] }
    });
    const appendHistory = vi.fn().mockResolvedValue(undefined);
    await runPageSpeedAudit(ctx, consolidated, appendHistory);
    expect(mockRunPSI).toHaveBeenCalled();
    // First arg should include the impressions-based page
    const urls = mockRunPSI.mock.calls[0][0];
    expect(urls).toContain('https://example.com/imp');
  });

  it('falls back to site URL when no pages have data', async () => {
    const ctx = createMockCtx();
    const consolidated = makeConsolidated({ gsc: { pages: [], queryPageMap: [] } });
    const appendHistory = vi.fn().mockResolvedValue(undefined);
    await runPageSpeedAudit(ctx, consolidated, appendHistory);
    const urls = mockRunPSI.mock.calls[0][0];
    expect(urls).toContain('https://example.com');
  });

  it('converts sc-domain: site URL to https://', async () => {
    const ctx = createMockCtx();
    ctx.siteUrl = 'sc-domain:example.com';
    const consolidated = makeConsolidated({ gsc: { pages: [], queryPageMap: [] } });
    const appendHistory = vi.fn().mockResolvedValue(undefined);
    await runPageSpeedAudit(ctx, consolidated, appendHistory);
    const urls = mockRunPSI.mock.calls[0][0];
    expect(urls).toContain('https://example.com');
  });

  it('reuses cached PageSpeed snapshot when no target URLs can be determined', async () => {
    const cached = {
      pages: [{ url: 'https://example.com/old', performanceScore: 84 }],
      summary: { avgPerformanceScore: 84, cwvPassing: 1, cwvFailing: 0, topIssues: [] },
      successfulPages: 1,
      failedPages: 0,
      auditedAt: '2026-02-20T00:00:00Z',
      strategy: 'mobile',
      totalPages: 1,
      errors: [],
    };
    const ctx = createMockCtx();
    ctx.siteUrl = '';
    ctx.kvGet
      .mockResolvedValueOnce(null) // latest-consolidated
      .mockResolvedValueOnce(cached); // latest-pagespeed
    const consolidated = makeConsolidated({ gsc: { pages: [], queryPageMap: [] } });
    const appendHistory = vi.fn().mockResolvedValue(undefined);

    const result = await runPageSpeedAudit(ctx, consolidated, appendHistory);

    expect(mockRunPSI).not.toHaveBeenCalled();
    expect(result.stale).toBe(true);
    expect(result.staleReason).toBe('no_target_urls');
    expect(appendHistory).not.toHaveBeenCalled();
    expect(
      ctx.kvPut.mock.calls.some((c) => c[0] === 'latest-pagespeed')
    ).toBe(false);
  });

  it('appends slim snapshot to history on success', async () => {
    const ctx = createMockCtx();
    const appendHistory = vi.fn().mockResolvedValue(undefined);
    await runPageSpeedAudit(ctx, makeConsolidated(), appendHistory);
    expect(appendHistory).toHaveBeenCalledWith(ctx.env, expect.objectContaining({ successfulPages: 1 }), ctx.tenant);
  });

  it('skips history append on failure (0 successful pages)', async () => {
    mockRunPSI.mockResolvedValueOnce({
      pages: [], errors: [{ url: 'https://example.com/', error: 'timeout' }],
      summary: { avgPerformanceScore: 0, cwvPassing: 0, cwvFailing: 0 },
      successfulPages: 0, failedPages: 1,
    });
    const ctx = createMockCtx();
    const appendHistory = vi.fn().mockResolvedValue(undefined);
    await runPageSpeedAudit(ctx, makeConsolidated(), appendHistory);
    expect(appendHistory).not.toHaveBeenCalled();
  });

  it('preserves cached snapshot when fresh audit returns zero successful pages', async () => {
    mockRunPSI.mockResolvedValueOnce({
      pages: [],
      errors: [{ url: 'https://example.com/page1', error: 'timeout' }],
      summary: { avgPerformanceScore: 0, cwvPassing: 0, cwvFailing: 0, topIssues: [] },
      successfulPages: 0,
      failedPages: 1,
      auditedAt: '2026-02-24T00:00:00Z',
      strategy: 'mobile',
      totalPages: 1,
    });
    const cached = {
      pages: [{ url: 'https://example.com/old', performanceScore: 82 }],
      summary: { avgPerformanceScore: 82, cwvPassing: 1, cwvFailing: 0, topIssues: [] },
      successfulPages: 1,
      failedPages: 0,
      auditedAt: '2026-02-21T00:00:00Z',
      strategy: 'mobile',
      totalPages: 1,
      errors: [],
    };
    const ctx = createMockCtx();
    ctx.kvGet.mockResolvedValueOnce(cached); // latest-pagespeed fallback
    const appendHistory = vi.fn().mockResolvedValue(undefined);

    const result = await runPageSpeedAudit(ctx, makeConsolidated(), appendHistory);

    expect(result.stale).toBe(true);
    expect(result.staleReason).toBe('latest_audit_failed');
    expect(result.pages[0].url).toBe('https://example.com/old');
    expect(appendHistory).not.toHaveBeenCalled();
    expect(
      ctx.kvPut.mock.calls.some((c) => c[0] === 'latest-pagespeed')
    ).toBe(false);
  });

  it('stores error result when PSI throws', async () => {
    mockRunPSI.mockRejectedValueOnce(new Error('PSI timeout'));
    const ctx = createMockCtx();
    const appendHistory = vi.fn().mockResolvedValue(undefined);
    const result = await runPageSpeedAudit(ctx, makeConsolidated(), appendHistory);
    expect(result.apiError).toBe('PSI timeout');
    expect(ctx.kvPut).toHaveBeenCalledWith('latest-pagespeed', expect.any(String), expect.any(Object));
  });
});

// ── runBacklinkAnalysis ───────────────────────────────────────────────

describe('runBacklinkAnalysis', () => {
  it('analyzes backlinks and stores result', async () => {
    const ctx = createMockCtx();
    const result = await runBacklinkAnalysis(ctx, makeConsolidated());
    expect(mockAnalyzeBacklinks).toHaveBeenCalledWith(makeConsolidated(), ctx.env);
    expect(result.estimatedAuthority).toBe('medium');
    expect(ctx.kvPut).toHaveBeenCalledWith('latest-backlinks', expect.any(String), expect.any(Object));
  });

  it('returns null on error', async () => {
    mockAnalyzeBacklinks.mockRejectedValueOnce(new Error('backlink fail'));
    const ctx = createMockCtx();
    const result = await runBacklinkAnalysis(ctx, {});
    expect(result).toBeNull();
  });

  it('does not store result when analyzeBacklinks returns error object', async () => {
    mockAnalyzeBacklinks.mockResolvedValueOnce({ error: 'API key missing' });
    const ctx = createMockCtx();
    await runBacklinkAnalysis(ctx, {});
    expect(ctx.kvPut).not.toHaveBeenCalledWith('latest-backlinks', expect.any(String), expect.any(Object));
  });
});

// ── storeBacklinkTrend ────────────────────────────────────────────────

describe('storeBacklinkTrend', () => {
  it('stores new data point', async () => {
    const ctx = createMockCtx();
    ctx.kvGet.mockResolvedValueOnce(null); // no existing trend
    await storeBacklinkTrend(ctx, { referringDomains: 50, authorityScore: 40 });
    expect(ctx.kvPut).toHaveBeenCalledWith(
      'backlink-trends',
      expect.stringContaining('"referringDomains":50'),
      expect.any(Object),
    );
  });

  it('appends to existing trend data', async () => {
    const ctx = createMockCtx();
    ctx.kvGet.mockResolvedValueOnce({
      dataPoints: [{ date: '2026-02-20', referringDomains: 45, authorityScore: 38 }],
      lastUpdated: '2026-02-20T00:00:00Z',
    });
    await storeBacklinkTrend(ctx, { referringDomains: 50, authorityScore: 40 });
    const storedCall = ctx.kvPut.mock.calls.find(c => c[0] === 'backlink-trends');
    const stored = JSON.parse(storedCall[1]);
    expect(stored.dataPoints).toHaveLength(2);
    expect(stored.dataPoints[1].referringDomains).toBe(50);
  });

  it('deduplicates same-day data points', async () => {
    const today = new Date().toISOString().split('T')[0];
    const ctx = createMockCtx();
    ctx.kvGet.mockResolvedValueOnce({
      dataPoints: [{ date: today, referringDomains: 45, authorityScore: 38 }],
      lastUpdated: today + 'T00:00:00Z',
    });
    await storeBacklinkTrend(ctx, { referringDomains: 50, authorityScore: 40 });
    const storedCall = ctx.kvPut.mock.calls.find(c => c[0] === 'backlink-trends');
    const stored = JSON.parse(storedCall[1]);
    // Should replace, not add — still 1 data point
    expect(stored.dataPoints).toHaveLength(1);
    expect(stored.dataPoints[0].referringDomains).toBe(50);
  });

  it('purges data points older than 90 days', async () => {
    const ctx = createMockCtx();
    ctx.kvGet.mockResolvedValueOnce({
      dataPoints: [
        { date: '2025-01-01', referringDomains: 10, authorityScore: 5 }, // > 90 days ago
        { date: '2026-02-20', referringDomains: 45, authorityScore: 38 },
      ],
      lastUpdated: '2026-02-20T00:00:00Z',
    });
    await storeBacklinkTrend(ctx, { referringDomains: 50, authorityScore: 40 });
    const storedCall = ctx.kvPut.mock.calls.find(c => c[0] === 'backlink-trends');
    const stored = JSON.parse(storedCall[1]);
    // Old point should be purged
    expect(stored.dataPoints.every(dp => dp.date >= '2025-11')).toBe(true);
  });

  it('handles errors gracefully (does not throw)', async () => {
    const ctx = createMockCtx();
    ctx.kvGet.mockRejectedValueOnce(new Error('KV fail'));
    // Should not throw
    await expect(storeBacklinkTrend(ctx, { referringDomains: 50 })).resolves.toBeUndefined();
  });
});

// ── runContentBriefGeneration ─────────────────────────────────────────

describe('runContentBriefGeneration', () => {
  it('generates briefs and stores to KV', async () => {
    const ctx = createMockCtx();
    const result = await runContentBriefGeneration(ctx, makeConsolidated(), {}, {}, {});
    expect(mockGenerateContentBriefs).toHaveBeenCalled();
    expect(result.briefs).toHaveLength(1);
    expect(ctx.kvPut).toHaveBeenCalledWith(
      'latest-content-briefs',
      expect.any(String),
      expect.objectContaining({ expirationTtl: expect.any(Number) }),
    );
  });

  it('does not store when no briefs generated', async () => {
    mockGenerateContentBriefs.mockReturnValueOnce({ briefs: [], summary: { estimatedTotalTrafficPotential: 0 } });
    const ctx = createMockCtx();
    const result = await runContentBriefGeneration(ctx, makeConsolidated(), {}, {}, {});
    expect(ctx.kvPut).not.toHaveBeenCalledWith('latest-content-briefs', expect.any(String), expect.any(Object));
  });

  it('returns null on error', async () => {
    mockGenerateContentBriefs.mockImplementationOnce(() => { throw new Error('brief gen fail'); });
    const ctx = createMockCtx();
    const result = await runContentBriefGeneration(ctx, {}, {}, {}, {});
    expect(result).toBeNull();
  });

  it('passes siteUrl in options', async () => {
    const ctx = createMockCtx();
    ctx.siteUrl = 'https://mysite.com';
    await runContentBriefGeneration(ctx, makeConsolidated(), {}, {}, {});
    const lastArg = mockGenerateContentBriefs.mock.calls[0][5];
    expect(lastArg.siteUrl).toBe('https://mysite.com');
  });
});
