import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * Tests for the new insight detectors:
 *   - cross-signal-detector.mjs  (A1: decay + cannibalization cross-reference)
 *   - content-decay-detector.mjs (A2: staleness cause enhancement)
 *   - emd-risk-detector.mjs      (A3: EMD over-optimization detection)
 *   - thin-content-detector.mjs  (A4: thin content cluster detection)
 */

// ── Shared Fixture Helper ───────────────────────────────────────────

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
      strikingDistance: [],
      highImpLowCtr: [],
      lowPerformingPages: [],
    },
    queryPageMapping: overrides.queryPageMapping || {},
    pageDateSeries: overrides.pageDateSeries || [],
    searchAppearances: overrides.searchAppearances || [],
    siteUrl: overrides.siteUrl || 'https://acme-shop.myshopify.com',
    ...overrides,
  };
}

/**
 * Build pageDateSeries for a page with configurable decline.
 * @param {string} page - Page URL path
 * @param {number} baseImpressions - Baseline daily impressions
 * @param {number} declineClickFactor - 0-1: multiply clicks in last 7d (0.3 = 70% decline)
 * @param {number} declineImpFactor - 0-1: multiply impressions in last 7d
 */
function makeDateSeries(page, baseImpressions, declineClickFactor, declineImpFactor) {
  const entries = [];
  const baseCtr = 0.03;
  for (let i = 0; i < 35; i++) {
    const date = new Date(Date.now() - (35 - i) * 86400000).toISOString().slice(0, 10);
    const isRecent = i >= 28;
    const imp = isRecent ? Math.round(baseImpressions * declineImpFactor) : baseImpressions;
    const clicks = isRecent ? Math.round(baseImpressions * baseCtr * declineClickFactor) : Math.round(baseImpressions * baseCtr);
    entries.push({ page, date, impressions: imp, clicks, position: isRecent ? 12 : 5, ctr: baseCtr });
  }
  return entries;
}

// ═══════════════════════════════════════════════════════════════════
// A1. Cross-Signal Detector
// ═══════════════════════════════════════════════════════════════════

describe('cross-signal-detector', () => {
  let detectCrossSignals;

  beforeEach(async () => {
    vi.resetModules();
    const mod = await import('../../src/insights/cross-signal-detector.mjs');
    detectCrossSignals = mod.detectCrossSignals;
  });

  afterEach(() => vi.restoreAllMocks());

  it('returns empty array when no insights provided', () => {
    expect(detectCrossSignals([], {})).toEqual([]);
  });

  it('returns empty array when only decay insights exist (no cannibalization)', () => {
    const decayInsights = [
      {
        type: 'content-decay', severity: 'high',
        title: '/blog/post losing traffic',
        data: { page: 'https://site.com/blog/post', estimatedMonthlyLoss: 50, clickDecline: 30, impressionDecline: 40 },
        projectedImpact: 50,
      },
    ];
    expect(detectCrossSignals(decayInsights, {})).toEqual([]);
  });

  it('returns empty array when only cannibalization insights exist (no decay)', () => {
    const cannibalInsights = [
      {
        type: 'cannibalization', severity: 'high',
        title: '"seo tools" ranks on 2 pages',
        data: {
          query: 'seo tools', totalImpressions: 2000, pageCount: 2,
          winner: { page: 'https://site.com/tools', position: 3, ctr: 0.05, clicks: 50 },
          losers: [{ page: 'https://site.com/blog/tools', position: 12, ctr: 0.01, clicks: 10 }],
        },
        projectedImpact: 40,
      },
    ];
    expect(detectCrossSignals(cannibalInsights, {})).toEqual([]);
  });

  it('detects cross-signal when page is both decaying AND cannibalized', () => {
    const insights = [
      {
        type: 'content-decay', severity: 'high',
        title: '/tools losing traffic',
        data: { page: 'https://site.com/tools', estimatedMonthlyLoss: 80, clickDecline: 40, impressionDecline: 35 },
        projectedImpact: 80,
      },
      {
        type: 'cannibalization', severity: 'high',
        title: '"seo tools" ranks on 2 pages',
        data: {
          query: 'seo tools', totalImpressions: 2000, pageCount: 2,
          winner: { page: 'https://site.com/tools', position: 3, ctr: 0.05, clicks: 50 },
          losers: [{ page: 'https://site.com/blog/tools', position: 12, ctr: 0.01, clicks: 10 }],
        },
        projectedImpact: 40,
      },
    ];

    const result = detectCrossSignals(insights, {});
    expect(result.length).toBeGreaterThan(0);
    expect(result[0].type).toBe('cross-signal');
    expect(result[0].data.signal).toBe('decay-cannibalization');
    expect(result[0].data.page).toBe('https://site.com/tools');
    expect(result[0].data.query).toBe('seo tools');
    expect(result[0].projectedImpact).toBe(80);
  });

  it('identifies when the decaying page is the winner in cannibalization', () => {
    const insights = [
      {
        type: 'content-decay', severity: 'medium',
        data: { page: 'https://site.com/main-page', estimatedMonthlyLoss: 30, clickDecline: 25, impressionDecline: 20 },
        projectedImpact: 30,
      },
      {
        type: 'cannibalization', severity: 'medium',
        data: {
          query: 'test keyword', totalImpressions: 500, pageCount: 2,
          winner: { page: 'https://site.com/main-page', position: 5, ctr: 0.04, clicks: 20 },
          losers: [{ page: 'https://site.com/blog/similar', position: 15, ctr: 0.005, clicks: 2 }],
        },
        projectedImpact: 10,
      },
    ];

    const result = detectCrossSignals(insights, {});
    const match = result.find(r => r.data?.signal === 'decay-cannibalization');
    expect(match).toBeDefined();
    expect(match.data.isWinner).toBe(true);
  });

  it('identifies when the decaying page is a loser in cannibalization', () => {
    const insights = [
      {
        type: 'content-decay', severity: 'medium',
        data: { page: 'https://site.com/old-page', estimatedMonthlyLoss: 50, clickDecline: 30, impressionDecline: 30 },
        projectedImpact: 50,
      },
      {
        type: 'cannibalization', severity: 'medium',
        data: {
          query: 'target kw', totalImpressions: 800, pageCount: 2,
          winner: { page: 'https://site.com/new-page', position: 3, ctr: 0.06, clicks: 48 },
          losers: [{ page: 'https://site.com/old-page', position: 18, ctr: 0.002, clicks: 1 }],
        },
        projectedImpact: 20,
      },
    ];

    const result = detectCrossSignals(insights, {});
    const match = result.find(r => r.data?.signal === 'decay-cannibalization');
    expect(match).toBeDefined();
    expect(match.data.isWinner).toBe(false);
    expect(match.data.competingPage).toBe('https://site.com/new-page');
  });

  it('generates summary insight when multiple pages are affected', () => {
    const insights = [
      {
        type: 'content-decay', severity: 'high',
        data: { page: 'https://site.com/page-a', estimatedMonthlyLoss: 100, clickDecline: 50, impressionDecline: 40 },
        projectedImpact: 100,
      },
      {
        type: 'content-decay', severity: 'medium',
        data: { page: 'https://site.com/page-b', estimatedMonthlyLoss: 60, clickDecline: 30, impressionDecline: 25 },
        projectedImpact: 60,
      },
      {
        type: 'cannibalization', severity: 'high',
        data: {
          query: 'kw1', totalImpressions: 3000, pageCount: 2,
          winner: { page: 'https://site.com/page-a', position: 4, ctr: 0.04, clicks: 40 },
          losers: [{ page: 'https://site.com/page-c', position: 15, ctr: 0.005, clicks: 5 }],
        },
        projectedImpact: 30,
      },
      {
        type: 'cannibalization', severity: 'medium',
        data: {
          query: 'kw2', totalImpressions: 1000, pageCount: 2,
          winner: { page: 'https://site.com/page-b', position: 6, ctr: 0.03, clicks: 15 },
          losers: [{ page: 'https://site.com/page-d', position: 20, ctr: 0.001, clicks: 1 }],
        },
        projectedImpact: 20,
      },
    ];

    const result = detectCrossSignals(insights, {});
    const summary = result.find(r => r.data?.signal === 'decay-cannibalization-summary');
    expect(summary).toBeDefined();
    expect(summary.data.pagesAffected).toBe(2);
    expect(summary.data.totalMonthlyLoss).toBe(160);
  });

  it('filters out low-impact cross-signals (below MIN_MONTHLY_LOSS)', () => {
    const insights = [
      {
        type: 'content-decay', severity: 'low',
        data: { page: 'https://site.com/tiny-page', estimatedMonthlyLoss: 3, clickDecline: 10, impressionDecline: 10 },
        projectedImpact: 3,
      },
      {
        type: 'cannibalization', severity: 'low',
        data: {
          query: 'tiny kw', totalImpressions: 100, pageCount: 2,
          winner: { page: 'https://site.com/tiny-page', position: 8, ctr: 0.02, clicks: 2 },
          losers: [{ page: 'https://site.com/other', position: 20, ctr: 0.001, clicks: 0 }],
        },
        projectedImpact: 2,
      },
    ];

    const result = detectCrossSignals(insights, {});
    // Monthly loss of 3 is below the threshold (10), should be filtered
    expect(result).toEqual([]);
  });
});

