import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  captureSnapshot,
  getSnapshot,
  getLatestSnapshot,
  getPreviousSnapshot,
  buildSnapshot,
  computeContentHash,
} from '../../src/storage/shopify-snapshots.mjs';
import { diffSnapshots } from '../../src/analysis/content-differ.mjs';
import { buildMockShopifyExtraction } from '../helpers/shopify-fixtures.mjs';


// ─── Helpers ─────────────────────────────────────────────────────────────────

function createMockR2() {
  const store = new Map();
  return {
    async put(key, value, opts) {
      store.set(key, { body: value, metadata: opts });
    },
    async get(key) {
      const obj = store.get(key);
      if (!obj) return null;
      return { text: async () => obj.body };
    },
    __store: store,
  };
}

function createMockKV() {
  const store = new Map();
  return {
    async get(key) { return store.get(key) ?? null; },
    async put(key, value) { store.set(key, value); },
    async delete(key) { store.delete(key); },
  };
}

function mockEnv() {
  return {
    R2_ANALYTICS: createMockR2(),
    KV_ANALYTICS: createMockKV(),
  };
}


// ─── computeContentHash ─────────────────────────────────────────────────────

describe('computeContentHash', () => {
  it('returns "0" for empty/null input', () => {
    expect(computeContentHash('')).toBe('0');
    expect(computeContentHash(null)).toBe('0');
    expect(computeContentHash(undefined)).toBe('0');
  });

  it('returns consistent hash for same content', () => {
    const h1 = computeContentHash('<p>Hello world</p>');
    const h2 = computeContentHash('<p>Hello world</p>');
    expect(h1).toBe(h2);
  });

  it('ignores whitespace differences (normalization)', () => {
    const h1 = computeContentHash('<p>Hello   world</p>');
    const h2 = computeContentHash('<p>Hello world</p>');
    expect(h1).toBe(h2);
  });

  it('is case-insensitive', () => {
    const h1 = computeContentHash('Hello World');
    const h2 = computeContentHash('hello world');
    expect(h1).toBe(h2);
  });

  it('produces different hashes for different content', () => {
    const h1 = computeContentHash('Product A description');
    const h2 = computeContentHash('Product B description');
    expect(h1).not.toBe(h2);
  });

  it('returns a hex string', () => {
    const hash = computeContentHash('test content');
    expect(hash).toMatch(/^[0-9a-f]+$/);
  });
});


// ─── buildSnapshot ──────────────────────────────────────────────────────────

describe('buildSnapshot', () => {
  it('builds snapshot from extraction data', () => {
    const extraction = buildMockShopifyExtraction();
    // Override dynamic fields for testing
    extraction.products[0].bodyText = 'test text';
    extraction.pages[0].bodyText = 'test about text';
    extraction.blogPosts[0].bodyText = 'test blog text';

    const snapshot = buildSnapshot(extraction, '2024-12-10');

    expect(snapshot.date).toBe('2024-12-10');
    expect(snapshot.capturedAt).toBeDefined();
    expect(snapshot.shopDomain).toBe('test-store.myshopify.com');
    expect(snapshot.items).toBeInstanceOf(Array);
    expect(snapshot.stats).toBeDefined();
  });

  it('includes all content types in items', () => {
    const extraction = buildMockShopifyExtraction();
    extraction.products[0].bodyText = 'text';
    extraction.pages[0].bodyText = 'text';
    extraction.blogPosts[0].bodyText = 'text';

    const snapshot = buildSnapshot(extraction, '2024-12-10');

    const types = new Set(snapshot.items.map(i => i.type));
    expect(types.has('product')).toBe(true);
    expect(types.has('collection')).toBe(true);
    expect(types.has('page')).toBe(true);
    expect(types.has('article')).toBe(true);
  });

  it('computes content hashes for each item', () => {
    const extraction = buildMockShopifyExtraction();
    extraction.products[0].bodyText = 'text';
    extraction.pages[0].bodyText = 'text';
    extraction.blogPosts[0].bodyText = 'text';

    const snapshot = buildSnapshot(extraction, '2024-12-10');

    for (const item of snapshot.items) {
      expect(item.contentHash).toBeDefined();
      expect(typeof item.contentHash).toBe('string');
    }
  });

  it('includes product-specific fields', () => {
    const extraction = buildMockShopifyExtraction();
    const snapshot = buildSnapshot(extraction, '2024-12-10');

    const product = snapshot.items.find(i => i.type === 'product' && i.handle === 'premium-leather-wallet');
    expect(product.imageCount).toBe(3);
    expect(product.imagesWithoutAlt).toBe(1);
    expect(product.variantCount).toBe(2);
    expect(product.status).toBe('active');
    expect(product.tags).toContain('leather');
  });

  it('includes collection-specific fields', () => {
    const extraction = buildMockShopifyExtraction();
    const snapshot = buildSnapshot(extraction, '2024-12-10');

    const collection = snapshot.items.find(i => i.type === 'collection' && i.handle === 'summer-sale');
    expect(collection.productsCount).toBe(12);
    expect(collection.collectionType).toBe('custom');
  });

  it('includes article-specific fields', () => {
    const extraction = buildMockShopifyExtraction();
    extraction.blogPosts[0].bodyText = 'text';
    const snapshot = buildSnapshot(extraction, '2024-12-10');

    const article = snapshot.items.find(i => i.type === 'article');
    expect(article.hasImage).toBe(true);
    expect(article.imageAlt).toBe('Leather care products laid out on table');
    expect(article.blogHandle).toBe('style-guide');
  });
});


