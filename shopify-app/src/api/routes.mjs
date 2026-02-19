/**
 * API routes for the Shopify embedded app.
 * All routes require App Bridge session token authentication.
 *
 * GET  /shopify/api/dashboard     → health score, opportunities, trends
 * GET  /shopify/api/improvements  → improvement records (paginated)
 * GET  /shopify/api/products      → product SEO data
 * GET  /shopify/api/patterns      → detected improvement patterns
 * GET  /shopify/api/settings      → current settings
 * POST /shopify/api/settings      → update settings
 * GET  /shopify/api/changes       → recent content change log
 * POST /shopify/api/extract       → trigger manual data extraction
 */

import { requireAuth } from '../auth/middleware.mjs';
import { shopKey } from '../auth/oauth.mjs';
import { jsonResponse, errorResponse } from '../utils/response.mjs';
import { requireFeature, withBilling, loadBillingContext } from '../billing/middleware.mjs';
import { createSubscription, activateSubscription, getSubscription, cancelSubscription } from '../billing/subscription.mjs';
import { PLANS, getPlan } from '../billing/plans.mjs';
import { getOnboardingState, advanceOnboarding, skipOnboardingStep, resetOnboarding } from '../onboarding/flow.mjs';

/**
 * Route dispatcher for /shopify/api/* requests.
 */
export async function handleApiRequest(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname.replace('/shopify/api', '');
  const method = request.method;

  // All API routes require auth
  const handler = matchRoute(method, path);
  if (!handler) return errorResponse('API route not found', 404);

  return requireAuth(handler)(request, env, ctx);
}

function matchRoute(method, path) {
  if (method === 'GET') {
    if (path === '/dashboard')    return withBilling(getDashboard);
    if (path === '/improvements') return requireFeature('improvementRecords', getImprovements);
    if (path === '/products')     return getProducts;
    if (path === '/patterns')     return requireFeature('patternDetection', getPatterns);
    if (path === '/settings')     return getSettings;
    if (path === '/changes')      return getChanges;
    if (path === '/status')       return getStatus;
    if (path === '/billing')      return getBilling;
    if (path === '/billing/plans') return getBillingPlans;
    if (path === '/onboarding')   return getOnboarding;
  }
  if (method === 'POST') {
    if (path === '/settings')               return postSettings;
    if (path === '/extract')                return triggerExtraction;
    if (path === '/billing/subscribe')      return postBillingSubscribe;
    if (path === '/billing/cancel')         return postBillingCancel;
    if (path === '/onboarding/advance')     return postOnboardingAdvance;
    if (path === '/onboarding/skip')        return postOnboardingSkip;
    if (path === '/onboarding/reset')       return postOnboardingReset;
  }
  return null;
}

/* ─── Dashboard ───────────────────────────────────────────── */

async function getDashboard(request, env, ctx, auth) {
  const { shop } = auth;

  // Check if data is stale — trigger background refresh
  const stale = await env.KV_SHOP_DATA.get(shopKey(shop, 'data-stale'));
  if (stale) {
    ctx.waitUntil(refreshShopData(shop, auth.session, env));
  }

  // Read latest analytics
  const [analyticsRaw, shopifyRaw, improvementsRaw, patternsRaw] = await Promise.all([
    env.KV_SHOP_DATA.get(shopKey(shop, 'analytics-data')),
    env.KV_SHOP_DATA.get(shopKey(shop, 'shopify-data')),
    env.KV_SHOP_DATA.get(shopKey(shop, 'improvements-index')),
    env.KV_SHOP_DATA.get(shopKey(shop, 'patterns')),
  ]);

  const analytics    = safeJson(analyticsRaw);
  const shopifyData  = safeJson(shopifyRaw);
  const improvements = safeJson(improvementsRaw, []);
  const patterns     = safeJson(patternsRaw, []);

  // Compute health score
  const healthScore = computeHealthScore(shopifyData, analytics);

  // Top opportunities
  const opportunities = extractTopOpportunities(shopifyData, analytics);

  // Trend summary
  const trends = extractTrends(analytics);

  return jsonResponse({
    shop,
    healthScore,
    opportunities,
    trends,
    recentImprovements: improvements.slice(0, 5),
    topPatterns: patterns.slice(0, 3),
    lastUpdated: analytics?.timestamp || null,
    dataStale: !!stale,
  });
}

/* ─── Improvements ────────────────────────────────────────── */

