/**
 * Tests for API routes (api/routes.mjs).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { handleApiRequest, matchRoute, computeHealthScore, extractTopOpportunities, scoreProduct } from '../../src/api/routes.mjs';
import { createSession } from '../../src/auth/session.mjs';
import { shopKey } from '../../src/auth/oauth.mjs';
import { createMockEnv, TEST_SHOP, TEST_ACCESS_TOKEN, MOCK_PRODUCTS, generateTestSessionToken } from '../helpers/fixtures.mjs';

describe('API Routes', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
    vi.restoreAllMocks();
  });

  /* ── Route matching ──────────────────────── */

  describe('matchRoute', () => {
    it('matches GET dashboard', () => {
      expect(matchRoute('GET', '/dashboard')).toBeDefined();
    });

    it('matches GET improvements', () => {
      expect(matchRoute('GET', '/improvements')).toBeDefined();
    });

    it('matches GET products', () => {
      expect(matchRoute('GET', '/products')).toBeDefined();
    });

    it('matches GET patterns', () => {
      expect(matchRoute('GET', '/patterns')).toBeDefined();
    });

    it('matches GET/POST settings', () => {
      expect(matchRoute('GET', '/settings')).toBeDefined();
      expect(matchRoute('POST', '/settings')).toBeDefined();
    });

    it('matches POST extract', () => {
      expect(matchRoute('POST', '/extract')).toBeDefined();
    });

    it('matches billing routes', () => {
      expect(matchRoute('GET', '/billing')).toBeDefined();
      expect(matchRoute('GET', '/billing/plans')).toBeDefined();
      expect(matchRoute('POST', '/billing/subscribe')).toBeDefined();
      expect(matchRoute('POST', '/billing/cancel')).toBeDefined();
    });

    it('matches onboarding routes', () => {
      expect(matchRoute('GET', '/onboarding')).toBeDefined();
      expect(matchRoute('POST', '/onboarding/advance')).toBeDefined();
      expect(matchRoute('POST', '/onboarding/skip')).toBeDefined();
      expect(matchRoute('POST', '/onboarding/reset')).toBeDefined();
    });

    it('returns null for unknown routes', () => {
      expect(matchRoute('GET', '/unknown')).toBeNull();
      expect(matchRoute('DELETE', '/dashboard')).toBeNull();
    });

    /* ── Tier 1 & 2 new routes ──────────────── */

    it('matches POST content-audit', () => {
      expect(matchRoute('POST', '/content-audit')).toBeDefined();
    });

    it('matches POST ai-chat', () => {
      expect(matchRoute('POST', '/ai-chat')).toBeDefined();
    });

    it('matches POST pagespeed', () => {
      expect(matchRoute('POST', '/pagespeed')).toBeDefined();
    });

    it('matches GET content-rewrites', () => {
      expect(matchRoute('GET', '/content-rewrites')).toBeDefined();
    });

    it('matches POST content-rewrites/generate', () => {
      expect(matchRoute('POST', '/content-rewrites/generate')).toBeDefined();
    });

    it('matches POST content-rewrites/approve', () => {
      expect(matchRoute('POST', '/content-rewrites/approve')).toBeDefined();
    });

    it('matches POST content-rewrites/reject', () => {
      expect(matchRoute('POST', '/content-rewrites/reject')).toBeDefined();
    });

    it('matches POST schema-generate', () => {
      expect(matchRoute('POST', '/schema-generate')).toBeDefined();
    });

    it('matches POST recommendations/:id/start|complete|dismiss', () => {
      expect(matchRoute('POST', '/recommendations/rec-123/start')).toBeDefined();
      expect(matchRoute('POST', '/recommendations/rec-456/complete')).toBeDefined();
      expect(matchRoute('POST', '/recommendations/rec-789/dismiss')).toBeDefined();
    });

    it('does not match invalid recommendation actions', () => {
      expect(matchRoute('POST', '/recommendations/rec-123/delete')).toBeNull();
      expect(matchRoute('GET', '/recommendations/rec-123/start')).toBeNull();
    });

    it('matches GET impact', () => {
      expect(matchRoute('GET', '/impact')).toBeDefined();
    });
  });

  /* ── Health score ────────────────────────── */

  describe('computeHealthScore', () => {
    it('returns N/A for null data', () => {
      const result = computeHealthScore(null, null);
      expect(result.grade).toBe('N/A');
      expect(result.score).toBe(0);
    });

    it('returns N/A for empty products', () => {
      const result = computeHealthScore({ products: [] }, null);
      expect(result.grade).toBe('N/A');
    });

    it('computes score from product SEO completeness', () => {
      const result = computeHealthScore({ products: MOCK_PRODUCTS }, null);
      expect(result.score).toBeGreaterThan(0);
      expect(result.score).toBeLessThanOrEqual(100);
      expect(['A', 'B', 'C', 'D', 'F']).toContain(result.grade);
      expect(result.breakdown).toBeDefined();
    });

    it('gives higher score for well-optimized products', () => {
      const optimized = [{
        id: 1,
        title: 'Great Product',
        metafields_global_title_tag: 'Great Product - Best in Category | Store',
        metafields_global_description_tag: 'This is an excellent product with amazing features. Shop with confidence. Free shipping available.',
        images: [{ alt: 'Product image showing the item' }],
        body_html: '<p>Full product description with relevant keywords.</p>',
      }];
      const unoptimized = [{
        id: 2,
        title: 'Bad',
        metafields_global_title_tag: '',
        metafields_global_description_tag: '',
        images: [{ alt: '' }],
        body_html: '',
      }];

      const goodScore = computeHealthScore({ products: optimized }, null);
      const badScore = computeHealthScore({ products: unoptimized }, null);
      expect(goodScore.score).toBeGreaterThan(badScore.score);
    });

    it('adds bonus for GSC connection', () => {
      const withGsc = computeHealthScore({ products: MOCK_PRODUCTS }, { gscData: {} });
      const withoutGsc = computeHealthScore({ products: MOCK_PRODUCTS }, null);
      expect(withGsc.score).toBeGreaterThan(withoutGsc.score);
    });
  });

  /* ── Opportunities ───────────────────────── */

  describe('extractTopOpportunities', () => {
    it('returns empty for null data', () => {
      expect(extractTopOpportunities(null, null)).toEqual([]);
    });

    it('identifies missing titles', () => {
      const opps = extractTopOpportunities({ products: MOCK_PRODUCTS }, null);
      const missingTitle = opps.find(o => o.type === 'missing-title');
      expect(missingTitle).toBeDefined();
      expect(missingTitle.title).toBe('Basic Gadget');
    });

    it('identifies missing descriptions', () => {
      const opps = extractTopOpportunities({ products: MOCK_PRODUCTS }, null);
      const missingDesc = opps.find(o => o.type === 'missing-description');
      expect(missingDesc).toBeDefined();
    });

    it('identifies missing image alt text', () => {
      const opps = extractTopOpportunities({ products: MOCK_PRODUCTS }, null);
      const missingAlt = opps.find(o => o.type === 'missing-alt');
      expect(missingAlt).toBeDefined();
      expect(missingAlt.count).toBeGreaterThan(0);
    });

    it('sorts by priority (high first)', () => {
      const opps = extractTopOpportunities({ products: MOCK_PRODUCTS }, null);
      if (opps.length >= 2) {
        const priorities = opps.map(o => o.priority);
        const order = { high: 1, medium: 2, low: 3 };
        for (let i = 1; i < priorities.length; i++) {
          expect(order[priorities[i]]).toBeGreaterThanOrEqual(order[priorities[i - 1]]);
        }
      }
    });

    it('limits to 20 opportunities', () => {
      // Create many products with issues
      const products = Array.from({ length: 50 }, (_, i) => ({
        id: i,
        title: `Product ${i}`,
        handle: `product-${i}`,
        metafields_global_title_tag: '',
        metafields_global_description_tag: '',
        images: [{ alt: '' }],
      }));
      const opps = extractTopOpportunities({ products }, null);
      expect(opps.length).toBeLessThanOrEqual(20);
    });
  });

  /* ── Product scoring ─────────────────────── */

  describe('scoreProduct', () => {
    it('gives 100 to fully optimized product', () => {
      const product = {
        title: 'Great Product',
        handle: 'great-product',
        metafields_global_title_tag: 'Great Product - Best Quality Store',
        metafields_global_description_tag: 'This is a comprehensive product description that covers all the important features and benefits.',
        images: [{ alt: 'Product image' }],
        body_html: '<p>This is a fully written product description with plenty of detail about the product features and benefits.</p>',
      };
      expect(scoreProduct(product)).toBe(100);
    });

    it('penalizes missing SEO title', () => {
      const product = {
        title: 'Product',
        handle: 'product',
        metafields_global_title_tag: '',
        metafields_global_description_tag: 'A good description for this product that describes all the features nicely.',
        images: [],
        body_html: '<p>Product description with enough content to pass the length check.</p>',
      };
      expect(scoreProduct(product)).toBeLessThan(100);
    });

    it('penalizes missing meta description', () => {
      const product = {
        title: 'Product',
        handle: 'product',
        metafields_global_title_tag: 'Good SEO Title For Product',
        metafields_global_description_tag: '',
        images: [],
        body_html: '<p>Product description with enough content to pass the length check.</p>',
      };
      expect(scoreProduct(product)).toBeLessThan(100);
    });

    it('penalizes missing image alt text', () => {
      const product = {
        title: 'Product',
        handle: 'product',
        metafields_global_title_tag: 'Good SEO Title For Product',
        metafields_global_description_tag: 'Good meta description that covers the product features and benefits.',
        images: [{ alt: '' }, { alt: '' }, { alt: '' }],
        body_html: '<p>Product description with enough content to pass the length check.</p>',
      };
      expect(scoreProduct(product)).toBeLessThan(100);
    });

    it('never goes below 0', () => {
      const awful = {
        title: '',
        handle: '',
        metafields_global_title_tag: '',
        metafields_global_description_tag: '',
        images: Array.from({ length: 20 }, () => ({ alt: '' })),
        body_html: '',
      };
      expect(scoreProduct(awful)).toBeGreaterThanOrEqual(0);
    });
  });

  /* ── Authenticated API calls ─────────────── */

  describe('authenticated API', () => {
    it('returns 404 for unknown API route', async () => {
      await createSession(TEST_SHOP, { accessToken: TEST_ACCESS_TOKEN }, env);
      const token = await generateTestSessionToken();

      const request = new Request('https://app.test/shopify/api/nonexistent', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const ctx = { waitUntil: vi.fn() };
      const response = await handleApiRequest(request, env, ctx);
      expect(response.status).toBe(404);
    });

    it('returns 401 for unauthenticated requests', async () => {
      const request = new Request('https://app.test/shopify/api/dashboard');
      const ctx = { waitUntil: vi.fn() };
      const response = await handleApiRequest(request, env, ctx);
      expect(response.status).toBe(401);
    });

    it('GET /dashboard returns dashboard data', async () => {
      await createSession(TEST_SHOP, { accessToken: TEST_ACCESS_TOKEN }, env);
      const token = await generateTestSessionToken();

      // Seed some shop data
      await env.KV_SHOP_DATA.put(
        shopKey(TEST_SHOP, 'shopify-data'),
        JSON.stringify({ products: MOCK_PRODUCTS, timestamp: new Date().toISOString() })
      );

      const request = new Request('https://app.test/shopify/api/dashboard', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const ctx = { waitUntil: vi.fn() };
      const response = await handleApiRequest(request, env, ctx);

      expect(response.status).toBe(200);
      const data = await response.json();
      expect(data.shop).toBe(TEST_SHOP);
      expect(data.healthScore).toBeDefined();
      expect(data.opportunities).toBeDefined();
    });

    it('GET /settings returns default settings when none saved', async () => {
      await createSession(TEST_SHOP, { accessToken: TEST_ACCESS_TOKEN }, env);
      const token = await generateTestSessionToken();

      const request = new Request('https://app.test/shopify/api/settings', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const ctx = { waitUntil: vi.fn() };
      const response = await handleApiRequest(request, env, ctx);

      expect(response.status).toBe(200);
      const data = await response.json();
      expect(data.settings.extractionFrequency).toBe('daily');
      expect(data.settings.notificationsEnabled).toBe(true);
    });

    it('POST /settings saves and returns updated settings', async () => {
      await createSession(TEST_SHOP, { accessToken: TEST_ACCESS_TOKEN }, env);
      const token = await generateTestSessionToken();

      const request = new Request('https://app.test/shopify/api/settings', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ extractionFrequency: 'weekly', notificationsEnabled: false }),
      });
      const ctx = { waitUntil: vi.fn() };
      const response = await handleApiRequest(request, env, ctx);

      expect(response.status).toBe(200);
      const data = await response.json();
      expect(data.settings.extractionFrequency).toBe('weekly');
      expect(data.settings.notificationsEnabled).toBe(false);
      expect(data.updated).toBe(true);
    });

    it('GET /products returns product SEO data', async () => {
      await createSession(TEST_SHOP, { accessToken: TEST_ACCESS_TOKEN }, env);
      const token = await generateTestSessionToken();

      await env.KV_SHOP_DATA.put(
        shopKey(TEST_SHOP, 'shopify-data'),
        JSON.stringify({ products: MOCK_PRODUCTS })
      );

      const request = new Request('https://app.test/shopify/api/products', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const ctx = { waitUntil: vi.fn() };
      const response = await handleApiRequest(request, env, ctx);

      expect(response.status).toBe(200);
      const data = await response.json();
      expect(data.products).toHaveLength(3);
      expect(data.products[0].seo).toBeDefined();
      expect(data.products[0].score).toBeDefined();
      expect(data.pagination).toBeDefined();
    });

    it('GET /changes returns empty array when no changes', async () => {
      await createSession(TEST_SHOP, { accessToken: TEST_ACCESS_TOKEN }, env);
      const token = await generateTestSessionToken();

      const request = new Request('https://app.test/shopify/api/changes', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const ctx = { waitUntil: vi.fn() };
      const response = await handleApiRequest(request, env, ctx);

      expect(response.status).toBe(200);
      const data = await response.json();
      expect(data.changes).toEqual([]);
    });
  });
});
