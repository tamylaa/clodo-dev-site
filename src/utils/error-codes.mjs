/**
 * Canonical Error Codes
 *
 * Every error response from the v1 API uses one of these codes in the
 * `error.code` field. Agents can match on these strings for programmatic
 * error handling without parsing human-readable messages.
 *
 * @module utils/error-codes
 */

export const ERROR_CODES = Object.freeze({
    // ── Authentication / Authorization ──────────────────────────────────
    /** Caller did not provide valid credentials (Bearer token or session). */
    UNAUTHORIZED: 'UNAUTHORIZED',
    /** Caller is authenticated but lacks permission for the requested resource. */
    FORBIDDEN: 'FORBIDDEN',

    // ── Client errors ──────────────────────────────────────────────────
    /** The request body or query parameters are invalid. */
    BAD_REQUEST: 'BAD_REQUEST',
    /** The requested resource does not exist. */
    NOT_FOUND: 'NOT_FOUND',
    /** The request conflicts with existing state (e.g. duplicate key). */
    CONFLICT: 'CONFLICT',
    /** Input validation failed; `details` array describes each violation. */
    VALIDATION_ERROR: 'VALIDATION_ERROR',

    // ── Rate limiting / Billing ────────────────────────────────────────
    /** Caller exceeded the rate limit; check Retry-After header. */
    RATE_LIMITED: 'RATE_LIMITED',
    /** Insufficient credits or inactive subscription. */
    PAYMENT_REQUIRED: 'PAYMENT_REQUIRED',
    /** Credit balance is zero; top-up needed before this action. */
    INSUFFICIENT_CREDITS: 'INSUFFICIENT_CREDITS',

    // ── Server errors ─────────────────────────────────────────────────
    /** An unexpected server-side error occurred. */
    INTERNAL_ERROR: 'INTERNAL_ERROR',
    /** A database operation failed (D1 or Durable Object). */
    DB_ERROR: 'DB_ERROR',
    /** An upstream dependency (AI provider, payment gateway) timed out or failed. */
    UPSTREAM_ERROR: 'UPSTREAM_ERROR',

    // ── Feature flags / Availability ──────────────────────────────────
    /** The requested feature is disabled by a feature flag. */
    FEATURE_DISABLED: 'FEATURE_DISABLED',
    /** The caller's plan tier does not include this feature. */
    TIER_INSUFFICIENT: 'TIER_INSUFFICIENT',
});
