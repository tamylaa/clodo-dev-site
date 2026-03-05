/**
 * Tests for improvement records pipeline.
 */
import { describe, it, expect } from 'vitest';
import {
  buildProductSnapshot,
  buildShopSnapshot,
  diffProduct,
  diffSnapshots,
  getImprovementSummary,
  runImprovementPipeline,
  storeImprovementRecord,
  getImprovementRecords,
  storeSnapshot,
  getPreviousSnapshot,
  getLatestSnapshot,
} from '../../src/improvements/records.mjs';

describe('Improvement Records Pipeline', () => {
  describe('buildProductSnapshot', () => {
    it('extracts SEO-relevant fields from a product', () => {
      const product = {
        id: 123,
        title: 'Test Product With Long Name',
        handle: 'test-product',
        metafields_global_title_tag: 'SEO Title That Is Long Enough',
        metafields_global_description_tag: 'A meta description that is long enough to count as present for SEO purposes.',
        body_html: '<p>Some body content here</p>',
        images: [
          { id: 1, alt: 'Alt text', src: 'img.jpg' },
          { id: 2, alt: '', src: 'img2.jpg' },
        ],
        tags: 'tag1, tag2',
        vendor: 'TestVendor',
        product_type: 'Widget',
        updated_at: '2024-01-01T00:00:00Z',
      };

      const snapshot = buildProductSnapshot(product);

      expect(snapshot.id).toBe(123);
      expect(snapshot.title).toBe('Test Product With Long Name');
      expect(snapshot.handle).toBe('test-product');
      expect(snapshot.seoTitle).toBe('SEO Title That Is Long Enough');
      expect(snapshot.imageCount).toBe(2);
      expect(snapshot.imagesWithAlt).toBe(1);
      expect(snapshot.bodyLength).toBeGreaterThan(0);
    });

    it('handles products with missing data', () => {
      const product = { id: 1 };
      const snapshot = buildProductSnapshot(product);

      expect(snapshot.id).toBe(1);
      expect(snapshot.title).toBe('');
      expect(snapshot.seoTitle).toBe('');
      expect(snapshot.imageCount).toBe(0);
      expect(snapshot.bodyLength).toBe(0);
    });
  });

  describe('buildShopSnapshot', () => {
    it('builds aggregate snapshot from products', () => {
      const products = [
        {
          id: 1,
          title: 'Product One That Is Long Enough',
          handle: 'product-one',
          metafields_global_title_tag: 'SEO Title Long Enough For Counting',
          metafields_global_description_tag: 'Description that is long enough to be counted as present in the system.',
          body_html: '<p>Some body</p>',
          images: [{ id: 1, alt: 'Alt', src: 'img.jpg' }],
          tags: '', vendor: '', product_type: '',
        },
        {
          id: 2,
          title: 'P2',
          handle: 'p2',
          body_html: '',
          images: [],
          tags: '', vendor: '', product_type: '',
        },
      ];

      const snapshot = buildShopSnapshot(products);

      expect(snapshot.productCount).toBe(2);
      expect(snapshot.products).toHaveLength(2);
      expect(snapshot.totals.withTitle).toBe(1);
      expect(snapshot.capturedAt).toBeTruthy();
    });
  });

  describe('diffProduct', () => {
    it('detects SEO title change', () => {
      const before = { id: 1, seoTitle: 'Old Title', seoDescription: 'Same', imagesWithAlt: 1, bodyLength: 100, handle: 'test' };
      const after = { id: 1, seoTitle: 'New Longer SEO Title Here', seoDescription: 'Same', imagesWithAlt: 1, bodyLength: 100, handle: 'test' };

      const diff = diffProduct(before, after);
      expect(diff).not.toBeNull();
      expect(diff.changes).toHaveLength(1);
      expect(diff.changes[0].field).toBe('seoTitle');
      expect(diff.changes[0].improved).toBe(true);
    });

    it('returns null when no changes', () => {
      const snapshot = { id: 1, seoTitle: 'Same', seoDescription: 'Same', imagesWithAlt: 1, bodyLength: 100, handle: 'test' };
      expect(diffProduct(snapshot, snapshot)).toBeNull();
    });

    it('returns null for null inputs', () => {
      expect(diffProduct(null, { id: 1 })).toBeNull();
      expect(diffProduct({ id: 1 }, null)).toBeNull();
    });

    it('detects multiple changes', () => {
      const before = { id: 1, seoTitle: 'Short', seoDescription: 'Short', imagesWithAlt: 0, bodyLength: 50, handle: 'test' };
      const after = { id: 1, seoTitle: 'Long SEO Title That Is Good', seoDescription: 'A much longer description that passes the threshold for SEO', imagesWithAlt: 3, bodyLength: 500, handle: 'test' };

      const diff = diffProduct(before, after);
      expect(diff.changes.length).toBeGreaterThanOrEqual(3);
      expect(diff.improvementCount).toBeGreaterThan(0);
    });
  });

  describe('diffSnapshots', () => {
    it('detects changes between snapshots', () => {
      const before = {
        capturedAt: '2024-01-01',
        products: [
          { id: 1, seoTitle: 'Old', seoDescription: 'Old', imagesWithAlt: 0, bodyLength: 50, handle: 'p1', title: 'P1' },
        ],
      };
      const after = {
        capturedAt: '2024-01-02',
        products: [
          { id: 1, seoTitle: 'New Long SEO Title Here', seoDescription: 'Old', imagesWithAlt: 0, bodyLength: 50, handle: 'p1', title: 'P1' },
        ],
      };

      const result = diffSnapshots(before, after);
      expect(result.summary.productsChanged).toBe(1);
      expect(result.summary.totalImprovements).toBeGreaterThanOrEqual(1);
    });

    it('detects new and removed products', () => {
      const before = {
        products: [
          { id: 1, seoTitle: 'A', seoDescription: 'A', imagesWithAlt: 0, bodyLength: 0, handle: 'a', title: 'A' },
        ],
      };
      const after = {
        products: [
          { id: 2, seoTitle: 'B', seoDescription: 'B', imagesWithAlt: 0, bodyLength: 0, handle: 'b', title: 'B' },
        ],
      };

      const result = diffSnapshots(before, after);
      expect(result.summary.newProducts).toBe(1);
      expect(result.summary.removedProducts).toBe(1);
    });

    it('handles null previous snapshot', () => {
      const result = diffSnapshots(null, { products: [{ id: 1 }] });
      expect(result.newProducts).toHaveLength(1);
    });
  });

  describe('KV storage operations', () => {
    function createMockEnv() {
      const store = new Map();
      return {
        KV_SHOP_DATA: {
          get: async (key) => store.get(key) || null,
          put: async (key, value) => store.set(key, value),
        },
      };
    }

    it('stores and retrieves improvement records', async () => {
      const env = createMockEnv();
      const record = { summary: { totalImprovements: 3 } };
      await storeImprovementRecord('test.myshopify.com', record, env);

      const records = await getImprovementRecords('test.myshopify.com', env);
      expect(records).toHaveLength(1);
      expect(records[0].summary.totalImprovements).toBe(3);
    });

    it('stores and retrieves snapshots', async () => {
      const env = createMockEnv();
      const snapshot = { capturedAt: '2024-01-01', products: [] };
      await storeSnapshot('test.myshopify.com', snapshot, env);

      const latest = await getLatestSnapshot('test.myshopify.com', env);
      expect(latest.capturedAt).toBe('2024-01-01');
    });

    it('rotates snapshots (latest → previous)', async () => {
      const env = createMockEnv();

      await storeSnapshot('test.myshopify.com', { capturedAt: 'day1', products: [] }, env);
      await storeSnapshot('test.myshopify.com', { capturedAt: 'day2', products: [] }, env);

      const latest = await getLatestSnapshot('test.myshopify.com', env);
      const previous = await getPreviousSnapshot('test.myshopify.com', env);

      expect(latest.capturedAt).toBe('day2');
      expect(previous.capturedAt).toBe('day1');
    });

    it('runImprovementPipeline handles first run', async () => {
      const env = createMockEnv();
      const products = [{ id: 1, title: 'P', handle: 'p', body_html: '', images: [], tags: '', vendor: '', product_type: '' }];

      const result = await runImprovementPipeline('test.myshopify.com', products, env);
      expect(result.firstRun).toBe(true);
    });

    it('getImprovementSummary returns stats', async () => {
      const env = createMockEnv();
      const summary = await getImprovementSummary('test.myshopify.com', env);
      expect(summary.totalImprovements).toBe(0);
      expect(summary.recordCount).toBe(0);
    });
  });
});
