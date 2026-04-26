/**
 * Cockpit cache/extraction constants.
 * Centralizes user-cockpit KV suffixes, lock TTLs, and precompute metadata fields.
 */

export const COCKPIT_CACHE = Object.freeze({
  CONSOLIDATED_SUFFIX: ':latest-consolidated',
  PRECOMPUTE_SUFFIX: ':precomputed-insights',
  EXTRACTION_LOCK_SUFFIX: ':gsc-extraction-lock',
  EXTRACTION_LOCK_TTL_SECONDS: 45,
  EXTRACTION_PENDING_RETRY_SECONDS: 3,
  VARIANT_SCHEMA_VERSION: 'v2',
  PRECOMPUTE_META_FIELD: '_precomputeMeta',
  PRECOMPUTE_SCHEMA_VERSION: 6,
  FIRST_CONNECT_DONE_SUFFIX: ':first-connect-enrichment-done',
  FIRST_CONNECT_TS_SUFFIX: ':first-connect-enrichment-ts',
  FIRST_CONNECT_PENDING_SUFFIX: ':first-connect-enrichment-pending',
  FIRST_CONNECT_STATUS_SUFFIX: ':first-connect-enrichment-status',
  FIRST_CONNECT_LOCK_SUFFIX: ':first-connect-enrichment-lock',
  FIRST_CONNECT_LOCK_TTL_SECONDS: 120,

  // UI Display Limits
  TOP_PRIORITIES_COUNT: 5, // Number of priority recommendations shown by default in mission tabs
});
