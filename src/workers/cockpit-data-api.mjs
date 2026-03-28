/**
 * Cockpit Data API — Lightweight JSON endpoint for client-side hydration
 *
 * GET /api/my/cockpit-data
 *
 * Returns the same data that powers the cockpit, but as JSON instead
 * of a full HTML page. Enables:
 *   - SPA-style client-side updates without full page reload
 *   - Mobile app or third-party integrations
 *   - Decoupling data from presentation
 *
 * Uses the same cache layer as the full cockpit (4-hour KV cache).
 * Supports ?refresh=1 to force fresh GSC data.
 */

import { getSessionUser, userSiteId } from './session.mjs';
import { validateQueryParams } from '../validation/middleware.mjs';
import { CockpitQueryParamsSchema } from '../validation/schemas.mjs';
import { TTL, TTL_MS } from '../config/ttl.mjs';
import { GSC_API } from '../config/api-constants.mjs';
import { checkRateLimit } from './middleware.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'cockpit-data-api' });

export async function handleCockpitDataAPI(request, env, tenant) {
  const url = new URL(request.url);

  // ── 0. Validate query parameters ───────────────────────────────────
  let queryParams;
  try {
    const params = Object.fromEntries(url.searchParams);
    queryParams = CockpitQueryParamsSchema.parse(params);
  } catch (err) {
    return new Response(JSON.stringify({ error: 'Invalid query parameters', details: err.message }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  // ── 1. Auth check ──────────────────────────────────────────────────
  const sessionUser = await getSessionUser(request, env);
  if (!sessionUser) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  try {
    // ── 2. Resolve OAuth + site ────────────────────────────────────
    const { OAuthIntegration } = await import('../oauth/oauth-integration.mjs');
    const userTenant = Object.assign(Object.create(tenant), { siteId: userSiteId(sessionUser.email) });
    const oauth = new OAuthIntegration(env, userTenant);
    const accessToken = await oauth.getAccessToken('gsc');

    if (!accessToken) {
      return new Response(JSON.stringify({ error: 'GSC not connected' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const siteUrl = queryParams.site || await _resolveDefaultSite(accessToken);
    if (!siteUrl) {
      return new Response(JSON.stringify({ error: 'No verified GSC sites found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // ── 3. Check cache ─────────────────────────────────────────────
    const days = queryParams.days;
    const forceRefresh = queryParams.refresh;
    const userKvPrefix = `user:${sessionUser.email}`;
    let consolidatedData = null;

    // Rate-limit force-refresh to prevent GSC API quota exhaustion
    if (forceRefresh) {
      const rl = await checkRateLimit(env, `cockpit-refresh:${sessionUser.email}`, 5, 3600);
      if (!rl.allowed) {
        return new Response(JSON.stringify({ error: `Refresh rate limited — try again in ${rl.retryAfter}s` }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' }
        });
      }
    }

    if (!forceRefresh) {
      try {
        const cached = await env.KV_ANALYTICS.get(`${userKvPrefix}:latest-consolidated`, 'json');
        if (cached?.cachedAt && cached?.siteUrl === siteUrl && cached?.days === days) {
          const ageMs = Date.now() - cached.cachedAt;
          if (ageMs < TTL_MS.FOUR_HOURS) {
            consolidatedData = cached.data;
          }
        }
      } catch (e) {
        logger.warn('cockpit_data_api_kv_cache_read_failed', { message: e?.message || 'unknown error' });
      }
    }

    // ── 4. Fetch if cache miss ─────────────────────────────────────
    if (!consolidatedData) {
      const { fetchGSCData } = await import('./gsc-fetcher.mjs');
      consolidatedData = await fetchGSCData(siteUrl, accessToken, days, env);

      try {
        await env.KV_ANALYTICS.put(
          `${userKvPrefix}:latest-consolidated`,
          JSON.stringify({ data: consolidatedData, cachedAt: Date.now(), siteUrl, days }),
          { expirationTtl: TTL.CONSOLIDATED_DATA }
        );
      } catch (e) {
        logger.warn('cockpit_data_api_kv_cache_write_failed', { message: e?.message || 'unknown error' });
      }
    }

    // ── 5. Load AI enrichment from KV ──────────────────────────────
    const v = (r) => r.status === 'fulfilled' ? r.value : null;
    const [cachedAi, cachedTrends] = await Promise.allSettled([
      env.KV_ANALYTICS.get(`${userKvPrefix}:latest-ai-result`, 'json'),
      env.KV_ANALYTICS.get(`${userKvPrefix}:latest-trends`, 'json'),
    ]);

    const siteDomain = siteUrl.replace(/^(sc-domain:|https?:\/\/)/, '').replace(/\/$/, '');

    // ── 6. Return JSON ─────────────────────────────────────────────
    return new Response(JSON.stringify({
      consolidatedData,
      aiResult: v(cachedAi),
      trends: v(cachedTrends),
      meta: {
        siteDomain,
        siteUrl,
        timestamp: new Date().toISOString(),
        cached: Boolean(consolidatedData),
      }
    }), {
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': `private, max-age=${TTL.CACHE_SHORT}`,
      }
    });

  } catch (error) {
    logger.error('cockpit_data_api_error', { error });
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}

/** Resolve the user's default (or only) GSC site. */
async function _resolveDefaultSite(accessToken) {
  try {
    const resp = await fetch(GSC_API.BASE_URL, {
      headers: { 'Authorization': `Bearer ${accessToken}` }
    });
    if (!resp.ok) { return null; }
    const data = await resp.json();
    const sites = (data.siteEntry || []).filter(s => s.permissionLevel !== 'siteUnverifiedUser');
    return sites.length === 1 ? sites[0].siteUrl : null;
  } catch (e) {
    logger.warn('cockpit_data_api_gsc_site_resolution_failed', { message: e?.message || 'unknown error' });
    return null;
  }
}
