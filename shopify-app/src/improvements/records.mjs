/**
 * Improvement Records Pipeline
 *
 * End-to-end tracking of SEO improvements:
 *   1. Capture snapshot of current product/page SEO state
 *   2. Detect changes vs. previous snapshot
 *   3. Store improvement records with before/after diffs
 *   4. Track cumulative impact over time
 *
 * Triggered by:
 *   - Webhook (product/collection/theme change) — immediate diff
 *   - Daily cron — periodic bulk diff vs last snapshot
 *   - Manual trigger via API
 *
 * @module improvements/records
 */

import { shopKey } from '../auth/oauth.mjs';
import { KV_TTL } from '../config/constants.mjs';

/* ─── Snapshot capture ────────────────────────────────────── */

/**
 * Build a lightweight SEO snapshot for a single product.
 * @param {object} product - Shopify product object
 * @returns {object} SEO-relevant fields only
 */
export function buildProductSnapshot(product) {
  if (!product) return null;

  const images = (product.images || []).map(img => ({
    id: img.id,
    alt: img.alt || '',
    src: img.src,
  }));

  return {
    id: product.id,
    title: product.title || '',
    handle: product.handle || '',
    seoTitle: product.metafields_global_title_tag || product.title || '',
    seoDescription: product.metafields_global_description_tag || product.body_html?.substring(0, 160) || '',
    bodyLength: (product.body_html || '').length,
    imageCount: images.length,
    imagesWithAlt: images.filter(i => i.alt.length > 0).length,
    tags: product.tags || '',
    vendor: product.vendor || '',
    productType: product.product_type || '',
    updatedAt: product.updated_at,
  };
}

/**
 * Build a snapshot of the full shop's SEO state.
 * @param {Array} products - Array of Shopify product objects
 * @returns {object} Shop-level SEO snapshot
 */
export function buildShopSnapshot(products) {
  const productSnapshots = (products || []).map(buildProductSnapshot).filter(Boolean);

  const totals = productSnapshots.reduce(
    (acc, p) => {
      acc.withTitle += p.seoTitle.length >= 20 ? 1 : 0;
      acc.withDescription += p.seoDescription.length >= 50 ? 1 : 0;
      acc.totalImages += p.imageCount;
      acc.imagesWithAlt += p.imagesWithAlt;
      acc.totalBodyLength += p.bodyLength;
      return acc;
    },
    { withTitle: 0, withDescription: 0, totalImages: 0, imagesWithAlt: 0, totalBodyLength: 0 }
  );

  return {
    capturedAt: new Date().toISOString(),
    productCount: productSnapshots.length,
    products: productSnapshots,
    totals,
  };
}

/* ─── Diff engine ─────────────────────────────────────────── */

/**
 * Diff two product snapshots and return changes.
 * @param {object} before - Previous product snapshot
 * @param {object} after  - Current product snapshot
 * @returns {object|null} Diff object or null if no SEO-relevant changes
 */
export function diffProduct(before, after) {
  if (!before || !after) return null;

  const changes = [];

  if (before.seoTitle !== after.seoTitle) {
    changes.push({
      field: 'seoTitle',
      before: before.seoTitle,
      after: after.seoTitle,
      improved: after.seoTitle.length >= 20 && (before.seoTitle.length < 20 || after.seoTitle.length > before.seoTitle.length),
    });
  }

  if (before.seoDescription !== after.seoDescription) {
    changes.push({
      field: 'seoDescription',
      before: before.seoDescription,
      after: after.seoDescription,
      improved: after.seoDescription.length >= 50 && (before.seoDescription.length < 50 || after.seoDescription.length > before.seoDescription.length),
    });
  }

  if (before.imagesWithAlt !== after.imagesWithAlt) {
    changes.push({
      field: 'imagesWithAlt',
      before: before.imagesWithAlt,
      after: after.imagesWithAlt,
      improved: after.imagesWithAlt > before.imagesWithAlt,
    });
  }

  if (before.bodyLength !== after.bodyLength) {
    changes.push({
      field: 'bodyLength',
      before: before.bodyLength,
      after: after.bodyLength,
      improved: after.bodyLength > before.bodyLength && after.bodyLength >= 100,
    });
  }

  if (before.handle !== after.handle) {
    changes.push({
      field: 'handle',
      before: before.handle,
      after: after.handle,
      improved: after.handle.length >= 3 && after.handle.length <= 60,
    });
  }

  if (changes.length === 0) return null;

  return {
    productId: after.id,
    title: after.title,
    handle: after.handle,
    changes,
    improvementCount: changes.filter(c => c.improved).length,
    regressionCount: changes.filter(c => !c.improved).length,
  };
}

