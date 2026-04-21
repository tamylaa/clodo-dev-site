import { TTL } from '../config/ttl.mjs';

function _normalizeEmail(value) {
    return String(value || '').trim().toLowerCase();
}

/**
 * Attempt to restore missing user-scoped OAuth token bundle from legacy
 * site-scoped storage when they represent the same user identity.
 *
 * Safety guard: only repairs when legacy tokenData.userId matches email.
 */
export async function repairUserScopedTokenFromLegacy(
    env,
    {
        tenantSiteId,
        email,
        provider = 'gsc',
    }
) {
    const normalizedEmail = _normalizeEmail(email);
    if (!normalizedEmail || !tenantSiteId) {
        return { repaired: false, reason: 'missing_context' };
    }

    const userKey = `user:${normalizedEmail}:oauth:${provider}:tokens`;
    const legacyKey = `${tenantSiteId}:oauth:${provider}:tokens`;

    const existingUserRaw = await env.KV_ANALYTICS.get(userKey).catch(() => null);
    if (existingUserRaw) {
        return { repaired: false, reason: 'user_token_exists', userKey, legacyKey };
    }

    const legacyRaw = await env.KV_ANALYTICS.get(legacyKey).catch(() => null);
    if (!legacyRaw) {
        return { repaired: false, reason: 'legacy_token_missing', userKey, legacyKey };
    }

    let legacyData = null;
    try {
        legacyData = JSON.parse(legacyRaw);
    } catch {
        return { repaired: false, reason: 'legacy_token_invalid_json', userKey, legacyKey };
    }

    const legacyUserId = _normalizeEmail(legacyData?.userId);
    if (!legacyUserId || legacyUserId !== normalizedEmail) {
        return {
            repaired: false,
            reason: 'legacy_user_mismatch',
            userKey,
            legacyKey,
            legacyUserId: legacyData?.userId || null,
        };
    }

    await env.KV_ANALYTICS.put(userKey, legacyRaw, {
        expirationTtl: TTL.OAUTH_TOKEN,
    });

    return { repaired: true, reason: 'copied_from_legacy', userKey, legacyKey };
}
