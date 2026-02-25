/**
 * User Cockpit — OAuth-authenticated user's own data view
 *
 * GET /my — Full user cockpit with GSC data, AI enrichment, billing UI
 *
 * Flow:
 *   1. Check OAuth status → if not connected, serve auth-gate page
 *   2. Get user's verified GSC sites → let them pick (or auto-select single site)
 *   3. Fetch GSC search analytics using their OAuth token
 *   4. Shape into consolidatedData format
 *   5. Feed into the exact same renderCockpit() pipeline
 *   5b. Cache consolidated data + load/trigger background AI enrichment (platform key, free)
 */

import { getSessionUser, userSiteId, getRememberedEmail } from './session.mjs';
import { serveAuthGatePage } from './auth-gate-page.mjs';
import { serveLoadingPage } from './loading-page.mjs';
import { checkSubscriptionStatus } from './payment-handler.mjs';
import { logJourneyEvent, JOURNEY_EVENTS } from './journey-tracker.mjs';
import { buildSetupStatusBanner, buildCreditBadge, buildSupportFooter, buildUpgradeNudge } from './cockpit-ui-components.mjs';
import { serveSitePickerPage } from './user-pages.mjs';
import { precomputeAndCache, loadPrecomputed } from './cockpit-precompute.mjs';
import { CockpitQueryParamsSchema } from '../validation/schemas.mjs';
import { buildContracts } from '../contracts/index.mjs';
import { TTL } from '../config/ttl.mjs';
import { PLATFORM_DEFAULTS } from '../config/brand.mjs';
import { GSC_API } from '../config/api-constants.mjs';

// ─── AI Enrichment Helpers ───────────────────────────────────────────────────

/** Check if cached AI result is stale (>6 hours old). */
function _isCacheStale(cachedResult) {
  if (!cachedResult?.timestamp) return true;
  const age = Date.now() - new Date(cachedResult.timestamp).getTime();
  return age > 6 * 60 * 60 * 1000;
}

/** Build a compact analytics context for the AI prompt. */
function _buildAnalysisContext(consolidatedData) {
  if (!consolidatedData) return {};
  const c = consolidatedData;
  const summary = c.summary || c.gscSummary || {};
  const queries = (c.queries || c.topQueries || []).slice(0, 20);
  const pages = (c.pages || c.topPages || []).slice(0, 10);
  const dailyTotals = (c.dailyTotals || []).slice(-14);
  return {
    summary: {
      totalClicks: summary.totalClicks || summary.clicks || 0,
      totalImpressions: summary.totalImpressions || summary.impressions || 0,
      avgCtr: summary.avgCtr || summary.ctr || 0,
      avgPosition: summary.avgPosition || summary.position || 0,
    },
    topKeywords: queries.map(q => ({
      query: q.query, clicks: q.clicks, impressions: q.impressions,
      ctr: Math.round((q.ctr || 0) * 10000) / 100,
      position: Math.round((q.position || 0) * 10) / 10,
    })),
    topPages: pages.map(p => ({
      page: p.page, clicks: p.clicks, impressions: p.impressions,
    })),
    trend: dailyTotals.length > 1 ? {
      first7d: dailyTotals.slice(0, 7).reduce((s, d) => s + (d.clicks || 0), 0),
      last7d: dailyTotals.slice(-7).reduce((s, d) => s + (d.clicks || 0), 0),
    } : null,
  };
}

/** Extract the first sentence/headline from AI response text. */
function _extractHeadline(text) {
  if (!text) return null;
  const lines = text.split('\n').filter(l => l.trim());
  if (lines.length > 0) {
    return lines[0].replace(/^[#*\-\s]+/, '').trim().slice(0, 200);
  }
  return null;
}

/** Extract recommendation bullet points from AI response text.
 *  Returns objects compatible with ranking-engine expectations:
 *  { id, title, explanation, priority, complexity, timeToImplement }
 */
function _extractRecommendations(text) {
  if (!text) return [];
  const recs = [];
  const lines = text.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^[\d]+[.)]\s|^[-*•]\s/.test(trimmed)) {
      const cleaned = trimmed.replace(/^[\d]+[.)]\s*|^[-*•]\s*/, '').trim();
      // Strip leading markdown bold markers: **text** → text
      const title = cleaned.replace(/^\*\*(.+?)\*\*\s*[-–—:]?\s*/, '$1 — ').replace(/\s*[-–—]\s*$/, '').trim();
      if (cleaned.length > 10 && cleaned.length < 500) {
        recs.push({
          id: `ai-rec-${recs.length + 1}`,
          title: title.length > 120 ? title.slice(0, 117) + '…' : title,
          explanation: cleaned,
          priority: recs.length < 1 ? 'critical' : recs.length < 3 ? 'high' : 'medium',
          complexity: 'medium',
          timeToImplement: '30-60 min',
        });
      }
    }
  }
  return recs.slice(0, 10);
}

