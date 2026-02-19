/**
 * Shopify API Test Fixtures
 *
 * Realistic mock data modeled on Shopify Admin REST API 2024-01 documented schemas.
 * Used by all Shopify-related tests (extractor, snapshot, diff).
 */

// ─── Raw Shopify API Responses ───────────────────────────────────────────────
// These match the exact shape that Shopify's REST Admin API returns

export const SHOPIFY_PRODUCTS_RESPONSE = {
  products: [
    {
      id: 7891234567890,
      handle: 'premium-leather-wallet',
      title: 'Premium Leather Wallet',
      body_html: '<p>Handcrafted from <strong>full-grain Italian leather</strong>, this wallet features 6 card slots, a bill compartment, and RFID blocking technology. Perfect for the modern professional who values quality and security.</p><p>Dimensions: 4.5" x 3.5" x 0.5"</p><ul><li>Full-grain Italian leather</li><li>RFID blocking</li><li>6 card slots</li><li>Bill compartment</li></ul>',
      product_type: 'Accessories',
      tags: 'leather, wallet, rfid, mens-accessories, gift-idea',
      vendor: 'TestStore',
      status: 'active',
      images: [
        { id: 1001, src: 'https://cdn.shopify.com/s/files/img1.jpg', alt: 'Premium Leather Wallet - Front View', width: 1200, height: 1200 },
        { id: 1002, src: 'https://cdn.shopify.com/s/files/img2.jpg', alt: '', width: 1200, height: 1200 },
        { id: 1003, src: 'https://cdn.shopify.com/s/files/img3.jpg', alt: 'Wallet interior showing card slots', width: 1200, height: 1200 },
      ],
      variants: [
        { id: 4001, title: 'Black', price: '89.99', sku: 'PLW-BLK' },
        { id: 4002, title: 'Brown', price: '89.99', sku: 'PLW-BRN' },
      ],
      published_at: '2024-06-15T10:00:00-04:00',
      updated_at: '2024-11-20T14:30:00-05:00',
      created_at: '2024-06-15T09:45:00-04:00',
    },
    {
      id: 7891234567891,
      handle: 'organic-cotton-tee',
      title: 'Organic Cotton T-Shirt',
      body_html: '<p>Made from 100% GOTS-certified organic cotton.</p>',
      product_type: 'Apparel',
      tags: 'organic, cotton, t-shirt, sustainable',
      vendor: 'TestStore',
      status: 'active',
      images: [
        { id: 2001, src: 'https://cdn.shopify.com/s/files/tee1.jpg', alt: '', width: 800, height: 800 },
      ],
      variants: [
        { id: 5001, title: 'S / White', price: '34.99', sku: 'OCT-S-WHT' },
        { id: 5002, title: 'M / White', price: '34.99', sku: 'OCT-M-WHT' },
        { id: 5003, title: 'L / White', price: '34.99', sku: 'OCT-L-WHT' },
      ],
      published_at: '2024-08-01T12:00:00-04:00',
      updated_at: '2024-12-01T09:00:00-05:00',
      created_at: '2024-08-01T11:30:00-04:00',
    },
    {
      id: 7891234567892,
      handle: 'no-description-product',
      title: 'Mystery Box',
      body_html: '',
      product_type: 'Gift',
      tags: '',
      vendor: 'TestStore',
      status: 'draft',
      images: [],
      variants: [
        { id: 6001, title: 'Default', price: '29.99', sku: 'MB-001' },
      ],
      published_at: null,
      updated_at: '2024-12-05T16:00:00-05:00',
      created_at: '2024-12-05T15:55:00-05:00',
    },
  ],
};

export const SHOPIFY_CUSTOM_COLLECTIONS_RESPONSE = {
  custom_collections: [
    {
      id: 3001,
      handle: 'summer-sale',
      title: 'Summer Sale Collection',
      body_html: '<p>Our best summer deals — up to 50% off on selected items. Browse lightweight fabrics and vibrant colors perfect for the season.</p>',
      products_count: 12,
      sort_order: 'best-selling',
      published_at: '2024-06-01T00:00:00-04:00',
      updated_at: '2024-07-15T08:00:00-04:00',
    },
  ],
};

