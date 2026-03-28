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
 * POST /shopify/api/content-audit → deep crawl of product/page URLs
 * POST /shopify/api/ai-chat       → conversational AI about SEO data
 * POST /shopify/api/pagespeed     → PageSpeed / Core Web Vitals test
 * GET  /shopify/api/content-rewrites          → stored AI content rewrites
 * POST /shopify/api/content-rewrites/generate → trigger AI rewrite generation
 * POST /shopify/api/content-rewrites/approve  → approve a rewrite
 * POST /shopify/api/content-rewrites/reject   → reject a rewrite
 * POST /shopify/api/schema-generate           → AI JSON-LD schema generation
 * POST /shopify/api/recommendations/:id/:action → lifecycle (start/complete/dismiss)
 * GET  /shopify/api/impact        → impact measurement + effectiveness data
 */

import { requireAuthWithRateLimit } from '../auth/middleware.mjs';
import { shopKey } from '../auth/oauth.mjs';
import { jsonResponse, errorResponse } from '../utils/response.mjs';
import { requireFeature, withBilling, loadBillingContext } from '../billing/middleware.mjs';
import { createSubscription, activateSubscription, getSubscription, cancelSubscription } from '../billing/subscription.mjs';
import { PLANS, getPlan, hasFeature, getLimit } from '../billing/plans.mjs';
import { getOnboardingState, advanceOnboarding, skipOnboardingStep, resetOnboarding } from '../onboarding/flow.mjs';
import { handleOAuthStatus, handleOAuthInitiate, handleOAuthDisconnect, handleOAuthCallback } from '../oauth/shopify-oauth-client.mjs';
import {
  KV_TTL, SEO, SCORING, PRODUCT_SCORE, PAGINATION, UI,
  requireAppUrl, DEFAULT_API_VERSION, SHOPIFY_API, GSC,
  CONTENT_AUDIT, EXTRACTION,
} from '../config/constants.mjs';
import { SB_HEADERS } from '../../../shared/contracts.mjs';
import { ShopLifecycle, isUninstallPolicyEnforced } from '../../../src/platform/shop-lifecycle.mjs';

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
    if (path === '/dashboard') return withBilling(getDashboard);
    if (path === '/improvements') return requireFeature('improvementRecords', getImprovements);
    if (path === '/products') return getProducts;
    if (path === '/patterns') return requireFeature('patternDetection', getPatterns);
    if (path === '/broken-links') return requireFeature('brokenLinkDetection', getBrokenLinks);
    if (path === '/settings') return getSettings;
    if (path === '/changes') return getChanges;
    if (path === '/status') return getStatus;
    if (path === '/billing') return getBilling;
    if (path === '/billing/plans') return getBillingPlans;
    if (path === '/onboarding') return getOnboarding;
    // OAuth routes for GSC/Gmail integration
    if (path === '/oauth/status') return handleOAuthStatus;
    if (path === '/connect-gsc') return getConnectGsc;
    if (path === '/templates') return requireFeature('predictiveTemplates', getTemplates);
    if (path === '/checklist') return requireFeature('predictiveTemplates', getChecklist);
    // Tier 1 & 2: New capability routes
    if (path === '/content-rewrites') return requireFeature('contentRewrites', getContentRewrites);
    if (path === '/impact') return requireFeature('impactMeasurement', getImpact);
    // Cached results from previous runs
    if (path === '/content-audit') return requireFeature('contentAudit', getCachedContentAudit);
    if (path === '/pagespeed') return getCachedPageSpeed;
    if (path === '/pagespeed/history') return getPageSpeedHistory;
    // AI engine pre-flight check
    if (path === '/ai/status') return getAiStatus;

    // ── New Phase 1-3 routes ─────────────────────────
    if (path === '/insight-card') return requireFeature('insightCards', getInsightCard);
    if (path === '/ai-visibility') return requireFeature('aiVisibilityReport', getAIVisibility);
    if (path === '/shares') return requireFeature('shareLinks', getShares);
    if (path === '/flow/triggers') return requireFeature('flowConnector', getFlowTriggers);
    if (path === '/alerts') return getAlerts;
    if (path === '/metafields/history') return requireFeature('metafieldWrites', getMetafieldHistory);
    if (path === '/launch-reports') return getLaunchReports;
    if (path === '/case-study') return getCaseStudy;
    if (path === '/agency/dashboard') return requireFeature('mcpServer', getAgencyDashboard);
    if (path === '/linkedin') return getLinkedInContent;
    if (path === '/linkedin/history') return getLinkedInHistory;
    if (path === '/improvement-summary') return getImprovementSummary;
  }
  if (method === 'POST') {
    if (path === '/settings') return postSettings;
    if (path === '/extract') return triggerExtraction;
    if (path === '/billing/subscribe') return postBillingSubscribe;
    if (path === '/billing/cancel') return postBillingCancel;
    if (path === '/onboarding/advance') return postOnboardingAdvance;
    if (path === '/onboarding/skip') return postOnboardingSkip;
    if (path === '/onboarding/reset') return postOnboardingReset;
    // OAuth routes for GSC/Gmail integration
    if (path === '/oauth/initiate') return handleOAuthInitiate;
    if (path === '/oauth/disconnect') return handleOAuthDisconnect;
    if (path === '/oauth/callback') return handleOAuthCallback;
    if (path === '/connect-gsc') return postConnectGsc;
    if (path === '/checklist/evaluate') return requireFeature('predictiveTemplates', postChecklistEvaluate);
    // Tier 1: Content Audit — deep crawl product/page HTML
    if (path === '/content-audit') return requireFeature('contentAudit', postContentAudit);
    // Tier 1: Conversational AI
    if (path === '/ai-chat') return requireFeature('aiChat', postAiChat);
    // Tier 1: PageSpeed / Core Web Vitals
    if (path === '/pagespeed') return postPageSpeed;
    // Tier 2: Content Rewrites
    if (path === '/content-rewrites/generate') return requireFeature('contentRewrites', postGenerateRewrites);
    if (path === '/content-rewrites/approve') return requireFeature('contentRewrites', postApproveRewrite);
    if (path === '/content-rewrites/reject') return requireFeature('contentRewrites', postRejectRewrite);
    // Tier 2: AI Schema Generation
    if (path === '/schema-generate') return requireFeature('schemaGeneration', postSchemaGenerate);
    // Tier 2: Recommendation Lifecycle
    if (path.match(/^\/recommendations\/[^/]+\/(start|complete|dismiss)$/)) {
      return requireFeature('recommendationLifecycle', postRecommendationAction);
    }

    // ── New Phase 1-3 POST routes ───────────────────
    if (path === '/share') return requireFeature('shareLinks', postCreateShare);
    if (path === '/flow/action') return requireFeature('flowConnector', postFlowAction);
    if (path === '/metafields/write') return requireFeature('metafieldWrites', postMetafieldWrite);
    if (path === '/metafields/bulk-write') return requireFeature('metafieldWrites', postBulkMetafieldWrite);
    if (path === '/metafields/auto-generate') return requireFeature('metafieldWrites', postAutoGenerateMeta);
    if (path === '/mcp') return requireFeature('mcpServer', postMcp);
    if (path === '/agency/register') return requireFeature('mcpServer', postAgencyRegister);
    if (path === '/agency/add-store') return requireFeature('mcpServer', postAgencyAddStore);
    if (path === '/agency/remove-store') return requireFeature('mcpServer', postAgencyRemoveStore);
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
  const [analyticsRaw, shopifyRaw, improvementsRaw, patternsRaw, extractionRaw] = await Promise.all([
    env.KV_SHOP_DATA.get(shopKey(shop, 'analytics-data')),
    env.KV_SHOP_DATA.get(shopKey(shop, 'shopify-data')),
    env.KV_SHOP_DATA.get(shopKey(shop, 'improvements-index')),
    env.KV_SHOP_DATA.get(shopKey(shop, 'patterns')),
    env.KV_SHOP_DATA.get(shopKey(shop, 'extraction-status')),
  ]);

  const analytics = safeJson(analyticsRaw);
  const shopifyData = safeJson(shopifyRaw);
  const improvements = safeJson(improvementsRaw, []);
  const patterns = safeJson(patternsRaw, []);
  const extraction = safeJson(extractionRaw, { status: 'idle' });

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
    extraction,
    gscConnected: !!(analytics?.gscData),
    plan: auth.billing.planId,
    billing: {
      planId: auth.billing.planId,
      inTrial: auth.billing.inTrial,
      isActive: auth.billing.isActive,
      status: auth.billing.status,
      trialEndsAt: auth.billing.trialEndsAt || null,
      activatedAt: auth.billing.activatedAt || null,
    },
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

/* ─── Broken Links ────────────────────────────────────────── */

async function getBrokenLinks(request, env, ctx, auth) {
  const raw = await env.KV_SHOP_DATA.get(shopKey(auth.shop, 'broken-links'));
  return jsonResponse(safeJson(raw, { links: [], timestamp: null }));
}

/* ─── Settings ────────────────────────────────────────────── */

/** Module-level default settings — used by getSettings, postSettings, postConnectGsc, handleGscCallback. */
const DEFAULT_SETTINGS = Object.freeze({
  extractionFrequency: 'daily',      // daily | weekly
  notificationsEnabled: true,
  emailReports: false,
  reportEmail: '',
  gscConnected: false,
  gscProperty: '',
  autoAnalysis: true,
  autoOptimizeNewProducts: true,
  weeklyDigestOptOut: false,
});

async function getSettings(request, env, ctx, auth) {
  const raw = await env.KV_SHOP_DATA.get(shopKey(auth.shop, 'settings'));
  let settings;
  try {
    settings = raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : { ...DEFAULT_SETTINGS };
  } catch (_) {
    settings = { ...DEFAULT_SETTINGS };
  }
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
  let current;
  try {
    current = raw ? JSON.parse(raw) : { ...DEFAULT_SETTINGS };
  } catch (_) {
    current = { ...DEFAULT_SETTINGS };
  }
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
  let lifecycleState = null;
  if (isUninstallPolicyEnforced(env)) {
    const lifecycle = new ShopLifecycle(env.DB || null, env.KV_SHOP_DATA, auth.shop, {
      env,
      kvSessions: env.KV_SESSIONS,
      r2Analytics: env.R2_ANALYTICS,
    });
    const current = await lifecycle.getState();
    if (current.state === 'uninstalled' || current.state === 'pending_purge' || current.state === 'purged') {
      lifecycleState = await lifecycle.onReinstall();
    } else {
      lifecycleState = current;
    }
  }

  const [extractionRaw, stale] = await Promise.all([
    env.KV_SHOP_DATA.get(shopKey(auth.shop, 'extraction-status')),
    env.KV_SHOP_DATA.get(shopKey(auth.shop, 'data-stale')),
  ]);

  return jsonResponse({
    shop: auth.shop,
    extraction: safeJson(extractionRaw, { status: 'idle' }),
    dataStale: !!stale,
    ...(lifecycleState ? { lifecycle: lifecycleState } : {}),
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
    const apiVersion = env.SHOPIFY_API_VERSION || DEFAULT_API_VERSION;
    const token = session.accessToken;

    if (!token) {
      console.error(`[api] No access token for ${shop}, skipping extraction`);
      return;
    }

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

    // ── Step 2: Fetch GSC data if connected ──
    let gscData = null;
    try {
      const gscTokensRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'gsc-tokens'));
      if (gscTokensRaw) {
        const gscTokens = JSON.parse(gscTokensRaw);
        if (gscTokens.refreshToken) {
          gscData = await fetchGscPerformanceData(shop, gscTokens, env);
          if (gscData) {
            result.gscData = gscData;
            result.stats.gscConnected = true;
          }
        }
      }
    } catch (gscErr) {
      console.warn(`[api] GSC data fetch skipped for ${shop}:`, gscErr.message);
    }

    // ── Step 3: Request AI analysis via analytics worker ──
    // Only call AI for Growth+ plans that have aiRecommendations enabled.
    // Starter plans get health score & opportunities only (computed locally).
    if (env.ANALYTICS_ENGINE && billing.features.aiRecommendations) {
      try {
        const analysisResp = await env.ANALYTICS_ENGINE.fetch(
          new Request('https://internal/api/analytics/analyze', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(env.INTERNAL_SECRET ? { 'X-Internal-Secret': env.INTERNAL_SECRET } : {}),
              [SB_HEADERS.SHOP_PLAN]: billing.planId,
              [SB_HEADERS.SHOP_DOMAIN]: shop,
            },
            body: JSON.stringify({
              shop,
              planId: billing.planId,
              products: result.products.slice(0, 100),
              pages: result.pages,
              gscData: gscData || undefined,
              requestType: 'shopify-seo-analysis',
            }),
          })
        );
        if (analysisResp.ok) {
          const analysis = await analysisResp.json();
          await env.KV_SHOP_DATA.put(
            shopKey(shop, 'analytics-data'),
            JSON.stringify({ ...analysis, gscData, timestamp: new Date().toISOString() }),
            { expirationTtl: KV_TTL.ANALYTICS_DATA }
          );
        }
      } catch (aiErr) {
        console.warn(`[api] AI analysis skipped for ${shop}:`, aiErr.message);
      }
    }

    // Clear stale flag
    await env.KV_SHOP_DATA.delete(shopKey(shop, 'data-stale'));

    // ── Step 4: Pattern Detection (Growth+ plans) ──
    if (billing.features.patternDetection) {
      try {
        const { detectPatterns } = await import('../analytics/patterns.mjs');
        const patterns = detectPatterns(result);
        await env.KV_SHOP_DATA.put(
          shopKey(shop, 'patterns'),
          JSON.stringify(patterns),
          { expirationTtl: KV_TTL.ANALYTICS_DATA }
        );
        if (patterns?.length > 0) {
          const { emitShopifyEvent, SHOPIFY_EVENTS } = await import('../platform/events.mjs');
          emitShopifyEvent(env, SHOPIFY_EVENTS.PATTERN_DETECTED, {
            domain: shop, patternCount: patterns.length,
          }, { shop, planId: billing.planId }).catch(() => { }); /* silent: platform event bus */
        }
      } catch (patErr) {
        console.warn(`[api] Pattern detection skipped for ${shop}:`, patErr.message);
      }
    }

    // ── Step 5: Broken Link Detection (Growth+ plans) ──
    if (billing.features.brokenLinkDetection) {
      try {
        const { detectBrokenLinks } = await import('../analytics/broken-links.mjs');
        const brokenLinks = detectBrokenLinks(result);
        await env.KV_SHOP_DATA.put(
          shopKey(shop, 'broken-links'),
          JSON.stringify({ links: brokenLinks, timestamp: new Date().toISOString() }),
          { expirationTtl: KV_TTL.ANALYTICS_DATA }
        );
        if (brokenLinks?.length > 0) {
          const { emitShopifyEvent, SHOPIFY_EVENTS } = await import('../platform/events.mjs');
          emitShopifyEvent(env, SHOPIFY_EVENTS.BROKEN_LINK_FOUND, {
            domain: shop, brokenCount: brokenLinks.length,
          }, { shop, planId: billing.planId }).catch(() => { }); /* silent: platform event bus */
        }
      } catch (blErr) {
        console.warn(`[api] Broken link detection skipped for ${shop}:`, blErr.message);
      }
    }

    // Update extraction status
    await env.KV_SHOP_DATA.put(
      shopKey(shop, 'extraction-status'),
      JSON.stringify({ status: 'complete', completedAt: new Date().toISOString() }),
      { expirationTtl: KV_TTL.EXTRACTION_COMPLETE }
    );

    console.log(`[api] Data refresh complete for ${shop}: ${result.stats.totalProducts} products, ${result.stats.totalPages} pages`);

    // ── Step 6: Emit platform event (non-blocking) ──
    try {
      const { emitShopifyEvent, SHOPIFY_EVENTS } = await import('../platform/events.mjs');

      // Check if this is the first analysis ever
      const prevData = await env.KV_SHOP_DATA.get(shopKey(shop, 'first-analysis-done'));
      const eventType = prevData ? SHOPIFY_EVENTS.ANALYSIS_COMPLETED : SHOPIFY_EVENTS.FIRST_ANALYSIS;

      emitShopifyEvent(env, eventType, {
        totalProducts: result.stats.totalProducts,
        totalPages: result.stats.totalPages,
        healthScore: result.healthScore || null,
        gscConnected: result.stats.gscConnected || false,
      }, { shop, planId: billing.planId }).catch(() => { }); /* silent: platform event bus */

      if (!prevData) {
        await env.KV_SHOP_DATA.put(shopKey(shop, 'first-analysis-done'), '1', { expirationTtl: 365 * 86400 });
      }
    } catch { } // non-blocking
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
 * Fetch a resource from Shopify Admin API with pagination and rate-limit pacing.
 * Returns all items across pages. Handles 429 retries with backoff.
 */
