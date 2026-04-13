/**
 * Shared helpers and request validation for `/my/settings`.
 *
 * Extracted from `user-settings.mjs` to keep route handlers and HTML rendering
 * more focused while preserving the existing runtime contract.
 */

import { z } from 'zod';
import { getDeployMode } from '@internal/cloudflare-wl-platform/tenancy';
import {
    DOMAIN_CONTROL_STATUS,
    DOMAIN_CONTROL_STATUS_VALUES,
    EMAIL_AUTH_STATUS,
    EMAIL_AUTH_STATUS_VALUES,
    resolveDomainControl,
} from '@internal/cloudflare-wl-platform/domain';
import {
    CROSS_TENANT_LEARNING_MODE,
    CROSS_TENANT_LEARNING_MODE_VALUES,
    DATA_ISOLATION_MODE,
    DATA_ISOLATION_MODE_VALUES,
    TENANT_HIERARCHY_ROLE,
    TENANT_HIERARCHY_ROLE_VALUES,
    resolveTenantIsolation,
} from '../config/tenant-isolation.mjs';
import {
    AUTH_AUDIT_EXPORT_FORMAT_VALUES,
    AUTH_SESSION_SAME_SITE,
    AUTH_SESSION_SAME_SITE_VALUES,
    AUTH_SSO_MODE,
    AUTH_SSO_MODE_VALUES,
    DEFAULT_AUTH_ROLE_IDS,
    MFA_ENFORCEMENT_MODE,
    MFA_ENFORCEMENT_MODE_VALUES,
    resolveAuthIdentity,
} from '../config/auth-identity.mjs';
import {
    IN_APP_MESSAGE_STYLE,
    IN_APP_MESSAGE_STYLE_VALUES,
    PUSH_PROVIDER,
    PUSH_PROVIDER_VALUES,
    TOOLTIP_TONE,
    TOOLTIP_TONE_VALUES,
    WEBHOOK_EVENT_NAME_MODE,
    WEBHOOK_EVENT_NAME_MODE_VALUES,
    resolveCommunications,
} from '../config/communications.mjs';
import { BRANDING_CUSTOM_CODE_LIMITS } from '../config/branding-security-policy.mjs';

export function listInstanceOwnerEmails(env = {}, tenant = null) {
    const owners = new Set();
    const pushEmails = (value) => {
        if (typeof value !== 'string') {
            return;
        }
        value
            .split(',')
            .map((item) => item.trim().toLowerCase())
            .filter((item) => item.includes('@'))
            .forEach((item) => owners.add(item));
    };

    pushEmails(env.WEBMASTER_EMAIL);
    pushEmails(env.WEBMASTER_EMAILS);
    pushEmails(tenant?.config?.site?.ownerEmail);
    pushEmails(tenant?.config?.notifications?.channels?.email?.recipient);

    return [...owners];
}

export function canManageInstanceBranding(sessionUser, env = {}, tenant = null) {
    const email = String(sessionUser?.email || '')
        .trim()
        .toLowerCase();

    if (!email) {
        return false;
    }

    const configuredOwners = listInstanceOwnerEmails(env, tenant);
    if (configuredOwners.includes(email)) {
        return true;
    }

    const deployMode = tenant?.deployMode || getDeployMode(env);
    if (deployMode === 'dedicated' && configuredOwners.length === 0) {
        return true;
    }

    const localPart = email.split('@')[0];
    return localPart === 'admin' && configuredOwners.length === 0;
}

export function getPersonalBranding(settings = {}) {
    return settings?.personalization?.branding || settings?.branding || {};
}

export function normalizeBrandingInput(branding) {
    if (!branding || typeof branding !== 'object') {
        return undefined;
    }

    const cleaned = Object.fromEntries(
        Object.entries(branding).filter(
            ([, value]) => value !== undefined && value !== null && value !== ''
        )
    );

    return Object.keys(cleaned).length ? cleaned : undefined;
}

