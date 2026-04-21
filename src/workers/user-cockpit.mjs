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
import {
  buildSetupStatusBanner,
  buildCreditBadge,
  buildSupportFooter,
  buildUpgradeNudge,
  buildFirstRunBanner,
} from './cockpit-ui-components.mjs';
import { serveSitePickerPage } from './user-pages.mjs';
import {
  precomputeAndCache,
  loadPrecomputed,
  isPrecomputedCompatible,
} from './cockpit-precompute.mjs';
import {
  buildCockpitVariantKey,
  buildConsolidatedCacheKey,
  acquireExtractionLock,
  releaseExtractionLock,
} from './cockpit-extraction-state.mjs';
import { CockpitQueryParamsSchema } from '../validation/schemas.mjs';
import { buildContracts } from '../contracts/index.mjs';
import { TTL, TTL_MS } from '../config/ttl.mjs';
import { resolveBrand } from '@internal/cloudflare-wl-platform/brand';
import { resolveCommunications } from '../config/communications.mjs';
import { GSC_API } from '../config/api-constants.mjs';
import { listShares } from '../sharing/share-token-manager.mjs';
import { buildShareMetadataMap } from '../sharing/share-metadata.mjs';
import { checkRateLimit } from './middleware.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';
import { repairUserScopedTokenFromLegacy } from '../oauth/user-token-repair.mjs';
import {
  mirrorConsolidatedDataToTenant,
  resolveTenantContextForSiteUrl,
  scheduleTenantAnalysisSync,
} from '../tenancy/site-tenant-resolution.mjs';
import { normalizeContentAuditForRead } from './content-audit-compat.mjs';
import {
  extractRecommendations,
  hasListLikeRecommendations,
} from './cockpit-ai-normalization.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'user-cockpit' });

// ─── AI Enrichment Helpers ───────────────────────────────────────────────────

/** Check if cached AI result is stale (>6 hours old). */
function _isCacheStale(cachedResult) {
  if (!cachedResult?.timestamp) {
    return true;
  }

  // Recovery path: if cached AI text includes list-like recommendations but
  // structured recommendations are empty, trigger re-enrichment immediately.
  const recCount = Array.isArray(cachedResult?.recommendations)
    ? cachedResult.recommendations.length
    : 0;
  const responseText = String(cachedResult?.response || '');
  if (recCount === 0 && hasListLikeRecommendations(responseText)) {
    return true;
  }

  const age = Date.now() - new Date(cachedResult.timestamp).getTime();
  return age > TTL_MS.SIX_HOURS;
}

/** Build a compact analytics context for the AI prompt. */
function _buildAnalysisContext(consolidatedData) {
  if (!consolidatedData) {
    return {};
  }
  const c = consolidatedData;
  const summary = c.summary || c.gscSummary || {};
  const queries = (c.queries || c.topQueries || []).slice(0, 20);
  const pages = (c.pages || c.topPages || []).slice(0, 10);
  const dailyTotals = (c.dailyTotals || []).slice(-14);

  // Unified traffic metrics — works with or without GSC
  const totalVisitors = summary.totalVisitors || summary.cfVisitors || 0;
  const totalPageviews = summary.totalPageviews || summary.cfPageViews || 0;
  const primarySource = summary.primaryTrafficSource || 'gsc';

  return {
    summary: {
      totalClicks: summary.totalClicks || summary.clicks || 0,
      totalImpressions: summary.totalImpressions || summary.impressions || 0,
      avgCtr: summary.avgCTR || summary.avgCtr || summary.ctr || 0,
      avgPosition: summary.avgPosition || summary.position || 0,
      totalVisitors,
      totalPageviews,
      primarySource,
    },
    topKeywords: queries.map((q) => ({
      query: q.query,
      clicks: q.clicks,
      impressions: q.impressions,
      ctr: Math.round((q.ctr || 0) * 10000) / 100,
      position: Math.round((q.position || 0) * 10) / 10,
    })),
    topPages: pages.map((p) => ({
      page: p.page,
      clicks: p.clicks,
      impressions: p.impressions,
      ctr: Math.round((p.ctr || 0) * 10000) / 100,
      position: Math.round((p.position || 0) * 10) / 10,
    })),
    trend:
      dailyTotals.length > 1
        ? {
          first7d: dailyTotals
            .slice(0, 7)
            .reduce((s, d) => s + (d.clicks || d.sessions || d.visitors || 0), 0),
          last7d: dailyTotals
            .slice(-7)
            .reduce((s, d) => s + (d.clicks || d.sessions || d.visitors || 0), 0),
        }
        : null,
  };
}