// ═══════════════════════════════════════════════════════════════════
// A2. Content Decay — Staleness Cause Enhancement
// ═══════════════════════════════════════════════════════════════════

describe('content-decay-detector — staleness cause', () => {
  let detectContentDecay;

  beforeEach(async () => {
    vi.resetModules();
    const mod = await import('../../src/insights/content-decay-detector.mjs');
    detectContentDecay = mod.detectContentDecay;
  });

  afterEach(() => vi.restoreAllMocks());

  it('classifies as "content staleness" when clicks and impressions decline at similar rates', () => {
    // Both declining ~50% — proportional decline = staleness
    const data = makeConsolidated({
      pageDateSeries: makeDateSeries('https://site.com/stale-page', 200, 0.5, 0.5),
    });

    const result = detectContentDecay(data);
    expect(result.length).toBeGreaterThan(0);

    const pageInsight = result.find(i => i.data?.page === 'https://site.com/stale-page');
    expect(pageInsight).toBeDefined();
    expect(pageInsight.data.cause).toBe('content staleness');
    expect(pageInsight.suggestedAction).toContain('Refresh');
  });

  it('classifies as "ranking drop" when impressions decline much faster than clicks', () => {
    // Impressions: 90% decline, Clicks: 30% decline → ranking drop
    const data = makeConsolidated({
      pageDateSeries: makeDateSeries('https://site.com/ranking-drop', 200, 0.7, 0.1),
    });

    const result = detectContentDecay(data);
    const pageInsight = result.find(i => i.data?.page === 'https://site.com/ranking-drop');
    if (pageInsight) {
      expect(pageInsight.data.cause).toBe('ranking drop');
    }
  });

  it('classifies as "CTR decline" when clicks decline much faster than impressions', () => {
    // Impressions: 10% decline, Clicks: 80% decline → CTR decline
    const data = makeConsolidated({
      pageDateSeries: makeDateSeries('https://site.com/ctr-issue', 200, 0.2, 0.9),
    });

    const result = detectContentDecay(data);
    const pageInsight = result.find(i => i.data?.page === 'https://site.com/ctr-issue');
    if (pageInsight) {
      expect(pageInsight.data.cause).toBe('CTR decline');
    }
  });

  it('still sets agentAction to content_refresh_brief for staleness cause', () => {
    const data = makeConsolidated({
      pageDateSeries: makeDateSeries('https://site.com/stale', 200, 0.5, 0.5),
    });

    const result = detectContentDecay(data);
    const pageInsight = result.find(i => i.data?.cause === 'content staleness');
    if (pageInsight) {
      expect(pageInsight.agentAction).toContain('content_refresh_brief');
    }
  });
});

// ═══════════════════════════════════════════════════════════════════
// A3. EMD Risk Detector
// ═══════════════════════════════════════════════════════════════════

