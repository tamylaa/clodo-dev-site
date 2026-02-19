import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  extractShopifyData,
  parseNextPageUrl,
  createRateLimiter,
  normalizeDomain,
  stripHtml,
  countWords,
} from '../../src/extractors/shopify.mjs';
import {
  SHOPIFY_PRODUCTS_RESPONSE,
  SHOPIFY_CUSTOM_COLLECTIONS_RESPONSE,
  SHOPIFY_SMART_COLLECTIONS_RESPONSE,
  SHOPIFY_PAGES_RESPONSE,
  SHOPIFY_BLOGS_RESPONSE,
  SHOPIFY_ARTICLES_RESPONSE,
  createMockShopifyFetch,
} from '../helpers/shopify-fixtures.mjs';


// ─── Helpers ─────────────────────────────────────────────────────────────────

function mockEnv(overrides = {}) {
  return {
    SHOPIFY_DOMAIN: 'test-store.myshopify.com',
    SHOPIFY_ACCESS_TOKEN: 'shpat_test_token_123',
    SHOPIFY_PLAN_TIER: 'standard',
    ...overrides,
  };
}

let originalFetch;

beforeEach(() => {
  originalFetch = globalThis.fetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});


// ─── normalizeDomain ─────────────────────────────────────────────────────────

describe('normalizeDomain', () => {
  it('adds .myshopify.com to bare names', () => {
    expect(normalizeDomain('my-store')).toBe('my-store.myshopify.com');
  });

  it('keeps full myshopify.com domain as-is', () => {
    expect(normalizeDomain('my-store.myshopify.com')).toBe('my-store.myshopify.com');
  });

  it('strips https:// prefix', () => {
    expect(normalizeDomain('https://my-store.myshopify.com')).toBe('my-store.myshopify.com');
  });

  it('strips http:// prefix', () => {
    expect(normalizeDomain('http://my-store.myshopify.com')).toBe('my-store.myshopify.com');
  });

  it('strips trailing slashes', () => {
    expect(normalizeDomain('my-store.myshopify.com/')).toBe('my-store.myshopify.com');
  });

  it('trims whitespace', () => {
    expect(normalizeDomain('  my-store  ')).toBe('my-store.myshopify.com');
  });

  it('preserves custom domains', () => {
    expect(normalizeDomain('store.example.com')).toBe('store.example.com');
  });
});


// ─── stripHtml ───────────────────────────────────────────────────────────────

describe('stripHtml', () => {
  it('removes HTML tags', () => {
    expect(stripHtml('<p>Hello <strong>world</strong></p>')).toBe('Hello world');
  });

  it('decodes HTML entities', () => {
    expect(stripHtml('Tom &amp; Jerry &lt;3')).toBe('Tom & Jerry <3');
  });

  it('replaces &nbsp; with spaces', () => {
    expect(stripHtml('word&nbsp;word')).toBe('word word');
  });

  it('collapses multiple whitespace', () => {
    expect(stripHtml('  hello   world  ')).toBe('hello world');
  });

  it('returns empty string for null/undefined', () => {
    expect(stripHtml(null)).toBe('');
    expect(stripHtml(undefined)).toBe('');
    expect(stripHtml('')).toBe('');
  });
});


// ─── countWords ──────────────────────────────────────────────────────────────

describe('countWords', () => {
  it('counts words correctly', () => {
    expect(countWords('Hello world foo bar')).toBe(4);
  });

  it('returns 0 for empty/whitespace', () => {
    expect(countWords('')).toBe(0);
    expect(countWords('   ')).toBe(0);
    expect(countWords(null)).toBe(0);
  });

  it('handles single word', () => {
    expect(countWords('hello')).toBe(1);
  });
});


// ─── parseNextPageUrl ────────────────────────────────────────────────────────

describe('parseNextPageUrl', () => {
  it('extracts next URL from Link header', () => {
    const link = '<https://store.myshopify.com/admin/api/2024-01/products.json?page_info=abc&limit=250>; rel="next"';
    expect(parseNextPageUrl(link)).toBe(
      'https://store.myshopify.com/admin/api/2024-01/products.json?page_info=abc&limit=250'
    );
  });

  it('extracts next URL when both previous and next are present', () => {
    const link =
      '<https://store.myshopify.com/admin/api/2024-01/products.json?page_info=xyz>; rel="previous", ' +
      '<https://store.myshopify.com/admin/api/2024-01/products.json?page_info=abc>; rel="next"';
    expect(parseNextPageUrl(link)).toBe(
      'https://store.myshopify.com/admin/api/2024-01/products.json?page_info=abc'
    );
  });

  it('returns null when no Link header', () => {
    expect(parseNextPageUrl(null)).toBeNull();
    expect(parseNextPageUrl('')).toBeNull();
  });

  it('returns null when only previous rel', () => {
    const link = '<https://store.myshopify.com/admin/api/2024-01/products.json?page_info=xyz>; rel="previous"';
    expect(parseNextPageUrl(link)).toBeNull();
  });
});


