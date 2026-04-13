/**
 * Domain Control Service
 *
 * Builds a reusable, instance-level readiness summary for custom hostnames,
 * SSL activation, branded help-centre routing, and sending-domain rollout.
 *
 * Exports:
 *   buildDomainControlSummary  — original aggregate summary (unchanged, all callers safe)
 *   buildHostDnsRecords        — original DNS-record builder (unchanged)
 *   buildEmailDnsRecords       — original email DNS-record builder (unchanged)
 *
 *   DomainRoutingService       — NEW: routing-identity fields only (appHostname, appOrigin,
 *                                domainStatus, sslStatus, dnsTarget). Called at middleware
 *                                time before the app handler runs. Must be fast and stateless.
 *
 *   DomainBrandingService      — NEW: brand/support config fields only (docsUrl, helpCenterUrl,
 *                                supportPortalUrl, supportEmail, statusPageUrl,
 *                                incidentReportingUrl, onboardingUrl, sendingDomain,
 *                                emailAuthStatus, notes). Called inside handlers at render time.
 */

import {
    DOMAIN_CONTROL_STATUS,
    EMAIL_AUTH_STATUS,
    normalizeHostname,
    normalizeUrl,
    resolveDomainControl,
    toHttpsOrigin,
} from '@internal/cloudflare-wl-platform/domain';

const VENDOR_HOST_PATTERNS = Object.freeze([
    'clodo.dev',
    'workers.dev',
    'wetechfounders.workers.dev',
]);

function getUrlHostname(value = '') {
    const raw = String(value || '').trim();
    if (!raw) {
        return '';
    }

    try {
        return new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.toLowerCase();
    } catch {
        return normalizeHostname(raw);
    }
}

function isVendorHostname(hostname = '') {
    const normalized = normalizeHostname(hostname);
    if (!normalized) {
        return false;
    }
    return VENDOR_HOST_PATTERNS.some((pattern) => normalized === pattern || normalized.endsWith(`.${pattern}`));
}

function uniqByKey(items = [], keyBuilder = (item) => JSON.stringify(item)) {
    const seen = new Set();
    return items.filter((item) => {
        const key = keyBuilder(item);
        if (seen.has(key)) {
            return false;
        }
        seen.add(key);
        return true;
    });
}

/**
 * Resolve domain-control fields from a full config object, merging deprecated
 * `domainControl` with split `domainRouting` and `domainBranding` surfaces.
 * Split fields take precedence when present.
 *
 * @param {object} config
 * @returns {ReturnType<typeof resolveDomainControl>}
 */
export function resolveDomainControlFromConfig(config = {}) {
    const legacy = config?.domainControl || {};
    const routing = config?.domainRouting || {};
    const branding = config?.domainBranding || {};

    const resolved = resolveDomainControl({
        ...legacy,
        appHostname: routing.appHostname || legacy.appHostname,
        appOrigin: routing.appOrigin || legacy.appOrigin,
        domainStatus: routing.domainStatus || legacy.domainStatus,
        sslStatus: routing.sslStatus || legacy.sslStatus,
        dnsTarget: routing.dnsTarget || legacy.dnsTarget,
        docsUrl: branding.docsUrl || legacy.docsUrl,
        helpCenterUrl: branding.helpCenterUrl || legacy.helpCenterUrl,
        supportPortalUrl: branding.supportPortalUrl || legacy.supportPortalUrl,
        supportEmail: branding.supportEmail || legacy.supportEmail,
        statusPageUrl: branding.statusPageUrl || legacy.statusPageUrl,
        incidentReportingUrl: branding.incidentReportingUrl || legacy.incidentReportingUrl,
        onboardingUrl: branding.onboardingUrl || legacy.onboardingUrl,
        sendingDomain: branding.sendingDomain || legacy.sendingDomain,
        emailAuthStatus: branding.emailAuthStatus || legacy.emailAuthStatus,
        notes: branding.notes || legacy.notes,
    });

    const statusPageUrl =
        typeof resolved.statusPageUrl === 'string'
            ? resolved.statusPageUrl
            : normalizeUrl(branding.statusPageUrl || legacy.statusPageUrl || '');
    const incidentReportingUrl =
        typeof resolved.incidentReportingUrl === 'string'
            ? resolved.incidentReportingUrl
            : normalizeUrl(branding.incidentReportingUrl || legacy.incidentReportingUrl || '');
    const onboardingUrl =
        typeof resolved.onboardingUrl === 'string'
            ? resolved.onboardingUrl
            : normalizeUrl(branding.onboardingUrl || legacy.onboardingUrl || '');
    const notes =
        typeof resolved.notes === 'string'
            ? resolved.notes
            : String(branding.notes || legacy.notes || '').trim();

    return {
        ...resolved,
        statusPageUrl,
        incidentReportingUrl,
        onboardingUrl,
        notes,
    };
}

