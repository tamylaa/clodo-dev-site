import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * Tests for the new Insights Engine modules:
 *   - insights-engine.mjs (orchestrator)
 *   - cannibalization-detector.mjs
 *   - content-decay-detector.mjs
 *   - quick-wins-engine.mjs
 *   - search-appearance-advisor.mjs
 *   - brand-classifier.mjs
 */

// ── Fixture Helpers ─────────────────────────────────────────────────

function makeConsolidated(overrides = {}) {
  return {
    queries: overrides.queries || [],
    gsc: {
      queries: overrides.queries || [],
      pages: overrides.pages || [],
    },
    gscSummary: overrides.gscSummary || {
      totalImpressions: 10000,
      totalClicks: 300,
      strikingDistance: overrides.strikingDistance || [],
      highImpLowCtr: overrides.highImpLowCtr || [],
      lowPerformingPages: overrides.lowPerformingPages || [],
    },
    queryPageMapping: overrides.queryPageMapping || {},
    pageDateSeries: overrides.pageDateSeries || [],
    searchAppearances: overrides.searchAppearances || [],
    siteUrl: overrides.siteUrl || 'https://acme-shop.myshopify.com',
    ...overrides,
  };
}

// ═══════════════════════════════════════════════════════════════════
// 1. Cannibalization Detector
// ═══════════════════════════════════════════════════════════════════

describe('cannibalization-detector', () => {
  let detectCannibalization;

  beforeEach(async () => {
    vi.resetModules();
    const mod = await import('../../src/insights/cannibalization-detector.mjs');
    detectCannibalization = mod.detectCannibalization;
  });

  afterEach(() => vi.restoreAllMocks());

  it('returns empty array when no cannibalization data exists', () => {
    const data = makeConsolidated();
    const result = detectCannibalization(data);
    expect(result).toEqual([]);
  });

  it('returns empty array when cannibalization array is empty', () => {
    const data = makeConsolidated({
      queryPageMapping: { cannibalization: [] },
    });
    const result = detectCannibalization(data);
    expect(result).toEqual([]);
  });

  it('detects cannibalized queries and assigns severity', () => {
    const data = makeConsolidated({
      queryPageMapping: {
        cannibalization: [
          {
            query: 'best seo tools',
            pageCount: 2,
            totalImpressions: 2000,
            pages: [
              { page: '/blog/seo-tools', clicks: 50, impressions: 1000, ctr: 0.05, position: 5 },
              { page: '/tools', clicks: 10, impressions: 1000, ctr: 0.01, position: 12 },
            ],
          },
        ],
      },
    });

    const result = detectCannibalization(data);
    expect(result.length).toBe(1);
    expect(result[0].type).toBe('cannibalization');
    expect(result[0].data.query).toBe('best seo tools');
    expect(result[0].severity).toBeDefined();
    expect(result[0].projectedImpact).toBeGreaterThan(0);
  });

  it('identifies the winner page (highest CTR)', () => {
    const data = makeConsolidated({
      queryPageMapping: {
        cannibalization: [
          {
            query: 'seo audit',
            pageCount: 3,
            totalImpressions: 4500,
            pages: [
              { page: '/audit', clicks: 100, impressions: 2000, ctr: 0.05, position: 3 },
              { page: '/free-audit', clicks: 20, impressions: 2000, ctr: 0.01, position: 8 },
              { page: '/blog/audit-guide', clicks: 5, impressions: 500, ctr: 0.01, position: 15 },
            ],
          },
        ],
      },
    });

    const result = detectCannibalization(data);
    expect(result.length).toBe(1);
    expect(result[0].data.winner).toBeDefined();
    expect(result[0].data.winner.page).toBe('/audit');
    expect(result[0].data.losers.length).toBe(2);
  });

  it('suggests canonical strategy when pages are on same topic', () => {
    const data = makeConsolidated({
      queryPageMapping: {
        cannibalization: [
          {
            query: 'keyword research',
            pageCount: 2,
            totalImpressions: 6000,
            pages: [
              { page: '/keyword-research', clicks: 80, impressions: 3000, ctr: 0.027, position: 4 },
              { page: '/keyword-research-guide', clicks: 0, impressions: 3000, ctr: 0.0, position: 11 },
            ],
          },
        ],
      },
    });

    const result = detectCannibalization(data);
    expect(result[0].data.strategy).toBeDefined();
    expect(result[0].suggestedAction).toBeDefined();
    expect(result[0].suggestedAction.length).toBeGreaterThan(0);
  });
});

