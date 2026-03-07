/**
 * Metafield Writes — Write SEO data back to Shopify product metafields.
 *
 * Uses the Shopify Admin API to write:
 *   - seo.title (title_tag)
 *   - seo.description (description_tag)
 *   - Custom metafields for JSON-LD data
 *
 * Requires `write_products` scope.
 *
 * @module metafields/writer
 */

import { getSession } from '../auth/session.mjs';
import { shopKey } from '../auth/oauth.mjs';
import { KV_TTL, DEFAULT_API_VERSION } from '../config/constants.mjs';

/**
 * Write SEO metafields to a Shopify product.
 * @param {string} shop
 * @param {number|string} productId
 * @param {object} fields - { seoTitle, seoDescription, jsonLd }
 * @param {object} env
 * @returns {Promise<object>} Result
 */
export async function writeProductMetafields(shop, productId, fields, env) {
  const session = await getSession(shop, env);
  if (!session?.accessToken) {
    throw new Error('No valid session — cannot write metafields');
  }

  const metafields = [];

  if (fields.seoTitle) {
    metafields.push({
      namespace: 'global',
      key: 'title_tag',
      value: fields.seoTitle,
      type: 'single_line_text_field',
    });
  }

  if (fields.seoDescription) {
    metafields.push({
      namespace: 'global',
      key: 'description_tag',
      value: fields.seoDescription,
      type: 'single_line_text_field',
    });
  }

  if (fields.jsonLd) {
    metafields.push({
      namespace: 'seo_app',
      key: 'json_ld',
      value: typeof fields.jsonLd === 'string' ? fields.jsonLd : JSON.stringify(fields.jsonLd),
      type: 'json',
    });
  }

  if (fields.aggregateRating) {
    metafields.push({
      namespace: 'seo_app',
      key: 'aggregate_rating',
      value: String(fields.aggregateRating),
      type: 'single_line_text_field',
    });
  }

  if (fields.reviewCount) {
    metafields.push({
      namespace: 'seo_app',
      key: 'review_count',
      value: String(fields.reviewCount),
      type: 'single_line_text_field',
    });
  }

  if (metafields.length === 0) {
    return { updated: false, reason: 'No fields provided' };
  }

  // Use REST API to update product metafields
  const apiVersion = env.SHOPIFY_API_VERSION || DEFAULT_API_VERSION;
  const response = await fetch(
    `https://${shop}/admin/api/${apiVersion}/products/${productId}.json`,
    {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Access-Token': session.accessToken,
      },
      body: JSON.stringify({
        product: {
          id: productId,
          metafields,
        },
      }),
    }
  );

  if (!response.ok) {
    const errText = await response.text();
    console.error(`[metafields] Write failed for product ${productId} on ${shop}:`, errText);
    throw new Error(`Metafield write failed: ${response.status}`);
  }

  const result = await response.json();

  // Log the write for audit trail
  await logMetafieldWrite(shop, productId, fields, env);

  return {
    updated: true,
    productId,
    fieldsWritten: metafields.length,
  };
}

/**
 * Bulk write metafields for multiple products.
 * @param {string} shop
 * @param {Array<{productId, fields}>} items
 * @param {object} env
 * @returns {Promise<object>} Bulk result
 */
export async function bulkWriteMetafields(shop, items, env) {
  const results = [];
  let success = 0;
  let failed = 0;

  // Process sequentially to respect rate limits
  for (const item of items) {
    try {
      const result = await writeProductMetafields(shop, item.productId, item.fields, env);
      results.push({ productId: item.productId, ...result });
      success++;

      // Simple rate limiting: 200ms between requests
      await new Promise(resolve => setTimeout(resolve, 200));
    } catch (err) {
      results.push({ productId: item.productId, updated: false, error: err.message });
      failed++;
    }
  }

  return { total: items.length, success, failed, results };
}

/**
 * Auto-generate and write SEO meta for products that are missing it.
 * Uses AI engine if available, otherwise generates from existing data.
 *
 * @param {string} shop
 * @param {object} env
 * @returns {Promise<object>}
 */
export async function autoGenerateAndWriteSeoMeta(shop, env) {
  const extractionRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'shopify-data'));
  const data = extractionRaw ? JSON.parse(extractionRaw) : {};
  const products = data.products || [];

  const needsSeo = products.filter(p => {
    const hasTitle = (p.metafields_global_title_tag || '').length >= 20;
    const hasDesc = (p.metafields_global_description_tag || '').length >= 50;
    return !hasTitle || !hasDesc;
  });

  if (needsSeo.length === 0) {
    return { processed: 0, message: 'All products have SEO meta' };
  }

  // Process up to 10 products per run
  const batch = needsSeo.slice(0, 10);
  const items = batch.map(p => ({
    productId: p.id,
    fields: {
      seoTitle: generateSeoTitle(p),
      seoDescription: generateSeoDescription(p),
    },
  }));

  return bulkWriteMetafields(shop, items, env);
}