export function getPreferredBrandingScope(settings = {}, allowInstancePublishing = false) {
    const requested = settings?.brandingScope === 'instance' ? 'instance' : 'personal';
    return requested === 'instance' && allowInstancePublishing ? 'instance' : 'personal';
}

export function normalizeDomainControlInput(domainControl) {
    if (!domainControl || typeof domainControl !== 'object') {
        return undefined;
    }

    const resolved = resolveDomainControl(domainControl);
    const cleaned = Object.fromEntries(
        Object.entries({
            appHostname: resolved.appHostname || undefined,
            appOrigin: resolved.appOrigin || undefined,
            docsUrl: resolved.docsUrl || undefined,
            helpCenterUrl: resolved.helpCenterUrl || undefined,
            supportPortalUrl: resolved.supportPortalUrl || undefined,
            supportEmail: resolved.supportEmail || undefined,
            sendingDomain: resolved.sendingDomain || undefined,
            dnsTarget: resolved.dnsTarget || undefined,
            domainStatus:
                resolved.domainStatus !== DOMAIN_CONTROL_STATUS.UNCONFIGURED
                    ? resolved.domainStatus
                    : undefined,
            sslStatus:
                resolved.sslStatus !== DOMAIN_CONTROL_STATUS.UNCONFIGURED
                    ? resolved.sslStatus
                    : undefined,
            emailAuthStatus:
                resolved.emailAuthStatus !== EMAIL_AUTH_STATUS.UNCONFIGURED
                    ? resolved.emailAuthStatus
                    : undefined,
            notes: resolved.notes || undefined,
        }).filter(([, value]) => value !== undefined && value !== null && value !== '')
    );

    return Object.keys(cleaned).length ? cleaned : undefined;
}

export function normalizeTenantIsolationInput(tenantIsolation) {
    if (!tenantIsolation || typeof tenantIsolation !== 'object') {
        return undefined;
    }

    const resolved = resolveTenantIsolation(tenantIsolation);
    const cleaned = Object.fromEntries(
        Object.entries({
            organizationId: resolved.organizationId || undefined,
            tenantRole:
                resolved.tenantRole !== TENANT_HIERARCHY_ROLE.STANDALONE
                    ? resolved.tenantRole
                    : undefined,
            masterTenantId: resolved.masterTenantId || undefined,
            subtenantIds: resolved.subtenantIds.length ? resolved.subtenantIds : undefined,
            dataIsolationMode:
                resolved.dataIsolationMode !== DATA_ISOLATION_MODE.STRICT
                    ? resolved.dataIsolationMode
                    : undefined,
            crossTenantLearningMode:
                resolved.crossTenantLearningMode !== CROSS_TENANT_LEARNING_MODE.DISABLED
                    ? resolved.crossTenantLearningMode
                    : undefined,
            allowBenchmarking: resolved.allowBenchmarking ? true : undefined,
            requireExplicitConsent: resolved.requireExplicitConsent === false ? false : undefined,
            notes: resolved.notes || undefined,
        }).filter(([, value]) => value !== undefined && value !== null && value !== '')
    );

    return Object.keys(cleaned).length ? cleaned : undefined;
}

