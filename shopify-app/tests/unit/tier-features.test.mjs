/**
 * Tests for Tier 1 & 2 API route handlers:
 *   - analyticsRequest (service binding helper)
 *   - postContentAudit (Tier 1)
 *   - postAiChat (Tier 1)
 *   - postPageSpeed (Tier 1)
 *   - getContentRewrites / postGenerateRewrites / postApproveRewrite / postRejectRewrite (Tier 2)
 *   - postSchemaGenerate (Tier 2)
 *   - postRecommendationAction (Tier 2)
 *   - getImpact (Tier 2)
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  analyticsRequest,
  postContentAudit,
  postAiChat,
  postPageSpeed,
  getContentRewrites,
  postGenerateRewrites,
  postApproveRewrite,
  postRejectRewrite,
  postSchemaGenerate,
  postRecommendationAction,
  getImpact,
} from '../../src/api/routes.mjs';
import { shopKey } from '../../src/auth/oauth.mjs';
import {
  createMockEnv,
  createMockServiceBinding,
  createMockKV,
  TEST_SHOP,
  TEST_ACCESS_TOKEN,
  MOCK_PRODUCTS,
} from '../helpers/fixtures.mjs';

/* ─── Helpers ────────────────────────────────────────────── */

/** Build a fake auth object for handler calls. */
function fakeAuth(overrides = {}) {
  return {
    shop: TEST_SHOP,
    session: { accessToken: TEST_ACCESS_TOKEN },
    billing: {
      planId: 'growth',
      features: {
        healthScore: true,
        basicOpportunities: true,
        productSeoScores: true,
        changeLog: true,
        pageSpeed: true,
        improvementRecords: true,
        patternDetection: true,
        aiRecommendations: true,
        contentAudit: true,
        aiChat: true,
        contentRewrites: true,
        schemaGeneration: true,
        anomalyAlerts: false,
        predictiveTemplates: false,
        impactMeasurement: false,
        recommendationLifecycle: false,
      },
      limits: {
        productsTracked: 1000,
        apiRequestsPerMin: 60,
        extractionsPerDay: 3,
        pageSpeedTestsPerDay: 5,
      },
    },
    ...overrides,
  };
}

function proAuth(overrides = {}) {
  const base = fakeAuth(overrides);
  base.billing.planId = 'pro';
  base.billing.features = { ...base.billing.features, anomalyAlerts: true, predictiveTemplates: true, impactMeasurement: true, recommendationLifecycle: true };
  base.billing.limits = { ...base.billing.limits, pageSpeedTestsPerDay: 20 };
  return base;
}