/* ─── SEO content generators ─────────────────────────────── */

/**
 * Generate an SEO title from product data.
 */
function generateSeoTitle(product) {
  const title = product.title || '';
  const vendor = product.vendor || '';
  const type = product.product_type || '';

  // If title is already good length, use it
  if (title.length >= 50 && title.length <= 60) return title;

  // Build an optimized title
  let seoTitle = title;
  if (type && !title.toLowerCase().includes(type.toLowerCase())) {
    seoTitle = `${title} - ${type}`;
  }
  if (vendor && seoTitle.length < 45) {
    seoTitle += ` | ${vendor}`;
  }

  // Truncate to 60 chars
  if (seoTitle.length > 60) {
    seoTitle = seoTitle.substring(0, 57) + '...';
  }

  return seoTitle;
}

/**
 * Generate an SEO description from product data.
 */
function generateSeoDescription(product) {
  const body = (product.body_html || '').replace(/<[^>]*>/g, '').trim();
  const title = product.title || '';
  const vendor = product.vendor || '';
  const type = product.product_type || '';

  // If body is long enough, use first 155 chars
  if (body.length >= 100) {
    const truncated = body.substring(0, 152).replace(/\s+$/, '');
    return truncated + '...';
  }

  // Build description from available data
  const parts = [];
  if (title) parts.push(title);
  if (type) parts.push(`Premium ${type.toLowerCase()}`);
  if (vendor) parts.push(`by ${vendor}`);
  parts.push('Shop now with free shipping.');

  let desc = parts.join('. ');
  if (desc.length > 155) desc = desc.substring(0, 152) + '...';
  if (desc.length < 50) desc += ' Discover our full collection of quality products.';

  return desc;
}

/* ─── Audit logging ───────────────────────────────────────── */

async function logMetafieldWrite(shop, productId, fields, env) {
  const logKey = shopKey(shop, 'metafield-writes');
  const raw = await env.KV_SHOP_DATA.get(logKey);
  const logs = raw ? JSON.parse(raw) : [];

  logs.unshift({
    productId,
    fields: Object.keys(fields),
    writtenAt: new Date().toISOString(),
  });

  if (logs.length > 200) logs.length = 200;

  await env.KV_SHOP_DATA.put(logKey, JSON.stringify(logs), {
    expirationTtl: KV_TTL.PERSISTENT,
  });
}

/* ─── API handler ─────────────────────────────────────────── */

/**
 * Handle metafield write requests.
 *
 * POST /shopify/api/metafields/write
 *   { productId, fields: { seoTitle, seoDescription, jsonLd } }
 *
 * POST /shopify/api/metafields/bulk-write
 *   { items: [{ productId, fields }] }
 *
 * POST /shopify/api/metafields/auto-generate
 *   (no body needed)
 */
export async function handleMetafieldWrite(shop, body, env) {
  const { productId, fields } = body || {};
  if (!productId || !fields) {
    return new Response(JSON.stringify({ error: 'productId and fields are required' }), {
      status: 400, headers: { 'Content-Type': 'application/json' },
    });
  }

  const result = await writeProductMetafields(shop, productId, fields, env);
  return new Response(JSON.stringify(result), {
    headers: { 'Content-Type': 'application/json' },
  });
}

export async function handleBulkMetafieldWrite(shop, body, env) {
  const { items } = body || {};
  if (!items || !Array.isArray(items)) {
    return new Response(JSON.stringify({ error: 'items array is required' }), {
      status: 400, headers: { 'Content-Type': 'application/json' },
    });
  }

  const result = await bulkWriteMetafields(shop, items, env);
  return new Response(JSON.stringify(result), {
    headers: { 'Content-Type': 'application/json' },
  });
}

export async function handleAutoGenerateMeta(shop, env) {
  const result = await autoGenerateAndWriteSeoMeta(shop, env);
  return new Response(JSON.stringify(result), {
    headers: { 'Content-Type': 'application/json' },
  });
}

/**
 * Get metafield write history.
 * GET /shopify/api/metafields/history
 */
export async function handleMetafieldHistory(shop, env) {
  const logKey = shopKey(shop, 'metafield-writes');
  const raw = await env.KV_SHOP_DATA.get(logKey);
  const logs = raw ? JSON.parse(raw) : [];
  return new Response(JSON.stringify({ writes: logs }), {
    headers: { 'Content-Type': 'application/json' },
  });
}