// ═══════════════════════════════════════════════════════════════════
// 2. Content Decay Detector
// ═══════════════════════════════════════════════════════════════════

describe('content-decay-detector', () => {
  let detectContentDecay;

  beforeEach(async () => {
    vi.resetModules();
    const mod = await import('../../src/insights/content-decay-detector.mjs');
    detectContentDecay = mod.detectContentDecay;
  });

  afterEach(() => vi.restoreAllMocks());

  it('returns empty array when no pageDateSeries data', () => {
    const data = makeConsolidated();
    const result = detectContentDecay(data);
    expect(result).toEqual([]);
  });

  it('detects pages with declining traffic', () => {
    // Build date series: 28 days of data, last 7 days significantly lower
    const makeSeries = (page, baseImpressions, declineFactor) => {
      const entries = [];
      for (let i = 0; i < 35; i++) {
        const date = new Date(Date.now() - (35 - i) * 86400000).toISOString().slice(0, 10);
        const imp = i >= 28 ? Math.round(baseImpressions * declineFactor) : baseImpressions;
        entries.push({
          page,
          date,
          impressions: imp,
          clicks: Math.round(imp * 0.03),
          position: i >= 28 ? 12 : 5,
          ctr: 0.03,
        });
      }
      return entries;
    };

    const data = makeConsolidated({
      pageDateSeries: [
        ...makeSeries('/blog/popular-post', 100, 0.3),  // 70% decline
      ],
    });

    const result = detectContentDecay(data);
    expect(result.length).toBeGreaterThan(0);
    expect(result[0].type).toBe('content-decay');
    expect(result[0].severity).toMatch(/critical|high/);
    expect(result[0].data.page).toBe('/blog/popular-post');
  });

  it('does not flag pages with minor fluctuations', () => {
    const entries = [];
    for (let i = 0; i < 35; i++) {
      const date = new Date(Date.now() - (35 - i) * 86400000).toISOString().slice(0, 10);
      entries.push({
        page: '/stable-page',
        date,
        impressions: 100 + Math.round(Math.random() * 10 - 5), // ±5% noise
        clicks: 3,
        position: 5,
        ctr: 0.03,
      });
    }

    const data = makeConsolidated({ pageDateSeries: entries });
    const result = detectContentDecay(data);
    expect(result).toEqual([]);
  });

  it('identifies cause as ranking drop when impressions drop more than clicks', () => {
    const entries = [];
    for (let i = 0; i < 35; i++) {
      const date = new Date(Date.now() - (35 - i) * 86400000).toISOString().slice(0, 10);
      const recentDays = i >= 28;
      entries.push({
        page: '/dropping-page',
        date,
        impressions: recentDays ? 10 : 100,  // 90% impression decline
        clicks: recentDays ? 5 : 10,          // 50% click decline
        position: recentDays ? 25 : 5,
        ctr: recentDays ? 0.5 : 0.1,
      });
    }

    const data = makeConsolidated({ pageDateSeries: entries });
    const result = detectContentDecay(data);
    if (result.length > 0) {
      expect(result[0].data.cause).toBe('ranking drop');
    }
  });
});

// ═══════════════════════════════════════════════════════════════════
// 3. Quick Wins Engine
// ═══════════════════════════════════════════════════════════════════