async function fetchShopifyResource(shop, token, apiVersion, resource) {
  const items = [];
  let url = `https://${shop}/admin/api/${apiVersion}/${resource}.json?limit=250`;
  let pageCount = 0;
  const maxPages = 40; // safety cap: 40 * 250 = 10,000 items max

  while (url && pageCount < maxPages) {
    let retries = 0;
    let resp;

    while (retries <= SHOPIFY_API.MAX_RETRIES) {
      resp = await fetch(url, {
        headers: { 'X-Shopify-Access-Token': token },
      });

      if (resp.status === 429) {
        // Rate limited — back off and retry
        const retryAfter = parseFloat(resp.headers.get('Retry-After') || '2');
        const backoff = Math.max(retryAfter * 1000, SHOPIFY_API.RETRY_BACKOFF_MS * (retries + 1));
        console.warn(`[api] Shopify rate limited on ${resource}, retry in ${backoff}ms`);
        await new Promise(r => setTimeout(r, backoff));
        retries++;
        continue;
      }
      break;
    }

    if (!resp || !resp.ok) {
      console.error(`[api] Shopify ${resource} fetch failed: ${resp?.status || 'no response'}`);
      break;
    }

    let data;
    try {
      data = await resp.json();
    } catch (parseErr) {
      console.error(`[api] Shopify ${resource} response not JSON: ${parseErr.message}`);
      break;
    }

    const key = Object.keys(data).find(k => Array.isArray(data[k]));
    if (key && data[key]) items.push(...data[key]);

    // Follow pagination via Link header
    const linkHeader = resp.headers.get('Link');
    const nextMatch = linkHeader?.match(/<([^>]+)>;\s*rel="next"/);
    url = nextMatch ? nextMatch[1] : null;
    pageCount++;

    // Pace requests to avoid rate limits
    if (url) await new Promise(r => setTimeout(r, SHOPIFY_API.FETCH_DELAY_MS));
  }

  return items;
}