/**
 * Build synchronized domain-control config layers so callers can persist both
 * legacy and split-key shapes atomically.
 *
 * @param {object} domainControl
 * @returns {{ domainControl: object, domainRouting: object, domainBranding: object }}
 */
export function buildDomainControlConfigLayers(domainControl = {}) {
    const resolved = resolveDomainControl(domainControl);
    const statusPageUrl =
        typeof resolved.statusPageUrl === 'string'
            ? resolved.statusPageUrl
            : normalizeUrl(domainControl?.statusPageUrl || '');
    const incidentReportingUrl =
        typeof resolved.incidentReportingUrl === 'string'
            ? resolved.incidentReportingUrl
            : normalizeUrl(domainControl?.incidentReportingUrl || '');
    const onboardingUrl =
        typeof resolved.onboardingUrl === 'string'
            ? resolved.onboardingUrl
            : normalizeUrl(domainControl?.onboardingUrl || '');
    const notes =
        typeof resolved.notes === 'string'
            ? resolved.notes
            : String(domainControl?.notes || '').trim();

    return {
        domainControl: {
            ...resolved,
            statusPageUrl,
            incidentReportingUrl,
            onboardingUrl,
            notes,
        },
        domainRouting: {
            appHostname: resolved.appHostname,
            appOrigin: resolved.appOrigin,
            domainStatus: resolved.domainStatus,
            sslStatus: resolved.sslStatus,
            dnsTarget: resolved.dnsTarget,
        },
        domainBranding: {
            docsUrl: resolved.docsUrl,
            helpCenterUrl: resolved.helpCenterUrl,
            supportPortalUrl: resolved.supportPortalUrl,
            supportEmail: resolved.supportEmail,
            statusPageUrl,
            incidentReportingUrl,
            onboardingUrl,
            sendingDomain: resolved.sendingDomain,
            emailAuthStatus: resolved.emailAuthStatus,
            notes,
        },
    };
}

export function buildHostDnsRecords(domainControl, env = {}) {
    const resolved = resolveDomainControl(domainControl);
    const dnsTarget = normalizeHostname(
        resolved.dnsTarget || env.CUSTOM_HOSTNAME_TARGET || env.APP_URL || env.PUBLIC_URL || env.WORKER_URL
    );
    const records = [];

    if (resolved.appHostname && dnsTarget && resolved.appHostname !== dnsTarget) {
        records.push({
            type: 'CNAME',
            host: resolved.appHostname,
            target: dnsTarget,
            purpose: 'Route the branded application hostname to the edge/service target.',
        });
    }

    const helpHostname = getUrlHostname(
        resolved.helpCenterUrl || resolved.supportPortalUrl || resolved.docsUrl
    );
    if (helpHostname && dnsTarget && helpHostname !== resolved.appHostname && helpHostname !== dnsTarget) {
        records.push({
            type: 'CNAME',
            host: helpHostname,
            target: dnsTarget,
            purpose: 'Route the branded help/support surface through the same edge stack.',
        });
    }

    return uniqByKey(records, (record) => `${record.type}:${record.host}:${record.target}`);
}

export function buildEmailDnsRecords(domainControl) {
    const resolved = resolveDomainControl(domainControl);
    if (!resolved.sendingDomain) {
        return [];
    }

    return [
        {
            type: 'TXT',
            host: resolved.sendingDomain,
            target: 'v=spf1 include:YOUR_EMAIL_PROVIDER ~all',
            purpose: 'SPF placeholder for the branded sending domain.',
        },
        {
            type: 'CNAME',
            host: `s1._domainkey.${resolved.sendingDomain}`,
            target: 'provider-managed-dkim-1.example.net',
            purpose: 'DKIM selector 1 placeholder.',
        },
        {
            type: 'CNAME',
            host: `s2._domainkey.${resolved.sendingDomain}`,
            target: 'provider-managed-dkim-2.example.net',
            purpose: 'DKIM selector 2 placeholder.',
        },
        {
            type: 'TXT',
            host: `_dmarc.${resolved.sendingDomain}`,
            target: 'v=DMARC1; p=none; rua=mailto:dmarc@YOUR_DOMAIN',
            purpose: 'DMARC placeholder until full enforcement is configured.',
        },
    ];
}