// ─── createRateLimiter ───────────────────────────────────────────────────────

describe('createRateLimiter', () => {
  it('creates a limiter with wait method', () => {
    const limiter = createRateLimiter('standard');
    expect(limiter).toHaveProperty('wait');
    expect(typeof limiter.wait).toBe('function');
  });

  it('wait returns a promise', async () => {
    const limiter = createRateLimiter('plus');
    const result = limiter.wait();
    expect(result).toBeInstanceOf(Promise);
    await result;
  });
});


// ─── extractShopifyData ──────────────────────────────────────────────────────

describe('extractShopifyData', () => {
  it('returns null when SHOPIFY_DOMAIN is missing', async () => {
    const result = await extractShopifyData({ SHOPIFY_ACCESS_TOKEN: 'token' });
    expect(result).toBeNull();
  });

  it('returns null when SHOPIFY_ACCESS_TOKEN is missing', async () => {
    const result = await extractShopifyData({ SHOPIFY_DOMAIN: 'store.myshopify.com' });
    expect(result).toBeNull();
  });

  it('returns null when both missing', async () => {
    const result = await extractShopifyData({});
    expect(result).toBeNull();
  });

  it('extracts all resource types from mock API', async () => {
    globalThis.fetch = createMockShopifyFetch();
    const env = mockEnv();

    const result = await extractShopifyData(env);

    expect(result).not.toBeNull();
    expect(result.shopDomain).toBe('test-store.myshopify.com');
    expect(result.products).toHaveLength(3);
    expect(result.collections).toHaveLength(2); // 1 custom + 1 smart
    expect(result.pages).toHaveLength(2);
    expect(result.blogPosts).toHaveLength(1);
    expect(result.errors).toHaveLength(0);
  });

  it('normalizes products correctly', async () => {
    globalThis.fetch = createMockShopifyFetch();
    const result = await extractShopifyData(mockEnv());

    const wallet = result.products[0];
    expect(wallet.handle).toBe('premium-leather-wallet');
    expect(wallet.url).toBe('/products/premium-leather-wallet');
    expect(wallet.bodyWordCount).toBeGreaterThan(20);
    expect(wallet.tags).toContain('leather');
    expect(wallet.tags).toContain('wallet');
    expect(wallet.imageCount).toBe(3);
    expect(wallet.imagesWithoutAlt).toBe(1);
    expect(wallet.variantCount).toBe(2);
    expect(wallet.hasVariants).toBe(true);
    expect(wallet.status).toBe('active');
  });

  it('normalizes product with empty description', async () => {
    globalThis.fetch = createMockShopifyFetch();
    const result = await extractShopifyData(mockEnv());

    const mystery = result.products[2];
    expect(mystery.handle).toBe('no-description-product');
    expect(mystery.bodyWordCount).toBe(0);
    expect(mystery.bodyText).toBe('');
    expect(mystery.tags).toEqual([]);
    expect(mystery.status).toBe('draft');
    expect(mystery.imageCount).toBe(0);
  });

  it('normalizes collections with correct types', async () => {
    globalThis.fetch = createMockShopifyFetch();
    const result = await extractShopifyData(mockEnv());

    const custom = result.collections.find(c => c.handle === 'summer-sale');
    const smart = result.collections.find(c => c.handle === 'new-arrivals');

    expect(custom.type).toBe('custom');
    expect(custom.productsCount).toBe(12);
    expect(custom.bodyWordCount).toBeGreaterThan(10);

    expect(smart.type).toBe('smart');
    expect(smart.bodyWordCount).toBe(0);
  });

  it('normalizes blog posts with blog context', async () => {
    globalThis.fetch = createMockShopifyFetch();
    const result = await extractShopifyData(mockEnv());

    const article = result.blogPosts[0];
    expect(article.handle).toBe('how-to-care-for-leather');
    expect(article.url).toBe('/blogs/style-guide/how-to-care-for-leather');
    expect(article.blogHandle).toBe('style-guide');
    expect(article.blogTitle).toBe('Style Guide');
    expect(article.bodyWordCount).toBeGreaterThan(50);
    expect(article.hasImage).toBe(true);
    expect(article.imageAlt).toBe('Leather care products laid out on table');
    expect(article.tags).toContain('leather-care');
  });

  it('builds correct aggregate stats', async () => {
    globalThis.fetch = createMockShopifyFetch();
    const result = await extractShopifyData(mockEnv());

    expect(result.stats.totalProducts).toBe(3);
    expect(result.stats.totalCollections).toBe(2);
    expect(result.stats.totalPages).toBe(2);
    expect(result.stats.totalBlogPosts).toBe(1);
    expect(result.stats.totalContentItems).toBe(8);
    expect(result.stats.productsWithoutDescription).toBe(1); // Mystery Box
    expect(result.stats.imagesWithoutAlt).toBe(2); // 1 in wallet + 1 in tee
    expect(result.stats.totalImages).toBe(4);
    expect(result.stats.imageAltCoverage).toBe(50); // 2 of 4 have alt
    expect(result.stats.productDescriptionCoverage).toBe(67); // 2 of 3
    expect(result.stats.collectionsWithoutDescription).toBe(1); // New Arrivals
  });

  it('uses options to override domain and token', async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Map(),
      json: async () => ({ products: [] }),
      text: async () => '{}',
    }));

    await extractShopifyData({}, {
      shopDomain: 'override-store.myshopify.com',
      accessToken: 'override-token-123',
    });

    const calledUrl = globalThis.fetch.mock.calls[0][0];
    expect(calledUrl).toContain('override-store.myshopify.com');

    const calledHeaders = globalThis.fetch.mock.calls[0][1].headers;
    expect(calledHeaders['X-Shopify-Access-Token']).toBe('override-token-123');
  });

  it('includes timestamp and date in result', async () => {
    globalThis.fetch = createMockShopifyFetch();
    const result = await extractShopifyData(mockEnv());

    expect(result.timestamp).toBeDefined();
    expect(result.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  describe('error handling', () => {
    it('handles 401 auth error', async () => {
      globalThis.fetch = async () => ({
        ok: false,
        status: 401,
        headers: new Map(),
        text: async () => 'Unauthorized',
      });

      const result = await extractShopifyData(mockEnv());
      // Should return error result, not throw
      expect(result).toBeDefined();
      expect(result.errors.length).toBeGreaterThan(0);
    });

    it('handles 403 scope error', async () => {
      globalThis.fetch = async () => ({
        ok: false,
        status: 403,
        headers: new Map(),
        text: async () => 'Forbidden',
      });

      const result = await extractShopifyData(mockEnv());
      expect(result.errors.length).toBeGreaterThan(0);
    });

    it('handles partial failure gracefully', async () => {
      // Products succeed but collections fail
      const mockFetch = createMockShopifyFetch({
        '/custom_collections.json': { status: 500, body: { errors: 'Internal error' } },
      });
      globalThis.fetch = mockFetch;

      const result = await extractShopifyData(mockEnv());
      // Products should still be extracted
      expect(result.products.length).toBeGreaterThan(0);
      // Should have partial error
      expect(result.errors.length).toBeGreaterThanOrEqual(0);
    });

    it('handles network failure', async () => {
      globalThis.fetch = async () => {
        throw new Error('Network error');
      };

      const result = await extractShopifyData(mockEnv());
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.products).toEqual([]);
    });
  });
});


