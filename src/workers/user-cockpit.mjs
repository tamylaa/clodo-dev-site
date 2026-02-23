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

import { getSessionUser, userSiteId } from './session.mjs';
import { serveAuthGatePage } from './auth-gate-page.mjs';
import { checkSubscriptionStatus } from './payment-handler.mjs';
import { buildSetupStatusBanner, buildCreditBadge, buildSupportFooter, buildUpgradeNudge } from './cockpit-ui-components.mjs';
import { serveSitePickerPage } from './user-pages.mjs';
import { precomputeAndCache, loadPrecomputed } from './cockpit-precompute.mjs';
import { CockpitQueryParamsSchema } from '../validation/schemas.mjs';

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

/** Extract recommendation bullet points from AI response text. */
function _extractRecommendations(text) {
  if (!text) return [];
  const recs = [];
  const lines = text.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^[\d]+[.)]\s|^[-*•]\s/.test(trimmed)) {
      const cleaned = trimmed.replace(/^[\d]+[.)]\s*|^[-*•]\s*/, '').trim();
      if (cleaned.length > 10 && cleaned.length < 500) {
        recs.push({
          text: cleaned,
          priority: recs.length < 3 ? 'high' : 'medium',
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
      return serveAuthGatePage(request);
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

    if (!accessToken) {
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
    let siteUrl = url.searchParams.get('site');

    if (!siteUrl) {
      const sitesResp = await _fetchGoogleWithRetry('https://www.googleapis.com/webmasters/v3/sites');

      if (!sitesResp.ok) {
        const statusCode = sitesResp.status;
        let googleError = '';
        try { googleError = await sitesResp.text(); } catch {}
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
        'https://www.googleapis.com/webmasters/v3/sites/' + encodeURIComponent(siteUrl)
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

    // ── 3. Check cache before fetching fresh GSC data ─────────────────
    const days = parseInt(url.searchParams.get('days') || '90', 10);
    const forceRefresh = url.searchParams.get('refresh') === '1';
    const userKvPrefix = `user:${sessionUser.email}`;
    let consolidatedData = null;

    if (!forceRefresh) {
      try {
        const cached = await env.KV_ANALYTICS.get(`${userKvPrefix}:latest-consolidated`, 'json');
        if (cached?.cachedAt && cached?.siteUrl === siteUrl && cached?.days === days) {
          const ageMs = Date.now() - cached.cachedAt;
          if (ageMs < 4 * 60 * 60 * 1000) { // 4 hours
            consolidatedData = cached.data;
            console.log(`[UserCockpit] ✓ Cache hit (${Math.round(ageMs / 60000)}m old) for ${sessionUser.email}`);
          }
        }
      } catch (cacheErr) {
        console.warn('[UserCockpit] Cache read failed:', cacheErr.message);
      }
    }

    if (!consolidatedData) {

    // ── 3b. Fetch GSC data using extracted module ────────────────────
    const { fetchGSCData } = await import('./gsc-fetcher.mjs');
    consolidatedData = await fetchGSCData(siteUrl, accessToken, days, env);

    // Cache fresh data for subsequent requests
    try {
      await env.KV_ANALYTICS.put(
        `${userKvPrefix}:latest-consolidated`,
        JSON.stringify({ data: consolidatedData, cachedAt: Date.now(), siteUrl, days }),
        { expirationTtl: 86400 * 7 }
      );
    } catch (cacheErr) {
      console.warn('[UserCockpit] Failed to cache consolidated data:', cacheErr.message);
    }

    } // end cache-miss block (steps 3b–5)

    const status = await oauth.getStatus('gsc');
    const userEmail = status?.userId || 'User';
    const siteDomain = siteUrl.replace(/^(sc-domain:|https?:\/\/)/, '').replace(/\/$/, '');

    // ── 5b. Load AI enrichment from KV ───────────────────────────────
    let aiResult = null, anomalyResults = null, trends = null;
    let intentAnalysis = null, predictions = null;
    let pageSpeed = null, impactData = null;

    try {
      const [cachedAi, cachedAnomalies, cachedTrends, cachedIntent, cachedPredictions, cachedPageSpeed, cachedImpact] = await Promise.allSettled([
        env.KV_ANALYTICS.get(`${userKvPrefix}:latest-ai-result`, 'json'),
        env.KV_ANALYTICS.get(`${userKvPrefix}:latest-anomalies`, 'json'),
        env.KV_ANALYTICS.get(`${userKvPrefix}:latest-trends`, 'json'),
        env.KV_ANALYTICS.get(`${userKvPrefix}:latest-intent-analysis`, 'json'),
        env.KV_ANALYTICS.get(`${userKvPrefix}:latest-predictions`, 'json'),
        env.KV_ANALYTICS.get(`${userKvPrefix}:latest-pagespeed`, 'json'),
        env.KV_ANALYTICS.get(`${userKvPrefix}:latest-impact`, 'json'),
      ]);
      const v = (r) => r.status === 'fulfilled' ? r.value : null;
      aiResult = v(cachedAi);
      anomalyResults = v(cachedAnomalies);
      trends = v(cachedTrends);
      intentAnalysis = v(cachedIntent);
      predictions = v(cachedPredictions);
      pageSpeed = v(cachedPageSpeed);
      impactData = v(cachedImpact);
    } catch (loadErr) {
      console.warn('[UserCockpit] Failed to load cached AI data:', loadErr.message);
    }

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
              { expirationTtl: 86400 * 3 }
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
    } catch {}

    const setupBanner = buildSetupStatusBanner(workerUrl, siteUrl, userEmail, {
      gsc: true,
      bing: !!userSettings.bingApiKey,
      cloudflare: !!(userSettings.cloudflareToken && userSettings.cloudflareZoneId),
      ai: !!userSettings.aiApiKey,
      pageSpeed: !!userSettings.pageSpeedApiKey,
      contentAudit: false
    });

    const subStatus = await checkSubscriptionStatus(env, userEmail);
    const creditBadge = buildCreditBadge(workerUrl, siteUrl, subStatus);
    const supportFooter = buildSupportFooter(workerUrl, siteUrl);
    const upgradeNudge = buildUpgradeNudge(workerUrl, siteUrl, subStatus);

    const analyticsData = {
      consolidatedData,
      opportunities: null,
      trends,
      clusters: null,
      aiResult,
      recommendationBatches: aiResult?.recommendations ? [{ recommendations: aiResult.recommendations, generatedAt: aiResult.timestamp }] : [],
      contentAudit: null,
      contentRewrites: null,
      intentAnalysis,
      serpAnalysis: null,
      indexingResults: null,
      anomalyResults,
      aiEngineStatus: { enabled: true, source: 'platform' },
      impactData,
      predictions,
      pageSpeed,
      backlinks: null,
      contentBriefs: null,
      branding: {
        productName: `${siteDomain} — Visibility Cockpit`,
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
    const { renderCockpit } = await import('../visualization/cockpit/cockpit-renderer.mjs');

    // Try loading precomputed insight data (skips CPU-intensive pipeline)
    let precomputed = null;
    if (!forceRefresh) {
      precomputed = await loadPrecomputed(env, userKvPrefix);
      if (precomputed) {
        console.log(`[UserCockpit] ✓ Precomputed insights cache hit for ${userEmail}`);
      }
    }

    const html = renderCockpit(analyticsData, precomputed);

    // On cache miss or refresh, precompute insights in background for next request
    if (!precomputed && ctx?.waitUntil) {
      ctx.waitUntil(precomputeAndCache(analyticsData, env, userKvPrefix));
    }

    return new Response(html, {
      headers: {
        'Content-Type': 'text/html',
        'Cache-Control': 'private, max-age=300, stale-while-revalidate=600'
      }
    });

  } catch (error) {
    console.error('[UserCockpit] Error:', error);
    return serveAuthGatePage(request, { errorMessage: `Something went wrong: ${error.message}` });
  }
}