async function getImprovements(request, env, ctx, auth) {
  const { shop } = auth;
  const url = new URL(request.url);
  const page = parseInt(url.searchParams.get('page') || '1', 10);
  const limit = Math.min(parseInt(url.searchParams.get('limit') || '20', 10), 50);

  const indexRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'improvements-index'));
  const index = safeJson(indexRaw, []);

  const start = (page - 1) * limit;
  const slice = index.slice(start, start + limit);

  // Fetch full records for current page
  const records = await Promise.all(
    slice.map(async (entry) => {
      const raw = await env.KV_SHOP_DATA.get(shopKey(shop, `improvement:${entry.id}`));
      return raw ? JSON.parse(raw) : entry;
    })
  );

  return jsonResponse({
    improvements: records,
    pagination: {
      page,
      limit,
      total: index.length,
      totalPages: Math.ceil(index.length / limit),
    },
  });
}

/* ─── Products ────────────────────────────────────────────── */

async function getProducts(request, env, ctx, auth) {
  const { shop } = auth;
  const url = new URL(request.url);
  const page = parseInt(url.searchParams.get('page') || '1', 10);
  const limit = Math.min(parseInt(url.searchParams.get('limit') || '20', 10), 50);

  const raw = await env.KV_SHOP_DATA.get(shopKey(shop, 'shopify-data'));
  const data = safeJson(raw);

  if (!data?.products) {
    return jsonResponse({ products: [], pagination: { page, limit, total: 0, totalPages: 0 } });
  }

  const products = data.products.map(p => ({
    id: p.id,
    title: p.title,
    handle: p.handle,
    status: p.status,
    seo: {
      title: p.metafields_global_title_tag || p.title || '',
      description: p.metafields_global_description_tag || p.body_html?.slice(0, 160) || '',
      titleLength: (p.metafields_global_title_tag || p.title || '').length,
      descriptionLength: (p.metafields_global_description_tag || p.body_html?.slice(0, 160) || '').length,
      hasImages: (p.images?.length || 0) > 0,
      imageAltMissing: (p.images || []).filter(i => !i.alt).length,
    },
    score: scoreProduct(p),
    updatedAt: p.updated_at,
  }));

  // Sort by score ascending (worst first)
  products.sort((a, b) => a.score - b.score);

  const start = (page - 1) * limit;
  const pageProducts = products.slice(start, start + limit);

  return jsonResponse({
    products: pageProducts,
    pagination: {
      page,
      limit,
      total: products.length,
      totalPages: Math.ceil(products.length / limit),
    },
  });
}

/* ─── Patterns ────────────────────────────────────────────── */

async function getPatterns(request, env, ctx, auth) {
  const raw = await env.KV_SHOP_DATA.get(shopKey(auth.shop, 'patterns'));
  return jsonResponse({ patterns: safeJson(raw, []) });
}

/* ─── Settings ────────────────────────────────────────────── */

const DEFAULT_SETTINGS = {
  extractionFrequency: 'daily',      // daily | weekly
  notificationsEnabled: true,
  emailReports: false,
  reportEmail: '',
  gscConnected: false,
  gscProperty: '',
  autoAnalysis: true,
};

async function getSettings(request, env, ctx, auth) {
  const raw = await env.KV_SHOP_DATA.get(shopKey(auth.shop, 'settings'));
  const settings = raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : { ...DEFAULT_SETTINGS };
  return jsonResponse({ settings, shop: auth.shop });
}

async function postSettings(request, env, ctx, auth) {
  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse('Invalid JSON body', 400);
  }

  // Whitelist allowed fields
  const allowed = Object.keys(DEFAULT_SETTINGS);
  const updates = {};
  for (const key of allowed) {
    if (key in body) updates[key] = body[key];
  }

  // Merge with existing
  const raw = await env.KV_SHOP_DATA.get(shopKey(auth.shop, 'settings'));
  const current = raw ? JSON.parse(raw) : { ...DEFAULT_SETTINGS };
  const merged = { ...current, ...updates, updatedAt: new Date().toISOString() };

  await env.KV_SHOP_DATA.put(
    shopKey(auth.shop, 'settings'),
    JSON.stringify(merged),
    { expirationTtl: 86400 * 365 }
  );

  return jsonResponse({ settings: merged, updated: true });
}

/* ─── Changes ─────────────────────────────────────────────── */

async function getChanges(request, env, ctx, auth) {
  const raw = await env.KV_SHOP_DATA.get(shopKey(auth.shop, 'change-log'));
  return jsonResponse({ changes: safeJson(raw, []) });
}

/* ─── Status ──────────────────────────────────────────────── */

async function getStatus(request, env, ctx, auth) {
  const [extractionRaw, stale] = await Promise.all([
    env.KV_SHOP_DATA.get(shopKey(auth.shop, 'extraction-status')),
    env.KV_SHOP_DATA.get(shopKey(auth.shop, 'data-stale')),
  ]);

  return jsonResponse({
    shop: auth.shop,
    extraction: safeJson(extractionRaw, { status: 'idle' }),
    dataStale: !!stale,
    timestamp: new Date().toISOString(),
  });
}

