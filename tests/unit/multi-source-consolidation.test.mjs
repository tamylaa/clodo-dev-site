import { describe, it, expect } from 'vitest';
import { consolidateData } from '../../src/consolidation/consolidator.mjs';

/**
 * Tests for multi-source consolidation (GSC-optional).
 * Validates that the consolidator handles Firebase/GA4, Vercel, and Netlify
 * data correctly, and that buildSummary produces unified traffic metrics.
 */

// ── Mock Data ────────────────────────────────────────────────────────────────

const mockFirebase = {
  timestamp: '2026-02-07T00:00:00.000Z',
  success: true,
  overview: {
    sessions: 1200,
    pageviews: 3400,
    activeUsers: 800,
    bounceRate: 0.45,
    avgSessionDuration: 120,
    newUsers: 200,
  },
  dailyMetrics: Array.from({ length: 14 }, (_, i) => ({
    date: `2026-01-${String(25 + i).padStart(2, '0')}`,
    sessions: 80 + i * 5,
    pageviews: 200 + i * 15,
    activeUsers: 50 + i * 3,
  })),
  topPages: [
    { page: '/blog/seo-guide', pageviews: 500, sessions: 300 },
    { page: '/pricing', pageviews: 200, sessions: 150 },
  ],
  sourceBreakdown: {
    organic: 600,
    direct: 400,
    social: 200,
  },
};

const mockVercel = {
  timestamp: '2026-02-07T00:00:00.000Z',
  success: true,
  overview: {
    visitors: 950,
    pageviews: 2800,
  },
  dailyMetrics: Array.from({ length: 14 }, (_, i) => ({
    date: `2026-01-${String(25 + i).padStart(2, '0')}`,
    visitors: 60 + i * 4,
    pageviews: 180 + i * 12,
  })),
  topPages: [
    { page: '/blog/seo-guide', visitors: 300, pageviews: 450 },
  ],
};

const mockNetlify = {
  timestamp: '2026-02-07T00:00:00.000Z',
  success: true,
  overview: {
    visitors: 500,
    pageviews: 1400,
    bandwidth: 1024 * 1024 * 500,
  },
  dailyMetrics: Array.from({ length: 14 }, (_, i) => ({
    date: `2026-01-${String(25 + i).padStart(2, '0')}`,
    visitors: 30 + i * 2,
    pageviews: 90 + i * 7,
  })),
};

const mockCloudflare = {
  timestamp: '2026-02-07T00:00:00.000Z',
  traffic: {
    requests: 15000,
    visitors: 3000,
    pageViews: 8000,
    dataTransferred: 5000000,
  },
  cacheStats: {
    cacheHitRate: 0.85,
  },
  botTraffic: { percentage: 12, count: 1800, bot: 1800, human: 1200 },
  dailyTraffic: Array.from({ length: 14 }, (_, i) => ({
    date: `2026-01-${String(25 + i).padStart(2, '0')}`,
    requests: 1000 + i * 50,
    visitors: 200 + i * 10,
    pageViews: 500 + i * 30,
  })),
};

const mockGsc = {
  timestamp: '2026-02-07T00:00:00.000Z',
  queries: [
    { query: 'seo tips', clicks: 30, impressions: 500, ctr: 0.06, position: 4.5 },
  ],
  pages: [
    { page: 'https://example.com/blog/seo', clicks: 30, impressions: 500, ctr: 0.06, position: 4.5 },
  ],
  dailyTotals: Array.from({ length: 14 }, (_, i) => ({
    date: `2026-01-${String(25 + i).padStart(2, '0')}`,
    clicks: 10 + i * 2,
    impressions: 200 + i * 20,
    ctr: 0.05,
    position: 5.0,
  })),
};

// ── Tests ────────────────────────────────────────────────────────────────────

/** Helper to call consolidateData with named sources */
async function consolidate(sources = {}) {
  return consolidateData({
    gsc: sources.gsc || null,
    cloudflare: sources.cloudflare || null,
    bing: sources.bing || null,
    firebase: sources.firebase || null,
    vercel: sources.vercel || null,
    netlify: sources.netlify || null,
  });
}