export function buildDomainControlSummary(domainControl, env = {}) {
    const resolved = resolveDomainControl(domainControl);
    const appOrigin = resolved.appOrigin || toHttpsOrigin(resolved.appHostname);
    const helpUrl = resolved.helpCenterUrl || resolved.supportPortalUrl || resolved.docsUrl || '';
    const dnsRecords = buildHostDnsRecords(resolved, env);
    const emailDnsRecords = buildEmailDnsRecords(resolved);

    const vendorLeaks = [
        { field: 'appOrigin', value: appOrigin },
        { field: 'docsUrl', value: resolved.docsUrl },
        { field: 'helpCenterUrl', value: resolved.helpCenterUrl },
        { field: 'supportPortalUrl', value: resolved.supportPortalUrl },
        { field: 'statusPageUrl', value: resolved.statusPageUrl },
        { field: 'incidentReportingUrl', value: resolved.incidentReportingUrl },
        { field: 'onboardingUrl', value: resolved.onboardingUrl },
    ]
        .map(({ field, value }) => ({ field, value, hostname: getUrlHostname(value) }))
        .filter((entry) => entry.hostname && isVendorHostname(entry.hostname));

    const readiness = {
        appHostnameConfigured: Boolean(resolved.appHostname),
        appOriginConfigured: Boolean(appOrigin),
        domainReady: resolved.domainStatus === DOMAIN_CONTROL_STATUS.ACTIVE,
        sslReady: resolved.sslStatus === DOMAIN_CONTROL_STATUS.ACTIVE,
        helpCenterReady: Boolean(helpUrl),
        brandedEmailReady:
            Boolean(resolved.sendingDomain) && resolved.emailAuthStatus === EMAIL_AUTH_STATUS.ACTIVE,
        vendorLeakFree: vendorLeaks.length === 0,
    };

    const nextSteps = [];
    if (!resolved.appHostname) {
        nextSteps.push('Set the branded application hostname (for example app.clientbrand.com).');
    }
    if (resolved.appHostname && !dnsRecords.length) {
        nextSteps.push('Provide the DNS target/CNAME destination for the branded hostname.');
    }
    if (resolved.domainStatus !== DOMAIN_CONTROL_STATUS.ACTIVE) {
        nextSteps.push('Complete hostname DNS verification and mark the domain status active when traffic is ready.');
    }
    if (resolved.sslStatus !== DOMAIN_CONTROL_STATUS.ACTIVE) {
        nextSteps.push('Provision or verify automated SSL for the branded hostname.');
    }
    if (!helpUrl) {
        nextSteps.push('Set a branded docs/help-centre URL so support flows stay on the customer domain.');
    }
    if (resolved.sendingDomain && resolved.emailAuthStatus !== EMAIL_AUTH_STATUS.ACTIVE) {
        nextSteps.push('Publish SPF/DKIM/DMARC records for the branded sending domain and verify authentication.');
    }
    if (vendorLeaks.length > 0) {
        nextSteps.push('Remove remaining vendor-owned hostnames from public URLs before launch.');
    }

    return {
        domainControl: {
            ...resolved,
            appOrigin,
        },
        dnsRecords,
        emailDnsRecords,
        readiness,
        vendorLeaks,
        nextSteps,
    };
}

// ─── DomainRoutingService ─────────────────────────────────────────────────────
//
// Routing-identity fields: needed at middleware/request-resolution time, before
// the app handler runs. Must be fast and stateless — no async I/O.
//
// Fields: appHostname, appOrigin, domainStatus, sslStatus, dnsTarget

/**
 * Extract the routing-identity subset of a resolved domainControl config.
 *
 * @param {object} domainControl - Raw or resolved domainControl config object
 * @returns {{ appHostname: string, appOrigin: string, domainStatus: string, sslStatus: string, dnsTarget: string }}
 */
function extractRoutingIdentity(domainControl) {
    const resolved = resolveDomainControl(domainControl);
    return {
        appHostname: resolved.appHostname,
        appOrigin: resolved.appOrigin || toHttpsOrigin(resolved.appHostname),
        domainStatus: resolved.domainStatus,
        sslStatus: resolved.sslStatus,
        dnsTarget: resolved.dnsTarget,
    };
}

/**
 * Returns true when the tenant's custom hostname is actively routing requests
 * (domainStatus is 'active'). Safe to call at middleware resolution time.
 *
 * @param {object} domainControl
 * @returns {boolean}
 */
function isHostnameActive(domainControl) {
    const { domainStatus } = extractRoutingIdentity(domainControl);
    return domainStatus === DOMAIN_CONTROL_STATUS.ACTIVE;
}