/** Extract the first sentence/headline from AI response text. */
function _extractHeadline(text) {
  if (!text) {
    return null;
  }
  const lines = text.split('\n').filter((l) => l.trim());
  if (lines.length > 0) {
    return lines[0]
      .replace(/^[#*\-\s]+/, '')
      .trim()
      .slice(0, 200);
  }
  return null;
}

// ─── Main Handler ────────────────────────────────────────────────────────────

/**
 * Handle the /my user cockpit page.
 *
 * Flow: session check → token read → Google API → render cockpit.
 *
 * IMPORTANT: `tenant` is a {@link TenantContext} instance whose prototype
 * methods (getOAuthConfig, getAppUrl, kvGet, etc.) MUST be preserved.
 * When creating the user-scoped tenant, use `Object.assign(Object.create(...))`
 * — never plain spread (`{ ...tenant }`) which strips the prototype chain.
 *
 * @param {Request} request                - Incoming HTTP request
 * @param {Object} env                     - Cloudflare Worker env bindings
 * @param {KVNamespace} env.KV_ANALYTICS   - Main KV namespace
 * @param {string} env.GOOGLE_CLIENT_ID    - Fallback OAuth client ID
 * @param {string} env.GOOGLE_CLIENT_SECRET - Fallback OAuth client secret
 * @param {import('../tenancy/tenant-context.mjs').TenantContext} tenant
 *   Site-scoped tenant context — prototype methods are used for OAuth config lookup
 * @param {import('hono').Context|null} [ctx=null] - Hono context (for waitUntil)
 * @returns {Promise<Response>} HTML cockpit page, auth gate, or error page
 */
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
        errorMessage: `Invalid parameters: ${err.message}`,
      });
    }

    // ── 1. Check session cookie → per-user auth ───────────────────────
    const sessionUser = await getSessionUser(request, env);
    if (!sessionUser) {
      // Check for remember-me cookie → show lightweight welcome-back page
      const rememberedEmail = await getRememberedEmail(request, env);
      if (rememberedEmail) {
        logJourneyEvent(env, rememberedEmail, JOURNEY_EVENTS.WELCOME_BACK_VIEWED, {
          page: '/my',
        }).catch(() => { }); /* silent: telemetry */
      } else {
        logJourneyEvent(env, 'anonymous', JOURNEY_EVENTS.AUTH_GATE_VIEWED, { page: '/my' }).catch(
          () => { }
        ); /* silent: telemetry */
      }
      return serveAuthGatePage(request, { rememberedEmail });
    }

    // Create a per-user TenantContext with user-scoped siteId.
    // Bug #2 fix: spread `{ ...tenant }` loses prototype methods.
    // Bug #3 fix: `Object.create(proto) + Object.assign` loses private fields (#brandCache),
    //   causing "Cannot read private member" crash on getBrand(). Use withSiteId() instead.
    /** @type {import('../tenancy/tenant-context.mjs').TenantContext} */
    const userTenant = tenant.withSiteId(userSiteId(sessionUser.email));
    let brand = userTenant.getBrand();
    const { OAuthIntegration } = await import('../oauth/oauth-integration.mjs');
    const oauth = new OAuthIntegration(env, userTenant);

    // ── Batch Phase 1: fetch access token + user settings + cache in parallel ──
    const userKvPrefix = `user:${sessionUser.email}`;
    const consolidatedCacheKey = buildConsolidatedCacheKey(userKvPrefix);
    const selectedSiteKey = `${userKvPrefix}:selected-site`;
    const availableSitesKey = `${userKvPrefix}:available-sites`;
    const requestedSiteUrl = url.searchParams.get('site');
    const hasExplicitSiteSelection = Boolean(requestedSiteUrl);
    let siteUrl = requestedSiteUrl;
    let availableSites = [];
    const days = parseInt(url.searchParams.get('days') || '90', 10);
    const forceRefresh = url.searchParams.get('refresh') === '1';
    const postOAuthFlow = url.searchParams.get('_just_oauth') === '1';

    const reconnectPathCurrent = (() => {
      const nextUrl = new URL(url.href);
      nextUrl.searchParams.set('_just_oauth', '1');
      return `${nextUrl.pathname}${nextUrl.search}`;
    })();
    const reconnectPathNoQuery = `${url.pathname}?_just_oauth=1`;
    const reconnectPathBase = '/my?_just_oauth=1';
    const reconnectUrlCurrent =
      `${workerUrl}/api/oauth/google/initiate?provider=gsc&returnUrl=` +
      encodeURIComponent(reconnectPathCurrent);
    const reconnectUrlNoQuery =
      `${workerUrl}/api/oauth/google/initiate?provider=gsc&returnUrl=` +
      encodeURIComponent(reconnectPathNoQuery);
    const reconnectUrlBase =
      `${workerUrl}/api/oauth/google/initiate?provider=gsc&returnUrl=` +
      encodeURIComponent(reconnectPathBase);

    // Rate-limit force-refresh to prevent GSC API quota exhaustion (5/hour per user)
    if (forceRefresh) {
      const rl = await checkRateLimit(env, `cockpit-refresh:${sessionUser.email}`, 5, 3600);
      if (!rl.allowed) {
        return new Response(
          `<html><body><h2>Rate Limited</h2><p>Too many refresh requests. Try again in ${rl.retryAfter} seconds.</p></body></html>`,
          {
            status: 429,
            headers: { 'Content-Type': 'text/html', 'Retry-After': String(rl.retryAfter) },
          }
        );
      }
    }

    const [tokenResult, settingsResult, cacheResult, selectedSiteResult, firstRunSeenResult, availableSitesResult] =
      await Promise.allSettled([
        oauth.getAccessToken('gsc'),
        env.KV_ANALYTICS.get(`user-settings:${tenant.siteId}:${sessionUser.email}`, 'json'),
        forceRefresh ? Promise.resolve(null) : env.KV_ANALYTICS.get(consolidatedCacheKey, 'json'),
        hasExplicitSiteSelection ? Promise.resolve(null) : env.KV_ANALYTICS.get(selectedSiteKey),
        env.KV_ANALYTICS.get(`${userKvPrefix}:first-run-seen`),
        env.KV_ANALYTICS.get(availableSitesKey, 'json'),
      ]);

    let accessToken = tokenResult.status === 'fulfilled' ? tokenResult.value : null;
    const initialTokenError =
      tokenResult.status === 'rejected' ? tokenResult.reason?.message || 'unknown' : null;
    if (!accessToken) {
      const repair = await repairUserScopedTokenFromLegacy(env, {
        tenantSiteId: tenant?.siteId,
        email: sessionUser.email,
        provider: 'gsc',
      }).catch(() => ({ repaired: false, reason: 'repair_failed' }));
      if (repair.repaired) {
        try {
          accessToken = await oauth.getAccessToken('gsc');
          logger.info(
            `[UserCockpit] Repaired user-scoped OAuth token from legacy key for ${sessionUser.email}`
          );
        } catch (repairReadErr) {
          logger.warn(
            `[UserCockpit] Token repair copy succeeded but read still failed for ${sessionUser.email}: ${repairReadErr?.message || 'unknown'}`
          );
        }
      } else if (initialTokenError) {
        logger.warn(
          `[UserCockpit] Access token unavailable for ${sessionUser.email}: ${initialTokenError} (${repair.reason})`
        );
      }
    }
    let userSettings = {};
    if (settingsResult.status === 'fulfilled' && settingsResult.value) {
      userSettings = settingsResult.value;
    }
    brand = resolveBrand(
      env,
      userTenant,
      userSettings.personalization?.branding || userSettings.branding || {}
    );
    const cachedEntry = cacheResult.status === 'fulfilled' ? cacheResult.value : null;
    let firstRunSeen = firstRunSeenResult.status === 'fulfilled' ? firstRunSeenResult.value : null;
    let persistedSelectedSite =
      selectedSiteResult.status === 'fulfilled' ? selectedSiteResult.value : null;
    const cachedAvailableSites =
      availableSitesResult.status === 'fulfilled' ? availableSitesResult.value : null;
    if (Array.isArray(cachedAvailableSites)) {
      availableSites = cachedAvailableSites
        .filter((site) => site && typeof site === 'object' && typeof site.siteUrl === 'string')
        .map((site) => ({
          siteUrl: site.siteUrl,
          domain:
            site.domain || site.siteUrl.replace(/^(sc-domain:|https?:\/\/)/, '').replace(/\/$/, ''),
          permissionLevel: site.permissionLevel || null,
        }));
    }
    if (!siteUrl && persistedSelectedSite) {
      siteUrl = persistedSelectedSite;
    }

    // ── Post-OAuth KV propagation retry ───────────────────────────────────
    // Cloudflare KV is eventually consistent across PoPs. When the user is
    // redirected here ~2–3 s after OAuth completes, the newly-written token
    // may not yet be visible at this edge node. The auth-gate page appends
    // `?_just_oauth=1` after a popup-based OAuth to trigger this retry path.
    // We try up to 3 times with 300 ms gaps (max ~900 ms extra latency).
    if (!accessToken && postOAuthFlow) {
      for (let attempt = 0; attempt < 3; attempt++) {
        await new Promise((r) => setTimeout(r, 300));
        try {
          const retried = await oauth.getAccessToken('gsc').catch(() => null);
          if (retried) {
            accessToken = retried;
            break;
          }
        } catch {
          /* non-critical */
        }
      }
      if (accessToken) {
        logger.info(`[UserCockpit] ✓ Token found on post-OAuth KV retry for ${sessionUser.email}`);
        // Use waitUntil so the event write completes even though we redirect immediately.
        if (ctx?.waitUntil) {
          ctx.waitUntil(
            logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.KV_RETRY_SUCCESS, {
              page: '/my',
              detail: 'gsc',
            })
          );
        }
        // Redirect to clean URL so ?_just_oauth=1 doesn't stay in the address bar.
        // Preserve any other query params (site, days, refresh) but drop the flag.
        const cleanUrl = new URL(url.href);
        cleanUrl.searchParams.delete('_just_oauth');
        return Response.redirect(cleanUrl.toString(), 302);
      } else {
        logger.warn(
          `[UserCockpit] Token still null after post-OAuth retries for ${sessionUser.email}`
        );
        logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.KV_RETRY_FAILED, {
          page: '/my',
          detail: 'gsc',
        }).catch(() => { }); /* silent: telemetry */
      }
    }

    const hasGsc = Boolean(accessToken);
    const hasCloudflare = Boolean(userSettings.cloudflareToken && userSettings.cloudflareZoneId);
    const hasFirebase = Boolean(userSettings.ga4PropertyId);
    const hasVercel = Boolean(userSettings.vercelToken && userSettings.vercelProjectId);
    const hasNetlify = Boolean(userSettings.netlifyToken && userSettings.netlifySiteId);
    const hasShopify = Boolean(userSettings.shopifyDomain && userSettings.shopifyAccessToken);
    const hasAnySource =
      hasGsc || hasCloudflare || hasFirebase || hasVercel || hasNetlify || hasShopify;

    // ── Cache-first fast-path: skip Google API validation if fresh data exists ─
    let consolidatedData = null;
    let usedCacheFastPath = false;

    if (cachedEntry?.cachedAt && cachedEntry?.data) {
      const ageMs = Date.now() - cachedEntry.cachedAt;
      const cacheMatchesRequestedSite = !siteUrl || cachedEntry.siteUrl === siteUrl;
      if (ageMs < TTL_MS.FOUR_HOURS && cacheMatchesRequestedSite) {
        // 4 hours
        consolidatedData = cachedEntry.data;
        if (!consolidatedData.metadata) {
          consolidatedData.metadata = { extractedAt: new Date(cachedEntry.cachedAt).toISOString() };
        }
        consolidatedData.cachedAt = cachedEntry.cachedAt;
        if (!siteUrl) {
          siteUrl = cachedEntry.siteUrl || siteUrl;
        }
        usedCacheFastPath = true;
        logger.info(
          `[UserCockpit] ✓ Cache fast-path (${Math.round(ageMs / 60000)}m old) for ${sessionUser.email}`
        );
        logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.COCKPIT_CACHE_HIT, {
          page: '/my',
          detail: 'fast-path',
        }).catch(() => { }); /* silent: telemetry */
      }
    }

    // Gate: require at least one data source or cached data.
    // NOTE: This path can be hit immediately after OAuth when Cloudflare KV
    // hasn't propagated the newly-written token to this edge PoP yet
    // (eventual consistency). The user has a valid session cookie but
    // getAccessToken() returned null → hasGsc=false. Log an event so the
    // admin dashboard shows WHY loading_page was never reached.
    if (!hasAnySource && !usedCacheFastPath) {
      logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.AUTH_GATE_VIEWED, {
        page: '/my',
        detail: 'no_data_source',
      }).catch(() => { }); /* silent: telemetry */
      return serveAuthGatePage(request);
    }

    const _extractGoogleErrorReason = (rawError) => {
      if (!rawError || typeof rawError !== 'string') {
        return '';
      }
      try {
        const parsed = JSON.parse(rawError);
        return parsed?.error?.message || '';
      } catch {
        return '';
      }
    };

    const _isLikelyPermissionIssue = (statusCode, reason) => {
      if (statusCode !== 403) {
        return false;
      }
      const normalized = String(reason || '').toLowerCase();
      return (
        normalized.includes('permission') ||
        normalized.includes('forbidden') ||
        normalized.includes('insufficient') ||
        normalized.includes('scope') ||
        normalized.includes('not authorized') ||
        normalized.includes('access denied')
      );
    };

    const _normalizeSiteEntries = (entries) => {
      if (!Array.isArray(entries)) {
        return [];
      }
      return entries
        .filter((site) => site?.siteUrl && site.permissionLevel !== 'siteUnverifiedUser')
        .map((site) => ({
          siteUrl: site.siteUrl,
          domain: site.siteUrl.replace(/^(sc-domain:|https?:\/\/)/, '').replace(/\/$/, ''),
          permissionLevel: site.permissionLevel || null,
        }));
    };

    const _normalizeDomain = (value) =>
      String(value || '')
        .trim()
        .toLowerCase()
        .replace(/^(sc-domain:|https?:\/\/)/, '')
        .replace(/\/$/, '')
        .replace(/^www\./, '');

    const _findEquivalentSite = (sites, requested) => {
      const requestedDomain = _normalizeDomain(requested);
      if (!requestedDomain) {
        return null;
      }
      return (
        sites.find((site) => _normalizeDomain(site.siteUrl) === requestedDomain) ||
        sites.find((site) => _normalizeDomain(site.domain) === requestedDomain) ||
        null
      );
    };

    /**
     * Call a Google API endpoint, retrying once with a refreshed token on 401/403.
     *
     * Uses `let accessToken` (not const) so the outer scope variable can be
     * reassigned after a successful refresh — this was Bug #1 (const prevented retry).
     *
     * @param {string} apiUrl   - Full Google API URL
     * @param {RequestInit} [fetchOpts={}] - Additional fetch options (merged with Auth header)
     * @returns {Promise<Response>} Google API response (may still be non-ok after retry)
     */
    const _fetchGoogleWithRetry = async (apiUrl, fetchOpts = {}) => {
      const doFetch = (token) =>
        fetch(apiUrl, {
          ...fetchOpts,
          headers: { ...fetchOpts.headers, Authorization: `Bearer ${token}` },
        });

      let resp = await doFetch(accessToken);

      if ((resp.status === 401 || resp.status === 403) && postOAuthFlow) {
        for (let attempt = 0; attempt < 3; attempt++) {
          await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
          let propagatedToken = null;
          try {
            propagatedToken = await oauth.getAccessToken('gsc').catch(() => null);
          } catch {
            propagatedToken = null;
          }

          if (!propagatedToken || propagatedToken === accessToken) {
            continue;
          }

          accessToken = propagatedToken;
          resp = await doFetch(accessToken);
          if (resp.ok) {
            logger.info('[UserCockpit] ✓ Post-OAuth token propagation retry resolved auth');
            break;
          }
        }
      }

      if (resp.status === 401 || resp.status === 403) {
        logger.warn(`[UserCockpit] Google API returned ${resp.status}, attempting token refresh…`);
        try {
          const { TokenManager } = await import('../oauth/token-manager.mjs');
          const manager = new TokenManager(env, userTenant.siteId, 'gsc');
          const oauthConfig = userTenant.getOAuthConfig?.('gsc') || userTenant.oauth?.google?.gsc;
          await manager.forceRefresh({
            clientId: oauthConfig?.clientId || env.GOOGLE_CLIENT_ID,
            clientSecret: oauthConfig?.clientSecret || env.GOOGLE_CLIENT_SECRET,
          });
          const fresh = await oauth.getAccessToken('gsc');
          if (fresh) {
            accessToken = fresh;
            resp = await doFetch(accessToken);
            if (resp.ok) {
              logger.info('[UserCockpit] ✓ Token refresh resolved the issue');
            }
          }
        } catch (refreshErr) {
          logger.error('[UserCockpit] Token refresh failed:', refreshErr.message);
        }
      }

      return resp;
    };

    // ── 2. Resolve target site ────────────────────────────────────────
    // Skip Google API validation if we already have fresh cached data or no GSC
    if (!usedCacheFastPath && hasGsc) {
      if (!siteUrl) {
        const sitesResp = await _fetchGoogleWithRetry(GSC_API.BASE_URL);

        if (!sitesResp.ok) {
          const statusCode = sitesResp.status;
          let googleError = '';
          try {
            googleError = await sitesResp.text();
          } catch (e) {
            logger.warn('[UserCockpit] Non-critical error:', e.message || e);
          }
          logger.error(`[UserCockpit] Sites API error ${statusCode}:`, googleError);

          if (statusCode === 401 || statusCode === 403) {
            const reason = _extractGoogleErrorReason(googleError);
            let userMessage;
            if (_isLikelyPermissionIssue(statusCode, reason)) {
              userMessage =
                'Google Search Console denied access for your account. Make sure your Google account has at least one verified site in Search Console, and that you granted the required permissions during sign-in.';
            } else {
              userMessage =
                'Your Google session has expired or permissions have changed. Please reconnect your account to continue.';
              logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.TOKEN_EXPIRED, {
                page: '/my',
                detail: reason || `HTTP ${statusCode}`,
              }).catch(() => { }); /* silent: telemetry */
            }
            return serveAuthGatePage(request, {
              errorMessage: userMessage,
              reconnectUrl: reconnectUrlCurrent,
            });
          }
          logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.GSC_FETCH_FAILED, {
            page: '/my',
            error: `Sites API HTTP ${statusCode}`,
          }).catch(() => { }); /* silent: telemetry */
          return serveAuthGatePage(request, {
            errorMessage:
              'Unable to reach Google Search Console right now. Please try again in a moment or reconnect.',
            reconnectUrl: reconnectUrlNoQuery,
          });
        }

        const sitesData = await sitesResp.json();
        const sites = _normalizeSiteEntries(sitesData.siteEntry || []);
        if (sites.length > 0) {
          availableSites = sites;
          env.KV_ANALYTICS.put(availableSitesKey, JSON.stringify(sites), {
            expirationTtl: TTL.OAUTH_TOKEN,
          }).catch(() => { }); /* silent: cache write is non-critical */
        }

        if (sites.length === 0) {
          logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.GSC_NO_SITES, {
            page: '/my',
          }).catch(() => { }); /* silent: telemetry */
          return serveAuthGatePage(request, {
            errorMessage:
              'No verified sites found in your Google Search Console. You need to add and verify at least one site at search.google.com/search-console before connecting.',
            reconnectUrl: reconnectUrlNoQuery,
          });
        }

        if (sites.length > 1) {
          const selectedStillValid =
            persistedSelectedSite && sites.some((s) => s.siteUrl === persistedSelectedSite);
          if (selectedStillValid) {
            siteUrl = persistedSelectedSite;
          } else {
            logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.SITE_PICKER_SHOWN, {
              page: '/my',
              detail: `${sites.length}_sites`,
            }).catch(() => { }); /* silent: telemetry */
            return serveSitePickerPage(request, env, sites, brand, persistedSelectedSite || '');
          }
        } else {
          siteUrl = sites[0].siteUrl;
        }
      } else {
        const validateResp = await _fetchGoogleWithRetry(
          `${GSC_API.BASE_URL}/${encodeURIComponent(siteUrl)}`
        );
        if (!validateResp.ok) {
          const statusCode = validateResp.status;
          logger.warn(`[UserCockpit] Site validation failed for ${siteUrl}: ${statusCode}`);
          if (statusCode === 401 || statusCode === 403) {
            let googleError = '';
            try {
              googleError = await validateResp.text();
            } catch {
              googleError = '';
            }

            const reason = _extractGoogleErrorReason(googleError);
            const isPermissionIssue = _isLikelyPermissionIssue(statusCode, reason);

            if (isPermissionIssue) {
              logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.GSC_FETCH_FAILED, {
                page: '/my',
                error: `validate_permission:${reason || statusCode}`,
              }).catch(() => { }); /* silent: telemetry */
            } else {
              logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.TOKEN_EXPIRED, {
                page: '/my',
                detail: reason || `validate_${statusCode}`,
              }).catch(() => { }); /* silent: telemetry */
            }

            return serveAuthGatePage(request, {
              errorMessage: isPermissionIssue
                ? 'Google Search Console denied access for your account. Make sure your Google account has at least one verified site in Search Console, and that you granted the required permissions during sign-in.'
                : 'Your Google session has expired or permissions have changed. Please reconnect to continue viewing your data.',
              reconnectUrl: reconnectUrlCurrent,
            });
          }
          if (statusCode === 404) {
            let recoveredFromFallback = false;
            const sitesResp = await _fetchGoogleWithRetry(GSC_API.BASE_URL);
            if (sitesResp.ok) {
              const sitesData = await sitesResp.json();
              const sites = _normalizeSiteEntries(sitesData.siteEntry || []);
              if (sites.length > 0) {
                availableSites = sites;
                env.KV_ANALYTICS.put(availableSitesKey, JSON.stringify(sites), {
                  expirationTtl: TTL.OAUTH_TOKEN,
                }).catch(() => { }); /* silent: cache write is non-critical */
              }

              if (hasExplicitSiteSelection) {
                const equivalentSite = _findEquivalentSite(sites, siteUrl);
                if (equivalentSite?.siteUrl) {
                  siteUrl = equivalentSite.siteUrl;
                  recoveredFromFallback = true;
                }
              } else if (sites.length === 1) {
                siteUrl = sites[0].siteUrl;
                recoveredFromFallback = true;
              } else if (sites.length > 1) {
                return serveSitePickerPage(
                  request,
                  env,
                  sites,
                  brand,
                  persistedSelectedSite || ''
                );
              }
            }
            if (recoveredFromFallback) {
              // Continue with recovered site selection.
            } else {
              logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.GSC_FETCH_FAILED, {
                page: '/my',
                error: `site_not_found:${siteUrl}`,
              }).catch(() => { }); /* silent: telemetry */
              return serveAuthGatePage(request, {
                errorMessage: `The site "${siteUrl}" was not found in your Google Search Console. It may have been removed. Please reconnect to select a different site.`,
                reconnectUrl: reconnectUrlBase,
              });
            }
          }
        }
      }
    } // end !usedCacheFastPath && hasGsc

    if (hasGsc && siteUrl && siteUrl !== persistedSelectedSite) {
      try {
        await env.KV_ANALYTICS.put(selectedSiteKey, siteUrl, { expirationTtl: TTL.OAUTH_TOKEN });
        persistedSelectedSite = siteUrl;
      } catch (selectedSiteErr) {
        logger.warn('[UserCockpit] Failed to persist selected site:', selectedSiteErr.message);
      }
    }

    const analyticsTenant = await resolveTenantContextForSiteUrl(env, siteUrl, tenant);

    // ── 3. Check cache before fetching fresh data ─────────────────
    if (!consolidatedData && !forceRefresh) {
      const applyCacheEntry = (cached, detail = 'step3') => {
        if (
          !cached?.cachedAt ||
          !cached?.data ||
          (hasGsc ? cached?.siteUrl !== siteUrl : false) ||
          cached?.days !== days
        ) {
          return false;
        }
        const ageMs = Date.now() - cached.cachedAt;
        if (ageMs >= TTL_MS.FOUR_HOURS) {
          return false;
        }

        consolidatedData = cached.data;
        if (!consolidatedData.metadata) {
          consolidatedData.metadata = { extractedAt: new Date(cached.cachedAt).toISOString() };
        }
        consolidatedData.cachedAt = cached.cachedAt;
        if (cached.siteUrl) {
          siteUrl = cached.siteUrl;
        }
        logger.info(
          `[UserCockpit] ✓ Cache hit (${Math.round(ageMs / 60000)}m old) for ${sessionUser.email}`
        );
        logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.COCKPIT_CACHE_HIT, {
          page: '/my',
          detail,
        }).catch(() => { }); /* silent: telemetry */
        return true;
      };

      // Reuse phase-1 cache payload to avoid duplicate KV reads on hot paths.
      let usedStep3Cache = applyCacheEntry(cachedEntry, 'step3-phase1');
      try {
        if (!usedStep3Cache && !cachedEntry) {
          const cached = await env.KV_ANALYTICS.get(consolidatedCacheKey, 'json');
          usedStep3Cache = applyCacheEntry(cached, 'step3');
        }
      } catch (cacheErr) {
        logger.warn('[UserCockpit] Cache read failed:', cacheErr.message);
      }
    }

    if (!consolidatedData) {
      logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.COCKPIT_CACHE_MISS, {
        page: '/my',
      }).catch(() => { }); /* silent: telemetry */

      // ── 3b. Determine data-fetch strategy (GSC vs multi-source) ───
      if (hasGsc && siteUrl) {
        const extractionVariantKey = buildCockpitVariantKey(siteUrl, days);
        const siteDomain = siteUrl.replace(/^(sc-domain:|https?:\/\/)/, '').replace(/\/$/, '');

        // Show loading interstitial on first visit (no cache) — async fetch in background
        const isFirstLoad = url.searchParams.get('_loading') !== '1';
        if (isFirstLoad && ctx && ctx.waitUntil) {
          // Kick off background GSC fetch so cockpit-data API can serve it
          logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.LOADING_PAGE_SHOWN, {
            page: '/my',
            detail: siteDomain,
          }).catch(() => { }); /* silent: telemetry */
          const lock = await acquireExtractionLock(env, userKvPrefix, extractionVariantKey, {
            source: 'user-cockpit-bg',
            siteUrl,
            days,
          });
          if (lock.acquired) {
            ctx.waitUntil(
              (async () => {
                try {
                  const { fetchGSCData } = await import('./gsc-fetcher.mjs');
                  const data = await fetchGSCData(siteUrl, accessToken, days, env);
                  await env.KV_ANALYTICS.put(
                    consolidatedCacheKey,
                    JSON.stringify({ data, cachedAt: Date.now(), siteUrl, days }),
                    { expirationTtl: TTL.CONSOLIDATED_DATA }
                  );
                  logger.info(
                    `[UserCockpit] ✓ Background GSC fetch complete for ${sessionUser.email}`
                  );
                  // Log data-ready event from inside waitUntil — this fires after the loading
                  // page is already shown, giving admin visibility into when data first arrived.
                  logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.GSC_DATA_READY, {
                    page: '/my',
                    detail: siteUrl,
                  }).catch(() => { }); /* silent: telemetry */
                } catch (bgErr) {
                  logger.warn('[UserCockpit] Background GSC fetch failed:', bgErr.message);
                  const isTimeout =
                    bgErr.message?.includes('timeout') ||
                    bgErr.message?.includes('abort') ||
                    bgErr.name === 'AbortError';
                  if (isTimeout) {
                    logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.GSC_TIMEOUT, {
                      page: '/my',
                      error: bgErr.message,
                    }).catch(() => { }); /* silent: telemetry */
                  } else {
                    logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.GSC_FETCH_FAILED, {
                      page: '/my',
                      error: bgErr.message,
                    }).catch(() => { }); /* silent: telemetry */
                  }
                } finally {
                  await releaseExtractionLock(env, userKvPrefix, extractionVariantKey, lock.token);
                }
              })()
            );
          } else {
            logger.info(
              `[UserCockpit] Extraction already in-flight for ${sessionUser.email} (${siteDomain})`
            );
          }
          return serveLoadingPage(workerUrl, siteDomain, siteUrl, {
            userEmail: sessionUser.email,
            brand,
          });
        }

        // Fallback: synchronous fetch (loading page redirect or direct hit)
        const lock = await acquireExtractionLock(env, userKvPrefix, extractionVariantKey, {
          source: 'user-cockpit-sync',
          siteUrl,
          days,
        });
        if (!lock.acquired) {
          logger.info(
            `[UserCockpit] Sync fetch deferred; extraction in-flight for ${sessionUser.email} (${siteDomain})`
          );
          return serveLoadingPage(workerUrl, siteDomain, siteUrl, {
            userEmail: sessionUser.email,
            brand,
          });
        }

        try {
          const { fetchGSCData } = await import('./gsc-fetcher.mjs');
          consolidatedData = await fetchGSCData(siteUrl, accessToken, days, env);
        } finally {
          await releaseExtractionLock(env, userKvPrefix, extractionVariantKey, lock.token);
        }
        // Log background fetch completion (also fired by the background path inside ctx.waitUntil)
        if (consolidatedData) {
          logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.GSC_DATA_READY, {
            page: '/my',
            detail: siteDomain,
          }).catch(() => { }); /* silent: telemetry */
        }
      } else {
        // ── Non-GSC multi-source fetch ─────────────────────────────
        // User connected via Cloudflare/GA4/Vercel/Netlify but has no GSC.
        // Use the registry to lazy-load proper adapter instances (not static catalog metadata).
        const { createPlatformRegistry } = await import('../platforms/registry.mjs');
        const registry = createPlatformRegistry();
        const fetches = [];

        if (hasCloudflare) {
          fetches.push(
            (async () => {
              try {
                const adapter = await registry.getAdapter('cloudflare');
                const result = await adapter.extract(
                  {
                    apiToken: userSettings.cloudflareToken,
                    zoneId: userSettings.cloudflareZoneId,
                  },
                  { days }
                );
                return { platform: 'cloudflare', data: result };
              } catch (e) {
                logger.warn('[UserCockpit] CF extract failed:', e.message);
                return null;
              }
            })()
          );
        }
        if (hasFirebase && accessToken) {
          fetches.push(
            (async () => {
              try {
                const adapter = await registry.getAdapter('firebase');
                const result = await adapter.extract(
                  {
                    propertyId: userSettings.ga4PropertyId,
                    accessToken: accessToken,
                  },
                  { days }
                );
                return { platform: 'firebase', data: result };
              } catch (e) {
                logger.warn('[UserCockpit] GA4 extract failed:', e.message);
                return null;
              }
            })()
          );
        }
        if (hasVercel) {
          fetches.push(
            (async () => {
              try {
                const adapter = await registry.getAdapter('vercel');
                const result = await adapter.extract(
                  {
                    apiToken: userSettings.vercelToken,
                    projectId: userSettings.vercelProjectId,
                  },
                  { days }
                );
                return { platform: 'vercel', data: result };
              } catch (e) {
                logger.warn('[UserCockpit] Vercel extract failed:', e.message);
                return null;
              }
            })()
          );
        }
        if (hasNetlify) {
          fetches.push(
            (async () => {
              try {
                const adapter = await registry.getAdapter('netlify');
                const result = await adapter.extract(
                  {
                    apiToken: userSettings.netlifyToken,
                    siteId: userSettings.netlifySiteId,
                  },
                  { days }
                );
                return { platform: 'netlify', data: result };
              } catch (e) {
                logger.warn('[UserCockpit] Netlify extract failed:', e.message);
                return null;
              }
            })()
          );
        }
        if (hasShopify) {
          fetches.push(
            (async () => {
              try {
                const { extractShopifyData } = await import('../extractors/shopify.mjs');
                const result = await extractShopifyData(env, {
                  shopDomain: userSettings.shopifyDomain,
                  accessToken: userSettings.shopifyAccessToken,
                });
                return result ? { platform: 'shopify', data: result } : null;
              } catch (e) {
                logger.warn('[UserCockpit] Shopify extract failed:', e.message);
                return null;
              }
            })()
          );
        }

        const results = (await Promise.allSettled(fetches))
          .map((r) => (r.status === 'fulfilled' ? r.value : null))
          .filter(Boolean);

        // Build a minimal consolidatedData structure from multi-source results
        const { consolidateData } = await import('../consolidation/consolidator.mjs');
        const sourceMap = {};
        for (const r of results) {
          sourceMap[r.platform] = r.data;
        }

        consolidatedData = await consolidateData({
          gsc: null,
          cloudflare: sourceMap.cloudflare || null,
          bing: null,
          firebase: sourceMap.firebase || null,
          vercel: sourceMap.vercel || null,
          netlify: sourceMap.netlify || null,
          shopify: sourceMap.shopify || null,
        });

        // Set siteUrl from env or infer from connected platform domain
        if (!siteUrl) {
          siteUrl = env.SITE_URL || userSettings.siteDomain || 'unknown';
        }

        logger.info(
          `[UserCockpit] ✓ Multi-source fetch (${results.map((r) => r.platform).join(', ')}) for ${sessionUser.email}`
        );
      }

      // Cache fresh data for subsequent requests
      try {
        await env.KV_ANALYTICS.put(
          consolidatedCacheKey,
          JSON.stringify({ data: consolidatedData, cachedAt: Date.now(), siteUrl, days }),
          { expirationTtl: TTL.AI_RECOMMENDATIONS }
        );
      } catch (cacheErr) {
        logger.warn('[UserCockpit] Failed to cache consolidated data:', cacheErr.message);
      }
    } // end cache-miss block (steps 3b–5)

    if (consolidatedData && siteUrl && analyticsTenant) {
      try {
        await mirrorConsolidatedDataToTenant(env, analyticsTenant, consolidatedData, {
          siteUrl,
          days,
          source: 'user-cockpit',
        });
      } catch (tenantMirrorErr) {
        logger.warn('[UserCockpit] Tenant mirror failed (non-fatal):', tenantMirrorErr.message);
      }

      if (ctx?.waitUntil) {
        try {
          await scheduleTenantAnalysisSync(ctx, env, analyticsTenant, {
            siteUrl,
            days,
            source: 'user-cockpit-analysis-sync',
          });
        } catch (tenantAnalysisErr) {
          logger.warn(
            '[UserCockpit] Tenant analysis sync failed (non-fatal):',
            tenantAnalysisErr.message
          );
        }
      }
    }

    const status = hasGsc ? await oauth.getStatus('gsc') : null;
    const userEmail = status?.userId || sessionUser.email || 'User';
    siteUrl = siteUrl || env.SITE_URL || 'unknown';
    const siteDomain = siteUrl.replace(/^(sc-domain:|https?:\/\/)/, '').replace(/\/$/, '');
    if (!availableSites.length && siteUrl) {
      availableSites = [{ siteUrl, domain: siteDomain, permissionLevel: null }];
    }

    // ── 5b. Load user-scoped AI enrichment from KV ─────────────────
    // Only read keys that are ACTUALLY WRITTEN for users:
    //   - user:{email}:latest-ai-result   — written by admin-enrichment + background enrichment below
    //   - user:{email}:latest-pagespeed   — written by admin-enrichment
    // Anomalies, trends, intent, predictions are produced by the admin cron
    // pipeline and stored in tenant-scoped KV → loaded in the platform fallback below.
    // Impact data comes from D1 via getEffectivenessSummary.
    let aiResult = null,
      anomalyResults = null,
      trends = null;
    let intentAnalysis = null,
      predictions = null;
    let pageSpeed = null,
      impactData = null;
    let outcomeScores = {};
    let aiAnalysisCompleted = false; // Track if user has completed initial AI analysis

    try {
      const [cachedAi, cachedPageSpeed, cachedAiStatus] = await Promise.allSettled([
        env.KV_ANALYTICS.get(`${userKvPrefix}:latest-ai-result`, 'json'),
        env.KV_ANALYTICS.get(`${userKvPrefix}:latest-pagespeed`, 'json'),
        env.KV_ANALYTICS.get(`${userKvPrefix}:ai-analysis-status`, 'json'),
      ]);
      const v = (r) => (r.status === 'fulfilled' ? r.value : null);
      aiResult = v(cachedAi);
      pageSpeed = v(cachedPageSpeed);
      const aiStatus = v(cachedAiStatus);
      aiAnalysisCompleted = aiStatus?.completed === true;
      if (aiResult) {
        logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.AI_RESULT_VIEWED, {
          page: '/my',
        }).catch(() => { }); /* silent: telemetry */
      }
    } catch (loadErr) {
      logger.warn('[UserCockpit] Failed to load cached AI data:', loadErr.message);
    }

    // ── 5b′. Load platform-level data for fields user pipeline doesn't populate ─
    // The scheduled admin pipeline produces opportunities, clusters, content audit,
    // SERP analysis, backlinks, etc. Fall back to tenant KV so the user cockpit
    // renders the same sections as the admin cockpit.
    let opportunities = null,
      clusters = null,
      contentAudit = null,
      contentRewrites = null;
    let serpAnalysis = null,
      indexingResults = null,
      backlinks = null,
      backlinkTrends = null;
    let contentBriefs = null,
      weeklyMissionState = null;
    let ownershipTrendline = null;
    let outboundStats = null;
    let agentQueue = [];
    let agentLedger = [];
    let agentCumulativeImpact = null;
    let automationPolicy = null;
    const platformRecommendationBatches = [];

    if (analyticsTenant) {
      // ── Site-scoping guard ──────────────────────────────────────────
      // Platform fallback data is produced by the admin cron for SITE_URL.
      // Only use it if the user's selected site matches the admin site,
      // preventing cross-site data leakage in multi-site deployments.
      const adminSite = (env.SITE_URL || '')
        .replace(/^(sc-domain:|https?:\/\/)/, '')
        .replace(/\/$/, '');
      const siteMatches =
        !adminSite || siteDomain === adminSite || siteDomain.endsWith('.' + adminSite);

      const _tkvGet = analyticsTenant.kvGet
        ? (k, t) => analyticsTenant.kvGet(k, t)
        : siteMatches ? (k, t) => env.KV_ANALYTICS.get(k, t) : () => Promise.resolve(null);
      const _tHistGet = analyticsTenant.historyGet
        ? (k, t) => analyticsTenant.historyGet(k, t)
        : siteMatches ? (k, t) => env.KV_HISTORY?.get(k, t) : () => Promise.resolve(null);
      const _tHistList = analyticsTenant.historyList
        ? (o) => analyticsTenant.historyList(o)
        : siteMatches ? (o) => env.KV_HISTORY?.list(o) : () => Promise.resolve({ keys: [] });

      if (!siteMatches) {
        logger.warn(
          `[UserCockpit] Site mismatch - user site "${siteDomain}" != admin site "${adminSite}". Skipping platform fallback.`
        );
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
          const pv = (r) => (r.status === 'fulfilled' ? r.value : null);
          opportunities = pv(platformResults[0]);
          clusters = pv(platformResults[1]);
          {
            const rawContentAudit = pv(platformResults[2]);
            contentAudit = normalizeContentAuditForRead(rawContentAudit);
          }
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
                  list.keys.map((key) => _tHistGet(key.name, 'json'))
                );
                for (const r of batchResults) {
                  if (r.status === 'fulfilled' && r.value) {
                    platformRecommendationBatches.push(r.value);
                  }
                }
              }
            } catch (e) {
              logger.warn('[UserCockpit] Non-critical error:', e.message || e);
            }
          }

          // Normalize content rewrites (same as loadLatestAnalyticsData)
          if (contentRewrites) {
            const { normalizeRewrites } = await import('./api-routes.mjs');
            contentRewrites = {
              ...contentRewrites,
              rewrites: normalizeRewrites(
                contentRewrites.rewrites ||
                contentRewrites.pages ||
                (Array.isArray(contentRewrites) ? contentRewrites : [])
              ),
            };
          }

          logger.info('[UserCockpit] ✓ Platform data loaded as fallback');
        } catch (platformErr) {
          logger.warn(
            '[UserCockpit] Platform data fallback failed (non-fatal):',
            platformErr.message
          );
        }
      } // end siteMatches

      // Load weekly mission state from KV_HISTORY (cross-device sync)
      try {
        const now = new Date();
        const day = now.getUTCDay();
        const monday = new Date(now);
        monday.setUTCDate(now.getUTCDate() - ((day + 6) % 7));
        const weekKey = 'wm-week-' + monday.toISOString().slice(0, 10);
        weeklyMissionState = (await _tHistGet('weekly-mission:' + weekKey, 'json')) || null;
        if (weeklyMissionState) {
          logger.info(`[UserCockpit] ✓ Weekly mission state loaded for week ${weekKey}`);
        }
      } catch {
        weeklyMissionState = null;
      }

      // Load impact attribution data for the virtuous feedback cycle
      try {
        const { getEffectivenessSummary, generateCheckIns } =
          await import('../feedback/impact-tracker.mjs');
        impactData = await getEffectivenessSummary(env, { days: 90 }, siteDomain);
        // Generate check-in notifications server-side where env (KV) is available.
        // cockpit-renderer.mjs cannot access KV, so check-ins must be pre-generated here.
        const checkIns = await generateCheckIns(env, siteDomain);
        if (checkIns?.length) {
          impactData = { ...impactData, checkIns };
        }
      } catch (e) {
        logger.warn('[UserCockpit] Non-critical error:', e.message || e);
      }

      // Load outcome scores for action contract prioritization feedback
      try {
        const { createActionContractEngine } = await import('../ai/action-contract.mjs');
        const contractEngine = createActionContractEngine(env);
        outcomeScores = await contractEngine.getOutcomeScores(siteDomain || 'default-site');
      } catch {
        /* non-critical */
      }

      // ── Load Agent execution queue data for Agent tab ───────────────
      try {
        const { listActive, getLedger, computeCumulativeImpact } = await import(
          '../agent/execution-queue.mjs'
        );
        const agentScope = siteDomain || userEmail;
        const [active, ledger] = await Promise.all([
          listActive(env.KV_ANALYTICS, agentScope),
          getLedger(env.KV_ANALYTICS, agentScope),
        ]);
        agentQueue = active || [];
        agentLedger = ledger || [];
        agentCumulativeImpact = computeCumulativeImpact(agentLedger);
      } catch {
        /* non-critical — Agent tab will show empty states */
      }
      try {
        if (env.DB) {
          const { getAutomationPolicy } = await import('../platform/automation-policy.mjs');
          automationPolicy = await getAutomationPolicy(env, {
            siteId: siteDomain || userEmail,
            createIfMissing: false,
          });
        }
      } catch {
        /* non-critical */
      }

      // Load outbound pipeline stats from D1 (prospect funnel counts)
      if (env.DB) {
        try {
          const row = await env.DB.prepare(
            `SELECT
              COUNT(*) AS total,
              SUM(CASE WHEN status = 'new' THEN 1 ELSE 0 END) AS discovered,
              SUM(CASE WHEN status = 'enriched' THEN 1 ELSE 0 END) AS enriched,
              SUM(CASE WHEN status = 'qualified' THEN 1 ELSE 0 END) AS qualified,
              SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent,
              SUM(CASE WHEN status = 'engaged' THEN 1 ELSE 0 END) AS engaged,
              SUM(CASE WHEN status = 'converted' THEN 1 ELSE 0 END) AS converted
            FROM lead_sources`
          ).first();
          if (row && row.total > 0) {
            outboundStats = {
              total: row.total,
              funnel: {
                discovered: row.discovered || 0,
                enriched: row.enriched || 0,
                qualified: row.qualified || 0,
                sent: row.sent || 0,
                engaged: row.engaged || 0,
                converted: row.converted || 0,
              },
            };
          }
        } catch (e) {
          logger.warn('[UserCockpit] Outbound stats query failed (non-fatal):', e.message);
        }
      }

      // Load latest ownership trendline rollups from R2 (Phase 3-B read path).
      if (env.R2_ANALYTICS) {
        try {
          const { loadOwnershipRollupsFromR2 } =
            await import('../insights/answer-surface-trendline.mjs');
          ownershipTrendline = await loadOwnershipRollupsFromR2(env.R2_ANALYTICS, {
            tenantId: analyticsTenant.siteId,
            siteId: analyticsTenant.siteId,
          });
        } catch (e) {
          logger.warn('[UserCockpit] Ownership trendline load failed (non-fatal):', e.message);
        }
      }
    }

    // Note: trends, anomalies, intent, and predictions are now loaded in the
    // platform fallback batch above — no separate fallback needed.

    // ── 5c. Background AI enrichment using PLATFORM key (free) ───────
    if (ctx && ctx.waitUntil && (!aiResult || _isCacheStale(aiResult))) {
      ctx.waitUntil(
        (async () => {
          try {
            logger.info(`[UserCockpit] Starting background AI enrichment for ${userEmail}`);
            const { createAiEngineClient } = await import('../ai/ai-engine-client.mjs');
            const aiEngine = createAiEngineClient(env);
            if (!aiEngine?.enabled) {
              logger.info('[UserCockpit] AI engine not configured — skipping enrichment');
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
                recommendations: extractRecommendations(aiResponse.response),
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
              logger.info(`[UserCockpit] ✓ AI enrichment complete for ${userEmail}`);
            }
          } catch (aiErr) {
            logger.warn(
              '[UserCockpit] Background AI enrichment failed (non-fatal):',
              aiErr.message
            );
          }
        })()
      );
    }

    // ── 6. Build auth context & UI injections ──────────────────────
    // userSettings already loaded at step 1 — no redundant KV read needed.

    const cockpitCommunications = resolveCommunications(
      tenant?.config?.communications || {},
      tenant?.config?.branding || {}
    );

    const setupBanner = buildSetupStatusBanner(workerUrl, siteUrl, userEmail, {
      gsc: hasGsc,
      bing: Boolean(userSettings.bingApiKey),
      cloudflare: hasCloudflare,
      firebase: hasFirebase,
      vercel: hasVercel,
      netlify: hasNetlify,
      ai: Boolean(userSettings.aiApiKey),
      pageSpeed: Boolean(userSettings.pageSpeedApiKey),
      contentAudit: false,
    }, brand, cockpitCommunications);

    const subStatus = await checkSubscriptionStatus(env, userEmail);
    const creditBadge = buildCreditBadge(workerUrl, siteUrl, subStatus);
    const supportFooter = buildSupportFooter(workerUrl, siteUrl, brand);
    const upgradeNudge = buildUpgradeNudge(workerUrl, siteUrl, subStatus);

    // ── First-run banner (shown once per user) ──
    let firstRunBanner = '';
    try {
      const firstRunKey = `${userKvPrefix}:first-run-seen`;
      if (!firstRunSeen) {
        const headline =
          consolidatedData?.pulse?.headline || consolidatedData?.summary?.headline || '';
        firstRunBanner = buildFirstRunBanner(headline, brand.productName, cockpitCommunications);
        // Mark as seen (non-blocking)
        env.KV_ANALYTICS.put(firstRunKey, '1', { expirationTtl: TTL.OAUTH_TOKEN }).catch(
          () => { }
        ); /* silent: non-critical UX flag */
        firstRunSeen = '1';
      }
    } catch {
      /* fail-open — skip banner */
    }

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
        'Batch Analysis',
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
        showUpgradePrompt: aiAnalysisCompleted && !isAvailable, // Show upgrade after completion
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
          'Batch Analysis',
        ],
        providers: {},
        userHasAccess: false,
        analysisCompleted: aiAnalysisCompleted,
        showUpgradePrompt: aiAnalysisCompleted,
      };
    }

    // ── 6b. Load share metadata for status indicators ─────────────────
    // Build a Map of taskId → { shareCount, totalViews } for UI badges.
    // Non-blocking — failure is silent (indicators just won't show).
    let shareMetadata = {};
    try {
      const shares = await listShares(env, userEmail);
      shareMetadata = buildShareMetadataMap(shares);
    } catch {
      // Share metadata is optional — don't block cockpit render
    }

    // ── 6c. Run Insights Engine (auto-detects issues from consolidated GSC data) ──
    let insightsEngine = null;
    let linkProspects = null;
    try {
      // Try loading cached insights first (written by scheduled handler)
      // Always use tenant-scoped reads — never fall back to unscoped KV
      const cachedInsights = tenant?.kvGet
        ? await tenant.kvGet('latest-insights-engine', 'json')
        : null;

      if (cachedInsights) {
        insightsEngine = cachedInsights;
        logger.info(
          `[UserCockpit] ✓ Cached insights loaded (${cachedInsights.insights?.length || 0} insights)`
        );
      } else if (consolidatedData && Object.keys(consolidatedData).length > 0) {
        // Run on-the-fly if not cached
        logger.info(
          `[UserCockpit] Running insights engine on-the-fly (keys: ${Object.keys(consolidatedData).join(',')})`
        );
        const { runInsightsEngine } = await import('../insights/insights-engine.mjs');
        const { createAiEngineClient } = await import('../ai/ai-engine-client.mjs');
        const aiClient = createAiEngineClient(env);
        insightsEngine = await runInsightsEngine(consolidatedData, {
          siteUrl: env.SITE_URL || '',
          contentAudit: contentAudit || undefined,
          indexingResults: indexingResults || undefined,
          pageSpeed: pageSpeed || undefined,
          productName: brand?.productName || undefined,
          aiEngine: aiClient?.enabled ? aiClient : undefined,
          ownershipTrendline: ownershipTrendline || undefined,
          r2Analytics: env.R2_ANALYTICS || undefined,
          tenantId: tenant?.siteId || undefined,
          siteId: tenant?.siteId || undefined,
        });
        logger.info(
          `[UserCockpit] Insights engine produced ${insightsEngine?.insights?.length || 0} insights`
        );
      } else {
        logger.info(`[UserCockpit] Skipped insights engine — no consolidated data`);
      }

      // Link prospects — tenant-scoped only, no unscoped fallback
      const cachedProspects = tenant?.kvGet
        ? await tenant.kvGet('latest-link-prospects', 'json')
        : null;

      if (cachedProspects) {
        linkProspects = cachedProspects;
      } else if (serpAnalysis?.competitors || consolidatedData?.gsc?.queries?.length) {
        const { identifyLinkProspects } = await import('../agents/link-prospect-agent.mjs');
        const prospectResult = identifyLinkProspects(consolidatedData, serpAnalysis, backlinks, {
          siteUrl: env.SITE_URL || '',
        });
        linkProspects = prospectResult;
      }
    } catch (insightsErr) {
      logger.warn('[UserCockpit] Insights engine failed (non-fatal):', insightsErr.message);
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
      shareMetadata,
      insightsEngine,
      linkProspects,
      ownershipTrendline,
      outboundStats,
      outcomeScores,
      agentQueue,
      agentLedger,
      agentCumulativeImpact,
      automationPolicy,
      branding: {
        ...brand,
      },
      tenantInfo: {
        siteId: 'user-oauth',
        domain: siteDomain,
        displayName: siteDomain,
        selectedPropertyDomain: siteDomain,
        selectedPropertySiteUrl: siteUrl,
        availableProperties: availableSites,
      },
      // ── Auth context & injections (rendered directly in template) ──
      authContext: {
        isAuthenticated: true,
        logoutUrl: '/my/logout',
      },
      injections: {
        afterHeader: firstRunBanner + setupBanner + creditBadge,
        beforeBody: supportFooter + upgradeNudge,
      },
    };

    // ── 7. Render cockpit (precompute fast-path or full pipeline) ──
    const { streamRenderCockpit } = await import('../visualization/cockpit/cockpit-renderer.mjs');

    // ── 7a. Run raw data through the contract factory ─────────────────
    // Guarantees every field exists with sensible defaults. The contract
    // also derives AppState (section visibility, enrichment status, etc.)
    const { analyticsData: contractData, appState } = buildContracts(analyticsData, {
      role: 'user',
      isAuthenticated: true,
      email: userEmail,
      siteId: 'user-oauth',
      pipeline: 'user-oauth',
      connectedSources: {
        gsc: hasGsc,
        bing: Boolean(userSettings.bingApiKey),
        cloudflare: hasCloudflare,
        firebase: hasFirebase,
        vercel: hasVercel,
        netlify: hasNetlify,
      },
    });
    // Overlay appState onto the analyticsData so the renderer can access it
    contractData.appState = appState;

    // Try loading precomputed insight data (skips CPU-intensive pipeline)
    const precomputeVariantKey = buildCockpitVariantKey(siteUrl, days);
    let precomputed = null;
    if (!forceRefresh) {
      precomputed = await loadPrecomputed(env, userKvPrefix, {
        variantKey: precomputeVariantKey,
      });
      if (precomputed) {
        const precomputedMatchesVariant = isPrecomputedCompatible(precomputed, {
          variantKey: precomputeVariantKey,
          sourceExtractedAt: consolidatedData?.metadata?.extractedAt,
        });
        if (!precomputedMatchesVariant) {
          logger.info(
            `[UserCockpit] Precomputed cache variant mismatch/stale source for ${userEmail}; recomputing`
          );
          precomputed = null;
        }
      }
      if (precomputed) {
        // Invalidate precomputed cache if fresh enrichment data arrived since it was built.
        // Without this, AI recommendations and PageSpeed data written to KV after the
        // precompute ran would be invisible for up to 4 hours (the precompute TTL).
        const precomputedMissingAi =
          !precomputed.aiRecs?.length && aiResult?.recommendations?.length;
        const precomputedMissingPageSpeed = !precomputed.pageSpeed && pageSpeed;
        const precomputedMissingInsights =
          !precomputed.insightsEngine && insightsEngine?.insights?.length;
        if (precomputedMissingAi || precomputedMissingPageSpeed || precomputedMissingInsights) {
          logger.info(
            `[UserCockpit] Precomputed cache stale — fresh enrichment data available, recomputing for ${userEmail}`
          );
          precomputed = null;
        } else {
          logger.info(`[UserCockpit] ✓ Precomputed insights cache hit for ${userEmail}`);
        }
      }
    }

    // Log cockpit render event
    logJourneyEvent(env, sessionUser.email, JOURNEY_EVENTS.COCKPIT_LOADED, {
      page: '/my',
      detail: consolidatedData ? 'cache_hit' : 'fresh_fetch',
    }).catch(() => { }); /* silent: telemetry */

    // On cache miss or refresh, precompute insights in background for next request
    if (!precomputed && ctx?.waitUntil) {
      ctx.waitUntil(
        precomputeAndCache(contractData, env, userKvPrefix, {
          variantKey: precomputeVariantKey,
          sourceMetadata: {
            extractedAt: consolidatedData?.metadata?.extractedAt,
            cachedAt: consolidatedData?.cachedAt,
          },
        })
      );
    }

    return streamRenderCockpit(contractData, precomputed, {
      headers: {
        'Cache-Control': `private, max-age=${TTL.CACHE_SHORT}, stale-while-revalidate=${TTL.SWR_SHORT}`,
      },
    });
  } catch (error) {
    logger.error('[UserCockpit] Error:', error);
    logJourneyEvent(env, 'unknown', JOURNEY_EVENTS.COCKPIT_ERROR, {
      page: '/my',
      error: error?.message || 'unknown',
    }).catch(() => { }); /* silent: telemetry */
    return serveAuthGatePage(request, { errorMessage: 'Something went wrong. Please try again.' });
  }
}