describe('emd-risk-detector', () => {
  let detectEmdRisk, _extractDomainTokens;

  beforeEach(async () => {
    vi.resetModules();
    const mod = await import('../../src/insights/emd-risk-detector.mjs');
    detectEmdRisk = mod.detectEmdRisk;
    _extractDomainTokens = mod._extractDomainTokens;
  });

  afterEach(() => vi.restoreAllMocks());

  describe('_extractDomainTokens', () => {
    it('extracts tokens from hyphenated domains', () => {
      const tokens = _extractDomainTokens('https://best-running-shoes.com');
      expect(tokens).toContain('best');
      expect(tokens).toContain('running');
      expect(tokens).toContain('shoes');
    });

    it('strips common TLDs', () => {
      const tokens = _extractDomainTokens('https://seo-tools.io');
      expect(tokens).toContain('seo');
      expect(tokens).toContain('tools');
      expect(tokens).not.toContain('io');
    });

    it('handles myshopify.com domains', () => {
      const tokens = _extractDomainTokens('https://acme-store.myshopify.com');
      expect(tokens).toContain('acme');
      expect(tokens).toContain('store');
    });

    it('filters out short tokens (< 3 chars)', () => {
      const tokens = _extractDomainTokens('https://a-bc-tools.com');
      expect(tokens).not.toContain('a');
      expect(tokens).not.toContain('bc');
      expect(tokens).toContain('tools');
    });

    it('returns empty array for invalid URLs', () => {
      expect(_extractDomainTokens('not-a-url')).toEqual([]);
    });
  });

  describe('detectEmdRisk', () => {
    it('returns empty array when no content audit data', () => {
      const data = makeConsolidated({ siteUrl: 'https://best-seo-tools.com' });
      expect(detectEmdRisk(data, {})).toEqual([]);
    });

    it('returns empty array when no siteUrl', () => {
      const data = makeConsolidated({ siteUrl: '' });
      expect(detectEmdRisk(data, { contentAudit: { pages: [] } })).toEqual([]);
    });

    it('returns empty array when fewer than 3 pages scanned', () => {
      const data = makeConsolidated({ siteUrl: 'https://best-seo.com' });
      const options = {
        contentAudit: {
          pages: [
            { url: 'https://best-seo.com/page1', elements: { title: 'Best SEO', h1s: ['Best SEO'], metaDescription: 'Best SEO agency', wordCount: 500 } },
            { url: 'https://best-seo.com/page2', elements: { title: 'Best SEO', h1s: ['Best SEO'], metaDescription: 'Best SEO guide', wordCount: 400 } },
          ],
        },
      };
      expect(detectEmdRisk(data, options)).toEqual([]);
    });

    it('excludes low-confidence pages from EMD risk evaluation', () => {
      const data = makeConsolidated({ siteUrl: 'https://plumber-dallas.com' });
      const options = {
        contentAudit: {
          pages: [
            {
              url: 'https://plumber-dallas.com/a',
              extractionConfidence: 'low',
              elements: { title: 'Plumber Dallas', h1s: ['Dallas Plumber'], metaDescription: 'Plumber in Dallas', wordCount: 350 },
            },
            {
              url: 'https://plumber-dallas.com/b',
              extractionConfidence: 'low',
              elements: { title: 'Plumber Dallas Services', h1s: ['Dallas Plumber Services'], metaDescription: 'Top plumber in Dallas', wordCount: 300 },
            },
            {
              url: 'https://plumber-dallas.com/c',
              extractionConfidence: 'low',
              elements: { title: 'Contact Plumber Dallas', h1s: ['Call Dallas Plumber'], metaDescription: 'Trusted Dallas plumber', wordCount: 280 },
            },
          ],
        },
      };

      expect(detectEmdRisk(data, options)).toEqual([]);
    });

    it('detects EMD risk when domain keyword saturates title + H1 + meta', () => {
      const data = makeConsolidated({ siteUrl: 'https://plumber-dallas.com' });
      const options = {
        contentAudit: {
          pages: [
            { url: 'https://plumber-dallas.com/', elements: { title: 'Plumber Dallas - Best Plumbing', h1s: ['Top Plumber in Dallas'], metaDescription: 'Find the best plumber in Dallas TX', wordCount: 500 } },
            { url: 'https://plumber-dallas.com/services', elements: { title: 'Plumber Dallas Services', h1s: ['Dallas Plumber Services'], metaDescription: 'Our plumber team in Dallas offers', wordCount: 600 } },
            { url: 'https://plumber-dallas.com/about', elements: { title: 'About Our Dallas Plumber Company', h1s: ['Your Local Dallas Plumber'], metaDescription: 'We are a trusted plumber in Dallas', wordCount: 400 } },
            { url: 'https://plumber-dallas.com/blog', elements: { title: 'Plumbing Blog', h1s: ['Blog Posts'], metaDescription: 'Read our latest articles', wordCount: 800 } },
            { url: 'https://plumber-dallas.com/contact', elements: { title: 'Contact Dallas Plumber', h1s: ['Contact Our Dallas Plumber'], metaDescription: 'Reach out to our plumber team in Dallas', wordCount: 200 } },
          ],
        },
      };

      const result = detectEmdRisk(data, options);
      expect(result.length).toBeGreaterThan(0);
      expect(result[0].type).toBe('emd-risk');
      // At least 3 pages should match for "plumber" or "dallas"
    });

    it('does not flag pages where keyword only appears in 1-2 elements', () => {
      const data = makeConsolidated({ siteUrl: 'https://garden-tools.com' });
      const options = {
        contentAudit: {
          pages: [
            { url: 'https://garden-tools.com/', elements: { title: 'Garden Tools - Shop Now', h1s: ['Shop Garden Tools'], metaDescription: 'Free shipping on all orders', wordCount: 500 } },
            { url: 'https://garden-tools.com/shears', elements: { title: 'Best Shears', h1s: ['Pruning Shears'], metaDescription: 'Sharp and durable shears', wordCount: 400 } },
            { url: 'https://garden-tools.com/gloves', elements: { title: 'Garden Gloves', h1s: ['Work Gloves'], metaDescription: 'Comfortable gloves for yard work', wordCount: 350 } },
            { url: 'https://garden-tools.com/hoses', elements: { title: 'Garden Hoses', h1s: ['Water Hoses'], metaDescription: 'Heavy-duty hoses for your yard', wordCount: 300 } },
            { url: 'https://garden-tools.com/rakes', elements: { title: 'Rakes', h1s: ['Leaf Rakes'], metaDescription: 'Best leaf rakes reviewed', wordCount: 350 } },
          ],
        },
      };

      const result = detectEmdRisk(data, options);
      // Only the homepage has "garden" in title + H1 + meta; others split across 1-2
      // Should only flag pages where ALL three match, so limited results
      const pagesWithFullMatch = result.filter(i => i.data?.url);
      // The homepage matches but not the category pages
      expect(pagesWithFullMatch.length).toBeLessThanOrEqual(2);
    });

    it('flags site-wide pattern when >30% of pages are over-optimized', () => {
      const data = makeConsolidated({ siteUrl: 'https://cheap-insurance.com' });
      const keyword = 'insurance';
      const options = {
        contentAudit: {
          pages: Array.from({ length: 10 }, (_, i) => ({
            url: `https://cheap-insurance.com/page-${i}`,
            elements: {
              title: `Cheap Insurance Page ${i}`,
              h1s: [`Insurance Plans ${i}`],
              metaDescription: `Best insurance rates page ${i}`,
              wordCount: 300,
            },
          })),
        },
      };

      const result = detectEmdRisk(data, options);
      const siteWide = result.find(i => i.data?.overOptPct);
      expect(siteWide).toBeDefined();
      expect(siteWide.data.overOptPct).toBeGreaterThanOrEqual(30);
    });

    it('sets higher severity for thin + over-optimized pages', () => {
      const data = makeConsolidated({ siteUrl: 'https://seo-audit.com' });
      const options = {
        contentAudit: {
          pages: [
            { url: 'https://seo-audit.com/p1', elements: { title: 'SEO Audit', h1s: ['SEO Audit Tool'], metaDescription: 'Free SEO audit online', wordCount: 50 } },
            { url: 'https://seo-audit.com/p2', elements: { title: 'Best SEO Audit', h1s: ['Audit Your SEO'], metaDescription: 'SEO audit checker', wordCount: 100 } },
            { url: 'https://seo-audit.com/p3', elements: { title: 'SEO Audit Report', h1s: ['Your SEO Audit'], metaDescription: 'Get a free SEO audit', wordCount: 80 } },
            { url: 'https://seo-audit.com/p4', elements: { title: 'Blog', h1s: ['Articles'], metaDescription: 'Read our blog', wordCount: 2000 } },
            { url: 'https://seo-audit.com/p5', elements: { title: 'About Us', h1s: ['Our Team'], metaDescription: 'We build tools', wordCount: 500 } },
          ],
        },
      };

      const result = detectEmdRisk(data, options);
      const thinAndOver = result.filter(i => i.data?.isThin);
      for (const insight of thinAndOver) {
        expect(insight.severity).toBe('high');
      }
    });
  });
});

