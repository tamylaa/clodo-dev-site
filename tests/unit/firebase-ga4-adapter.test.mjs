/**
 * Tests for Firebase/GA4 Analytics Adapter
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FirebaseGA4Adapter, _testing } from '../../src/platforms/adapters/firebase-ga4.mjs';

const { _normalizePropertyId, _formatGA4Date, _num, _pct, _categorizeSource, _classifyTrafficSources } = _testing;

// ── Helper Factories ────────────────────────────────────────────────────────

function ga4Row(dims, metrics) {
  return {
    dimensionValues: dims.map(d => ({ value: d })),
    metricValues: metrics.map(m => ({ value: String(m) })),
  };
}

// ── Unit Tests: Helpers ─────────────────────────────────────────────────────

describe('Firebase/GA4 Adapter — Helpers', () => {
  describe('_normalizePropertyId', () => {
    it('adds properties/ prefix when missing', () => {
      expect(_normalizePropertyId('123456789')).toBe('properties/123456789');
    });

    it('keeps properties/ prefix when present', () => {
      expect(_normalizePropertyId('properties/123456789')).toBe('properties/123456789');
    });

    it('handles null/undefined', () => {
      expect(_normalizePropertyId(null)).toBeNull();
      expect(_normalizePropertyId(undefined)).toBeUndefined();
    });

    it('trims whitespace', () => {
      expect(_normalizePropertyId('  123  ')).toBe('properties/123');
    });
  });

  describe('_formatGA4Date', () => {
    it('converts YYYYMMDD to YYYY-MM-DD', () => {
      expect(_formatGA4Date('20240115')).toBe('2024-01-15');
    });

    it('passes through non-8-char strings', () => {
      expect(_formatGA4Date('2024-01-15')).toBe('2024-01-15');
      expect(_formatGA4Date(null)).toBeNull();
    });
  });

  describe('_num', () => {
    it('extracts number from metric value', () => {
      expect(_num({ value: '42' })).toBe(42);
      expect(_num({ value: '3.14159' })).toBe(3.14);
    });

    it('returns 0 for missing values', () => {
      expect(_num(null)).toBe(0);
      expect(_num(undefined)).toBe(0);
      expect(_num({ value: null })).toBe(0);
      expect(_num({ value: 'NaN' })).toBe(0);
    });
  });

  describe('_pct', () => {
    it('converts 0-1 fractions to percentages', () => {
      expect(_pct({ value: '0.65' })).toBe(65);
    });

    it('keeps values > 1 as-is (already percentage)', () => {
      expect(_pct({ value: '45.7' })).toBe(45.7);
    });
  });
});

// ── Unit Tests: Traffic Source Classification ────────────────────────────────

describe('Firebase/GA4 Adapter — Traffic Classification', () => {
  describe('_categorizeSource', () => {
    it('identifies AI/agent sources', () => {
      expect(_categorizeSource('chatgpt.com', 'referral')).toBe('aiAgent');
      expect(_categorizeSource('perplexity.ai', 'referral')).toBe('aiAgent');
      expect(_categorizeSource('claude.ai', 'referral')).toBe('aiAgent');
      expect(_categorizeSource('copilot.microsoft.com', 'referral')).toBe('aiAgent');
      expect(_categorizeSource('you.com', 'referral')).toBe('aiAgent');
      expect(_categorizeSource('phind.com', 'referral')).toBe('aiAgent');
      expect(_categorizeSource('searchgpt.com', 'referral')).toBe('aiAgent');
      expect(_categorizeSource('kagi.com', 'referral')).toBe('aiAgent');
    });

    it('identifies AI by medium', () => {
      expect(_categorizeSource('unknown', 'ai')).toBe('aiAgent');
      expect(_categorizeSource('unknown', 'chatbot')).toBe('aiAgent');
      expect(_categorizeSource('unknown', 'assistant')).toBe('aiAgent');
    });

    it('identifies organic traffic', () => {
      expect(_categorizeSource('google', 'organic')).toBe('organic');
      expect(_categorizeSource('bing', 'organic-search')).toBe('organic');
    });

    it('identifies direct traffic', () => {
      expect(_categorizeSource('(direct)', '(none)')).toBe('direct');
    });

    it('identifies social traffic', () => {
      expect(_categorizeSource('facebook.com', 'social')).toBe('social');
      expect(_categorizeSource('twitter.com', 'social')).toBe('social');
      expect(_categorizeSource('linkedin.com', 'social')).toBe('social');
    });

    it('identifies paid traffic', () => {
      expect(_categorizeSource('google', 'cpc')).toBe('paid');
      expect(_categorizeSource('facebook', 'paid')).toBe('paid');
    });

    it('classifies unknown as other', () => {
      expect(_categorizeSource('some-random-site.com', 'unknown')).toBe('other');
    });
  });

  describe('_classifyTrafficSources', () => {
    it('aggregates sessions by category', () => {
      const sources = [
        { source: 'chatgpt.com', medium: 'referral', sessions: 50, pageviews: 100 },
        { source: 'google', medium: 'organic', sessions: 200, pageviews: 400 },
        { source: '(direct)', medium: '(none)', sessions: 100, pageviews: 150 },
      ];
      const result = _classifyTrafficSources(sources);
      expect(result.aiAgent).toBe(50);
      expect(result.organic).toBe(200);
      expect(result.direct).toBe(100);
      expect(result.aiAgentSources).toHaveLength(1);
      expect(result.aiAgentSources[0].source).toBe('chatgpt.com');
    });

    it('handles empty sources', () => {
      const result = _classifyTrafficSources([]);
      expect(result.aiAgent).toBe(0);
      expect(result.organic).toBe(0);
    });
  });
});

// ── Integration Tests: Adapter Class ────────────────────────────────────────

describe('FirebaseGA4Adapter', () => {
  let adapter;

  beforeEach(() => {
    adapter = new FirebaseGA4Adapter();
  });

  describe('static properties', () => {
    it('has correct id', () => {
      expect(FirebaseGA4Adapter.id).toBe('firebase');
    });

    it('has correct auth type', () => {
      expect(FirebaseGA4Adapter.authType).toBe('oauth');
    });

    it('requires propertyId and accessToken', () => {
      expect(FirebaseGA4Adapter.requiredCredentials).toContain('propertyId');
      expect(FirebaseGA4Adapter.requiredCredentials).toContain('accessToken');
    });

    it('has traffic and engagement capabilities', () => {
      const caps = FirebaseGA4Adapter.capabilities.map(c => c.id);
      expect(caps).toContain('sessions');
      expect(caps).toContain('pageviews');
      expect(caps).toContain('traffic_sources');
      expect(caps).toContain('conversions');
    });
  });

  describe('checkCredentials', () => {
    it('returns ready when both credentials present', () => {
      const { ready, missing } = adapter.checkCredentials({ propertyId: '123', accessToken: 'tok' });
      expect(ready).toBe(true);
      expect(missing).toHaveLength(0);
    });

    it('returns missing when propertyId is absent', () => {
      const { ready, missing } = adapter.checkCredentials({ accessToken: 'tok' });
      expect(ready).toBe(false);
      expect(missing).toContain('propertyId');
    });

    it('returns missing when accessToken is absent', () => {
      const { ready, missing } = adapter.checkCredentials({ propertyId: '123' });
      expect(ready).toBe(false);
      expect(missing).toContain('accessToken');
    });
  });

  describe('validate', () => {
    afterEach(() => { vi.restoreAllMocks(); });

    it('returns invalid when credentials missing', async () => {
      const result = await adapter.validate({});
      expect(result.valid).toBe(false);
    });

    it('returns valid for successful API call', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ dimensions: [1, 2, 3], metrics: [1, 2] }),
      }));

      const result = await adapter.validate({ propertyId: '123', accessToken: 'tok' });
      expect(result.valid).toBe(true);
      expect(result.details.propertyId).toBe('properties/123');
    });

    it('handles 403 auth error', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
      }));

      const result = await adapter.validate({ propertyId: '123', accessToken: 'bad' });
      expect(result.valid).toBe(false);
      expect(result.error).toContain('expired');
    });
  });

  describe('extract', () => {
    afterEach(() => { vi.restoreAllMocks(); });

    it('returns successful extraction result', async () => {
      // Each GA4 runReport call returns a response — all 6 queries run in parallel
      // The adapter posts to GA4 API and reads rows/metricValues positionally
      const overviewResponse = { rows: [ga4Row([], [1000, 5000, 800, 300, 0.35, 120, 0.65, 50, 0])] };
      const dailyResponse = { rows: [ga4Row(['20240115'], [100, 500, 80, 0.35, 5])] };
      const topPagesResponse = { rows: [ga4Row(['/products'], [200, 100, 45, 0.3])] };
      const trafficResponse = { rows: [ga4Row(['chatgpt.com', 'referral'], [25, 20, 50, 2])] };
      const eventsResponse = { rows: [ga4Row(['page_view'], [5000, 800])] };
      const userTypeResponse = { rows: [ga4Row(['new'], [500, 600])] };

      const responses = [overviewResponse, dailyResponse, topPagesResponse, trafficResponse, eventsResponse, userTypeResponse];
      let callIndex = 0;
      vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => {
        const resp = responses[callIndex] || { rows: [] };
        callIndex++;
        return { ok: true, json: async () => resp };
      }));

      const result = await adapter.extract(
        { propertyId: '123', accessToken: 'tok' },
        { days: 7 }
      );

      expect(result.success).toBe(true);
      expect(result.platformId).toBe('firebase');
      expect(result.data.overview.sessions).toBe(1000);
      expect(result.data.overview.pageviews).toBe(5000);
      expect(result.data.sourceBreakdown.aiAgent).toBe(25);
      expect(result.data.sourceBreakdown.aiAgentSources).toHaveLength(1);
      expect(result.durationMs).toBeGreaterThanOrEqual(0);
    });

    it('still succeeds with partial failures (Promise.allSettled)', async () => {
      // When all fetches reject, Promise.allSettled still resolves — adapter
      // uses fallback values and returns success=true with errors populated
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network error')));

      const result = await adapter.extract(
        { propertyId: '123', accessToken: 'tok' },
        { days: 7 }
      );

      // _wrapExtraction marks success=true because inner function didn't throw
      expect(result.success).toBe(true);
      expect(result.data.errors.length).toBeGreaterThan(0);
      expect(result.data.overview.sessions).toBe(0); // fallback
    });
  });

  describe('_buildSummary', () => {
    it('extracts key metrics', () => {
      const data = {
        overview: { sessions: 1000, pageviews: 5000, activeUsers: 800, bounceRate: 35, engagementRate: 65, conversions: 50 },
        sourceBreakdown: { aiAgent: 25 },
        trafficSources: [{ source: 'google', medium: 'organic', sessions: 200 }],
      };
      const summary = adapter._buildSummary(data);
      expect(summary.sessions).toBe(1000);
      expect(summary.pageviews).toBe(5000);
      expect(summary.aiAgentReferrals).toBe(25);
      expect(summary.topSource).toBe('google');
    });

    it('handles null data', () => {
      expect(adapter._buildSummary(null)).toEqual({});
    });
  });
});