/* ─── Manual extraction trigger ───────────────────────────── */

async function triggerExtraction(request, env, ctx, auth) {
  // Check if extraction is already running
  const statusRaw = await env.KV_SHOP_DATA.get(shopKey(auth.shop, 'extraction-status'));
  const status = safeJson(statusRaw);
  if (status?.status === 'running') {
    return jsonResponse({ message: 'Extraction already in progress', status: 'running' });
  }

  // Mark as running
  await env.KV_SHOP_DATA.put(
    shopKey(auth.shop, 'extraction-status'),
    JSON.stringify({ status: 'running', startedAt: new Date().toISOString() }),
    { expirationTtl: 3600 }
  );

  // Run extraction in background
  ctx.waitUntil(refreshShopData(auth.shop, auth.session, env));

  return jsonResponse({ message: 'Extraction started', status: 'running' });
}

/* ─── Data refresh (background) ───────────────────────────── */

async function refreshShopData(shop, session, env) {
  try {
    // Import shared Shopify extractor from the analytics codebase
    const { extractShopifyData } = await import('../../src/extractors/shopify.mjs');

    const shopEnv = {
      SHOPIFY_DOMAIN: shop,
      SHOPIFY_ACCESS_TOKEN: session.accessToken,
      SHOPIFY_API_VERSION: env.SHOPIFY_API_VERSION || '2024-01',
    };

    const result = await extractShopifyData(shopEnv);

    if (result) {
      await env.KV_SHOP_DATA.put(
        shopKey(shop, 'shopify-data'),
        JSON.stringify({ ...result, timestamp: new Date().toISOString() }),
        { expirationTtl: 86400 * 30 }
      );
    }

    // Clear stale flag
    await env.KV_SHOP_DATA.delete(shopKey(shop, 'data-stale'));

    // Update extraction status
    await env.KV_SHOP_DATA.put(
      shopKey(shop, 'extraction-status'),
      JSON.stringify({ status: 'complete', completedAt: new Date().toISOString() }),
      { expirationTtl: 86400 }
    );

    console.log(`[api] Data refresh complete for ${shop}`);
  } catch (err) {
    console.error(`[api] Data refresh failed for ${shop}:`, err.message);
    await env.KV_SHOP_DATA.put(
      shopKey(shop, 'extraction-status'),
      JSON.stringify({ status: 'error', error: err.message, at: new Date().toISOString() }),
      { expirationTtl: 3600 }
    );
  }
}

/* ─── Scoring helpers ─────────────────────────────────────── */

function computeHealthScore(shopifyData, analytics) {
  if (!shopifyData) return { score: 0, grade: 'N/A', breakdown: {} };

  let score = 50; // baseline
  const breakdown = {};

  const products = shopifyData.products || [];
  if (products.length === 0) return { score: 0, grade: 'N/A', breakdown };

  // Title optimization (20 pts)
  const hasTitle = products.filter(p =>
    p.metafields_global_title_tag && p.metafields_global_title_tag.length >= 20
  ).length;
  breakdown.titles = Math.round((hasTitle / products.length) * 20);
  score += breakdown.titles - 10;

  // Description optimization (20 pts)
  const hasDesc = products.filter(p =>
    p.metafields_global_description_tag && p.metafields_global_description_tag.length >= 50
  ).length;
  breakdown.descriptions = Math.round((hasDesc / products.length) * 20);
  score += breakdown.descriptions - 10;

  // Image alt text (15 pts)
  const allImages = products.flatMap(p => p.images || []);
  const withAlt = allImages.filter(i => i.alt && i.alt.length > 0).length;
  breakdown.imageAlts = allImages.length > 0
    ? Math.round((withAlt / allImages.length) * 15)
    : 15;
  score += breakdown.imageAlts - 7;

  // GSC data bonus (15 pts)
  if (analytics?.gscData) {
    breakdown.gscConnected = 15;
    score += 8;
  } else {
    breakdown.gscConnected = 0;
  }

  const finalScore = Math.max(0, Math.min(100, score));
  const grade = finalScore >= 80 ? 'A' : finalScore >= 60 ? 'B'
    : finalScore >= 40 ? 'C' : finalScore >= 20 ? 'D' : 'F';

  return { score: finalScore, grade, breakdown };
}