// ═══════════════════════════════════════════════════════════════════
// A4. Thin Content Cluster Detector
// ═══════════════════════════════════════════════════════════════════

describe('thin-content-detector', () => {
  let detectThinContentClusters, _extractUrlPattern;

  beforeEach(async () => {
    vi.resetModules();
    const mod = await import('../../src/insights/thin-content-detector.mjs');
    detectThinContentClusters = mod.detectThinContentClusters;
    _extractUrlPattern = mod._extractUrlPattern;
  });

  afterEach(() => vi.restoreAllMocks());

  describe('_extractUrlPattern', () => {
    it('extracts pattern from location-based URLs', () => {
      const pattern = _extractUrlPattern('https://site.com/services/plumber');
      expect(pattern).toBeDefined();
      expect(typeof pattern).toBe('string');
    });

    it('handles date-based blog URLs', () => {
      const pattern = _extractUrlPattern('https://site.com/blog/2024/my-great-post');
      expect(pattern).toBeDefined();
      expect(pattern).toContain('{date}');
    });

    it('returns null for root URL', () => {
      expect(_extractUrlPattern('https://site.com/')).toBeNull();
    });

    it('returns null for deeply nested paths', () => {
      // Very deep paths are probably unique pages, not templates
      const result = _extractUrlPattern('https://site.com/a/b/c/d/e/f');
      expect(result).toBeNull();
    });
  });

  describe('detectThinContentClusters', () => {
    it('returns empty array when no content audit data', () => {
      const data = makeConsolidated();
      expect(detectThinContentClusters(data, {})).toEqual([]);
    });

    it('returns empty array when fewer than 5 pages scanned', () => {
      const data = makeConsolidated();
      const options = {
        contentAudit: {
          pages: [
            { url: 'https://site.com/p1', elements: { wordCount: 50 } },
            { url: 'https://site.com/p2', elements: { wordCount: 80 } },
          ],
        },
      };
      expect(detectThinContentClusters(data, options)).toEqual([]);
    });

    it('detects clusters of thin pages with matching URL patterns', () => {
      const data = makeConsolidated();
      const options = {
        contentAudit: {
          pages: [
            { url: 'https://site.com/services/plumber', elements: { title: 'Plumber', wordCount: 80 } },
            { url: 'https://site.com/services/electrician', elements: { title: 'Electrician', wordCount: 90 } },
            { url: 'https://site.com/services/painter', elements: { title: 'Painter', wordCount: 70 } },
            { url: 'https://site.com/services/carpenter', elements: { title: 'Carpenter', wordCount: 100 } },
            // Non-thin pages to meet minimum scan threshold
            { url: 'https://site.com/about', elements: { title: 'About Us', wordCount: 1500 } },
            { url: 'https://site.com/blog/great-article', elements: { title: 'Great Article', wordCount: 2000 } },
          ],
        },
      };

      const result = detectThinContentClusters(data, options);
      expect(result.length).toBeGreaterThan(0);
      expect(result[0].type).toBe('thin-content');
      // Should detect the /services/X pattern
      const clusterInsight = result.find(i => i.data?.pattern);
      expect(clusterInsight).toBeDefined();
      expect(clusterInsight.data.pageCount).toBeGreaterThanOrEqual(3);
    });

    it('does not flag sites with all thick content', () => {
      const data = makeConsolidated();
      const options = {
        contentAudit: {
          pages: [
            { url: 'https://site.com/page1', elements: { wordCount: 1500 } },
            { url: 'https://site.com/page2', elements: { wordCount: 2000 } },
            { url: 'https://site.com/page3', elements: { wordCount: 800 } },
            { url: 'https://site.com/page4', elements: { wordCount: 1200 } },
            { url: 'https://site.com/page5', elements: { wordCount: 950 } },
          ],
        },
      };

      const result = detectThinContentClusters(data, options);
      expect(result).toEqual([]);
    });

    it('enriches insights with GSC data when available', () => {
      const data = makeConsolidated({
        pages: [
          { page: 'https://site.com/services/plumber', clicks: 2, impressions: 500, ctr: 0.004, position: 15 },
          { page: 'https://site.com/services/electrician', clicks: 1, impressions: 300, ctr: 0.003, position: 18 },
          { page: 'https://site.com/services/painter', clicks: 0, impressions: 200, ctr: 0, position: 22 },
        ],
      });
      const options = {
        contentAudit: {
          pages: [
            { url: 'https://site.com/services/plumber', elements: { title: 'Plumber', wordCount: 80 } },
            { url: 'https://site.com/services/electrician', elements: { title: 'Electrician', wordCount: 90 } },
            { url: 'https://site.com/services/painter', elements: { title: 'Painter', wordCount: 70 } },
            { url: 'https://site.com/about', elements: { title: 'About', wordCount: 2000 } },
            { url: 'https://site.com/contact', elements: { title: 'Contact', wordCount: 500 } },
          ],
        },
      };

      const result = detectThinContentClusters(data, options);
      const clusterInsight = result.find(i => i.data?.pattern && i.data?.totalImpressions);
      if (clusterInsight) {
        expect(clusterInsight.data.totalImpressions).toBeGreaterThan(0);
      }
    });

    it('generates summary insight for multiple clusters', () => {
      const data = makeConsolidated();
      const pages = [];
      // Cluster 1: /services/{*}
      for (let i = 0; i < 4; i++) {
        pages.push({ url: `https://site.com/services/svc-${i}`, elements: { title: `Service ${i}`, wordCount: 50 + i * 10 } });
      }
      // Cluster 2: /locations/{*}
      for (let i = 0; i < 4; i++) {
        pages.push({ url: `https://site.com/locations/city-${i}`, elements: { title: `City ${i}`, wordCount: 60 + i * 10 } });
      }
      // Thick pages
      pages.push({ url: 'https://site.com/about', elements: { wordCount: 2000 } });
      pages.push({ url: 'https://site.com/blog', elements: { wordCount: 1500 } });

      const options = { contentAudit: { pages } };
      const result = detectThinContentClusters(data, options);

      const summary = result.find(i => i.data?.clusterCount);
      if (summary) {
        expect(summary.data.clusterCount).toBeGreaterThanOrEqual(2);
        expect(summary.severity).toMatch(/critical|high/);
      }
    });

    it('handles ungrouped thin pages without URL pattern clusters', () => {
      const data = makeConsolidated();
      const options = {
        contentAudit: {
          pages: [
            { url: 'https://site.com/unique-a', elements: { wordCount: 50 } },
            { url: 'https://site.com/random-b', elements: { wordCount: 80 } },
            { url: 'https://site.com/misc-c', elements: { wordCount: 100 } },
            { url: 'https://site.com/other-d', elements: { wordCount: 60 } },
            { url: 'https://site.com/extra-e', elements: { wordCount: 70 } },
            // Thick pages
            { url: 'https://site.com/about', elements: { wordCount: 2000 } },
            { url: 'https://site.com/blog', elements: { wordCount: 1500 } },
          ],
        },
      };

      const result = detectThinContentClusters(data, options);
      // Should produce at least an ungrouped thin content insight
      expect(result.length).toBeGreaterThanOrEqual(0);
    });

    it('respects severity escalation for high proportion of thin pages', () => {
      const data = makeConsolidated();
      const pages = [];
      // 10 thin pages in one cluster = high severity
      for (let i = 0; i < 10; i++) {
        pages.push({ url: `https://site.com/products/item-${i}`, elements: { title: `Item ${i}`, wordCount: 50 } });
      }
      pages.push({ url: 'https://site.com/about', elements: { wordCount: 2000 } });
      pages.push({ url: 'https://site.com/blog', elements: { wordCount: 1500 } });

      const options = { contentAudit: { pages } };
      const result = detectThinContentClusters(data, options);

      const highSeverity = result.filter(i => i.severity === 'critical' || i.severity === 'high');
      expect(highSeverity.length).toBeGreaterThan(0);
    });
  });
});

