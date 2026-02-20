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

import { requireAuthWithRateLimit } from '../auth/middleware.mjs';
import { shopKey } from '../auth/oauth.mjs';
import { jsonResponse, errorResponse } from '../utils/response.mjs';
import { requireFeature, withBilling, loadBillingContext } from '../billing/middleware.mjs';
import { createSubscription, activateSubscription, getSubscription, cancelSubscription } from '../billing/subscription.mjs';
import { PLANS, getPlan, hasFeature, getLimit } from '../billing/plans.mjs';
import { getOnboardingState, advanceOnboarding, skipOnboardingStep, resetOnboarding } from '../onboarding/flow.mjs';
import {
  KV_TTL, SEO, SCORING, PRODUCT_SCORE, PAGINATION, UI,
  requireAppUrl,
} from '../config/constants.mjs';

/**
 * Route dispatcher for /shopify/api/* requests.
 * All routes go through auth + per-plan rate limiting.
 */
export async function handleApiRequest(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname.replace('/shopify/api', '');
  const method = request.method;

  // All API routes require auth + plan-aware rate limiting
  const handler = matchRoute(method, path);
  if (!handler) return errorResponse('API route not found', 404);

  return requireAuthWithRateLimit(handler)(request, env, ctx);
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
    if (path === '/connect-gsc')  return getConnectGsc;
    if (path === '/templates')    return requireFeature('predictiveTemplates', getTemplates);
    if (path === '/checklist')    return requireFeature('predictiveTemplates', getChecklist);
  }
  if (method === 'POST') {
    if (path === '/settings')               return postSettings;
    if (path === '/extract')                return triggerExtraction;
    if (path === '/billing/subscribe')      return postBillingSubscribe;
    if (path === '/billing/cancel')         return postBillingCancel;
    if (path === '/onboarding/advance')     return postOnboardingAdvance;
    if (path === '/onboarding/skip')        return postOnboardingSkip;
    if (path === '/onboarding/reset')       return postOnboardingReset;
    if (path === '/connect-gsc')            return postConnectGsc;
    if (path === '/checklist/evaluate')     return requireFeature('predictiveTemplates', postChecklistEvaluate);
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
    recentImprovements: auth.billing.features.improvementRecords
      ? improvements.slice(0, UI.DASHBOARD_RECENT_IMPROVEMENTS)
      : [],
    topPatterns: auth.billing.features.patternDetection
      ? patterns.slice(0, UI.DASHBOARD_TOP_PATTERNS)
      : [],
    // AI recommendations are Growth+ only; Starter sees a stub with upgrade hint
    aiRecommendations: auth.billing.features.aiRecommendations
      ? (analytics?.recommendations || [])
      : null,
    lastUpdated: analytics?.timestamp || null,
    dataStale: !!stale,
    plan: auth.billing.planId,
  });
}

/* ─── Improvements ────────────────────────────────────────── */