function jsonRequest(url, body, method = 'POST') {
  return new Request(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const ctx = { waitUntil: vi.fn() };

/* ────────────────────────────────────────────────────────── */

describe('analyticsRequest', () => {
  it('throws when ANALYTICS_ENGINE is missing', async () => {
    const env = createMockEnv({ ANALYTICS_ENGINE: undefined });
    await expect(analyticsRequest(env, '/dashboard/crawl-content', {}))
      .rejects.toThrow('Analytics engine not available');
  });

  it('sends POST with JSON body to service binding', async () => {
    const binding = createMockServiceBinding();
    const env = createMockEnv({ ANALYTICS_ENGINE: binding });

    const result = await analyticsRequest(env, '/dashboard/crawl-content', {
      body: { urls: ['https://example.com'] },
      headers: { 'X-Shop': TEST_SHOP },
    });

    expect(result).toBeDefined();
    expect(result.success).toBe(true);
    expect(binding._calls).toHaveLength(1);
    expect(binding._calls[0].url).toContain('/dashboard/crawl-content');
  });

  it('throws on non-OK response from service binding', async () => {
    const binding = createMockServiceBinding({ status: 500, body: { error: 'fail' } });
    const env = createMockEnv({ ANALYTICS_ENGINE: binding });

    await expect(analyticsRequest(env, '/api/ai/chat', { body: { message: 'hi' } }))
      .rejects.toThrow(/Analytics engine error 500/);
  });
});

/* ── Tier 1: Content Audit ─────────────────────────────── */

describe('postContentAudit', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
  });

  it('returns 400 when no shop data exists', async () => {
    const req = jsonRequest('https://app.test/shopify/api/content-audit', {});
    const resp = await postContentAudit(req, env, ctx, fakeAuth());
    expect(resp.status).toBe(400);
    const data = await resp.json();
    expect(data.error).toMatch(/No shop data/i);
  });

  it('returns 400 when no product/page URLs exist', async () => {
    await env.KV_SHOP_DATA.put(
      shopKey(TEST_SHOP, 'shopify-data'),
      JSON.stringify({ products: [], pages: [] })
    );
    const req = jsonRequest('https://app.test/shopify/api/content-audit', {});
    const resp = await postContentAudit(req, env, ctx, fakeAuth());
    expect(resp.status).toBe(400);
  });

  it('calls analytics engine and stores audit result', async () => {
    const binding = createMockServiceBinding({ body: { pagesAnalyzed: 2, totalIssues: 5, pages: [] } });
    env = createMockEnv({ ANALYTICS_ENGINE: binding });

    await env.KV_SHOP_DATA.put(
      shopKey(TEST_SHOP, 'shopify-data'),
      JSON.stringify({ products: MOCK_PRODUCTS, pages: [] })
    );

    const req = jsonRequest('https://app.test/shopify/api/content-audit', {});
    const resp = await postContentAudit(req, env, ctx, fakeAuth());
    expect(resp.status).toBe(200);

    const data = await resp.json();
    expect(data.pagesAnalyzed).toBe(2);

    // Verify it was stored
    const stored = await env.KV_SHOP_DATA.get(shopKey(TEST_SHOP, 'content-audit'));
    expect(stored).toBeTruthy();
    const parsed = JSON.parse(stored);
    expect(parsed.auditedAt).toBeTruthy();
  });

  it('returns 502 when analytics engine fails', async () => {
    const binding = createMockServiceBinding({ status: 503, body: { error: 'down' } });
    env = createMockEnv({ ANALYTICS_ENGINE: binding });

    await env.KV_SHOP_DATA.put(
      shopKey(TEST_SHOP, 'shopify-data'),
      JSON.stringify({ products: MOCK_PRODUCTS })
    );

    const req = jsonRequest('https://app.test/shopify/api/content-audit', {});
    const resp = await postContentAudit(req, env, ctx, fakeAuth());
    expect(resp.status).toBe(502);
  });
});

/* ── Tier 1: AI Chat ───────────────────────────────────── */

describe('postAiChat', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
  });

  it('returns 400 when message is missing', async () => {
    const req = jsonRequest('https://app.test/shopify/api/ai-chat', {});
    const resp = await postAiChat(req, env, ctx, fakeAuth());
    expect(resp.status).toBe(400);
    const data = await resp.json();
    expect(data.error).toMatch(/message is required/i);
  });

  it('returns 400 when message is not a string', async () => {
    const req = jsonRequest('https://app.test/shopify/api/ai-chat', { message: 123 });
    const resp = await postAiChat(req, env, ctx, fakeAuth());
    expect(resp.status).toBe(400);
  });

  it('calls analytics engine with shop context', async () => {
    const binding = createMockServiceBinding({ body: { reply: 'Your SEO is good!', success: true } });
    env = createMockEnv({ ANALYTICS_ENGINE: binding });

    await env.KV_SHOP_DATA.put(
      shopKey(TEST_SHOP, 'shopify-data'),
      JSON.stringify({ products: MOCK_PRODUCTS })
    );

    const req = jsonRequest('https://app.test/shopify/api/ai-chat', {
      message: 'How is my SEO?',
      history: [],
    });
    const resp = await postAiChat(req, env, ctx, fakeAuth());
    expect(resp.status).toBe(200);

    // Verify service binding was called
    expect(binding._calls).toHaveLength(1);
    expect(binding._calls[0].url).toContain('/api/ai/chat');

    // Verify shop context was injected
    const sentBody = binding._calls[0].body;
    expect(sentBody.message).toBe('How is my SEO?');
    expect(sentBody.shopContext).toBeDefined();
    expect(sentBody.shopContext.shop).toBe(TEST_SHOP);
    expect(sentBody.shopContext.totalProducts).toBe(3);
  });

  it('returns 502 when analytics engine fails', async () => {
    const binding = createMockServiceBinding({ status: 500, body: { error: 'AI down' } });
    env = createMockEnv({ ANALYTICS_ENGINE: binding });

    const req = jsonRequest('https://app.test/shopify/api/ai-chat', { message: 'hello' });
    const resp = await postAiChat(req, env, ctx, fakeAuth());
    expect(resp.status).toBe(502);
  });
});