// ─── captureSnapshot ─────────────────────────────────────────────────────────

describe('captureSnapshot', () => {
  it('stores snapshot to R2 and returns metadata', async () => {
    const env = mockEnv();
    const extraction = buildMockShopifyExtraction();
    extraction.products[0].bodyText = 'text';
    extraction.pages[0].bodyText = 'text';
    extraction.blogPosts[0].bodyText = 'text';

    const meta = await captureSnapshot(extraction, env, { date: '2024-12-10' });

    expect(meta).not.toBeNull();
    expect(meta.date).toBe('2024-12-10');
    expect(meta.r2Key).toBe('shopify/snapshots/2024-12-10.json');
    expect(meta.itemCount).toBeGreaterThan(0);

    // Verify stored in R2
    const stored = await env.R2_ANALYTICS.get('shopify/snapshots/2024-12-10.json');
    expect(stored).not.toBeNull();
  });

  it('updates latest-snapshot-date in KV', async () => {
    const env = mockEnv();
    const extraction = buildMockShopifyExtraction();
    extraction.products[0].bodyText = 'text';
    extraction.pages[0].bodyText = 'text';
    extraction.blogPosts[0].bodyText = 'text';

    await captureSnapshot(extraction, env, { date: '2024-12-10' });

    const latestDate = await env.KV_ANALYTICS.get('shopify:latest-snapshot-date');
    expect(latestDate).toBe('2024-12-10');
  });

  it('returns null for empty/error extraction data', async () => {
    const result = await captureSnapshot(null, mockEnv());
    expect(result).toBeNull();
  });

  it('warns but doesn\'t fail when R2 is unavailable', async () => {
    const env = { KV_ANALYTICS: createMockKV() };
    const extraction = buildMockShopifyExtraction();
    extraction.products[0].bodyText = 'text';
    extraction.pages[0].bodyText = 'text';
    extraction.blogPosts[0].bodyText = 'text';

    const meta = await captureSnapshot(extraction, env, { date: '2024-12-10' });
    // Should still return metadata even without R2 storage
    expect(meta).not.toBeNull();
  });
});


// ─── getSnapshot / getLatestSnapshot / getPreviousSnapshot ───────────────────