export function normalizeAuthIdentityInput(authIdentity) {
    if (!authIdentity || typeof authIdentity !== 'object') {
        return undefined;
    }

    const resolved = resolveAuthIdentity(authIdentity);
    const customRoles = resolved.roleDefinitions.filter(
        (role) => !DEFAULT_AUTH_ROLE_IDS.includes(role.id)
    );
    const cleaned = Object.fromEntries(
        Object.entries({
            ssoMode: resolved.ssoMode !== AUTH_SSO_MODE.DISABLED ? resolved.ssoMode : undefined,
            oidcDiscoveryUrl: resolved.oidcDiscoveryUrl || undefined,
            oidcClientIdSecret: resolved.oidcClientIdSecret || undefined,
            oidcClientSecretSecret: resolved.oidcClientSecretSecret || undefined,
            samlEntryPoint: resolved.samlEntryPoint || undefined,
            samlEntityId: resolved.samlEntityId || undefined,
            samlCertificateSecret: resolved.samlCertificateSecret || undefined,
            loginHostname: resolved.loginHostname || undefined,
            loginHelpText: resolved.loginHelpText || undefined,
            passwordResetUrl: resolved.passwordResetUrl || undefined,
            mfaHelpUrl: resolved.mfaHelpUrl || undefined,
            mfaEnforcement:
                resolved.mfaEnforcement !== MFA_ENFORCEMENT_MODE.OPTIONAL
                    ? resolved.mfaEnforcement
                    : undefined,
            sessionCookieDomain: resolved.sessionCookieDomain || undefined,
            sessionCookieSameSite:
                resolved.sessionCookieSameSite !== AUTH_SESSION_SAME_SITE.LAX
                    ? resolved.sessionCookieSameSite
                    : undefined,
            sessionCookieSecureOnly: resolved.sessionCookieSecureOnly === false ? false : undefined,
            roleDefinitions: customRoles.length ? customRoles : undefined,
            customPermissions: resolved.customPermissions.length ? resolved.customPermissions : undefined,
            auditExportFormat:
                typeof authIdentity.auditExportFormat === 'string'
                    ? resolved.auditExportFormat
                    : undefined,
            notes: resolved.notes || undefined,
        }).filter(([, value]) => value !== undefined && value !== null && value !== '')
    );

    return Object.keys(cleaned).length ? cleaned : undefined;
}

export function normalizeCommunicationsInput(communications, branding = {}) {
    if (!communications || typeof communications !== 'object') {
        return undefined;
    }

    const resolved = resolveCommunications(communications, branding);
    const cleaned = Object.fromEntries(
        Object.entries({
            email:
                resolved.email.senderDisplayName ||
                    resolved.email.replyToAddress ||
                    resolved.email.footerText ||
                    resolved.email.legalFooterText ||
                    resolved.email.suppressPlatformFooter ||
                    Object.values(resolved.email.templates).some(
                        (template) =>
                            template.subject ||
                            template.preheader ||
                            template.headline ||
                            template.introText ||
                            template.ctaLabel ||
                            template.footerNote ||
                            template.enabled === false
                    )
                    ? {
                        senderDisplayName: resolved.email.senderDisplayName || undefined,
                        replyToAddress: resolved.email.replyToAddress || undefined,
                        footerText: resolved.email.footerText || undefined,
                        legalFooterText: resolved.email.legalFooterText || undefined,
                        suppressPlatformFooter: resolved.email.suppressPlatformFooter
                            ? true
                            : undefined,
                        templates: resolved.email.templates,
                    }
                    : undefined,
            inApp:
                resolved.inApp.suppressVendorMessages ||
                    resolved.inApp.bannerStyle !== IN_APP_MESSAGE_STYLE.BRAND ||
                    resolved.inApp.tooltipTone !== TOOLTIP_TONE.GUIDED ||
                    resolved.inApp.setupBannerTitle ||
                    resolved.inApp.setupBannerBody ||
                    resolved.inApp.welcomeHeadline ||
                    resolved.inApp.dismissLabel ||
                    resolved.inApp.supportCtaLabel
                    ? {
                        suppressVendorMessages: resolved.inApp.suppressVendorMessages
                            ? true
                            : undefined,
                        bannerStyle:
                            resolved.inApp.bannerStyle !== IN_APP_MESSAGE_STYLE.BRAND
                                ? resolved.inApp.bannerStyle
                                : undefined,
                        tooltipTone:
                            resolved.inApp.tooltipTone !== TOOLTIP_TONE.GUIDED
                                ? resolved.inApp.tooltipTone
                                : undefined,
                        setupBannerTitle: resolved.inApp.setupBannerTitle || undefined,
                        setupBannerBody: resolved.inApp.setupBannerBody || undefined,
                        welcomeHeadline: resolved.inApp.welcomeHeadline || undefined,
                        dismissLabel: resolved.inApp.dismissLabel || undefined,
                        supportCtaLabel: resolved.inApp.supportCtaLabel || undefined,
                    }
                    : undefined,
            webhooks:
                resolved.webhooks.eventNameMode !== WEBHOOK_EVENT_NAME_MODE.PARTNER_SAFE ||
                    resolved.webhooks.eventNamespace !== 'partner' ||
                    resolved.webhooks.publicSenderName ||
                    resolved.webhooks.publicBaseUrl ||
                    resolved.webhooks.hideVendorMetadata === false
                    ? {
                        eventNameMode:
                            resolved.webhooks.eventNameMode !== WEBHOOK_EVENT_NAME_MODE.PARTNER_SAFE
                                ? resolved.webhooks.eventNameMode
                                : undefined,
                        eventNamespace:
                            resolved.webhooks.eventNamespace !== 'partner'
                                ? resolved.webhooks.eventNamespace
                                : undefined,
                        publicSenderName: resolved.webhooks.publicSenderName || undefined,
                        publicBaseUrl: resolved.webhooks.publicBaseUrl || undefined,
                        hideVendorMetadata:
                            resolved.webhooks.hideVendorMetadata === false ? false : undefined,
                    }
                    : undefined,
            push:
                resolved.push.enabled ||
                    resolved.push.provider !== PUSH_PROVIDER.NONE ||
                    resolved.push.senderName ||
                    resolved.push.iconUrl ||
                    resolved.push.deepLinkBaseUrl ||
                    resolved.push.mobileAppId ||
                    resolved.push.topicPrefix ||
                    resolved.push.notes
                    ? {
                        enabled: resolved.push.enabled ? true : undefined,
                        provider:
                            resolved.push.provider !== PUSH_PROVIDER.NONE
                                ? resolved.push.provider
                                : undefined,
                        senderName: resolved.push.senderName || undefined,
                        iconUrl: resolved.push.iconUrl || undefined,
                        deepLinkBaseUrl: resolved.push.deepLinkBaseUrl || undefined,
                        mobileAppId: resolved.push.mobileAppId || undefined,
                        topicPrefix: resolved.push.topicPrefix || undefined,
                        notes: resolved.push.notes || undefined,
                    }
                    : undefined,
        }).filter(([, value]) => value !== undefined && value !== null && value !== '')
    );

    return Object.keys(cleaned).length ? cleaned : undefined;
}