async function getImprovements(request, env, ctx, auth) {
  const { shop } = auth;
  const url = new URL(request.url);
  const page = parseInt(url.searchParams.get('page') || '1', 10);
  const limit = Math.min(parseInt(url.searchParams.get('limit') || String(PAGINATION.DEFAULT_LIMIT), 10), PAGINATION.MAX_LIMIT);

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
  const limit = Math.min(parseInt(url.searchParams.get('limit') || String(PAGINATION.DEFAULT_LIMIT), 10), PAGINATION.MAX_LIMIT);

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
    { expirationTtl: KV_TTL.PERSISTENT }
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
  // Load billing context for limit enforcement
  const billing = await loadBillingContext(auth, env);
  auth.billing = billing;

  // Check extraction-per-day limit
  const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  const counterKey = shopKey(auth.shop, `extractions:${today}`);
  const countRaw = await env.KV_SHOP_DATA.get(counterKey);
  const count = parseInt(countRaw || '0', 10);
  const maxExtractions = billing.limits.extractionsPerDay;

  if (count >= maxExtractions) {
    return jsonResponse({
      error: 'Daily extraction limit reached',
      limit: maxExtractions,
      used: count,
      plan: billing.planId,
      upgradeUrl: '/billing/upgrade',
    }, 429);
  }

  // Check if extraction is already running
  const statusRaw = await env.KV_SHOP_DATA.get(shopKey(auth.shop, 'extraction-status'));
  const status = safeJson(statusRaw);
  if (status?.status === 'running') {
    return jsonResponse({ message: 'Extraction already in progress', status: 'running' });
  }

  // Increment daily counter (TTL: expire at end of day, ~24h is safe)
  await env.KV_SHOP_DATA.put(counterKey, String(count + 1), { expirationTtl: 86400 });

  // Mark as running
  await env.KV_SHOP_DATA.put(
    shopKey(auth.shop, 'extraction-status'),
    JSON.stringify({ status: 'running', startedAt: new Date().toISOString() }),
    { expirationTtl: KV_TTL.EXTRACTION_RUNNING }
  );

  // Run extraction in background
  ctx.waitUntil(refreshShopData(auth.shop, auth.session, env));

  return jsonResponse({ message: 'Extraction started', status: 'running' });
}

/* ─── Data refresh (background) ───────────────────────────── */

/**
 * Refresh shop data by calling the Shopify Admin API directly.
 * Uses per-shop access token (from session) — no service binding needed
 * for basic product/content extraction.
 *
 * For AI analysis, calls the analytics worker via ANALYTICS_ENGINE service binding.
 */
async function refreshShopData(shop, session, env) {
  try {
    const apiVersion = env.SHOPIFY_API_VERSION || '2024-01';
    const token = session.accessToken;

    // ── Load billing context for limit enforcement ──
    const billing = await loadBillingContext({ shop, session }, env);
    const maxProducts = billing.limits.productsTracked;

    // ── Step 1: Fetch products directly from Shopify Admin API ──
    const allProducts = await fetchShopifyResource(shop, token, apiVersion, 'products');
    const products = (allProducts || []).slice(0, maxProducts); // enforce productsTracked limit
    const pages = await fetchShopifyResource(shop, token, apiVersion, 'pages');
    const collections = await fetchShopifyResource(shop, token, apiVersion, 'custom_collections');

    const result = {
      products: products || [],
      pages: pages || [],
      collections: collections || [],
      stats: {
        totalProducts: (products || []).length,
        totalPages: (pages || []).length,
        totalCollections: (collections || []).length,
      },
      timestamp: new Date().toISOString(),
    };

    await env.KV_SHOP_DATA.put(
      shopKey(shop, 'shopify-data'),
      JSON.stringify(result),
      { expirationTtl: KV_TTL.SHOPIFY_DATA }
    );

    // ── Step 2: Request AI analysis via analytics worker ──
    // Only call AI for Growth+ plans that have aiRecommendations enabled.
    // Starter plans get health score & opportunities only (computed locally).
    if (env.ANALYTICS_ENGINE && billing.features.aiRecommendations) {
      try {
        const analysisResp = await env.ANALYTICS_ENGINE.fetch(
          new Request('https://internal/api/analytics/analyze', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              shop,
              products: result.products.slice(0, 100),
              pages: result.pages,
              requestType: 'shopify-seo-analysis',
            }),
          })
        );
        if (analysisResp.ok) {
          const analysis = await analysisResp.json();
          await env.KV_SHOP_DATA.put(
            shopKey(shop, 'analytics-data'),
            JSON.stringify({ ...analysis, timestamp: new Date().toISOString() }),
            { expirationTtl: KV_TTL.ANALYTICS_DATA }
          );
        }
      } catch (aiErr) {
        console.warn(`[api] AI analysis skipped for ${shop}:`, aiErr.message);
      }
    }

    // Clear stale flag
    await env.KV_SHOP_DATA.delete(shopKey(shop, 'data-stale'));

    // Update extraction status
    await env.KV_SHOP_DATA.put(
      shopKey(shop, 'extraction-status'),
      JSON.stringify({ status: 'complete', completedAt: new Date().toISOString() }),
      { expirationTtl: KV_TTL.EXTRACTION_COMPLETE }
    );

    console.log(`[api] Data refresh complete for ${shop}: ${result.stats.totalProducts} products, ${result.stats.totalPages} pages`);
  } catch (err) {
    console.error(`[api] Data refresh failed for ${shop}:`, err.message);
    await env.KV_SHOP_DATA.put(
      shopKey(shop, 'extraction-status'),
      JSON.stringify({ status: 'error', error: err.message, at: new Date().toISOString() }),
      { expirationTtl: KV_TTL.EXTRACTION_ERROR }
    );
  }
}