describe('snapshot retrieval', () => {
  it('retrieves snapshot by date', async () => {
    const env = mockEnv();
    const extraction = buildMockShopifyExtraction();
    extraction.products[0].bodyText = 'text';
    extraction.pages[0].bodyText = 'text';
    extraction.blogPosts[0].bodyText = 'text';
    await captureSnapshot(extraction, env, { date: '2024-12-10' });

    const snapshot = await getSnapshot('2024-12-10', env);
    expect(snapshot).not.toBeNull();
    expect(snapshot.date).toBe('2024-12-10');
    expect(snapshot.items).toBeInstanceOf(Array);
  });

  it('returns null for non-existent date', async () => {
    const snapshot = await getSnapshot('2020-01-01', mockEnv());
    expect(snapshot).toBeNull();
  });

  it('returns null when R2 not available', async () => {
    const snapshot = await getSnapshot('2024-12-10', {});
    expect(snapshot).toBeNull();
  });

  it('getLatestSnapshot retrieves most recent', async () => {
    const env = mockEnv();
    const extraction = buildMockShopifyExtraction();
    extraction.products[0].bodyText = 'text';
    extraction.pages[0].bodyText = 'text';
    extraction.blogPosts[0].bodyText = 'text';
    await captureSnapshot(extraction, env, { date: '2024-12-10' });

    const snapshot = await getLatestSnapshot(env);
    expect(snapshot).not.toBeNull();
    expect(snapshot.date).toBe('2024-12-10');
  });

  it('getLatestSnapshot returns null when no snapshots', async () => {
    const snapshot = await getLatestSnapshot(mockEnv());
    expect(snapshot).toBeNull();
  });

  it('getPreviousSnapshot looks back up to 7 days', async () => {
    const env = mockEnv();
    const extraction = buildMockShopifyExtraction();
    extraction.products[0].bodyText = 'text';
    extraction.pages[0].bodyText = 'text';
    extraction.blogPosts[0].bodyText = 'text';
    // Store snapshot for Dec 7 (3 days before Dec 10)
    await captureSnapshot(extraction, env, { date: '2024-12-07' });

    const previous = await getPreviousSnapshot('2024-12-10', env);
    expect(previous).not.toBeNull();
    expect(previous.date).toBe('2024-12-07');
  });

  it('getPreviousSnapshot returns null when nothing within 7 days', async () => {
    const env = mockEnv();
    const extraction = buildMockShopifyExtraction();
    extraction.products[0].bodyText = 'text';
    extraction.pages[0].bodyText = 'text';
    extraction.blogPosts[0].bodyText = 'text';
    // Store snapshot far in the past
    await captureSnapshot(extraction, env, { date: '2024-11-01' });

    const previous = await getPreviousSnapshot('2024-12-10', env);
    expect(previous).toBeNull();
  });
});


// ─── Content Diff Engine ─────────────────────────────────────────────────────