/**
 * Fetch GSC performance data using stored OAuth tokens.
 * Refreshes the access token if expired, then queries the Search Analytics API.
 * Returns clicks, impressions, CTR, position, and top queries for the last 28 days.
 */
async function fetchGscPerformanceData(shop, gscTokens, env) {
  let accessToken = gscTokens.accessToken;

  // Refresh token if expired (or within 5 min of expiry)
  if (!accessToken || (gscTokens.expiresAt && Date.now() > gscTokens.expiresAt - 300000)) {
    if (!gscTokens.refreshToken || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
      console.warn('[GSC] Cannot refresh token — missing credentials');
      return null;
    }

    const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        refresh_token: gscTokens.refreshToken,
        grant_type: 'refresh_token',
      }),
    });

    if (!tokenResp.ok) {
      console.error('[GSC] Token refresh failed:', tokenResp.status);
      return null;
    }

    const newTokens = await tokenResp.json();
    accessToken = newTokens.access_token;

    // Update stored tokens with new access token
    await env.KV_SHOP_DATA.put(
      shopKey(shop, 'gsc-tokens'),
      JSON.stringify({
        ...gscTokens,
        accessToken,
        expiresAt: Date.now() + (newTokens.expires_in || 3600) * 1000,
      }),
      { expirationTtl: KV_TTL.PERSISTENT }
    );
  }

  // Determine the GSC property URL — use stored setting or derive from shop
  const settingsRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'settings'));
  const settings = settingsRaw ? JSON.parse(settingsRaw) : {};
  const siteUrl = settings.gscProperty || `sc-domain:${shop.replace('.myshopify.com', '')}`;

  // Query Search Analytics API — last 28 days (minus 3-day GSC processing delay)
  const endDate = new Date();
  endDate.setDate(endDate.getDate() - GSC.DATA_DELAY_DAYS);
  const startDate = new Date(endDate);
  startDate.setDate(startDate.getDate() - 28);

  const dateFormat = d => d.toISOString().split('T')[0];

  const searchResp = await fetch(
    `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        startDate: dateFormat(startDate),
        endDate: dateFormat(endDate),
        dimensions: ['query'],
        rowLimit: 50,
      }),
    }
  );

  if (!searchResp.ok) {
    console.warn('[GSC] Search Analytics query failed:', searchResp.status);
    return null;
  }

  const searchData = await searchResp.json();

  // Also get date-level data for trend calculation
  const dateResp = await fetch(
    `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        startDate: dateFormat(startDate),
        endDate: dateFormat(endDate),
        dimensions: ['date'],
      }),
    }
  );

  let dateData = null;
  if (dateResp.ok) {
    dateData = await dateResp.json();
  }

  // Compute trends from date-level data
  const trends = computeGscTrends(dateData?.rows || []);

  return {
    topQueries: (searchData.rows || []).slice(0, 50).map(r => ({
      query: r.keys[0],
      clicks: r.clicks,
      impressions: r.impressions,
      ctr: r.ctr,
      position: r.position,
    })),
    totalClicks: (searchData.rows || []).reduce((sum, r) => sum + r.clicks, 0),
    totalImpressions: (searchData.rows || []).reduce((sum, r) => sum + r.impressions, 0),
    // Use impression-weighted average position (more accurate than simple average)
    avgPosition: (() => {
      const rows = searchData.rows || [];
      if (rows.length === 0) return null;
      const totalImpr = rows.reduce((s, r) => s + r.impressions, 0);
      if (totalImpr === 0) return null;
      const weightedPos = rows.reduce((s, r) => s + r.position * r.impressions, 0);
      return (weightedPos / totalImpr).toFixed(1);
    })(),
    period: `${dateFormat(startDate)} to ${dateFormat(endDate)}`,
    ...trends,
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * Compute click/impression/position trends from daily GSC data.
 * Compares first half vs second half of the date range.
 */
function computeGscTrends(rows) {
  if (!rows || rows.length < 4) {
    return { clicksTrend: null, impressionsTrend: null, positionTrend: null };
  }

  const mid = Math.floor(rows.length / 2);
  const firstHalf = rows.slice(0, mid);
  const secondHalf = rows.slice(mid);

  const avg = (arr, key) => arr.reduce((s, r) => s + (r[key] || 0), 0) / arr.length;

  const clicksFirst = avg(firstHalf, 'clicks');
  const clicksSecond = avg(secondHalf, 'clicks');
  const impressionsFirst = avg(firstHalf, 'impressions');
  const impressionsSecond = avg(secondHalf, 'impressions');
  const positionFirst = avg(firstHalf, 'position');
  const positionSecond = avg(secondHalf, 'position');

  const pctChange = (before, after) => before > 0 ? ((after - before) / before) * 100 : 0;

  return {
    clicksTrend: parseFloat(pctChange(clicksFirst, clicksSecond).toFixed(1)),
    impressionsTrend: parseFloat(pctChange(impressionsFirst, impressionsSecond).toFixed(1)),
    positionTrend: parseFloat(pctChange(positionFirst, positionSecond).toFixed(1)),
    clicksHistory: rows.map(r => ({ date: r.keys?.[0], value: r.clicks })),
    impressionsHistory: rows.map(r => ({ date: r.keys?.[0], value: r.impressions })),
    positionHistory: rows.map(r => ({ date: r.keys?.[0], value: r.position })),
  };
}

/* ─── Scoring helpers ─────────────────────────────────────── */

function computeHealthScore(shopifyData, analytics) {
  if (!shopifyData) return { score: 0, grade: 'N/A', breakdown: {} };

  const breakdown = {};
  const products = shopifyData.products || [];
  if (products.length === 0) return { score: 0, grade: 'N/A', breakdown };

  // Start at 0 and build up to 100
  let score = 0;

  // Title optimization (0-25 pts)
  const hasTitle = products.filter(p =>
    p.metafields_global_title_tag && p.metafields_global_title_tag.length >= SEO.MIN_TITLE_LENGTH
  ).length;
  breakdown.titles = Math.round((hasTitle / products.length) * SCORING.TITLE_WEIGHT);
  score += breakdown.titles;

  // Description optimization (0-25 pts)
  const hasDesc = products.filter(p =>
    p.metafields_global_description_tag && p.metafields_global_description_tag.length >= SEO.MIN_DESCRIPTION_LENGTH
  ).length;
  breakdown.descriptions = Math.round((hasDesc / products.length) * SCORING.DESCRIPTION_WEIGHT);
  score += breakdown.descriptions;

  // Image alt text (0-20 pts)
  const allImages = products.flatMap(p => p.images || []);
  const withAlt = allImages.filter(i => i.alt && i.alt.length > 0).length;
  breakdown.imageAlts = allImages.length > 0
    ? Math.round((withAlt / allImages.length) * SCORING.IMAGE_ALT_WEIGHT)
    : SCORING.IMAGE_ALT_WEIGHT; // full marks if no images (not a problem)
  score += breakdown.imageAlts;

  // Body content quality (0-15 pts)
  const hasBody = products.filter(p =>
    (p.body_html || '').length >= SEO.MIN_BODY_LENGTH
  ).length;
  breakdown.bodyContent = Math.round((hasBody / products.length) * 15);
  score += breakdown.bodyContent;

  // GSC data bonus (0-15 pts)
  if (analytics?.gscData) {
    breakdown.gscConnected = SCORING.GSC_BONUS;
    score += SCORING.GSC_BONUS;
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

  // Scan ALL products, not just a limited set
  for (const product of shopifyData.products) {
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

/* ─── Service Binding Helper ──────────────────────────────── */

/**
 * Make a request to the backend analytics engine via service binding.
 * Includes shop plan context in X-Shop-Plan header for feature gating.
 *
 * @param {object} env
 * @param {string} path - e.g. '/dashboard/crawl-content'
 * @param {object} [options]
 * @param {string} [options.method='POST']
 * @param {object} [options.body]
 * @param {object} [options.headers]
 * @param {string} [options.planId] - merchant's subscription plan ID for feature gating
 * @param {string} [options.shop] - merchant's shop domain for request context
 * @returns {Promise<object>} parsed JSON response
 */
async function analyticsRequest(env, path, options = {}) {
  if (!env.ANALYTICS_ENGINE) {
    throw new Error('Analytics engine not available');
  }
  const { method = 'POST', body, headers = {}, planId, shop } = options;
  const planHeaders = {};
  if (env.INTERNAL_SECRET) planHeaders['X-Internal-Secret'] = env.INTERNAL_SECRET;
  if (planId) planHeaders[SB_HEADERS.SHOP_PLAN] = planId;
  if (shop) planHeaders[SB_HEADERS.SHOP_DOMAIN] = shop;
  const reqInit = {
    method,
    headers: { 'Content-Type': 'application/json', ...planHeaders, ...headers },
  };
  if (body && method !== 'GET') {
    reqInit.body = JSON.stringify(body);
  }
  const resp = await env.ANALYTICS_ENGINE.fetch(
    new Request(`https://internal${path}`, reqInit)
  );
  if (!resp.ok) {
    const errBody = await resp.text().catch(() => '');
    throw new Error(`Analytics engine error ${resp.status}: ${errBody}`);
  }
  return resp.json();
}

/* ─── Cached data retrieval ────────────────────────────────── */

/**
 * GET /content-audit — Return cached content audit results from last run.
 */
async function getCachedContentAudit(request, env, ctx, auth) {
  const raw = await env.KV_SHOP_DATA.get(shopKey(auth.shop, 'content-audit'));
  if (!raw) {
    return jsonResponse({ success: false, pages: [], message: 'No audit data yet. Run a content audit first.' });
  }
  return jsonResponse(safeJson(raw, { success: false, pages: [] }));
}

/**
 * GET /pagespeed — Return cached PageSpeed results from last run.
 */
async function getCachedPageSpeed(request, env, ctx, auth) {
  const raw = await env.KV_SHOP_DATA.get(shopKey(auth.shop, 'pagespeed-data'));
  if (!raw) {
    return jsonResponse({ success: false, pages: [], message: 'No PageSpeed data yet. Run a test first.' });
  }
  return jsonResponse(safeJson(raw, { success: false, pages: [] }));
}

/**
 * GET /pagespeed/history — Proxy to analytics engine for PageSpeed trend data.
 */
async function getPageSpeedHistory(request, env, ctx, auth) {
  if (!env.ANALYTICS_ENGINE) {
    return jsonResponse({ history: [], message: 'Analytics engine not available' });
  }
  try {
    const result = await analyticsRequest(env, '/dashboard/pagespeed-history', {
      method: 'GET',
      shop: auth.shop,
    });
    return jsonResponse(result);
  } catch (err) {
    // Fallback: return just the latest cached result as a single history entry
    const raw = await env.KV_SHOP_DATA.get(shopKey(auth.shop, 'pagespeed-data'));
    const data = safeJson(raw);
    if (data?.testedAt) {
      return jsonResponse({ history: [data], message: 'Only latest test available' });
    }
    return jsonResponse({ history: [] });
  }
}

/**
 * GET /ai/status — Check AI engine availability before attempting AI operations.
 */
async function getAiStatus(request, env, ctx, auth) {
  if (!env.ANALYTICS_ENGINE) {
    return jsonResponse({
      available: false,
      message: 'Analytics engine service binding not configured',
    });
  }
  try {
    const result = await analyticsRequest(env, '/api/ai/status', {
      method: 'GET',
      shop: auth.shop,
    });
    return jsonResponse({ available: true, ...result });
  } catch (err) {
    return jsonResponse({
      available: false,
      message: 'AI engine unreachable: ' + err.message,
    });
  }
}

/* ─── Tier 1: Content Audit (Deep Crawl) ──────────────────── */

/**
 * POST /content-audit — Crawl the shop's storefront product/page URLs
 * for deep SEO analysis (H1, schema, readability, alt text, etc.)
 */
async function postContentAudit(request, env, ctx, auth) {
  const { shop } = auth;
  const billing = auth.billing;

  // Build URLs from stored shop data
  const shopifyRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'shopify-data'));
  const shopifyData = safeJson(shopifyRaw);
  if (!shopifyData) {
    return errorResponse('No shop data available. Run an extraction first.', 400);
  }

  // Plan-based audit limits
  const maxProducts = billing?.planId === 'pro' ? CONTENT_AUDIT.PRO_PRODUCTS
    : billing?.planId === 'growth' ? CONTENT_AUDIT.GROWTH_PRODUCTS
      : CONTENT_AUDIT.STARTER_PRODUCTS;
  const maxPages = billing?.planId === 'pro' ? CONTENT_AUDIT.PRO_PAGES
    : billing?.planId === 'growth' ? CONTENT_AUDIT.GROWTH_PAGES
      : CONTENT_AUDIT.STARTER_PAGES;

  const urls = [];
  const baseUrl = `https://${shop}`;

  // Product URLs
  (shopifyData.products || []).slice(0, maxProducts).forEach(p => {
    if (p.handle) urls.push(`${baseUrl}/products/${p.handle}`);
  });

  // Page URLs — use plan limit
  (shopifyData.pages || []).slice(0, maxPages).forEach(p => {
    if (p.handle) urls.push(`${baseUrl}/pages/${p.handle}`);
  });

  if (urls.length === 0) {
    return errorResponse('No product or page URLs found to audit', 400);
  }

  try {
    const result = await analyticsRequest(env, '/dashboard/crawl-content', {
      body: { urls },
      planId: billing?.planId,
      shop,
    });

    // Store the audit result per-shop
    await env.KV_SHOP_DATA.put(
      shopKey(shop, 'content-audit'),
      JSON.stringify({ ...result, auditedAt: new Date().toISOString() }),
      { expirationTtl: KV_TTL.ANALYTICS_DATA }
    );

    // Emit content audit event (non-blocking)
    try {
      const { emitShopifyEvent, SHOPIFY_EVENTS } = await import('../platform/events.mjs');
      ctx.waitUntil(emitShopifyEvent(env, SHOPIFY_EVENTS.CONTENT_AUDIT_RUN, {
        domain: shop, pagesAudited: result.pages?.length || 0,
      }, { shop, planId: billing?.planId }));
    } catch { } // non-blocking

    return jsonResponse(result);
  } catch (err) {
    console.error(`[content-audit] Failed for ${shop}:`, err.message);
    return errorResponse('Content audit failed: ' + err.message, 502);
  }
}

/* ─── Tier 1: Conversational AI ───────────────────────────── */

/**
 * POST /ai-chat — Ask questions about your shop's SEO data.
 * Injects shop-specific context so the AI has relevant data.
 */
async function postAiChat(request, env, ctx, auth) {
  const { shop } = auth;

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse('Invalid JSON body', 400);
  }

  if (!body.message || typeof body.message !== 'string') {
    return errorResponse('message is required', 400);
  }

  // Build shop-specific context for the AI
  const [analyticsRaw, shopifyRaw, auditRaw] = await Promise.all([
    env.KV_SHOP_DATA.get(shopKey(shop, 'analytics-data')),
    env.KV_SHOP_DATA.get(shopKey(shop, 'shopify-data')),
    env.KV_SHOP_DATA.get(shopKey(shop, 'content-audit')),
  ]);

  const analytics = safeJson(analyticsRaw);
  const shopifyData = safeJson(shopifyRaw);
  const contentAudit = safeJson(auditRaw);

  // Build rich context about the shop for the AI
  const shopContext = {
    shop,
    totalProducts: shopifyData?.products?.length || 0,
    totalPages: shopifyData?.pages?.length || 0,
    healthScore: analytics?.healthScore || null,
    recommendations: (analytics?.recommendations || []).slice(0, 10).map(r => ({
      title: r.title, category: r.category, priority: r.priority, status: r.status,
    })),
    contentAuditSummary: contentAudit ? {
      pagesAnalyzed: contentAudit.pagesAnalyzed,
      totalIssues: contentAudit.totalIssues,
    } : null,
    productSamples: (shopifyData?.products || []).slice(0, 5).map(p => ({
      title: p.title,
      handle: p.handle,
      hasSeoTitle: !!(p.metafields_global_title_tag),
      hasSeoDesc: !!(p.metafields_global_description_tag),
      imageCount: (p.images || []).length,
      missingAlts: (p.images || []).filter(i => !i.alt).length,
    })),
  };

  try {
    const result = await analyticsRequest(env, '/api/ai/chat', {
      body: {
        message: body.message,
        history: body.history || [],
        // Inject shop context so the AI engine can reason about this specific store
        shopContext,
      },
      planId: auth.billing?.planId,
      shop,
    });

    return jsonResponse(result);
  } catch (err) {
    console.error(`[ai-chat] Failed for ${shop}:`, err.message);
    return errorResponse('AI chat failed: ' + err.message, 502);
  } finally {
    // Emit AI chat usage event (non-blocking)
    try {
      const { emitShopifyEvent, SHOPIFY_EVENTS } = await import('../platform/events.mjs');
      emitShopifyEvent(env, SHOPIFY_EVENTS.AI_CHAT_USED, {
        messageLength: body.message?.length || 0,
        hasHistory: (body.history || []).length > 0,
      }, { shop, planId: auth.billing?.planId }).catch(() => { }); /* silent: platform event bus */
    } catch { } // non-blocking
  }
}

/* ─── Tier 1: PageSpeed / Core Web Vitals ─────────────────── */

/**
 * POST /pagespeed — Run Google PageSpeed Insights on shop URLs.
 * Available to all plans (Starter gets 1/day, Pro gets 20/day).
 */
async function postPageSpeed(request, env, ctx, auth) {
  const { shop } = auth;
  const billing = auth.billing || {};

  // Check daily limit
  const today = new Date().toISOString().slice(0, 10);
  const counterKey = shopKey(shop, `pagespeed-tests:${today}`);
  const countRaw = await env.KV_SHOP_DATA.get(counterKey);
  const count = parseInt(countRaw || '0', 10);
  const maxTests = billing?.limits?.pageSpeedTestsPerDay || 1;

  if (count >= maxTests) {
    return jsonResponse({
      error: 'Daily PageSpeed test limit reached',
      limit: maxTests,
      used: count,
      plan: billing.planId,
    }, 429);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  // Build URLs to test
  let urls = body.urls || [];
  if (urls.length === 0) {
    const shopifyRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'shopify-data'));
    const shopifyData = safeJson(shopifyRaw);
    const baseUrl = `https://${shop}`;
    urls = [baseUrl]; // Always test homepage
    (shopifyData?.products || []).slice(0, 4).forEach(p => {
      if (p.handle) urls.push(`${baseUrl}/products/${p.handle}`);
    });
  }

  // Cap URLs based on plan
  const maxUrls = billing.planId === 'pro' ? 10 : billing.planId === 'growth' ? 5 : 3;
  urls = urls.slice(0, maxUrls);

  try {
    const result = await analyticsRequest(env, '/dashboard/pagespeed-test', {
      body: { urls, strategy: body.strategy || 'mobile' },
    });

    // Increment daily counter
    await env.KV_SHOP_DATA.put(counterKey, String(count + 1), { expirationTtl: 86400 });

    // Store result per-shop
    await env.KV_SHOP_DATA.put(
      shopKey(shop, 'pagespeed-data'),
      JSON.stringify({ ...result, testedAt: new Date().toISOString() }),
      { expirationTtl: KV_TTL.ANALYTICS_DATA }
    );

    return jsonResponse(result);
  } catch (err) {
    console.error(`[pagespeed] Failed for ${shop}:`, err.message);
    return errorResponse('PageSpeed test failed: ' + err.message, 502);
  }
}

