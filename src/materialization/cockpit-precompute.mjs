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
import { COCKPIT_CACHE } from '../config/cockpit-cache-constants.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';
import { buildPrecomputeCacheKey } from './cockpit-extraction-state.mjs';

const PRECOMPUTE_TTL = TTL.PRECOMPUTE; // 4 hours — same as consolidated data cache
const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'cockpit-precompute' });

function toTimeMs(value) {
  if (!value) {
    return 0;
  }
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Run the insight engine pipeline and cache the result.
 * Called from `ctx.waitUntil()` — failures are non-fatal.
 *
 * @param {object} analyticsData - The full analyticsData object (same shape as renderCockpit input)
 * @param {object} env           - Worker env (KV bindings)
 * @param {string} userKvPrefix  - e.g. "user:alice@example.com"
 * @param {object} [options]
 * @param {string} [options.variantKey] - Cache variant key (site+days scoped)
 * @param {object} [options.sourceMetadata] - Source freshness metadata
 */
export async function precomputeAndCache(analyticsData, env, userKvPrefix, options = {}) {
  try {
    const computed = computeCockpitData(analyticsData);
    const key = buildPrecomputeCacheKey(userKvPrefix, options.variantKey || null);
    if (computed && typeof computed === 'object') {
      computed[COCKPIT_CACHE.PRECOMPUTE_META_FIELD] = {
        schemaVersion: COCKPIT_CACHE.PRECOMPUTE_SCHEMA_VERSION,
        variantKey: options.variantKey || null,
        sourceExtractedAt:
          options.sourceMetadata?.extractedAt ||
          analyticsData?.consolidatedData?.metadata?.extractedAt ||
          null,
        sourceCachedAt:
          options.sourceMetadata?.cachedAt || analyticsData?.consolidatedData?.cachedAt || null,
        computedAt: new Date().toISOString(),
      };
    }
    await env.KV_ANALYTICS.put(key, JSON.stringify(computed), {
      expirationTtl: PRECOMPUTE_TTL,
    });
    logger.info('cockpit_precompute_cached', { userKvPrefix, key });
  } catch (err) {
    logger.warn('cockpit_precompute_failed_non_fatal', {
      message: err?.message || 'precompute failed',
      userKvPrefix,
    });
  }
}

/**
 * Load precomputed insight data from KV.
 * Returns null on miss or error.
 *
 * @param {object} env          - Worker env
 * @param {string} userKvPrefix - e.g. "user:alice@example.com"
 * @param {object} [options]
 * @param {string} [options.variantKey] - Cache variant key (site+days scoped)
 * @returns {object|null}
 */
export async function loadPrecomputed(env, userKvPrefix, options = {}) {
  try {
    const key = buildPrecomputeCacheKey(userKvPrefix, options.variantKey || null);
    return await env.KV_ANALYTICS.get(key, 'json');
  } catch {
    return null;
  }
}

/**
 * Validate whether precomputed payload matches requested variant/freshness.
 *
 * @param {object|null} precomputed
 * @param {object} options
 * @param {string} [options.variantKey]
 * @param {string} [options.sourceExtractedAt]
 * @returns {boolean}
 */
export function isPrecomputedCompatible(precomputed, options = {}) {
  if (!precomputed || typeof precomputed !== 'object') {
    return false;
  }

  const meta = precomputed[COCKPIT_CACHE.PRECOMPUTE_META_FIELD];
  if (!meta || meta.schemaVersion !== COCKPIT_CACHE.PRECOMPUTE_SCHEMA_VERSION) {
    return false;
  }
  const expectedVariant = options.variantKey || null;

  if (expectedVariant) {
    // Variant-aware requests require metadata to avoid legacy cross-site collisions.
    if (!meta || meta.variantKey !== expectedVariant) {
      return false;
    }
  }

  const expectedExtractedAt = toTimeMs(options.sourceExtractedAt);
  const cachedExtractedAt = toTimeMs(meta?.sourceExtractedAt);
  if (expectedExtractedAt > 0 && cachedExtractedAt > 0 && cachedExtractedAt < expectedExtractedAt) {
    return false;
  }

  return true;
}