describe('quick-wins-engine', () => {
  let detectQuickWins;

  beforeEach(async () => {
    vi.resetModules();
    const mod = await import('../../src/insights/quick-wins-engine.mjs');
    detectQuickWins = mod.detectQuickWins;
  });

  afterEach(() => vi.restoreAllMocks());

  it('returns empty array with no data', () => {
    const data = makeConsolidated();
    const result = detectQuickWins(data);
    expect(result).toEqual([]);
  });

  it('identifies striking distance keywords (position 4-10)', () => {
    const data = makeConsolidated({
      gscSummary: {
        totalImpressions: 10000,
        totalClicks: 300,
        strikingDistance: [
          { query: 'seo tools', impressions: 5000, clicks: 100, position: 6, ctr: 0.02 },
          { query: 'keyword research', impressions: 3000, clicks: 50, position: 8, ctr: 0.017 },
        ],
        highImpLowCtr: [],
        lowPerformingPages: [],
      },
    });

    const result = detectQuickWins(data);
    const strikingItems = result.filter(r => r.data?.category === 'striking-distance');
    expect(strikingItems.length).toBeGreaterThan(0);
    expect(strikingItems[0].projectedImpact).toBeGreaterThan(0);
  });

  it('identifies high-impression low-CTR keywords', () => {
    const data = makeConsolidated({
      gscSummary: {
        totalImpressions: 50000,
        totalClicks: 200,
        strikingDistance: [],
        highImpLowCtr: [
          { query: 'buy sneakers online', impressions: 10000, clicks: 50, position: 3, ctr: 0.005 },
        ],
        lowPerformingPages: [],
      },
    });

    const result = detectQuickWins(data);
    const lowCtrItems = result.filter(r => r.data?.category === 'ctr-gap');
    expect(lowCtrItems.length).toBeGreaterThan(0);
  });

  it('projects monthly click gain based on CTR improvements', () => {
    const data = makeConsolidated({
      gscSummary: {
        totalImpressions: 50000,
        totalClicks: 500,
        strikingDistance: [
          { query: 'best seo tool', impressions: 8000, clicks: 80, position: 5, ctr: 0.01 },
        ],
        highImpLowCtr: [],
        lowPerformingPages: [],
      },
    });

    const result = detectQuickWins(data);
    expect(result.length).toBeGreaterThan(0);
    expect(result[0].projectedImpact).toBeGreaterThan(0);
    expect(result[0].type).toBe('quick-win');
  });
});

// ═══════════════════════════════════════════════════════════════════
// 4. Search Appearance Advisor
// ═══════════════════════════════════════════════════════════════════

describe('search-appearance-advisor', () => {
  let detectSearchAppearanceOpportunities;

  beforeEach(async () => {
    vi.resetModules();
    const mod = await import('../../src/insights/search-appearance-advisor.mjs');
    detectSearchAppearanceOpportunities = mod.detectSearchAppearanceOpportunities;
  });

  afterEach(() => vi.restoreAllMocks());

  it('returns empty array with minimal data', () => {
    const data = makeConsolidated({ queries: [] });
    const result = detectSearchAppearanceOpportunities(data);
    expect(result).toEqual([]);
  });

  it('detects FAQ schema opportunity for question-type queries', () => {
    const queries = [];
    for (let i = 0; i < 20; i++) {
      queries.push({ query: `what is seo term ${i}`, impressions: 50, clicks: 1, position: 8 });
    }

    const data = makeConsolidated({ queries });
    const result = detectSearchAppearanceOpportunities(data);

    const faqInsight = result.find(r => r.data?.missingType === 'FAQ');
    expect(faqInsight).toBeDefined();
    expect(faqInsight.data.questionKeywords).toBe(20);
    expect(faqInsight.agentAction).toBe('generate_schema:FAQPage');
  });

  it('excludes low-confidence content-audit pages from FAQ page evidence', () => {
    const queries = [];
    for (let i = 0; i < 5; i++) {
      queries.push({ query: `what is seo term ${i}`, impressions: 100, clicks: 2, position: 9 });
    }

    const data = makeConsolidated({ queries });
    const result = detectSearchAppearanceOpportunities(data, {
      contentAudit: {
        pages: [{
          url: 'https://example.com/faq',
          extractionConfidence: 'low',
          elements: {
            title: 'SEO FAQ',
            metaDescription: 'Frequently asked questions about SEO',
            h1s: ['FAQ'],
          },
        }],
      },
    });

    const faqInsight = result.find(r => r.data?.missingType === 'FAQ');
    expect(faqInsight).toBeDefined();
    expect(faqInsight.data.pagesWithFAQContent).toEqual([]);
    expect(faqInsight.data.lowConfidenceExcludedCount).toBe(1);
  });

  it('detects HowTo schema opportunity for tutorial queries', () => {
    const queries = [
      { query: 'how to optimize meta description', impressions: 200, clicks: 5 },
      { query: 'how to add schema markup', impressions: 150, clicks: 3 },
      { query: 'how do I improve page speed', impressions: 100, clicks: 2 },
    ];

    const data = makeConsolidated({ queries });
    const result = detectSearchAppearanceOpportunities(data);

    const howToInsight = result.find(r => r.data?.missingType === 'HowTo');
    expect(howToInsight).toBeDefined();
  });

  it('reports existing rich result types as info severity', () => {
    const data = makeConsolidated({
      queries: [],
      searchAppearances: [
        { searchAppearance: 'RICH_RESULT', impressions: 500, clicks: 50 },
        { searchAppearance: 'AMP_BLUE_LINK', impressions: 200, clicks: 10 },
      ],
    });

    const result = detectSearchAppearanceOpportunities(data);
    const infoInsights = result.filter(r => r.severity === 'info');
    expect(infoInsights.length).toBeGreaterThan(0);
  });
});