/* ─── Tier 2: Content Rewrites ────────────────────────────── */

/**
 * GET /content-rewrites — Get stored AI content rewrite suggestions.
 */
async function getContentRewrites(request, env, ctx, auth) {
  const raw = await env.KV_SHOP_DATA.get(shopKey(auth.shop, 'content-rewrites'));
  const data = safeJson(raw, { rewrites: [] });
  return jsonResponse(data);
}

/**
 * POST /content-rewrites/generate — Generate AI title/description rewrites
 * based on content audit data. Requires running content audit first.
 */
async function postGenerateRewrites(request, env, ctx, auth) {
  const { shop } = auth;

  // Need content audit data to generate rewrites from
  const auditRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'content-audit'));
  const shopifyRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'shopify-data'));
  const shopifyData = safeJson(shopifyRaw);
  const auditData = safeJson(auditRaw);

  // Build pages data from shopify products for rewriting
  const pages = (shopifyData?.products || []).slice(0, 20).map(p => ({
    url: `https://${shop}/products/${p.handle}`,
    title: p.metafields_global_title_tag || p.title || '',
    description: p.metafields_global_description_tag || '',
    wordCount: (p.body_html || '').replace(/<[^>]+>/g, ' ').trim().split(/\s+/).length,
    // Include audit data if available
    ...(auditData?.pages?.find(a => a.url?.includes(p.handle)) || {}),
  }));

  if (pages.length === 0) {
    return errorResponse('No products available for rewriting', 400);
  }

  try {
    const result = await analyticsRequest(env, '/api/ai/generate-rewrites', {
      body: { pages },
      shop,
    });

    // Store rewrites per-shop
    if (result.rewrites && result.rewrites.length > 0) {
      await env.KV_SHOP_DATA.put(
        shopKey(shop, 'content-rewrites'),
        JSON.stringify({ rewrites: result.rewrites, generatedAt: new Date().toISOString() }),
        { expirationTtl: KV_TTL.ANALYTICS_DATA }
      );
    }

    return jsonResponse(result);
  } catch (err) {
    console.error(`[content-rewrites] Failed for ${shop}:`, err.message);
    return errorResponse('Rewrite generation failed: ' + err.message, 502);
  }
}

