/**
 * Tests for new integration endpoints and bug fixes:
 * - GET /content-audit (cached results)
 * - GET /pagespeed (cached results)
 * - GET /pagespeed/history (analytics engine proxy)
 * - GET /ai/status (AI engine pre-flight)
 * - GDPR redact completeness
 * - GSC data fetch during extraction
 * - Recommendation action sync to analytics engine
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  matchRoute,
  getCachedContentAudit,
  getCachedPageSpeed,
  getPageSpeedHistory,
  getAiStatus,
  computeHealthScore,
  scoreProduct,
} from '../../src/api/routes.mjs';
import { handleShopRedact } from '../../src/gdpr/endpoints.mjs';
import { createMockEnv, TEST_SHOP, createMockKV, createMockServiceBinding } from '../helpers/fixtures.mjs';
import { shopKey } from '../../src/auth/oauth.mjs';

/* ─── Route registration ─────────────────────────────────── */

describe('New Integration Routes', () => {
  describe('GET /content-audit', () => {
    it('is registered as a GET route', () => {
      expect(matchRoute('GET', '/content-audit')).toBeDefined();
    });
  });

  describe('GET /pagespeed', () => {
    it('is registered as a GET route', () => {
      expect(matchRoute('GET', '/pagespeed')).toBeDefined();
    });
  });

  describe('GET /pagespeed/history', () => {
    it('is registered as a GET route', () => {
      expect(matchRoute('GET', '/pagespeed/history')).toBeDefined();
    });
  });

  describe('GET /ai/status', () => {
    it('is registered as a GET route', () => {
      expect(matchRoute('GET', '/ai/status')).toBeDefined();
    });
  });
});

/* ─── getCachedContentAudit ──────────────────────────────── */

describe('getCachedContentAudit', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
  });

  it('returns empty result when no audit data exists', async () => {
    const request = new Request('https://test/shopify/api/content-audit');
    const auth = { shop: TEST_SHOP };
    const resp = await getCachedContentAudit(request, env, {}, auth);
    const data = await resp.json();

    expect(data.success).toBe(false);
    expect(data.pages).toEqual([]);
    expect(data.message).toContain('No audit data');
  });

  it('returns cached audit data when available', async () => {
    const auditData = {
      success: true,
      pages: [{ url: 'https://test.myshopify.com/products/widget', issues: [] }],
      pagesAnalyzed: 1,
      totalIssues: 0,
      auditedAt: '2024-01-15T12:00:00Z',
    };
    await env.KV_SHOP_DATA.put(
      shopKey(TEST_SHOP, 'content-audit'),
      JSON.stringify(auditData)
    );

    const request = new Request('https://test/shopify/api/content-audit');
    const auth = { shop: TEST_SHOP };
    const resp = await getCachedContentAudit(request, env, {}, auth);
    const data = await resp.json();

    expect(data.success).toBe(true);
    expect(data.pages).toHaveLength(1);
    expect(data.auditedAt).toBe('2024-01-15T12:00:00Z');
  });
});

/* ─── getCachedPageSpeed ─────────────────────────────────── */

describe('getCachedPageSpeed', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
  });

  it('returns empty result when no pagespeed data exists', async () => {
    const request = new Request('https://test/shopify/api/pagespeed');
    const auth = { shop: TEST_SHOP };
    const resp = await getCachedPageSpeed(request, env, {}, auth);
    const data = await resp.json();

    expect(data.success).toBe(false);
    expect(data.pages).toEqual([]);
  });

  it('returns cached pagespeed data when available', async () => {
    const psData = {
      success: true,
      pages: [{ url: 'https://test.myshopify.com', score: 85, cwv: { lcp: 2100 } }],
      testedAt: '2024-01-15T12:00:00Z',
    };
    await env.KV_SHOP_DATA.put(
      shopKey(TEST_SHOP, 'pagespeed-data'),
      JSON.stringify(psData)
    );

    const request = new Request('https://test/shopify/api/pagespeed');
    const auth = { shop: TEST_SHOP };
    const resp = await getCachedPageSpeed(request, env, {}, auth);
    const data = await resp.json();

    expect(data.success).toBe(true);
    expect(data.pages).toHaveLength(1);
    expect(data.pages[0].score).toBe(85);
  });
});

/* ─── getPageSpeedHistory ────────────────────────────────── */

describe('getPageSpeedHistory', () => {
  it('returns empty when no analytics engine', async () => {
    const env = createMockEnv({ ANALYTICS_ENGINE: null });
    const request = new Request('https://test/shopify/api/pagespeed/history');
    const auth = { shop: TEST_SHOP };
    const resp = await getPageSpeedHistory(request, env, {}, auth);
    const data = await resp.json();

    expect(data.history).toEqual([]);
    expect(data.message).toContain('not available');
  });

  it('proxies to analytics engine when available', async () => {
    const historyData = { history: [{ date: '2024-01-14', score: 78 }] };
    const env = createMockEnv({
      ANALYTICS_ENGINE: createMockServiceBinding({ status: 200, body: historyData }),
    });
    const request = new Request('https://test/shopify/api/pagespeed/history');
    const auth = { shop: TEST_SHOP };
    const resp = await getPageSpeedHistory(request, env, {}, auth);
    const data = await resp.json();

    expect(data.history).toHaveLength(1);
  });

  it('falls back to cached data on analytics engine error', async () => {
    const env = createMockEnv({
      ANALYTICS_ENGINE: createMockServiceBinding({ status: 500, body: { error: 'fail' } }),
    });
    // Store cached pagespeed data
    await env.KV_SHOP_DATA.put(
      shopKey(TEST_SHOP, 'pagespeed-data'),
      JSON.stringify({ success: true, testedAt: '2024-01-15T12:00:00Z', pages: [] })
    );

    const request = new Request('https://test/shopify/api/pagespeed/history');
    const auth = { shop: TEST_SHOP };
    const resp = await getPageSpeedHistory(request, env, {}, auth);
    const data = await resp.json();

    expect(data.history).toHaveLength(1);
    expect(data.message).toContain('latest test');
  });
});