/* ── Tier 1: PageSpeed ─────────────────────────────────── */

describe('postPageSpeed', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
  });

  it('enforces daily limit (returns 429 when exceeded)', async () => {
    const today = new Date().toISOString().slice(0, 10);
    await env.KV_SHOP_DATA.put(shopKey(TEST_SHOP, `pagespeed-tests:${today}`), '5');

    const auth = fakeAuth();
    const req = jsonRequest('https://app.test/shopify/api/pagespeed', {});
    const resp = await postPageSpeed(req, env, ctx, auth);
    expect(resp.status).toBe(429);

    const data = await resp.json();
    expect(data.error).toMatch(/limit reached/i);
    expect(data.limit).toBe(5);
  });

  it('allows tests when under limit', async () => {
    const binding = createMockServiceBinding({
      body: { results: [{ url: `https://${TEST_SHOP}`, scores: { performance: 85 } }] },
    });
    env = createMockEnv({ ANALYTICS_ENGINE: binding });

    await env.KV_SHOP_DATA.put(
      shopKey(TEST_SHOP, 'shopify-data'),
      JSON.stringify({ products: MOCK_PRODUCTS })
    );

    const auth = fakeAuth();
    const req = jsonRequest('https://app.test/shopify/api/pagespeed', { strategy: 'mobile' });
    const resp = await postPageSpeed(req, env, ctx, auth);
    expect(resp.status).toBe(200);

    // Verify daily counter incremented
    const today = new Date().toISOString().slice(0, 10);
    const count = await env.KV_SHOP_DATA.get(shopKey(TEST_SHOP, `pagespeed-tests:${today}`));
    expect(count).toBe('1');
  });

  it('uses default URLs from shop data when none provided', async () => {
    const binding = createMockServiceBinding({ body: { results: [] } });
    env = createMockEnv({ ANALYTICS_ENGINE: binding });

    await env.KV_SHOP_DATA.put(
      shopKey(TEST_SHOP, 'shopify-data'),
      JSON.stringify({ products: MOCK_PRODUCTS })
    );

    const req = jsonRequest('https://app.test/shopify/api/pagespeed', {});
    await postPageSpeed(req, env, ctx, fakeAuth());

    expect(binding._calls).toHaveLength(1);
    const sentBody = binding._calls[0].body;
    expect(sentBody.urls).toBeDefined();
    // Should include homepage + product URLs
    expect(sentBody.urls.length).toBeGreaterThan(0);
    expect(sentBody.urls[0]).toContain(TEST_SHOP);
  });

  it('stores results in KV', async () => {
    const binding = createMockServiceBinding({ body: { results: [{ performance: 90 }] } });
    env = createMockEnv({ ANALYTICS_ENGINE: binding });

    await env.KV_SHOP_DATA.put(
      shopKey(TEST_SHOP, 'shopify-data'),
      JSON.stringify({ products: MOCK_PRODUCTS })
    );

    const req = jsonRequest('https://app.test/shopify/api/pagespeed', {});
    await postPageSpeed(req, env, ctx, fakeAuth());

    const stored = await env.KV_SHOP_DATA.get(shopKey(TEST_SHOP, 'pagespeed-data'));
    expect(stored).toBeTruthy();
    const parsed = JSON.parse(stored);
    expect(parsed.testedAt).toBeTruthy();
  });

  it('caps URLs based on plan tier', async () => {
    const binding = createMockServiceBinding({ body: { results: [] } });
    env = createMockEnv({ ANALYTICS_ENGINE: binding });

    // Provide many URLs
    const urls = Array.from({ length: 20 }, (_, i) => `https://${TEST_SHOP}/page-${i}`);
    const req = jsonRequest('https://app.test/shopify/api/pagespeed', { urls });

    // Growth plan = max 5 URLs
    await postPageSpeed(req, env, ctx, fakeAuth());
    expect(binding._calls[0].body.urls.length).toBeLessThanOrEqual(5);
  });
});