/**
 * POST /content-rewrites/approve — Approve a content rewrite.
 */
async function postApproveRewrite(request, env, ctx, auth) {
  let body;
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON', 400); }
  if (!body.rewriteId) return errorResponse('rewriteId is required', 400);

  const raw = await env.KV_SHOP_DATA.get(shopKey(auth.shop, 'content-rewrites'));
  const data = safeJson(raw, { rewrites: [] });
  const idx = data.rewrites.findIndex(r => r.id === body.rewriteId);
  if (idx === -1) return errorResponse('Rewrite not found', 404);

  data.rewrites[idx].status = 'approved';
  data.rewrites[idx].approvedAt = new Date().toISOString();
  await env.KV_SHOP_DATA.put(shopKey(auth.shop, 'content-rewrites'), JSON.stringify(data), { expirationTtl: KV_TTL.ANALYTICS_DATA });

  return jsonResponse({ success: true, message: 'Rewrite approved' });
}

/**
 * POST /content-rewrites/reject — Reject a content rewrite with optional feedback.
 */
async function postRejectRewrite(request, env, ctx, auth) {
  let body;
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON', 400); }
  if (!body.rewriteId) return errorResponse('rewriteId is required', 400);

  const raw = await env.KV_SHOP_DATA.get(shopKey(auth.shop, 'content-rewrites'));
  const data = safeJson(raw, { rewrites: [] });
  const idx = data.rewrites.findIndex(r => r.id === body.rewriteId);
  if (idx === -1) return errorResponse('Rewrite not found', 404);

  data.rewrites[idx].status = 'rejected';
  data.rewrites[idx].rejectedAt = new Date().toISOString();
  if (body.feedback) data.rewrites[idx].rejectionFeedback = body.feedback;
  await env.KV_SHOP_DATA.put(shopKey(auth.shop, 'content-rewrites'), JSON.stringify(data), { expirationTtl: KV_TTL.ANALYTICS_DATA });

  return jsonResponse({ success: true, message: 'Rewrite rejected' });
}