// ═══════════════════════════════════════════════════════════════════
// 5. Brand Classifier
// ═══════════════════════════════════════════════════════════════════

describe('brand-classifier', () => {
  let classifyBrandKeywords, extractBrandTokens, classifyQuery, levenshtein;

  beforeEach(async () => {
    vi.resetModules();
    const mod = await import('../../src/insights/brand-classifier.mjs');
    classifyBrandKeywords = mod.classifyBrandKeywords;
    extractBrandTokens = mod.extractBrandTokens;
    classifyQuery = mod.classifyQuery;
    levenshtein = mod.levenshtein;
  });

  afterEach(() => vi.restoreAllMocks());

  describe('levenshtein', () => {
    it('returns 0 for identical strings', () => {
      expect(levenshtein('hello', 'hello')).toBe(0);
    });

    it('returns correct distance for similar strings', () => {
      expect(levenshtein('acme', 'acne')).toBe(1);
      expect(levenshtein('kitten', 'sitting')).toBe(3);
    });
  });

  describe('extractBrandTokens', () => {
    it('extracts tokens from URL', () => {
      const tokens = extractBrandTokens({ siteUrl: 'https://acme-shop.myshopify.com' });
      expect(tokens).toContain('acme');
      expect(tokens).toContain('shop');
    });

    it('extracts tokens from brand name', () => {
      const tokens = extractBrandTokens({ brandName: 'Acme Tools' });
      expect(tokens).toContain('acme');
      expect(tokens).toContain('tools');
    });

    it('returns empty array for no input', () => {
      const tokens = extractBrandTokens();
      expect(tokens).toEqual([]);
    });
  });

  describe('classifyQuery', () => {
    it('identifies exact brand matches', () => {
      const result = classifyQuery('acme seo tools review', ['acme']);
      expect(result.isBrand).toBe(true);
      expect(result.matchedToken).toBe('acme');
    });

    it('identifies fuzzy brand matches', () => {
      const result = classifyQuery('acne tools review', ['acme']);
      expect(result.isBrand).toBe(true);
    });

    it('correctly identifies non-brand queries', () => {
      const result = classifyQuery('best seo tools 2025', ['acme']);
      expect(result.isBrand).toBe(false);
    });
  });

  describe('classifyBrandKeywords', () => {
    it('returns empty array with no queries', () => {
      const data = makeConsolidated({ queries: [] });
      const result = classifyBrandKeywords(data);
      expect(result).toEqual([]);
    });

    it('returns empty array without brand tokens', () => {
      const data = makeConsolidated({
        queries: [{ query: 'seo tools', clicks: 10, impressions: 100 }],
      });
      // No siteUrl or brandName — can't classify
      const result = classifyBrandKeywords({ ...data, siteUrl: '' });
      expect(result).toEqual([]);
    });

    it('produces brand/non-brand split insight', () => {
      const data = makeConsolidated({
        queries: [
          { query: 'acme seo', clicks: 50, impressions: 500, ctr: 0.1, position: 1 },
          { query: 'best seo tools', clicks: 20, impressions: 2000, ctr: 0.01, position: 8 },
          { query: 'keyword research guide', clicks: 10, impressions: 1000, ctr: 0.01, position: 12 },
        ],
        siteUrl: 'https://acme.com',
      });

      const result = classifyBrandKeywords(data, { siteUrl: 'https://acme.com' });
      expect(result.length).toBeGreaterThan(0);

      const splitInsight = result.find(r => r.title?.includes('Split'));
      expect(splitInsight).toBeDefined();
      expect(splitInsight.type).toBe('brand-analysis');
      expect(splitInsight.data.brand.queryCount).toBe(1);
      expect(splitInsight.data.nonBrand.queryCount).toBe(2);
    });

    it('flags low non-brand share as high severity', () => {
      const data = makeConsolidated({
        queries: [
          { query: 'acme seo', clicks: 100, impressions: 1000, ctr: 0.1, position: 1 },
          { query: 'acme tools', clicks: 80, impressions: 800, ctr: 0.1, position: 1 },
          { query: 'acme pricing', clicks: 50, impressions: 500, ctr: 0.1, position: 1 },
          { query: 'best seo tool', clicks: 10, impressions: 100, ctr: 0.1, position: 5 },
        ],
        siteUrl: 'https://acme.com',
      });

      const result = classifyBrandKeywords(data, { siteUrl: 'https://acme.com' });
      const splitInsight = result.find(r => r.title?.includes('Split'));
      // 10 non-brand clicks out of 240 total = ~4% non-brand
      expect(splitInsight.severity).toBe('high');
    });
  });
});

