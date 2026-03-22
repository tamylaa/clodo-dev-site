/**
 * Shopify Admin API Data Extractor
 *
 * Fetches products, collections, pages, blog posts, and metafields from
 * the Shopify Admin REST API for SEO analysis.
 *
 * API docs: https://shopify.dev/docs/api/admin-rest
 * Auth:     X-Shopify-Access-Token header
 * Rate:     2 req/sec standard (40-request leaky bucket, drains at 2/sec)
 *           4 req/sec on Shopify Plus
 * Pagination: Link header with rel="next"
 *
 * Follows the same pattern as gsc.mjs / bing.mjs:
 *   - Exported async function, not a class
 *   - Returns null when credentials are missing (graceful skip)
 *   - Uses Promise.allSettled for parallel sub-fetches
 *   - Returns structured result with errors[] for partial failures
 */

import { SHOPIFY_DEFAULTS } from '../config/api-constants.mjs';

const SHOPIFY_API_VERSION = SHOPIFY_DEFAULTS.API_VERSION;

// ─── Main Entry Point ────────────────────────────────────────────────────────

/**
 * Extract all SEO-relevant data from a Shopify store.
 *
 * @param {Object} env - Worker environment bindings
 * @param {Object} [options={}]
 * @param {string} [options.shopDomain] - Override shop domain from config
 * @param {string} [options.accessToken] - Override access token from config
 * @param {string} [options.planTier] - 'standard' | 'plus' (affects rate limit)
 * @returns {Object|null} Shopify extraction result, or null if not configured
 */
export async function extractShopifyData(env, options = {}) {
  const shopDomain = options.shopDomain || env.SHOPIFY_DOMAIN || '';
  const accessToken = options.accessToken || env.SHOPIFY_ACCESS_TOKEN || '';

  if (!shopDomain || !accessToken) {
    console.warn('[Shopify] Missing shop domain or access token, skipping extraction');
    return null;
  }

  // Normalize domain: ensure it ends with .myshopify.com if bare domain given
  const normalizedDomain = normalizeDomain(shopDomain);
  const planTier = options.planTier || env.SHOPIFY_PLAN_TIER || 'standard';
  const rateLimiter = createRateLimiter(planTier);

  console.log(`[Shopify] Starting extraction for ${normalizedDomain} (plan: ${planTier})`);

  const baseUrl = `https://${normalizedDomain}/admin/api/${SHOPIFY_API_VERSION}`;
  const headers = {
    'X-Shopify-Access-Token': accessToken,
    'Content-Type': 'application/json',
  };

  const fetchCtx = { baseUrl, headers, rateLimiter };

  try {
    // Fetch all resource types in parallel
    const [productsResult, collectionsResult, pagesResult, blogPostsResult] =
      await Promise.allSettled([
        extractProducts(fetchCtx),
        extractCollections(fetchCtx),
        extractPages(fetchCtx),
        extractBlogPosts(fetchCtx),
      ]);

    const unwrap = (r, name, fallback) => {
      if (r.status === 'fulfilled') {return r.value;}
      console.error(`[Shopify] ${name} extraction failed:`, r.reason?.message);
      return fallback;
    };

    const products = unwrap(productsResult, 'products', []);
    const collections = unwrap(collectionsResult, 'collections', []);
    const pages = unwrap(pagesResult, 'pages', []);
    const blogPosts = unwrap(blogPostsResult, 'blogPosts', []);

    // Build aggregate stats
    const stats = buildAggregateStats(products, collections, pages, blogPosts);

    const result = {
      timestamp: new Date().toISOString(),
      date: new Date().toISOString().split('T')[0],
      shopDomain: normalizedDomain,
      products,
      collections,
      pages,
      blogPosts,
      stats,
      errors: [],
    };

    // Record partial failures
    const sources = [
      { name: 'products', r: productsResult },
      { name: 'collections', r: collectionsResult },
      { name: 'pages', r: pagesResult },
      { name: 'blogPosts', r: blogPostsResult },
    ];
    for (const { name, r } of sources) {
      if (r.status === 'rejected') {
        result.errors.push({ source: name, error: r.reason?.message || 'Unknown error' });
      }
    }

    console.log(
      `[Shopify] ✓ Extraction complete: ${products.length} products, ` +
      `${collections.length} collections, ${pages.length} pages, ` +
      `${blogPosts.length} blog posts`
    );

    return result;
  } catch (error) {
    console.error('[Shopify] Extraction failed:', error);
    return {
      timestamp: new Date().toISOString(),
      date: new Date().toISOString().split('T')[0],
      shopDomain: normalizedDomain,
      products: [],
      collections: [],
      pages: [],
      blogPosts: [],
      stats: buildAggregateStats([], [], [], []),
      errors: [{ source: 'general', error: error.message }],
    };
  }
}


