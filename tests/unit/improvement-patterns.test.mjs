import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  detectImprovementPatterns,
  findApplicableUrls,
  buildPatternPromptSection,
  loadImpactSummaries,
} from '../../src/feedback/improvement-patterns.mjs';

// ── Test Helpers ────────────────────────────────────────────────────────

function createMockEnv(kvData = {}) {
  const store = new Map(Object.entries(kvData).map(([k, v]) => [k, JSON.stringify(v)]));

  return {
    KV_HISTORY: {
      async get(key, type) {
        const v = store.get(key);
        if (v === undefined) return null;
        if (type === 'json') return JSON.parse(v);
        return v;
      },
      async put(key, value, opts) {
        store.set(key, typeof value === 'string' ? value : JSON.stringify(value));
      },
      async list({ prefix = '', limit = 200 } = {}) {
        const keys = [];
        for (const k of store.keys()) {
          if (k.startsWith(prefix)) keys.push({ name: k });
        }
        return { keys: keys.slice(0, limit) };
      },
    },
  };
}

function buildImpactSummary(overrides = {}) {
  return {
    recordId: 'impr-test-1',
    storedAt: new Date().toISOString(),
    entityType: 'product',
    changeType: 'modified',
    severity: 'high',
    modifications: ['title', 'content'],
    verdict: 'positive',
    linkedRecommendationId: null,
    finalImpact: {
      success: true,
      confidence: 0.85,
      daysAfter: 28,
      baseline: { clicks: 40, impressions: 1000, ctr: 0.04, position: 12 },
      current: { clicks: 60, impressions: 1500, ctr: 0.04, position: 8 },
      deltas: { clicks: 20, impressions: 500, ctr: 0, position: 4 },
    },
    impacts: [
      { daysAfter: 7, success: true, confidence: 0.6 },
      { daysAfter: 14, success: true, confidence: 0.75 },
      { daysAfter: 28, success: true, confidence: 0.85 },
    ],
    ...overrides,
  };
}

function buildSummarySet(configs) {
  return configs.map((c, i) => buildImpactSummary({
    recordId: `impr-${i}`,
    ...c,
  }));
}

// ── Tests ───────────────────────────────────────────────────────────────

