/**
 * Tests for AI visibility report.
 */
import { describe, it, expect } from 'vitest';
import { generateAIVisibilityReport } from '../../src/analytics/ai-visibility.mjs';

describe('AI Visibility Report', () => {
  function createMockEnv(data = {}) {
    const store = new Map();
    if (data.products) {
      store.set('shop:test.myshopify.com:extraction-data', JSON.stringify({
        products: data.products,
        pages: data.pages || [],
      }));
    }
    return {
      KV_SHOP_DATA: {
        get: async (key) => store.get(key) || null,
        put: async (key, value) => store.set(key, value),
      },
    };
  }

  it('generates report with all dimensions', async () => {
    const env = createMockEnv({
      products: [
        {
          id: 1,
          title: 'Test Product With Long Title Here',
          metafields_global_title_tag: 'SEO Title Long Enough Now',
          metafields_global_description_tag: 'A meta description that is definitely long enough for the requirements.',
          body_html: '<p>Product body content that is reasonably long for testing purposes here.</p>',
          images: [{ id: 1, alt: 'Alt text' }],
          variants: [{ price: 29.99 }],
          tags: 'seo, test',
          vendor: 'TestVendor',
          product_type: 'Widget',
          handle: 'test-product',
        },
      ],
      pages: [{ title: 'FAQ', body_html: 'Frequently asked questions about our products' }],
    });

    const report = await generateAIVisibilityReport('test.myshopify.com', env);

    expect(report.overallScore).toBeGreaterThanOrEqual(0);
    expect(report.overallScore).toBeLessThanOrEqual(100);
    expect(report.dimensions).toBeDefined();
    expect(report.dimensions.schemaReadiness).toBeDefined();
    expect(report.dimensions.contentDepth).toBeDefined();
    expect(report.dimensions.entityClarity).toBeDefined();
    expect(report.dimensions.answerWorthiness).toBeDefined();
    expect(report.dimensions.technicalSignals).toBeDefined();
    expect(report.recommendations).toBeInstanceOf(Array);
    expect(report.productBreakdown).toBeInstanceOf(Array);
  });

  it('scores schema readiness with FAQ', async () => {
    const env = createMockEnv({
      products: [{
        id: 1, title: 'Long Product Title Here OK',
        metafields_global_description_tag: 'A meta description that is long enough to satisfy the requirements.',
        body_html: '<p>body</p>',
        images: [{ id: 1, alt: 'alt' }],
        variants: [{ price: 10 }],
        tags: '', vendor: 'V', product_type: 'T', handle: 'h',
      }],
      pages: [{ title: 'FAQ', body_html: 'frequently asked questions' }],
    });

    const report = await generateAIVisibilityReport('test.myshopify.com', env);
    expect(report.dimensions.schemaReadiness.hasFAQ).toBe(true);
    expect(report.dimensions.schemaReadiness.score).toBeGreaterThan(0);
  });

  it('handles empty store', async () => {
    const env = createMockEnv({ products: [], pages: [] });
    const report = await generateAIVisibilityReport('test.myshopify.com', env);
    expect(report.overallScore).toBeLessThan(50);
    expect(report.productBreakdown).toHaveLength(0);
  });

  it('generates recommendations for poor scores', async () => {
    const env = createMockEnv({
      products: [{
        id: 1, title: 'X', body_html: '', images: [],
        tags: '', vendor: '', product_type: '', handle: 'x',
      }],
    });

    const report = await generateAIVisibilityReport('test.myshopify.com', env);
    expect(report.recommendations.length).toBeGreaterThan(0);
    expect(report.recommendations[0].priority).toBeDefined();
  });

  it('stores report in KV', async () => {
    const env = createMockEnv({ products: [] });
    await generateAIVisibilityReport('test.myshopify.com', env);
    const stored = await env.KV_SHOP_DATA.get('shop:test.myshopify.com:ai-visibility-report');
    expect(stored).toBeTruthy();
  });
});
