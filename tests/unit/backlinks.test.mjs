import { describe, it, expect, vi, beforeEach } from 'vitest';
import { analyzeBacklinks, estimateAuthorityFromGSC } from '../../src/extractors/backlinks.mjs';

// ─── Test Fixtures ──────────────────────────────────────────────────────────

function makeConsolidatedData(overrides = {}) {
  return {
    gsc: {
      queries: [
        { query: 'brand seo tool', clicks: 80, impressions: 200, ctr: 0.4, position: 1.5 },
        { query: 'best seo tools 2024', clicks: 50, impressions: 2000, ctr: 0.025, position: 3.0 },
        { query: 'keyword research guide', clicks: 20, impressions: 1800, ctr: 0.011, position: 7.0 },
        { query: 'page speed optimization', clicks: 30, impressions: 1500, ctr: 0.02, position: 5.0 },
        { query: 'technical seo checklist', clicks: 15, impressions: 900, ctr: 0.017, position: 11.0 },
        { query: 'content marketing strategy', clicks: 10, impressions: 3000, ctr: 0.003, position: 25.0 },
        { query: 'seo audit free', clicks: 5, impressions: 600, ctr: 0.008, position: 18.0 },
        { query: 'meta tags guide', clicks: 12, impressions: 800, ctr: 0.015, position: 8.0 },
      ],
      pages: [
        { page: 'https://example.com/blog/seo-tools', clicks: 60, impressions: 3000, ctr: 0.02, position: 6.5 },
        { page: 'https://example.com/blog/speed', clicks: 30, impressions: 1500, ctr: 0.02, position: 5.0 },
        { page: 'https://example.com/', clicks: 100, impressions: 500, ctr: 0.2, position: 1.5 },
      ],
      queryPageMap: [
        { query: 'best seo tools 2024', page: 'https://example.com/blog/seo-tools', clicks: 50, impressions: 2000, position: 3.0 },
        { query: 'page speed optimization', page: 'https://example.com/blog/speed', clicks: 30, impressions: 1500, position: 5.0 },
        { query: 'brand seo tool', page: 'https://example.com/', clicks: 80, impressions: 200, position: 1.5 },
      ]
    },
    metadata: { siteUrl: 'https://example.com' },
    ...overrides
  };
}

function makeEnv(overrides = {}) {
  return {
    KV_ANALYTICS: {
      get: vi.fn().mockResolvedValue(null),
      put: vi.fn().mockResolvedValue(undefined)
    },
    ...overrides
  };
}

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('Backlinks Extractor', () => {

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('estimateAuthorityFromGSC', () => {
    it('should return an authority score between 0 and 100', () => {
      const data = makeConsolidatedData();
      const result = estimateAuthorityFromGSC(data, 'https://example.com');

      expect(result).toBeDefined();
      expect(result.authorityScore).toBeGreaterThanOrEqual(0);
      expect(result.authorityScore).toBeLessThanOrEqual(100);
    });

    it('should return estimated authority level', () => {
      const data = makeConsolidatedData();
      const result = estimateAuthorityFromGSC(data, 'https://example.com');

      expect(['high', 'medium', 'low']).toContain(result.estimatedAuthority);
    });

    it('should include authority signals', () => {
      const data = makeConsolidatedData();
      const result = estimateAuthorityFromGSC(data, 'https://example.com');

      expect(result.signals).toBeDefined();
      expect(Array.isArray(result.signals)).toBe(true);
      expect(result.signals.length).toBeGreaterThan(0);
    });

    it('should identify page bottlenecks', () => {
      const data = makeConsolidatedData();
      const result = estimateAuthorityFromGSC(data, 'https://example.com');

      expect(result.pageBottlenecks).toBeDefined();
      expect(Array.isArray(result.pageBottlenecks)).toBe(true);
    });

    it('should include recommendations', () => {
      const data = makeConsolidatedData();
      const result = estimateAuthorityFromGSC(data, 'https://example.com');

      expect(result.recommendations).toBeDefined();
      expect(Array.isArray(result.recommendations)).toBe(true);
    });

    it('should handle empty GSC data', () => {
      const data = { gsc: { queries: [], pages: [] } };
      const result = estimateAuthorityFromGSC(data, 'https://example.com');

      expect(result.authorityScore).toBeGreaterThanOrEqual(0);
      expect(result.authorityScore).toBeLessThanOrEqual(100);
      expect(result.estimatedAuthority).toBeDefined();
    });

    it('should handle missing GSC data', () => {
      const result = estimateAuthorityFromGSC({}, 'https://example.com');

      expect(result.authorityScore).toBeGreaterThanOrEqual(0);
      expect(result.estimatedAuthority).toBeDefined();
    });

    it('should give higher scores to sites with more page-1 rankings', () => {
      const strongData = makeConsolidatedData({
        gsc: {
          queries: [
            { query: 'a', clicks: 100, impressions: 1000, position: 1 },
            { query: 'b', clicks: 80, impressions: 800, position: 2 },
            { query: 'c', clicks: 60, impressions: 600, position: 3 },
            { query: 'd', clicks: 50, impressions: 500, position: 4 },
            { query: 'e', clicks: 40, impressions: 400, position: 5 },
          ],
          pages: [
            { page: 'https://example.com/a', clicks: 330, impressions: 3300, position: 3 }
          ],
          queryPageMap: []
        }
      });

      const weakData = makeConsolidatedData({
        gsc: {
          queries: [
            { query: 'a', clicks: 2, impressions: 100, position: 40 },
            { query: 'b', clicks: 1, impressions: 80, position: 50 },
          ],
          pages: [
            { page: 'https://example.com/a', clicks: 3, impressions: 180, position: 45 }
          ],
          queryPageMap: []
        }
      });

      const strongResult = estimateAuthorityFromGSC(strongData, 'https://example.com');
      const weakResult = estimateAuthorityFromGSC(weakData, 'https://example.com');

      expect(strongResult.authorityScore).toBeGreaterThan(weakResult.authorityScore);
    });
  });

  describe('analyzeBacklinks', () => {
    it('should fall back to GSC estimation when no API keys are available', async () => {
      const data = makeConsolidatedData();
      const env = makeEnv();

      const result = await analyzeBacklinks(data, env);

      expect(result).toBeDefined();
      expect(result.mode).toBe('heuristic');
      expect(result.authorityScore).toBeGreaterThanOrEqual(0);
      expect(result.authorityScore).toBeLessThanOrEqual(100);
    });

    it('should include domain in result', async () => {
      const data = makeConsolidatedData();
      const env = makeEnv();

      const result = await analyzeBacklinks(data, env);

      expect(result.domain).toBeDefined();
    });

    it('should return structured result with all expected fields', async () => {
      const data = makeConsolidatedData();
      const env = makeEnv();

      const result = await analyzeBacklinks(data, env);

      expect(result).toHaveProperty('mode');
      expect(result).toHaveProperty('authorityScore');
      expect(result).toHaveProperty('estimatedAuthority');
      expect(result).toHaveProperty('signals');
      expect(result).toHaveProperty('recommendations');
      expect(result).toHaveProperty('pageBottlenecks');
    });

    it('should handle errors gracefully', async () => {
      const result = await analyzeBacklinks(null, makeEnv());

      expect(result).toBeDefined();
      // Should return some form of result even with null data
      expect(result.mode || result.error).toBeDefined();
    });
  });
});
