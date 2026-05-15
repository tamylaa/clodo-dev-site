/* COUPLING AUDIT — cockpit-data-api.mjs
 * Functions receiving full tenant object where siteId alone might suffice:
 *   - new OAuthIntegration(env, userTenant) line 68
 *       uses: tenant.siteId (KV key prefix), tenant.getAppUrl() (redirect URL),
 *             tenant.getOAuthConfig(provider) (client-id/secret), tenant.oauth.google.*
 *       verdict: needs full TenantContext — NOT a candidate for siteId-only refactor.
 *       note:    userTenant is derived via tenant.withSiteId(userSiteId(email)),
 *                which scopes the KV namespace to the per-user GSC token store.
 * All other I/O in this file uses env.KV_ANALYTICS directly (not tenant).
 * Refactor deferred to Phase 4 (billing adapter extraction) — no action needed here.
 */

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

import { getSessionUser, userSiteId } from '../workers/session.mjs';
import { CockpitQueryParamsSchema } from '../validation/schemas.mjs';
import { TTL, TTL_MS } from '../config/ttl.mjs';
import { COCKPIT_CACHE } from '../config/cockpit-cache-constants.mjs';
import { GSC_API } from '../config/api-constants.mjs';
import { checkRateLimit } from '../workers/middleware.mjs';
import { apiRateLimited } from '../utils/api-envelope.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';
import { OAuthIntegration } from '../oauth/oauth-integration.mjs';
import { repairUserScopedTokenFromLegacy } from '../oauth/user-token-repair.mjs';
import {
  buildCockpitVariantKey,
  buildConsolidatedCacheKey,
  acquireExtractionLock,
  releaseExtractionLock,
} from '../materialization/cockpit-extraction-state.mjs';
import {
  mirrorConsolidatedDataToTenant,
  resolveTenantContextForSiteUrl,
} from '../tenancy/site-tenant-resolution.mjs';
import { extractRecommendations } from '../materialization/cockpit-ai-normalization.mjs';
import { buildUserCockpitApiPayload } from '../materialization/cockpit-materialization.mjs';
import { loadUserDistributionSurfaceRegistry } from './distribution-surfaces-api.mjs';
import { SafeKvWrite } from '../config/kv-write-wrapper.mjs';
import { KV_FAMILIES } from '../config/my-kv-keys.mjs';
import { PAYLOAD_SCHEMA_VERSION } from '../visualization/cockpit/utils/payload-contracts.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'cockpit-data-api' });

// Stale-while-revalidate threshold: once cached data crosses this age we still
// serve it immediately (to keep the product feeling alive for lazy/confused
// users) but kick off a background refresh so the next visit is fresh.
const SWR_STALE_THRESHOLD_MS = 2 * 60 * 60 * 1000; // 2 hours
const CONSOLIDATED_PERSIST_MODE = 'cache-materialization';

function _buildConsolidatedCacheEnvelope({ data, siteUrl, days, source }) {
  return {
    data,
    cachedAt: Date.now(),
    siteUrl,
    days,
    payloadVersion: PAYLOAD_SCHEMA_VERSION,
    provenance: {
      source,
      mode: CONSOLIDATED_PERSIST_MODE,
      freshness: 'fresh',
      family: KV_FAMILIES.CONSOLIDATED,
    },
  };
}

