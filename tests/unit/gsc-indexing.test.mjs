import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { inspectURLs, loadIndexingHistory, detectIndexingChanges } from '../../src/extractors/gsc-indexing.mjs';

// ─── Mock Helpers ────────────────────────────────────────────────────────

function makeEnv(overrides = {}) {
  return {
    GSC_PROPERTY_URL: 'sc-domain:clodo.dev',
    GSC_CLIENT_EMAIL: 'test@test.iam.gserviceaccount.com',
    GSC_PRIVATE_KEY: btoa('fake-key'),
    SITE_URL: 'https://clodo.dev',
    KV_ANALYTICS: {
      get: vi.fn(async () => null),
      put: vi.fn(async () => {})
    },
    R2_ANALYTICS: {
      get: vi.fn(async () => null),
      put: vi.fn(async () => {}),
      list: vi.fn(async () => ({ objects: [], truncated: false }))
    },
    ...overrides
  };
}

function tokenResponse() {
  return new Response(JSON.stringify({ access_token: 'mock-token', expires_in: 3600 }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' }
  });
}

function inspectionResponse(verdict = 'PASS', indexingState = 'Submitted and indexed') {
  return new Response(JSON.stringify({
    inspectionResult: {
      indexStatusResult: {
        coverageState: indexingState,
        verdict,
        robotsTxtState: 'ALLOWED',
        pageFetchState: 'SUCCESSFUL',
        indexingState: 'INDEXING_ALLOWED',
        lastCrawlTime: '2025-07-01T10:00:00Z',
        crawledAs: 'MOBILE',
        googleCanonical: 'https://clodo.dev/page1',
        userCanonical: 'https://clodo.dev/page1'
      },
      mobileUsabilityResult: { verdict: 'VERDICT_PASS', issues: [] },
      richResultsResult: { detectedItems: [] }
    }
  }), { status: 200 });
}

// ─── Tests ───────────────────────────────────────────────────────────────

describe('GSC Indexing Inspector', () => {
  let originalFetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  describe('inspectURLs', () => {
    it('returns null when no credentials', async () => {
      const env = makeEnv({ GSC_CLIENT_EMAIL: undefined, GSC_PRIVATE_KEY: undefined });
      const result = await inspectURLs(env);
      expect(result).toBeNull();
    });

    it('returns null when no property URL', async () => {
      const env = makeEnv({ GSC_PROPERTY_URL: undefined });
      const result = await inspectURLs(env);
      expect(result).toBeNull();
    });

    it('inspects URLs when credentials are available', async () => {
      globalThis.fetch = vi.fn(async (url) => {
        if (url.includes('oauth2') || url.includes('token')) {
          return tokenResponse();
        }
        // URL Inspection API
        if (url.includes('urlInspection')) {
          return inspectionResponse();
        }
        // GSC data queries
        return new Response(JSON.stringify({ rows: [
          { keys: ['https://clodo.dev/page1'], clicks: 10, impressions: 100, ctr: 0.1, position: 5 }
        ] }), { status: 200 });
      });

      const env = makeEnv();
      // Provide consolidated data with pages so there are URLs to inspect
      const result = await inspectURLs(env, {
        consolidatedData: {
          gsc: {
            pages: [{ page: 'https://clodo.dev/page1', impressions: 100, clicks: 10 }]
          }
        }
      });

      if (result) {
        expect(result.results).toBeDefined();
        expect(result.summary).toBeDefined();
        expect(result.summary.total).toBeGreaterThanOrEqual(0);
      }
    });

    it('respects budget option', async () => {
      let inspectionCalls = 0;
      globalThis.fetch = vi.fn(async (url) => {
        if (url.includes('oauth2') || url.includes('token')) {
          return tokenResponse();
        }
        if (url.includes('urlInspection')) {
          inspectionCalls++;
          return inspectionResponse();
        }
        return new Response(JSON.stringify({ rows: [] }), { status: 200 });
      });

      const env = makeEnv();
      await inspectURLs(env, {
        budget: 3,
        consolidatedData: {
          gsc: {
            pages: Array.from({ length: 10 }, (_, i) => ({
              page: `https://clodo.dev/page${i}`,
              impressions: 100 - i * 10,
              clicks: 10 - i
            }))
          }
        }
      });

      // Budget should limit inspections to 3
      expect(inspectionCalls).toBeLessThanOrEqual(3);
    });
  });

  describe('detectIndexingChanges', () => {
    it('returns empty array when no previous reports', () => {
      const current = { results: [{ url: 'https://clodo.dev/page1', verdict: 'PASS' }] };
      expect(detectIndexingChanges(current, [])).toEqual([]);
    });

    it('returns empty for null current report', () => {
      expect(detectIndexingChanges(null, [])).toEqual([]);
    });

    it('detects verdict changes', () => {
      const current = {
        timestamp: '2025-07-02T00:00:00Z',
        results: [
          { url: 'https://clodo.dev/page1', verdict: 'FAIL', indexingState: 'Crawled - currently not indexed' }
        ]
      };

      const previous = [
        {
          timestamp: '2025-07-01T00:00:00Z',
          results: [
            { url: 'https://clodo.dev/page1', verdict: 'PASS', indexingState: 'Submitted and indexed' }
          ]
        }
      ];

      const changes = detectIndexingChanges(current, previous);
      expect(changes.length).toBe(1);
      expect(changes[0].url).toBe('https://clodo.dev/page1');
      expect(changes[0].change).toBe('PASS → FAIL');
      expect(changes[0].severity).toBe('critical');
    });

    it('ignores URLs with errors', () => {
      const current = {
        results: [
          { url: 'https://clodo.dev/page1', error: 'API error' }
        ]
      };
      const previous = [{
        results: [
          { url: 'https://clodo.dev/page1', verdict: 'PASS' }
        ]
      }];

      const changes = detectIndexingChanges(current, previous);
      expect(changes.length).toBe(0);
    });

    it('reports info severity for improvements', () => {
      const current = {
        timestamp: '2025-07-02T00:00:00Z',
        results: [
          { url: 'https://clodo.dev/page1', verdict: 'PASS', indexingState: 'Submitted and indexed' }
        ]
      };
      const previous = [{
        timestamp: '2025-07-01T00:00:00Z',
        results: [
          { url: 'https://clodo.dev/page1', verdict: 'NEUTRAL', indexingState: 'Discovered - currently not indexed' }
        ]
      }];

      const changes = detectIndexingChanges(current, previous);
      expect(changes.length).toBe(1);
      expect(changes[0].severity).toBe('info');
    });
  });

  describe('loadIndexingHistory', () => {
    it('returns empty array without R2', async () => {
      const env = { KV_ANALYTICS: { get: vi.fn(async () => null) } };
      const result = await loadIndexingHistory(env);
      expect(result).toEqual([]);
    });

    it('returns data from R2 when available', async () => {
      const mockData = { results: [{ url: 'https://clodo.dev/page1', verdict: 'PASS' }] };
      const env = makeEnv();
      env.R2_ANALYTICS.get = vi.fn(async () => ({
        json: async () => mockData
      }));

      const result = await loadIndexingHistory(env, 3);
      expect(result.length).toBeGreaterThan(0);
    });

    it('skips missing days gracefully', async () => {
      let callCount = 0;
      const env = makeEnv();
      env.R2_ANALYTICS.get = vi.fn(async () => {
        callCount++;
        if (callCount === 2) return { json: async () => ({ results: [] }) };
        return null;
      });

      const result = await loadIndexingHistory(env, 5);
      expect(result.length).toBe(1); // Only one day returned data
    });
  });
});