/* ── Tier 2: Content Rewrites ──────────────────────────── */

describe('getContentRewrites', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
  });

  it('returns empty rewrites when no data stored', async () => {
    const req = new Request('https://app.test/shopify/api/content-rewrites');
    const resp = await getContentRewrites(req, env, ctx, fakeAuth());
    expect(resp.status).toBe(200);
    const data = await resp.json();
    expect(data.rewrites).toEqual([]);
  });

  it('returns stored rewrites', async () => {
    const rewrites = [{ id: 'r1', original: 'Old title', rewritten: 'New title' }];
    await env.KV_SHOP_DATA.put(
      shopKey(TEST_SHOP, 'content-rewrites'),
      JSON.stringify({ rewrites })
    );

    const req = new Request('https://app.test/shopify/api/content-rewrites');
    const resp = await getContentRewrites(req, env, ctx, fakeAuth());
    expect(resp.status).toBe(200);
    const data = await resp.json();
    expect(data.rewrites).toHaveLength(1);
    expect(data.rewrites[0].id).toBe('r1');
  });
});

describe('postGenerateRewrites', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
  });

  it('returns 400 when no products available', async () => {
    await env.KV_SHOP_DATA.put(
      shopKey(TEST_SHOP, 'shopify-data'),
      JSON.stringify({ products: [] })
    );
    const req = jsonRequest('https://app.test/shopify/api/content-rewrites/generate', {});
    const resp = await postGenerateRewrites(req, env, ctx, fakeAuth());
    expect(resp.status).toBe(400);
  });

  it('sends product data to analytics engine', async () => {
    const binding = createMockServiceBinding({
      body: { rewrites: [{ id: 'r1', original: 'Old', rewritten: 'New' }] },
    });
    env = createMockEnv({ ANALYTICS_ENGINE: binding });

    await env.KV_SHOP_DATA.put(
      shopKey(TEST_SHOP, 'shopify-data'),
      JSON.stringify({ products: MOCK_PRODUCTS })
    );

    const req = jsonRequest('https://app.test/shopify/api/content-rewrites/generate', {});
    const resp = await postGenerateRewrites(req, env, ctx, fakeAuth());
    expect(resp.status).toBe(200);

    expect(binding._calls).toHaveLength(1);
    expect(binding._calls[0].url).toContain('/api/ai/generate-rewrites');

    // Verify rewrites stored in KV
    const stored = await env.KV_SHOP_DATA.get(shopKey(TEST_SHOP, 'content-rewrites'));
    expect(stored).toBeTruthy();
  });
});

describe('postApproveRewrite', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
  });

  it('returns 400 when rewriteId is missing', async () => {
    const req = jsonRequest('https://app.test/shopify/api/content-rewrites/approve', {});
    const resp = await postApproveRewrite(req, env, ctx, fakeAuth());
    expect(resp.status).toBe(400);
  });

  it('returns 404 when rewrite not found', async () => {
    await env.KV_SHOP_DATA.put(
      shopKey(TEST_SHOP, 'content-rewrites'),
      JSON.stringify({ rewrites: [{ id: 'r1' }] })
    );
    const req = jsonRequest('https://app.test/shopify/api/content-rewrites/approve', { rewriteId: 'nonexistent' });
    const resp = await postApproveRewrite(req, env, ctx, fakeAuth());
    expect(resp.status).toBe(404);
  });

  it('marks rewrite as approved', async () => {
    await env.KV_SHOP_DATA.put(
      shopKey(TEST_SHOP, 'content-rewrites'),
      JSON.stringify({ rewrites: [{ id: 'r1', status: 'pending' }] })
    );

    const req = jsonRequest('https://app.test/shopify/api/content-rewrites/approve', { rewriteId: 'r1' });
    const resp = await postApproveRewrite(req, env, ctx, fakeAuth());
    expect(resp.status).toBe(200);

    const data = await resp.json();
    expect(data.success).toBe(true);

    // Verify KV updated
    const stored = JSON.parse(await env.KV_SHOP_DATA.get(shopKey(TEST_SHOP, 'content-rewrites')));
    expect(stored.rewrites[0].status).toBe('approved');
    expect(stored.rewrites[0].approvedAt).toBeTruthy();
  });
});

