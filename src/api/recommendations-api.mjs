/**
 * Recommendations API — Lazy-load full recommendations list
 *
 * GET /api/my/recommendations
 *
 * Returns all recommendations with full detail fields.
 * Used by mission tabs to lazy-load the "All Recommendations" view
 * after initial page load (which only sends top 5).
 */

import { getSessionUser } from '../workers/session.mjs';
import { buildConsolidatedCacheKey, buildPrecomputeCacheKey } from '../materialization/cockpit-extraction-state.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';
import { rankPriorities } from '../visualization/cockpit/utils/ranking-engine.mjs';
import { serializeRecommendation } from '../visualization/cockpit/utils/data-helpers.mjs';
import { TTL } from '../config/ttl.mjs';
import { SafeKvWrite } from '../config/kv-write-wrapper.mjs';
import { KV_FAMILIES } from '../config/my-kv-keys.mjs';
import { PAYLOAD_SCHEMA_VERSION } from '../visualization/cockpit/utils/payload-contracts.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'recommendations-api' });
const RANKED_PERSIST_MODE = 'cache-materialization';

/**
 * Handle GET /api/my/recommendations
 * Lazy-load endpoint for full recommendations list.
 *
 * Returns all recommendations with complete field set, used by mission tabs
 * to populate the "All Recommendations" view after initial page load.
 *
 * **Performance:**
 * - Reads from KV cache (no GSC round-trip)
 * - Returns ~28KB for typical dataset (47 recommendations)
 * - Client caches for 5 minutes
 *
 * **Auth:**
 * - Requires valid session cookie
 * - Returns 401 if not authenticated
 *
 * **Data Source:**
 * - Consolidated data: `{userKvPrefix}:latest-consolidated`
 * - AI recommendations: `{userKvPrefix}:latest-ai-result`
 * - Calls `rankPriorities()` to compute ranked array
 *
 * @param {Request} request - Incoming HTTP request
 * @param {Object} env - Cloudflare Worker bindings (KV_ANALYTICS, KV_HISTORY)
 * @param {import('../tenancy/tenant-context.mjs').TenantContext} tenant - Tenant context
 * @returns {Promise<Response>} JSON response with full ranked array + opportunities stats
 * @throws {Error} 500 if data loading or ranking fails
 *
 * @example
 * // Client usage:
 * const response = await fetch('/api/my/recommendations');
 * const { ranked, opportunities } = await response.json();
 * // ranked: Array of all recommendations with full fields
 * // opportunities: { totalMissedClicks, totalGrowthPotential, ... }
 */