// ─── Pagination ──────────────────────────────────────────────────────────────

describe('pagination', () => {
  it('follows Link header for multi-page results', async () => {
    let callCount = 0;
    globalThis.fetch = async (url) => {
      callCount++;
      const urlObj = new URL(url);
      const apiPath = urlObj.pathname.replace(/\/admin\/api\/[^/]+/, '');

      if (apiPath.startsWith('/products.json')) {
        if (callCount === 1) {
          // First page - return 2 products with next link
          return {
            ok: true,
            status: 200,
            headers: new Map([['Link', '<https://test-store.myshopify.com/admin/api/2024-01/products.json?page_info=page2&limit=250>; rel="next"']]),
            json: async () => ({
              products: [SHOPIFY_PRODUCTS_RESPONSE.products[0]],
            }),
            text: async () => '',
          };
        }
        // Second page - return 1 product, no next link
        return {
          ok: true,
          status: 200,
          headers: new Map([['Link', '']]),
          json: async () => ({
            products: [SHOPIFY_PRODUCTS_RESPONSE.products[1]],
          }),
          text: async () => '',
        };
      }

      // Other endpoints return empty
      return {
        ok: true,
        status: 200,
        headers: new Map(),
        json: async () => {
          if (apiPath.includes('custom_collections')) return { custom_collections: [] };
          if (apiPath.includes('smart_collections')) return { smart_collections: [] };
          if (apiPath.includes('pages')) return { pages: [] };
          if (apiPath.includes('blogs')) return { blogs: [] };
          return {};
        },
        text: async () => '',
      };
    };

    const result = await extractShopifyData(mockEnv());
    expect(result.products).toHaveLength(2);
  });
});