/**
 * Diff two full shop snapshots.
 * @param {object} before - Previous shop snapshot
 * @param {object} after  - Current shop snapshot
 * @returns {object} Full diff with per-product diffs and summary
 */
export function diffSnapshots(before, after) {
  const beforeMap = new Map((before?.products || []).map(p => [p.id, p]));
  const afterMap = new Map((after?.products || []).map(p => [p.id, p]));

  const diffs = [];
  const newProducts = [];
  const removedProducts = [];

  // Check updated and new products
  for (const [id, afterProduct] of afterMap) {
    const beforeProduct = beforeMap.get(id);
    if (!beforeProduct) {
      newProducts.push({ id, title: afterProduct.title, handle: afterProduct.handle });
      continue;
    }
    const diff = diffProduct(beforeProduct, afterProduct);
    if (diff) diffs.push(diff);
  }

  // Check removed products
  for (const [id, beforeProduct] of beforeMap) {
    if (!afterMap.has(id)) {
      removedProducts.push({ id, title: beforeProduct.title, handle: beforeProduct.handle });
    }
  }

  const totalImprovements = diffs.reduce((s, d) => s + d.improvementCount, 0);
  const totalRegressions = diffs.reduce((s, d) => s + d.regressionCount, 0);

  return {
    diffedAt: new Date().toISOString(),
    beforeCapturedAt: before?.capturedAt || null,
    afterCapturedAt: after?.capturedAt || null,
    summary: {
      productsChanged: diffs.length,
      newProducts: newProducts.length,
      removedProducts: removedProducts.length,
      totalImprovements,
      totalRegressions,
      netScore: totalImprovements - totalRegressions,
    },
    diffs,
    newProducts,
    removedProducts,
  };
}

/* ─── Storage helpers ─────────────────────────────────────── */

const MAX_RECORDS = 200;

/**
 * Store an improvement record for a shop.
 */
export async function storeImprovementRecord(shop, record, env) {
  const key = shopKey(shop, 'improvement-records');
  const raw = await env.KV_SHOP_DATA.get(key);
  const records = raw ? JSON.parse(raw) : [];

  records.unshift({
    ...record,
    recordedAt: new Date().toISOString(),
  });

  if (records.length > MAX_RECORDS) records.length = MAX_RECORDS;

  await env.KV_SHOP_DATA.put(key, JSON.stringify(records), {
    expirationTtl: KV_TTL.PERSISTENT,
  });

  return records;
}

/**
 * Get improvement records for a shop.
 * @param {string} shop
 * @param {object} env
 * @param {number} limit
 * @returns {Promise<Array>}
 */
export async function getImprovementRecords(shop, env, limit = 50) {
  const key = shopKey(shop, 'improvement-records');
  const raw = await env.KV_SHOP_DATA.get(key);
  const records = raw ? JSON.parse(raw) : [];
  return records.slice(0, limit);
}

/**
 * Store a snapshot for later diffing.
 */
