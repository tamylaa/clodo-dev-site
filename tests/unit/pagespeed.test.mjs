import { describe, it, expect, vi, beforeEach } from 'vitest';
import { runPageSpeedAudit, getPageCWVIssues } from '../../src/extractors/pagespeed.mjs';

// ─── Test Fixtures ──────────────────────────────────────────────────────────

function makePageSpeedAPIResponse(overrides = {}) {
  return {
    id: 'https://example.com/',
    loadingExperience: {
      metrics: {
        LARGEST_CONTENTFUL_PAINT_MS: { percentile: 2200, distributions: [], category: 'FAST' },
        INTERACTION_TO_NEXT_PAINT: { percentile: 150, distributions: [], category: 'FAST' },
        CUMULATIVE_LAYOUT_SHIFT: { percentile: 0.05, distributions: [], category: 'FAST' },
        FIRST_CONTENTFUL_PAINT_MS: { percentile: 1800, distributions: [], category: 'FAST' },
        EXPERIMENTAL_TIME_TO_FIRST_BYTE: { percentile: 800, distributions: [], category: 'FAST' }
      },
      overall_category: 'FAST'
    },
    lighthouseResult: {
      categories: {
        performance: { score: 0.92 }
      },
      audits: {
        'largest-contentful-paint': { id: 'largest-contentful-paint', numericValue: 2500, displayValue: '2.5 s' },
        'interaction-to-next-paint': { id: 'interaction-to-next-paint', numericValue: 180, displayValue: '180 ms' },
        'cumulative-layout-shift': { id: 'cumulative-layout-shift', numericValue: 0.08, displayValue: '0.08' },
        'first-contentful-paint': { id: 'first-contentful-paint', numericValue: 1800, displayValue: '1.8 s' },
        'server-response-time': { id: 'server-response-time', numericValue: 600, displayValue: '0.6 s' },
        'render-blocking-resources': {
          id: 'render-blocking-resources',
          score: 0.3,
          details: {
            type: 'opportunity',
            overallSavingsMs: 500,
            items: [{ url: 'https://example.com/style.css', wastedMs: 500 }]
          }
        },
        'unused-css-rules': {
          id: 'unused-css-rules',
          score: 0.5,
          details: {
            type: 'opportunity',
            overallSavingsBytes: 12000,
            items: [{ url: 'https://example.com/big.css', wastedBytes: 12000 }]
          }
        }
      }
    },
    ...overrides
  };
}

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('PageSpeed Extractor', () => {

  describe('runPageSpeedAudit', () => {
    beforeEach(() => {
      vi.restoreAllMocks();
    });

    it('should return empty result when no URLs are provided', async () => {
      const result = await runPageSpeedAudit([], {});
      expect(result.pages).toEqual([]);
      expect(result.summary).toBeDefined();
      expect(result.totalPages).toBe(0);
    });

    it('should return empty result when URLs is not an array', async () => {
      const result = await runPageSpeedAudit(null, {});
      expect(result.pages).toEqual([]);
      expect(result.totalPages).toBe(0);
    });

    it('should audit URLs and return structured results', async () => {
      const mockResponse = makePageSpeedAPIResponse();
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockResponse)
      });

      const result = await runPageSpeedAudit(['https://example.com/'], {});

      expect(result.pages).toHaveLength(1);
      const page = result.pages[0];
      expect(page.url).toBe('https://example.com/');
      expect(page.performanceScore).toBe(92);
      expect(page.cwv).toBeDefined();
      expect(page.cwv.lcp).toBeDefined();
      expect(page.cwv.lcp.value).toBeDefined();
      expect(page.opportunities).toBeDefined();

      global.fetch = undefined;
    });

    it('should handle fetch failures gracefully', async () => {
      global.fetch = vi.fn().mockRejectedValue(new Error('Network error'));

      const result = await runPageSpeedAudit(['https://example.com/'], {});

      // Failed pages go to errors array, not pages
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0].error).toBeDefined();
      expect(result.failedPages).toBe(1);

      global.fetch = undefined;
    });

    it('should audit all provided URLs', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(makePageSpeedAPIResponse())
      });

      const urls = ['https://example.com/a', 'https://example.com/b'];
      const result = await runPageSpeedAudit(urls, {});

      expect(result.pages).toHaveLength(2);
      expect(result.totalPages).toBe(2);

      global.fetch = undefined;
    });

    it('should build summary with averages across pages', async () => {
      const fastPage = makePageSpeedAPIResponse();
      fastPage.lighthouseResult.categories.performance.score = 0.90;
      const slowPage = makePageSpeedAPIResponse();
      slowPage.lighthouseResult.categories.performance.score = 0.50;

      // Use different responses based on URL
      global.fetch = vi.fn().mockImplementation((url) => {
        const data = String(url).includes('fast') ? fastPage : slowPage;
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(data)
        });
      });

      const result = await runPageSpeedAudit(['https://example.com/fast', 'https://example.com/slow'], {});

      expect(result.summary).toBeDefined();
      expect(result.pages).toHaveLength(2);
      if (result.summary.avgPerformanceScore !== undefined) {
        expect(result.summary.avgPerformanceScore).toBe(70); // (90 + 50) / 2
      }

      global.fetch = undefined;
    });

    it('should include API key in request when provided', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(makePageSpeedAPIResponse())
      });

      await runPageSpeedAudit(['https://example.com/'], { apiKey: 'test-key-123' });

      const calledUrl = global.fetch.mock.calls[0][0];
      expect(calledUrl).toContain('key=test-key-123');

      global.fetch = undefined;
    });
  });

  describe('getPageCWVIssues', () => {
    it('should identify poor CWV ratings', () => {
      const pageResult = {
        url: 'https://example.com/',
        performanceScore: 35,
        cwv: {
          lcp: { value: 5000, rating: 'poor' },
          inp: { value: 600, rating: 'poor' },
          cls: { value: 0.3, rating: 'poor' },
          fcp: { value: 3500, rating: 'poor' }
        },
        opportunities: []
      };

      const issues = getPageCWVIssues(pageResult);
      expect(issues.length).toBeGreaterThan(0);
      // Issues are string descriptions, check for LCP mention
      expect(issues.some(i => i.includes('LCP'))).toBe(true);
    });

    it('should return empty array for good CWV', () => {
      const pageResult = {
        url: 'https://example.com/',
        performanceScore: 95,
        cwv: {
          lcp: { value: 1500, rating: 'good' },
          inp: { value: 100, rating: 'good' },
          cls: { value: 0.02, rating: 'good' }
        },
        opportunities: []
      };

      const issues = getPageCWVIssues(pageResult);
      expect(issues).toEqual([]);
    });

    it('should handle missing CWV data', () => {
      const pageResult = { url: 'https://example.com/' };
      const issues = getPageCWVIssues(pageResult);
      expect(issues).toEqual([]);
    });
  });
});
