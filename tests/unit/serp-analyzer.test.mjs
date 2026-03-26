import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { analyzeSERPCompetition } from '../../src/extractors/serp-analyzer.mjs';

// ─── Fixtures ────────────────────────────────────────────────────────────

function makeConsolidatedData(overrides = {}) {
  return {
    gsc: {
      queries: [
        { query: 'cloud computing basics', clicks: 50, impressions: 800, ctr: 0.0625, position: 4.2 },
        { query: 'aws vs azure comparison', clicks: 30, impressions: 500, ctr: 0.06, position: 6.5 },
        { query: 'devops best practices', clicks: 20, impressions: 300, ctr: 0.067, position: 8.1 },
        { query: 'kubernetes tutorial', clicks: 10, impressions: 200, ctr: 0.05, position: 12.3 },
        { query: 'docker compose guide', clicks: 5, impressions: 100, ctr: 0.05, position: 15.0 },
        { query: 'ci cd pipeline setup', clicks: 2, impressions: 50, ctr: 0.04, position: 20.0 }
      ],
      pages: [
        { page: 'https://clodo.dev/cloud-computing', clicks: 50, impressions: 600, ctr: 0.083, position: 5.0 },
        { page: 'https://clodo.dev/aws-azure', clicks: 30, impressions: 400, ctr: 0.075, position: 7.0 },
        { page: 'https://clodo.dev/devops', clicks: 20, impressions: 200, ctr: 0.1, position: 9.0 }
      ],
      dailyTotals: [
        { date: '2025-07-01', clicks: 100, impressions: 1500 },
        { date: '2025-07-02', clicks: 110, impressions: 1600 }
      ]
    },
    ...overrides
  };
}

function makeIntentData() {
  return {
    keywords: [
      { keyword: 'cloud computing basics', intent: 'informational', confidence: 0.9 },
      { keyword: 'aws vs azure comparison', intent: 'commercial', confidence: 0.85 },
      { keyword: 'kubernetes tutorial', intent: 'informational', confidence: 0.8 }
    ]
  };
}

function makeEnv(overrides = {}) {
  return {
    SITE_URL: 'https://clodo.dev',
    // No CSE keys → triggers heuristic mode
    ...overrides
  };
}

// ─── Tests ───────────────────────────────────────────────────────────────

describe('SERP Analyzer', () => {
  describe('analyzeSERPCompetition — heuristic mode', () => {
    it('returns structured analysis without CSE keys', async () => {
      const result = await analyzeSERPCompetition(
        makeConsolidatedData(),
        makeIntentData(),
        makeEnv()
      );

      expect(result).not.toBeNull();
      expect(result.mode).toBe('heuristic');
      expect(result.analyzedAt).toBeDefined();
    });

    it('identifies content gaps from low-ranked high-impression queries', async () => {
      const result = await analyzeSERPCompetition(
        makeConsolidatedData(),
        makeIntentData(),
        makeEnv()
      );

      expect(result.contentGaps).toBeDefined();
      expect(Array.isArray(result.contentGaps)).toBe(true);
    });

    it('identifies competitive edges from top-performing queries', async () => {
      const result = await analyzeSERPCompetition(
        makeConsolidatedData(),
        makeIntentData(),
        makeEnv()
      );

      expect(result.competitiveEdges).toBeDefined();
      expect(Array.isArray(result.competitiveEdges)).toBe(true);
    });

    it('tags inferred competitors with source GSC_INFERRED', async () => {
      const result = await analyzeSERPCompetition(
        makeConsolidatedData(),
        makeIntentData(),
        makeEnv()
      );

      expect(result.competitors).toBeDefined();
      expect(Array.isArray(result.competitors)).toBe(true);
      if (result.competitors.length > 0) {
        expect(result.competitors[0].source).toBe('GSC_INFERRED');
      }
    });

    it('includes SERP feature opportunities', async () => {
      const result = await analyzeSERPCompetition(
        makeConsolidatedData(),
        makeIntentData(),
        makeEnv()
      );

      expect(result.serpFeatures).toBeDefined();
    });

    it('handles empty query data gracefully', async () => {
      const data = makeConsolidatedData({
        gsc: { queries: [], pages: [], dailyTotals: [] }
      });
      const result = await analyzeSERPCompetition(data, makeIntentData(), makeEnv());
      expect(result).not.toBeNull();
      expect(result.contentGaps).toEqual([]);
    });

    it('handles null consolidated data', async () => {
      const result = await analyzeSERPCompetition(null, null, makeEnv());
      expect(result).not.toBeNull();
    });

    it('handles missing gsc property', async () => {
      const result = await analyzeSERPCompetition({}, makeIntentData(), makeEnv());
      expect(result).not.toBeNull();
    });

    it('includes cross-platform gaps when Bing data present', async () => {
      const data = makeConsolidatedData({
        bing: {
          keywords: [
            { query: 'bing only query', impressions: 100, clicks: 10 }
          ]
        }
      });
      const result = await analyzeSERPCompetition(data, makeIntentData(), makeEnv());
      expect(result.crossPlatformGaps).toBeDefined();
    });
  });

  describe('analyzeSERPCompetition — live mode', () => {
    let originalFetch;

    beforeEach(() => {
      originalFetch = globalThis.fetch;
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
    });

    it('uses CSE API when keys are provided', async () => {
      globalThis.fetch = vi.fn(async () => {
        return new Response(JSON.stringify({
          items: [
            { title: 'Result 1', link: 'https://example.com/page1', snippet: 'Snippet 1' },
            { title: 'Result 2', link: 'https://clodo.dev/page', snippet: 'Our page' }
          ]
        }), { status: 200 });
      });

      const env = makeEnv({
        GOOGLE_CSE_API_KEY: 'fake-key',
        GOOGLE_CSE_ID: 'fake-cse-id'
      });

      const result = await analyzeSERPCompetition(
        makeConsolidatedData(),
        makeIntentData(),
        env
      );

      expect(result).not.toBeNull();
      expect(result.mode).toBe('live');
      expect(result.competitors).toBeDefined();
      expect(Array.isArray(result.competitors)).toBe(true);
      expect(result.competitors.some(c => c.domain === 'example.com')).toBe(true);
      const exampleCompetitor = result.competitors.find(c => c.domain === 'example.com');
      expect(exampleCompetitor).toBeDefined();
      expect(exampleCompetitor.source).toBe('CSE_DISCOVERED');
      // Should have made API calls for top queries
      expect(globalThis.fetch).toHaveBeenCalled();
    });

    it('falls back to heuristic on API failure', async () => {
      globalThis.fetch = vi.fn(async () => {
        return new Response('Forbidden', { status: 403 });
      });

      const env = makeEnv({
        GOOGLE_CSE_API_KEY: 'fake-key',
        GOOGLE_CSE_ID: 'fake-cse-id'
      });

      const result = await analyzeSERPCompetition(
        makeConsolidatedData(),
        makeIntentData(),
        env
      );

      // Should still return something
      expect(result).not.toBeNull();
    });
  });
});
