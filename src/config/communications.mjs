/**
 * Communications & Notifications white-label control plane.
 *
 * Centralizes tenant-configurable email template overrides, in-app message
 * suppression/customization, public webhook/event naming, and push branding.
 */

import { APP_BRAND_DEFAULTS as PLATFORM_DEFAULTS } from './app-brand.mjs';

export const IN_APP_MESSAGE_STYLE = Object.freeze({
    BRAND: 'brand',
    MINIMAL: 'minimal',
    SUPPRESSED: 'suppressed',
});
export const IN_APP_MESSAGE_STYLE_VALUES = Object.freeze(Object.values(IN_APP_MESSAGE_STYLE));

export const TOOLTIP_TONE = Object.freeze({
    GUIDED: 'guided',
    CONCISE: 'concise',
    NEUTRAL: 'neutral',
});
export const TOOLTIP_TONE_VALUES = Object.freeze(Object.values(TOOLTIP_TONE));

export const WEBHOOK_EVENT_NAME_MODE = Object.freeze({
    PARTNER_SAFE: 'partner_safe',
    CANONICAL: 'canonical',
});
export const WEBHOOK_EVENT_NAME_MODE_VALUES = Object.freeze(Object.values(WEBHOOK_EVENT_NAME_MODE));

export const PUSH_PROVIDER = Object.freeze({
    NONE: 'none',
    WEB_PUSH: 'webpush',
    FCM: 'fcm',
    ONESIGNAL: 'onesignal',
});
export const PUSH_PROVIDER_VALUES = Object.freeze(Object.values(PUSH_PROVIDER));

const TEMPLATE_KEYS = Object.freeze(['onboarding', 'passwordReset', 'billing', 'alerts']);
const EMAIL_TEMPLATE_KEY_MAP = Object.freeze({
    welcome: 'onboarding',
    day1_insights: 'onboarding',
    day3_tips: 'onboarding',
    day7_recap: 'onboarding',
    trial_expiring: 'billing',
    plan_expired: 'billing',
    credit_low: 'alerts',
    milestone: 'alerts',
    re_engagement: 'alerts',
});

const DEFAULT_TEMPLATE_OVERRIDE = Object.freeze({
    enabled: true,
    subject: '',
    preheader: '',
    headline: '',
    introText: '',
    ctaLabel: '',
    footerNote: '',
});

const PARTNER_SAFE_EVENT_MAP = Object.freeze({
    'outbound.email_sent': 'message.sent',
    'outbound.email_opened': 'message.opened',
    'outbound.email_clicked': 'message.clicked',
    'outbound.email_replied': 'message.replied',
    'outbound.email_bounced': 'message.bounced',
    'outbound.email_complained': 'message.complained',
    'outbound.unsubscribed': 'message.unsubscribed',
    'digest.sent': 'digest.sent',
    'trial.expiring': 'trial.expiring',
    'user.signup': 'account.created',
    'user.converted': 'account.converted',
    'plan.upgraded': 'billing.plan_upgraded',
    'plan.downgraded': 'billing.plan_downgraded',
});