// ─── Product Extraction ──────────────────────────────────────────────────────

/**
 * Extract all products with SEO-relevant fields.
 * Shopify: GET /admin/api/{version}/products.json
 *
 * @param {Object} ctx - Fetch context { baseUrl, headers, rateLimiter }
 * @returns {Array} Normalized product objects
 */
async function extractProducts(ctx) {
  const fields = [
    'id', 'handle', 'title', 'body_html', 'product_type', 'tags',
    'images', 'variants', 'published_at', 'updated_at', 'status',
    'vendor', 'created_at',
  ].join(',');

  const rawProducts = await fetchAllPaginated(
    ctx,
    `/products.json?fields=${fields}&limit=250`,
    'products'
  );

  return rawProducts.map(normalizeProduct);
}

/**
 * Normalize a raw Shopify product into SEO-relevant shape.
 */
function normalizeProduct(p) {
  const bodyText = stripHtml(p.body_html || '');
  return {
    id: p.id,
    handle: p.handle,
    title: p.title || '',
    url: `/products/${p.handle}`,
    bodyHtml: p.body_html || '',
    bodyWordCount: countWords(bodyText),
    bodyText,
    productType: p.product_type || '',
    tags: typeof p.tags === 'string' ? p.tags.split(',').map(t => t.trim()).filter(Boolean) : (p.tags || []),
    vendor: p.vendor || '',
    status: p.status || 'active',
    images: (p.images || []).map(img => ({
      id: img.id,
      src: img.src,
      alt: img.alt || '',
      width: img.width,
      height: img.height,
    })),
    imagesWithoutAlt: (p.images || []).filter(img => !img.alt).length,
    imageCount: (p.images || []).length,
    variantCount: (p.variants || []).length,
    hasVariants: (p.variants || []).length > 1,
    publishedAt: p.published_at || null,
    updatedAt: p.updated_at || null,
    createdAt: p.created_at || null,
  };
}


// ─── Collection Extraction ───────────────────────────────────────────────────

/**
 * Extract all collections (both custom and smart).
 * Shopify: GET /admin/api/{version}/custom_collections.json
 *          GET /admin/api/{version}/smart_collections.json
 */
async function extractCollections(ctx) {
  const fields = [
    'id', 'handle', 'title', 'body_html', 'published_at',
    'updated_at', 'sort_order', 'products_count',
  ].join(',');

  const [customResult, smartResult] = await Promise.allSettled([
    fetchAllPaginated(ctx, `/custom_collections.json?fields=${fields}&limit=250`, 'custom_collections'),
    fetchAllPaginated(ctx, `/smart_collections.json?fields=${fields}&limit=250`, 'smart_collections'),
  ]);

  const custom = customResult.status === 'fulfilled' ? customResult.value : [];
  const smart = smartResult.status === 'fulfilled' ? smartResult.value : [];

  if (customResult.status === 'rejected') {
    console.warn('[Shopify] Custom collections fetch failed:', customResult.reason?.message);
  }
  if (smartResult.status === 'rejected') {
    console.warn('[Shopify] Smart collections fetch failed:', smartResult.reason?.message);
  }

  return [
    ...custom.map(c => normalizeCollection(c, 'custom')),
    ...smart.map(c => normalizeCollection(c, 'smart')),
  ];
}

function normalizeCollection(c, type) {
  const bodyText = stripHtml(c.body_html || '');
  return {
    id: c.id,
    handle: c.handle,
    title: c.title || '',
    url: `/collections/${c.handle}`,
    type,
    bodyHtml: c.body_html || '',
    bodyWordCount: countWords(bodyText),
    bodyText,
    productsCount: c.products_count || 0,
    sortOrder: c.sort_order || 'manual',
    publishedAt: c.published_at || null,
    updatedAt: c.updated_at || null,
  };
}