/* ─── Tier 2: AI Schema Generation ────────────────────────── */

/**
 * POST /schema-generate — Generate ready-to-paste JSON-LD schema markup
 * (Product, FAQ, HowTo) for the shop's pages/products.
 */
async function postSchemaGenerate(request, env, ctx, auth) {
  const { shop } = auth;

  let body;
  try { body = await request.json(); } catch { body = {}; }

  // Build page data for schema generation
  const shopifyRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'shopify-data'));
  const shopifyData = safeJson(shopifyRaw);

  // Read shop currency from settings or default to USD
  const settingsRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'settings'));
  const settings = safeJson(settingsRaw, {});
  const shopCurrency = settings.currency || shopifyData?.currency || 'USD';

  const buildProductData = (product) => ({
    url: `https://${shop}/products/${product.handle}`,
    title: product.metafields_global_title_tag || product.title || '',
    description: product.metafields_global_description_tag || '',
    body: (product.body_html || '').replace(/<[^>]+>/g, ' ').trim().slice(0, 500),
    type: 'product',
    productData: {
      name: product.title,
      price: product.variants?.[0]?.price || '',
      currency: shopCurrency,
      images: (product.images || []).map(i => i.src),
      sku: product.variants?.[0]?.sku || '',
      availability: product.status === 'active' ? 'InStock' : 'OutOfStock',
    },
  });

  const pages = (body.productHandles || []).map(handle => {
    const product = (shopifyData?.products || []).find(p => p.handle === handle);
    if (!product) return null;
    return buildProductData(product);
  }).filter(Boolean);

  // If no specific products requested, use top products without schema
  if (pages.length === 0) {
    (shopifyData?.products || []).slice(0, 5).forEach(product => {
      pages.push(buildProductData(product));
    });
  }

  if (pages.length === 0) {
    return errorResponse('No products available for schema generation', 400);
  }

  try {
    const result = await analyticsRequest(env, '/api/ai/generate-schema', {
      body: { pages, schemaTypes: body.schemaTypes || ['Product'], enhance: true },
      shop,
    });

    // Store schemas per-shop
    if (result.success) {
      await env.KV_SHOP_DATA.put(
        shopKey(shop, 'generated-schemas'),
        JSON.stringify({ ...result, generatedAt: new Date().toISOString() }),
        { expirationTtl: KV_TTL.ANALYTICS_DATA }
      );
    }

    return jsonResponse(result);
  } catch (err) {
    console.error(`[schema-generate] Failed for ${shop}:`, err.message);
    return errorResponse('Schema generation failed: ' + err.message, 502);
  }
}

