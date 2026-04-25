import { COCKPIT_CACHE } from '../config/cockpit-cache-constants.mjs';
import { acquireKvLease, releaseKvLease, readKvLease, isLeaseActive } from '../utils/kv-lease.mjs';

function fnv1aHash(input) {
  let hash = 0x811c9dc5;
  const text = String(input || '');
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function normalizeCockpitSiteUrl(siteUrl) {
  return String(siteUrl || '')
    .trim()
    .replace(/\/+$/, '')
    .toLowerCase();
}

export function normalizeCockpitDays(days) {
  const value = Number(days);
  if (!Number.isFinite(value) || value <= 0) {
    return 90;
  }
  return Math.floor(value);
}

export function buildCockpitVariantKey(siteUrl, days) {
  const normalizedSite = normalizeCockpitSiteUrl(siteUrl) || 'unknown';
  const normalizedDays = normalizeCockpitDays(days);
  return `${COCKPIT_CACHE.VARIANT_SCHEMA_VERSION}|site=${normalizedSite}|days=${normalizedDays}`;
}

export function buildConsolidatedCacheKey(userKvPrefix) {
  return `${userKvPrefix}${COCKPIT_CACHE.CONSOLIDATED_SUFFIX}`;
}

export function buildExtractionLockKey(userKvPrefix, variantKey) {
  const variantHash = fnv1aHash(variantKey || 'default');
  return `${userKvPrefix}${COCKPIT_CACHE.EXTRACTION_LOCK_SUFFIX}:${variantHash}`;
}

export function buildPrecomputeCacheKey(userKvPrefix, variantKey = null) {
  if (!variantKey) {
    return `${userKvPrefix}${COCKPIT_CACHE.PRECOMPUTE_SUFFIX}`;
  }
  const variantHash = fnv1aHash(variantKey);
  return `${userKvPrefix}${COCKPIT_CACHE.PRECOMPUTE_SUFFIX}:${variantHash}`;
}

export function buildFirstConnectKey(userKvPrefix, suffix) {
  return `${userKvPrefix}${suffix}`;
}

export async function acquireExtractionLock(env, userKvPrefix, variantKey, metadata = {}) {
  const key = buildExtractionLockKey(userKvPrefix, variantKey);
  const result = await acquireKvLease(env?.KV_ANALYTICS, key, {
    ttlSeconds: COCKPIT_CACHE.EXTRACTION_LOCK_TTL_SECONDS,
    failOpen: true,
    metadata: {
      variantKey,
      ...metadata,
    },
  });
  return { ...result, key };
}

export async function releaseExtractionLock(env, userKvPrefix, variantKey, token) {
  const key = buildExtractionLockKey(userKvPrefix, variantKey);
  await releaseKvLease(env?.KV_ANALYTICS, key, token);
}

export async function getExtractionLock(env, userKvPrefix, variantKey) {
  const key = buildExtractionLockKey(userKvPrefix, variantKey);
  const lock = await readKvLease(env?.KV_ANALYTICS, key);
  return { key, lock, active: isLeaseActive(lock) };
}
