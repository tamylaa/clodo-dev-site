/**
 * SOURCE_TIER: Pipeline stage that produced a KV write.
 * Attached as _sourceTier on every object written through SafeKvWrite.
 * Used for provenance audits, parity checks, and dashboard filtering.
 */

export const SOURCE_TIER = Object.freeze({
  /** Raw fetch from Google Search Console (ingest layer) */
  GSC_FETCH: 'gsc-fetch',
  /** Data enrichment / aggregation step */
  ENRICHMENT: 'enrichment',
  /** Precompute / ranking computation */
  PRECOMPUTE: 'precompute',
  /** AI inference result */
  AI_RESULT: 'ai-inference',
  /** Manual admin write */
  ADMIN: 'admin',
  /** Migration / backfill script */
  MIGRATION: 'migration',
  /** Unknown / legacy write */
  UNKNOWN: 'unknown',
});

/**
 * Returns true when a source tier is a known valid tier.
 * EDGE CASE: rejects null, undefined, and arbitrary strings from untrusted input.
 */
export function isValidSourceTier(tier) {
  return typeof tier === 'string' && Object.values(SOURCE_TIER).includes(tier);
}

/**
 * Normalise a raw tier value to a known SOURCE_TIER, defaulting to 'unknown'.
 */
export function normaliseSourceTier(tier) {
  return isValidSourceTier(tier) ? tier : SOURCE_TIER.UNKNOWN;
}

export default SOURCE_TIER;