function extractTopOpportunities(shopifyData, analytics) {
  if (!shopifyData?.products) return [];
  const opportunities = [];

  for (const product of shopifyData.products.slice(0, 50)) {
    if (!product.metafields_global_title_tag || product.metafields_global_title_tag.length < 20) {
      opportunities.push({
        type: 'missing-title',
        entity: 'product',
        title: product.title,
        handle: product.handle,
        priority: 'high',
        suggestion: `Add an SEO title (50-60 chars) for "${product.title}"`,
      });
    }
    if (!product.metafields_global_description_tag || product.metafields_global_description_tag.length < 50) {
      opportunities.push({
        type: 'missing-description',
        entity: 'product',
        title: product.title,
        handle: product.handle,
        priority: 'high',
        suggestion: `Add a meta description (120-160 chars) for "${product.title}"`,
      });
    }
    const missingAlts = (product.images || []).filter(i => !i.alt);
    if (missingAlts.length > 0) {
      opportunities.push({
        type: 'missing-alt',
        entity: 'product',
        title: product.title,
        handle: product.handle,
        priority: 'medium',
        count: missingAlts.length,
        suggestion: `Add alt text to ${missingAlts.length} image(s) on "${product.title}"`,
      });
    }
  }

  // Sort by priority
  const priorityOrder = { high: 1, medium: 2, low: 3 };
  opportunities.sort((a, b) => (priorityOrder[a.priority] ?? 3) - (priorityOrder[b.priority] ?? 3));
  return opportunities.slice(0, 20);
}

function extractTrends(analytics) {
  if (!analytics) return { clicks: null, impressions: null, position: null };
  return {
    clicks: analytics.clicksTrend || null,
    impressions: analytics.impressionsTrend || null,
    position: analytics.positionTrend || null,
    period: analytics.period || 'unknown',
  };
}

function scoreProduct(product) {
  let score = 100;
  if (!product.metafields_global_title_tag || product.metafields_global_title_tag.length < 20) score -= 25;
  if (!product.metafields_global_description_tag || product.metafields_global_description_tag.length < 50) score -= 25;
  const missingAlts = (product.images || []).filter(i => !i.alt).length;
  if (missingAlts > 0) score -= Math.min(25, missingAlts * 5);
  if (!product.handle || product.handle.length < 3) score -= 10;
  if (product.body_html && product.body_html.length < 100) score -= 15;
  return Math.max(0, score);
}

/* ─── Helpers ─────────────────────────────────────────────── */

function safeJson(raw, fallback = null) {
  if (!raw) return fallback;
  try { return JSON.parse(raw); } catch { return fallback; }
}

/* ─── Billing routes ──────────────────────────────────────── */

async function getBilling(request, env, ctx, auth) {
  const billing = await loadBillingContext(auth, env);
  return jsonResponse({ billing });
}

function getBillingPlans(request, env, ctx, auth) {
  const plans = Object.values(PLANS).map(p => ({
    id: p.id, name: p.name, price: p.price,
    features: p.features, limits: p.limits,
  }));
  return jsonResponse({ plans });
}

async function postBillingSubscribe(request, env, ctx, auth) {
  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse('Invalid JSON body', 400);
  }

  const planId = body.plan;
  if (!getPlan(planId)) {
    return errorResponse(`Unknown plan: ${planId}`, 400);
  }

  const result = await createSubscription(
    auth.shop, auth.session.accessToken, planId, env
  );

  if (!result) {
    return errorResponse('Failed to create subscription', 500);
  }

  return jsonResponse({
    confirmationUrl: result.confirmationUrl,
    chargeId: result.chargeId,
  });
}

async function postBillingCancel(request, env, ctx, auth) {
  await cancelSubscription(auth.shop, env);
  return jsonResponse({ cancelled: true });
}

/* ─── Onboarding routes ──────────────────────────────────── */

async function getOnboarding(request, env, ctx, auth) {
  const state = await getOnboardingState(auth.shop, env);
  return jsonResponse(state);
}

async function postOnboardingAdvance(request, env, ctx, auth) {
  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse('Invalid JSON body', 400);
  }

  if (!body.step) {
    return errorResponse('Missing step field', 400);
  }

  const result = await advanceOnboarding(auth.shop, body.step, env);
  return jsonResponse(result);
}

async function postOnboardingSkip(request, env, ctx, auth) {
  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse('Invalid JSON body', 400);
  }

  if (!body.step) {
    return errorResponse('Missing step field', 400);
  }

  const result = await skipOnboardingStep(auth.shop, body.step, env);
  return jsonResponse(result);
}

async function postOnboardingReset(request, env, ctx, auth) {
  const result = await resetOnboarding(auth.shop, env);
  return jsonResponse(result);
}

export { matchRoute, computeHealthScore, extractTopOpportunities, scoreProduct, refreshShopData };