export async function storeSnapshot(shop, snapshot, env) {
  // Store current as "latest"
  const latestKey = shopKey(shop, 'seo-snapshot-latest');
  const previousKey = shopKey(shop, 'seo-snapshot-previous');

  // Move current latest → previous
  const currentLatest = await env.KV_SHOP_DATA.get(latestKey);
  if (currentLatest) {
    await env.KV_SHOP_DATA.put(previousKey, currentLatest, {
      expirationTtl: KV_TTL.SHOPIFY_DATA,
    });
  }

  // Store new as latest
  await env.KV_SHOP_DATA.put(latestKey, JSON.stringify(snapshot), {
    expirationTtl: KV_TTL.SHOPIFY_DATA,
  });
}

/**
 * Get the previous snapshot for diffing.
 */
export async function getPreviousSnapshot(shop, env) {
  const key = shopKey(shop, 'seo-snapshot-previous');
  const raw = await env.KV_SHOP_DATA.get(key);
  return raw ? JSON.parse(raw) : null;
}

/**
 * Get the latest snapshot.
 */
export async function getLatestSnapshot(shop, env) {
  const key = shopKey(shop, 'seo-snapshot-latest');
  const raw = await env.KV_SHOP_DATA.get(key);
  return raw ? JSON.parse(raw) : null;
}

/**
 * Run the full improvement pipeline for a shop.
 * Called after extraction completes.
 *
 * @param {string} shop
 * @param {Array} products - Current products from extraction
 * @param {object} env
 * @returns {Promise<object>} Diff result
 */
export async function runImprovementPipeline(shop, products, env) {
  // Build current snapshot
  const currentSnapshot = buildShopSnapshot(products);

  // Get previous snapshot
  const previousSnapshot = await getPreviousSnapshot(shop, env);

  // Store current snapshot (moves previous to archive)
  await storeSnapshot(shop, currentSnapshot, env);

  // If no previous snapshot, this is the first run — no diff to compute
  if (!previousSnapshot) {
    console.log(`[improvements] First snapshot for ${shop}, no diff to compute`);
    return { firstRun: true, snapshot: currentSnapshot };
  }

  // Compute diff
  const diff = diffSnapshots(previousSnapshot, currentSnapshot);

  // Store improvement record if there were changes
  if (diff.summary.productsChanged > 0 || diff.summary.newProducts > 0 || diff.summary.removedProducts > 0) {
    await storeImprovementRecord(shop, diff, env);
    console.log(
      `[improvements] ${shop}: ${diff.summary.totalImprovements} improvements, ` +
      `${diff.summary.totalRegressions} regressions across ${diff.summary.productsChanged} products`
    );
  }

  return diff;
}

/**
 * Get improvement summary stats for dashboard display.
 */
export async function getImprovementSummary(shop, env) {
  const records = await getImprovementRecords(shop, env, 200);

  if (records.length === 0) {
    return { totalImprovements: 0, totalRegressions: 0, recordCount: 0, streak: 0, topImproved: [] };
  }

  let totalImprovements = 0;
  let totalRegressions = 0;

  // Count streak of positive improvement records
  let streak = 0;
  for (const r of records) {
    if (r.summary?.netScore > 0) {
      streak++;
    } else {
      break;
    }
  }

  // Track most-improved products
  const productImprovements = new Map();

  for (const record of records) {
    totalImprovements += record.summary?.totalImprovements || 0;
    totalRegressions += record.summary?.totalRegressions || 0;

    for (const diff of record.diffs || []) {
      const key = diff.productId;
      const current = productImprovements.get(key) || { title: diff.title, count: 0 };
      current.count += diff.improvementCount;
      productImprovements.set(key, current);
    }
  }

  const topImproved = [...productImprovements.entries()]
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 5)
    .map(([id, data]) => ({ productId: id, title: data.title, improvements: data.count }));

  return {
    totalImprovements,
    totalRegressions,
    recordCount: records.length,
    streak,
    topImproved,
    lastRecordAt: records[0]?.recordedAt || null,
  };
}