export const SHOPIFY_SMART_COLLECTIONS_RESPONSE = {
  smart_collections: [
    {
      id: 3002,
      handle: 'new-arrivals',
      title: 'New Arrivals',
      body_html: '',
      products_count: 8,
      sort_order: 'created-desc',
      published_at: '2024-01-01T00:00:00-05:00',
      updated_at: '2024-12-01T00:00:00-05:00',
    },
  ],
};

export const SHOPIFY_PAGES_RESPONSE = {
  pages: [
    {
      id: 8001,
      handle: 'about-us',
      title: 'About Us',
      body_html: '<h2>Our Story</h2><p>Founded in 2020, we set out to create sustainable fashion that doesn\'t compromise on style. Our team of designers works with ethical suppliers around the world to bring you premium quality at fair prices.</p><p>Every product in our store is crafted with care, using materials that are kind to the planet. We believe fashion should feel good in every sense.</p>',
      author: 'Store Owner',
      published_at: '2024-01-15T10:00:00-05:00',
      updated_at: '2024-09-20T11:30:00-04:00',
      created_at: '2024-01-15T09:50:00-05:00',
    },
    {
      id: 8002,
      handle: 'shipping-policy',
      title: 'Shipping Policy',
      body_html: '<p>Free shipping on orders over $50.</p>',
      author: 'Store Owner',
      published_at: '2024-01-15T10:00:00-05:00',
      updated_at: '2024-03-01T14:00:00-05:00',
      created_at: '2024-01-15T10:00:00-05:00',
    },
  ],
};

export const SHOPIFY_BLOGS_RESPONSE = {
  blogs: [
    {
      id: 9001,
      handle: 'style-guide',
      title: 'Style Guide',
    },
  ],
};

export const SHOPIFY_ARTICLES_RESPONSE = {
  articles: [
    {
      id: 10001,
      handle: 'how-to-care-for-leather',
      title: 'How to Care for Leather Products',
      body_html: '<p>Leather is a natural material that requires proper care to maintain its beauty and longevity. In this guide, we cover the essential steps to keep your leather goods looking their best.</p><h3>Daily Care</h3><p>Wipe your leather items with a soft, dry cloth after each use. This removes surface dust and prevents buildup.</p><h3>Conditioning</h3><p>Apply a quality leather conditioner every 3-6 months. This keeps the leather supple and prevents cracking.</p><h3>Storage</h3><p>Store leather products in a cool, dry place away from direct sunlight. Use dust bags when not in use.</p>',
      summary_html: '<p>Essential tips for maintaining leather products — from daily care to long-term storage.</p>',
      tags: 'leather-care, tips, maintenance',
      author: 'Jane Doe',
      image: { src: 'https://cdn.shopify.com/s/files/blog1.jpg', alt: 'Leather care products laid out on table' },
      published_at: '2024-10-01T09:00:00-04:00',
      updated_at: '2024-10-15T11:00:00-04:00',
      created_at: '2024-10-01T08:30:00-04:00',
    },
  ],
};

export const SHOPIFY_METAFIELDS_RESPONSE = {
  metafields: [
    { id: 20001, namespace: 'global', key: 'title_tag', value: 'Premium Leather Wallet | TestStore', type: 'single_line_text_field' },
    { id: 20002, namespace: 'global', key: 'description_tag', value: 'Handcrafted Italian leather wallet with RFID blocking.', type: 'single_line_text_field' },
    { id: 20003, namespace: 'custom', key: 'warranty_info', value: '2-year limited warranty', type: 'single_line_text_field' },
  ],
};


// ─── Normalized Extraction Result ────────────────────────────────────────────
// The shape returned by extractShopifyData() after normalization