export const HexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const AssetUrlSchema = z
    .string()
    .max(200000)
    .refine(
        (value) =>
            /^(https?:\/\/|data:image\/|data:font\/|data:application\/(x-)?font-|data:application\/octet-stream;base64,)/i.test(
                value
            ),
        'Expected an https URL or uploaded asset data URI'
    );

export const SaveSettingsBody = z
    .object({
        bingApiKey: z.string().optional(),
        cloudflareToken: z.string().optional(),
        cloudflareZoneId: z.string().optional(),
        aiApiKey: z.string().optional(),
        pageSpeedApiKey: z.string().optional(),
        emailNotifications: z.boolean().optional(),
        autoRefresh: z.boolean().optional(),
        theme: z.enum(['light', 'dark']).optional(),
        preferredPeriod: z.enum(['7d', '28d', '90d']).optional(),
        timezone: z.string().max(50).optional(),
        reportHour: z.number().int().min(0).max(23).optional(),
        brandingScope: z.enum(['instance', 'personal']).optional(),
        domainControl: z
            .object({
                appHostname: z.string().max(120).optional(),
                appOrigin: z.string().max(250).optional(),
                docsUrl: z.string().max(250).optional(),
                helpCenterUrl: z.string().max(250).optional(),
                supportPortalUrl: z.string().max(250).optional(),
                supportEmail: z.string().email().max(100).optional(),
                sendingDomain: z.string().max(120).optional(),
                dnsTarget: z.string().max(200).optional(),
                domainStatus: z.enum(DOMAIN_CONTROL_STATUS_VALUES).optional(),
                sslStatus: z.enum(DOMAIN_CONTROL_STATUS_VALUES).optional(),
                emailAuthStatus: z.enum(EMAIL_AUTH_STATUS_VALUES).optional(),
                notes: z.string().max(500).optional(),
            })
            .optional(),
        tenantIsolation: z
            .object({
                organizationId: z.string().max(120).optional(),
                tenantRole: z.enum(TENANT_HIERARCHY_ROLE_VALUES).optional(),
                masterTenantId: z.string().max(120).optional(),
                subtenantIds: z.array(z.string().max(120)).max(100).optional(),
                dataIsolationMode: z.enum(DATA_ISOLATION_MODE_VALUES).optional(),
                crossTenantLearningMode: z.enum(CROSS_TENANT_LEARNING_MODE_VALUES).optional(),
                allowBenchmarking: z.boolean().optional(),
                requireExplicitConsent: z.boolean().optional(),
                notes: z.string().max(500).optional(),
            })
            .optional(),
        authIdentity: z
            .object({
                ssoMode: z.enum(AUTH_SSO_MODE_VALUES).optional(),
                oidcDiscoveryUrl: z.string().max(250).optional(),
                oidcClientIdSecret: z.string().max(120).optional(),
                oidcClientSecretSecret: z.string().max(120).optional(),
                samlEntryPoint: z.string().max(250).optional(),
                samlEntityId: z.string().max(250).optional(),
                samlCertificateSecret: z.string().max(120).optional(),
                loginHostname: z.string().max(120).optional(),
                loginHelpText: z.string().max(250).optional(),
                passwordResetUrl: z.string().max(250).optional(),
                mfaHelpUrl: z.string().max(250).optional(),
                mfaEnforcement: z.enum(MFA_ENFORCEMENT_MODE_VALUES).optional(),
                sessionCookieDomain: z.string().max(120).optional(),
                sessionCookieSameSite: z.enum(AUTH_SESSION_SAME_SITE_VALUES).optional(),
                sessionCookieSecureOnly: z.boolean().optional(),
                roleDefinitions: z
                    .array(
                        z.object({
                            id: z.string().max(80),
                            label: z.string().max(120),
                            description: z.string().max(250).optional(),
                            permissions: z.array(z.string().max(120)).max(100).optional(),
                            isDefault: z.boolean().optional(),
                        })
                    )
                    .max(50)
                    .optional(),
                customPermissions: z.array(z.string().max(120)).max(200).optional(),
                auditExportFormat: z.enum(AUTH_AUDIT_EXPORT_FORMAT_VALUES).optional(),
                notes: z.string().max(1000).optional(),
            })
            .optional(),
        emailPrefs: z
            .object({
                lifecycle: z.boolean().optional(),
                productUpdates: z.boolean().optional(),
                seoTips: z.boolean().optional(),
                creditAlerts: z.boolean().optional(),
            })
            .optional(),
        communications: z
            .object({
                email: z
                    .object({
                        senderDisplayName: z.string().max(120).optional(),
                        replyToAddress: z.string().max(160).optional(),
                        footerText: z.string().max(280).optional(),
                        legalFooterText: z.string().max(280).optional(),
                        suppressPlatformFooter: z.boolean().optional(),
                        templates: z
                            .object({
                                onboarding: z
                                    .object({
                                        enabled: z.boolean().optional(),
                                        subject: z.string().max(160).optional(),
                                        preheader: z.string().max(220).optional(),
                                        headline: z.string().max(180).optional(),
                                        introText: z.string().max(500).optional(),
                                        ctaLabel: z.string().max(80).optional(),
                                        footerNote: z.string().max(280).optional(),
                                    })
                                    .partial()
                                    .optional(),
                                passwordReset: z
                                    .object({
                                        enabled: z.boolean().optional(),
                                        subject: z.string().max(160).optional(),
                                        preheader: z.string().max(220).optional(),
                                        headline: z.string().max(180).optional(),
                                        introText: z.string().max(500).optional(),
                                        ctaLabel: z.string().max(80).optional(),
                                        footerNote: z.string().max(280).optional(),
                                    })
                                    .partial()
                                    .optional(),
                                billing: z
                                    .object({
                                        enabled: z.boolean().optional(),
                                        subject: z.string().max(160).optional(),
                                        preheader: z.string().max(220).optional(),
                                        headline: z.string().max(180).optional(),
                                        introText: z.string().max(500).optional(),
                                        ctaLabel: z.string().max(80).optional(),
                                        footerNote: z.string().max(280).optional(),
                                    })
                                    .partial()
                                    .optional(),
                                alerts: z
                                    .object({
                                        enabled: z.boolean().optional(),
                                        subject: z.string().max(160).optional(),
                                        preheader: z.string().max(220).optional(),
                                        headline: z.string().max(180).optional(),
                                        introText: z.string().max(500).optional(),
                                        ctaLabel: z.string().max(80).optional(),
                                        footerNote: z.string().max(280).optional(),
                                    })
                                    .partial()
                                    .optional(),
                            })
                            .partial()
                            .optional(),
                    })
                    .optional(),
                inApp: z
                    .object({
                        suppressVendorMessages: z.boolean().optional(),
                        bannerStyle: z.enum(IN_APP_MESSAGE_STYLE_VALUES).optional(),
                        tooltipTone: z.enum(TOOLTIP_TONE_VALUES).optional(),
                        setupBannerTitle: z.string().max(160).optional(),
                        setupBannerBody: z.string().max(320).optional(),
                        welcomeHeadline: z.string().max(160).optional(),
                        dismissLabel: z.string().max(40).optional(),
                        supportCtaLabel: z.string().max(60).optional(),
                    })
                    .optional(),
                webhooks: z
                    .object({
                        eventNameMode: z.enum(WEBHOOK_EVENT_NAME_MODE_VALUES).optional(),
                        eventNamespace: z.string().max(60).optional(),
                        publicSenderName: z.string().max(120).optional(),
                        publicBaseUrl: z.string().max(250).optional(),
                        hideVendorMetadata: z.boolean().optional(),
                    })
                    .optional(),
                push: z
                    .object({
                        enabled: z.boolean().optional(),
                        provider: z.enum(PUSH_PROVIDER_VALUES).optional(),
                        senderName: z.string().max(120).optional(),
                        iconUrl: z.string().max(250).optional(),
                        deepLinkBaseUrl: z.string().max(250).optional(),
                        mobileAppId: z.string().max(160).optional(),
                        topicPrefix: z.string().max(80).optional(),
                        notes: z.string().max(500).optional(),
                    })
                    .optional(),
            })
            .optional(),
        branding: z
            .object({
                productName: z.string().max(50).optional(),
                tagline: z.string().max(120).optional(),
                logoUrl: AssetUrlSchema.optional(),
                faviconUrl: AssetUrlSchema.optional(),
                ogImageUrl: AssetUrlSchema.optional(),
                dashboardTitle: z.string().max(100).optional(),
                reportFooter: z.string().max(160).optional(),
                primaryColor: HexColorSchema.optional(),
                secondaryColor: HexColorSchema.optional(),
                accentColor: HexColorSchema.optional(),
                accentHoverColor: HexColorSchema.optional(),
                accentBgColor: HexColorSchema.optional(),
                successColor: HexColorSchema.optional(),
                errorColor: HexColorSchema.optional(),
                supportEmail: z.string().email().max(100).optional(),
                fontFamily: z.string().max(120).optional(),
                fontCssImport: z.string().url().max(500).optional(),
                fontUrl: AssetUrlSchema.optional(),
                customCss: z.string().max(BRANDING_CUSTOM_CODE_LIMITS.customCssMaxChars).optional(),
                customJs: z.string().max(BRANDING_CUSTOM_CODE_LIMITS.customJsMaxChars).optional(),
                allowUnsafeCustomJs: z.boolean().optional(),
                customJsCspPolicy: z.string().max(300).optional(),
            })
            .optional(),
    })
    .passthrough();
