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

    // ── 3b. Fetch GSC data using user's OAuth token ──────────────────
    const endDate = new Date();
    endDate.setDate(endDate.getDate() - 3);
    const startDate = new Date(endDate);
    startDate.setDate(startDate.getDate() - days);
    const startStr = startDate.toISOString().split('T')[0];
    const endStr = endDate.toISOString().split('T')[0];

    console.log(`[UserCockpit] Fetching GSC data for ${siteUrl}: ${startStr} → ${endStr}`);

    const gscQuery = async (dimensions, rowLimit = 5000) => {
      const resp = await fetch(
        'https://www.googleapis.com/webmasters/v3/sites/' +
          encodeURIComponent(siteUrl) + '/searchAnalytics/query',
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ startDate: startStr, endDate: endStr, dimensions, rowLimit })
        }
      );
      if (!resp.ok) {
        console.warn(`[UserCockpit] GSC query ${dimensions.join('×')} failed: ${resp.status}`);
        return [];
      }
      return (await resp.json()).rows || [];
    };

    const [
      queryPage, queryCountry, queryDevice, queryDate,
      pageCountry, pageDevice, pageDate,
      searchAppearance, dailyTotals
    ] = await Promise.allSettled([
      gscQuery(['query', 'page'], 5000),
      gscQuery(['query', 'country'], 5000),
      gscQuery(['query', 'device'], 10000),
      gscQuery(['query', 'date'], 10000),
      gscQuery(['page', 'country'], 5000),
      gscQuery(['page', 'device'], 5000),
      gscQuery(['page', 'date'], 10000),
      gscQuery(['searchAppearance'], 1000),
      gscQuery(['date'], 500)
    ]);

    const unwrap = (r) => r.status === 'fulfilled' ? r.value : [];

    // ── 4. Shape into the same GSC data structure ─────────────────────
    const parseQueryRows = (rows) => {
      const agg = new Map();
      for (const row of rows) {
        const q = row.keys[0];
        if (!agg.has(q)) agg.set(q, { query: q, clicks: 0, impressions: 0, ctrSum: 0, posSum: 0, count: 0 });
        const a = agg.get(q);
        a.clicks += row.clicks; a.impressions += row.impressions;
        a.ctrSum += row.ctr; a.posSum += row.position; a.count++;
      }
      return [...agg.values()].map(a => ({
        query: a.query, clicks: a.clicks, impressions: a.impressions,
        ctr: a.count > 0 ? a.ctrSum / a.count : 0,
        position: a.count > 0 ? a.posSum / a.count : 0
      }));
    };

    const parsePageRows = (rows) => {
      const agg = new Map();
      for (const row of rows) {
        const p = row.keys[0];
        if (!agg.has(p)) agg.set(p, { page: p, clicks: 0, impressions: 0, ctrSum: 0, posSum: 0, count: 0 });
        const a = agg.get(p);
        a.clicks += row.clicks; a.impressions += row.impressions;
        a.ctrSum += row.ctr; a.posSum += row.position; a.count++;
      }
      return [...agg.values()].map(a => ({
        page: a.page, clicks: a.clicks, impressions: a.impressions,
        ctr: a.count > 0 ? a.ctrSum / a.count : 0,
        position: a.count > 0 ? a.posSum / a.count : 0
      }));
    };

    const parseMultiDim = (rows, dimNames) => rows.map(row => {
      const obj = { clicks: row.clicks, impressions: row.impressions, ctr: row.ctr, position: row.position };
      dimNames.forEach((name, i) => { obj[name] = row.keys[i]; });
      return obj;
    });

    const parseDailyTotals = (rows) => rows.map(row => ({
      date: row.keys[0], clicks: row.clicks, impressions: row.impressions,
      ctr: row.ctr, position: row.position
    })).sort((a, b) => a.date.localeCompare(b.date));

    const gscData = {
      timestamp: new Date().toISOString(),
      date: new Date().toISOString().split('T')[0],
      period: { startDate: startStr, endDate: endStr },
      queries: parseQueryRows(unwrap(queryDevice)),
      pages: parsePageRows(unwrap(pageDevice)),
      queryPageMap: parseMultiDim(unwrap(queryPage), ['query', 'page']),
      queryCountryMap: parseMultiDim(unwrap(queryCountry), ['query', 'country']),
      queryDeviceMap: parseMultiDim(unwrap(queryDevice), ['query', 'device']),
      queryDateSeries: parseMultiDim(unwrap(queryDate), ['query', 'date']),
      pageCountryMap: parseMultiDim(unwrap(pageCountry), ['page', 'country']),
      pageDeviceMap: parseMultiDim(unwrap(pageDevice), ['page', 'device']),
      pageDateSeries: parseMultiDim(unwrap(pageDate), ['page', 'date']),
      searchAppearance: parseMultiDim(unwrap(searchAppearance), ['searchAppearance']),
      dailyTotals: parseDailyTotals(unwrap(dailyTotals)),
      errors: []
    };

    // ── 5. Consolidate and render ─────────────────────────────────────
    const { consolidateData } = await import('../consolidation/consolidator.mjs');
    consolidatedData = await consolidateData({ gsc: gscData }, env);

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
      }
    };

    const { renderCockpit } = await import('../visualization/cockpit/cockpit-renderer.mjs');
    let html = renderCockpit(analyticsData);

    // ── 6. Load user settings & inject setup status banner ────────────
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

    // ── 7. Check subscription & credit balance ──────────────────────
    const subStatus = await checkSubscriptionStatus(env, userEmail);
    const creditBadge = buildCreditBadge(workerUrl, siteUrl, subStatus);

    html = html.replace('</header>', '</header>' + setupBanner + creditBadge);

    // ── 7b. Inject support footer & upgrade moments ─────────────────
    const supportFooter = buildSupportFooter(workerUrl, siteUrl);
    const upgradeNudge = buildUpgradeNudge(workerUrl, siteUrl, subStatus);
    html = html.replace('</body>', supportFooter + upgradeNudge + '</body>');

    // ── 8. Swap "Sign Up" button → "Log Out" for authenticated users ──
    html = html.replace(
      /(<a[^>]*class="icon-btn mysite-btn"[^>]*>)<span class="btn-icon">[^<]*<\/span><span class="btn-label">Sign Up<\/span><\/a>/,
      `<a href="/my/logout" class="icon-btn mysite-btn" title="Log out" aria-label="Log Out" style="background:linear-gradient(135deg,var(--accent),#8b5cf6);color:#fff;border-color:transparent;"><span class="btn-icon">↪</span><span class="btn-label">Log Out</span></a>`
    );
    html = html.replace(
      /(<a[^>]*class="nav-tab mysite-footer-tab"[^>]*>)\s*<span[^>]*>[^<]*<\/span>\s*<span class="nav-label">Sign Up<\/span>\s*<\/a>/,
      `<a href="/my/logout" class="nav-tab mysite-footer-tab" style="text-decoration:none; background:var(--bg-card); color:var(--text-secondary); border-radius:8px; border:1px solid var(--border);">
      <span class="nav-icon" aria-hidden="true">↪</span>
      <span class="nav-label">Log Out</span>
    </a>`
    );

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