describe('Improvement Patterns', () => {
  describe('detectImprovementPatterns', () => {
    it('returns empty for no data', () => {
      const result = detectImprovementPatterns([]);
      expect(result.patterns).toEqual([]);
      expect(result.topInsight).toBeNull();
      expect(result.stats.totalRecords).toBe(0);
    });

    it('returns empty for null input', () => {
      const result = detectImprovementPatterns(null);
      expect(result.patterns).toEqual([]);
    });

    it('needs minimum 3 measured records for patterns', () => {
      const summaries = buildSummarySet([
        { verdict: 'positive' },
        { verdict: 'negative' },
      ]);

      const result = detectImprovementPatterns(summaries);
      expect(result.patterns).toEqual([]);
      expect(result.topInsight).toContain('Only 2');
    });

    it('detects entity type patterns', () => {
      const summaries = buildSummarySet([
        { entityType: 'product', verdict: 'positive' },
        { entityType: 'product', verdict: 'positive' },
        { entityType: 'product', verdict: 'negative' },
        { entityType: 'page', verdict: 'positive' },
        { entityType: 'page', verdict: 'negative' },
        { entityType: 'page', verdict: 'negative' },
      ]);

      const result = detectImprovementPatterns(summaries);
      const entityPatterns = result.patterns.filter(p => p.type === 'entity-type');

      expect(entityPatterns.length).toBeGreaterThanOrEqual(2);

      const productPattern = entityPatterns.find(p => p.entityType === 'product');
      expect(productPattern).toBeDefined();
      expect(productPattern.successRate).toBe(67); // 2/3
      expect(productPattern.sampleSize).toBe(3);

      const pagePattern = entityPatterns.find(p => p.entityType === 'page');
      expect(pagePattern).toBeDefined();
      expect(pagePattern.successRate).toBe(33); // 1/3
    });

    it('detects modification field patterns', () => {
      const summaries = buildSummarySet([
        { modifications: ['title'], verdict: 'positive' },
        { modifications: ['title'], verdict: 'positive' },
        { modifications: ['title', 'content'], verdict: 'positive' },
        { modifications: ['content'], verdict: 'negative' },
        { modifications: ['content'], verdict: 'negative' },
      ]);

      const result = detectImprovementPatterns(summaries);
      const fieldPatterns = result.patterns.filter(p => p.type === 'modification-field');

      const titlePattern = fieldPatterns.find(p => p.field === 'title');
      expect(titlePattern).toBeDefined();
      expect(titlePattern.successRate).toBe(100); // 3/3

      const contentPattern = fieldPatterns.find(p => p.field === 'content');
      expect(contentPattern).toBeDefined();
      expect(contentPattern.successRate).toBeLessThan(50); // 1/3
    });

    it('detects change type patterns', () => {
      const summaries = buildSummarySet([
        { changeType: 'modified', verdict: 'positive' },
        { changeType: 'modified', verdict: 'positive' },
        { changeType: 'added', verdict: 'positive' },
        { changeType: 'added', verdict: 'positive' },
      ]);

      const result = detectImprovementPatterns(summaries);
      const changePatterns = result.patterns.filter(p => p.type === 'change-type');
      expect(changePatterns.length).toBeGreaterThanOrEqual(2);
    });

    it('detects severity patterns', () => {
      const summaries = buildSummarySet([
        { severity: 'high', verdict: 'positive' },
        { severity: 'high', verdict: 'positive' },
        { severity: 'medium', verdict: 'negative' },
        { severity: 'medium', verdict: 'negative' },
      ]);

      const result = detectImprovementPatterns(summaries);
      const severityPatterns = result.patterns.filter(p => p.type === 'severity');

      const highPattern = severityPatterns.find(p => p.severity === 'high');
      expect(highPattern.successRate).toBe(100);

      const medPattern = severityPatterns.find(p => p.severity === 'medium');
      expect(medPattern.successRate).toBe(0);
    });

    it('detects combined patterns (entity × field)', () => {
      const summaries = buildSummarySet([
        { entityType: 'product', modifications: ['title'], verdict: 'positive' },
        { entityType: 'product', modifications: ['title'], verdict: 'positive' },
        { entityType: 'page', modifications: ['title'], verdict: 'negative' },
        { entityType: 'page', modifications: ['title'], verdict: 'negative' },
      ]);

      const result = detectImprovementPatterns(summaries);
      const combinedPatterns = result.patterns.filter(p => p.type === 'combined');

      const prodTitle = combinedPatterns.find(p => p.entityType === 'product' && p.field === 'title');
      expect(prodTitle).toBeDefined();
      expect(prodTitle.successRate).toBe(100);
      expect(prodTitle.description).toContain('Title');
      expect(prodTitle.description).toContain('Product');
    });

    it('sorts patterns by confidence × sampleSize', () => {
      const summaries = buildSummarySet([
        // 5 positive products — high confidence × size
        { entityType: 'product', modifications: ['title'], verdict: 'positive' },
        { entityType: 'product', modifications: ['title'], verdict: 'positive' },
        { entityType: 'product', modifications: ['title'], verdict: 'positive' },
        { entityType: 'product', modifications: ['title'], verdict: 'positive' },
        { entityType: 'product', modifications: ['title'], verdict: 'positive' },
        // 2 mixed pages — lower confidence
        { entityType: 'page', modifications: ['content'], verdict: 'positive' },
        { entityType: 'page', modifications: ['content'], verdict: 'negative' },
      ]);

      const result = detectImprovementPatterns(summaries);
      // High-confidence, large-sample patterns should be first
      expect(result.patterns[0].sampleSize).toBeGreaterThanOrEqual(2);
    });

    it('generates top insight from effective patterns', () => {
      const summaries = buildSummarySet([
        { entityType: 'product', modifications: ['title'], verdict: 'positive' },
        { entityType: 'product', modifications: ['title'], verdict: 'positive' },
        { entityType: 'product', modifications: ['title'], verdict: 'positive' },
      ]);

      const result = detectImprovementPatterns(summaries);
      expect(result.topInsight).toBeTruthy();
      expect(result.topInsight).toContain('100%');
    });

    it('skips inconclusive verdicts', () => {
      const summaries = buildSummarySet([
        { verdict: 'positive' },
        { verdict: 'inconclusive' },
        { verdict: 'inconclusive' },
        { verdict: 'inconclusive' },
      ]);

      const result = detectImprovementPatterns(summaries);
      expect(result.stats.withVerdict).toBe(1);
    });

    it('computes average impact for positive records', () => {
      const summaries = buildSummarySet([
        {
          verdict: 'positive',
          entityType: 'product',
          finalImpact: { deltas: { clicks: 20, impressions: 500, position: 3, ctr: 0.01 }, success: true },
        },
        {
          verdict: 'positive',
          entityType: 'product',
          finalImpact: { deltas: { clicks: 10, impressions: 300, position: 5, ctr: 0.02 }, success: true },
        },
        {
          verdict: 'negative',
          entityType: 'product',
          finalImpact: { deltas: { clicks: -5, impressions: -100, position: -2, ctr: -0.01 }, success: false },
        },
      ]);

      const result = detectImprovementPatterns(summaries);
      const entityPattern = result.patterns.find(p => p.type === 'entity-type' && p.entityType === 'product');
      expect(entityPattern.avgImpact).not.toBeNull();
      expect(entityPattern.avgImpact.clicksGain).toBe(15); // (20+10)/2
      expect(entityPattern.avgImpact.positionGain).toBe(4); // (3+5)/2
    });

    it('provides stats in output', () => {
      const summaries = buildSummarySet([
        { verdict: 'positive' },
        { verdict: 'positive' },
        { verdict: 'negative' },
        { verdict: 'likely-positive' },
      ]);

      const result = detectImprovementPatterns(summaries);
      expect(result.stats.totalRecords).toBe(4);
      expect(result.stats.withVerdict).toBe(4);
      expect(result.stats.positiveCount).toBe(3); // positive + likely-positive
      expect(result.stats.negativeCount).toBe(1);
    });
  });

  describe('findApplicableUrls', () => {
    const shopifyData = {
      products: [
        { url: 'https://example.com/products/wallet', handle: 'wallet', title: 'Wallet', wordCount: 50, imagesWithoutAlt: 2 },
        { url: 'https://example.com/products/bag', handle: 'bag', title: 'A Really Great Leather Bag With Long Title', wordCount: 500, imagesWithoutAlt: 0 },
      ],
      pages: [
        { url: 'https://example.com/pages/about', handle: 'about', title: 'About', wordCount: 30, imagesWithoutAlt: 0 },
      ],
      collections: [],
      blogPosts: [],
    };

    const consolidatedData = {
      gsc: {
        pages: [
          { page: 'https://example.com/products/wallet', clicks: 50, impressions: 1000, ctr: 0.05, position: 10 },
          { page: 'https://example.com/products/bag', clicks: 30, impressions: 800, ctr: 0.0375, position: 15 },
          { page: 'https://example.com/pages/about', clicks: 5, impressions: 50, ctr: 0.1, position: 20 },
        ],
      },
    };

    it('finds pages where pattern is applicable', () => {
      const pattern = {
        type: 'modification-field',
        field: 'title',
        entityType: null,
        description: 'Title modifications',
        successRate: 80,
        sampleSize: 5,
      };

      const urls = findApplicableUrls(pattern, shopifyData, consolidatedData);
      // Wallet has short title (6 chars < 30), About has short title (5 chars < 30)
      const handles = urls.map(u => u.handle);
      expect(handles).toContain('wallet');
      expect(handles).toContain('about');
      // Bag has long title, should not be included
      expect(handles).not.toContain('bag');
    });

    it('finds pages for content pattern (thin content)', () => {
      const pattern = {
        type: 'modification-field',
        field: 'content',
        entityType: null,
        description: 'Content modifications',
        successRate: 75,
        sampleSize: 4,
      };

      const urls = findApplicableUrls(pattern, shopifyData, consolidatedData);
      // Wallet (50 words < 100), About (30 words < 100)
      const handles = urls.map(u => u.handle);
      expect(handles).toContain('wallet');
      expect(handles).toContain('about');
      // Bag has 500 words, should not be included
      expect(handles).not.toContain('bag');
    });

    it('finds pages for image alt text pattern', () => {
      const pattern = {
        type: 'modification-field',
        field: 'imagesWithoutAlt',
        entityType: null,
        description: 'Image alt text fixes',
        successRate: 90,
        sampleSize: 3,
      };

      const urls = findApplicableUrls(pattern, shopifyData, consolidatedData);
      // Only wallet has imagesWithoutAlt > 0
      expect(urls).toHaveLength(1);
      expect(urls[0].handle).toBe('wallet');
    });

    it('filters by entity type when pattern specifies it', () => {
      const pattern = {
        type: 'entity-type',
        entityType: 'product',
        description: 'Product changes',
        successRate: 70,
        sampleSize: 5,
      };

      const urls = findApplicableUrls(pattern, shopifyData, consolidatedData);
      const entityTypes = urls.map(u => u.entityType);
      expect(entityTypes.every(t => t === 'product')).toBe(true);
    });

    it('sorts by impressions (highest first)', () => {
      const pattern = {
        type: 'entity-type',
        entityType: 'product',
        description: 'Product changes',
        successRate: 70,
        sampleSize: 5,
      };

      const urls = findApplicableUrls(pattern, shopifyData, consolidatedData);
      if (urls.length > 1) {
        expect(urls[0].currentMetrics.impressions).toBeGreaterThanOrEqual(urls[1].currentMetrics.impressions);
      }
    });

    it('returns empty for null input', () => {
      expect(findApplicableUrls(null, shopifyData, consolidatedData)).toEqual([]);
      expect(findApplicableUrls({}, null, consolidatedData)).toEqual([]);
    });

    it('excludes pages with insufficient GSC impressions', () => {
      const lowVisConso = {
        gsc: {
          pages: [
            { page: 'https://example.com/products/wallet', clicks: 0, impressions: 5, ctr: 0, position: 50 },
          ],
        },
      };

      const pattern = {
        type: 'entity-type',
        entityType: 'product',
        description: 'Product changes',
        successRate: 70,
        sampleSize: 5,
      };

      const urls = findApplicableUrls(pattern, shopifyData, lowVisConso);
      expect(urls).toEqual([]);
    });
  });

  describe('buildPatternPromptSection', () => {
    it('returns stub for no patterns', () => {
      const section = buildPatternPromptSection({ patterns: [], stats: {} });
      expect(section.heading).toContain('Content Change');
      expect(section.content).toContain('Insufficient');
    });

    it('returns stub for null input', () => {
      const section = buildPatternPromptSection(null);
      expect(section.content).toContain('Insufficient');
    });

    it('builds prompt with effective patterns', () => {
      const patternsResult = {
        patterns: [
          { description: 'Title modifications', successRate: 85, sampleSize: 5, avgImpact: { positionGain: 3.5, clicksGain: 15, ctrGain: 0.01 } },
          { description: 'Content/body modifications', successRate: 25, sampleSize: 4, avgImpact: null },
        ],
        topInsight: 'Title modifications show 85% success rate',
        stats: { totalRecords: 10, withVerdict: 9, positiveCount: 6, negativeCount: 3 },
      };

      const section = buildPatternPromptSection(patternsResult);

      expect(section.heading).toContain('Measured');
      expect(section.content).toContain('EFFECTIVE');
      expect(section.content).toContain('Title modifications');
      expect(section.content).toContain('85%');
      expect(section.content).toContain('+3.5 positions');
      expect(section.content).toContain('INEFFECTIVE');
      expect(section.content).toContain('RECOMMENDATION');
      expect(section.content).toContain('CAUTION');
      expect(section.content).toContain('KEY INSIGHT');
    });

    it('includes stats in header', () => {
      const patternsResult = {
        patterns: [{ description: 'test', successRate: 70, sampleSize: 5 }],
        stats: { totalRecords: 10, withVerdict: 8, positiveCount: 6, negativeCount: 2 },
      };

      const section = buildPatternPromptSection(patternsResult);
      expect(section.content).toContain('8 measured content changes');
      expect(section.content).toContain('6 positive');
    });

    it('handles patterns with no avgImpact', () => {
      const patternsResult = {
        patterns: [{ description: 'Tag changes', successRate: 50, sampleSize: 4, avgImpact: null }],
        stats: { withVerdict: 4, positiveCount: 2, negativeCount: 2 },
      };

      const section = buildPatternPromptSection(patternsResult);
      expect(section.content).not.toContain('undefined');
    });
  });

  describe('loadImpactSummaries', () => {
    it('loads summaries from KV', async () => {
      const env = createMockEnv({
        'improvement-impact:impr-1': buildImpactSummary({ recordId: 'impr-1' }),
        'improvement-impact:impr-2': buildImpactSummary({ recordId: 'impr-2' }),
      });

      const summaries = await loadImpactSummaries(env);
      expect(summaries).toHaveLength(2);
    });

    it('returns empty for no KV', async () => {
      const summaries = await loadImpactSummaries({});
      expect(summaries).toEqual([]);
    });

    it('filters by days', async () => {
      const oldDate = new Date(Date.now() - 120 * 86400 * 1000).toISOString();
      const env = createMockEnv({
        'improvement-impact:impr-old': buildImpactSummary({ recordId: 'impr-old', storedAt: oldDate }),
        'improvement-impact:impr-new': buildImpactSummary({ recordId: 'impr-new', storedAt: new Date().toISOString() }),
      });

      const summaries = await loadImpactSummaries(env, { days: 30 });
      expect(summaries).toHaveLength(1);
      expect(summaries[0].recordId).toBe('impr-new');
    });
  });
});
