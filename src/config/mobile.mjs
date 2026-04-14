/**
 * Mobile & PWA white-label control plane.
 *
 * Centralizes tenant-configurable PWA manifest fields, splash/icon assets,
 * push notification branding, and mobile app store identity — all surfaces
 * must remain vendor-neutral when configured by a partner.
 */

import * as platformSurface from '@internal/cloudflare-wl-platform';

// ── PWA Display Mode ──────────────────────────────────────────────────────────

export const PWA_DISPLAY_MODE = Object.freeze({
    STANDALONE: 'standalone',
    FULLSCREEN: 'fullscreen',
    MINIMAL_UI: 'minimal-ui',
    BROWSER: 'browser',
});
export const PWA_DISPLAY_MODE_VALUES = Object.freeze(Object.values(PWA_DISPLAY_MODE));

// ── PWA Orientation Lock ───────────────────────────────────────────────────────

export const PWA_ORIENTATION = Object.freeze({
    ANY: 'any',
    PORTRAIT: 'portrait',
    LANDSCAPE: 'landscape',
});
export const PWA_ORIENTATION_VALUES = Object.freeze(Object.values(PWA_ORIENTATION));

// ── Mobile App Platform ───────────────────────────────────────────────────────

export const MOBILE_APP_PLATFORM = Object.freeze({
    NONE: 'none',
    PWA: 'pwa',
    NATIVE_IOS: 'native-ios',
    NATIVE_ANDROID: 'native-android',
    CROSS_PLATFORM: 'cross-platform', // React Native / Flutter under partner account
});
export const MOBILE_APP_PLATFORM_VALUES = Object.freeze(Object.values(MOBILE_APP_PLATFORM));

// ── Data Residency Region ─────────────────────────────────────────────────────
// White-label safe values — no vendor infrastructure names.

export const DATA_RESIDENCY_REGION = Object.freeze({
    GLOBAL: 'global',
    EU: 'eu',
    US: 'us',
    APAC: 'apac',
    UK: 'uk',
    CA: 'ca',
});
export const DATA_RESIDENCY_REGION_VALUES = Object.freeze(Object.values(DATA_RESIDENCY_REGION));

export const APPLE_STATUS_BAR_STYLE = Object.freeze({
    DEFAULT: 'default',
    BLACK: 'black',
    BLACK_TRANSLUCENT: 'black-translucent',
});
export const APPLE_STATUS_BAR_STYLE_VALUES = Object.freeze(Object.values(APPLE_STATUS_BAR_STYLE));

const MOBILE_VENDOR_TERMS = Object.freeze([
    'visibility analytics',
    'visibility engine',
    'clodo',
    'cloudflare',
    'workers.dev',
    'pages.dev',
]);

const MOBILE_VENDOR_FIELDS = Object.freeze([
    'pwaName',
    'pwaShortName',
    'appStoreName',
    'appStoreDeveloper',
    'pushSenderName',
]);

function callPlatformHelper(name, ...args) {
    const fn = platformSurface?.[name];
    if (typeof fn !== 'function') {
        return null;
    }
    try {
        return fn(...args);
    } catch {
        return null;
    }
}

function checkMobileVendorLeak(mobile = {}, branding = {}) {
    const leaks = [];

    for (const field of MOBILE_VENDOR_FIELDS) {
        const value = String(mobile?.[field] || '');
        if (!value) continue;
        const lower = value.toLowerCase();
        for (const term of MOBILE_VENDOR_TERMS) {
            if (lower.includes(term)) {
                leaks.push({ field: `mobile.${field}`, value, term });
                break;
            }
        }
    }

    const productName = String(branding?.productName || '');
    if (productName) {
        const lower = productName.toLowerCase();
        for (const term of MOBILE_VENDOR_TERMS) {
            if (lower.includes(term)) {
                leaks.push({ field: 'branding.productName', value: productName, term });
                break;
            }
        }
    }

    return { hasLeak: leaks.length > 0, leaks };
}

export function buildPwaManifest(config) {
    const fromPlatform = callPlatformHelper('buildPwaManifest', config);
    if (fromPlatform && typeof fromPlatform === 'object') {
        return fromPlatform;
    }

    const m = config?.mobile || {};
    const b = config?.branding || {};
    const name = m.pwaName || b.productName || '';
    const shortName = m.pwaShortName || name.slice(0, 12);
    const icons = [];

    if (m.pwaIconUrl192) {
        icons.push({ src: m.pwaIconUrl192, sizes: '192x192', type: 'image/png' });
    }
    if (m.pwaIconUrl512) {
        icons.push({ src: m.pwaIconUrl512, sizes: '512x512', type: 'image/png', purpose: 'maskable' });
    }

    return {
        name,
        short_name: shortName,
        description: m.pwaDescription || '',
        start_url: m.pwaStartUrl || '/',
        scope: m.pwaScope || '/',
        display: m.pwaDisplayMode || PWA_DISPLAY_MODE.STANDALONE,
        orientation: m.pwaOrientation || PWA_ORIENTATION.ANY,
        theme_color: m.pwaThemeColor || b.primaryColor || '',
        background_color: m.pwaBackgroundColor || '#ffffff',
        icons,
    };
}