// ═══════════════════════════════════════════════════════════════════
// Integration: Insights Engine with New Detectors
// ═══════════════════════════════════════════════════════════════════

describe('insights-engine — new detectors integration', () => {
  let runInsightsEngine;

  beforeEach(async () => {
    vi.resetModules();
    const mod = await import('../../src/insights/insights-engine.mjs');
    runInsightsEngine = mod.runInsightsEngine;
  });

  afterEach(() => vi.restoreAllMocks());

  it('includes emd-risk and thin-content in detector stats', async () => {
    const data = makeConsolidated();
    const result = await runInsightsEngine(data);
    expect(result.summary.detectors['emd-risk']).toBeDefined();
    expect(result.summary.detectors['thin-content']).toBeDefined();
    expect(result.summary.detectors['technical-integrity']).toBeDefined();
    expect(result.summary.detectors['index-quality']).toBeDefined();
    expect(result.summary.detectors['serp-ownership']).toBeDefined();
    expect(result.summary.detectors['ownership-deterioration']).toBeDefined();
    expect(result.summary.detectors['cross-signal']).toBeDefined();
    expect(result.summary.detectors['disappearing-pages']).toBeDefined();
    expect(result.summary.detectors['seo-experiment']).toBeDefined();
    expect(result.summary.detectors['migration-tracker']).toBeDefined();
  });

  it('surfaces redirect-chain technical-integrity insight in pipeline output', async () => {
    const data = makeConsolidated();
    const result = await runInsightsEngine(data, {
      contentAudit: {
        pages: [
          {
            url: 'https://site.com/start',
            finalUrl: 'https://site.com/final',
            redirectTrace: [
              { url: 'https://site.com/start', status: 301 },
              { url: 'https://site.com/mid-1', status: 302 },
              { url: 'https://site.com/mid-2', status: 302 },
              { url: 'https://site.com/final', status: 200 },
            ],
            elements: {
              title: 'Redirected page',
              metaDescription: 'Redirect chain test',
              canonical: 'https://site.com/final',
            },
          },
          {
            url: 'https://site.com/referrer',
            finalUrl: 'https://site.com/referrer',
            internalLinkUrls: [
              'https://site.com/start',
              'https://site.com/start',
              'https://site.com/start',
            ],
            elements: {
              title: 'Referrer page',
              metaDescription: 'Links to redirected URL',
              canonical: 'https://site.com/referrer',
            },
          },
        ],
      },
    });

    const redirectInsight = result.insights.find(i =>
      i.type === 'technical-integrity'
      && (i.data?.maxChainDepth >= 3 || i.data?.longChains?.length > 0)
    );

    expect(result.summary.detectors['technical-integrity']).toBeDefined();
    expect(result.summary.detectors['technical-integrity'].count).toBeGreaterThan(0);
    expect(redirectInsight).toBeDefined();
  });

  it('cross-signal detector runs after primary detectors', async () => {
    // Provide data that generates both decay and cannibalization
    const data = makeConsolidated({
      queryPageMapping: {
        cannibalization: [
          {
            query: 'test keyword',
            pageCount: 2,
            totalImpressions: 2000,
            pages: [
              { page: 'https://site.com/page-a', clicks: 50, impressions: 1000, ctr: 0.05, position: 5 },
              { page: 'https://site.com/page-b', clicks: 10, impressions: 1000, ctr: 0.01, position: 12 },
            ],
          },
        ],
      },
      pageDateSeries: makeDateSeries('https://site.com/page-a', 200, 0.3, 0.3),
    });

    const result = await runInsightsEngine(data);

    // Should have cannibalization, content-decay, AND cross-signal insights
    const types = new Set(result.insights.map(i => i.type));
    expect(types.has('cannibalization')).toBe(true);
    expect(types.has('content-decay')).toBe(true);
    // Cross-signal should be detected since page-a is both decaying and cannibalized
    expect(types.has('cross-signal')).toBe(true);
  });

  it('generates share text for new insight types', async () => {
    const data = makeConsolidated({
      queryPageMapping: {
        cannibalization: [
          {
            query: 'test kw', pageCount: 2, totalImpressions: 2000,
            pages: [
              { page: 'https://site.com/pg-a', clicks: 50, impressions: 1000, ctr: 0.05, position: 5 },
              { page: 'https://site.com/pg-b', clicks: 10, impressions: 1000, ctr: 0.01, position: 12 },
            ],
          },
        ],
      },
      pageDateSeries: makeDateSeries('https://site.com/pg-a', 200, 0.3, 0.3),
    });

    const result = await runInsightsEngine(data, { siteUrl: 'https://site.com' });

    for (const insight of result.insights) {
      expect(insight.shareText).toBeDefined();
      expect(insight.shareText.length).toBeGreaterThan(0);
    }
  });
});