// ─── Main Handler ────────────────────────────────────────────────────────────

export async function handleUserCockpit(request, env, tenant, ctx = null) {
  const url = new URL(request.url);
  const workerUrl = url.origin;

  try {
    // ── 0. Validate query parameters ──────────────────────────────────
    let queryParams;
    try {
      const params = Object.fromEntries(url.searchParams);
      queryParams = CockpitQueryParamsSchema.parse(params);
    } catch (err) {
      return serveAuthGatePage(request, { 
        errorMessage: `Invalid parameters: ${err.message}` 
      });
    }

    // ── 1. Check session cookie → per-user auth ───────────────────────
    const sessionUser = await getSessionUser(request, env);
    if (!sessionUser) {
      // Check for remember-me cookie → show lightweight welcome-back page
      const rememberedEmail = getRememberedEmail(request);
      if (rememberedEmail) {
        logJourneyEvent(env, rememberedEmail, JOURNEY_EVENTS.WELCOME_BACK_VIEWED, { page: '/my' }).catch(() => {});
      } else {
        logJourneyEvent(env, 'anonymous', JOURNEY_EVENTS.AUTH_GATE_VIEWED, { page: '/my' }).catch(() => {});
      }
      return serveAuthGatePage(request, { rememberedEmail });
    }

    const userTenant = { ...tenant, siteId: userSiteId(sessionUser.email) };
    const { OAuthIntegration } = await import('../oauth/oauth-integration.mjs');
    const oauth = new OAuthIntegration(env, userTenant);

    let accessToken;
    try {
      accessToken = await oauth.getAccessToken('gsc');
    } catch (tokenErr) {
      console.warn('[UserCockpit] Token retrieval failed:', tokenErr.message);
      accessToken = null;
    }

    // ── Cache-first fast-path: skip Google API validation if fresh data exists ─
    // This avoids unnecessary API calls on every page load and handles cases
    // where tokens may be expired but we have recent cached data to serve.
    const userKvPrefix = `user:${sessionUser.email}`;
    let consolidatedData = null;
    let siteUrl = url.searchParams.get('site');
    const days = parseInt(url.searchParams.get('days') || '90', 10);
    const forceRefresh = url.searchParams.get('refresh') === '1';
    let usedCacheFastPath = false;

    if (!forceRefresh) {
      try {
        const cached = await env.KV_ANALYTICS.get(`${userKvPrefix}:latest-consolidated`, 'json');
        if (cached?.cachedAt && cached?.data) {
          const ageMs = Date.now() - cached.cachedAt;
          if (ageMs < 4 * 60 * 60 * 1000) { // 4 hours
            consolidatedData = cached.data;
            // Ensure metadata fallback so freshness indicator works even with legacy cache
            if (!consolidatedData.metadata) {
              consolidatedData.metadata = { extractedAt: new Date(cached.cachedAt).toISOString() };
            }
            consolidatedData.cachedAt = cached.cachedAt;
            siteUrl = cached.siteUrl || siteUrl;
            usedCacheFastPath = true;
            console.log(`[UserCockpit] ✓ Cache fast-path (${Math.round(ageMs / 60000)}m old) for ${sessionUser.email}`);
          }
        }
      } catch (cacheErr) {
        console.warn('[UserCockpit] Cache fast-path read failed:', cacheErr.message);
      }
    }

    // Only gate on missing accessToken if we don't have cached data
    if (!accessToken && !usedCacheFastPath) {
      return serveAuthGatePage(request);
    }

    // ── Helper: call Google API with auto-refresh retry on 401/403 ────
    const _fetchGoogleWithRetry = async (apiUrl, fetchOpts = {}) => {
      const doFetch = (token) => fetch(apiUrl, {
        ...fetchOpts,
        headers: { ...fetchOpts.headers, 'Authorization': `Bearer ${token}` }
      });

      let resp = await doFetch(accessToken);

      if (resp.status === 401 || resp.status === 403) {
        console.warn(`[UserCockpit] Google API returned ${resp.status}, attempting token refresh…`);
        try {
          const { TokenManager } = await import('../oauth/token-manager.mjs');
          const manager = new TokenManager(env, userTenant.siteId, 'gsc');
          const oauthConfig = userTenant.getOAuthConfig?.('gsc') || userTenant.oauth?.google?.gsc;
          await manager.forceRefresh({
            clientId: oauthConfig?.clientId || env.GOOGLE_CLIENT_ID,
            clientSecret: oauthConfig?.clientSecret || env.GOOGLE_CLIENT_SECRET
          });
          const fresh = await oauth.getAccessToken('gsc');
          if (fresh) {
            accessToken = fresh;
            resp = await doFetch(accessToken);
            if (resp.ok) {
              console.log('[UserCockpit] ✓ Token refresh resolved the issue');
            }
          }
        } catch (refreshErr) {
          console.error('[UserCockpit] Token refresh failed:', refreshErr.message);
        }
      }

      return resp;
    };

    // ── 2. Resolve target site ────────────────────────────────────────
    // Skip Google API validation if we already have fresh cached data
    if (!usedCacheFastPath) {

    if (!siteUrl) {
      const sitesResp = await _fetchGoogleWithRetry(GSC_API.BASE_URL);

      if (!sitesResp.ok) {
        const statusCode = sitesResp.status;
        let googleError = '';
        try { googleError = await sitesResp.text(); } catch (e) { console.warn('[UserCockpit] Non-critical error:', e.message || e); }
        console.error(`[UserCockpit] Sites API error ${statusCode}:`, googleError);

        if (statusCode === 401 || statusCode === 403) {
          const reconnectUrl = `${workerUrl}/api/oauth/google/initiate?provider=gsc&returnUrl=${encodeURIComponent(url.pathname + url.search)}`;
          return serveAuthGatePage(request, {
            errorMessage: `Your Google session has expired or permissions have changed. Please reconnect your account to continue.`,
            reconnectUrl
          });
        }
        return serveAuthGatePage(request, {
          errorMessage: 'Unable to reach Google Search Console right now. Please try again in a moment or reconnect.',
          reconnectUrl: `${workerUrl}/api/oauth/google/initiate?provider=gsc&returnUrl=${encodeURIComponent(url.pathname)}`
        });
      }

      const sitesData = await sitesResp.json();
      const sites = (sitesData.siteEntry || []).filter(
        s => s.permissionLevel !== 'siteUnverifiedUser'
      );

      if (sites.length === 0) {
        return serveAuthGatePage(request, {
          errorMessage: 'No verified sites found in your Google Search Console. You need to add and verify at least one site at search.google.com/search-console before connecting.',
          reconnectUrl: `${workerUrl}/api/oauth/google/initiate?provider=gsc&returnUrl=${encodeURIComponent(url.pathname)}`
        });
      }

      if (sites.length > 1) {
        return serveSitePickerPage(request, env, sites);
      }

      siteUrl = sites[0].siteUrl;
    } else {
      const validateResp = await _fetchGoogleWithRetry(
        `${GSC_API.BASE_URL}/${encodeURIComponent(siteUrl)}`
      );
      if (!validateResp.ok) {
        const statusCode = validateResp.status;
        console.warn(`[UserCockpit] Site validation failed for ${siteUrl}: ${statusCode}`);
        if (statusCode === 401 || statusCode === 403) {
          return serveAuthGatePage(request, {
            errorMessage: 'Your Google session has expired or permissions have changed. Please reconnect to continue viewing your data.',
            reconnectUrl: `${workerUrl}/api/oauth/google/initiate?provider=gsc&returnUrl=${encodeURIComponent(url.pathname + url.search)}`
          });
        }
        if (statusCode === 404) {
          return serveAuthGatePage(request, {
            errorMessage: `The site "${siteUrl}" was not found in your Google Search Console. It may have been removed. Please reconnect to select a different site.`,
            reconnectUrl: `${workerUrl}/api/oauth/google/initiate?provider=gsc&returnUrl=${encodeURIComponent('/my')}`
          });
        }
      }
    }

    } // end !usedCacheFastPath

    // ── 3. Check cache before fetching fresh GSC data ─────────────────
    if (!consolidatedData && !forceRefresh) {
      try {
        const cached = await env.KV_ANALYTICS.get(`${userKvPrefix}:latest-consolidated`, 'json');
        if (cached?.cachedAt && cached?.siteUrl === siteUrl && cached?.days === days) {
          const ageMs = Date.now() - cached.cachedAt;
          if (ageMs < 4 * 60 * 60 * 1000) { // 4 hours
            consolidatedData = cached.data;
            // Ensure metadata fallback so freshness indicator works even with legacy cache
            if (!consolidatedData.metadata) {
              consolidatedData.metadata = { extractedAt: new Date(cached.cachedAt).toISOString() };
            }
            consolidatedData.cachedAt = cached.cachedAt;
            console.log(`[UserCockpit] ✓ Cache hit (${Math.round(ageMs / 60000)}m old) for ${sessionUser.email}`);
          }
        }
      } catch (cacheErr) {
        console.warn('[UserCockpit] Cache read failed:', cacheErr.message);
      }
    }

    if (!consolidatedData) {

    // Show loading interstitial on first visit (no cache) — async fetch in background
    const isFirstLoad = url.searchParams.get('_loading') !== '1';
    if (isFirstLoad && ctx && ctx.waitUntil) {
      // Kick off background GSC fetch so cockpit-data API can serve it
      const siteDomain = siteUrl.replace(/^(sc-domain:|https?:\/\/)/, '').replace(/\/$/, '');
      logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.LOADING_PAGE_SHOWN, { page: '/my', detail: siteDomain }).catch(() => {});
      ctx.waitUntil((async () => {
        try {
          const { fetchGSCData } = await import('./gsc-fetcher.mjs');
          const data = await fetchGSCData(siteUrl, accessToken, days, env);
          await env.KV_ANALYTICS.put(
            `${userKvPrefix}:latest-consolidated`,
            JSON.stringify({ data, cachedAt: Date.now(), siteUrl, days }),
            { expirationTtl: TTL.CONSOLIDATED_DATA }
          );
          console.log(`[UserCockpit] ✓ Background GSC fetch complete for ${sessionUser.email}`);
        } catch (bgErr) {
          console.warn('[UserCockpit] Background GSC fetch failed:', bgErr.message);
        }
      })());
      return serveLoadingPage(workerUrl, siteDomain, siteUrl, { userEmail: sessionUser.email });
    }

    // Fallback: synchronous fetch (loading page redirect or direct hit)
    const { fetchGSCData } = await import('./gsc-fetcher.mjs');
    consolidatedData = await fetchGSCData(siteUrl, accessToken, days, env);

    // Cache fresh data for subsequent requests
    try {
      await env.KV_ANALYTICS.put(
        `${userKvPrefix}:latest-consolidated`,
        JSON.stringify({ data: consolidatedData, cachedAt: Date.now(), siteUrl, days }),
        { expirationTtl: TTL.AI_RECOMMENDATIONS }
      );
    } catch (cacheErr) {
      console.warn('[UserCockpit] Failed to cache consolidated data:', cacheErr.message);
    }

    } // end cache-miss block (steps 3b–5)

    const status = await oauth.getStatus('gsc');
    const userEmail = status?.userId || 'User';
    siteUrl = siteUrl || env.SITE_URL || 'unknown';
    const siteDomain = siteUrl.replace(/^(sc-domain:|https?:\/\/)/, '').replace(/\/$/, '');

    // ── 5b. Load user-scoped AI enrichment from KV ─────────────────
    // Only read keys that are ACTUALLY WRITTEN for users:
    //   - user:{email}:latest-ai-result   — written by admin-enrichment + background enrichment below
    //   - user:{email}:latest-pagespeed   — written by admin-enrichment
    // Anomalies, trends, intent, predictions are produced by the admin cron
    // pipeline and stored in tenant-scoped KV → loaded in the platform fallback below.
    // Impact data comes from D1 via getEffectivenessSummary.
    let aiResult = null, anomalyResults = null, trends = null;
    let intentAnalysis = null, predictions = null;
    let pageSpeed = null, impactData = null;
    let aiAnalysisCompleted = false; // Track if user has completed initial AI analysis

    try {
      const [cachedAi, cachedPageSpeed, cachedAiStatus] = await Promise.allSettled([
        env.KV_ANALYTICS.get(`${userKvPrefix}:latest-ai-result`, 'json'),
        env.KV_ANALYTICS.get(`${userKvPrefix}:latest-pagespeed`, 'json'),
        env.KV_ANALYTICS.get(`${userKvPrefix}:ai-analysis-status`, 'json'),
      ]);
      const v = (r) => r.status === 'fulfilled' ? r.value : null;
      aiResult = v(cachedAi);
      pageSpeed = v(cachedPageSpeed);
      const aiStatus = v(cachedAiStatus);
      aiAnalysisCompleted = aiStatus?.completed === true;
    } catch (loadErr) {
      console.warn('[UserCockpit] Failed to load cached AI data:', loadErr.message);
    }

    // ── 5b′. Load platform-level data for fields user pipeline doesn't populate ─
    // The scheduled admin pipeline produces opportunities, clusters, content audit,
    // SERP analysis, backlinks, etc. Fall back to tenant KV so the user cockpit
    // renders the same sections as the admin cockpit.
    let opportunities = null, clusters = null, contentAudit = null, contentRewrites = null;
    let serpAnalysis = null, indexingResults = null, backlinks = null, backlinkTrends = null;
    let contentBriefs = null, weeklyMissionState = null;
    let platformRecommendationBatches = [];

    if (tenant) {
      // ── Site-scoping guard ──────────────────────────────────────────
      // Platform fallback data is produced by the admin cron for SITE_URL.
      // Only use it if the user's selected site matches the admin site,
      // preventing cross-site data leakage in multi-site deployments.
      const adminSite = (env.SITE_URL || '').replace(/^(sc-domain:|https?:\/\/)/, '').replace(/\/$/, '');
      const siteMatches = !adminSite || siteDomain === adminSite || siteDomain.endsWith('.' + adminSite);

      const _tkvGet = tenant.kvGet ? (k, t) => tenant.kvGet(k, t) : (k, t) => env.KV_ANALYTICS.get(k, t);
      const _tHistGet = tenant.historyGet ? (k, t) => tenant.historyGet(k, t) : (k, t) => env.KV_HISTORY?.get(k, t);
      const _tHistList = tenant.historyList ? (o) => tenant.historyList(o) : (o) => env.KV_HISTORY?.list(o);

      if (!siteMatches) {
        console.warn(`[UserCockpit] Site mismatch — user site "${siteDomain}" ≠ admin site "${adminSite}". Skipping platform fallback.`);
      }

      if (siteMatches) {
      try {
        const platformResults = await Promise.allSettled([
          _tkvGet('latest-opportunities', 'json'),
          _tkvGet('latest-clusters', 'json'),
          _tkvGet('latest-content-audit', 'json'),
          _tkvGet('latest-content-rewrites', 'json'),
          _tkvGet('latest-serp-analysis', 'json'),
          _tkvGet('latest-indexing', 'json'),
          _tkvGet('latest-backlinks', 'json'),
          _tkvGet('backlink-trends', 'json'),
          _tkvGet('latest-content-briefs', 'json'),
          // Enrichment modules produced by admin cron — previously phantom user-scoped reads
          _tkvGet('latest-anomalies', 'json'),
          _tkvGet('latest-trends', 'json'),
          _tkvGet('latest-intent-analysis', 'json'),
          _tkvGet('latest-predictions', 'json'),
        ]);
        const pv = (r) => r.status === 'fulfilled' ? r.value : null;
        opportunities = pv(platformResults[0]);
        clusters = pv(platformResults[1]);
        contentAudit = pv(platformResults[2]);
        contentRewrites = pv(platformResults[3]);
        serpAnalysis = pv(platformResults[4]);
        indexingResults = pv(platformResults[5]);
        backlinks = pv(platformResults[6]);
        backlinkTrends = pv(platformResults[7]);
        contentBriefs = pv(platformResults[8]);
        anomalyResults = pv(platformResults[9]);
        trends = pv(platformResults[10]);
        intentAnalysis = pv(platformResults[11]);
        predictions = pv(platformResults[12]);

        // Load recommendation batches from history KV
        if (_tHistList) {
          try {
            const list = await _tHistList({ prefix: 'recommendations:', limit: 20 });
            if (list?.keys?.length) {
              // Parallel batch read — avoids sequential KV round-trips
              const batchResults = await Promise.allSettled(
                list.keys.map(key => _tHistGet(key.name, 'json'))
              );
              for (const r of batchResults) {
                if (r.status === 'fulfilled' && r.value) platformRecommendationBatches.push(r.value);
              }
            }
          } catch (e) { console.warn('[UserCockpit] Non-critical error:', e.message || e); }
        }

        // Normalize content rewrites (same as loadLatestAnalyticsData)
        if (contentRewrites) {
          const { normalizeRewrites } = await import('./api-routes.mjs');
          contentRewrites = {
            ...contentRewrites,
            rewrites: normalizeRewrites(contentRewrites.rewrites || contentRewrites.pages || (Array.isArray(contentRewrites) ? contentRewrites : []))
          };
        }

        console.log('[UserCockpit] ✓ Platform data loaded as fallback');
      } catch (platformErr) {
        console.warn('[UserCockpit] Platform data fallback failed (non-fatal):', platformErr.message);
      }
      } // end siteMatches

      // Load weekly mission state from KV_HISTORY (cross-device sync)
      try {
        const now = new Date();
        const day = now.getUTCDay();
        const monday = new Date(now);
        monday.setUTCDate(now.getUTCDate() - ((day + 6) % 7));
        const weekKey = 'wm-week-' + monday.toISOString().slice(0, 10);
        weeklyMissionState = await _tHistGet('weekly-mission:' + weekKey, 'json') || null;
        if (weeklyMissionState) {
          console.log(`[UserCockpit] ✓ Weekly mission state loaded for week ${weekKey}`);
        }
      } catch {
        weeklyMissionState = null;
      }

      // Load impact attribution data for the virtuous feedback cycle
      try {
        const { getEffectivenessSummary } = await import('../feedback/impact-tracker.mjs');
        impactData = await getEffectivenessSummary(env, { days: 90 });
      } catch (e) {
        console.warn('[UserCockpit] Non-critical error:', e.message || e);
      }
    }

    // Note: trends, anomalies, intent, and predictions are now loaded in the
    // platform fallback batch above — no separate fallback needed.

    // ── 5c. Background AI enrichment using PLATFORM key (free) ───────
    if (ctx && ctx.waitUntil && (!aiResult || _isCacheStale(aiResult))) {
      ctx.waitUntil((async () => {
        try {
          console.log(`[UserCockpit] Starting background AI enrichment for ${userEmail}`);
          const { createAiEngineClient } = await import('../ai/ai-engine-client.mjs');
          const aiEngine = createAiEngineClient(env);
          if (!aiEngine?.enabled) {
            console.log('[UserCockpit] AI engine not configured — skipping enrichment');
            return;
          }
          const analysisContext = _buildAnalysisContext(consolidatedData);
          const aiResponse = await aiEngine.converse(
            `Analyze this website's search performance data and provide: ` +
            `1) A one-sentence headline insight, ` +
            `2) Top 3 actionable recommendations ranked by estimated impact, ` +
            `3) Any anomalies or concerning trends, ` +
            `4) Quick wins the site owner can implement today.\n\nData:\n${JSON.stringify(analysisContext, null, 0)}`,
            { role: 'seo-analyst' }
          );
          if (aiResponse?.response) {
            const enrichedResult = {
              timestamp: new Date().toISOString(),
              response: aiResponse.response,
              source: aiResponse.source || 'platform',
              model: aiResponse.model || 'platform-ai',
              summary: _extractHeadline(aiResponse.response),
              recommendations: _extractRecommendations(aiResponse.response),
            };
            await env.KV_ANALYTICS.put(
              `${userKvPrefix}:latest-ai-result`,
              JSON.stringify(enrichedResult),
              { expirationTtl: TTL.AI_WELCOME_RESULT }
            );
            // Mark AI analysis as completed for this user
            await env.KV_ANALYTICS.put(
              `${userKvPrefix}:ai-analysis-status`,
              JSON.stringify({ completed: true, completedAt: new Date().toISOString() }),
              { expirationTtl: TTL.COUPON_USAGE } // Keep for a year
            );
            console.log(`[UserCockpit] ✓ AI enrichment complete for ${userEmail}`);
          }
        } catch (aiErr) {
          console.warn('[UserCockpit] Background AI enrichment failed (non-fatal):', aiErr.message);
        }
      })());
    }

    // ── 6. Build auth context & UI injections ──────────────────────
    let userSettings = {};
    try {
      const raw = await env.KV_ANALYTICS.get(`user-settings:${tenant.siteId}:${userEmail}`, 'json');
      if (raw) userSettings = raw;
    } catch (e) { console.warn('[UserCockpit] Non-critical error:', e.message || e); }

    const setupBanner = buildSetupStatusBanner(workerUrl, siteUrl, userEmail, {
      gsc: true,
      bing: !!userSettings.bingApiKey,
      cloudflare: !!(userSettings.cloudflareToken && userSettings.cloudflareZoneId),
      firebase: !!userSettings.ga4PropertyId,
      vercel: !!(userSettings.vercelToken && userSettings.vercelProjectId),
      netlify: !!(userSettings.netlifyToken && userSettings.netlifySiteId),
      ai: !!userSettings.aiApiKey,
      pageSpeed: !!userSettings.pageSpeedApiKey,
      contentAudit: false
    });

    const subStatus = await checkSubscriptionStatus(env, userEmail);
    const creditBadge = buildCreditBadge(workerUrl, siteUrl, subStatus);
    const supportFooter = buildSupportFooter(workerUrl, siteUrl);
    const upgradeNudge = buildUpgradeNudge(workerUrl, siteUrl, subStatus);
    // Compute AI engine status - handle user onboarding flow
    let aiEngineStatus;
    try {
      const { createAiEngineClient } = await import('../ai/ai-engine-client.mjs');
      const aiEngine = createAiEngineClient(env);
      const isEnabled = aiEngine.enabled;
      const isAvailable = isEnabled ? await aiEngine.isAvailable() : false;
      const capabilities = isAvailable ? await aiEngine.getCapabilities() : null;

      // Always show the full product capabilities for marketing purposes
      const productCapabilities = [
        'AI Intent Classifier',
        'Anomaly Root-Cause Diagnosis',
        'Semantic Keyword Clustering',
        'Conversational Analytics AI',
        'Content Rewrite Suggestions',
        'E-A-T Assessment',
        'Recommendation Refiner',
        'Smart Forecasting',
        'Keyword Cannibalization Detection',
        'Content Gap Analysis',
        'SEO Page Scorer',
        'Site Health Pulse',
        'AI Experimentation & Customization',
        'Schema Markup Generator',
        'Batch Analysis'
      ];

      // AI onboarding flow:
      // - New users (no AI analysis completed): Show AI enabled/available to run initial analysis
      // - Users with completed analysis: Show AI disabled but keep showing persisted data
      const shouldEnableAiForUser = !aiAnalysisCompleted || isAvailable;

      aiEngineStatus = {
        enabled: shouldEnableAiForUser, // Enable for new users to run analysis
        available: shouldEnableAiForUser,
        connectionMethod: env.AI_ENGINE ? 'service-binding' : 'http',
        capabilities: productCapabilities, // Show full product capabilities
        providers: capabilities?.providers || {},
        userHasAccess: isAvailable, // Actual access based on credits/subscription
        analysisCompleted: aiAnalysisCompleted, // Track onboarding state
        showUpgradePrompt: aiAnalysisCompleted && !isAvailable // Show upgrade after completion
      };
    } catch {
      // Fallback: show capabilities even if AI engine check fails
      aiEngineStatus = {
        enabled: !aiAnalysisCompleted, // Enable for new users
        available: false,
        capabilities: [
          'AI Intent Classifier',
          'Anomaly Root-Cause Diagnosis',
          'Semantic Keyword Clustering',
          'Conversational Analytics AI',
          'Content Rewrite Suggestions',
          'E-A-T Assessment',
          'Recommendation Refiner',
          'Smart Forecasting',
          'Keyword Cannibalization Detection',
          'Content Gap Analysis',
          'SEO Page Scorer',
          'Site Health Pulse',
          'AI Experimentation & Customization',
          'Schema Markup Generator',
          'Batch Analysis'
        ],
        providers: {},
        userHasAccess: false,
        analysisCompleted: aiAnalysisCompleted,
        showUpgradePrompt: aiAnalysisCompleted
      };
    }

    const analyticsData = {
      consolidatedData,
      opportunities,
      trends,
      clusters,
      aiResult,
      recommendationBatches: aiResult?.recommendations
        ? [{ recommendations: aiResult.recommendations, generatedAt: aiResult.timestamp }]
        : platformRecommendationBatches,
      contentAudit,
      contentRewrites,
      intentAnalysis,
      serpAnalysis,
      indexingResults,
      anomalyResults,
      aiEngineStatus,
      impactData,
      predictions,
      pageSpeed,
      backlinks,
      backlinkTrends,
      contentBriefs,
      weeklyMissionState,
      branding: {
        productName: `${siteDomain} — ${PLATFORM_DEFAULTS.productName}`,
      },
      tenantInfo: {
        siteId: 'user-oauth',
        domain: siteDomain,
        displayName: siteDomain
      },
      // ── Auth context & injections (rendered directly in template) ──
      authContext: {
        isAuthenticated: true,
        logoutUrl: '/my/logout',
      },
      injections: {
        afterHeader: setupBanner + creditBadge,
        beforeBody: supportFooter + upgradeNudge,
      },
    };

    // ── 7. Render cockpit (precompute fast-path or full pipeline) ──
    const { streamRenderCockpit } = await import('../visualization/cockpit/cockpit-renderer.mjs');

    // ── 7a. Run raw data through the contract factory ─────────────────
    // Guarantees every field exists with sensible defaults. The contract
    // also derives AppState (section visibility, enrichment status, etc.)
    const { analyticsData: contractData, appState } = buildContracts(
      analyticsData,
      {
        role: 'user',
        isAuthenticated: true,
        email: userEmail,
        siteId: 'user-oauth',
        pipeline: 'user-oauth',
        connectedSources: {
          gsc: true,
          bing: !!userSettings.bingApiKey,
          cloudflare: !!(userSettings.cloudflareToken && userSettings.cloudflareZoneId),
          firebase: !!userSettings.ga4PropertyId,
          vercel: !!(userSettings.vercelToken && userSettings.vercelProjectId),
          netlify: !!(userSettings.netlifyToken && userSettings.netlifySiteId),
        },
      }
    );
    // Overlay appState onto the analyticsData so the renderer can access it
    contractData.appState = appState;

    // Try loading precomputed insight data (skips CPU-intensive pipeline)
    let precomputed = null;
    if (!forceRefresh) {
      precomputed = await loadPrecomputed(env, userKvPrefix);
      if (precomputed) {
        // Invalidate precomputed cache if fresh enrichment data arrived since it was built.
        // Without this, AI recommendations and PageSpeed data written to KV after the
        // precompute ran would be invisible for up to 4 hours (the precompute TTL).
        const precomputedMissingAi = !precomputed.aiRecs?.length && aiResult?.recommendations?.length;
        const precomputedMissingPageSpeed = !precomputed.pageSpeed && pageSpeed;
        if (precomputedMissingAi || precomputedMissingPageSpeed) {
          console.log(`[UserCockpit] Precomputed cache stale — fresh enrichment data available, recomputing for ${userEmail}`);
          precomputed = null;
        } else {
          console.log(`[UserCockpit] ✓ Precomputed insights cache hit for ${userEmail}`);
        }
      }
    }

    // Log cockpit render event
    logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.COCKPIT_LOADED, {
      page: '/my',
      detail: consolidatedData ? 'cache_hit' : 'fresh_fetch',
    }).catch(() => {});

    // On cache miss or refresh, precompute insights in background for next request
    if (!precomputed && ctx?.waitUntil) {
      ctx.waitUntil(precomputeAndCache(contractData, env, userKvPrefix));
    }

    return streamRenderCockpit(contractData, precomputed, {
      headers: {
        'Cache-Control': `private, max-age=${TTL.CACHE_SHORT}, stale-while-revalidate=${TTL.SWR_SHORT}`
      }
    });

  } catch (error) {
    console.error('[UserCockpit] Error:', error);
    return serveAuthGatePage(request, { errorMessage: `Something went wrong: ${error.message}` });
  }
}
