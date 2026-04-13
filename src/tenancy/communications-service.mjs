/**
 * Communications white-label summary service.
 *
 * Produces readiness, risks, and next steps for tenant-specific email,
 * in-app messaging, webhook naming, and push branding.
 */

import {
    PUSH_PROVIDER,
    resolveCommunications,
    resolvePublicEventName,
} from '../config/communications.mjs';

export function buildCommunicationsSummary(config = {}, brand = {}) {
    const communications = resolveCommunications(config, brand);
    const templateKeys = ['onboarding', 'passwordReset', 'billing', 'alerts'];
    const configuredTemplateCount = templateKeys.filter((key) => {
        const template = communications.email.templates[key];
        return Boolean(
            template?.subject ||
            template?.headline ||
            template?.introText ||
            template?.ctaLabel ||
            template?.footerNote
        );
    }).length;

    const inAppCustomized = Boolean(
        communications.inApp.setupBannerTitle ||
        communications.inApp.setupBannerBody ||
        communications.inApp.welcomeHeadline ||
        communications.inApp.dismissLabel
    );

    const partnerSafeEvents =
        communications.webhooks.eventNameMode === 'partner_safe' && communications.webhooks.hideVendorMetadata;
    const pushConfigured = communications.push.enabled && communications.push.provider !== PUSH_PROVIDER.NONE;
    const pushReady = Boolean(
        pushConfigured &&
        communications.push.senderName &&
        communications.push.iconUrl &&
        communications.push.deepLinkBaseUrl
    );

    const riskFlags = [];
    const nextSteps = [];

    if (configuredTemplateCount < 4) {
        nextSteps.push('Finish per-tenant copy overrides for onboarding, reset, billing, and alert emails.');
    }
    if (!inAppCustomized && !communications.inApp.suppressVendorMessages) {
        nextSteps.push('Customize setup/welcome banner copy or suppress generic vendor-authored messages for partner-only deployments.');
    }
    if (!partnerSafeEvents) {
        riskFlags.push('Public webhook or exported event naming can still expose platform-specific terminology.');
    }
    if (!communications.email.suppressPlatformFooter && !communications.inApp.suppressVendorMessages) {
        riskFlags.push('Some branded communications may still show default platform-authored footer or guidance copy.');
    }
    if (communications.push.enabled && !pushReady) {
        riskFlags.push('Push notifications are enabled but sender name, icon, provider, or deep-link settings are incomplete.');
    }
    if (!communications.push.enabled) {
        nextSteps.push('Only enable branded push when the tenant or platform actually ships a mobile app or web-push surface.');
    }

    return {
        communications,
        coverage: {
            configuredTemplateCount,
            totalTemplateCount: templateKeys.length,
            fullyTemplated: configuredTemplateCount === templateKeys.length,
        },
        email: {
            senderDisplayName: communications.email.senderDisplayName,
            replyToAddress: communications.email.replyToAddress,
            suppressPlatformFooter: communications.email.suppressPlatformFooter,
            templateKeys,
            templates: communications.email.templates,
        },
        inApp: {
            customized: inAppCustomized,
            suppressVendorMessages: communications.inApp.suppressVendorMessages,
            bannerStyle: communications.inApp.bannerStyle,
            tooltipTone: communications.inApp.tooltipTone,
        },
        webhooks: {
            partnerSafeEvents,
            eventNamespace: communications.webhooks.eventNamespace,
            sampleEventName: resolvePublicEventName('outbound.email_sent', communications),
            publicSenderName: communications.webhooks.publicSenderName,
            publicBaseUrl: communications.webhooks.publicBaseUrl,
            hideVendorMetadata: communications.webhooks.hideVendorMetadata,
        },
        push: {
            enabled: communications.push.enabled,
            configured: pushConfigured,
            ready: pushReady,
            provider: communications.push.provider,
            senderName: communications.push.senderName,
            iconUrl: communications.push.iconUrl,
        },
        riskFlags,
        nextSteps,
    };
}