export function buildMockShopifyExtraction() {
  return {
    timestamp: '2024-12-10T09:00:00.000Z',
    date: '2024-12-10',
    shopDomain: 'test-store.myshopify.com',
    products: [
      {
        id: 7891234567890,
        handle: 'premium-leather-wallet',
        title: 'Premium Leather Wallet',
        url: '/products/premium-leather-wallet',
        bodyHtml: SHOPIFY_PRODUCTS_RESPONSE.products[0].body_html,
        bodyWordCount: 43,
        bodyText: 'Handcrafted from full-grain Italian leather , this wallet features 6 card slots, a bill compartment, and RFID blocking technology. Perfect for the modern professional who values quality and security. Dimensions: 4.5" x 3.5" x 0.5" Full-grain Italian leather RFID blocking 6 card slots Bill compartment',
        productType: 'Accessories',
        tags: ['leather', 'wallet', 'rfid', 'mens-accessories', 'gift-idea'],
        vendor: 'TestStore',
        status: 'active',
        images: [
          { id: 1001, src: 'https://cdn.shopify.com/s/files/img1.jpg', alt: 'Premium Leather Wallet - Front View', width: 1200, height: 1200 },
          { id: 1002, src: 'https://cdn.shopify.com/s/files/img2.jpg', alt: '', width: 1200, height: 1200 },
          { id: 1003, src: 'https://cdn.shopify.com/s/files/img3.jpg', alt: 'Wallet interior showing card slots', width: 1200, height: 1200 },
        ],
        imagesWithoutAlt: 1,
        imageCount: 3,
        variantCount: 2,
        hasVariants: true,
        publishedAt: '2024-06-15T10:00:00-04:00',
        updatedAt: '2024-11-20T14:30:00-05:00',
        createdAt: '2024-06-15T09:45:00-04:00',
      },
      {
        id: 7891234567891,
        handle: 'organic-cotton-tee',
        title: 'Organic Cotton T-Shirt',
        url: '/products/organic-cotton-tee',
        bodyHtml: '<p>Made from 100% GOTS-certified organic cotton.</p>',
        bodyWordCount: 7,
        bodyText: 'Made from 100% GOTS-certified organic cotton.',
        productType: 'Apparel',
        tags: ['organic', 'cotton', 't-shirt', 'sustainable'],
        vendor: 'TestStore',
        status: 'active',
        images: [
          { id: 2001, src: 'https://cdn.shopify.com/s/files/tee1.jpg', alt: '', width: 800, height: 800 },
        ],
        imagesWithoutAlt: 1,
        imageCount: 1,
        variantCount: 3,
        hasVariants: true,
        publishedAt: '2024-08-01T12:00:00-04:00',
        updatedAt: '2024-12-01T09:00:00-05:00',
        createdAt: '2024-08-01T11:30:00-04:00',
      },
      {
        id: 7891234567892,
        handle: 'no-description-product',
        title: 'Mystery Box',
        url: '/products/no-description-product',
        bodyHtml: '',
        bodyWordCount: 0,
        bodyText: '',
        productType: 'Gift',
        tags: [],
        vendor: 'TestStore',
        status: 'draft',
        images: [],
        imagesWithoutAlt: 0,
        imageCount: 0,
        variantCount: 1,
        hasVariants: false,
        publishedAt: null,
        updatedAt: '2024-12-05T16:00:00-05:00',
        createdAt: '2024-12-05T15:55:00-05:00',
      },
    ],
    collections: [
      {
        id: 3001,
        handle: 'summer-sale',
        title: 'Summer Sale Collection',
        url: '/collections/summer-sale',
        type: 'custom',
        bodyHtml: '<p>Our best summer deals — up to 50% off on selected items. Browse lightweight fabrics and vibrant colors perfect for the season.</p>',
        bodyWordCount: 22,
        bodyText: 'Our best summer deals — up to 50% off on selected items. Browse lightweight fabrics and vibrant colors perfect for the season.',
        productsCount: 12,
        sortOrder: 'best-selling',
        publishedAt: '2024-06-01T00:00:00-04:00',
        updatedAt: '2024-07-15T08:00:00-04:00',
      },
      {
        id: 3002,
        handle: 'new-arrivals',
        title: 'New Arrivals',
        url: '/collections/new-arrivals',
        type: 'smart',
        bodyHtml: '',
        bodyWordCount: 0,
        bodyText: '',
        productsCount: 8,
        sortOrder: 'created-desc',
        publishedAt: '2024-01-01T00:00:00-05:00',
        updatedAt: '2024-12-01T00:00:00-05:00',
      },
    ],
    pages: [
      {
        id: 8001,
        handle: 'about-us',
        title: 'About Us',
        url: '/pages/about-us',
        bodyHtml: SHOPIFY_PAGES_RESPONSE.pages[0].body_html,
        bodyWordCount: 54,
        bodyText: expect => typeof expect === 'string', // Will be checked by substring in tests
        author: 'Store Owner',
        publishedAt: '2024-01-15T10:00:00-05:00',
        updatedAt: '2024-09-20T11:30:00-04:00',
        createdAt: '2024-01-15T09:50:00-05:00',
      },
      {
        id: 8002,
        handle: 'shipping-policy',
        title: 'Shipping Policy',
        url: '/pages/shipping-policy',
        bodyHtml: '<p>Free shipping on orders over $50.</p>',
        bodyWordCount: 7,
        bodyText: 'Free shipping on orders over $50.',
        author: 'Store Owner',
        publishedAt: '2024-01-15T10:00:00-05:00',
        updatedAt: '2024-03-01T14:00:00-05:00',
        createdAt: '2024-01-15T10:00:00-05:00',
      },
    ],
    blogPosts: [
      {
        id: 10001,
        handle: 'how-to-care-for-leather',
        title: 'How to Care for Leather Products',
        url: '/blogs/style-guide/how-to-care-for-leather',
        blogId: 9001,
        blogHandle: 'style-guide',
        blogTitle: 'Style Guide',
        bodyHtml: SHOPIFY_ARTICLES_RESPONSE.articles[0].body_html,
        bodyWordCount: 82,
        bodyText: expect => typeof expect === 'string',
        summaryHtml: '<p>Essential tips for maintaining leather products — from daily care to long-term storage.</p>',
        summaryWordCount: 13,
        tags: ['leather-care', 'tips', 'maintenance'],
        author: 'Jane Doe',
        hasImage: true,
        imageAlt: 'Leather care products laid out on table',
        publishedAt: '2024-10-01T09:00:00-04:00',
        updatedAt: '2024-10-15T11:00:00-04:00',
        createdAt: '2024-10-01T08:30:00-04:00',
      },
    ],
    stats: {
      totalProducts: 3,
      totalCollections: 2,
      totalPages: 2,
      totalBlogPosts: 1,
      totalContentItems: 8,
      totalWordCount: expect => expect > 100,
      avgWordCount: expect => expect > 10,
      productsWithoutDescription: 1,
      productsWithShortDescription: 1,
      productDescriptionCoverage: 67,
      totalImages: 4,
      imagesWithoutAlt: 2,
      imageAltCoverage: 50,
      collectionsWithoutDescription: 1,
      collectionDescriptionCoverage: 50,
      pagesWithShortContent: 1,
      blogPostsWithShortContent: 0,
      avgBlogPostWordCount: expect => expect > 60,
    },
    errors: [],
  };
}