/**
 * Fetch a resource from Shopify Admin API with pagination.
 * Returns all items across pages.
 */
async function fetchShopifyResource(shop, token, apiVersion, resource) {
  const items = [];
  let url = `https://${shop}/admin/api/${apiVersion}/${resource}.json?limit=250`;

  while (url) {
    const resp = await fetch(url, {
      headers: { 'X-Shopify-Access-Token': token },
    });

    if (!resp.ok) {
      console.error(`[api] Shopify ${resource} fetch failed: ${resp.status}`);
      break;
    }

    const data = await resp.json();
    const key = Object.keys(data)[0]; // 'products', 'pages', etc.
    if (data[key]) items.push(...data[key]);

    // Follow pagination via Link header
    const linkHeader = resp.headers.get('Link');
    const nextMatch = linkHeader?.match(/<([^>]+)>;\s*rel="next"/);
    url = nextMatch ? nextMatch[1] : null;
  }

  return items;
}

/* ─── Scoring helpers ─────────────────────────────────────── */

function computeHealthScore(shopifyData, analytics) {
  if (!shopifyData) return { score: 0, grade: 'N/A', breakdown: {} };

  let score = SCORING.BASELINE;
  const breakdown = {};

  const products = shopifyData.products || [];
  if (products.length === 0) return { score: 0, grade: 'N/A', breakdown };

  // Title optimization
  const hasTitle = products.filter(p =>
    p.metafields_global_title_tag && p.metafields_global_title_tag.length >= SEO.MIN_TITLE_LENGTH
  ).length;
  breakdown.titles = Math.round((hasTitle / products.length) * SCORING.TITLE_WEIGHT);
  score += breakdown.titles - (SCORING.TITLE_WEIGHT / 2);

  // Description optimization
  const hasDesc = products.filter(p =>
    p.metafields_global_description_tag && p.metafields_global_description_tag.length >= SEO.MIN_DESCRIPTION_LENGTH
  ).length;
  breakdown.descriptions = Math.round((hasDesc / products.length) * SCORING.DESCRIPTION_WEIGHT);
  score += breakdown.descriptions - (SCORING.DESCRIPTION_WEIGHT / 2);

  // Image alt text
  const allImages = products.flatMap(p => p.images || []);
  const withAlt = allImages.filter(i => i.alt && i.alt.length > 0).length;
  breakdown.imageAlts = allImages.length > 0
    ? Math.round((withAlt / allImages.length) * SCORING.IMAGE_ALT_WEIGHT)
    : SCORING.IMAGE_ALT_WEIGHT;
  score += breakdown.imageAlts - SCORING.IMAGE_ALT_BASELINE_DEDUCT;

  // GSC data bonus
  if (analytics?.gscData) {
    breakdown.gscConnected = SCORING.GSC_BONUS;
    score += Math.round(SCORING.GSC_BONUS * 0.53);
  } else {
    breakdown.gscConnected = 0;
  }

  const finalScore = Math.max(0, Math.min(100, score));
  const grade = finalScore >= SCORING.GRADE_A ? 'A' : finalScore >= SCORING.GRADE_B ? 'B'
    : finalScore >= SCORING.GRADE_C ? 'C' : finalScore >= SCORING.GRADE_D ? 'D' : 'F';

  return { score: finalScore, grade, breakdown };
}

