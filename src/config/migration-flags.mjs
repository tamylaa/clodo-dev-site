/**
 * Feature Flags — Phase 3
 *
 * Controls dual-write/read migration behaviour without code deployments.
 * Flags are resolved from (in priority order):
 *   1. env.FEATURE_FLAGS JSON string (Cloudflare env var)
 *   2. Compile-time defaults below
 *
 * Usage:
 *   const flags = resolveFlags(env);
 *   if (flags.ENABLE_DUAL_WRITE) { ... }
 */

export const FLAG_DEFAULTS = Object.freeze({
  /** Write to both old-path and new SafeKvWrite path simultaneously */
  ENABLE_DUAL_WRITE: false,
  /** Shadow-read new path and compare result (non-blocking) */
  ENABLE_DUAL_READ: false,
  /** Promote a KV family to new path only (disable old-path write) */
  ENABLE_NEW_PATH_ONLY: false,
  /** Block writes when parity gate fails */
  ENFORCE_PARITY_GATE: false,
  /** Max allowed parity mismatches before gate blocks (used when ENFORCE_PARITY_GATE=true) */
  PARITY_GATE_THRESHOLD: 5,
});

/**
 * Resolve feature flags from env (runtime override) merged over defaults.
 * EDGE CASE: malformed JSON in env.FEATURE_FLAGS is silently ignored.
 */
export function resolveFlags(env = {}) {
  let overrides = {};
  if (env.FEATURE_FLAGS) {
    try { overrides = JSON.parse(env.FEATURE_FLAGS); } catch { /* ignore bad JSON */ }
  }
  return { ...FLAG_DEFAULTS, ...overrides };
}

/**
 * Type-safe flag getter with fallback.
 * EDGE CASE: unknown flag names return undefined, not an error.
 */
export function getFlag(env, flagName) {
  const flags = resolveFlags(env);
  return flags[flagName];
}

export default { FLAG_DEFAULTS, resolveFlags, getFlag };
