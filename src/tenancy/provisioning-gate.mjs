const DOC_SECTION_KEYS = Object.freeze([
    'onboarding',
    'branding_setup',
    'tenant_management',
    'api_integration',
]);

function pickFirstNonEmpty(...values) {
    for (const value of values) {
        if (typeof value === 'string' && value.trim()) {
            return value.trim();
        }
    }
    return '';
}

function toSafeHttpUrl(value) {
    const raw = String(value || '').trim();
    if (!raw) {
        return '';
    }

    try {
        const parsed = new URL(raw);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
            return parsed.toString();
        }
    } catch {
        return '';
    }

    return '';
}

function toSafeEmail(value) {
    const email = String(value || '').trim();
    if (!email) {
        return '';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return '';
    }
    return email;
}

export function resolveSupportExperienceLinks(config = {}, brand = null) {
    const domain = config?.domainRouting || config?.domainControl || {};

    const docsUrl = toSafeHttpUrl(pickFirstNonEmpty(brand?.docsUrl, domain.docsUrl));
    const helpCenterUrl = toSafeHttpUrl(
        pickFirstNonEmpty(
            brand?.helpCenterUrl,
            domain.helpCenterUrl,
            brand?.supportPortalUrl,
            domain.supportPortalUrl,
            docsUrl
        )
    );
    const supportPortalUrl = toSafeHttpUrl(
        pickFirstNonEmpty(brand?.supportPortalUrl, domain.supportPortalUrl)
    );
    const statusPageUrl = toSafeHttpUrl(pickFirstNonEmpty(domain.statusPageUrl));
    const incidentReportingUrl = toSafeHttpUrl(pickFirstNonEmpty(domain.incidentReportingUrl));
    const onboardingUrl = toSafeHttpUrl(pickFirstNonEmpty(domain.onboardingUrl));
    const supportEmail = toSafeEmail(pickFirstNonEmpty(brand?.supportEmail, domain.supportEmail));

    return {
        docsUrl,
        helpCenterUrl,
        supportPortalUrl,
        supportEmail,
        statusPageUrl,
        incidentReportingUrl,
        onboardingUrl,
    };
}

export function buildPartnerOnboardingChecklist(config = {}, context = {}) {
    const links = resolveSupportExperienceLinks(config, context.brand || null);
    const branding = config?.branding || {};
    const domain = config?.domainRouting || config?.domainControl || {};
    const tenantIsolation = config?.tenantIsolation || {};
    const embedOrigins = Array.isArray(config?.embed?.allowedEmbedOrigins)
        ? config.embed.allowedEmbedOrigins.filter((item) => typeof item === 'string' && item.trim())
        : [];

    const hasOpenApiSurface =
        Boolean(String(context.openapiServer || '').trim()) ||
        Boolean(String(context.apiDocsUrl || '').trim()) ||
        Boolean(String(context.openapiUrl || '').trim());
    const webhookCount = Number(context.webhookCount || 0);

    const sections = {
        onboarding: Boolean(links.onboardingUrl || links.docsUrl || links.helpCenterUrl),
        branding_setup: Boolean(
            String(context.brand?.productName || branding.productName || '').trim() &&
            (String(domain.appHostname || '').trim() ||
                String(branding.logoUrl || '').trim() ||
                String(branding.primaryColor || '').trim())
        ),
        tenant_management: Boolean(
            String(tenantIsolation.organizationId || '').trim() ||
            tenantIsolation.requireOrgScopedSessions === true ||
            tenantIsolation.enforceCrossTenantIsolation === true
        ),
        api_integration: Boolean(
            hasOpenApiSurface &&
            (embedOrigins.length > 0 || webhookCount > 0 || String(domain.appHostname || '').trim())
        ),
    };

    const missingSections = DOC_SECTION_KEYS.filter((key) => sections[key] !== true);

    return {
        sections,
        missingSections,
        ready: missingSections.length === 0,
    };
}

export function evaluateProductionCertificateGate(config = {}, context = {}) {
    const operations = config?.operations || {};
    const domain = config?.domainRouting || config?.domainControl || {};
    const checklist = context.checklist || buildPartnerOnboardingChecklist(config, context);
    const environment = String(
        context.environment || operations.environment || 'production'
    )
        .trim()
        .toLowerCase();
    const enforce =
        context.enforce !== undefined
            ? Boolean(context.enforce)
            : operations.requireProvisioningGate !== false;
    const enforceChecklist =
        context.enforceChecklist !== undefined
            ? Boolean(context.enforceChecklist)
            : operations.enforceProvisioningChecklist === true;

    const checks = [
        {
            id: 'environment',
            ok: environment === 'production',
            message:
                environment === 'production'
                    ? 'Tenant is in production mode.'
                    : 'Tenant is in sandbox mode. Promote to production before issuing production certificates.',
        },
        {
            id: 'hostname',
            ok: Boolean(String(domain.appHostname || '').trim()),
            message: String(domain.appHostname || '').trim()
                ? `Application hostname configured (${domain.appHostname}).`
                : 'Application hostname is required before issuing production certificates.',
        },
        {
            id: 'onboarding_checklist',
            ok: checklist.ready,
            message: checklist.ready
                ? 'Partner onboarding documentation checklist is complete.'
                : `Documentation checklist missing: ${checklist.missingSections.join(', ') || 'unknown'}.`,
        },
    ];

    const blockingChecks = checks.filter(
        (entry) => entry.id !== 'onboarding_checklist' || enforceChecklist
    );
    const firstBlockingFailure = blockingChecks.find((entry) => entry.ok !== true) || null;

    return {
        allowed: enforce ? !firstBlockingFailure : true,
        enforce,
        enforceChecklist,
        environment,
        checks,
        reason: firstBlockingFailure ? firstBlockingFailure.message : '',
        missingSections: checklist.missingSections || [],
        sections: checklist.sections || {},
    };
}

export function sanitizeIncidentVendorInfrastructure(text = '') {
    if (!text) {
        return '';
    }

    let sanitized = String(text);
    const replacements = [
        [/\b(?:[a-z0-9-]+\.)*workers\.dev\b/gi, '[partner-domain]'],
        [/\b(?:[a-z0-9-]+\.)*pages\.dev\b/gi, '[partner-domain]'],
        [/\bcloudflare\b/gi, 'edge provider'],
        [/\bwrangler\b/gi, 'deployment tooling'],
    ];

    for (const [pattern, value] of replacements) {
        sanitized = sanitized.replace(pattern, value);
    }

    return sanitized;
}

export const PARTNER_DOC_SECTION_KEYS = DOC_SECTION_KEYS;