describe('diffSnapshots', () => {
  function makeSnapshot(date, items, stats = {}) {
    return { date, capturedAt: new Date().toISOString(), shopDomain: 'test.myshopify.com', items, stats };
  }

  it('returns empty changes when both snapshots are identical', () => {
    const items = [
      { type: 'product', id: 1, handle: 'p1', url: '/products/p1', title: 'Prod 1', wordCount: 100, contentHash: 'abc123', titleLength: 6, tags: ['tag1'], status: 'active', imageCount: 2, imagesWithoutAlt: 0 },
    ];
    const prev = makeSnapshot('2024-12-09', items);
    const curr = makeSnapshot('2024-12-10', items);

    const { changes, summary } = diffSnapshots(prev, curr);
    expect(changes).toHaveLength(0);
    expect(summary.totalChanges).toBe(0);
  });

  it('detects new items', () => {
    const prev = makeSnapshot('2024-12-09', [
      { type: 'product', id: 1, handle: 'p1', url: '/products/p1', title: 'Prod 1', wordCount: 100, contentHash: 'abc', titleLength: 6 },
    ]);
    const curr = makeSnapshot('2024-12-10', [
      { type: 'product', id: 1, handle: 'p1', url: '/products/p1', title: 'Prod 1', wordCount: 100, contentHash: 'abc', titleLength: 6 },
      { type: 'product', id: 2, handle: 'p2', url: '/products/p2', title: 'Prod 2', wordCount: 50, contentHash: 'def', titleLength: 6 },
    ]);

    const { changes, summary } = diffSnapshots(prev, curr);
    expect(changes.some(c => c.changeType === 'added' && c.handle === 'p2')).toBe(true);
    expect(summary.byType.added).toBe(1);
  });

  it('detects deleted items', () => {
    const prev = makeSnapshot('2024-12-09', [
      { type: 'product', id: 1, handle: 'p1', url: '/products/p1', title: 'Prod 1', wordCount: 100, contentHash: 'abc', titleLength: 6 },
      { type: 'product', id: 2, handle: 'p2', url: '/products/p2', title: 'Prod 2', wordCount: 50, contentHash: 'def', titleLength: 6 },
    ]);
    const curr = makeSnapshot('2024-12-10', [
      { type: 'product', id: 1, handle: 'p1', url: '/products/p1', title: 'Prod 1', wordCount: 100, contentHash: 'abc', titleLength: 6 },
    ]);

    const { changes, summary } = diffSnapshots(prev, curr);
    expect(changes.some(c => c.changeType === 'deleted' && c.handle === 'p2')).toBe(true);
    expect(summary.byType.deleted).toBe(1);
  });

  it('detects title changes as high severity', () => {
    const prev = makeSnapshot('2024-12-09', [
      { type: 'product', id: 1, handle: 'p1', url: '/products/p1', title: 'Old Title', wordCount: 100, contentHash: 'abc', titleLength: 9 },
    ]);
    const curr = makeSnapshot('2024-12-10', [
      { type: 'product', id: 1, handle: 'p1', url: '/products/p1', title: 'New Title', wordCount: 100, contentHash: 'abc', titleLength: 9 },
    ]);

    const { changes } = diffSnapshots(prev, curr);
    const mod = changes.find(c => c.changeType === 'modified');
    expect(mod).toBeDefined();
    expect(mod.modifications.some(m => m.field === 'title' && m.severity === 'high')).toBe(true);
  });

  it('detects significant content changes (>50 words)', () => {
    const prev = makeSnapshot('2024-12-09', [
      { type: 'product', id: 1, handle: 'p1', url: '/products/p1', title: 'Prod', wordCount: 100, contentHash: 'hash-a', titleLength: 4 },
    ]);
    const curr = makeSnapshot('2024-12-10', [
      { type: 'product', id: 1, handle: 'p1', url: '/products/p1', title: 'Prod', wordCount: 200, contentHash: 'hash-b', titleLength: 4 },
    ]);

    const { changes } = diffSnapshots(prev, curr);
    const mod = changes.find(c => c.changeType === 'modified');
    const contentChange = mod.modifications.find(m => m.field === 'content');
    expect(contentChange).toBeDefined();
    expect(contentChange.wordDiff).toBe(100);
    expect(contentChange.severity).toBe('high'); // 100% increase > 30%
  });

  it('detects minor content changes as low severity', () => {
    const prev = makeSnapshot('2024-12-09', [
      { type: 'product', id: 1, handle: 'p1', url: '/products/p1', title: 'Prod', wordCount: 500, contentHash: 'hash-a', titleLength: 4 },
    ]);
    const curr = makeSnapshot('2024-12-10', [
      { type: 'product', id: 1, handle: 'p1', url: '/products/p1', title: 'Prod', wordCount: 510, contentHash: 'hash-b', titleLength: 4 },
    ]);

    const { changes } = diffSnapshots(prev, curr);
    const mod = changes.find(c => c.changeType === 'modified');
    const contentChange = mod.modifications.find(m => m.field === 'content');
    expect(contentChange.severity).toBe('low'); // 2% change, <50 words diff
  });

  it('detects image count changes', () => {
    const prev = makeSnapshot('2024-12-09', [
      { type: 'product', id: 1, handle: 'p1', url: '/products/p1', title: 'P', wordCount: 100, contentHash: 'abc', titleLength: 1, imageCount: 3, imagesWithoutAlt: 1 },
    ]);
    const curr = makeSnapshot('2024-12-10', [
      { type: 'product', id: 1, handle: 'p1', url: '/products/p1', title: 'P', wordCount: 100, contentHash: 'abc', titleLength: 1, imageCount: 5, imagesWithoutAlt: 0 },
    ]);

    const { changes } = diffSnapshots(prev, curr);
    const mod = changes.find(c => c.changeType === 'modified');
    expect(mod.modifications.some(m => m.field === 'imageCount')).toBe(true);
    expect(mod.modifications.some(m => m.field === 'imagesWithoutAlt')).toBe(true);
  });

  it('detects tag changes', () => {
    const prev = makeSnapshot('2024-12-09', [
      { type: 'product', id: 1, handle: 'p1', url: '/products/p1', title: 'P', wordCount: 100, contentHash: 'abc', titleLength: 1, tags: ['tag1', 'tag2'] },
    ]);
    const curr = makeSnapshot('2024-12-10', [
      { type: 'product', id: 1, handle: 'p1', url: '/products/p1', title: 'P', wordCount: 100, contentHash: 'abc', titleLength: 1, tags: ['tag1', 'tag3'] },
    ]);

    const { changes } = diffSnapshots(prev, curr);
    const mod = changes.find(c => c.changeType === 'modified');
    const tagChange = mod.modifications.find(m => m.field === 'tags');
    expect(tagChange).toBeDefined();
    expect(tagChange.added).toContain('tag3');
    expect(tagChange.removed).toContain('tag2');
  });

  it('detects status changes as high severity', () => {
    const prev = makeSnapshot('2024-12-09', [
      { type: 'product', id: 1, handle: 'p1', url: '/products/p1', title: 'P', wordCount: 100, contentHash: 'abc', titleLength: 1, status: 'active' },
    ]);
    const curr = makeSnapshot('2024-12-10', [
      { type: 'product', id: 1, handle: 'p1', url: '/products/p1', title: 'P', wordCount: 100, contentHash: 'abc', titleLength: 1, status: 'draft' },
    ]);

    const { changes } = diffSnapshots(prev, curr);
    const mod = changes.find(c => c.changeType === 'modified');
    const statusChange = mod.modifications.find(m => m.field === 'status');
    expect(statusChange.severity).toBe('high');
    expect(statusChange.from).toBe('active');
    expect(statusChange.to).toBe('draft');
  });

  it('builds correct summary with stat changes', () => {
    const prev = makeSnapshot('2024-12-09', [
      { type: 'product', id: 1, handle: 'p1', url: '/products/p1', title: 'P', wordCount: 100, contentHash: 'abc', titleLength: 1 },
    ], { totalProducts: 1, totalWordCount: 100 });
    const curr = makeSnapshot('2024-12-10', [
      { type: 'product', id: 1, handle: 'p1', url: '/products/p1', title: 'P', wordCount: 100, contentHash: 'abc', titleLength: 1 },
      { type: 'product', id: 2, handle: 'p2', url: '/products/p2', title: 'P2', wordCount: 200, contentHash: 'def', titleLength: 2 },
    ], { totalProducts: 2, totalWordCount: 300 });

    const { summary } = diffSnapshots(prev, curr);

    expect(summary.statChanges.totalProducts).toEqual({ from: 1, to: 2, diff: 1 });
    expect(summary.statChanges.totalWordCount).toEqual({ from: 100, to: 300, diff: 200 });
    expect(summary.previousDate).toBe('2024-12-09');
    expect(summary.currentDate).toBe('2024-12-10');
  });

  it('handles null previous snapshot (first run)', () => {
    const curr = makeSnapshot('2024-12-10', [
      { type: 'product', id: 1, handle: 'p1', url: '/products/p1', title: 'P', wordCount: 100, contentHash: 'abc', titleLength: 1 },
    ]);

    const { changes, summary } = diffSnapshots(null, curr);
    expect(changes).toHaveLength(0);
    expect(summary.isFirstSnapshot).toBe(true);
  });

  it('handles null current snapshot', () => {
    const prev = makeSnapshot('2024-12-09', [
      { type: 'product', id: 1, handle: 'p1', url: '/products/p1', title: 'P', wordCount: 100, contentHash: 'abc', titleLength: 1 },
    ]);

    const { changes, summary } = diffSnapshots(prev, null);
    expect(changes).toHaveLength(0);
    expect(summary.totalChanges).toBe(0);
  });

  it('handles mixed entity types in summary', () => {
    const prev = makeSnapshot('2024-12-09', [
      { type: 'product', id: 1, handle: 'p1', url: '/p1', title: 'P1', wordCount: 100, contentHash: 'abc', titleLength: 2 },
    ]);
    const curr = makeSnapshot('2024-12-10', [
      { type: 'product', id: 1, handle: 'p1', url: '/p1', title: 'P1 Updated', wordCount: 100, contentHash: 'abc', titleLength: 10 },
      { type: 'page', id: 2, handle: 'about', url: '/about', title: 'About', wordCount: 50, contentHash: 'xyz', titleLength: 5 },
    ]);

    const { summary } = diffSnapshots(prev, curr);
    expect(summary.byEntity.product).toBe(1); // modified
    expect(summary.byEntity.page).toBe(1); // added
  });
});