describe('postRejectRewrite', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
  });

  it('returns 400 when rewriteId is missing', async () => {
    const req = jsonRequest('https://app.test/shopify/api/content-rewrites/reject', {});
    const resp = await postRejectRewrite(req, env, ctx, fakeAuth());
    expect(resp.status).toBe(400);
  });

  it('returns 404 when rewrite not found', async () => {
    await env.KV_SHOP_DATA.put(
      shopKey(TEST_SHOP, 'content-rewrites'),
      JSON.stringify({ rewrites: [{ id: 'r1' }] })
    );
    const req = jsonRequest('https://app.test/shopify/api/content-rewrites/reject', { rewriteId: 'missing' });
    const resp = await postRejectRewrite(req, env, ctx, fakeAuth());
    expect(resp.status).toBe(404);
  });

  it('marks rewrite as rejected with feedback', async () => {
    await env.KV_SHOP_DATA.put(
      shopKey(TEST_SHOP, 'content-rewrites'),
      JSON.stringify({ rewrites: [{ id: 'r1', status: 'pending' }] })
    );

    const req = jsonRequest('https://app.test/shopify/api/content-rewrites/reject', {
      rewriteId: 'r1',
      feedback: 'Too generic',
    });
    const resp = await postRejectRewrite(req, env, ctx, fakeAuth());
    expect(resp.status).toBe(200);

    const stored = JSON.parse(await env.KV_SHOP_DATA.get(shopKey(TEST_SHOP, 'content-rewrites')));
    expect(stored.rewrites[0].status).toBe('rejected');
    expect(stored.rewrites[0].rejectionFeedback).toBe('Too generic');
  });
});

/* ── Tier 2: Schema Generation ─────────────────────────── */

describe('postSchemaGenerate', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
  });

  it('returns 400 when no products available', async () => {
    await env.KV_SHOP_DATA.put(
      shopKey(TEST_SHOP, 'shopify-data'),
      JSON.stringify({ products: [] })
    );

    const req = jsonRequest('https://app.test/shopify/api/schema-generate', {
      productHandles: ['nonexistent'],
    });
    const resp = await postSchemaGenerate(req, env, ctx, fakeAuth());
    expect(resp.status).toBe(400);
  });

  it('generates schema for specific product handles', async () => {
    const binding = createMockServiceBinding({
      body: { success: true, schemas: [{ type: 'Product', jsonLd: {} }] },
    });
    env = createMockEnv({ ANALYTICS_ENGINE: binding });

    await env.KV_SHOP_DATA.put(
      shopKey(TEST_SHOP, 'shopify-data'),
      JSON.stringify({ products: MOCK_PRODUCTS })
    );

    const req = jsonRequest('https://app.test/shopify/api/schema-generate', {
      productHandles: ['premium-widget'],
      schemaTypes: ['Product'],
    });
    const resp = await postSchemaGenerate(req, env, ctx, fakeAuth());
    expect(resp.status).toBe(200);

    expect(binding._calls).toHaveLength(1);
    expect(binding._calls[0].url).toContain('/api/ai/generate-schema');

    // Verify product data was sent
    const sentBody = binding._calls[0].body;
    expect(sentBody.pages).toHaveLength(1);
    expect(sentBody.pages[0].productData.name).toBe('Premium Widget');
  });

  it('falls back to top 5 products when no handles specified', async () => {
    const binding = createMockServiceBinding({
      body: { success: true, schemas: [] },
    });
    env = createMockEnv({ ANALYTICS_ENGINE: binding });

    await env.KV_SHOP_DATA.put(
      shopKey(TEST_SHOP, 'shopify-data'),
      JSON.stringify({ products: MOCK_PRODUCTS })
    );

    const req = jsonRequest('https://app.test/shopify/api/schema-generate', {});
    const resp = await postSchemaGenerate(req, env, ctx, fakeAuth());
    expect(resp.status).toBe(200);

    const sentBody = binding._calls[0].body;
    expect(sentBody.pages.length).toBeGreaterThan(0);
    expect(sentBody.pages.length).toBeLessThanOrEqual(5);
  });

  it('stores generated schemas in KV', async () => {
    const binding = createMockServiceBinding({
      body: { success: true, schemas: [{ type: 'Product' }] },
    });
    env = createMockEnv({ ANALYTICS_ENGINE: binding });

    await env.KV_SHOP_DATA.put(
      shopKey(TEST_SHOP, 'shopify-data'),
      JSON.stringify({ products: MOCK_PRODUCTS })
    );

    const req = jsonRequest('https://app.test/shopify/api/schema-generate', {});
    await postSchemaGenerate(req, env, ctx, fakeAuth());

    const stored = await env.KV_SHOP_DATA.get(shopKey(TEST_SHOP, 'generated-schemas'));
    expect(stored).toBeTruthy();
    const parsed = JSON.parse(stored);
    expect(parsed.generatedAt).toBeTruthy();
  });
});

