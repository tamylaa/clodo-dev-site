/**
 * Tests for Pattern Detection module.
 */
import { describe, it, expect } from 'vitest';
import { detectPatterns } from '../../src/analytics/patterns.mjs';

describe('Pattern Detection', () => {
  const makeProduct = (overrides = {}) => ({
    title: 'Test Product',
    handle: 'test-product',
    body_html: '<p>A nice description of this product that is long enough to pass content checks.</p>',
    meta_description: 'A meta description',
    status: 'active',
    images: [{ id: 1, alt: 'Product image', src: 'https://cdn.shopify.com/img.jpg' }],
    ...overrides,
  });

  const makePage = (overrides = {}) => ({
    title: 'Test Page',
    handle: 'test-page',
    body_html: '<h2>About Us</h2><p>This is a long page about our company and what we do. We have been in business for many years and pride ourselves on quality.</p>',
    meta_description: 'A page meta description',
    ...overrides,
  });

  it('returns empty array for null input', () => {
    expect(detectPatterns(null)).toEqual([]);
  });

  it('returns empty array for no products or pages', () => {
    expect(detectPatterns({ products: [], pages: [] })).toEqual([]);
  });

  it('detects products missing meta descriptions', () => {
    const products = Array.from({ length: 5 }, (_, i) =>
      makeProduct({
        title: `Product ${i}`,
        handle: `product-${i}`,
        meta_description: i < 4 ? undefined : 'Has one',
        metafields_global_description_tag: undefined,
      })
    );
    const patterns = detectPatterns({ products, pages: [] });
    const metaPattern = patterns.find(p => p.id === 'products-missing-meta-description');
    expect(metaPattern).toBeDefined();
    expect(metaPattern.percentage).toBe(80); // 4/5
    expect(metaPattern.affected).toBe(4);
    expect(metaPattern.total).toBe(5);
    expect(metaPattern.severity).toBe('critical'); // >= 70%
    expect(metaPattern.category).toBe('meta');
  });

  it('detects products with short titles', () => {
    const products = Array.from({ length: 5 }, (_, i) =>
      makeProduct({
        title: i < 3 ? 'Short' : 'A sufficiently long product title that is over 30 characters',
        handle: `product-${i}`,
      })
    );
    const patterns = detectPatterns({ products, pages: [] });
    const shortPattern = patterns.find(p => p.id === 'products-short-titles');
    expect(shortPattern).toBeDefined();
    expect(shortPattern.percentage).toBe(60);
    expect(shortPattern.affected).toBe(3);
  });

  it('detects products with thin content', () => {
    const products = Array.from({ length: 5 }, (_, i) =>
      makeProduct({
        title: `Product ${i}`,
        handle: `product-${i}`,
        body_html: i < 4 ? '<p>Short</p>' : '<p>' + 'x'.repeat(200) + '</p>',
      })
    );
    const patterns = detectPatterns({ products, pages: [] });
    const thinPattern = patterns.find(p => p.id === 'products-thin-content');
    expect(thinPattern).toBeDefined();
    expect(thinPattern.percentage).toBe(80);
    expect(thinPattern.severity).toBe('critical');
  });

  it('detects products with no description', () => {
    const products = Array.from({ length: 5 }, (_, i) =>
      makeProduct({
        title: `Product ${i}`,
        handle: `product-${i}`,
        body_html: i < 2 ? '' : '<p>Some content here</p>',
      })
    );
    const patterns = detectPatterns({ products, pages: [] });
    const emptyPattern = patterns.find(p => p.id === 'products-empty-description');
    expect(emptyPattern).toBeDefined();
    expect(emptyPattern.percentage).toBe(40);
  });

  it('detects products missing images', () => {
    const products = Array.from({ length: 5 }, (_, i) =>
      makeProduct({
        title: `Product ${i}`,
        handle: `product-${i}`,
        images: i < 2 ? [] : [{ id: 1, alt: 'img' }],
      })
    );
    const patterns = detectPatterns({ products, pages: [] });
    const noImgPattern = patterns.find(p => p.id === 'products-no-images');
    expect(noImgPattern).toBeDefined();
    expect(noImgPattern.percentage).toBe(40);
  });

  it('detects products with images missing alt text', () => {
    const products = Array.from({ length: 5 }, (_, i) =>
      makeProduct({
        title: `Product ${i}`,
        handle: `product-${i}`,
        images: [{ id: 1, alt: i < 3 ? '' : 'Has alt text', src: 'x.jpg' }],
      })
    );
    const patterns = detectPatterns({ products, pages: [] });
    const altPattern = patterns.find(p => p.id === 'products-missing-alt-text');
    expect(altPattern).toBeDefined();
    expect(altPattern.percentage).toBe(60);
  });

  it('detects duplicate product titles', () => {
    const products = [
      makeProduct({ title: 'Widget', handle: 'widget-1' }),
      makeProduct({ title: 'Widget', handle: 'widget-2' }),
      makeProduct({ title: 'Widget', handle: 'widget-3' }),
      makeProduct({ title: 'Unique Thing', handle: 'unique' }),
      makeProduct({ title: 'Another Unique', handle: 'another' }),
    ];
    const patterns = detectPatterns({ products, pages: [] });
    const dupPattern = patterns.find(p => p.id === 'products-duplicate-titles');
    expect(dupPattern).toBeDefined();
    expect(dupPattern.affected).toBe(3);
    expect(dupPattern.percentage).toBe(60);
  });

  it('detects products with bad URL handles', () => {
    const products = [
      makeProduct({ title: 'P1', handle: 'product-123456789' }),
      makeProduct({ title: 'P2', handle: 'nice-widget-copy' }),
      makeProduct({ title: 'P3', handle: 'good-handle' }),
      makeProduct({ title: 'P4', handle: 'another--doubled' }),
      makeProduct({ title: 'P5', handle: 'fine-product' }),
    ];
    const patterns = detectPatterns({ products, pages: [] });
    const handlePattern = patterns.find(p => p.id === 'products-bad-url-handles');
    expect(handlePattern).toBeDefined();
    expect(handlePattern.affected).toBe(3);
  });

  it('filters patterns below 20% threshold', () => {
    // 10 products, only 1 missing meta = 10% → below threshold
    const products = Array.from({ length: 10 }, (_, i) =>
      makeProduct({
        title: `Product ${i} With A Reasonably Long Title For SEO`,
        handle: `product-${i}`,
        meta_description: i === 0 ? undefined : 'Has description',
        metafields_global_description_tag: undefined,
        body_html: '<h2>Title</h2><p>' + 'x'.repeat(200) + '</p>',
      })
    );
    const patterns = detectPatterns({ products, pages: [] });
    // 1/10 = 10% missing meta → should be filtered out
    const metaPattern = patterns.find(p => p.id === 'products-missing-meta-description');
    expect(metaPattern).toBeUndefined();
  });

  it('sorts by severity then percentage', () => {
    const products = Array.from({ length: 5 }, (_, i) =>
      makeProduct({
        title: `P${i}`,
        handle: `p-${i}`,
        meta_description: undefined,
        metafields_global_description_tag: undefined,
        body_html: '',
        images: [],
      })
    );
    const patterns = detectPatterns({ products, pages: [] });
    // All patterns should be critical (100% affected)
    const criticals = patterns.filter(p => p.severity === 'critical');
    expect(criticals.length).toBeGreaterThan(0);
    // Verify ordering: critical before warning before info
    for (let i = 1; i < patterns.length; i++) {
      const prev = patterns[i - 1].severity;
      const curr = patterns[i].severity;
      const order = { critical: 0, warning: 1, info: 2 };
      expect(order[prev]).toBeLessThanOrEqual(order[curr]);
    }
  });

  it('includes examples capped at 5', () => {
    const products = Array.from({ length: 10 }, (_, i) =>
      makeProduct({
        title: `Product ${i}`,
        handle: `product-${i}`,
        meta_description: undefined,
        metafields_global_description_tag: undefined,
      })
    );
    const patterns = detectPatterns({ products, pages: [] });
    const metaPattern = patterns.find(p => p.id === 'products-missing-meta-description');
    expect(metaPattern.examples.length).toBeLessThanOrEqual(5);
  });

  it('detects page-level patterns', () => {
    const pages = Array.from({ length: 5 }, (_, i) =>
      makePage({
        title: `Page ${i}`,
        handle: `page-${i}`,
        meta_description: undefined,
        metafields_global_description_tag: undefined,
        body_html: '<p>Short</p>',
      })
    );
    const patterns = detectPatterns({ products: [], pages });
    const pageMeta = patterns.find(p => p.id === 'pages-missing-meta-description');
    expect(pageMeta).toBeDefined();
    expect(pageMeta.percentage).toBe(100);
    const pageThin = patterns.find(p => p.id === 'pages-thin-content');
    expect(pageThin).toBeDefined();
  });

  it('detects content missing heading structure', () => {
    const products = Array.from({ length: 5 }, (_, i) =>
      makeProduct({
        title: `Product ${i}`,
        handle: `product-${i}`,
        body_html: '<p>No headings in this content at all, just paragraphs of text.</p>',
      })
    );
    const patterns = detectPatterns({ products, pages: [] });
    const headingPattern = patterns.find(p => p.id === 'content-missing-headings');
    expect(headingPattern).toBeDefined();
    expect(headingPattern.percentage).toBe(100);
  });
});