export function buildMobileMetaTags(config) {
    const fromPlatform = callPlatformHelper('buildMobileMetaTags', config);
    if (Array.isArray(fromPlatform)) {
        return fromPlatform;
    }

    const m = config?.mobile || {};
    const b = config?.branding || {};
    const d = config?.domainRouting || config?.domainControl || {};

    const tags = [{ name: 'viewport', content: 'width=device-width, initial-scale=1' }];
    const themeColor = m.pwaThemeColor || b.primaryColor || '';
    if (themeColor) {
        tags.push({ name: 'theme-color', content: themeColor });
    }
    if (m.pwaEnabled) {
        tags.push({ rel: 'manifest', href: '/manifest.webmanifest' });
    }
    if (m.appleWebAppCapable) {
        tags.push({ name: 'apple-mobile-web-app-capable', content: 'yes' });
    }
    const appleTitle = m.appleWebAppTitle || m.pwaName || b.productName || '';
    if (appleTitle) {
        tags.push({ name: 'apple-mobile-web-app-title', content: appleTitle });
    }
    tags.push({
        name: 'apple-mobile-web-app-status-bar-style',
        content: m.appleWebAppStatusBarStyle || APPLE_STATUS_BAR_STYLE.DEFAULT,
    });
    const touchIcon = m.pwaIconUrl192 || b.logoUrl || '';
    if (touchIcon) {
        tags.push({ rel: 'apple-touch-icon', href: touchIcon });
    }
    if (m.pwaSplashScreenUrl) {
        tags.push({ rel: 'apple-touch-startup-image', href: m.pwaSplashScreenUrl });
    }
    if (b.ogImageUrl) {
        tags.push({ property: 'og:image', content: b.ogImageUrl });
    }

    const origin = d.appOrigin || '';
    if (origin) {
        tags.push({ name: 'x-partner-origin', content: origin });
    }

    return tags;
}

export function assertMobileWhiteLabel(config) {
    const fromPlatform = callPlatformHelper('assertMobileWhiteLabel', config);
    if (fromPlatform && typeof fromPlatform === 'object' && Array.isArray(fromPlatform.gaps)) {
        return fromPlatform;
    }

    const m = config?.mobile || {};
    const b = config?.branding || {};
    const d = config?.domainRouting || config?.domainControl || {};
    const push = config?.communications?.push || {};

    const gaps = [];

    const leakScan = checkMobileVendorLeak(m, b);
    if (leakScan.hasLeak) {
        for (const leak of leakScan.leaks) {
            gaps.push({
                surface: 'vendor-leak',
                field: leak.field,
                message: `'${leak.field}' contains vendor term '${leak.term}' — replace with partner-branded content`,
            });
        }
    }

    if (m.pwaEnabled) {
        if (!m.pwaName) gaps.push({ surface: 'pwa', field: 'mobile.pwaName', message: 'White-label PWA name is required when pwaEnabled' });
        if (!m.pwaShortName) gaps.push({ surface: 'pwa', field: 'mobile.pwaShortName', message: 'PWA short name (≤12 chars) required for install prompt' });
        if (!m.pwaIconUrl192) gaps.push({ surface: 'pwa', field: 'mobile.pwaIconUrl192', message: 'PWA 192×192 partner icon URL is required' });
        if (!m.pwaIconUrl512) gaps.push({ surface: 'pwa', field: 'mobile.pwaIconUrl512', message: 'PWA 512×512 maskable partner icon URL is required' });
        if (!m.pwaThemeColor && !b.primaryColor) gaps.push({ surface: 'pwa', field: 'mobile.pwaThemeColor', message: 'PWA theme color required for branded splash and status bar' });
    }

    if (push.enabled) {
        if (!m.pushSenderName && !push.senderName) {
            gaps.push({ surface: 'push', field: 'mobile.pushSenderName', message: 'Push sender name must be a partner brand name — not the platform vendor name' });
        }
        if (!m.pushVapidPublicKey) {
            gaps.push({ surface: 'push', field: 'mobile.pushVapidPublicKey', message: 'Web push requires a VAPID key pair scoped to the partner domain (store key name in Wrangler secrets)' });
        }
    }

    const platform = m.platform || MOBILE_APP_PLATFORM.NONE;
    const isNative =
        platform === MOBILE_APP_PLATFORM.NATIVE_IOS ||
        platform === MOBILE_APP_PLATFORM.NATIVE_ANDROID ||
        platform === MOBILE_APP_PLATFORM.CROSS_PLATFORM;

    if (isNative) {
        if (!m.appStoreName) gaps.push({ surface: 'app-store', field: 'mobile.appStoreName', message: 'App store listing name must be set to the partner brand name' });
        if (!m.appStoreDeveloper) gaps.push({ surface: 'app-store', field: 'mobile.appStoreDeveloper', message: "Developer account must be the partner's own Apple/Google account — not the platform vendor" });
        if (!m.appStoreIconUrl) gaps.push({ surface: 'app-store', field: 'mobile.appStoreIconUrl', message: 'App store icon must be hosted on partner CDN, not vendor infrastructure' });
    }

    const hostname = d.appHostname || '';
    if (hostname) {
        const lower = hostname.toLowerCase();
        if (['workers.dev', 'pages.dev', 'cloudflare', 'localhost'].some((token) => lower.includes(token))) {
            gaps.push({
                surface: 'domain',
                field: 'domainRouting.appHostname',
                message: `Custom domain '${hostname}' exposes vendor infrastructure — mobile auth flows must use a partner-branded domain`,
            });
        }
    } else {
        gaps.push({
            surface: 'domain',
            field: 'domainRouting.appHostname',
            message: 'No custom domain configured — mobile browsers will fall back to the vendor platform URL. Set appHostname for a fully white-labeled mobile experience.',
        });
    }

    return { complete: gaps.length === 0, gaps };
}