/* ─── Tier 2: Recommendation Lifecycle ────────────────────── */

/**
 * POST /recommendations/:id/:action — Start, complete, or dismiss a recommendation.
 * Actions: start, complete, dismiss
 */
async function postRecommendationAction(request, env, ctx, auth) {
  const { shop } = auth;
  const url = new URL(request.url);
  const path = url.pathname.replace('/shopify/api', '');
  const match = path.match(/^\/recommendations\/([^/]+)\/(start|complete|dismiss)$/);
  if (!match) return errorResponse('Invalid recommendation action', 400);

  const [, recId, action] = match;

  let body;
  try { body = await request.json(); } catch { body = {}; }

  // Load current recommendations from analytics data (re-read to minimize race window)
  const analyticsRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'analytics-data'));
  const analytics = safeJson(analyticsRaw, {});
  const recommendations = Array.isArray(analytics?.recommendations) ? [...analytics.recommendations] : [];
  const recIndex = recommendations.findIndex(r => r.id === recId);

  if (recIndex === -1) {
    return errorResponse('Recommendation not found', 404);
  }

  // Clone to avoid mutating the original before save succeeds
  const rec = { ...recommendations[recIndex] };

  // Update recommendation status
  const now = new Date().toISOString();
  switch (action) {
    case 'start':
      rec.status = 'in-progress';
      rec.startedAt = now;
      rec.baseline = {
        healthScore: analytics?.healthScore?.score || null,
        timestamp: now,
      };
      break;
    case 'complete':
      rec.status = 'completed';
      rec.completedAt = now;
      rec.completionNote = body.note || '';
      break;
    case 'dismiss':
      rec.status = 'dismissed';
      rec.dismissedAt = now;
      rec.dismissReason = body.reason || '';
      break;
  }

  // Replace entry and save atomically
  recommendations[recIndex] = rec;
  const updatedAnalytics = { ...analytics, recommendations };
  await env.KV_SHOP_DATA.put(
    shopKey(shop, 'analytics-data'),
    JSON.stringify(updatedAnalytics),
    { expirationTtl: KV_TTL.ANALYTICS_DATA }
  );

  // Track in the lifecycle log
  const logKey = shopKey(shop, 'recommendation-log');
  const logRaw = await env.KV_SHOP_DATA.get(logKey);
  const log = safeJson(logRaw, []);
  log.push({ recId, action, timestamp: now, note: body.note || body.reason || '' });
  await env.KV_SHOP_DATA.put(logKey, JSON.stringify(log.slice(-200)), { expirationTtl: KV_TTL.PERSISTENT });

  // Sync with analytics engine action tracking (best-effort)
  if (env.ANALYTICS_ENGINE) {
    const actionMap = { start: 'act', complete: 'complete', dismiss: 'dismiss' };
    const engineAction = actionMap[action] || action;
    try {
      await analyticsRequest(env, `/api/actions/${engineAction}/${recId}`, {
        method: 'POST',
        body: { shop, note: body.note || body.reason || '' },
        shop,
      });
    } catch (syncErr) {
      console.warn(`[recommendations] Analytics engine sync failed for ${recId}:`, syncErr.message);
    }
  }

  return jsonResponse({ success: true, recommendation: rec, action });
}

/* ─── Tier 2: Impact Measurement ──────────────────────────── */

/**
 * GET /impact — Get impact measurement data showing before/after
 * results for completed recommendations.
 */
