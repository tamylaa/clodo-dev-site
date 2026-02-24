/**
 * Cockpit Precompute — Background insight pipeline caching
 *
 * After fresh GSC data is fetched, runs the CPU-intensive insight engine
 * pipeline (data formatting, ranking, health scoring, diagnostics, etc.)
 * in a background `ctx.waitUntil()` task and caches the result in KV.
 *
 * On subsequent requests the precomputed data is loaded from KV,
 * allowing `renderCockpit()` to skip the full pipeline and go straight
 * to HTML generation (~5× faster first-byte on cache hits).
 */

import { computeCockpitData } from '../visualization/cockpit/cockpit-renderer.mjs';
import { TTL } from '../config/ttl.mjs';

const PRECOMPUTE_TTL = TTL.PRECOMPUTE; // 4 hours — same as consolidated data cache
const PRECOMPUTE_SUFFIX = ':precomputed-insights';

/**
 * Run the insight engine pipeline and cache the result.
 * Called from `ctx.waitUntil()` — failures are non-fatal.
 *
 * @param {object} analyticsData - The full analyticsData object (same shape as renderCockpit input)
 * @param {object} env           - Worker env (KV bindings)
 * @param {string} userKvPrefix  - e.g. "user:alice@example.com"
 */
export async function precomputeAndCache(analyticsData, env, userKvPrefix) {
  try {
    const computed = computeCockpitData(analyticsData);
    await env.KV_ANALYTICS.put(
      `${userKvPrefix}${PRECOMPUTE_SUFFIX}`,
      JSON.stringify(computed),
      { expirationTtl: PRECOMPUTE_TTL }
    );
    console.log(`[Precompute] ✓ Cached insight pipeline for ${userKvPrefix}`);
  } catch (err) {
    console.warn(`[Precompute] Failed (non-fatal): ${err.message}`);
  }
}

/**
 * Load precomputed insight data from KV.
 * Returns null on miss or error.
 *
 * @param {object} env          - Worker env
 * @param {string} userKvPrefix - e.g. "user:alice@example.com"
 * @returns {object|null}
 */
export async function loadPrecomputed(env, userKvPrefix) {
  try {
    return await env.KV_ANALYTICS.get(
      `${userKvPrefix}${PRECOMPUTE_SUFFIX}`,
      'json'
    );
  } catch {
    return null;
  }
}
