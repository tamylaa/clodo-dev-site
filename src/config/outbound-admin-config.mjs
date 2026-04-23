/**
 * Outbound Admin Configuration — thresholds, limits, and magic-number
 * centralization for the analytics worker's /admin/outbound/* surfaces.
 *
 * Why this file exists:
 *   - Every limit/threshold was previously inline in admin-outbound-dashboard.mjs
 *     and scheduled-handler.mjs. Tuning required multi-file edits.
 *   - Tests now assert configuration via imports instead of regex-matching
 *     hardcoded literals.
 *   - White-label operators can fork one constants file instead of auditing
 *     HTML renderers.
 *
 * Import pattern:
 *   import { OUTBOUND_ADMIN } from '../config/outbound-admin-config.mjs';
 *
 * @module config/outbound-admin-config
 */

/** Score thresholds & limits for the High-Intent queue. */
export const HIGH_INTENT_LIMITS = Object.freeze({
    /** Default min-score filter when operator doesn't supply one. */
    MIN_SCORE_DEFAULT: 85,
    MIN_SCORE_FLOOR: 0,
    MIN_SCORE_CEILING: 100,

    /** Default page size for the HTML queue. */
    LIMIT_DEFAULT: 50,
    LIMIT_FLOOR: 1,
    LIMIT_CEILING: 200,

    /** Over-fetch factor so tech/industry post-filters still return `limit` rows. */
    OVERFETCH_MULTIPLIER: 3,

    /** How many capability-hook breakdown rows to show in the queue summary. */
    CAPABILITY_BREAKDOWN_TOP_N: 8,

    /** Max angles/tech chips per card — UI-only, does not truncate storage. */
    CARD_ANGLES_LIMIT: 3,
    CARD_TECH_CHIPS_LIMIT: 8,
    CARD_CONTACT_FORMS_LIMIT: 2,
});

/** Emission backfill limits. */
export const EMIT_BACKFILL = Object.freeze({
    BATCH_SIZE_DEFAULT: 20,
    BATCH_SIZE_MAX: 100,
    /** KV dedupe TTL (seconds) for emit flag. 30 days = covers re-enrichment cadence. */
    EMIT_FLAG_TTL_SECONDS: 30 * 86400,
});

/** Sweep loop (hourly cron) settings. */
export const SWEEP_LIMITS = Object.freeze({
    DEFAULT_LIMIT: 25,
    /** Pool size multiplier: overfetch to skip already-emitted rows. */
    POOL_MULTIPLIER: 4,
});

/** Metrics dashboard defaults. */
export const METRICS_DEFAULTS = Object.freeze({
    WINDOW_DAYS_DEFAULT: 30,
    WINDOW_DAYS_MAX: 365,
});

/** Timeline view defaults. */
export const TIMELINE_DEFAULTS = Object.freeze({
    MAX_ROWS: 50,
});

/** Palette aliases for admin renderer — referenced from brand defaults when possible. */
export const ADMIN_PALETTE = Object.freeze({
    GRADE_A: '#10b981',
    GRADE_B: '#22c55e',
    GRADE_C: '#f59e0b',
    GRADE_D: '#f97316',
    GRADE_F: '#ef4444',
    STATUS_NEW: '#94a3b8',
    STATUS_ENRICHED: '#3b82f6',
    STATUS_QUALIFIED: '#10b981',
    STATUS_SENT: '#8b5cf6',
    STATUS_ENGAGED: '#f59e0b',
    STATUS_CONVERTED: '#06b6d4',
    STATUS_REJECTED: '#ef4444',
    LINK: '#60a5fa',
    BG_DARK: '#0f172a',
    BG_PANEL: '#1e293b',
    BG_DEEP: '#0b1220',
    BORDER: '#334155',
    TEXT_PRIMARY: '#f1f5f9',
    TEXT_MUTED: '#94a3b8',
    TEXT_DIMMEST: '#64748b',
});