async function getImpact(request, env, ctx, auth) {
  const { shop } = auth;

  const [analyticsRaw, logRaw] = await Promise.all([
    env.KV_SHOP_DATA.get(shopKey(shop, 'analytics-data')),
    env.KV_SHOP_DATA.get(shopKey(shop, 'recommendation-log')),
  ]);

  const analytics = safeJson(analyticsRaw);
  const log = safeJson(logRaw, []);

  const recommendations = analytics?.recommendations || [];
  const completed = recommendations.filter(r => r.status === 'completed');
  const inProgress = recommendations.filter(r => r.status === 'in-progress');
  const dismissed = recommendations.filter(r => r.status === 'dismissed');

  // Calculate impact for completed recommendations
  const impacts = completed.map(rec => {
    const baselineScore = rec.baseline?.healthScore || 0;
    const currentScore = analytics?.healthScore?.score || 0;
    return {
      id: rec.id,
      title: rec.title,
      category: rec.category,
      completedAt: rec.completedAt,
      baselineScore,
      currentScore,
      scoreDelta: currentScore - baselineScore,
    };
  });

  return jsonResponse({
    summary: {
      totalRecommendations: recommendations.length,
      completed: completed.length,
      inProgress: inProgress.length,
      dismissed: dismissed.length,
      pending: recommendations.filter(r => !r.status || r.status === 'active').length,
    },
    impacts,
    recentActions: log.slice(-20).reverse(),
    currentHealthScore: analytics?.healthScore?.score || 0,
  });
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
            ...(env.INTERNAL_SECRET ? { 'X-Internal-Secret': env.INTERNAL_SECRET } : {}),
            [SB_HEADERS.SHOP_DOMAIN]: auth.shop,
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
    try {
      return jsonResponse(JSON.parse(raw));
    } catch (_) {
      return jsonResponse({ templates: [], stats: { ready: false, totalRecords: 0, minimumRequired: 5 }, error: 'Cached data corrupted' });
    }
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

  let data;
  try { data = JSON.parse(raw); } catch (_) {
    return jsonResponse({ template: null, evaluation: null, message: 'Cached data corrupted.' });
  }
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

  let data2;
  try { data2 = JSON.parse(raw); } catch (_) {
    return jsonResponse({ evaluation: null, message: 'Cached data corrupted.' });
  }
  const template2 = data2.templates?.find(t => t.entityType === entityType);
  if (!template2) {
    return jsonResponse({ evaluation: null, message: `No template for ${entityType}.` });
  }

  // Inline evaluation (matches evaluateContent from template-generator.mjs)
  const evaluated = (template2.items || []).map(item => {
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
    template: { entityType: template2.entityType, label: template2.label },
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

/* ─── New Phase 1-3 route handlers ────────────────────────── */

async function getInsightCard(request, env, ctx, auth) {
  const { handleInsightCard } = await import('../sharing/insight-cards.mjs');
  return handleInsightCard(auth.shop, new URL(request.url), env);
}

async function getAIVisibility(request, env, ctx, auth) {
  const { handleAIVisibilityReport } = await import('../analytics/ai-visibility.mjs');
  return handleAIVisibilityReport(auth.shop, env);
}

async function getShares(request, env, ctx, auth) {
  const { handleListShares } = await import('../sharing/share-links.mjs');
  return handleListShares(auth.shop, env);
}

async function postCreateShare(request, env, ctx, auth) {
  let body;
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON', 400); }
  const { handleCreateShare } = await import('../sharing/share-links.mjs');
  return handleCreateShare(auth.shop, body, env);
}

async function getFlowTriggers(request, env, ctx, auth) {
  const { handleGetFlowTriggers } = await import('../flow/connector.mjs');
  return handleGetFlowTriggers(auth.shop, env);
}

async function getAlerts(request, env, ctx, auth) {
  const { handleGetAlerts } = await import('../flow/connector.mjs');
  return handleGetAlerts(auth.shop, env);
}

async function postFlowAction(request, env, ctx, auth) {
  let body;
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON', 400); }
  const { handleFlowAction } = await import('../flow/connector.mjs');
  const response = await handleFlowAction(auth.shop, body, env);

  // Emit flow triggered event (non-blocking)
  try {
    const { emitShopifyEvent, SHOPIFY_EVENTS } = await import('../platform/events.mjs');
    ctx.waitUntil(emitShopifyEvent(env, SHOPIFY_EVENTS.FLOW_TRIGGERED, {
      domain: auth.shop, actionType: body?.action_handle || body?.action || 'unknown',
    }, { shop: auth.shop, planId: auth.billing?.planId }));
  } catch { } // non-blocking

  return response;
}

async function postMetafieldWrite(request, env, ctx, auth) {
  let body;
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON', 400); }
  const { handleMetafieldWrite } = await import('../metafields/writer.mjs');
  return handleMetafieldWrite(auth.shop, body, env);
}

async function postBulkMetafieldWrite(request, env, ctx, auth) {
  let body;
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON', 400); }
  const { handleBulkMetafieldWrite } = await import('../metafields/writer.mjs');
  return handleBulkMetafieldWrite(auth.shop, body, env);
}

async function postAutoGenerateMeta(request, env, ctx, auth) {
  const { handleAutoGenerateMeta } = await import('../metafields/writer.mjs');
  return handleAutoGenerateMeta(auth.shop, env);
}

async function getMetafieldHistory(request, env, ctx, auth) {
  const { handleMetafieldHistory } = await import('../metafields/writer.mjs');
  return handleMetafieldHistory(auth.shop, env);
}

async function getLaunchReports(request, env, ctx, auth) {
  const { handleGetLaunchReports } = await import('../agents/product-launch.mjs');
  return handleGetLaunchReports(auth.shop, env);
}

async function postMcp(request, env, ctx, auth) {
  let body;
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON', 400); }
  const { handleMcpRequest } = await import('../mcp/server.mjs');
  return handleMcpRequest(auth.shop, body, env);
}

async function getCaseStudy(request, env, ctx, auth) {
  const { handleCaseStudy } = await import('../marketing/case-studies.mjs');
  return handleCaseStudy(auth.shop, env);
}

async function getAgencyDashboard(request, env, ctx, auth) {
  const { handleAgencyDashboard } = await import('../dashboard/agency.mjs');
  return handleAgencyDashboard(auth.shop, env);
}

async function postAgencyRegister(request, env, ctx, auth) {
  let body;
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON', 400); }
  const { handleAgencyRegister } = await import('../dashboard/agency.mjs');
  return handleAgencyRegister(auth.shop, body, env);
}

async function postAgencyAddStore(request, env, ctx, auth) {
  let body;
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON', 400); }
  const { handleAgencyAddStore } = await import('../dashboard/agency.mjs');
  return handleAgencyAddStore(auth.shop, body, env);
}

async function postAgencyRemoveStore(request, env, ctx, auth) {
  let body;
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON', 400); }
  const { handleAgencyRemoveStore } = await import('../dashboard/agency.mjs');
  return handleAgencyRemoveStore(auth.shop, body, env);
}

async function getLinkedInContent(request, env, ctx, auth) {
  const { handleLinkedInContent } = await import('../marketing/linkedin-content.mjs');
  return handleLinkedInContent(auth.shop, new URL(request.url), env);
}

async function getLinkedInHistory(request, env, ctx, auth) {
  const { handleLinkedInHistory } = await import('../marketing/linkedin-content.mjs');
  return handleLinkedInHistory(auth.shop, env);
}

async function getImprovementSummary(request, env, ctx, auth) {
  const { getImprovementSummary: getSummary } = await import('../improvements/records.mjs');
  const summary = await getSummary(auth.shop, env);
  return jsonResponse(summary);
}

export {
  matchRoute, computeHealthScore, extractTopOpportunities, scoreProduct,
  refreshShopData, handleGscCallback, analyticsRequest,
  postContentAudit, postAiChat, postPageSpeed, getContentRewrites,
  postGenerateRewrites, postApproveRewrite, postRejectRewrite,
  postSchemaGenerate, postRecommendationAction, getImpact,
  getCachedContentAudit, getCachedPageSpeed, getPageSpeedHistory, getAiStatus,
};
