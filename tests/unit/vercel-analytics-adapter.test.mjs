/**
 * Tests for Vercel Analytics Adapter
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { VercelAnalyticsAdapter, _testing } from '../../src/platforms/adapters/vercel-analytics.mjs';

const { _categorizeReferrer, _classifyReferrers } = _testing;

// ── Unit Tests: Referrer Classification ─────────────────────────────────────

describe('Vercel Analytics Adapter — Referrer Classification', () => {
  describe('_categorizeReferrer', () => {
    it('identifies AI agent referrers', () => {
      expect(_categorizeReferrer('chatgpt.com')).toBe('aiAgent');
      expect(_categorizeReferrer('perplexity.ai')).toBe('aiAgent');
      expect(_categorizeReferrer('claude.ai')).toBe('aiAgent');
      expect(_categorizeReferrer('gemini.google.com')).toBe('aiAgent');
      expect(_categorizeReferrer('copilot.microsoft.com')).toBe('aiAgent');
      expect(_categorizeReferrer('phind.com')).toBe('aiAgent');
      expect(_categorizeReferrer('you.com')).toBe('aiAgent');
      expect(_categorizeReferrer('poe.com')).toBe('aiAgent');
      expect(_categorizeReferrer('kagi.com')).toBe('aiAgent');
      expect(_categorizeReferrer('huggingchat.co')).toBe('aiAgent');
    });

    it('identifies search engines as organic', () => {
      expect(_categorizeReferrer('google.com')).toBe('organic');
      expect(_categorizeReferrer('bing.com')).toBe('organic');
      expect(_categorizeReferrer('duckduckgo.com')).toBe('organic');
      expect(_categorizeReferrer('yahoo.com')).toBe('organic');
      expect(_categorizeReferrer('baidu.com')).toBe('organic');
    });

    it('identifies social platforms', () => {
      expect(_categorizeReferrer('twitter.com')).toBe('social');
      expect(_categorizeReferrer('facebook.com')).toBe('social');
      expect(_categorizeReferrer('linkedin.com')).toBe('social');
      expect(_categorizeReferrer('reddit.com')).toBe('social');
      expect(_categorizeReferrer('x.com')).toBe('social');
    });

    it('identifies direct traffic', () => {
      expect(_categorizeReferrer('(direct)')).toBe('direct');
      expect(_categorizeReferrer('')).toBe('direct');
      expect(_categorizeReferrer(null)).toBe('direct');
      expect(_categorizeReferrer(undefined)).toBe('direct');
    });

    it('classifies unknown referrers as referral', () => {
      expect(_categorizeReferrer('some-random-site.xyz')).toBe('referral');
      expect(_categorizeReferrer('myblog.dev')).toBe('referral');
    });
  });

  describe('_classifyReferrers', () => {
    it('aggregates visitors by category', () => {
      const referrers = [
        { referrer: 'chatgpt.com', visitors: 30, pageviews: 60 },
        { referrer: 'perplexity.ai', visitors: 20, pageviews: 40 },
        { referrer: 'google.com', visitors: 200, pageviews: 500 },
        { referrer: '(direct)', visitors: 100, pageviews: 150 },
        { referrer: 'twitter.com', visitors: 50, pageviews: 80 },
      ];
      const result = _classifyReferrers(referrers);
      expect(result.aiAgent).toBe(50);
      expect(result.organic).toBe(200);
      expect(result.direct).toBe(100);
      expect(result.social).toBe(50);
      expect(result.aiAgentSources).toHaveLength(2);
      expect(result.aiAgentSources.find(s => s.referrer === 'chatgpt.com').visitors).toBe(30);
    });

    it('handles empty referrers', () => {
      const result = _classifyReferrers([]);
      expect(result.aiAgent).toBe(0);
      expect(result.organic).toBe(0);
      expect(result.aiAgentSources).toHaveLength(0);
    });

    it('handles missing visitor counts gracefully', () => {
      const referrers = [
        { referrer: 'chatgpt.com' }, // no visitors field
        { referrer: 'google.com', visitors: 10 },
      ];
      const result = _classifyReferrers(referrers);
      expect(result.aiAgent).toBe(0);
      expect(result.organic).toBe(10);
    });
  });
});

// ── Adapter Class Tests ─────────────────────────────────────────────────────

describe('VercelAnalyticsAdapter', () => {
  let adapter;

  beforeEach(() => {
    adapter = new VercelAnalyticsAdapter();
  });

  describe('static properties', () => {
    it('has correct id', () => {
      expect(VercelAnalyticsAdapter.id).toBe('vercel');
    });

    it('has correct auth type', () => {
      expect(VercelAnalyticsAdapter.authType).toBe('api-key');
    });

    it('requires apiToken and projectId', () => {
      expect(VercelAnalyticsAdapter.requiredCredentials).toContain('apiToken');
      expect(VercelAnalyticsAdapter.requiredCredentials).toContain('projectId');
    });

    it('has traffic and performance capabilities', () => {
      const caps = VercelAnalyticsAdapter.capabilities.map(c => c.id);
      expect(caps).toContain('visitors');
      expect(caps).toContain('top_pages');
      expect(caps).toContain('web_vitals');
      expect(caps).toContain('referrers');
    });
  });

  describe('checkCredentials', () => {
    it('returns ready with both credentials', () => {
      const { ready, missing } = adapter.checkCredentials({ apiToken: 'tok', projectId: 'proj' });
      expect(ready).toBe(true);
      expect(missing).toHaveLength(0);
    });

    it('returns not ready when apiToken missing', () => {
      const { ready, missing } = adapter.checkCredentials({ projectId: 'proj' });
      expect(ready).toBe(false);
      expect(missing).toContain('apiToken');
    });

    it('returns not ready when projectId missing', () => {
      const { ready, missing } = adapter.checkCredentials({ apiToken: 'tok' });
      expect(ready).toBe(false);
      expect(missing).toContain('projectId');
    });

    it('handles absent teamId gracefully (optional)', () => {
      const { ready } = adapter.checkCredentials({ apiToken: 'tok', projectId: 'proj' });
      expect(ready).toBe(true);
    });
  });

  describe('validate', () => {
    afterEach(() => { vi.restoreAllMocks(); });

    it('returns invalid when credentials missing', async () => {
      const result = await adapter.validate({});
      expect(result.valid).toBe(false);
    });

    it('returns valid when API responds with 200', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ name: 'my-project', framework: 'next', nodeVersion: '18.x' }),
      }));

      const result = await adapter.validate({ apiToken: 'tok', projectId: 'proj' });
      expect(result.valid).toBe(true);
      expect(result.details.projectName).toBe('my-project');
    });

    it('handles 401 auth error', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
      }));

      const result = await adapter.validate({ apiToken: 'bad', projectId: 'proj' });
      expect(result.valid).toBe(false);
      expect(result.error).toContain('Invalid');
    });

    it('handles 403 error for project not found / no access', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
      }));

      const result = await adapter.validate({ apiToken: 'tok', projectId: 'wrong' });
      expect(result.valid).toBe(false);
    });
  });

  describe('extract', () => {
    afterEach(() => { vi.restoreAllMocks(); });

    it('extracts data from all endpoints', async () => {
      let callCount = 0;
      vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url) => {
        callCount++;
        // Return different data per endpoint
        if (String(url).includes('speed-insights')) {
          return {
            ok: true,
            json: async () => ({
              lcp: { p75: 2500 }, fid: { p75: 100 }, cls: { p75: 0.1 }, inp: { p75: 200 }, ttfb: { p75: 800 },
            }),
          };
        }
        if (String(url).includes('top_referrers')) {
          return {
            ok: true,
            json: async () => ({
              data: [{ key: 'chatgpt.com', total: 15 }],
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            data: [{ key: '/page1', total: 100, visitors: 100, pageviews: 200 }],
          }),
        };
      }));

      const result = await adapter.extract(
        { apiToken: 'tok', projectId: 'proj' },
        { days: 7 }
      );

      expect(result.success).toBe(true);
      expect(result.platformId).toBe('vercel');
      expect(result.data).toBeDefined();
      expect(result.durationMs).toBeGreaterThanOrEqual(0);
    });

    it('still succeeds with all-rejected fetches (Promise.allSettled)', async () => {
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network error')));

      const result = await adapter.extract(
        { apiToken: 'tok', projectId: 'proj' },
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
        if (callCount === 1) throw new Error('visitors endpoint down');
        return {
          ok: true,
          json: async () => ({ data: [] }),
        };
      }));

      const result = await adapter.extract(
        { apiToken: 'tok', projectId: 'proj' },
        { days: 7 }
      );

      expect(result.success).toBe(true);
    });
  });

  describe('_buildSummary', () => {
    it('extracts key metrics', () => {
      const data = {
        visitors: 500,
        pageviews: 1000,
        topPages: [{ page: '/home', pageviews: 200 }],
        referrerBreakdown: { aiAgent: 30, organic: 200, social: 50 },
        webVitals: { lcp: 2500, fid: 100, cls: 0.1 },
      };
      const summary = adapter._buildSummary(data);
      expect(summary.visitors).toBe(500);
      expect(summary.pageviews).toBe(1000);
      expect(summary.aiAgentReferrals).toBe(30);
      expect(summary.topPage).toBe('/home');
    });

    it('handles null data', () => {
      expect(adapter._buildSummary(null)).toEqual({});
    });
  });
});
