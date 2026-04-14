import { MOBILE_APP_PLATFORM, MOBILE_APP_PLATFORM_VALUES } from './mobile.mjs';

const MOBILE_BOOLEAN_FIELDS = Object.freeze(['pwaEnabled']);

const MOBILE_STRING_FIELDS = Object.freeze([
    'platform',
    'pwaName',
    'pwaShortName',
    'pwaDescription',
    'pwaThemeColor',
    'pwaBackgroundColor',
    'pwaDisplayMode',
    'pwaOrientation',
    'pwaStartUrl',
    'pwaScope',
    'pwaIconUrl192',
    'pwaIconUrl512',
    'pwaSplashScreenUrl',
    'appleWebAppTitle',
    'appleWebAppStatusBarStyle',
    'pushSenderName',
    'pushIconUrl',
    'pushBadgeUrl',
    'pushVapidPublicKey',
    'appStoreId',
    'playStoreId',
    'appStoreName',
    'appStoreDeveloper',
    'appStoreIconUrl',
    'notes',
]);

function normalizeString(value) {
    if (value === null || value === undefined) {
        return '';
    }
    return String(value).trim();
}

/**
 * Normalize a mobile onboarding payload into a safe config patch.
 * Unknown keys are ignored.
 */
export function normalizeMobileOnboardingPatch(input = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
        return {};
    }

    const patch = {};

    for (const field of MOBILE_BOOLEAN_FIELDS) {
        if (Object.prototype.hasOwnProperty.call(input, field)) {
            patch[field] = Boolean(input[field]);
        }
    }

    for (const field of MOBILE_STRING_FIELDS) {
        if (Object.prototype.hasOwnProperty.call(input, field)) {
            patch[field] = normalizeString(input[field]);
        }
    }

    if (Object.prototype.hasOwnProperty.call(patch, 'platform')) {
        const platform = patch.platform || MOBILE_APP_PLATFORM.NONE;
        patch.platform = MOBILE_APP_PLATFORM_VALUES.includes(platform)
            ? platform
            : MOBILE_APP_PLATFORM.NONE;
    }

    return patch;
}

/**
 * Merge a normalized mobile onboarding patch into a tenant config object.
 */
export function applyMobileOnboardingPatch(config = {}, input = {}) {
    const patch = normalizeMobileOnboardingPatch(input);
    if (Object.keys(patch).length === 0) {
        return config;
    }
    return {
        ...config,
        mobile: {
            ...(config.mobile || {}),
            ...patch,
        },
    };
}

/**
 * Compatibility persistence: ensures mobile patch survives older config schemas.
 */
export async function persistMobileOnboardingPatch(env, siteId, patch = {}) {
    if (!siteId || !patch || Object.keys(patch).length === 0) {
        return false;
    }

    const kv = env?.KV_CONFIG || env?.KV_ANALYTICS;
    if (!kv) {
        return false;
    }

    const key = `customer-config:${siteId}`;
    const raw = await kv.get(key);
    if (!raw) {
        return false;
    }

    let config = {};
    try {
        config = JSON.parse(raw);
    } catch {
        config = {};
    }

    config.mobile = {
        ...(config.mobile || {}),
        ...patch,
    };

    await kv.put(key, JSON.stringify(config));
    return true;
}