/**
 * Returns true when the tenant's SSL is provisioned and active.
 * Safe to call at middleware resolution time.
 *
 * @param {object} domainControl
 * @returns {boolean}
 */
function isSslActive(domainControl) {
    const { sslStatus } = extractRoutingIdentity(domainControl);
    return sslStatus === DOMAIN_CONTROL_STATUS.ACTIVE;
}

/**
 * DomainRoutingService — routing-identity fields only.
 *
 * Use this at middleware time (before the app handler) to resolve the incoming
 * request's hostname against the tenant's custom-domain configuration.
 *
 * Deliberately excludes brand/support fields (docsUrl, helpCenterUrl, supportEmail,
 * sendingDomain, etc.) — those belong in DomainBrandingService.
 */
export const DomainRoutingService = Object.freeze({
    extractRoutingIdentity,
    isHostnameActive,
    isSslActive,
});

// ─── DomainBrandingService ────────────────────────────────────────────────────
//
// Brand/support config fields: needed at render time, inside handlers.
// Includes URLs, contact info, email auth, and operator notes.
//
// Fields: docsUrl, helpCenterUrl, supportPortalUrl, supportEmail, statusPageUrl,
//         incidentReportingUrl, onboardingUrl, sendingDomain, emailAuthStatus, notes

/**
 * Extract the brand/support-config subset of a resolved domainControl config.
 *
 * @param {object} domainControl - Raw or resolved domainControl config object
 * @returns {{
 *   docsUrl: string,
 *   helpCenterUrl: string,
 *   supportPortalUrl: string,
 *   supportEmail: string,
 *   statusPageUrl: string,
 *   incidentReportingUrl: string,
 *   onboardingUrl: string,
 *   sendingDomain: string,
 *   emailAuthStatus: string,
 *   notes: string,
 * }}
 */
function extractBrandingConfig(domainControl) {
    const resolved = resolveDomainControl(domainControl);
    return {
        docsUrl: resolved.docsUrl,
        helpCenterUrl: resolved.helpCenterUrl,
        supportPortalUrl: resolved.supportPortalUrl,
        supportEmail: resolved.supportEmail,
        statusPageUrl:
            typeof resolved.statusPageUrl === 'string'
                ? resolved.statusPageUrl
                : normalizeUrl(domainControl?.statusPageUrl || ''),
        incidentReportingUrl:
            typeof resolved.incidentReportingUrl === 'string'
                ? resolved.incidentReportingUrl
                : normalizeUrl(domainControl?.incidentReportingUrl || ''),
        onboardingUrl:
            typeof resolved.onboardingUrl === 'string'
                ? resolved.onboardingUrl
                : normalizeUrl(domainControl?.onboardingUrl || ''),
        sendingDomain: resolved.sendingDomain,
        emailAuthStatus: resolved.emailAuthStatus,
        notes: resolved.notes,
    };
}

/**
 * Returns true when branded email is ready — the sending domain is set and
 * email auth (SPF/DKIM/DMARC) is active.
 *
 * @param {object} domainControl
 * @returns {boolean}
 */
function isBrandedEmailReady(domainControl) {
    const { sendingDomain, emailAuthStatus } = extractBrandingConfig(domainControl);
    return Boolean(sendingDomain) && emailAuthStatus === EMAIL_AUTH_STATUS.ACTIVE;
}

/**
 * Returns an array of any vendor-owned hostnames still present in the brand/support
 * URL fields. An empty array means the config is vendor-leak-free for these fields.
 *
 * @param {object} domainControl
 * @returns {Array<{ field: string, value: string, hostname: string }>}
 */
function getBrandingVendorLeaks(domainControl) {
    const branding = extractBrandingConfig(domainControl);
    const fieldsToCheck = ['docsUrl', 'helpCenterUrl', 'supportPortalUrl', 'statusPageUrl', 'incidentReportingUrl', 'onboardingUrl'];
    return fieldsToCheck
        .map((field) => ({ field, value: branding[field], hostname: getUrlHostname(branding[field]) }))
        .filter((entry) => entry.hostname && isVendorHostname(entry.hostname));
}

/**
 * DomainBrandingService — brand/support config fields only.
 *
 * Use this inside handlers at render time to access branded URLs, contact info,
 * email sender configuration, and operator notes.
 *
 * Deliberately excludes routing-identity fields (appHostname, appOrigin,
 * domainStatus, sslStatus, dnsTarget) — those belong in DomainRoutingService.
 */
export const DomainBrandingService = Object.freeze({
    extractBrandingConfig,
    isBrandedEmailReady,
    getBrandingVendorLeaks,
});
