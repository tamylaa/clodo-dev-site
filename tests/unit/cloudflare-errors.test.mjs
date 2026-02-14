import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { extractCloudflareErrors } from '../../src/extractors/cloudflare-errors.mjs';

// ─── Mock Helpers ────────────────────────────────────────────────────────

function makeEnv(overrides = {}) {
  return {
    CLOUDFLARE_API_TOKEN: 'mock-api-token',
    CLOUDFLARE_ZONE_ID: 'mock-zone-id',
    ...overrides
  };
}

function graphqlResponse(data) {
  return new Response(JSON.stringify({ data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' }
  });
}

function make4xxResponse() {
  return graphqlResponse({
    viewer: {
      zones: [{
        httpRequestsAdaptiveGroups: [
          {
            dimensions: { clientRequestPath: '/missing-page', edgeResponseStatus: 404 },
            count: 25
          },
          {
            dimensions: { clientRequestPath: '/forbidden', edgeResponseStatus: 403 },
            count: 10
          }
        ]
      }]
    }
  });
}

function make5xxResponse() {
  return graphqlResponse({
    viewer: {
      zones: [{
        httpRequestsAdaptiveGroups: [
          {
            dimensions: { clientRequestPath: '/api/broken', edgeResponseStatus: 500 },
            count: 5
          },
          {
            dimensions: { clientRequestPath: '/gateway', edgeResponseStatus: 502 },
            count: 3
          }
        ]
      }]
    }
  });
}

function makeTrendResponse() {
  return graphqlResponse({
    viewer: {
      zones: [{
        httpRequestsAdaptiveGroups: [
          { dimensions: { date: '2025-07-01' }, count: 15 },
          { dimensions: { date: '2025-07-02' }, count: 20 }
        ]
      }]
    }
  });
}

function makeSecurityResponse() {
  return graphqlResponse({
    viewer: {
      zones: [{
        firewallEventsAdaptiveGroups: [
          {
            dimensions: { action: 'block', source: 'rateLimit', clientCountryName: 'China' },
            count: 50
          },
          {
            dimensions: { action: 'challenge', source: 'waf', clientCountryName: 'Russia' },
            count: 15
          }
        ]
      }]
    }
  });
}

function makePerformanceResponse() {
  return graphqlResponse({
    viewer: {
      zones: [{
        httpRequestsAdaptiveGroups: [
          {
            dimensions: { date: '2025-07-01' },
            count: 1000,
            avg: { edgeTimeToFirstByteMs: 120 },
            quantiles: {
              edgeTimeToFirstByteMsP50: 80,
              edgeTimeToFirstByteMsP95: 250,
              edgeTimeToFirstByteMsP99: 500
            }
          },
          {
            dimensions: { date: '2025-07-02' },
            count: 1200,
            avg: { edgeTimeToFirstByteMs: 110 },
            quantiles: {
              edgeTimeToFirstByteMsP50: 75,
              edgeTimeToFirstByteMsP95: 230,
              edgeTimeToFirstByteMsP99: 480
            }
          }
        ]
      }]
    }
  });
}

// ─── Tests ───────────────────────────────────────────────────────────────

describe('Cloudflare Errors Extractor', () => {
  let originalFetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  describe('extractCloudflareErrors', () => {
    it('returns null when no CLOUDFLARE_API_TOKEN', async () => {
      const result = await extractCloudflareErrors(makeEnv({ CLOUDFLARE_API_TOKEN: undefined }));
      expect(result).toBeNull();
    });

    it('returns null when no CLOUDFLARE_ZONE_ID', async () => {
      const result = await extractCloudflareErrors(makeEnv({ CLOUDFLARE_ZONE_ID: undefined }));
      expect(result).toBeNull();
    });

    it('extracts HTTP errors, security events, and performance data', async () => {
      globalThis.fetch = vi.fn(async (url, opts) => {
        const body = opts?.body ? JSON.parse(opts.body) : {};
        const query = body.query || '';

        // Check what the query is asking for
        if (query.includes('firewallEventsAdaptiveGroups')) {
          return makeSecurityResponse();
        }
        if (query.includes('edgeTimeToFirstByteMs') || query.includes('contentTypeName')) {
          return makePerformanceResponse();
        }
        if (query.includes('edgeResponseStatus_lt: 500') && query.includes('edgeResponseStatus_geq: 400')) {
          return make4xxResponse();
        }
        if (query.includes('edgeResponseStatus_geq: 500')) {
          return make5xxResponse();
        }
        if (query.includes('edgeResponseStatus_geq: 400') && !query.includes('edgeResponseStatus_lt')) {
          return makeTrendResponse();
        }
        // Default fallback
        return graphqlResponse({ viewer: { zones: [{ httpRequestsAdaptiveGroups: [] }] } });
      });

      const result = await extractCloudflareErrors(makeEnv());

      expect(result).not.toBeNull();
      expect(result.timestamp).toBeDefined();
      expect(result.httpErrors).toBeDefined();
      expect(result.httpErrors.total4xx).toBeGreaterThan(0);
      expect(result.httpErrors.total5xx).toBeGreaterThan(0);
      expect(result.httpErrors.totalErrors).toBe(result.httpErrors.total4xx + result.httpErrors.total5xx);
    });

    it('includes specific error breakdowns', async () => {
      globalThis.fetch = vi.fn(async (url, opts) => {
        const query = opts?.body ? JSON.parse(opts.body).query || '' : '';
        if (query.includes('firewallEventsAdaptiveGroups')) return makeSecurityResponse();
        if (query.includes('edgeTimeToFirstByteMs')) return makePerformanceResponse();
        if (query.includes('edgeResponseStatus_lt: 500')) return make4xxResponse();
        if (query.includes('edgeResponseStatus_geq: 500')) return make5xxResponse();
        return makeTrendResponse();
      });

      const result = await extractCloudflareErrors(makeEnv());
      expect(result.httpErrors.notFound).toBeDefined();
      expect(result.httpErrors.forbidden).toBeDefined();
      expect(result.httpErrors.serverErrors).toBeDefined();
      expect(result.httpErrors.badGateway).toBeDefined();
    });

    it('includes security events', async () => {
      globalThis.fetch = vi.fn(async (url, opts) => {
        const query = opts?.body ? JSON.parse(opts.body).query || '' : '';
        if (query.includes('firewallEventsAdaptiveGroups')) return makeSecurityResponse();
        if (query.includes('edgeTimeToFirstByteMs')) return makePerformanceResponse();
        if (query.includes('edgeResponseStatus_lt: 500')) return make4xxResponse();
        if (query.includes('edgeResponseStatus_geq: 500')) return make5xxResponse();
        return makeTrendResponse();
      });

      const result = await extractCloudflareErrors(makeEnv());
      expect(result.security).toBeDefined();
      expect(result.security.totalBlocked).toBeGreaterThan(0);
      expect(result.security.byAction).toBeDefined();
    });

    it('includes performance metrics', async () => {
      globalThis.fetch = vi.fn(async (url, opts) => {
        const query = opts?.body ? JSON.parse(opts.body).query || '' : '';
        if (query.includes('firewallEventsAdaptiveGroups')) return makeSecurityResponse();
        if (query.includes('edgeTimeToFirstByteMs')) return makePerformanceResponse();
        if (query.includes('edgeResponseStatus_lt: 500')) return make4xxResponse();
        if (query.includes('edgeResponseStatus_geq: 500')) return make5xxResponse();
        return makeTrendResponse();
      });

      const result = await extractCloudflareErrors(makeEnv());
      expect(result.performance).toBeDefined();
      expect(result.performance.overall).toBeDefined();
      expect(result.performance.dailyPerformance).toBeDefined();
    });

    it('handles API error gracefully', async () => {
      globalThis.fetch = vi.fn(async () => {
        return new Response('Forbidden', { status: 403 });
      });

      const result = await extractCloudflareErrors(makeEnv());
      // Promise.allSettled means function still returns a result, errors are in sub-objects
      expect(result).not.toBeNull();
      expect(result.httpErrors.error || result.security.error || result.performance.error).toBeDefined();
    });

    it('handles empty API responses', async () => {
      globalThis.fetch = vi.fn(async () => {
        return graphqlResponse({
          viewer: {
            zones: [{
              httpRequestsAdaptiveGroups: []
            }]
          }
        });
      });

      const result = await extractCloudflareErrors(makeEnv());
      if (result && !result.error) {
        expect(result.httpErrors.total4xx).toBe(0);
        expect(result.httpErrors.total5xx).toBe(0);
      }
    });
  });
});