// ═══════════════════════════════════════════════════════════════════
// 6. Link Prospect Agent
// ═══════════════════════════════════════════════════════════════════

describe('link-prospect-agent', () => {
  let identifyLinkProspects, extractDomain, isExcluded;

  beforeEach(async () => {
    vi.resetModules();
    const mod = await import('../../src/agents/link-prospect-agent.mjs');
    identifyLinkProspects = mod.identifyLinkProspects;
    extractDomain = mod.extractDomain;
    isExcluded = mod.isExcluded;
  });

  afterEach(() => vi.restoreAllMocks());

  describe('extractDomain', () => {
    it('extracts domain from full URL', () => {
      expect(extractDomain('https://www.example.com/blog')).toBe('example.com');
    });

    it('handles domain-only input', () => {
      expect(extractDomain('example.com')).toBe('example.com');
    });
  });

  describe('isExcluded', () => {
    it('excludes search engines', () => {
      expect(isExcluded('google.com', 'mysite.com')).toBe(true);
    });

    it('excludes social platforms', () => {
      expect(isExcluded('twitter.com', 'mysite.com')).toBe(true);
    });

    it('excludes self', () => {
      expect(isExcluded('mysite.com', 'mysite.com')).toBe(true);
    });

    it('allows valid prospect domains', () => {
      expect(isExcluded('competitor-blog.com', 'mysite.com')).toBe(false);
    });
  });

  describe('identifyLinkProspects', () => {
    it('returns empty prospects with no competitor data', () => {
      const data = makeConsolidated({ queries: [] });
      const result = identifyLinkProspects(data, null, null);
      expect(result.prospects).toEqual([]);
      expect(result.metadata.discoveryMethod).toBe('heuristic');
    });

    it('identifies prospects from SERP analysis competitors', () => {
      const data = makeConsolidated({
        queries: [
          { query: 'seo tools', impressions: 5000, clicks: 100, position: 5 },
          { query: 'keyword research', impressions: 3000, clicks: 50, position: 8 },
        ],
      });

      const serpAnalysis = {
        competitors: [
          { domain: 'competitor-a.com', appearances: 5, keywords: ['seo tools', 'keyword research', 'backlinks'], positions: [1, 2, 3] },
          { domain: 'competitor-b.com', appearances: 3, keywords: ['seo tools', 'site audit'], positions: [4, 5] },
        ],
      };

      const result = identifyLinkProspects(data, serpAnalysis, null, { siteUrl: 'https://mysite.com' });
      expect(result.prospects.length).toBeGreaterThan(0);
      expect(result.prospects[0].domain).toBeDefined();
      expect(result.prospects[0].relevanceScore).toBeGreaterThan(0);
    });

    it('generates outreach templates for each prospect', () => {
      const data = makeConsolidated({
        queries: [{ query: 'seo tools', impressions: 5000, clicks: 100, position: 5 }],
      });

      const serpAnalysis = {
        competitors: [
          { domain: 'big-seo-blog.com', appearances: 4, keywords: ['seo tools', 'seo audit'], positions: [1, 2] },
        ],
      };

      const result = identifyLinkProspects(data, serpAnalysis, null, { siteUrl: 'https://mysite.com', brandName: 'MySEOTool' });
      if (result.prospects.length > 0) {
        const prospect = result.prospects[0];
        expect(prospect.outreach).toBeDefined();
        expect(prospect.outreach.subject).toBeDefined();
        expect(prospect.outreach.body).toBeDefined();
        expect(prospect.outreach.suggestedAnchorTexts.length).toBeGreaterThan(0);
      }
    });

    it('produces link-prospect insights', () => {
      const data = makeConsolidated({
        queries: [{ query: 'seo tools', impressions: 5000, clicks: 100, position: 5 }],
      });

      const serpAnalysis = {
        competitors: [
          { domain: 'big-blog.com', appearances: 3, keywords: ['seo tools', 'seo audit'], positions: [1, 3] },
          { domain: 'another-blog.com', appearances: 3, keywords: ['seo tools', 'seo tips'], positions: [2, 4] },
        ],
      };

      const result = identifyLinkProspects(data, serpAnalysis, null, { siteUrl: 'https://mysite.com' });
      expect(result.insights.length).toBeGreaterThan(0);
      expect(result.insights[0].type).toBe('link-prospect');
    });
  });
});