function normalizeString(value, max = 500) {
    return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function normalizeUrl(value) {
    const normalized = normalizeString(value, 2000);
    return /^https?:\/\//i.test(normalized) ? normalized : '';
}

function normalizeSlug(value, fallback = 'partner') {
    const normalized = normalizeString(value, 80)
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return normalized || fallback;
}

function normalizeTemplateOverride(value = {}) {
    return Object.freeze({
        enabled: value?.enabled !== false,
        subject: normalizeString(value?.subject, 160),
        preheader: normalizeString(value?.preheader, 220),
        headline: normalizeString(value?.headline, 180),
        introText: normalizeString(value?.introText, 500),
        ctaLabel: normalizeString(value?.ctaLabel, 80),
        footerNote: normalizeString(value?.footerNote, 280),
    });
}

function resolveCommunicationsInput(communications = {}, brand = {}) {
    if (
        communications &&
        typeof communications === 'object' &&
        communications.email &&
        communications.inApp &&
        communications.webhooks &&
        communications.push
    ) {
        return communications;
    }
    return resolveCommunications(communications, brand);
}

function resolveTemplateKey(emailType = '') {
    const normalized = String(emailType || '').trim().toLowerCase();
    return EMAIL_TEMPLATE_KEY_MAP[normalized] || 'onboarding';
}

export function resolveCommunications(config = {}, brand = {}) {
    const effectiveBrand = { ...(PLATFORM_DEFAULTS || {}), ...(brand || {}) };
    const email = config?.email || {};
    const inApp = config?.inApp || {};
    const webhooks = config?.webhooks || {};
    const push = config?.push || {};

    const templates = Object.freeze(
        TEMPLATE_KEYS.reduce((acc, key) => {
            acc[key] = normalizeTemplateOverride(email?.templates?.[key] || email?.[key] || DEFAULT_TEMPLATE_OVERRIDE);
            return acc;
        }, {})
    );

    return Object.freeze({
        email: Object.freeze({
            senderDisplayName: normalizeString(email?.senderDisplayName || effectiveBrand.productName, 120),
            replyToAddress: normalizeString(
                email?.replyToAddress || effectiveBrand.emailReplyTo || effectiveBrand.supportEmail,
                160
            ),
            footerText: normalizeString(email?.footerText, 280),
            legalFooterText: normalizeString(email?.legalFooterText, 280),
            suppressPlatformFooter: Boolean(email?.suppressPlatformFooter),
            templates,
        }),
        inApp: Object.freeze({
            suppressVendorMessages: Boolean(inApp?.suppressVendorMessages),
            bannerStyle: IN_APP_MESSAGE_STYLE_VALUES.includes(inApp?.bannerStyle)
                ? inApp.bannerStyle
                : IN_APP_MESSAGE_STYLE.BRAND,
            tooltipTone: TOOLTIP_TONE_VALUES.includes(inApp?.tooltipTone)
                ? inApp.tooltipTone
                : TOOLTIP_TONE.GUIDED,
            setupBannerTitle: normalizeString(inApp?.setupBannerTitle, 160),
            setupBannerBody: normalizeString(inApp?.setupBannerBody, 320),
            welcomeHeadline: normalizeString(inApp?.welcomeHeadline, 160),
            dismissLabel: normalizeString(inApp?.dismissLabel, 40),
            supportCtaLabel: normalizeString(inApp?.supportCtaLabel, 60),
        }),
        webhooks: Object.freeze({
            eventNameMode: WEBHOOK_EVENT_NAME_MODE_VALUES.includes(webhooks?.eventNameMode)
                ? webhooks.eventNameMode
                : WEBHOOK_EVENT_NAME_MODE.PARTNER_SAFE,
            eventNamespace: normalizeSlug(webhooks?.eventNamespace || 'partner'),
            publicSenderName: normalizeString(webhooks?.publicSenderName || effectiveBrand.productName, 120),
            publicBaseUrl: normalizeUrl(webhooks?.publicBaseUrl || effectiveBrand.siteUrl || ''),
            hideVendorMetadata: webhooks?.hideVendorMetadata !== false,
        }),
        push: Object.freeze({
            enabled: Boolean(push?.enabled),
            provider: PUSH_PROVIDER_VALUES.includes(push?.provider) ? push.provider : PUSH_PROVIDER.NONE,
            senderName: normalizeString(push?.senderName || effectiveBrand.productName, 120),
            iconUrl: normalizeUrl(push?.iconUrl || effectiveBrand.faviconUrl || effectiveBrand.logoUrl || ''),
            deepLinkBaseUrl: normalizeUrl(push?.deepLinkBaseUrl || effectiveBrand.siteUrl || ''),
            mobileAppId: normalizeString(push?.mobileAppId, 160),
            topicPrefix: normalizeSlug(push?.topicPrefix || effectiveBrand.productName || 'partner'),
            notes: normalizeString(push?.notes, 500),
        }),
    });
}

export function resolvePublicEventName(eventName, communications = {}) {
    const resolved = communications?.webhooks ? communications : resolveCommunications({ webhooks: communications });
    const mode = resolved?.webhooks?.eventNameMode || WEBHOOK_EVENT_NAME_MODE.PARTNER_SAFE;
    if (mode === WEBHOOK_EVENT_NAME_MODE.CANONICAL) {
        return String(eventName || 'event.unknown');
    }

    const namespace = resolved?.webhooks?.eventNamespace || 'partner';
    const mapped = PARTNER_SAFE_EVENT_MAP[String(eventName || '')] || String(eventName || 'event.unknown').replace(/[^a-zA-Z0-9]+/g, '_').toLowerCase();
    return `${namespace}.${mapped}`;
}

export function buildEmailTemplateContext({
    emailType = '',
    template = {},
    communications = {},
    brand = {},
    recipientEmail = '',
    locale = 'en',
    metadata = {},
} = {}) {
    const resolved = resolveCommunicationsInput(communications, brand);
    const templateKey = resolveTemplateKey(emailType);
    const override = resolved?.email?.templates?.[templateKey] || {};

    return Object.freeze({
        emailType: String(emailType || '').trim() || 'onboarding',
        templateKey,
        locale: String(locale || 'en').trim() || 'en',
        recipientEmail: normalizeString(recipientEmail, 320),
        subject: normalizeString(override.subject || template.subject || '', 200),
        preheader: normalizeString(override.preheader || template.preheader || '', 240),
        copy: Object.freeze({
            headline: normalizeString(override.headline || '', 200),
            introText: normalizeString(override.introText || '', 600),
            ctaLabel: normalizeString(override.ctaLabel || '', 120),
            footerNote: normalizeString(override.footerNote || '', 300),
        }),
        sender: Object.freeze({
            displayName: normalizeString(resolved?.email?.senderDisplayName || '', 120),
            replyToAddress: normalizeString(resolved?.email?.replyToAddress || '', 180),
        }),
        footer: Object.freeze({
            suppressPlatformFooter: resolved?.email?.suppressPlatformFooter === true,
            footerText: normalizeString(resolved?.email?.footerText || '', 320),
            legalFooterText: normalizeString(resolved?.email?.legalFooterText || '', 320),
        }),
        metadata: Object.freeze({
            generatedAt: new Date().toISOString(),
            ...metadata,
        }),
    });
}

export function resolveInAppMessagePolicy(communications = {}, options = {}) {
    const resolved = resolveCommunicationsInput(communications, options.brand || {});
    const inApp = resolved?.inApp || {};

    function shouldSuppressMessage(messageType = '', runtime = {}) {
        const type = String(messageType || '').trim().toLowerCase();
        const isPlatformAuthored = runtime.isPlatformAuthored !== false;
        const explicitCustomCopy = runtime.hasCustomCopy === true;
        const hasSetupCopy = explicitCustomCopy || Boolean(inApp.setupBannerTitle || inApp.setupBannerBody);
        const hasWelcomeCopy = explicitCustomCopy || Boolean(inApp.welcomeHeadline);

        if (inApp.suppressVendorMessages && isPlatformAuthored) {
            return true;
        }

        const isBanner =
            type === 'setup_banner' ||
            type === 'welcome_banner' ||
            type.startsWith('banner:') ||
            type.startsWith('banner.');

        if (inApp.bannerStyle === IN_APP_MESSAGE_STYLE.SUPPRESSED && isBanner) {
            if (type === 'setup_banner') {
                return isPlatformAuthored && !hasSetupCopy;
            }
            if (type === 'welcome_banner') {
                return isPlatformAuthored && !hasWelcomeCopy;
            }
            return isPlatformAuthored;
        }

        return false;
    }

    return Object.freeze({
        inApp,
        shouldSuppressMessage,
    });
}