/* ── Tier 2: Recommendation Lifecycle ──────────────────── */

describe('postRecommendationAction', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
  });

  const seedRecommendations = async (kvShop, recs = []) => {
    await kvShop.put(
      shopKey(TEST_SHOP, 'analytics-data'),
      JSON.stringify({
        recommendations: recs,
        healthScore: { score: 65 },
      })
    );
  };

  it('returns 400 for invalid action path', async () => {
    const req = jsonRequest('https://app.test/shopify/api/recommendations/r1/invalid', {});
    const resp = await postRecommendationAction(req, env, ctx, proAuth());
    expect(resp.status).toBe(400);
  });

  it('returns 404 when recommendation not found', async () => {
    await seedRecommendations(env.KV_SHOP_DATA, [{ id: 'r1', title: 'Fix titles' }]);

    const req = new Request('https://app.test/shopify/api/recommendations/r99/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const resp = await postRecommendationAction(req, env, ctx, proAuth());
    expect(resp.status).toBe(404);
  });

  it('starts a recommendation and captures baseline', async () => {
    await seedRecommendations(env.KV_SHOP_DATA, [
      { id: 'rec-1', title: 'Fix meta titles', category: 'seo', status: 'active' },
    ]);

    const req = new Request('https://app.test/shopify/api/recommendations/rec-1/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const resp = await postRecommendationAction(req, env, ctx, proAuth());
    expect(resp.status).toBe(200);

    const data = await resp.json();
    expect(data.success).toBe(true);
    expect(data.recommendation.status).toBe('in-progress');
    expect(data.recommendation.baseline.healthScore).toBe(65);
    expect(data.action).toBe('start');
  });

  it('completes a recommendation with note', async () => {
    await seedRecommendations(env.KV_SHOP_DATA, [
      { id: 'rec-1', title: 'Fix meta titles', status: 'in-progress' },
    ]);

    const req = new Request('https://app.test/shopify/api/recommendations/rec-1/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note: 'Updated all 50 product titles' }),
    });
    const resp = await postRecommendationAction(req, env, ctx, proAuth());
    expect(resp.status).toBe(200);

    const data = await resp.json();
    expect(data.recommendation.status).toBe('completed');
    expect(data.recommendation.completionNote).toBe('Updated all 50 product titles');
  });

  it('dismisses a recommendation with reason', async () => {
    await seedRecommendations(env.KV_SHOP_DATA, [
      { id: 'rec-1', title: 'Add schema', status: 'active' },
    ]);

    const req = new Request('https://app.test/shopify/api/recommendations/rec-1/dismiss', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Not applicable' }),
    });
    const resp = await postRecommendationAction(req, env, ctx, proAuth());
    expect(resp.status).toBe(200);

    const data = await resp.json();
    expect(data.recommendation.status).toBe('dismissed');
    expect(data.recommendation.dismissReason).toBe('Not applicable');
  });

  it('appends action to recommendation log', async () => {
    await seedRecommendations(env.KV_SHOP_DATA, [
      { id: 'rec-1', title: 'Test', status: 'active' },
    ]);

    const req = new Request('https://app.test/shopify/api/recommendations/rec-1/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    await postRecommendationAction(req, env, ctx, proAuth());

    const logRaw = await env.KV_SHOP_DATA.get(shopKey(TEST_SHOP, 'recommendation-log'));
    const log = JSON.parse(logRaw);
    expect(log).toHaveLength(1);
    expect(log[0].recId).toBe('rec-1');
    expect(log[0].action).toBe('start');
  });
});