/* ─── getAiStatus ────────────────────────────────────────── */

describe('getAiStatus', () => {
  it('returns unavailable when no analytics engine', async () => {
    const env = createMockEnv({ ANALYTICS_ENGINE: null });
    const request = new Request('https://test/shopify/api/ai/status');
    const auth = { shop: TEST_SHOP };
    const resp = await getAiStatus(request, env, {}, auth);
    const data = await resp.json();

    expect(data.available).toBe(false);
    expect(data.message).toContain('not configured');
  });

  it('returns available when analytics engine responds', async () => {
    const env = createMockEnv({
      ANALYTICS_ENGINE: createMockServiceBinding({
        status: 200,
        body: { capabilities: ['chat', 'rewrites', 'schema'] },
      }),
    });
    const request = new Request('https://test/shopify/api/ai/status');
    const auth = { shop: TEST_SHOP };
    const resp = await getAiStatus(request, env, {}, auth);
    const data = await resp.json();

    expect(data.available).toBe(true);
    expect(data.capabilities).toBeDefined();
  });

  it('returns unavailable on analytics engine error', async () => {
    const env = createMockEnv({
      ANALYTICS_ENGINE: createMockServiceBinding({ status: 500, body: { error: 'down' } }),
    });
    const request = new Request('https://test/shopify/api/ai/status');
    const auth = { shop: TEST_SHOP };
    const resp = await getAiStatus(request, env, {}, auth);
    const data = await resp.json();

    expect(data.available).toBe(false);
    expect(data.message).toContain('unreachable');
  });
});

/* ─── GDPR Shop Redact Completeness ──────────────────────── */

describe('GDPR Shop Redact', () => {
  let env;

  beforeEach(async () => {
    env = createMockEnv();
    // Populate all KV keys that a shop could have
    const keys = [
      'settings', 'analytics-data', 'shopify-data', 'change-log',
      'improvements-index', 'patterns', 'data-stale', 'webhooks-registered',
      'uninstalled', 'extraction-status',
      // New keys that were missing before
      'content-audit', 'pagespeed-data', 'content-rewrites',
      'generated-schemas', 'gsc-tokens', 'recommendation-log', 'onboarding',
    ];
    for (const key of keys) {
      await env.KV_SHOP_DATA.put(shopKey(TEST_SHOP, key), JSON.stringify({ test: true }));
    }
    // Session and subscription
    await env.KV_SESSIONS.put(`shop-session:${TEST_SHOP}`, JSON.stringify({ accessToken: 'test' }));
    await env.KV_SHOP_DATA.put(`subscription:${TEST_SHOP}`, JSON.stringify({ planId: 'growth' }));
  });

  it('deletes all shop KV keys including new ones', async () => {
    const payload = { shop_domain: TEST_SHOP };
    await handleShopRedact(payload, TEST_SHOP, env);

    // Verify all keys are deleted
    const keysToCheck = [
      'settings', 'analytics-data', 'shopify-data', 'change-log',
      'improvements-index', 'patterns', 'data-stale', 'webhooks-registered',
      'uninstalled', 'extraction-status',
      'content-audit', 'pagespeed-data', 'content-rewrites',
      'generated-schemas', 'gsc-tokens', 'recommendation-log', 'onboarding',
    ];

    for (const key of keysToCheck) {
      const value = await env.KV_SHOP_DATA.get(shopKey(TEST_SHOP, key));
      expect(value, `Key ${key} should be deleted`).toBeNull();
    }
  });

  it('deletes session', async () => {
    const payload = { shop_domain: TEST_SHOP };
    await handleShopRedact(payload, TEST_SHOP, env);

    const session = await env.KV_SESSIONS.get(`shop-session:${TEST_SHOP}`);
    expect(session).toBeNull();
  });

  it('deletes subscription', async () => {
    const payload = { shop_domain: TEST_SHOP };
    await handleShopRedact(payload, TEST_SHOP, env);

    const sub = await env.KV_SHOP_DATA.get(`subscription:${TEST_SHOP}`);
    expect(sub).toBeNull();
  });
});

/* ─── GSC Integration in Health Score ────────────────────── */

describe('Health Score with GSC data', () => {
  const shopifyData = {
    products: [
      {
        title: 'Test Widget',
        handle: 'test-widget',
        metafields_global_title_tag: 'Best Test Widget - Premium Quality',
        metafields_global_description_tag: 'Shop our premium test widget. High quality materials and fast shipping. Perfect for testing. Over 1000 happy customers.',
        images: [{ alt: 'Test widget front' }, { alt: 'Test widget side' }],
        body_html: '<p>This is a test widget with lots of great content for SEO.</p>',
      },
    ],
  };

  it('gives GSC bonus when gscData is present', () => {
    const withGsc = computeHealthScore(shopifyData, { gscData: { totalClicks: 100 } });
    const withoutGsc = computeHealthScore(shopifyData, null);

    expect(withGsc.score).toBeGreaterThan(withoutGsc.score);
  });

  it('returns grade N/A for empty shop data', () => {
    const result = computeHealthScore(null, null);
    expect(result.grade).toBe('N/A');
    expect(result.score).toBe(0);
  });
});
