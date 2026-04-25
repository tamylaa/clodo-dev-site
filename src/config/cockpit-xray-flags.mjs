/**
 * Cockpit X-Ray feature flag registry — static defaults.
 *
 * Design principles:
 *  - SSR-safe: no async, no KV, no Worker bindings. Usable inside the pure
 *    render boundary.
 *  - Conservative defaults: features that could change the UI ship as `true`
 *    only after the first controlled rollout proves stable.
 *  - KV override: the async AnalyticsFeatureFlags resolver (src/ai/feature-flags.mjs)
 *    overrides these defaults at the handler layer before render. The resolved
 *    set is attached to `contractData.xrayFlags` so components can read it.
 *  - i18n / white-label: flag keys are internal identifiers — never surfaced
 *    to end users. All user-facing copy lives in cockpit-ai-copy.mjs.
 *
 * XRAY-019 rollout stages:
 *   Stage 0 — static defaults only (this file). All users see the same flags.
 *   Stage 1 — KV-backed per-user overrides via AnalyticsFeatureFlags.
 *   Stage 2 — Tenant-cohort rollout with baseline vs. post metrics.
 *   Stage 3 — Full GA; static defaults updated to match production state.
 */

// ─────────────────────────────────────────────────────────────────────
// Flag key constants
// ─────────────────────────────────────────────────────────────────────

/**
 * Canonical flag keys. Always use these constants — never raw string literals —
 * so that rename-refactoring and static analysis catch every usage site.
 */
export const COCKPIT_XRAY_FLAG_KEYS = Object.freeze({
    /**
     * Controls whether provenance and freshness chips render in the AI briefing
     * and forecast surfaces. Disabling hides the chips without affecting data
     * correctness or fallback behavior.
     */
    PROVENANCE_UI: 'cockpit-xray-provenance-ui',

    /**
     * Enables strict SSR-to-client bridge mode: missing critical fields in
     * buildClientDataJSON are treated as hard errors (logged + telemetry) rather
     * than soft warnings. Stage this carefully — a false-positive could break
     * client hydration for a cohort before the root cause is fixed.
     */
    STRICT_BRIDGE: 'cockpit-xray-strict-bridge',

    /**
     * Enables rollout measurement event emission so the operations team can
     * compare baseline vs. post-rollout quality signals (provenance chip
     * impression rate, fallback rate, bridge missing-field rate).
     */
    ROLLOUT_METRICS: 'cockpit-xray-rollout-metrics',

    /**
     * Enables logging of deprecated field alias usage to telemetry.
     * Powers the XRAY-002 drift-detection dashboard.
     */
    ALIAS_DRIFT_LOG: 'cockpit-xray-alias-drift-log',
});

// ─────────────────────────────────────────────────────────────────────
// Static defaults (Stage 0 / fallback)
// ─────────────────────────────────────────────────────────────────────

/**
 * Static flag defaults. These are the values used when no KV-backed override
 * is available (pure render boundary, non-KV test environments, etc.).
 *
 * Rationale for each default:
 *  - PROVENANCE_UI: true  — trust indicators are safe to ship; no A/B risk.
 *  - STRICT_BRIDGE: false — strict mode only after parity coverage is verified.
 *  - ROLLOUT_METRICS: true — telemetry on from day one; safe and reversible.
 *  - ALIAS_DRIFT_LOG: true — drift detection needs baseline data immediately.
 */
export const COCKPIT_XRAY_FLAG_DEFAULTS = Object.freeze({
    [COCKPIT_XRAY_FLAG_KEYS.PROVENANCE_UI]: true,
    [COCKPIT_XRAY_FLAG_KEYS.STRICT_BRIDGE]: false,
    [COCKPIT_XRAY_FLAG_KEYS.ROLLOUT_METRICS]: true,
    [COCKPIT_XRAY_FLAG_KEYS.ALIAS_DRIFT_LOG]: true,
});

// ─────────────────────────────────────────────────────────────────────
// Resolver
// ─────────────────────────────────────────────────────────────────────

/**
 * Merge KV-backed overrides with the static defaults.
 * Missing overrides fall through to the static default so callers always
 * receive a complete, usable flag set — even when the KV resolver returns
 * an incomplete subset.
 *
 * @param {Partial<Record<string, boolean>>} [overrides]
 * @returns {Record<string, boolean>} complete resolved flag set
 */
export function resolveXrayFlags(overrides = {}) {
    if (!overrides || typeof overrides !== 'object') {
        return { ...COCKPIT_XRAY_FLAG_DEFAULTS };
    }
    return {
        ...COCKPIT_XRAY_FLAG_DEFAULTS,
        ...overrides,
    };
}

/**
 * Read a single flag from a resolved set. Falls back to the static default
 * when the key is absent, and to `false` when neither is defined — so this
 * function never throws and never returns undefined.
 *
 * @param {Record<string, boolean>} flags - resolved set from resolveXrayFlags()
 * @param {string} key - COCKPIT_XRAY_FLAG_KEYS.*
 * @returns {boolean}
 */
export function isXrayFlagEnabled(flags, key) {
    if (!flags || typeof flags !== 'object') {
        return COCKPIT_XRAY_FLAG_DEFAULTS[key] ?? false;
    }
    const val = flags[key];
    if (val !== undefined) {
        return Boolean(val);
    }
    return COCKPIT_XRAY_FLAG_DEFAULTS[key] ?? false;
}