function extractTopOpportunities(shopifyData, analytics) {
  if (!shopifyData?.products) return [];
  const opportunities = [];

  for (const product of shopifyData.products.slice(0, PAGINATION.MAX_LIMIT)) {
    if (!product.metafields_global_title_tag || product.metafields_global_title_tag.length < SEO.MIN_TITLE_LENGTH) {
      opportunities.push({
        type: 'missing-title',
        entity: 'product',
        title: product.title,
        handle: product.handle,
        priority: 'high',
        suggestion: `Add an SEO title (${SEO.IDEAL_TITLE_MIN}-${SEO.IDEAL_TITLE_MAX} chars) for "${product.title}"`,
      });
    }
    if (!product.metafields_global_description_tag || product.metafields_global_description_tag.length < SEO.MIN_DESCRIPTION_LENGTH) {
      opportunities.push({
        type: 'missing-description',
        entity: 'product',
        title: product.title,
        handle: product.handle,
        priority: 'high',
        suggestion: `Add a meta description (${SEO.IDEAL_DESC_MIN}-${SEO.IDEAL_DESC_MAX} chars) for "${product.title}"`,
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
  return opportunities.slice(0, PAGINATION.MAX_OPPORTUNITIES);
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
  let score = PRODUCT_SCORE.MAX;
  if (!product.metafields_global_title_tag || product.metafields_global_title_tag.length < SEO.MIN_TITLE_LENGTH) score -= PRODUCT_SCORE.MISSING_TITLE;
  if (!product.metafields_global_description_tag || product.metafields_global_description_tag.length < SEO.MIN_DESCRIPTION_LENGTH) score -= PRODUCT_SCORE.MISSING_DESCRIPTION;
  const missingAlts = (product.images || []).filter(i => !i.alt).length;
  if (missingAlts > 0) score -= Math.min(PRODUCT_SCORE.MISSING_ALT_CAP, missingAlts * PRODUCT_SCORE.MISSING_ALT_PER_IMAGE);
  if (!product.handle || product.handle.length < SEO.MIN_HANDLE_LENGTH) score -= PRODUCT_SCORE.BAD_HANDLE;
  if (product.body_html && product.body_html.length < SEO.MIN_BODY_LENGTH) score -= PRODUCT_SCORE.THIN_CONTENT;
  return Math.max(0, score);
}

/* ─── Helpers ─────────────────────────────────────────────── */

function safeJson(raw, fallback = null) {
  if (!raw) return fallback;
  try { return JSON.parse(raw); } catch { return fallback; }
}

/* ─── Predictive Templates routes ─────────────────────────── */

async function getTemplates(request, env, ctx, auth) {
  // Try to load templates from the analytics engine (which has access to improvement data)
  if (env.ANALYTICS_ENGINE) {
    try {
      const resp = await env.ANALYTICS_ENGINE.fetch(
        new Request('https://internal/api/analytics/templates', {
          headers: {
            'Content-Type': 'application/json',
            'X-Shop': auth.shop,
          },
        })
      );
      if (resp.ok) {
        const data = await resp.json();
        return jsonResponse(data);
      }
    } catch (err) {
      console.warn('[templates] Analytics engine unavailable:', err.message);
    }
  }

  // Fallback: load cached templates from KV
  const raw = await env.KV_SHOP_DATA.get(`templates:${auth.shop}`);
  if (raw) {
    return jsonResponse(JSON.parse(raw));
  }

  return jsonResponse({
    templates: [],
    stats: { ready: false, totalRecords: 0, minimumRequired: 5 },
  });
}

async function getChecklist(request, env, ctx, auth) {
  const url = new URL(request.url);
  const entityType = url.searchParams.get('type') || 'product';

  // Load cached templates
  const raw = await env.KV_SHOP_DATA.get(`templates:${auth.shop}`);
  if (!raw) {
    return jsonResponse({ template: null, evaluation: null, message: 'No templates generated yet.' });
  }

  const data = JSON.parse(raw);
  const template = data.templates?.find(t => t.entityType === entityType);
  if (!template) {
    return jsonResponse({ template: null, evaluation: null, message: `No template for ${entityType}.` });
  }

  return jsonResponse({ template, evaluation: null });
}

async function postChecklistEvaluate(request, env, ctx, auth) {
  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse('Invalid JSON body', 400);
  }

  const { entityType, content } = body;
  if (!entityType || !content) {
    return errorResponse('Missing entityType or content', 400);
  }

  // Load cached templates
  const raw = await env.KV_SHOP_DATA.get(`templates:${auth.shop}`);
  if (!raw) {
    return jsonResponse({ evaluation: null, message: 'No templates available.' });
  }

  const data = JSON.parse(raw);
  const template = data.templates?.find(t => t.entityType === entityType);
  if (!template) {
    return jsonResponse({ evaluation: null, message: `No template for ${entityType}.` });
  }

  // Inline evaluation (matches evaluateContent from template-generator.mjs)
  const evaluated = (template.items || []).map(item => {
    const met = evaluateItem(item, content);
    return { ...item, met };
  });

  const metCount = evaluated.filter(i => i.met).length;
  const score = evaluated.length > 0 ? Math.round((metCount / evaluated.length) * 100) : 0;

  return jsonResponse({
    evaluation: {
      score,
      items: evaluated,
      metCount,
      totalItems: evaluated.length,
    },
    template: { entityType: template.entityType, label: template.label },
  });
}

function evaluateItem(item, content) {
  switch (item.check) {
    case 'titleLength':
      return (content.seoTitle || content.title || '').length >= (item.threshold?.min || 30);
    case 'descriptionLength':
      return (content.seoDescription || content.description || '').length >= (item.threshold?.min || 80);
    case 'bodyWordCount': {
      const text = (content.body_html || content.content || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const words = text ? text.split(' ').length : 0;
      return words >= (item.threshold?.min || 100);
    }
    case 'imageCount':
      return (content.images || []).length >= (item.threshold?.min || 1);
    case 'imageAltsComplete':
      return (content.images || []).length === 0 || (content.images || []).every(i => i.alt);
    case 'handleOptimized':
      return (content.handle || '').length >= 3;
    case 'titleOptimized':
      return (content.seoTitle || '').length >= 30;
    case 'contentOptimized': {
      const t = (content.body_html || content.content || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      return t ? t.split(' ').length >= 150 : false;
    }
    case 'hasSchema':
      return (content.body_html || '').includes('schema.org');
    default:
      return false;
  }
}

/* ─── GSC connection routes ────────────────────────────────── */

/**
 * GET /connect-gsc  — Returns GSC OAuth URL for the merchant to authorize.
 * Uses Google's OAuth2 with consent screen to grant Search Console read access.
 * The analytics worker will handle the actual OAuth callback and token storage.
 */
async function getConnectGsc(request, env, ctx, auth) {
  // Build Google OAuth URL for GSC read access
  const clientId = env.GOOGLE_CLIENT_ID;
  if (!clientId) {
    return errorResponse('GSC integration not configured — missing GOOGLE_CLIENT_ID', 501);
  }

  const callbackUrl = `${requireAppUrl(env)}/shopify/api/connect-gsc`;
  const state = JSON.stringify({ shop: auth.shop, ts: Date.now() });
  const stateB64 = btoa(state);

  // Store state for CSRF verification (expires in 10 min)
  await env.KV_SESSIONS.put(
    `gsc-state:${stateB64}`,
    state,
    { expirationTtl: KV_TTL.NONCE }
  );

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: callbackUrl,
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/webmasters.readonly',
    access_type: 'offline',
    prompt: 'consent',
    state: stateB64,
  });

  const oauthUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params}`;

  // Check if this is an OAuth callback (has ?code= param)
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const returnedState = url.searchParams.get('state');

  if (code && returnedState) {
    // This is a callback from Google — exchange code for tokens
    return handleGscCallback(code, returnedState, env, auth);
  }

  // Otherwise redirect to Google consent screen
  return new Response(null, {
    status: 302,
    headers: { Location: oauthUrl },
  });
}

/**
 * POST /connect-gsc — Manual GSC property URL submission (alternative to OAuth).
 */
async function postConnectGsc(request, env, ctx, auth) {
  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse('Invalid JSON body', 400);
  }

  const { propertyUrl } = body;
  if (!propertyUrl) {
    return errorResponse('Missing propertyUrl', 400);
  }

  // Save GSC property URL in settings
  const raw = await env.KV_SHOP_DATA.get(shopKey(auth.shop, 'settings'));
  const settings = raw ? JSON.parse(raw) : { ...DEFAULT_SETTINGS };
  settings.gscConnected = true;
  settings.gscProperty = propertyUrl;
  settings.gscConnectedAt = new Date().toISOString();
  settings.updatedAt = new Date().toISOString();

  await env.KV_SHOP_DATA.put(
    shopKey(auth.shop, 'settings'),
    JSON.stringify(settings),
    { expirationTtl: KV_TTL.PERSISTENT }
  );

  return jsonResponse({ connected: true, property: propertyUrl });
}

/**
 * Handle the OAuth callback from Google after merchant authorizes GSC access.
 */
async function handleGscCallback(code, stateB64, env, auth) {
  // Verify state for CSRF protection
  const storedState = await env.KV_SESSIONS.get(`gsc-state:${stateB64}`);
  if (!storedState) {
    return errorResponse('Invalid or expired OAuth state', 400);
  }
  await env.KV_SESSIONS.delete(`gsc-state:${stateB64}`);

  const callbackUrl = `${requireAppUrl(env)}/shopify/api/connect-gsc`;

  // Exchange authorization code for tokens
  const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: callbackUrl,
      grant_type: 'authorization_code',
    }),
  });

  if (!tokenResp.ok) {
    const err = await tokenResp.text();
    console.error('[GSC] Token exchange failed:', err);
    return errorResponse('Failed to exchange authorization code', 502);
  }

  const tokens = await tokenResp.json();

  // Store refresh token securely in KV
  await env.KV_SHOP_DATA.put(
    shopKey(auth.shop, 'gsc-tokens'),
    JSON.stringify({
      refreshToken: tokens.refresh_token,
      accessToken: tokens.access_token,
      expiresAt: Date.now() + (tokens.expires_in || 3600) * 1000,
      scope: tokens.scope,
      connectedAt: new Date().toISOString(),
    }),
    { expirationTtl: KV_TTL.PERSISTENT }
  );

  // Update settings to reflect GSC is connected
  const raw = await env.KV_SHOP_DATA.get(shopKey(auth.shop, 'settings'));
  const settings = raw ? JSON.parse(raw) : { ...DEFAULT_SETTINGS };
  settings.gscConnected = true;
  settings.gscConnectedAt = new Date().toISOString();
  settings.updatedAt = new Date().toISOString();

  await env.KV_SHOP_DATA.put(
    shopKey(auth.shop, 'settings'),
    JSON.stringify(settings),
    { expirationTtl: KV_TTL.PERSISTENT }
  );

  // Return a simple success page that closes itself
  const html = `<!DOCTYPE html><html><body>
    <h2>✅ Google Search Console connected!</h2>
    <p>You can close this window and return to the app.</p>
    <script>
      if (window.opener) { window.opener.postMessage({ type: 'gsc-connected' }, '*'); }
      setTimeout(() => window.close(), 2000);
    </script>
  </body></html>`;

  return new Response(html, {
    headers: { 'Content-Type': 'text/html' },
  });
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

export { matchRoute, computeHealthScore, extractTopOpportunities, scoreProduct, refreshShopData, handleGscCallback };
