/**
 * Shopify Content Snapshot Storage
 *
 * Stores daily snapshots of Shopify content (products, collections, pages, blog posts)
 * to R2 for change detection and historical content tracking.
 *
 * Storage path: shopify/snapshots/{YYYY-MM-DD}.json
 *
 * Each snapshot includes per-item summaries (word count, description hash, image count,
 * SEO field lengths) plus aggregate stats for quick comparison.
 */

import { TTL, TTL_MS } from '../config/ttl.mjs';

// ─── Snapshot Capture ────────────────────────────────────────────────────────

/**
 * Capture a snapshot from Shopify extraction data and store to R2.
 *
 * @param {Object} shopifyData - Output of extractShopifyData()
 * @param {Object} env - Worker environment bindings (must include R2_ANALYTICS)
 * @param {Object} [options={}]
 * @param {string} [options.date] - Override snapshot date (default: today)
 * @returns {Object} Snapshot metadata { date, storedAt, itemCount, r2Key }
 */
export async function captureSnapshot(shopifyData, env, options = {}) {
  if (!shopifyData || shopifyData.errors?.length === shopifyData.products?.length) {
    console.warn('[ShopifySnapshot] No usable Shopify data to snapshot');
    return null;
  }

  const date = options.date || new Date().toISOString().split('T')[0];
  const r2Key = `shopify/snapshots/${date}.json`;

  const snapshot = buildSnapshot(shopifyData, date);

  if (env.R2_ANALYTICS) {
    await env.R2_ANALYTICS.put(
      r2Key,
      JSON.stringify(snapshot),
      {
        httpMetadata: {
          contentType: 'application/json',
          cacheControl: `max-age=${TTL.R2_CACHE_MAX_AGE}`,
        },
      }
    );
    console.log(`[ShopifySnapshot] Stored snapshot: ${r2Key} (${snapshot.items.length} items)`);
  } else {
    console.warn('[ShopifySnapshot] R2_ANALYTICS not available, snapshot not persisted');
  }

  // Also store in KV for quick latest-snapshot access
  if (env.KV_ANALYTICS) {
    await env.KV_ANALYTICS.put('shopify:latest-snapshot-date', date);
  }

  return {
    date,
    storedAt: snapshot.capturedAt,
    itemCount: snapshot.items.length,
    r2Key,
    stats: snapshot.stats,
  };
}


// ─── Snapshot Retrieval ──────────────────────────────────────────────────────

/**
 * Get a snapshot by date.
 *
 * @param {string} date - YYYY-MM-DD format
 * @param {Object} env - Worker environment bindings
 * @returns {Object|null} Snapshot or null
 */
export async function getSnapshot(date, env) {
  if (!env.R2_ANALYTICS) {return null;}

  const r2Key = `shopify/snapshots/${date}.json`;
  const object = await env.R2_ANALYTICS.get(r2Key);

  if (!object) {return null;}

  const text = await object.text();
  try {
    return JSON.parse(text);
  } catch (_) {
    return null;
  }
}

/**
 * Get the most recent snapshot.
 *
 * @param {Object} env - Worker environment bindings
 * @returns {Object|null} Latest snapshot or null
 */
export async function getLatestSnapshot(env) {
  if (!env.KV_ANALYTICS) {return null;}

  const latestDate = await env.KV_ANALYTICS.get('shopify:latest-snapshot-date');
  if (!latestDate) {return null;}

  return getSnapshot(latestDate, env);
}

/**
 * Get the snapshot from the previous day (for diffing).
 *
 * @param {string} currentDate - Today's date YYYY-MM-DD
 * @param {Object} env
 * @returns {Object|null}
 */
export async function getPreviousSnapshot(currentDate, env) {
  // Try yesterday first, then up to 7 days back (in case extraction was skipped)
  const d = new Date(currentDate + 'T00:00:00Z');
  for (let i = 1; i <= 7; i++) {
    const prevDate = new Date(d.getTime() - i * TTL_MS.ONE_DAY);
    const dateStr = prevDate.toISOString().split('T')[0];
    const snapshot = await getSnapshot(dateStr, env);
    if (snapshot) {return snapshot;}
  }
  return null;
}


// ─── Snapshot Builder ────────────────────────────────────────────────────────

/**
 * Build a snapshot object from Shopify extraction data.
 * Each item gets a content hash for change detection.
 *
 * @param {Object} shopifyData - Output of extractShopifyData()
 * @param {string} date - YYYY-MM-DD
 * @returns {Object} Snapshot object
 */
export function buildSnapshot(shopifyData, date) {
  const items = [];

  // Products
  for (const p of (shopifyData.products || [])) {
    items.push({
      type: 'product',
      id: p.id,
      handle: p.handle,
      url: p.url,
      title: p.title,
      wordCount: p.bodyWordCount,
      contentHash: computeContentHash(p.bodyHtml || ''),
      titleLength: (p.title || '').length,
      imageCount: p.imageCount || 0,
      imagesWithoutAlt: p.imagesWithoutAlt || 0,
      tags: p.tags || [],
      variantCount: p.variantCount || 0,
      status: p.status,
      updatedAt: p.updatedAt,
    });
  }

  // Collections
  for (const c of (shopifyData.collections || [])) {
    items.push({
      type: 'collection',
      id: c.id,
      handle: c.handle,
      url: c.url,
      title: c.title,
      wordCount: c.bodyWordCount,
      contentHash: computeContentHash(c.bodyHtml || ''),
      titleLength: (c.title || '').length,
      productsCount: c.productsCount || 0,
      collectionType: c.type,
      updatedAt: c.updatedAt,
    });
  }

  // Pages
  for (const p of (shopifyData.pages || [])) {
    items.push({
      type: 'page',
      id: p.id,
      handle: p.handle,
      url: p.url,
      title: p.title,
      wordCount: p.bodyWordCount,
      contentHash: computeContentHash(p.bodyHtml || ''),
      titleLength: (p.title || '').length,
      updatedAt: p.updatedAt,
    });
  }

  // Blog posts
  for (const a of (shopifyData.blogPosts || [])) {
    items.push({
      type: 'article',
      id: a.id,
      handle: a.handle,
      url: a.url,
      title: a.title,
      wordCount: a.bodyWordCount,
      contentHash: computeContentHash(a.bodyHtml || ''),
      titleLength: (a.title || '').length,
      hasImage: a.hasImage || false,
      imageAlt: a.imageAlt || '',
      blogHandle: a.blogHandle,
      updatedAt: a.updatedAt,
    });
  }

  return {
    date,
    capturedAt: new Date().toISOString(),
    shopDomain: shopifyData.shopDomain || '',
    items,
    stats: shopifyData.stats || {},
  };
}


// ─── Content Hashing ─────────────────────────────────────────────────────────

/**
 * Compute a lightweight content hash for change detection.
 * Uses a fast string hash (DJB2) rather than crypto SHA-256
 * because Cloudflare Workers have limited crypto APIs and
 * we only need change detection, not security.
 *
 * @param {string} text - Content to hash
 * @returns {string} Hash string (hex)
 */
export function computeContentHash(text) {
  if (!text) {return '0';}

  // Normalize: strip whitespace variations to ignore insignificant changes
  const normalized = text
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  // DJB2 hash
  let hash = 5381;
  for (let i = 0; i < normalized.length; i++) {
    hash = ((hash << 5) + hash + normalized.charCodeAt(i)) & 0xFFFFFFFF;
  }

  return (hash >>> 0).toString(16).padStart(8, '0');
}