// ─── Page Extraction ─────────────────────────────────────────────────────────

/**
 * Extract all static pages.
 * Shopify: GET /admin/api/{version}/pages.json
 */
async function extractPages(ctx) {
  const fields = [
    'id', 'handle', 'title', 'body_html', 'published_at',
    'updated_at', 'created_at', 'author',
  ].join(',');

  const rawPages = await fetchAllPaginated(
    ctx,
    `/pages.json?fields=${fields}&limit=250`,
    'pages'
  );

  return rawPages.map(normalizePage);
}

function normalizePage(p) {
  const bodyText = stripHtml(p.body_html || '');
  return {
    id: p.id,
    handle: p.handle,
    title: p.title || '',
    url: `/pages/${p.handle}`,
    bodyHtml: p.body_html || '',
    bodyWordCount: countWords(bodyText),
    bodyText,
    author: p.author || '',
    publishedAt: p.published_at || null,
    updatedAt: p.updated_at || null,
    createdAt: p.created_at || null,
  };
}


// ─── Blog Post Extraction ────────────────────────────────────────────────────

/**
 * Extract all blog posts across all blogs.
 * Shopify: GET /admin/api/{version}/blogs.json
 *          GET /admin/api/{version}/blogs/{id}/articles.json
 */
async function extractBlogPosts(ctx) {
  // Step 1: Get all blogs
  const blogs = await fetchAllPaginated(
    ctx,
    '/blogs.json?fields=id,handle,title&limit=250',
    'blogs'
  );

  if (!blogs.length) {return [];}

  // Step 2: For each blog, fetch its articles
  const allArticles = [];
  for (const blog of blogs) {
    const fields = [
      'id', 'handle', 'title', 'body_html', 'summary_html', 'tags',
      'published_at', 'updated_at', 'created_at', 'author', 'image',
    ].join(',');

    const articles = await fetchAllPaginated(
      ctx,
      `/blogs/${blog.id}/articles.json?fields=${fields}&limit=250`,
      'articles'
    );

    for (const article of articles) {
      allArticles.push(normalizeArticle(article, blog));
    }
  }

  return allArticles;
}

function normalizeArticle(a, blog) {
  const bodyText = stripHtml(a.body_html || '');
  const summaryText = stripHtml(a.summary_html || '');
  return {
    id: a.id,
    handle: a.handle,
    title: a.title || '',
    url: `/blogs/${blog.handle}/${a.handle}`,
    blogId: blog.id,
    blogHandle: blog.handle,
    blogTitle: blog.title || '',
    bodyHtml: a.body_html || '',
    bodyWordCount: countWords(bodyText),
    bodyText,
    summaryHtml: a.summary_html || '',
    summaryWordCount: countWords(summaryText),
    tags: typeof a.tags === 'string' ? a.tags.split(',').map(t => t.trim()).filter(Boolean) : (a.tags || []),
    author: a.author || '',
    hasImage: Boolean(a.image && a.image.src),
    imageAlt: a.image?.alt || '',
    publishedAt: a.published_at || null,
    updatedAt: a.updated_at || null,
    createdAt: a.created_at || null,
  };
}


// ─── Metafield Extraction ────────────────────────────────────────────────────

/**
 * Extract metafields for a specific resource (product, collection, page, etc.).
 * Shopify: GET /admin/api/{version}/{resourceType}/{resourceId}/metafields.json
 *
 * Useful for custom SEO data stored in metafields (e.g., Yoast SEO, SEO Manager).
 *
 * @param {Object} ctx - Fetch context
 * @param {string} resourceType - 'products' | 'collections' | 'pages' | 'articles'
 * @param {number|string} resourceId
 * @returns {Array} Normalized metafield objects
 */
export async function extractMetafields(ctx, resourceType, resourceId) {
  const raw = await fetchAllPaginated(
    ctx,
    `/${resourceType}/${resourceId}/metafields.json?limit=250`,
    'metafields'
  );

  return raw
    .filter(m => isSeoRelevantMetafield(m))
    .map(m => ({
      id: m.id,
      namespace: m.namespace,
      key: m.key,
      value: m.value,
      type: m.type || m.value_type,
    }));
}