export async function handleCockpitDataAPI(request, env, tenant, ctx = null) {
  const url = new URL(request.url);

  // ── 0. Validate query parameters ───────────────────────────────────
  let queryParams;
  try {
    const params = Object.fromEntries(url.searchParams);
    queryParams = CockpitQueryParamsSchema.parse(params);
  } catch (err) {
    return new Response(
      JSON.stringify({ error: 'Invalid query parameters', details: err.message }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }

  // ── 1. Auth check ──────────────────────────────────────────────────
  const sessionUser = await getSessionUser(request, env);
  if (!sessionUser) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    // ── 2. Resolve OAuth + site ────────────────────────────────────
    // CONTEXT: requires full TenantContext — intentional.
    // OAuthIntegration uses tenant.siteId (KV prefix), tenant.getAppUrl(),
    // tenant.getOAuthConfig(provider), tenant.oauth.google.* — not reducible to siteId alone.
    const userTenant = tenant.withSiteId(userSiteId(sessionUser.email));
    const oauth = new OAuthIntegration(env, userTenant);
    let accessToken = null;
    let accessTokenError = null;
    try {
      accessToken = await oauth.getAccessToken('gsc');
    } catch (tokenErr) {
      accessTokenError = tokenErr?.message || 'unknown error';
      logger.warn('cockpit_data_api_access_token_failed', {
        message: accessTokenError,
      });
    }

    if (!accessToken) {
      const repair = await repairUserScopedTokenFromLegacy(env, {
        tenantSiteId: tenant?.siteId,
        email: sessionUser.email,
        provider: 'gsc',
      }).catch(() => ({ repaired: false, reason: 'repair_failed' }));

      if (repair.repaired) {
        try {
          accessToken = await oauth.getAccessToken('gsc');
          logger.info('cockpit_data_api_access_token_repaired', {
            email: sessionUser.email,
          });
        } catch (retryErr) {
          logger.warn('cockpit_data_api_access_token_repair_read_failed', {
            message: retryErr?.message || 'unknown error',
          });
        }
      } else if (accessTokenError) {
        logger.warn('cockpit_data_api_access_token_unavailable', {
          message: accessTokenError,
          repairReason: repair.reason,
        });
      }
    }

    if (!accessToken) {
      return new Response(JSON.stringify({ error: 'GSC not connected' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const userKvPrefix = `user:${sessionUser.email}`;
    const consolidatedCacheKey = buildConsolidatedCacheKey(userKvPrefix);
    const selectedSiteKey = `${userKvPrefix}:selected-site`;
    const requestedSite = queryParams.site || null;
    let persistedSelectedSite = null;
    if (!requestedSite) {
      try {
        persistedSelectedSite = await env.KV_ANALYTICS.get(selectedSiteKey);
      } catch (e) {
        logger.warn('cockpit_data_api_selected_site_read_failed', {
          message: e?.message || 'unknown error',
        });
      }
    }

    const siteUrl = await _resolveDefaultSite(accessToken, requestedSite || persistedSelectedSite);
    if (!siteUrl) {
      return new Response(JSON.stringify({ error: 'No verified GSC sites found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (siteUrl !== persistedSelectedSite) {
      try {
        await env.KV_ANALYTICS.put(selectedSiteKey, siteUrl, { expirationTtl: TTL.OAUTH_TOKEN });
      } catch (e) {
        logger.warn('cockpit_data_api_selected_site_write_failed', {
          message: e?.message || 'unknown error',
        });
      }
    }

    // ── 3. Check cache ─────────────────────────────────────────────
    const days = queryParams.days;
    const forceRefresh = queryParams.refresh;
    let consolidatedData = null;
    let servedFromCache = false;

    // Rate-limit force-refresh to prevent GSC API quota exhaustion
    if (forceRefresh) {
      const rl = await checkRateLimit(env, `cockpit-refresh:${sessionUser.email}`, 5, 3600);
      if (!rl.allowed) {
        return apiRateLimited(rl.retryAfter, request);
      }
    }

    let cacheAgeMs = null;
    let backgroundRefreshing = false;
    if (!forceRefresh) {
      try {
        const cached = await env.KV_ANALYTICS.get(consolidatedCacheKey, 'json');
        if (cached?.cachedAt && cached?.siteUrl === siteUrl && cached?.days === days) {
          const ageMs = Date.now() - cached.cachedAt;
          if (ageMs < TTL_MS.FOUR_HOURS) {
            consolidatedData = cached.data;
            servedFromCache = true;
            cacheAgeMs = ageMs;
            // Stale-while-revalidate: data is usable but past its comfort age.
            // Serve it now, refresh in the background so the user never waits.
            if (ageMs >= SWR_STALE_THRESHOLD_MS && ctx && typeof ctx.waitUntil === 'function') {
              backgroundRefreshing = true;
              ctx.waitUntil(
                _backgroundRefreshConsolidated({
                  env,
                  userKvPrefix,
                  consolidatedCacheKey,
                  siteUrl,
                  days,
                  accessToken,
                  email: sessionUser.email,
                }).catch((err) => {
                  logger.warn('cockpit_data_api_swr_refresh_failed', {
                    message: err?.message || 'unknown error',
                  });
                })
              );
            }
          }
        }
      } catch (e) {
        logger.warn('cockpit_data_api_kv_cache_read_failed', {
          message: e?.message || 'unknown error',
        });
      }
    }

    // ── 4. Fetch if cache miss ─────────────────────────────────────
    if (!consolidatedData) {
      const variantKey = buildCockpitVariantKey(siteUrl, days);
      const lock = await acquireExtractionLock(env, userKvPrefix, variantKey, {
        source: 'cockpit-data-api',
        siteUrl,
        days,
      });

      if (!lock.acquired) {
        return new Response(
          JSON.stringify({
            pending: true,
            retryAfter: lock.retryAfter || COCKPIT_CACHE.EXTRACTION_PENDING_RETRY_SECONDS,
            meta: {
              siteUrl,
              siteDomain: siteUrl.replace(/^(sc-domain:|https?:\/\/)/, '').replace(/\/$/, ''),
              reason: 'extraction_in_flight',
            },
          }),
          {
            status: 202,
            headers: {
              'Content-Type': 'application/json',
              'Cache-Control': 'no-store',
              'Retry-After': String(
                lock.retryAfter || COCKPIT_CACHE.EXTRACTION_PENDING_RETRY_SECONDS
              ),
            },
          }
        );
      }

      try {
        const { fetchGSCData } = await import('../extractors/gsc-fetcher.mjs');
        consolidatedData = await fetchGSCData(siteUrl, accessToken, days, env);

        try {
          const kvWriter = new SafeKvWrite(env, { source: 'cockpit-data-api' });
          const writeResult = await kvWriter.write(
            consolidatedCacheKey,
            _buildConsolidatedCacheEnvelope({
              data: consolidatedData,
              siteUrl,
              days,
              source: 'cockpit-data-api',
            }),
            KV_FAMILIES.CONSOLIDATED,
            { ttl: TTL.CONSOLIDATED_DATA },
          );
          if (!writeResult.ok) {
            logger.warn('cockpit_data_api_kv_cache_write_failed', {
              message: writeResult.error ?? 'unknown error',
            });
          }
        } catch (e) {
          logger.warn('cockpit_data_api_kv_cache_write_failed', {
            message: e?.message || 'unknown error',
          });
        }
      } finally {
        await releaseExtractionLock(env, userKvPrefix, variantKey, lock.token);
      }
    }

    if (consolidatedData && siteUrl) {
      try {
        const analyticsTenant = await resolveTenantContextForSiteUrl(env, siteUrl, tenant);
        if (analyticsTenant) {
          await mirrorConsolidatedDataToTenant(env, analyticsTenant, consolidatedData, {
            siteUrl,
            days,
            source: 'cockpit-data-api',
          });
        }
      } catch (tenantMirrorErr) {
        logger.warn('cockpit_data_api_tenant_mirror_failed', {
          message: tenantMirrorErr?.message || 'unknown error',
        });
      }
    }

    // ── 5. Load AI enrichment from KV ──────────────────────────────
    const v = (r) => (r.status === 'fulfilled' ? r.value : null);
    const [cachedAi, cachedTrends] = await Promise.allSettled([
      env.KV_ANALYTICS.get(`${userKvPrefix}:latest-ai-result`, 'json'),
      env.KV_ANALYTICS.get(`${userKvPrefix}:latest-trends`, 'json'),
    ]);
    let aiResult = v(cachedAi);

    // Self-heal older AI records where textual recommendations exist but
    // structured recommendation parsing previously produced an empty array.
    if (aiResult && Array.isArray(aiResult.recommendations) && aiResult.recommendations.length === 0) {
      const reparsed = extractRecommendations(aiResult.response || '');
      if (reparsed.length > 0) {
        aiResult = { ...aiResult, recommendations: reparsed };
        try {
          const kvWriter = new SafeKvWrite(env, { source: 'cockpit-data-api' });
          const writeResult = await kvWriter.write(
            `${userKvPrefix}:latest-ai-result`,
            aiResult,
            KV_FAMILIES.AI_RESULT,
            { ttl: TTL.AI_WELCOME_RESULT },
          );
          if (!writeResult.ok) {
            logger.warn('cockpit_data_api_ai_reparse_write_failed', {
              message: writeResult.error ?? 'unknown error',
            });
          }
        } catch (e) {
          logger.warn('cockpit_data_api_ai_reparse_write_failed', {
            message: e?.message || 'unknown error',
          });
        }
      }
    }

    const siteDomain = siteUrl.replace(/^(sc-domain:|https?:\/\/)/, '').replace(/\/$/, '');
    const distributionSurfaceRegistry = await loadUserDistributionSurfaceRegistry(
      env,
      sessionUser.email,
      {
        tenantContext: tenant,
        explicitSiteUrl: siteUrl,
      }
    ).catch(() => ({ entries: [] }));

    // ── 6. Return JSON (canonical materialized payload + legacy fields) ──
    const payload = buildUserCockpitApiPayload({
      consolidatedData,
      aiResult,
      trends: v(cachedTrends),
      distributionSurfaceRegistry: distributionSurfaceRegistry?.entries || [],
      siteUrl,
      siteDomain,
      days,
      cached: servedFromCache,
      email: sessionUser.email,
      refreshing: backgroundRefreshing,
      cacheAgeMs,
    });

    const responseHeaders = {
      'Content-Type': 'application/json',
      'Cache-Control': `private, max-age=${TTL.CACHE_SHORT}`,
    };
    if (cacheAgeMs != null) {
      responseHeaders['X-Cache-Age-Minutes'] = String(Math.round(cacheAgeMs / 60000));
    }
    if (backgroundRefreshing) {
      responseHeaders['X-Refreshing'] = '1';
    }
    return new Response(JSON.stringify(payload), { headers: responseHeaders });
  } catch (error) {
    logger.error('cockpit_data_api_error', { error });
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}

/**
 * Background stale-while-revalidate fetch. Runs via ctx.waitUntil so the
 * current request returns immediately with cached data while we refresh KV
 * for the next request. Swallows errors — the foreground response already
 * succeeded with cached data, so we must never let this escalate.
 */
async function _backgroundRefreshConsolidated({
  env,
  userKvPrefix,
  consolidatedCacheKey,
  siteUrl,
  days,
  accessToken,
  email,
}) {
  const variantKey = buildCockpitVariantKey(siteUrl, days);
  const lock = await acquireExtractionLock(env, userKvPrefix, variantKey, {
    source: 'cockpit-data-api:swr',
    siteUrl,
    days,
  });
  if (!lock.acquired) {
    return;
  }
  try {
    const { fetchGSCData } = await import('../extractors/gsc-fetcher.mjs');
    const fresh = await fetchGSCData(siteUrl, accessToken, days, env);
    const kvWriter = new SafeKvWrite(env, { source: 'cockpit-data-api:swr' });
    await kvWriter.write(
      consolidatedCacheKey,
      _buildConsolidatedCacheEnvelope({
        data: fresh,
        siteUrl,
        days,
        source: 'cockpit-data-api:swr',
      }),
      KV_FAMILIES.CONSOLIDATED,
      { ttl: TTL.CONSOLIDATED_DATA }
    );
    logger.info('cockpit_data_api_swr_refresh_complete', { email, siteUrl, days });
  } finally {
    await releaseExtractionLock(env, userKvPrefix, variantKey, lock.token);
  }
}

/** Resolve the user's default (or only) GSC site. */
async function _resolveDefaultSite(accessToken, preferredSiteUrl = null) {
  try {
    const resp = await fetch(GSC_API.BASE_URL, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!resp.ok) {
      return null;
    }
    const data = await resp.json();
    const sites = (data.siteEntry || []).filter((s) => s.permissionLevel !== 'siteUnverifiedUser');
    if (preferredSiteUrl && sites.some((s) => s.siteUrl === preferredSiteUrl)) {
      return preferredSiteUrl;
    }
    return sites.length === 1 ? sites[0].siteUrl : null;
  } catch (e) {
    logger.warn('cockpit_data_api_gsc_site_resolution_failed', {
      message: e?.message || 'unknown error',
    });
    return null;
  }
}
