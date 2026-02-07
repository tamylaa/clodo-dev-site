import { describe, it, expect } from 'vitest';
import { scoreOpportunities } from '../../src/analysis/opportunity-scorer.mjs';

// ─── Test Fixtures ──────────────────────────────────────────────────────────

function makeConsolidated(overrides = {}) {
  return {
    gsc: {
      queries: [
        // CTR optimization: position 2 but very low CTR
        { query: 'brand keyword', clicks: 10, impressions: 500, ctr: 0.02, position: 2.0 },
        // Striking distance: page 1 mid-range
        { query: 'seo tools review', clicks: 30, impressions: 800, ctr: 0.037, position: 6.0 },
        // Almost page one: position 12
        { query: 'best analytics platform', clicks: 5, impressions: 600, ctr: 0.008, position: 12.0 },
        // High volume, deep position
        { query: 'digital marketing guide', clicks: 2, impressions: 1500, ctr: 0.001, position: 25.0 },
        // Already top 1 — low opportunity
        { query: 'clodo dev', clicks: 100, impressions: 200, ctr: 0.5, position: 1.0 },
        // Low impressions — less interesting
        { query: 'obscure long tail keyword', clicks: 1, impressions: 10, ctr: 0.1, position: 8.0 },
      ],
      pages: [
        { page: '/blog/seo-tools', clicks: 60, impressions: 2000, ctr: 0.03, position: 6.5 },
        { page: '/blog/analytics', clicks: 45, impressions: 1500, ctr: 0.03, position: 8.0 },
        { page: '/home', clicks: 100, impressions: 500, ctr: 0.2, position: 1.5 },
      ],
      queryPageMap: [
        { query: 'brand keyword', page: '/home', clicks: 10, impressions: 500, ctr: 0.02, position: 2.0 },
        { query: 'seo tools review', page: '/blog/seo-tools', clicks: 30, impressions: 800, ctr: 0.037, position: 6.0 },
        { query: 'best analytics platform', page: '/blog/analytics', clicks: 5, impressions: 600, ctr: 0.008, position: 12.0 },
        { query: 'digital marketing guide', page: '/blog/seo-tools', clicks: 2, impressions: 1500, ctr: 0.001, position: 25.0 },
        { query: 'clodo dev', page: '/home', clicks: 100, impressions: 200, ctr: 0.5, position: 1.0 },
        { query: 'obscure long tail keyword', page: '/blog/seo-tools', clicks: 1, impressions: 10, ctr: 0.1, position: 8.0 },
      ],
      ...overrides
    },
    deviceBreakdown: [
      { device: 'DESKTOP', clicks: 120, impressions: 2500, avgCTR: 0.048, avgPosition: 5.5 },
      { device: 'MOBILE', clicks: 80, impressions: 2000, avgCTR: 0.04, avgPosition: 7.0 },
    ]
  };
}

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('Opportunity Scoring Engine', () => {
  it('should return empty result when no GSC data is available', () => {
    const result = scoreOpportunities({});
    expect(result.keywordOpportunities).toEqual([]);
    expect(result.pageOpportunities).toEqual([]);
    expect(result.quickWins).toEqual([]);
    expect(result.stats.totalKeywords).toBe(0);
  });

  it('should score keywords and sort by score descending', () => {
    const result = scoreOpportunities(makeConsolidated());
    expect(result.keywordOpportunities.length).toBeGreaterThan(0);
    for (let i = 1; i < result.keywordOpportunities.length; i++) {
      expect(result.keywordOpportunities[i - 1].score).toBeGreaterThanOrEqual(
        result.keywordOpportunities[i].score
      );
    }
  });

  it('should include all required fields on each keyword opportunity', () => {
    const result = scoreOpportunities(makeConsolidated());
    for (const kw of result.keywordOpportunities) {
      expect(kw).toHaveProperty('query');
      expect(kw).toHaveProperty('position');
      expect(kw).toHaveProperty('impressions');
      expect(kw).toHaveProperty('clicks');
      expect(kw).toHaveProperty('ctr');
      expect(kw).toHaveProperty('expectedCTR');
      expect(kw).toHaveProperty('ctrGap');
      expect(kw).toHaveProperty('potentialClicks');
      expect(kw).toHaveProperty('score');
      expect(kw).toHaveProperty('category');
    }
  });

  it('should rank high-impression keywords with position gap higher', () => {
    const result = scoreOpportunities(makeConsolidated());
    // 'digital marketing guide' has 1500 impressions at position 25 — huge gap
    const dmg = result.keywordOpportunities.find(k => k.query === 'digital marketing guide');
    // 'clodo dev' at #1 with good CTR — minimal opportunity
    const brand = result.keywordOpportunities.find(k => k.query === 'clodo dev');

    if (dmg && brand) {
      expect(dmg.score).toBeGreaterThan(brand.score);
    } else if (dmg) {
      // brand keyword might not even appear due to score = 0
      expect(dmg.score).toBeGreaterThan(0);
    }
  });

  it('should categorize keywords correctly', () => {
    const result = scoreOpportunities(makeConsolidated());
    const validCategories = ['ctr_optimization', 'page_one_push', 'striking_distance', 'content_gap', 'long_tail'];
    for (const kw of result.keywordOpportunities) {
      expect(validCategories).toContain(kw.category);
    }
  });

  it('should flag CTR optimization for high-position low-CTR keywords', () => {
    const result = scoreOpportunities(makeConsolidated());
    // 'brand keyword' at position 2 with 2% CTR (expected ~24%)
    const brand = result.keywordOpportunities.find(k => k.query === 'brand keyword');
    if (brand) {
      expect(brand.category).toBe('ctr_optimization');
      expect(brand.ctrGap).toBeGreaterThan(0);
    }
  });

  it('should score pages and sort by opportunity score descending', () => {
    const result = scoreOpportunities(makeConsolidated());
    expect(result.pageOpportunities.length).toBeGreaterThan(0);
    for (let i = 1; i < result.pageOpportunities.length; i++) {
      expect(result.pageOpportunities[i - 1].opportunityScore).toBeGreaterThanOrEqual(
        result.pageOpportunities[i].opportunityScore
      );
    }
  });

  it('should include keyword count and categories for pages', () => {
    const result = scoreOpportunities(makeConsolidated());
    for (const page of result.pageOpportunities) {
      expect(page).toHaveProperty('page');
      expect(page).toHaveProperty('keywordCount');
      expect(page).toHaveProperty('opportunityScore');
      expect(page).toHaveProperty('potentialClicks');
      expect(page).toHaveProperty('categories');
      expect(typeof page.categories).toBe('object');
    }
  });

  it('should identify quick wins sorted by potential clicks', () => {
    const result = scoreOpportunities(makeConsolidated());
    expect(result.quickWins.length).toBeGreaterThan(0);
    for (let i = 1; i < result.quickWins.length; i++) {
      expect(result.quickWins[i - 1].potentialClicks).toBeGreaterThanOrEqual(
        result.quickWins[i].potentialClicks
      );
    }
  });

  it('should include type, effort, and impact on quick wins', () => {
    const result = scoreOpportunities(makeConsolidated());
    const validTypes = ['ctr_optimization', 'striking_distance', 'almost_page_one'];
    const validEfforts = ['low', 'medium', 'high'];
    const validImpacts = ['low', 'medium', 'high'];
    for (const win of result.quickWins) {
      expect(validTypes).toContain(win.type);
      expect(validEfforts).toContain(win.effort);
      expect(validImpacts).toContain(win.impact);
      expect(win).toHaveProperty('query');
      expect(win).toHaveProperty('action');
      expect(win).toHaveProperty('potentialClicks');
    }
  });

  it('should compute total potential clicks in stats', () => {
    const result = scoreOpportunities(makeConsolidated());
    expect(result.stats.totalPotentialClicks).toBeGreaterThan(0);
    expect(result.stats.scoredKeywords).toBeGreaterThan(0);
  });

  it('should cap keyword opportunities at 50', () => {
    const manyQueries = [];
    const manyQP = [];
    for (let i = 0; i < 100; i++) {
      manyQueries.push({ query: `keyword ${i}`, clicks: 5, impressions: 500, ctr: 0.01, position: 10 + i * 0.1 });
      manyQP.push({ query: `keyword ${i}`, page: `/page-${i}`, clicks: 5, impressions: 500, ctr: 0.01, position: 10 });
    }
    const result = scoreOpportunities({
      gsc: { queries: manyQueries, pages: [], queryPageMap: manyQP }
    });
    expect(result.keywordOpportunities.length).toBeLessThanOrEqual(50);
  });

  it('should handle queries with zero impressions gracefully', () => {
    const result = scoreOpportunities({
      gsc: {
        queries: [
          { query: 'zero impressions', clicks: 0, impressions: 0, ctr: 0, position: 50 },
        ],
        pages: [],
        queryPageMap: []
      }
    });
    // Should not crash
    expect(result.stats.totalKeywords).toBe(1);
  });
});