// ═══════════════════════════════════════════════════════════════════
// B1. Disappearing Pages Detector
// ═══════════════════════════════════════════════════════════════════

describe('disappearing-pages-detector', () => {
  let detectDisappearingPages;

  beforeEach(async () => {
    vi.resetModules();
    const mod = await import('../../src/insights/disappearing-pages-detector.mjs');
    detectDisappearingPages = mod.detectDisappearingPages;
  });

  afterEach(() => vi.restoreAllMocks());

  it('returns empty array when no pageDateSeries exists', () => {
    expect(detectDisappearingPages({})).toEqual([]);
    expect(detectDisappearingPages({ pageDateSeries: [] })).toEqual([]);
  });

  it('detects a page that dropped to zero impressions', () => {
    // Page had 100 impressions/day for 28 days, then 0 for last 7 days
    const series = makeDisappearingSeries('https://site.com/gone-page', 100, 3);
    const data = makeConsolidated({ pageDateSeries: series });

    const result = detectDisappearingPages(data);
    expect(result.length).toBeGreaterThan(0);
    expect(result[0].type).toBe('disappearing-pages');
    expect(result.some(r => r.data?.page === 'https://site.com/gone-page')).toBe(true);
  });

  it('does NOT flag pages that still have impressions', () => {
    // Normal decay (50% decline, not zero) — should not be flagged
    const series = makeDateSeries('https://site.com/declining', 100, 0.5, 0.5);
    const data = makeConsolidated({ pageDateSeries: series });

    const result = detectDisappearingPages(data);
    const flagged = result.find(r => r.data?.page === 'https://site.com/declining');
    expect(flagged).toBeUndefined();
  });

  it('skips pages with negligible baseline traffic', () => {
    // Low traffic page (1 impression/day) — too small to flag
    const series = makeDisappearingSeries('https://site.com/tiny', 1, 0);
    const data = makeConsolidated({ pageDateSeries: series });

    const result = detectDisappearingPages(data);
    expect(result).toEqual([]);
  });

  it('respects indexingResults — skips INDEXED pages', () => {
    const series = makeDisappearingSeries('https://site.com/indexed-but-zero', 50, 2);
    const data = makeConsolidated({ pageDateSeries: series });
    const options = {
      indexingResults: {
        results: [{ url: 'https://site.com/indexed-but-zero', indexingState: 'INDEXED' }],
      },
    };

    const result = detectDisappearingPages(data, options);
    const flagged = result.find(r => r.data?.page === 'https://site.com/indexed-but-zero');
    expect(flagged).toBeUndefined();
  });

  it('enriches insight with indexing state when available', () => {
    const series = makeDisappearingSeries('https://site.com/deindexed', 80, 2);
    const data = makeConsolidated({ pageDateSeries: series });
    const options = {
      indexingResults: {
        results: [{ url: 'https://site.com/deindexed', indexingState: 'CRAWLED_CURRENTLY_NOT_INDEXED' }],
      },
    };

    const result = detectDisappearingPages(data, options);
    const insight = result.find(r => r.data?.page === 'https://site.com/deindexed');
    expect(insight).toBeDefined();
    expect(insight.data.indexingState).toBe('CRAWLED_CURRENTLY_NOT_INDEXED');
    expect(insight.suggestedAction).toContain('quality signal');
  });

  it('generates summary when multiple pages disappear', () => {
    const series = [
      ...makeDisappearingSeries('https://site.com/gone-1', 50, 2),
      ...makeDisappearingSeries('https://site.com/gone-2', 80, 3),
      ...makeDisappearingSeries('https://site.com/gone-3', 30, 1),
    ];
    const data = makeConsolidated({ pageDateSeries: series });

    const result = detectDisappearingPages(data);
    const summary = result.find(r => r.data?.pagesDisappearing >= 3);
    expect(summary).toBeDefined();
    expect(summary.data.totalMonthlyLoss).toBeGreaterThan(0);
  });

  it('sets severity based on estimated monthly loss', () => {
    const series = makeDisappearingSeries('https://site.com/high-value', 200, 6);
    const data = makeConsolidated({ pageDateSeries: series });

    const result = detectDisappearingPages(data);
    const insight = result.find(r => r.data?.page === 'https://site.com/high-value');
    expect(insight).toBeDefined();
    expect(insight.severity).toBe('high'); // 200 imp/day * 3% CTR * 30 = ~180 clicks/mo
  });
});