/**
 * Check if a metafield is SEO-relevant.
 * Common SEO metafield namespaces: global (title_tag, description_tag),
 * seo, yoast, shopify--seo, custom.seo
 */
function isSeoRelevantMetafield(m) {
  const ns = (m.namespace || '').toLowerCase();
  const key = (m.key || '').toLowerCase();

  const seoNamespaces = ['global', 'seo', 'yoast', 'shopify--seo', 'custom'];
  const seoKeys = ['title_tag', 'description_tag', 'seo_title', 'seo_description',
    'meta_title', 'meta_description', 'canonical_url', 'og_title', 'og_description'];

  return seoNamespaces.includes(ns) || seoKeys.includes(key);
}


// ─── Aggregate Stats ─────────────────────────────────────────────────────────

function buildAggregateStats(products, collections, pages, blogPosts) {
  const allContent = [...products, ...collections, ...pages, ...blogPosts];

  const totalWordCount = allContent.reduce((sum, item) => sum + (item.bodyWordCount || 0), 0);
  const avgWordCount = allContent.length > 0 ? Math.round(totalWordCount / allContent.length) : 0;

  const productsWithoutDescription = products.filter(p => p.bodyWordCount === 0).length;
  const productsWithShortDescription = products.filter(p => p.bodyWordCount > 0 && p.bodyWordCount < 50).length;
  const imagesWithoutAlt = products.reduce((sum, p) => sum + (p.imagesWithoutAlt || 0), 0);
  const totalImages = products.reduce((sum, p) => sum + (p.imageCount || 0), 0);

  const collectionsWithoutDescription = collections.filter(c => c.bodyWordCount === 0).length;
  const pagesWithShortContent = pages.filter(p => p.bodyWordCount < 100).length;
  const blogPostsWithShortContent = blogPosts.filter(a => a.bodyWordCount < 300).length;

  return {
    totalProducts: products.length,
    totalCollections: collections.length,
    totalPages: pages.length,
    totalBlogPosts: blogPosts.length,
    totalContentItems: allContent.length,

    // Word counts
    totalWordCount,
    avgWordCount,

    // Product quality
    productsWithoutDescription,
    productsWithShortDescription,
    productDescriptionCoverage: products.length > 0
      ? Math.round(((products.length - productsWithoutDescription) / products.length) * 100)
      : 0,

    // Image quality
    totalImages,
    imagesWithoutAlt,
    imageAltCoverage: totalImages > 0
      ? Math.round(((totalImages - imagesWithoutAlt) / totalImages) * 100)
      : 0,

    // Collection quality
    collectionsWithoutDescription,
    collectionDescriptionCoverage: collections.length > 0
      ? Math.round(((collections.length - collectionsWithoutDescription) / collections.length) * 100)
      : 0,

    // Content depth
    pagesWithShortContent,
    blogPostsWithShortContent,
    avgBlogPostWordCount: blogPosts.length > 0
      ? Math.round(blogPosts.reduce((sum, a) => sum + a.bodyWordCount, 0) / blogPosts.length)
      : 0,
  };
}


// ─── Paginated Fetch ─────────────────────────────────────────────────────────

/**
 * Fetch all pages of a Shopify REST resource using Link header pagination.
 *
 * Shopify uses cursor-based pagination via the Link header:
 *   Link: <https://store.myshopify.com/admin/api/2024-01/products.json?page_info=xxx&limit=250>; rel="next"
 *
 * @param {Object} ctx - { baseUrl, headers, rateLimiter }
 * @param {string} path - Initial request path (e.g., '/products.json?limit=250')
 * @param {string} dataKey - The key in the JSON response that holds the array
 * @returns {Array} All items across all pages
 */
