/**
 * Tests for the Predictive Templates Generator (WS6).
 * src/improvements/template-generator.mjs
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  generateTemplates,
  evaluateContent,
  getChecklist,
  computeBenchmarks,
  buildTemplates,
  MIN_RECORDS_FOR_TEMPLATES,
  TEMPLATE_UPDATE_INTERVAL_MS,
} from '../../src/improvements/template-generator.mjs';

/* ─── Fixtures ────────────────────────────────────────────── */

function createMockKV() {
  const store = new Map();
  return {
    async get(key) { return store.get(key) || null; },
    async put(key, value, opts) { store.set(key, value); },
    async delete(key) { store.delete(key); },
    async list({ prefix } = {}) {
      const keys = [];
      for (const [key] of store) {
        if (!prefix || key.startsWith(prefix)) keys.push({ name: key });
      }
      return { keys };
    },
    _store: store,
  };
}

function mockShopifyData(numProducts = 10) {
  return {
    products: Array.from({ length: numProducts }, (_, i) => ({
      id: i + 1,
      title: `Product ${i + 1}`,
      handle: `product-${i + 1}`,
      body_html: `<p>${'This is a great product with detailed description. '.repeat(10)}</p>`,
      metafields_global_title_tag: i < 7 ? `Best Product ${i + 1} - Great Value` : '',
      metafields_global_description_tag: i < 6 ? `Find the best deals on Product ${i + 1}. High quality, free shipping. Shop now for great prices.` : '',
      images: [
        { id: 1, alt: i < 5 ? 'Product front view' : '' },
        { id: 2, alt: i < 5 ? 'Product side view' : '' },
      ],
    })),
    pages: [
      {
        title: 'About Us',
        handle: 'about-us',
        content: '<p>We are a great company with years of experience.</p>',
        metafields_global_title_tag: 'About Our Company',
        metafields_global_description_tag: 'Learn about our company, our mission, and our team.',
      },
    ],
    collections: [
      {
        title: 'Best Sellers',
        handle: 'best-sellers',
        body_html: '<p>Our best selling products.</p>',
        metafields_global_title_tag: 'Best Sellers Collection',
        metafields_global_description_tag: 'Shop our best selling products at great prices.',
      },
    ],
  };
}

function mockImpactSummaries(count = 10) {
  const summaries = [];
  for (let i = 0; i < count; i++) {
    summaries.push({
      recordId: `impr-${i}`,
      entityType: i % 3 === 0 ? 'product' : i % 3 === 1 ? 'page' : 'collection',
      changeType: 'update',
      severity: i % 2 === 0 ? 'high' : 'medium',
      modifications: i % 2 === 0 ? ['title', 'content'] : ['title'],
      verdict: i < 7 ? 'positive' : i < 9 ? 'negative' : 'inconclusive',
      finalImpact: {
        success: i < 7,
        confidence: 0.8,
        daysAfter: 14,
        baseline: { clicks: 10, impressions: 100 },
        current: { clicks: i < 7 ? 15 : 8, impressions: i < 7 ? 130 : 90 },
        deltas: { clicks: i < 7 ? 5 : -2, impressions: i < 7 ? 30 : -10 },
      },
    });
  }
  return summaries;
}

/* ─── Tests ───────────────────────────────────────────────── */