/* ── Tier 2: Impact Measurement ────────────────────────── */

describe('getImpact', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
  });

  it('returns empty summary when no data exists', async () => {
    const req = new Request('https://app.test/shopify/api/impact');
    const resp = await getImpact(req, env, ctx, proAuth());
    expect(resp.status).toBe(200);

    const data = await resp.json();
    expect(data.summary.totalRecommendations).toBe(0);
    expect(data.summary.completed).toBe(0);
    expect(data.impacts).toEqual([]);
    expect(data.recentActions).toEqual([]);
  });

  it('calculates impact for completed recommendations', async () => {
    await env.KV_SHOP_DATA.put(
      shopKey(TEST_SHOP, 'analytics-data'),
      JSON.stringify({
        recommendations: [
          {
            id: 'r1', title: 'Fix titles', category: 'seo',
            status: 'completed', completedAt: '2025-01-15T10:00:00Z',
            baseline: { healthScore: 50 },
          },
          {
            id: 'r2', title: 'Add alt text', category: 'images',
            status: 'in-progress', startedAt: '2025-01-14T10:00:00Z',
            baseline: { healthScore: 55 },
          },
          {
            id: 'r3', title: 'Schema markup', category: 'seo',
            status: 'active',
          },
        ],
        healthScore: { score: 75 },
      })
    );

    await env.KV_SHOP_DATA.put(
      shopKey(TEST_SHOP, 'recommendation-log'),
      JSON.stringify([
        { recId: 'r1', action: 'start', timestamp: '2025-01-10T10:00:00Z' },
        { recId: 'r1', action: 'complete', timestamp: '2025-01-15T10:00:00Z' },
        { recId: 'r2', action: 'start', timestamp: '2025-01-14T10:00:00Z' },
      ])
    );

    const req = new Request('https://app.test/shopify/api/impact');
    const resp = await getImpact(req, env, ctx, proAuth());
    expect(resp.status).toBe(200);

    const data = await resp.json();
    expect(data.summary.totalRecommendations).toBe(3);
    expect(data.summary.completed).toBe(1);
    expect(data.summary.inProgress).toBe(1);
    expect(data.summary.pending).toBe(1);

    expect(data.impacts).toHaveLength(1);
    expect(data.impacts[0].id).toBe('r1');
    expect(data.impacts[0].scoreDelta).toBe(25); // 75 - 50

    expect(data.recentActions).toHaveLength(3);
    expect(data.currentHealthScore).toBe(75);
  });

  it('includes dismissed recommendations in summary', async () => {
    await env.KV_SHOP_DATA.put(
      shopKey(TEST_SHOP, 'analytics-data'),
      JSON.stringify({
        recommendations: [
          { id: 'r1', status: 'dismissed', dismissReason: 'N/A' },
        ],
        healthScore: { score: 60 },
      })
    );

    const req = new Request('https://app.test/shopify/api/impact');
    const resp = await getImpact(req, env, ctx, proAuth());
    const data = await resp.json();
    expect(data.summary.dismissed).toBe(1);
    expect(data.summary.completed).toBe(0);
  });
});