// ═══════════════════════════════════════════════════════════════════
// 7. Free Audit Page
// ═══════════════════════════════════════════════════════════════════

describe('free-audit', () => {
  let handleAuditPage, handleAuditRequest;

  beforeEach(async () => {
    vi.resetModules();
    const mod = await import('../../src/api/marketing/free-audit-handler.mjs');
    handleAuditPage = mod.handleAuditPage;
    handleAuditRequest = mod.handleAuditRequest;
  });

  afterEach(() => vi.restoreAllMocks());

  it('renders the audit form page', () => {
    const req = new Request('https://localhost/audit');
    const response = handleAuditPage(req);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toContain('text/html');
  });

  it('renders forgiving audit form input for bare domains', async () => {
    const req = new Request('https://localhost/audit');
    const response = handleAuditPage(req);
    const html = await response.text();
    expect(html).toContain('<input type="text" name="url"');
    expect(html).toContain('function normalizeAuditUrlInput(raw)');
  });

  it('rejects requests without URL', async () => {
    const req = new Request('https://localhost/api/audit');
    const response = await handleAuditRequest(req, {});
    expect(response.status).toBe(400);
    expect(response.headers.get('Content-Type')).toContain('application/json');
    const body = await response.json();
    expect(body.error).toContain('Please provide a URL to audit');
  });

  it('rejects malformed URL with validation error before fetch', async () => {
    const req = new Request('https://localhost/api/audit?url=ht!tp://bad');
    const response = await handleAuditRequest(req, {});
    expect(response.status).toBe(400);
    expect(response.headers.get('Content-Type')).toContain('application/json');
    const body = await response.json();
    expect(body.error).toContain('Invalid URL format');
  });

  it('returns JSON 429 when API audit is rate limited', async () => {
    const req = new Request('https://localhost/api/audit?url=https://example.com', {
      headers: {
        Accept: 'application/json',
        'CF-Connecting-IP': '198.51.100.20',
      },
    });

    const response = await handleAuditRequest(req, {
      KV_CACHE: {
        get: vi.fn().mockResolvedValue({
          count: 10,
          windowStart: Date.now(),
        }),
        put: vi.fn(),
      },
    });

    expect(response.status).toBe(429);
    expect(response.headers.get('Content-Type')).toContain('application/json');
    expect(response.headers.get('Retry-After')).toBe('3600');
    const body = await response.json();
    expect(body.error).toContain('Rate limit exceeded');
    expect(body.retryAfter).toBe(3600);
  });

  it('returns HTML 429 with Retry-After header when page audit is rate limited', async () => {
    const req = new Request('https://localhost/audit?url=https://example.com', {
      headers: {
        'CF-Connecting-IP': '198.51.100.21',
      },
    });

    const response = await handleAuditRequest(req, {
      KV_CACHE: {
        get: vi.fn().mockResolvedValue({
          count: 10,
          windowStart: Date.now(),
        }),
        put: vi.fn(),
      },
    });

    expect(response.status).toBe(429);
    expect(response.headers.get('Content-Type')).toContain('text/html');
    expect(response.headers.get('Retry-After')).toBe('3600');
    const body = await response.text();
    expect(body).toContain('Rate limit exceeded');
  });

  it('returns JSON 502 when upstream fetch fails in API mode', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('Request timed out'));

    try {
      const req = new Request('https://localhost/api/audit?url=https://example.com', {
        headers: { Accept: 'application/json' },
      });
      const response = await handleAuditRequest(req, {});

      expect(response.status).toBe(502);
      expect(response.headers.get('Content-Type')).toContain('application/json');
      const body = await response.json();
      expect(body.error).toContain('Failed to fetch the page');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('normalizes URLs without protocol', async () => {
    // This will attempt a real fetch — mock it
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response('<html><head><title>Test Page</title><meta name="viewport" content="width=device-width"></head><body><h1>Hello</h1></body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })
    );

    try {
      const req = new Request('https://localhost/api/audit?url=example.com', {
        headers: { Accept: 'application/json' },
      });
      const response = await handleAuditRequest(req, {});
      expect(response.status).toBe(200);

      const body = await response.json();
      expect(body.url).toBe('https://example.com');
      expect(body.score).toBeGreaterThan(0);
      expect(body.title).toBe('Test Page');
      expect(body.issues).toBeDefined();
      expect(body.passes).toBeDefined();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('normalizes www domains without protocol', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response('<html><head><title>WWW Test</title><meta name="viewport" content="width=device-width"></head><body><h1>Hello</h1></body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })
    );

    try {
      const req = new Request('https://localhost/api/audit?url=www.example.com', {
        headers: { Accept: 'application/json' },
      });
      const response = await handleAuditRequest(req, {});
      expect(response.status).toBe(200);

      const body = await response.json();
      expect(body.url).toBe('https://www.example.com');
      expect(body.title).toBe('WWW Test');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('detects missing meta description', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response('<html><head><title>Test</title><meta name="viewport" content="width=device-width"></head><body><h1>Hello</h1></body></html>', {
        status: 200,
        headers: {},
      })
    );

    try {
      const req = new Request('https://localhost/api/audit?url=https://example.com', {
        headers: { Accept: 'application/json' },
      });
      const response = await handleAuditRequest(req, {});
      const body = await response.json();

      const metaDescIssue = body.issues.find(i => i.issue?.includes('meta description'));
      expect(metaDescIssue).toBeDefined();
      expect(metaDescIssue.severity).toBe('critical');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('detects missing H1', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response('<html><head><title>Test</title><meta name="viewport" content="width=device-width"><meta name="description" content="A test page for SEO analysis purposes"></head><body><p>No heading here</p></body></html>', {
        status: 200,
        headers: {},
      })
    );

    try {
      const req = new Request('https://localhost/api/audit?url=https://example.com', {
        headers: { Accept: 'application/json' },
      });
      const response = await handleAuditRequest(req, {});
      const body = await response.json();

      const h1Issue = body.issues.find(i => i.issue?.includes('H1'));
      expect(h1Issue).toBeDefined();
      expect(h1Issue.severity).toBe('critical');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('gives a perfect-ish score to well-optimized pages', async () => {
    const goodHTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Best SEO Tools for 2025 - Complete Guide</title>
  <meta name="description" content="Discover the top SEO tools for 2025. Compare features, pricing, and reviews of the best SEO software for technical audits, keyword research, and more.">
  <link rel="canonical" href="https://example.com/seo-tools">
  <meta property="og:title" content="Best SEO Tools 2025">
  <meta property="og:description" content="Compare top SEO tools">
  <meta property="og:image" content="https://example.com/og.png">
  <script type="application/ld+json">{"@type":"Article","headline":"Best SEO Tools"}</script>
</head>
<body>
  <h1>Best SEO Tools for 2025</h1>
  <h2>Top Picks</h2>
  <p>${'Lorem ipsum dolor sit amet. '.repeat(50)}</p>
  <img src="/img.png" alt="SEO tools comparison chart">
  <a href="/keyword-research">Keyword Research Guide</a>
  <a href="/site-audit">Site Audit Guide</a>
  <a href="/backlinks">Backlink Analysis</a>
</body>
</html>`;

    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(goodHTML, {
        status: 200,
        headers: { 'strict-transport-security': 'max-age=31536000' },
      })
    );

    try {
      const req = new Request('https://localhost/api/audit?url=https://example.com/seo-tools', {
        headers: { Accept: 'application/json' },
      });
      const response = await handleAuditRequest(req, {});
      const body = await response.json();

      expect(body.score).toBeGreaterThanOrEqual(85);
      expect(body.grade).toMatch(/^[AB]$/);
      expect(body.issues.filter(i => i.severity === 'critical')).toHaveLength(0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

// ═══════════════════════════════════════════════════════════════════
// 8. Insights Engine Orchestrator
// ═══════════════════════════════════════════════════════════════════

describe('insights-engine orchestrator', () => {
  let runInsightsEngine;

  beforeEach(async () => {
    vi.resetModules();
    const mod = await import('../../src/insights/insights-engine.mjs');
    runInsightsEngine = mod.runInsightsEngine;
  });

  afterEach(() => vi.restoreAllMocks());

  it('returns structured output with empty data', async () => {
    const data = makeConsolidated();
    const result = await runInsightsEngine(data);
    expect(result).toBeDefined();
    expect(Array.isArray(result.insights)).toBe(true);
    expect(result.summary).toBeDefined();
  });

  it('aggregates insights from multiple detectors', async () => {
    const data = makeConsolidated({
      queryPageMapping: {
        cannibalization: [
          {
            query: 'test keyword',
            pageCount: 2,
            totalImpressions: 2000,
            pages: [
              { page: '/a', clicks: 50, impressions: 1000, ctr: 0.05, position: 5 },
              { page: '/b', clicks: 10, impressions: 1000, ctr: 0.01, position: 12 },
            ],
          },
        ],
      },
      gscSummary: {
        totalImpressions: 10000,
        totalClicks: 300,
        strikingDistance: [
          { query: 'near keyword', impressions: 5000, clicks: 100, position: 6, ctr: 0.02 },
        ],
        highImpLowCtr: [],
        lowPerformingPages: [],
      },
    });

    const result = await runInsightsEngine(data);
    expect(result.insights.length).toBeGreaterThan(0);

    const types = new Set(result.insights.map(i => i.type));
    // Should have at least cannibalization and quick-win
    expect(types.has('cannibalization')).toBe(true);
    expect(types.has('quick-win')).toBe(true);
  });

  it('sorts insights by severity × impact', async () => {
    const data = makeConsolidated({
      queryPageMapping: {
        cannibalization: [
          {
            query: 'big keyword',
            pageCount: 2,
            totalImpressions: 20000,
            pages: [
              { page: '/a', clicks: 500, impressions: 10000, ctr: 0.05, position: 3 },
              { page: '/b', clicks: 50, impressions: 10000, ctr: 0.005, position: 15 },
            ],
          },
          {
            query: 'small keyword',
            pageCount: 2,
            totalImpressions: 200,
            pages: [
              { page: '/c', clicks: 5, impressions: 100, ctr: 0.05, position: 5 },
              { page: '/d', clicks: 1, impressions: 100, ctr: 0.01, position: 12 },
            ],
          },
        ],
      },
    });

    const result = await runInsightsEngine(data);
    // Higher impact items should come first
    if (result.insights.length >= 2) {
      const first = result.insights[0];
      const last = result.insights[result.insights.length - 1];
      // First item should have >= impact as last
      expect(first.projectedImpact || 0).toBeGreaterThanOrEqual(last.projectedImpact || 0);
    }
  });

  it('provides topInsights limited to 5', async () => {
    const data = makeConsolidated({
      queries: Array.from({ length: 30 }, (_, i) => ({
        query: `what is term ${i}`,
        impressions: 100,
        clicks: 1,
        position: 8,
      })),
      gscSummary: {
        totalImpressions: 50000,
        totalClicks: 500,
        strikingDistance: Array.from({ length: 10 }, (_, i) => ({
          query: `near keyword ${i}`,
          impressions: 3000,
          clicks: 50,
          position: 6,
          ctr: 0.017,
        })),
        highImpLowCtr: [],
        lowPerformingPages: [],
      },
    });

    const result = await runInsightsEngine(data);
    expect(result.topInsights.length).toBeLessThanOrEqual(5);
  });
});
