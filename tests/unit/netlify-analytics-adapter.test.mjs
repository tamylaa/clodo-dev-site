/**
 * Tests for Netlify Analytics Adapter
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NetlifyAnalyticsAdapter, _testing } from '../../src/platforms/adapters/netlify-analytics.mjs';

const { _categorizeSource, _classifySources, _daysAgoUnix, _nowUnix } = _testing;

// ── Unit Tests: Source Classification ───────────────────────────────────────

describe('Netlify Analytics Adapter — Source Classification', () => {
  describe('_categorizeSource', () => {
    it('identifies AI agent sources', () => {
      expect(_categorizeSource('chatgpt.com')).toBe('aiAgent');
      expect(_categorizeSource('perplexity.ai')).toBe('aiAgent');
      expect(_categorizeSource('claude.ai')).toBe('aiAgent');
      expect(_categorizeSource('gemini.google.com')).toBe('aiAgent');
      expect(_categorizeSource('copilot.microsoft.com')).toBe('aiAgent');
      expect(_categorizeSource('phind.com')).toBe('aiAgent');
      expect(_categorizeSource('you.com')).toBe('aiAgent');
      expect(_categorizeSource('poe.com')).toBe('aiAgent');
      expect(_categorizeSource('kagi.com')).toBe('aiAgent');
      expect(_categorizeSource('huggingchat.co')).toBe('aiAgent');
      expect(_categorizeSource('meta.ai')).toBe('aiAgent');
      expect(_categorizeSource('brave.com/search')).toBe('aiAgent');
    });

    it('identifies search engines as organic', () => {
      expect(_categorizeSource('google.com')).toBe('organic');
      expect(_categorizeSource('bing.com')).toBe('organic');
      expect(_categorizeSource('duckduckgo.com')).toBe('organic');
      expect(_categorizeSource('yahoo.com')).toBe('organic');
      expect(_categorizeSource('baidu.com')).toBe('organic');
    });

    it('identifies social platforms', () => {
      expect(_categorizeSource('twitter.com')).toBe('social');
      expect(_categorizeSource('facebook.com')).toBe('social');
      expect(_categorizeSource('linkedin.com')).toBe('social');
      expect(_categorizeSource('reddit.com')).toBe('social');
      expect(_categorizeSource('instagram.com')).toBe('social');
    });

    it('identifies direct traffic', () => {
      expect(_categorizeSource('direct')).toBe('direct');
      expect(_categorizeSource('(direct)')).toBe('direct');
      expect(_categorizeSource('')).toBe('direct');
      expect(_categorizeSource(null)).toBe('direct');
    });

    it('classifies unknown sources as referral', () => {
      expect(_categorizeSource('some-random-site.com')).toBe('referral');
      expect(_categorizeSource('myfriend-blog.dev')).toBe('referral');
    });
  });

  describe('_classifySources', () => {
    it('aggregates counts by category', () => {
      const sources = [
        { source: 'chatgpt.com', count: 25 },
        { source: 'perplexity.ai', count: 15 },
        { source: 'google.com', count: 200 },
        { source: '(direct)', count: 100 },
        { source: 'twitter.com', count: 40 },
      ];
      const result = _classifySources(sources);
      expect(result.aiAgent).toBe(40);
      expect(result.organic).toBe(200);
      expect(result.direct).toBe(100);
      expect(result.social).toBe(40);
      expect(result.aiAgentSources).toHaveLength(2);
    });

    it('handles empty sources', () => {
      const result = _classifySources([]);
      expect(result.aiAgent).toBe(0);
      expect(result.organic).toBe(0);
      expect(result.aiAgentSources).toHaveLength(0);
    });

    it('handles missing count gracefully', () => {
      const sources = [
        { source: 'chatgpt.com' }, // no count
        { source: 'google.com', count: 10 },
      ];
      const result = _classifySources(sources);
      expect(result.aiAgent).toBe(0);
      expect(result.organic).toBe(10);
    });
  });
});

// ── Unit Tests: Date Helpers ────────────────────────────────────────────────

describe('Netlify Analytics Adapter — Date Helpers', () => {
  describe('_nowUnix', () => {
    it('returns current unix timestamp in seconds', () => {
      const now = _nowUnix();
      expect(now).toBeGreaterThan(1700000000); // > Nov 2023
      expect(now).toBeLessThan(2000000000); // < May 2033
      expect(Number.isInteger(now)).toBe(true);
    });
  });

  describe('_daysAgoUnix', () => {
    it('returns timestamp N days in the past', () => {
      const now = _nowUnix();
      const sevenDaysAgo = _daysAgoUnix(7);
      const diff = now - sevenDaysAgo;
      expect(Math.abs(diff - 7 * 86400)).toBeLessThan(2);
    });

    it('handles 0 days (now)', () => {
      const now = _nowUnix();
      const zero = _daysAgoUnix(0);
      expect(Math.abs(now - zero)).toBeLessThan(2);
    });

    it('handles 30 days', () => {
      const now = _nowUnix();
      const thirtyDaysAgo = _daysAgoUnix(30);
      const diff = now - thirtyDaysAgo;
      expect(Math.abs(diff - 30 * 86400)).toBeLessThan(2);
    });
  });
});

// ── Adapter Class Tests ─────────────────────────────────────────────────────

describe('NetlifyAnalyticsAdapter', () => {
  let adapter;

  beforeEach(() => {
    adapter = new NetlifyAnalyticsAdapter();
  });

  describe('static properties', () => {
    it('has correct id', () => {
      expect(NetlifyAnalyticsAdapter.id).toBe('netlify');
    });

    it('has correct auth type', () => {
      expect(NetlifyAnalyticsAdapter.authType).toBe('api-key');
    });

    it('requires apiToken and siteId', () => {
      expect(NetlifyAnalyticsAdapter.requiredCredentials).toContain('apiToken');
      expect(NetlifyAnalyticsAdapter.requiredCredentials).toContain('siteId');
    });

    it('has server-side analytics capabilities', () => {
      const caps = NetlifyAnalyticsAdapter.capabilities.map(c => c.id);
      expect(caps).toContain('pageviews');
      expect(caps).toContain('visitors');
      expect(caps).toContain('top_pages');
      expect(caps).toContain('top_sources');
      expect(caps).toContain('bandwidth');
    });
  });

  describe('checkCredentials', () => {
    it('returns ready with both credentials', () => {
      const { ready, missing } = adapter.checkCredentials({ apiToken: 'tok', siteId: 'site-123' });
      expect(ready).toBe(true);
      expect(missing).toHaveLength(0);
    });

    it('returns not ready when apiToken missing', () => {
      const { ready, missing } = adapter.checkCredentials({ siteId: 'site-123' });
      expect(ready).toBe(false);
      expect(missing).toContain('apiToken');
    });

    it('returns not ready when siteId missing', () => {
      const { ready, missing } = adapter.checkCredentials({ apiToken: 'tok' });
      expect(ready).toBe(false);
      expect(missing).toContain('siteId');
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
        json: async () => ({ name: 'my-site', ssl_url: 'https://my-site.netlify.app', published_deploy: { published_at: '2024-01-01' }, capabilities: { analytics: true } }),
      }));

      const result = await adapter.validate({ apiToken: 'tok', siteId: 'site-123' });
      expect(result.valid).toBe(true);
      expect(result.details.siteName).toBe('my-site');
    });

    it('handles 401 auth error', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
      }));

      const result = await adapter.validate({ apiToken: 'bad', siteId: 'site-123' });
      expect(result.valid).toBe(false);
      expect(result.error).toContain('Invalid');
    });

    it('handles 404 site not found', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
      }));

      const result = await adapter.validate({ apiToken: 'tok', siteId: 'nonexistent' });
      expect(result.valid).toBe(false);
    });
  });

  describe('extract', () => {
    afterEach(() => { vi.restoreAllMocks(); });

    it('extracts data from all endpoints', async () => {
      vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url) => {
        if (String(url).includes('bandwidth')) {
          return {
            ok: true,
            json: async () => ({ data: [{ date: '2024-01-15', bytes: 50000 }] }),
          };
        }
        if (String(url).includes('ranking/sources')) {
          return {
            ok: true,
            json: async () => ({
              data: [
                { resource: 'chatgpt.com', count: 15 },
                { resource: 'google.com', count: 200 },
              ],
            }),
          };
        }
        if (String(url).includes('ranking/not_found')) {
          return {
            ok: true,
            json: async () => ({ data: [{ resource: '/old-page', count: 5 }] }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            data: [{ date: '2024-01-15', count: 100 }],
          }),
        };
      }));

      const result = await adapter.extract(
        { apiToken: 'tok', siteId: 'site-123' },
        { days: 7 }
      );

      expect(result.success).toBe(true);
      expect(result.platformId).toBe('netlify');
      expect(result.data).toBeDefined();
      expect(result.durationMs).toBeGreaterThanOrEqual(0);
    });

    it('still succeeds with all-rejected fetches (Promise.allSettled)', async () => {
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network error')));

      const result = await adapter.extract(
        { apiToken: 'tok', siteId: 'site-123' },
        { days: 7 }
      );

      // Promise.allSettled resolves → fallbacks used → success=true
      expect(result.success).toBe(true);
      expect(result.data.errors.length).toBeGreaterThan(0);
    });

    it('survives partial endpoint failures', async () => {
      let callCount = 0;
      vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => {
        callCount++;
        if (callCount <= 2) throw new Error('endpoint down');
        return {
          ok: true,
          json: async () => ({ data: [] }),
        };
      }));

      const result = await adapter.extract(
        { apiToken: 'tok', siteId: 'site-123' },
        { days: 7 }
      );

      expect(result.success).toBe(true);
    });
  });

  describe('_buildSummary', () => {
    it('extracts key metrics', () => {
      const data = {
        visitors: 200,
        pageviews: 500,
        topPages: [{ path: '/home', count: 100 }],
        sourceBreakdown: { aiAgent: 25, organic: 200 },
        notFound: [{ path: '/missing', count: 3 }],
        bandwidth: { totalBytes: 1048576 },
      };
      const summary = adapter._buildSummary(data);
      expect(summary.visitors).toBe(200);
      expect(summary.pageviews).toBe(500);
      expect(summary.aiAgentReferrals).toBe(25);
      expect(summary.topPage).toBe('/home');
      expect(summary.notFoundCount).toBe(1);
    });

    it('handles null data', () => {
      expect(adapter._buildSummary(null)).toEqual({});
    });
  });
});

// ── Contract Integration Tests ──────────────────────────────────────────────

describe('Adapter Contract Compliance', () => {
  it('all three adapters extend PlatformAdapter interface', () => {
    for (const AdapterClass of [NetlifyAnalyticsAdapter]) {
      const adapter = new AdapterClass();
      expect(typeof adapter.validate).toBe('function');
      expect(typeof adapter.extract).toBe('function');
      expect(typeof adapter.checkCredentials).toBe('function');
      expect(typeof adapter._buildSummary).toBe('function');
      expect(AdapterClass.id).toBeDefined();
      expect(AdapterClass.authType).toBeDefined();
      expect(AdapterClass.requiredCredentials.length).toBeGreaterThan(0);
      expect(AdapterClass.capabilities.length).toBeGreaterThan(0);
    }
  });
});