// ─── Mock Fetch for Shopify API ──────────────────────────────────────────────

/**
 * Create a mock fetch function that responds to Shopify API endpoints.
 * Use with vi.stubGlobal('fetch', createMockShopifyFetch())
 */
export function createMockShopifyFetch(overrides = {}) {
  const responses = {
    '/products.json': { status: 200, body: SHOPIFY_PRODUCTS_RESPONSE },
    '/custom_collections.json': { status: 200, body: SHOPIFY_CUSTOM_COLLECTIONS_RESPONSE },
    '/smart_collections.json': { status: 200, body: SHOPIFY_SMART_COLLECTIONS_RESPONSE },
    '/pages.json': { status: 200, body: SHOPIFY_PAGES_RESPONSE },
    '/blogs.json': { status: 200, body: SHOPIFY_BLOGS_RESPONSE },
    [`/blogs/${SHOPIFY_BLOGS_RESPONSE.blogs[0].id}/articles.json`]: { status: 200, body: SHOPIFY_ARTICLES_RESPONSE },
    ...overrides,
  };

  return async (url, opts) => {
    const urlObj = new URL(url);
    const path = urlObj.pathname;

    // Match against known endpoints (strip API version prefix)
    const apiPath = path.replace(/\/admin\/api\/[^/]+/, '');

    for (const [pattern, resp] of Object.entries(responses)) {
      if (apiPath.startsWith(pattern.split('?')[0])) {
        if (typeof resp === 'function') {
          return resp(url, opts);
        }

        return {
          ok: resp.status >= 200 && resp.status < 300,
          status: resp.status,
          statusText: resp.status === 200 ? 'OK' : 'Error',
          headers: new Map([['Link', ''], ['Retry-After', '2']]),
          json: async () => resp.body,
          text: async () => JSON.stringify(resp.body),
        };
      }
    }

    // Default: 404
    return {
      ok: false,
      status: 404,
      statusText: 'Not Found',
      headers: new Map(),
      json: async () => ({ errors: 'Not Found' }),
      text: async () => 'Not Found',
    };
  };
}