export async function handleRecommendationsAPI(request, env, _tenant) {
    // ── 1. Auth check ──────────────────────────────────────────────────
    const sessionUser = await getSessionUser(request, env);
    if (!sessionUser) {
        return new Response(JSON.stringify({ error: 'Not authenticated' }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
        });
    }

    try {
        const startTime = Date.now();
        const userKvPrefix = `user:${sessionUser.email}`;

        // ── 2a. Fast path: precomputed cache (written by cockpit pipeline, has full ranked) ──
        const precomputeKey = buildPrecomputeCacheKey(userKvPrefix);
        const precomputedRaw = await env.KV_ANALYTICS.get(precomputeKey, 'json');
        if (precomputedRaw?.ranked?.length) {
            const ranked = precomputedRaw.ranked.map(serializeRecommendation);
            const opportunities = {
                stats: {
                    totalPotentialClicks: precomputedRaw.ranked.reduce(
                        (sum, p) => sum + (p.totalProjectedClicks || 0), 0
                    ),
                },
            };
            logger.info('recommendations_api_precompute_hit', {
                email: sessionUser.email,
                count: ranked.length,
                latency: Date.now() - startTime,
            });
            return new Response(
                JSON.stringify({
                    ranked: ranked.slice(0, 200),
                    opportunities,
                }),
                {
                    status: 200,
                    headers: {
                        'Content-Type': 'application/json',
                        'Cache-Control': 'private, max-age=300',
                        'X-Cache': 'PRECOMPUTE-HIT',
                    },
                }
            );
        }

        // ── 2b. Check ranked-recommendations short-term cache ──────────────
        const rankedCacheKey = `${userKvPrefix}:ranked-recommendations`;
        const cachedRanked = await env.KV_ANALYTICS.get(rankedCacheKey);
        if (cachedRanked) {
            const parsed = JSON.parse(cachedRanked);
            logger.info('recommendations_api_cache_hit', {
                email: sessionUser.email,
                latency: Date.now() - startTime,
            });
            return new Response(
                JSON.stringify({
                    ranked: parsed.ranked.slice(0, parsed.maxRecommendations || 200),
                    opportunities: parsed.opportunities || {},
                }),
                {
                    status: 200,
                    headers: {
                        'Content-Type': 'application/json',
                        'Cache-Control': 'private, max-age=300',
                        'X-Cache': 'HIT',
                    },
                }
            );
        }

        // ── 3. Cache miss: Load data and compute (P1: Parallel KV reads) ──
        const consolidatedCacheKey = buildConsolidatedCacheKey(userKvPrefix);
        const aiResultKey = `${userKvPrefix}:latest-ai-result`;

        const [cachedConsolidated, aiResultRaw] = await Promise.all([
            env.KV_ANALYTICS.get(consolidatedCacheKey),
            env.KV_ANALYTICS.get(aiResultKey),
        ]);

        if (!cachedConsolidated) {
            logger.warn('recommendations_api_no_cache', { email: sessionUser.email });
            return new Response(
                JSON.stringify({
                    error: 'No data available. Please refresh your dashboard first.',
                    ranked: [],
                    opportunities: null,
                }),
                {
                    status: 404,
                    headers: { 'Content-Type': 'application/json' },
                }
            );
        }

        const cachedEntry = JSON.parse(cachedConsolidated);
        // KV cache stores { cachedAt, siteUrl, days, data: { gsc, summary, ... } }
        // Insights are NOT in consolidated cache — they are computed by computeDataDrivenInsights().
        const consolidatedData = cachedEntry?.data ?? cachedEntry;

        // Parse AI recommendations
        let aiRecs = [];
        if (aiResultRaw) {
            try {
                const aiResult = JSON.parse(aiResultRaw);
                aiRecs = aiResult.recommendations || [];
            } catch (e) {
                logger.warn('recommendations_api_ai_parse_failed', {
                    message: e?.message || 'unknown error',
                });
            }
        }

        // ── 4. Compute insights (same pipeline as cockpit) then rank ──────
        let allInsights = [];
        try {
            const { computeCockpitData } = await import(
                '../visualization/cockpit/cockpit-renderer.mjs'
            );
            const computed = computeCockpitData({ consolidatedData, aiResult: { recommendations: aiRecs } });
            allInsights = computed?.allInsights || [];
            // If precomputed wasn't available but computeCockpitData returned ranked, use it directly
            if (computed?.ranked?.length && !allInsights.length) {
                const ranked = computed.ranked.map(serializeRecommendation);
                return new Response(JSON.stringify({ ranked: ranked.slice(0, 200), opportunities: {} }), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=300' },
                });
            }
        } catch (insightsErr) {
            logger.warn('recommendations_api_insights_compute_failed', {
                message: insightsErr?.message || 'unknown error',
            });
        }

        const rankedPriorities = rankPriorities(
            allInsights,
            aiRecs || [],
            new Map(), // recStatusMap - empty Map (no status tracking in API)
            {
                totalImpressions: consolidatedData?.summary?.totalImpressions || 0,
                totalClicks: consolidatedData?.summary?.totalClicks || 0,
            },
            {}, // outcomeScores (empty for API)
            null // modeContextInput (default mode)
        );

        // Compute opportunities stats
        const opportunities = {
            stats: {
                totalPotentialClicks: rankedPriorities.reduce((sum, p) => {
                    return sum + (p.totalProjectedClicks || 0);
                }, 0),
            },
        };

        // ── 5. Cache ranked results (P0: Reduce CPU on subsequent requests) ──
        const MAX_RECOMMENDATIONS = 200; // P2: Prevent unbounded responses
        const serializedRanked = rankedPriorities.map(serializeRecommendation);

        const cachePayload = {
            ranked: serializedRanked,
            opportunities,
            maxRecommendations: MAX_RECOMMENDATIONS,
            computedAt: Date.now(),
            payloadVersion: PAYLOAD_SCHEMA_VERSION,
            provenance: {
                source: 'recommendations-api',
                mode: RANKED_PERSIST_MODE,
                freshness: 'fresh',
                family: KV_FAMILIES.RANKED_RECOMMENDATIONS,
            },
        };

        // Store in KV with 5-minute TTL (matches client cache)
        const kvWriter = new SafeKvWrite(env, { source: 'recommendations-api' });
        const writeResult = await kvWriter.write(
            rankedCacheKey,
            cachePayload,
            KV_FAMILIES.RANKED_RECOMMENDATIONS,
            { ttl: TTL.CACHE_SHORT }, // 300 seconds
        );
        if (!writeResult.ok) {
            logger.warn('recommendations_api_cache_write_failed', {
                message: writeResult.error ?? 'unknown error',
            });
        }

        const latency = Date.now() - startTime;
        logger.info('recommendations_api_cache_miss', {
            email: sessionUser.email,
            count: rankedPriorities.length,
            latency,
        });

        // ── 6. Return full ranked array (with limit) ──────────────────
        return new Response(
            JSON.stringify({
                ranked: serializedRanked.slice(0, MAX_RECOMMENDATIONS),
                opportunities,
            }),
            {
                status: 200,
                headers: {
                    'Content-Type': 'application/json',
                    'Cache-Control': 'private, max-age=300',
                    'X-Cache': 'MISS',
                    'X-Compute-Time': `${latency}ms`,
                },
            }
        );
    } catch (err) {
        logger.error('recommendations_api_failed', {
            message: err?.message || 'unknown error',
            stack: err?.stack,
        });

        return new Response(
            JSON.stringify({
                error: 'Internal server error',
                ranked: [],
                opportunities: null,
            }),
            {
                status: 500,
                headers: { 'Content-Type': 'application/json' },
            }
        );
    }
}