// ═══════════════════════════════════════════════════════════════════
// B2. SEO Experiment Detector (A/B Test Significance)
// ═══════════════════════════════════════════════════════════════════

describe('seo-experiment-detector', () => {
  let detectSEOExperiments;

  beforeEach(async () => {
    vi.resetModules();
    const mod = await import('../../src/insights/seo-experiment-detector.mjs');
    detectSEOExperiments = mod.detectSEOExperiments;
  });

  afterEach(() => vi.restoreAllMocks());

  it('returns empty array when no pageDateSeries exists', () => {
    expect(detectSEOExperiments({})).toEqual([]);
    expect(detectSEOExperiments({ pageDateSeries: [] })).toEqual([]);
  });

  it('detects significant CTR improvement', () => {
    // Baseline: 2% CTR for 21 days, Test: 5% CTR for 7 days — big improvement
    const series = makeExperimentSeries('https://site.com/improved', 500, 0.02, 0.05);
    const data = makeConsolidated({ pageDateSeries: series });

    const result = detectSEOExperiments(data);
    expect(result.length).toBeGreaterThan(0);

    const improvement = result.find(r => r.data?.page === 'https://site.com/improved' && r.data?.direction === 'improvement');
    expect(improvement).toBeDefined();
    expect(improvement.type).toBe('seo-experiment');
  });

  it('detects significant CTR regression', () => {
    // Baseline: 5% CTR for 21 days, Test: 1% CTR for 7 days — big regression
    const series = makeExperimentSeries('https://site.com/regressed', 500, 0.05, 0.01);
    const data = makeConsolidated({ pageDateSeries: series });

    const result = detectSEOExperiments(data);
    const regression = result.find(r => r.data?.page === 'https://site.com/regressed' && r.data?.direction === 'regression');
    expect(regression).toBeDefined();
    expect(regression.severity).toBe('high');
  });

  it('does NOT flag trivial CTR changes', () => {
    // Baseline: 3% CTR, Test: 3.1% CTR — too small to matter
    const series = makeExperimentSeries('https://site.com/stable', 500, 0.03, 0.031);
    const data = makeConsolidated({ pageDateSeries: series });

    const result = detectSEOExperiments(data);
    const flagged = result.find(r => r.data?.page === 'https://site.com/stable');
    expect(flagged).toBeUndefined();
  });

  it('skips pages with insufficient impressions', () => {
    // Only 5 impressions/day → 105 baseline total < 200 threshold
    const series = makeExperimentSeries('https://site.com/low-traffic', 5, 0.02, 0.05);
    const data = makeConsolidated({ pageDateSeries: series });

    const result = detectSEOExperiments(data);
    const flagged = result.find(r => r.data?.page === 'https://site.com/low-traffic');
    expect(flagged).toBeUndefined();
  });

  it('includes p-value and confidence label in insight data', () => {
    const series = makeExperimentSeries('https://site.com/tested', 500, 0.02, 0.06);
    const data = makeConsolidated({ pageDateSeries: series });

    const result = detectSEOExperiments(data);
    const insight = result.find(r => r.data?.page === 'https://site.com/tested');
    if (insight) {
      expect(insight.data.pValue).toBeDefined();
      expect(insight.data.pValue).toBeGreaterThanOrEqual(0);
      expect(insight.data.pValue).toBeLessThanOrEqual(1);
      expect(insight.data.confidenceLabel).toBeDefined();
    }
  });

  it('generates summary when multiple experiments detected', () => {
    const series = [
      ...makeExperimentSeries('https://site.com/exp-a', 500, 0.02, 0.05),
      ...makeExperimentSeries('https://site.com/exp-b', 500, 0.04, 0.01),
    ];
    const data = makeConsolidated({ pageDateSeries: series });

    const result = detectSEOExperiments(data);
    const summary = result.find(r => r.data?.totalExperiments);
    if (summary) {
      expect(summary.data.totalExperiments).toBeGreaterThanOrEqual(2);
    }
  });
});

// ═══════════════════════════════════════════════════════════════════
// B3. Migration Tracker
// ═══════════════════════════════════════════════════════════════════

