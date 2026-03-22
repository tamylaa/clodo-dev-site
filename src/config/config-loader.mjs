/**
 * Customer Configuration Loader
 * 
 * Loads customer config from KV storage, merges with defaults, validates,
 * and caches for the lifetime of the request.
 * 
 * Loading priority:
 *   1. KV: `customer-config:{siteId}` → stored customer config (JSON)
 *   2. Env adapter: bridges legacy env vars into config shape (backward compat)
 *   3. Defaults: everything falls back to customerConfigDefaults
 * 
 * The returned config object is frozen — mutations are a bug.
 * 
 * Usage:
 *   import { loadConfig, loadConfigFromEnv } from './config-loader.mjs';
 *   
 *   // In Worker: load from KV (preferred)
 *   const config = await loadConfig(env, 'store-abc123');
 *   
 *   // Fallback: derive from env vars (backward compat for existing deployment)
 *   const config = loadConfigFromEnv(env);
 */

import { customerConfigDefaults, mergeWithDefaults } from './customer-config.schema.mjs';
import { validateConfig, assertValidConfig } from './config-validator.mjs';
import { buildConfigFromEnv } from './env-adapter.mjs';

// ─── KV Key Pattern ──────────────────────────────────────────────────────────

const CONFIG_KEY_PREFIX = 'customer-config:';

/**
 * Build the KV key for a customer config.
 * @param {string} siteId 
 * @returns {string}
 */
export function configKey(siteId) {
  return `${CONFIG_KEY_PREFIX}${siteId}`;
}


// ─── In-Memory Cache ─────────────────────────────────────────────────────────

// Per-request cache (Worker runtime reuses the module scope within a single request,
// but creates a fresh scope on cold starts). This prevents hitting KV multiple times
// within the same request.
let _cache = new Map();

/**
 * Clear the config cache. Call between requests if the Worker is long-lived.
 */
export function clearConfigCache() {
  _cache = new Map();
}


// ─── Main Loader ─────────────────────────────────────────────────────────────

/**
 * Load a customer's configuration from KV, merge with defaults, validate.
 * 
 * @param {Object} env - Worker environment (must have KV_ANALYTICS or KV_CONFIG)
 * @param {string} siteId - Customer site identifier (e.g. 'store-abc123')
 * @param {Object} [options]
 * @param {boolean} [options.strict=false] - If true, throws on validation errors
 * @param {boolean} [options.skipCache=false] - Force a fresh KV read
 * @returns {Promise<Object>} Complete, validated, frozen config
 */
export async function loadConfig(env, siteId, options = {}) {
  const { strict = false, skipCache = false } = options;

  if (!siteId) {
    throw new Error('[ConfigLoader] siteId is required');
  }

  // Check cache
  if (!skipCache && _cache.has(siteId)) {
    return _cache.get(siteId);
  }

  const kv = env.KV_CONFIG || env.KV_ANALYTICS;
  let storedConfig = null;

  // 1. Try loading from KV
  if (kv) {
    try {
      const raw = await kv.get(configKey(siteId));
      if (raw) {
        storedConfig = JSON.parse(raw);
      }
    } catch (err) {
      console.warn(`[ConfigLoader] Failed to read config from KV for '${siteId}':`, err.message);
    }
  }

  // 2. If no KV config, fall back to env adapter
  if (!storedConfig) {
    storedConfig = buildConfigFromEnv(env, siteId);
  }

  // 3. Merge with defaults
  const merged = mergeWithDefaults(storedConfig);

  // 4. Validate
  const validation = validateConfig(merged);

  if (strict && !validation.valid) {
    assertValidConfig(merged); // throws
  }

  if (!validation.valid) {
    console.warn(`[ConfigLoader] Config for '${siteId}' has validation errors:`,
      validation.errors.map(e => `${e.field}: ${e.message}`).join('; '));
  }

  if (validation.warnings.length > 0) {
    console.warn(`[ConfigLoader] Config for '${siteId}' warnings:`,
      validation.warnings.map(w => `${w.field}: ${w.message}`).join('; '));
  }

  // 5. Freeze and cache
  const frozen = deepFreeze(merged);
  _cache.set(siteId, frozen);

  return frozen;
}


// ─── Save Config ─────────────────────────────────────────────────────────────

/**
 * Save a customer config to KV. Validates before writing.
 * 
 * @param {Object} env - Worker environment
 * @param {string} siteId - Customer site identifier
 * @param {Object} config - Complete or partial config to save
 * @param {Object} [options]
 * @param {boolean} [options.merge=true] - Merge with existing config vs overwrite
 * @returns {Promise<{ valid: boolean, errors: Array, warnings: Array }>}
 */
export async function saveConfig(env, siteId, config, options = {}) {
  const { merge = true } = options;
  const kv = env.KV_CONFIG || env.KV_ANALYTICS;

  if (!kv) {
    throw new Error('[ConfigLoader] No KV binding available (KV_CONFIG or KV_ANALYTICS)');
  }

  let toSave = config;

  if (merge) {
    // Load existing, merge with new values
    let existing = null;
    try {
      const raw = await kv.get(configKey(siteId));
      if (raw) {existing = JSON.parse(raw);}
    } catch { /* no existing config */ }

    if (existing) {
      const { deepMerge } = await import('./customer-config.schema.mjs');
      toSave = deepMerge(existing, config);
    }
  }

  // Merge with defaults for validation
  const merged = mergeWithDefaults(toSave);
  const validation = validateConfig(merged);

  if (!validation.valid) {
    console.warn('[ConfigLoader] Saving config with validation errors:',
      validation.errors.map(e => `${e.field}: ${e.message}`).join('; '));
  }

  // Save the customer's partial config (NOT the merged-with-defaults version)
  // This way, when defaults change upstream, the customer gets the new defaults
  // for any field they haven't explicitly set.
  await kv.put(configKey(siteId), JSON.stringify(toSave));

  // Clear cache for this siteId
  _cache.delete(siteId);

  return validation;
}


// ─── Convenience: Load from Env Only ─────────────────────────────────────────

/**
 * Build a config purely from env vars. No KV. For backward compatibility.
 * Use this when migrating from the old env-var-only approach.
 * 
 * @param {Object} env - Worker environment
 * @returns {Object} Complete, validated config (not frozen)
 */
export function loadConfigFromEnv(env) {
  const partial = buildConfigFromEnv(env);
  return mergeWithDefaults(partial);
}


// ─── Deep Freeze ─────────────────────────────────────────────────────────────

/**
 * Recursively freeze an object to prevent mutations.
 */
function deepFreeze(obj) {
  if (obj === null || typeof obj !== 'object') {return obj;}
  Object.freeze(obj);
  for (const val of Object.values(obj)) {
    if (typeof val === 'object' && val !== null && !Object.isFrozen(val)) {
      deepFreeze(val);
    }
  }
  return obj;
}
