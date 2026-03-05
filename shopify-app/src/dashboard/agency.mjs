/**
 * Agency Dashboard — Multi-store management for SEO agencies.
 *
 * Provides a consolidated view across all stores an agency manages,
 * with aggregated scores, opportunities, and improvement tracking.
 *
 * Features:
 *   - Multi-store overview with health scores
 *   - Aggregated opportunity count
 *   - Cross-store comparison
 *   - Bulk action capabilities
 *   - White-label report generation
 *
 * @module dashboard/agency
 */

import { shopKey } from '../auth/oauth.mjs';
import { KV_TTL } from '../config/constants.mjs';

/**
 * Register an agency and link stores.
 * POST /shopify/api/agency/register
 *
 * @param {string} shop - Primary shop (agency owner)
 * @param {object} body - { agencyName, stores: [shop1, shop2, ...] }
 * @param {object} env
 * @returns {Promise<Response>}
 */
export async function handleAgencyRegister(shop, body, env) {
  const { agencyName, stores = [] } = body || {};

  if (!agencyName) {
    return jsonRes({ error: 'agencyName is required' }, 400);
  }

  const agency = {
    id: shop, // primary shop is the agency ID
    name: agencyName,
    primaryShop: shop,
    stores: [shop, ...stores.filter(s => s !== shop)],
    createdAt: new Date().toISOString(),
  };

  await env.KV_SHOP_DATA.put(
    shopKey(shop, 'agency'),
    JSON.stringify(agency),
    { expirationTtl: KV_TTL.PERSISTENT }
  );

  return jsonRes({ agency });
}

/**
 * Get agency dashboard data — aggregated view across all stores.
 * GET /shopify/api/agency/dashboard
 */
export async function handleAgencyDashboard(shop, env) {
  const agencyRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'agency'));
  if (!agencyRaw) {
    return jsonRes({ error: 'No agency registered. Use POST /shopify/api/agency/register first.' }, 404);
  }

  const agency = JSON.parse(agencyRaw);
  const storeData = [];

  for (const storeDomain of agency.stores) {
    const extractionRaw = await env.KV_SHOP_DATA.get(shopKey(storeDomain, 'extraction-data'));
    const data = extractionRaw ? JSON.parse(extractionRaw) : {};

    const recordsRaw = await env.KV_SHOP_DATA.get(shopKey(storeDomain, 'improvement-records'));
    const records = recordsRaw ? JSON.parse(recordsRaw) : [];

    const productCount = (data.products || []).length;
    const healthScore = data.healthScore || 0;
    const grade = healthScore >= 80 ? 'A' : healthScore >= 60 ? 'B' : healthScore >= 40 ? 'C' : healthScore >= 20 ? 'D' : 'F';

    storeData.push({
      shop: storeDomain,
      name: storeDomain.replace('.myshopify.com', ''),
      healthScore,
      grade,
      productCount,
      improvementCount: records.reduce((s, r) => s + (r.summary?.totalImprovements || 0), 0),
      lastExtraction: data.extractedAt || null,
      needsAttention: healthScore < 60,
    });
  }

  // Sort by score (worst first for agency attention)
  storeData.sort((a, b) => a.healthScore - b.healthScore);

  const overview = {
    agencyName: agency.name,
    totalStores: storeData.length,
    averageScore: storeData.length > 0
      ? Math.round(storeData.reduce((s, d) => s + d.healthScore, 0) / storeData.length)
      : 0,
    storesNeedingAttention: storeData.filter(s => s.needsAttention).length,
    totalProducts: storeData.reduce((s, d) => s + d.productCount, 0),
    totalImprovements: storeData.reduce((s, d) => s + d.improvementCount, 0),
  };

  return jsonRes({ overview, stores: storeData });
}

/**
 * Add a store to the agency.
 * POST /shopify/api/agency/add-store
 */
export async function handleAgencyAddStore(shop, body, env) {
  const { store } = body || {};
  if (!store) return jsonRes({ error: 'store is required' }, 400);

  const agencyRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'agency'));
  if (!agencyRaw) return jsonRes({ error: 'No agency registered' }, 404);

  const agency = JSON.parse(agencyRaw);
  if (!agency.stores.includes(store)) {
    agency.stores.push(store);
    await env.KV_SHOP_DATA.put(
      shopKey(shop, 'agency'),
      JSON.stringify(agency),
      { expirationTtl: KV_TTL.PERSISTENT }
    );
  }

  return jsonRes({ agency });
}

/**
 * Remove a store from the agency.
 * POST /shopify/api/agency/remove-store
 */
export async function handleAgencyRemoveStore(shop, body, env) {
  const { store } = body || {};
  if (!store) return jsonRes({ error: 'store is required' }, 400);

  const agencyRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'agency'));
  if (!agencyRaw) return jsonRes({ error: 'No agency registered' }, 404);

  const agency = JSON.parse(agencyRaw);
  agency.stores = agency.stores.filter(s => s !== store);
  await env.KV_SHOP_DATA.put(
    shopKey(shop, 'agency'),
    JSON.stringify(agency),
    { expirationTtl: KV_TTL.PERSISTENT }
  );

  return jsonRes({ agency });
}

function jsonRes(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
