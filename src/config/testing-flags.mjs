/**
 * Temporary testing flags (must default OFF in all environments).
 */

const TRUE_LITERAL = 'true';

function parseCsvList(value) {
    if (typeof value !== 'string') {
        return [];
    }
    return value
        .split(',')
        .map((entry) => entry.trim().toLowerCase())
        .filter(Boolean);
}

/**
 * Returns true when billing/paywall checks should be bypassed for a request.
 *
 * Env vars:
 * - FF_TEST_BILLING_BYPASS: "true" enables bypass.
 * - FF_TEST_BILLING_BYPASS_USERS: optional comma-separated email allowlist.
 *   If provided, only listed users are bypassed.
 */
export function isBillingBypassEnabledForUser(env, email = '') {
    const bypassEnabled = String(env?.FF_TEST_BILLING_BYPASS || '').toLowerCase() === TRUE_LITERAL;
    if (!bypassEnabled) {
        return false;
    }

    const allowlist = parseCsvList(env?.FF_TEST_BILLING_BYPASS_USERS || '');
    if (allowlist.length === 0) {
        return true;
    }

    const normalizedEmail = String(email || '').trim().toLowerCase();
    return normalizedEmail ? allowlist.includes(normalizedEmail) : false;
}

/**
 * Build a synthetic active subscription snapshot for temporary testing mode.
 */
export function buildBypassSubscriptionStatus(baseStatus = {}) {
    return {
        ...baseStatus,
        active: true,
        plan: 'base',
        credits: Math.max(Number(baseStatus?.credits || 0), 9999),
        remainingDays: Math.max(Number(baseStatus?.remainingDays || 0), 30),
    };
}