describe('Multi-source Consolidation', () => {

  describe('Firebase-only (no GSC)', () => {
    it('produces valid consolidatedData with totalVisitors and totalPageviews', async () => {
      const result = await consolidate({ firebase: mockFirebase });
      expect(result).toBeTruthy();
      expect(result.summary).toBeTruthy();
      expect(result.summary.totalVisitors).toBe(1200); // GA4 sessions
      expect(result.summary.totalPageviews).toBe(3400);
      expect(result.summary.primaryTrafficSource).toBe('firebase');
    });

    it('includes firebase daily data in dailyTrends', async () => {
      const result = await consolidate({ firebase: mockFirebase });
      expect(result.dailyTrends).toBeTruthy();
      expect(result.dailyTrends.length).toBeGreaterThan(0);
      // Firebase daily data lives under a nested 'firebase' key
      const firstDay = result.dailyTrends[0];
      expect(firstDay.firebase).toBeDefined();
      expect(firstDay.firebase.sessions).toBeDefined();
    });
  });

  describe('Cloudflare-only (no GSC)', () => {
    it('produces valid consolidatedData with traffic metrics', async () => {
      const result = await consolidate({ cloudflare: mockCloudflare });
      expect(result).toBeTruthy();
      expect(result.summary).toBeTruthy();
      expect(result.summary.totalVisitors).toBe(3000); // CF visitors
      expect(result.summary.primaryTrafficSource).toBe('cloudflare');
    });
  });

  describe('Vercel-only (no GSC)', () => {
    it('produces valid consolidatedData with visitor count', async () => {
      const result = await consolidate({ vercel: mockVercel });
      expect(result).toBeTruthy();
      expect(result.summary.totalVisitors).toBe(950);
      expect(result.summary.totalPageviews).toBe(2800);
      expect(result.summary.primaryTrafficSource).toBe('vercel');
    });
  });

  describe('Netlify-only (no GSC)', () => {
    it('produces valid consolidatedData with visitor count', async () => {
      const result = await consolidate({ netlify: mockNetlify });
      expect(result).toBeTruthy();
      expect(result.summary.totalVisitors).toBe(500);
      expect(result.summary.totalPageviews).toBe(1400);
      expect(result.summary.primaryTrafficSource).toBe('netlify');
    });
  });

  describe('Multi-source priority cascade', () => {
    it('prioritizes GA4 sessions over Vercel/Netlify visitors', async () => {
      const result = await consolidate({ firebase: mockFirebase, vercel: mockVercel, netlify: mockNetlify });
      expect(result.summary.totalVisitors).toBe(1200); // GA4 sessions win
      expect(result.summary.primaryTrafficSource).toBe('firebase');
    });

    it('prioritizes Vercel over Netlify when no GA4', async () => {
      const result = await consolidate({ vercel: mockVercel, netlify: mockNetlify });
      expect(result.summary.totalVisitors).toBe(950); // Vercel wins
      expect(result.summary.primaryTrafficSource).toBe('vercel');
    });

    it('falls back to Cloudflare when only CF available', async () => {
      const result = await consolidate({ cloudflare: mockCloudflare });
      expect(result.summary.totalVisitors).toBe(3000);
      expect(result.summary.primaryTrafficSource).toBe('cloudflare');
    });
  });

  describe('GSC + multi-source combined', () => {
    it('includes GSC search metrics alongside traffic metrics', async () => {
      const result = await consolidate({ gsc: mockGsc, cloudflare: mockCloudflare, firebase: mockFirebase });
      expect(result).toBeTruthy();
      expect(result.summary.totalClicks).toBeGreaterThan(0);
      expect(result.summary.totalImpressions).toBeGreaterThan(0);
      // Unified traffic from GA4 (highest priority)
      expect(result.summary.totalVisitors).toBe(1200);
      expect(result.summary.primaryTrafficSource).toBe('firebase');
    });

    it('has GSC as primary source for search data', async () => {
      const result = await consolidate({ gsc: mockGsc });
      expect(result.summary.totalClicks).toBeGreaterThan(0);
      // When only GSC, primary traffic source falls to gsc
      expect(result.summary.primaryTrafficSource).toBe('gsc');
    });
  });

  describe('Traffic trend computation', () => {
    it('returns a valid traffic trend even without GSC', async () => {
      const result = await consolidate({ firebase: mockFirebase });
      const trend = result.summary.trafficTrend;
      // Valid trend values from computeTrafficTrend
      const validTrends = ['increasing', 'slightly_increasing', 'decreasing', 'slightly_decreasing', 'stable', 'insufficient_data', 'no_baseline'];
      expect(validTrends).toContain(trend);
    });

    it('uses GSC clicks when available', async () => {
      const result = await consolidate({ gsc: mockGsc, cloudflare: mockCloudflare });
      // Should compute trend from GSC clicks (highest priority)
      expect(result.summary.trafficTrend).toBeTruthy();
    });
  });

  describe('Null/empty source handling', () => {
    it('handles all null sources without crashing', async () => {
      const result = await consolidate({});
      expect(result).toBeTruthy();
      expect(result.summary).toBeTruthy();
      expect(result.summary.totalVisitors).toBe(0);
      expect(result.summary.totalPageviews).toBe(0);
      expect(result.summary.primaryTrafficSource).toBe('none');
    });

    it('handles empty objects without crashing', async () => {
      const result = await consolidateData({
        gsc: {}, cloudflare: {}, bing: {}, firebase: {}, vercel: {}, netlify: {}
      });
      expect(result).toBeTruthy();
      expect(result.summary).toBeTruthy();
    });
  });
});