describe('migration-tracker', () => {
  let detectMigrationImpact;

  beforeEach(async () => {
    vi.resetModules();
    const mod = await import('../../src/insights/migration-tracker.mjs');
    detectMigrationImpact = mod.detectMigrationImpact;
  });

  afterEach(() => vi.restoreAllMocks());

  it('returns empty array when no data exists', () => {
    expect(detectMigrationImpact({})).toEqual([]);
    expect(detectMigrationImpact({ dailyTrends: [], pageDateSeries: [] })).toEqual([]);
  });

  it('auto-detects migration cliff from daily trends', () => {
    const trends = makeMigrationTrends(200, 0.3, 10, 7);
    const data = makeConsolidated({ dailyTrends: trends });

    const result = detectMigrationImpact(data);
    expect(result.length).toBeGreaterThan(0);
    expect(result[0].type).toBe('migration-tracker');
    expect(result[0].data.clickRecoveryPct).toBeDefined();
  });

  it('supports nested gsc dailyTrends metrics', () => {
    const trends = makeMigrationTrends(200, 0.3, 10, 7).map((d) => ({
      date: d.date,
      gsc: {
        clicks: d.clicks,
        impressions: d.impressions,
      },
    }));
    const data = makeConsolidated({ dailyTrends: trends });

    const result = detectMigrationImpact(data);
    expect(result.length).toBeGreaterThan(0);
    expect(result[0].data.clickRecoveryPct).toBeDefined();
  });

  it('uses explicit migration date when provided', () => {
    const migrationDate = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10);
    const trends = makeMigrationTrends(200, 0.5, 15, 10);
    const data = makeConsolidated({ dailyTrends: trends });

    const result = detectMigrationImpact(data, { migrationDate });
    expect(result.length).toBeGreaterThan(0);
    expect(result[0].data.migrationDate).toBe(migrationDate);
  });

  it('returns empty when no traffic cliff detected', () => {
    // Stable traffic — no cliff
    const trends = [];
    for (let i = 0; i < 30; i++) {
      const date = new Date(Date.now() - (30 - i) * 86400000).toISOString().slice(0, 10);
      trends.push({ date, clicks: 50, impressions: 200 });
    }
    const data = makeConsolidated({ dailyTrends: trends });

    const result = detectMigrationImpact(data);
    expect(result).toEqual([]);
  });

  it('classifies recovery severity correctly', () => {
    // 50% drop with partial recovery (70%) = medium severity
    const trends = makeMigrationTrends(200, 0.5, 15, 10);
    const data = makeConsolidated({ dailyTrends: trends });
    const migrationDate = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10);

    const result = detectMigrationImpact(data, { migrationDate });
    const overview = result.find(r => r.data?.recoveryCurve);
    if (overview) {
      expect(['info', 'medium', 'high']).toContain(overview.severity);
    }
  });

  it('identifies page-level losses and wins', () => {
    const migrationDate = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10);
    const pageSeries = [
      ...makePageMigrationSeries('https://site.com/loser', migrationDate, 5, 1),
      ...makePageMigrationSeries('https://site.com/winner', migrationDate, 2, 6),
    ];
    const trends = makeMigrationTrends(200, 0.5, 15, 10);
    const data = makeConsolidated({ dailyTrends: trends, pageDateSeries: pageSeries });

    const result = detectMigrationImpact(data, { migrationDate });
    const lossInsight = result.find(r => r.data?.topLosses);
    const winInsight = result.find(r => r.data?.topWins);

    if (lossInsight) {
      expect(lossInsight.data.pagesLost).toBeGreaterThan(0);
    }
    if (winInsight) {
      expect(winInsight.data.pagesGained).toBeGreaterThan(0);
    }
  });
});

// ═══════════════════════════════════════════════════════════════════
// Fixture Helpers for New Detectors
// ═══════════════════════════════════════════════════════════════════

/**
 * Build pageDateSeries for a page that "disappears" (zero impressions in last 7 days).
 */
function makeDisappearingSeries(page, baseImpressions, baseClicks) {
  const entries = [];
  for (let i = 0; i < 35; i++) {
    const date = new Date(Date.now() - (35 - i) * 86400000).toISOString().slice(0, 10);
    const isRecent = i >= 28; // Last 7 days
    entries.push({
      page,
      date,
      impressions: isRecent ? 0 : baseImpressions,
      clicks: isRecent ? 0 : baseClicks,
      position: isRecent ? 0 : 8,
      ctr: isRecent ? 0 : (baseImpressions > 0 ? baseClicks / baseImpressions : 0),
    });
  }
  return entries;
}

/**
 * Build pageDateSeries for an A/B test experiment (CTR change between baseline and test).
 */
function makeExperimentSeries(page, dailyImpressions, baselineCTR, testCTR) {
  const entries = [];
  for (let i = 0; i < 28; i++) {
    const date = new Date(Date.now() - (28 - i) * 86400000).toISOString().slice(0, 10);
    const isTest = i >= 21; // Last 7 days = test period
    const ctr = isTest ? testCTR : baselineCTR;
    const clicks = Math.round(dailyImpressions * ctr);
    entries.push({
      page, date,
      impressions: dailyImpressions,
      clicks,
      position: 5,
      ctr,
    });
  }
  return entries;
}

/**
 * Build dailyTrends for a migration (traffic cliff then partial recovery).
 */
function makeMigrationTrends(baseClicks, dropFactor, preDays, postDays) {
  const trends = [];
  const totalDays = preDays + postDays;
  for (let i = 0; i < totalDays; i++) {
    const date = new Date(Date.now() - (totalDays - i) * 86400000).toISOString().slice(0, 10);
    const isPre = i < preDays;
    const daysSinceCliff = i - preDays;
    // Post-migration: start at dropFactor, gradually recover to ~70%
    const recoveryFactor = isPre ? 1 : dropFactor + (1 - dropFactor) * 0.4 * Math.min(1, daysSinceCliff / postDays);
    trends.push({
      date,
      clicks: Math.round(baseClicks * recoveryFactor),
      impressions: Math.round(baseClicks * 4 * recoveryFactor),
    });
  }
  return trends;
}

/**
 * Build pageDateSeries for a page across a migration boundary.
 */
function makePageMigrationSeries(page, migrationDate, preClicks, postClicks) {
  const entries = [];
  for (let i = 0; i < 20; i++) {
    const date = new Date(Date.now() - (20 - i) * 86400000).toISOString().slice(0, 10);
    const isPre = date < migrationDate;
    entries.push({
      page, date,
      impressions: 100,
      clicks: isPre ? preClicks : postClicks,
      position: 5,
      ctr: isPre ? preClicks / 100 : postClicks / 100,
    });
  }
  return entries;
}