async function fetchAllPaginated(ctx, path, dataKey) {
  const allItems = [];
  let url = `${ctx.baseUrl}${path}`;
  let pageCount = 0;
  const maxPages = 100; // Safety limit

  while (url && pageCount < maxPages) {
    await ctx.rateLimiter.wait();
    pageCount++;

    const response = await fetch(url, { headers: ctx.headers });

    if (!response.ok) {
      const errorBody = await response.text().catch(() => '');
      const error = new Error(`Shopify API error ${response.status}: ${errorBody.slice(0, 200)}`);
      error.statusCode = response.status;

      // Handle specific error codes
      if (response.status === 401) {
        error.message = 'Shopify access token is invalid or expired';
        error.code = 'SHOPIFY_AUTH_FAILED';
      } else if (response.status === 402) {
        error.message = 'Shopify store is frozen or payment required';
        error.code = 'SHOPIFY_PAYMENT_REQUIRED';
      } else if (response.status === 403) {
        error.message = 'Shopify access token lacks required API scopes';
        error.code = 'SHOPIFY_SCOPE_INSUFFICIENT';
      } else if (response.status === 404) {
        error.message = 'Shopify store not found — check shop domain';
        error.code = 'SHOPIFY_NOT_FOUND';
      } else if (response.status === 429) {
        // Rate limited — wait and retry
        const retryAfter = parseFloat(response.headers.get('Retry-After') || '2');
        console.warn(`[Shopify] Rate limited, waiting ${retryAfter}s...`);
        await sleep(retryAfter * 1000);
        continue; // Retry same URL
      }

      throw error;
    }

    const data = await response.json();
    const items = data[dataKey] || [];
    allItems.push(...items);

    // Check for next page via Link header
    url = parseNextPageUrl(response.headers.get('Link'));
  }

  if (pageCount >= maxPages) {
    console.warn(`[Shopify] Hit pagination limit (${maxPages} pages) for ${dataKey}`);
  }

  return allItems;
}


/**
 * Parse the Link header to extract the next page URL.
 * Format: <url>; rel="next", <url>; rel="previous"
 *
 * @param {string|null} linkHeader
 * @returns {string|null} Next page URL or null
 */
export function parseNextPageUrl(linkHeader) {
  if (!linkHeader) {return null;}

  const parts = linkHeader.split(',');
  for (const part of parts) {
    const match = part.match(/<([^>]+)>;\s*rel="next"/);
    if (match) {return match[1];}
  }
  return null;
}


// ─── Rate Limiter ────────────────────────────────────────────────────────────

/**
 * Create a rate limiter respecting Shopify's leaky bucket algorithm.
 *
 * Standard plans: 2 requests/second (40 request bucket)
 * Shopify Plus:   4 requests/second (80 request bucket)
 *
 * @param {string} planTier - 'standard' | 'plus'
 * @returns {Object} Rate limiter with .wait() method
 */
export function createRateLimiter(planTier = 'standard') {
  const requestsPerSecond = planTier === 'plus' ? 4 : 2;
  const minInterval = 1000 / requestsPerSecond; // ms between requests
  let lastRequest = 0;

  return {
    async wait() {
      const now = Date.now();
      const elapsed = now - lastRequest;
      if (elapsed < minInterval) {
        await sleep(minInterval - elapsed);
      }
      lastRequest = Date.now();
    },
  };
}


// ─── Utility Functions ───────────────────────────────────────────────────────

/**
 * Normalize a Shopify domain.
 * - 'my-store' → 'my-store.myshopify.com'
 * - 'my-store.myshopify.com' → 'my-store.myshopify.com'
 * - 'https://my-store.myshopify.com' → 'my-store.myshopify.com'
 */
export function normalizeDomain(domain) {
  let d = domain.trim();
  // Strip protocol
  d = d.replace(/^https?:\/\//, '');
  // Strip trailing slash
  d = d.replace(/\/+$/, '');
  // Add .myshopify.com if not present and doesn't contain a dot
  if (!d.includes('.')) {
    d += '.myshopify.com';
  }
  return d;
}

/**
 * Strip HTML tags and decode entities, returning plain text.
 */
export function stripHtml(html) {
  if (!html) {return '';}
  return html
    .replace(/<[^>]+>/g, ' ')          // Remove tags
    .replace(/&nbsp;/gi, ' ')          // Decode &nbsp;
    .replace(/&amp;/gi, '&')           // Decode &amp;
    .replace(/&lt;/gi, '<')            // Decode &lt;
    .replace(/&gt;/gi, '>')            // Decode &gt;
    .replace(/&quot;/gi, '"')          // Decode &quot;
    .replace(/&#39;/gi, "'")           // Decode &#39;
    .replace(/\s+/g, ' ')             // Collapse whitespace
    .trim();
}

/**
 * Count words in text.
 */
export function countWords(text) {
  if (!text || !text.trim()) {return 0;}
  return text.trim().split(/\s+/).length;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