describe('Template Generator', () => {
  describe('Constants', () => {
    it('requires minimum 5 records', () => {
      expect(MIN_RECORDS_FOR_TEMPLATES).toBe(5);
    });

    it('updates weekly', () => {
      expect(TEMPLATE_UPDATE_INTERVAL_MS).toBe(7 * 24 * 3600 * 1000);
    });
  });

  describe('computeBenchmarks', () => {
    it('computes benchmarks from shopify data', () => {
      const data = mockShopifyData();
      const benchmarks = computeBenchmarks(data);

      expect(benchmarks).toHaveProperty('product');
      expect(benchmarks).toHaveProperty('page');
      expect(benchmarks).toHaveProperty('collection');
    });

    it('returns product benchmarks with expected fields', () => {
      const data = mockShopifyData();
      const b = computeBenchmarks(data);

      expect(b.product).toHaveProperty('titleLength');
      expect(b.product).toHaveProperty('descriptionLength');
      expect(b.product).toHaveProperty('bodyWordCount');
      expect(b.product).toHaveProperty('imageCount');
      expect(b.product).toHaveProperty('sampleSize');
      expect(b.product).toHaveProperty('totalItems');
    });

    it('handles empty products gracefully', () => {
      const b = computeBenchmarks({ products: [], pages: [], collections: [] });
      expect(b.product).toBeNull();
      expect(b.page).toBeNull();
      expect(b.collection).toBeNull();
    });

    it('uses top performers for benchmarks', () => {
      const data = mockShopifyData(20);
      const b = computeBenchmarks(data);
      // Top 20% of 20 = 4 products, min 3
      expect(b.product.sampleSize).toBeGreaterThanOrEqual(3);
      expect(b.product.totalItems).toBe(20);
    });
  });

  describe('buildTemplates', () => {
    it('generates templates from patterns and benchmarks', () => {
      const patternsResult = {
        patterns: [
          {
            type: 'modification-field',
            field: 'title',
            successRate: 75,
            confidence: 0.8,
            sampleSize: 8,
            description: 'Title changes have 75% success rate',
            avgImpact: { positionGain: 2, clicksGain: 5, ctrGain: 0.3 },
          },
        ],
        topInsight: 'Focus on title optimization',
        stats: { totalRecords: 10, withVerdict: 9, positiveCount: 7, negativeCount: 2 },
      };
      const benchmarks = computeBenchmarks(mockShopifyData());
      const summaries = mockImpactSummaries();

      const templates = buildTemplates(patternsResult, benchmarks, summaries);

      expect(templates.length).toBeGreaterThan(0);
      expect(templates[0]).toHaveProperty('entityType');
      expect(templates[0]).toHaveProperty('items');
      expect(templates[0]).toHaveProperty('insights');
      expect(templates[0]).toHaveProperty('benchmarks');
      expect(templates[0]).toHaveProperty('confidence');
    });

    it('generates checklist items for product type', () => {
      const patternsResult = { patterns: [], topInsight: null, stats: {} };
      const benchmarks = computeBenchmarks(mockShopifyData());
      const summaries = mockImpactSummaries();

      const templates = buildTemplates(patternsResult, benchmarks, summaries);
      const product = templates.find(t => t.entityType === 'product');

      expect(product).toBeDefined();
      expect(product.items.length).toBeGreaterThanOrEqual(5); // standard items

      const itemIds = product.items.map(i => i.id);
      expect(itemIds).toContain('seo-title');
      expect(itemIds).toContain('meta-description');
      expect(itemIds).toContain('content-length');
      expect(itemIds).toContain('image-alt');
      expect(itemIds).toContain('url-handle');
    });

    it('includes pattern-driven items when success rate is high', () => {
      const patternsResult = {
        patterns: [
          { type: 'modification-field', field: 'title', successRate: 80, confidence: 0.9, sampleSize: 10, description: 'Title changes', avgImpact: null },
        ],
        topInsight: null,
        stats: {},
      };
      const benchmarks = computeBenchmarks(mockShopifyData());
      const summaries = mockImpactSummaries();

      const templates = buildTemplates(patternsResult, benchmarks, summaries);
      const product = templates.find(t => t.entityType === 'product');
      const patternItem = product.items.find(i => i.id === 'pattern-title');

      expect(patternItem).toBeDefined();
      expect(patternItem.source).toBe('pattern');
      expect(patternItem.patternData.successRate).toBe(80);
    });
  });

  describe('evaluateContent', () => {
    it('evaluates a well-optimized product', () => {
      const template = {
        entityType: 'product',
        items: [
          { id: 'seo-title', check: 'titleLength', threshold: { min: 30 }, label: 'SEO Title' },
          { id: 'meta-description', check: 'descriptionLength', threshold: { min: 80 }, label: 'Meta Description' },
          { id: 'image-alt', check: 'imageAltsComplete', threshold: null, label: 'Image Alt Text' },
        ],
      };

      const content = {
        seoTitle: 'Great Product - Best Value Online Store',
        seoDescription: 'Shop the best products with free shipping and great prices. Buy now and get amazing deals on all our products.',
        images: [{ id: 1, alt: 'Front view' }, { id: 2, alt: 'Side view' }],
      };

      const result = evaluateContent(template, content);

      expect(result.score).toBe(100);
      expect(result.items.every(i => i.met)).toBe(true);
      expect(result.summary).toContain('All checklist items met');
    });

    it('identifies missing items', () => {
      const template = {
        entityType: 'product',
        items: [
          { id: 'seo-title', check: 'titleLength', threshold: { min: 30 }, label: 'SEO Title' },
          { id: 'meta-description', check: 'descriptionLength', threshold: { min: 80 }, label: 'Meta Description' },
        ],
      };

      const content = {
        seoTitle: 'Short',
        seoDescription: '',
      };

      const result = evaluateContent(template, content);

      expect(result.score).toBe(0);
      expect(result.items[0].met).toBe(false);
      expect(result.items[1].met).toBe(false);
      expect(result.summary).toContain('2 of 2');
    });

    it('returns 0 score for empty template', () => {
      const result = evaluateContent({ items: [] }, {});
      expect(result.score).toBe(0);
      expect(result.items).toHaveLength(0);
    });

    it('returns 0 for null template', () => {
      const result = evaluateContent(null, {});
      expect(result.score).toBe(0);
    });

    it('includes evidence in evaluated items', () => {
      const template = {
        entityType: 'product',
        items: [
          { id: 'seo-title', check: 'titleLength', threshold: { min: 30 }, label: 'SEO Title' },
        ],
      };
      const content = { seoTitle: 'My Great Product Title' };

      const result = evaluateContent(template, content);
      expect(result.items[0].evidence).toContain('characters');
    });
  });

  describe('evaluateContent — specific checks', () => {
    function evalCheck(check, threshold, content) {
      const template = { items: [{ id: 'test', check, threshold, label: 'Test' }] };
      return evaluateContent(template, content).items[0].met;
    }

    it('imageAltsComplete — passes when no images', () => {
      expect(evalCheck('imageAltsComplete', null, { images: [] })).toBe(true);
    });

    it('imageAltsComplete — fails with missing alts', () => {
      expect(evalCheck('imageAltsComplete', null, { images: [{ alt: '' }] })).toBe(false);
    });

    it('handleOptimized — passes with good handle', () => {
      expect(evalCheck('handleOptimized', { minLength: 3 }, { handle: 'my-product' })).toBe(true);
    });

    it('handleOptimized — fails with short handle', () => {
      expect(evalCheck('handleOptimized', { minLength: 3 }, { handle: 'ab' })).toBe(false);
    });

    it('bodyWordCount — counts words after stripping HTML', () => {
      const html = '<p>This is a test with several words in the body content area for testing purposes.</p>';
      expect(evalCheck('bodyWordCount', { min: 5 }, { body_html: html })).toBe(true);
    });

    it('imageCount — checks minimum images', () => {
      expect(evalCheck('imageCount', { min: 3 }, { images: [1, 2, 3] })).toBe(true);
      expect(evalCheck('imageCount', { min: 3 }, { images: [1] })).toBe(false);
    });
  });

  describe('getChecklist', () => {
    it('returns null template when no cache exists', async () => {
      const env = { KV_SHOP_DATA: createMockKV() };
      const result = await getChecklist(env, 'test.myshopify.com', 'product');
      expect(result.template).toBeNull();
      expect(result.evaluation).toBeNull();
    });

    it('returns template from cache', async () => {
      const env = { KV_SHOP_DATA: createMockKV() };
      const cached = {
        templates: [
          { entityType: 'product', label: 'Product', items: [{ id: 'seo-title', check: 'titleLength', threshold: { min: 30 }, label: 'SEO Title' }] },
        ],
        generatedAt: new Date().toISOString(),
      };
      await env.KV_SHOP_DATA.put('templates:test.myshopify.com', JSON.stringify(cached));

      const result = await getChecklist(env, 'test.myshopify.com', 'product');
      expect(result.template).toBeDefined();
      expect(result.template.entityType).toBe('product');
    });

    it('evaluates content when provided', async () => {
      const env = { KV_SHOP_DATA: createMockKV() };
      const cached = {
        templates: [
          { entityType: 'product', label: 'Product', items: [{ id: 'seo-title', check: 'titleLength', threshold: { min: 30 }, label: 'SEO Title' }] },
        ],
        generatedAt: new Date().toISOString(),
      };
      await env.KV_SHOP_DATA.put('templates:test.myshopify.com', JSON.stringify(cached));

      const content = { seoTitle: 'A Great Product With a Long Title for SEO' };
      const result = await getChecklist(env, 'test.myshopify.com', 'product', content);

      expect(result.evaluation).toBeDefined();
      expect(result.evaluation.score).toBe(100);
    });

    it('returns null for non-existent entity type', async () => {
      const env = { KV_SHOP_DATA: createMockKV() };
      const cached = {
        templates: [
          { entityType: 'product', label: 'Product', items: [] },
        ],
        generatedAt: new Date().toISOString(),
      };
      await env.KV_SHOP_DATA.put('templates:test.myshopify.com', JSON.stringify(cached));

      const result = await getChecklist(env, 'test.myshopify.com', 'blog_post');
      expect(result.template).toBeNull();
    });
  });

  describe('generateTemplates', () => {
    it('returns not-ready when insufficient records', async () => {
      const env = {
        KV_SHOP_DATA: createMockKV(),
        KV_HISTORY: createMockKV(),
      };

      // loadImpactSummaries will find nothing — the function relies on KV_HISTORY
      const result = await generateTemplates(env, { shopifyData: mockShopifyData() });

      expect(result).toBeDefined();
      expect(result.stats.ready).toBe(false);
      expect(result.templates).toHaveLength(0);
    });
  });
});
