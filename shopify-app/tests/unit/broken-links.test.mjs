/**
 * Tests for Broken Link Detection module.
 */
import { describe, it, expect } from 'vitest';
import { detectBrokenLinks } from '../../src/analytics/broken-links.mjs';

describe('Broken Link Detection', () => {
  const makeProduct = (overrides = {}) => ({
    title: 'Test Product',
    handle: 'test-product',
    body_html: '<p>No links here</p>',
    ...overrides,
  });

  const makePage = (overrides = {}) => ({
    title: 'Test Page',
    handle: 'test-page',
    body_html: '<p>No links here</p>',
    ...overrides,
  });

  it('returns empty array for null input', () => {
    expect(detectBrokenLinks(null)).toEqual([]);
  });

  it('returns empty array for no products or pages', () => {
    expect(detectBrokenLinks({ products: [], pages: [], collections: [] })).toEqual([]);
  });

  it('returns empty array when no links exist', () => {
    const result = detectBrokenLinks({
      products: [makeProduct()],
      pages: [makePage()],
      collections: [],
    });
    expect(result).toEqual([]);
  });

  it('does not flag valid internal product links', () => {
    const products = [
      makeProduct({
        handle: 'widget-a',
        body_html: '<p>See also <a href="/products/widget-b">Widget B</a></p>',
      }),
      makeProduct({ handle: 'widget-b', body_html: '' }),
    ];
    const result = detectBrokenLinks({ products, pages: [], collections: [] });
    expect(result).toEqual([]);
  });

  it('flags links to non-existent product handles', () => {
    const products = [
      makeProduct({
        handle: 'widget-a',
        body_html: '<p>Check out <a href="/products/deleted-product">this</a></p>',
      }),
    ];
    const result = detectBrokenLinks({ products, pages: [], collections: [] });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      sourceType: 'product',
      sourceTitle: 'Test Product',
      sourceHandle: 'widget-a',
      brokenUrl: '/products/deleted-product',
      linkText: 'this',
      reason: 'unknown-handle',
    });
  });

  it('flags links to non-existent page handles', () => {
    const pages = [
      makePage({
        handle: 'about',
        body_html: '<a href="/pages/missing-page">Read more</a>',
      }),
    ];
    const result = detectBrokenLinks({ products: [], pages, collections: [] });
    expect(result).toHaveLength(1);
    expect(result[0].reason).toBe('unknown-handle');
    expect(result[0].sourceType).toBe('page');
  });

  it('flags links to non-existent collection handles', () => {
    const products = [
      makeProduct({
        body_html: '<a href="/collections/summer-sale">Summer Sale</a>',
      }),
    ];
    const result = detectBrokenLinks({ products, pages: [], collections: [] });
    expect(result).toHaveLength(1);
    expect(result[0].brokenUrl).toBe('/collections/summer-sale');
  });

  it('does not flag valid collection links', () => {
    const products = [
      makeProduct({
        body_html: '<a href="/collections/summer-sale">Summer Sale</a>',
      }),
    ];
    const collections = [{ handle: 'summer-sale' }];
    const result = detectBrokenLinks({ products, pages: [], collections });
    expect(result).toEqual([]);
  });

  it('does not flag external links', () => {
    const products = [
      makeProduct({
        body_html: '<a href="https://google.com">Google</a> <a href="http://example.com">Ex</a>',
      }),
    ];
    const result = detectBrokenLinks({ products, pages: [], collections: [] });
    expect(result).toEqual([]);
  });

  it('does not flag mailto, tel, or javascript links', () => {
    const products = [
      makeProduct({
        body_html: '<a href="mailto:test@example.com">Email</a> <a href="tel:+1234567890">Call</a> <a href="javascript:void(0)">Click</a>',
      }),
    ];
    const result = detectBrokenLinks({ products, pages: [], collections: [] });
    expect(result).toEqual([]);
  });

  it('does not flag anchor-only links', () => {
    const products = [
      makeProduct({
        body_html: '<a href="#">Top</a> <a href="#section">Section</a>',
      }),
    ];
    const result = detectBrokenLinks({ products, pages: [], collections: [] });
    expect(result).toEqual([]);
  });

  it('does not flag always-valid paths', () => {
    const products = [
      makeProduct({
        body_html: '<a href="/cart">Cart</a> <a href="/account">Account</a> <a href="/search">Search</a>',
      }),
    ];
    const result = detectBrokenLinks({ products, pages: [], collections: [] });
    expect(result).toEqual([]);
  });

  it('flags empty href as empty-href', () => {
    const products = [
      makeProduct({
        body_html: '<a href="">Empty Link</a>',
      }),
    ];
    const result = detectBrokenLinks({ products, pages: [], collections: [] });
    expect(result).toHaveLength(1);
    expect(result[0].reason).toBe('empty-href');
  });

  it('handles multiple broken links in one item', () => {
    const products = [
      makeProduct({
        body_html: '<a href="/products/ghost-1">G1</a> and <a href="/products/ghost-2">G2</a>',
      }),
    ];
    const result = detectBrokenLinks({ products, pages: [], collections: [] });
    expect(result).toHaveLength(2);
  });

  it('strips query params and hash from internal links for matching', () => {
    const products = [
      makeProduct({
        handle: 'real-product',
        body_html: '<a href="/products/real-product?variant=123#details">Variant</a>',
      }),
    ];
    const result = detectBrokenLinks({
      products,
      pages: [],
      collections: [],
    });
    // /products/real-product exists, so this should not be flagged
    expect(result).toEqual([]);
  });

  it('does not flag /blogs/ paths', () => {
    const products = [
      makeProduct({
        body_html: '<a href="/blogs/news">Blog</a>',
      }),
    ];
    const result = detectBrokenLinks({ products, pages: [], collections: [] });
    expect(result).toEqual([]);
  });

  it('does not flag /collections/all', () => {
    const products = [
      makeProduct({
        body_html: '<a href="/collections/all">All Products</a>',
      }),
    ];
    const result = detectBrokenLinks({ products, pages: [], collections: [] });
    expect(result).toEqual([]);
  });

  it('skips products with no body_html', () => {
    const products = [
      makeProduct({ body_html: null }),
      makeProduct({ body_html: undefined }),
    ];
    const result = detectBrokenLinks({ products, pages: [], collections: [] });
    expect(result).toEqual([]);
  });
});
