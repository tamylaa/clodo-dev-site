/**
 * Domain Automation Service
 *
 * Performs best-effort live reconciliation for custom hostname / SSL state and
 * branded sending-domain authentication using provider APIs when deployment
 * secrets are available.
 */

import {
    DOMAIN_CONTROL_STATUS,
    EMAIL_AUTH_STATUS,
    normalizeHostname,
    resolveDomainControl,
} from '@internal/cloudflare-wl-platform/domain';
import { buildDomainControlSummary } from './domain-control-service.mjs';

const RUNBOOK_VERSION = 1;

function pickFirstString(...values) {
    for (const value of values) {
        if (typeof value === 'string' && value.trim()) {
            return value.trim();
        }
    }
    return '';
}

function createStatusMessage(prefix, value) {
    return `${prefix}${value ? `: ${value}` : ''}`;
}

function pushRunbookAction(actions = [], action = {}) {
    if (!action?.id) {
        return;
    }
    actions.push({
        id: String(action.id),
        category: String(action.category || 'operations'),
        severity: String(action.severity || 'info'),
        status: String(action.status || 'pending'),
        title: String(action.title || ''),
        description: String(action.description || ''),
        metadata: action.metadata && typeof action.metadata === 'object' ? action.metadata : {},
    });
}

export function buildDomainAutomationRunbook(summary = {}, options = {}) {
    const domainControl = resolveDomainControl(summary?.domainControl || {});
    const automation = summary?.automation || {};
    const actions = [];

    if (domainControl.appHostname && !automation?.supported?.cloudflare) {
        pushRunbookAction(actions, {
            id: 'enable_cloudflare_live_reconciliation',
            category: 'integration',
            severity: 'info',
            status: 'pending',
            title: 'Enable Cloudflare live hostname checks',
            description:
                'Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ZONE_ID to automate hostname and SSL reconciliation.',
            metadata: {
                requiredSecrets: ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ZONE_ID'],
                hostname: domainControl.appHostname,
            },
        });
    }

    if (automation?.customHostname?.error) {
        pushRunbookAction(actions, {
            id: 'investigate_cloudflare_reconcile_error',
            category: 'operations',
            severity: 'warning',
            status: 'blocked',
            title: 'Investigate Cloudflare reconciliation failure',
            description: 'Cloudflare API reconciliation failed and requires operator review.',
            metadata: {
                error: String(automation.customHostname.error),
                hostname: domainControl.appHostname,
            },
        });
    }

    if (domainControl.domainStatus === DOMAIN_CONTROL_STATUS.PENDING_DNS) {
        pushRunbookAction(actions, {
            id: 'publish_app_hostname_dns_records',
            category: 'dns',
            severity: 'warning',
            status: 'pending',
            title: 'Publish app-hostname DNS verification records',
            description: 'Domain verification is waiting on DNS ownership records.',
            metadata: {
                hostname: domainControl.appHostname,
                records: summary?.dnsRecords || [],
            },
        });
    }

    if (domainControl.sslStatus === DOMAIN_CONTROL_STATUS.PROVISIONING) {
        pushRunbookAction(actions, {
            id: 'wait_for_ssl_provisioning',
            category: 'tls',
            severity: 'info',
            status: 'in_progress',
            title: 'Wait for SSL certificate provisioning',
            description: 'TLS certificate issuance is in progress for the branded hostname.',
            metadata: {
                hostname: domainControl.appHostname,
            },
        });
    }

    if (domainControl.sslStatus === DOMAIN_CONTROL_STATUS.ERROR) {
        pushRunbookAction(actions, {
            id: 'recover_ssl_provisioning',
            category: 'tls',
            severity: 'critical',
            status: 'blocked',
            title: 'Recover SSL provisioning failure',
            description: 'TLS provisioning failed and requires certificate/DNS remediation.',
            metadata: {
                hostname: domainControl.appHostname,
            },
        });
    }

    if (domainControl.sendingDomain && !automation?.supported?.emailAuth) {
        pushRunbookAction(actions, {
            id: 'enable_email_provider_live_reconciliation',
            category: 'integration',
            severity: 'info',
            status: 'pending',
            title: 'Enable live email-domain reconciliation',
            description:
                'Set the provider API key secret for automated sending-domain verification checks.',
            metadata: {
                provider: String(automation?.emailAuth?.provider || ''),
                sendingDomain: domainControl.sendingDomain,
            },
        });
    }

    if (automation?.emailAuth?.error) {
        pushRunbookAction(actions, {
            id: 'investigate_email_domain_reconcile_error',
            category: 'operations',
            severity: 'warning',
            status: 'blocked',
            title: 'Investigate email-domain reconciliation failure',
            description: 'Provider API reconciliation failed and needs operator review.',
            metadata: {
                provider: String(automation?.emailAuth?.provider || ''),
                error: String(automation.emailAuth.error),
                sendingDomain: domainControl.sendingDomain,
            },
        });
    }

    if (domainControl.emailAuthStatus === EMAIL_AUTH_STATUS.PENDING_DNS) {
        pushRunbookAction(actions, {
            id: 'publish_sending_domain_dns_records',
            category: 'dns',
            severity: 'warning',
            status: 'pending',
            title: 'Publish sending-domain verification records',
            description: 'Email authentication is waiting for DNS verification records.',
            metadata: {
                sendingDomain: domainControl.sendingDomain,
                provider: String(automation?.emailAuth?.provider || ''),
                records: summary?.emailDnsRecords || [],
            },
        });
    }

    if (domainControl.emailAuthStatus === EMAIL_AUTH_STATUS.VERIFYING) {
        pushRunbookAction(actions, {
            id: 'wait_for_email_domain_verification',
            category: 'email',
            severity: 'info',
            status: 'in_progress',
            title: 'Wait for email-domain verification',
            description: 'Provider verification is in progress for the sending domain.',
            metadata: {
                provider: String(automation?.emailAuth?.provider || ''),
                sendingDomain: domainControl.sendingDomain,
            },
        });
    }

    if (domainControl.emailAuthStatus === EMAIL_AUTH_STATUS.ERROR) {
        pushRunbookAction(actions, {
            id: 'recover_email_domain_verification',
            category: 'email',
            severity: 'critical',
            status: 'blocked',
            title: 'Recover email-domain verification failure',
            description: 'Email authentication failed and requires DNS/provider remediation.',
            metadata: {
                provider: String(automation?.emailAuth?.provider || ''),
                sendingDomain: domainControl.sendingDomain,
            },
        });
    }

    return {
        version: RUNBOOK_VERSION,
        generatedAt: String(
            options.generatedAt ||
            summary?.automation?.checkedAt ||
            summary?.checkedAt ||
            new Date().toISOString()
        ),
        actions,
    };
}

function uniqueRecords(primary = [], secondary = []) {
    const seen = new Set();
    return [...primary, ...secondary].filter((record) => {
        const key = JSON.stringify([
            record?.type || '',
            record?.host || '',
            record?.target || '',
            record?.purpose || '',
        ]);
        if (seen.has(key)) {
            return false;
        }
        seen.add(key);
        return true;
    });
}

function normalizeCloudflareDomainStatus(value = '') {
    const status = String(value || '').trim().toLowerCase();
    if (!status) {
        return DOMAIN_CONTROL_STATUS.UNCONFIGURED;
    }
    if (['active', 'active_redeploying', 'moved'].includes(status)) {
        return DOMAIN_CONTROL_STATUS.ACTIVE;
    }
    if (
        [
            'pending',
            'pending_validation',
            'pending_ownership_verification',
            'pending_deployment',
            'initializing',
        ].includes(status)
    ) {
        return DOMAIN_CONTROL_STATUS.PENDING_DNS;
    }
    if (['pending_issuance', 'pending_certificate', 'ssl_pending', 'provisioning'].includes(status)) {
        return DOMAIN_CONTROL_STATUS.PROVISIONING;
    }
    if (status.includes('fail') || status.includes('error') || status.includes('timed_out')) {
        return DOMAIN_CONTROL_STATUS.ERROR;
    }
    return DOMAIN_CONTROL_STATUS.PROVISIONING;
}

function normalizeCloudflareSslStatus(value = '') {
    const status = String(value || '').trim().toLowerCase();
    if (!status) {
        return DOMAIN_CONTROL_STATUS.UNCONFIGURED;
    }
    if (['active', 'active_redeploying'].includes(status)) {
        return DOMAIN_CONTROL_STATUS.ACTIVE;
    }
    if (
        ['pending_validation', 'validation_timed_out', 'pending_ownership_verification'].includes(status)
    ) {
        return DOMAIN_CONTROL_STATUS.PENDING_DNS;
    }
    if (['pending_issuance', 'initializing', 'provisioning'].includes(status)) {
        return DOMAIN_CONTROL_STATUS.PROVISIONING;
    }
    if (status.includes('fail') || status.includes('error') || status.includes('delet')) {
        return DOMAIN_CONTROL_STATUS.ERROR;
    }
    return DOMAIN_CONTROL_STATUS.PROVISIONING;
}

function normalizeEmailAuthStatus(value = '') {
    const status = String(value || '').trim().toLowerCase();
    if (!status) {
        return EMAIL_AUTH_STATUS.UNCONFIGURED;
    }
    if (['active', 'verified', 'authenticated', 'valid', 'success'].includes(status)) {
        return EMAIL_AUTH_STATUS.ACTIVE;
    }
    if (['pending_dns', 'pending', 'unverified', 'not_started', 'draft'].includes(status)) {
        return EMAIL_AUTH_STATUS.PENDING_DNS;
    }
    if (['verifying', 'processing', 'in_progress', 'queued'].includes(status)) {
        return EMAIL_AUTH_STATUS.VERIFYING;
    }
    if (status.includes('fail') || status.includes('error') || status.includes('invalid')) {
        return EMAIL_AUTH_STATUS.ERROR;
    }
    return EMAIL_AUTH_STATUS.VERIFYING;
}

async function fetchJson(url, init = {}, fetchImpl = globalThis.fetch) {
    if (typeof fetchImpl !== 'function') {
        throw new Error('fetch is not available in the current runtime');
    }

    const response = await fetchImpl(url, init);
    const text = await response.text().catch(() => '');
    let data = {};
    if (text) {
        try {
            data = JSON.parse(text);
        } catch {
            data = { raw: text };
        }
    }

    if (!response.ok) {
        const message =
            data?.errors?.[0]?.message || data?.error || data?.message || response.statusText || `HTTP ${response.status}`;
        throw new Error(String(message));
    }

    return data;
}

function normalizeDnsRecord(record, purpose = 'Publish this verification record in DNS.') {
    if (!record) {
        return null;
    }

    const type = String(record.type || record.record_type || record.kind || '').trim().toUpperCase();
    const host = normalizeHostname(
        record.host || record.name || record.hostname || record.record || record.subdomain || ''
    );
    const target = String(
        record.target || record.value || record.content || record.data || record.record_value || ''
    ).trim();
    const status = String(record.status || record.validation || record.valid || '').trim();

    if (!type || (!host && !target)) {
        return null;
    }

    return {
        type,
        host,
        target,
        status,
        purpose: String(record.purpose || purpose).trim() || purpose,
    };
}

function collectDnsRecords(records = [], purpose) {
    if (!Array.isArray(records)) {
        return [];
    }
    return records.map((record) => normalizeDnsRecord(record, purpose)).filter(Boolean);
}

function getCloudflareConfig(env = {}) {
    const token = pickFirstString(
        env.CLOUDFLARE_API_TOKEN,
        env.CF_API_TOKEN,
        env.CLOUDFLARE_ZONE_API_TOKEN
    );
    const zoneId = pickFirstString(env.CLOUDFLARE_ZONE_ID, env.CUSTOM_HOSTNAME_ZONE_ID, env.CF_ZONE_ID);
    return {
        token,
        zoneId,
        enabled: Boolean(token && zoneId),
    };
}

function isTruthy(value) {
    const normalized = String(value || '').trim().toLowerCase();
    return normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on';
}

async function provisionCloudflareCustomHostname(resolved, providerConfig, options = {}) {
    const data = await fetchJson(
        `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(providerConfig.zoneId)}/custom_hostnames`,
        {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${providerConfig.token}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                hostname: resolved.appHostname,
                ssl: {
                    method: 'txt',
                    type: 'dv',
                    settings: { min_tls_version: '1.2' },
                },
            }),
        },
        options.fetchImpl
    );

    return Array.isArray(data?.result) ? data.result[0] : data?.result || null;
}

function getEmailProviderConfig(env = {}, options = {}) {
    const provider = String(
        env.EMAIL_PROVIDER || env.DEFAULT_EMAIL_PROVIDER || options.emailProvider || 'brevo'
    )
        .trim()
        .toLowerCase();

    const apiKey =
        provider === 'sendgrid'
            ? pickFirstString(env.SENDGRID_API_KEY, env.EMAIL_API_KEY)
            : provider === 'mailgun'
                ? pickFirstString(env.MAILGUN_API_KEY, env.EMAIL_API_KEY)
                : provider === 'resend'
                    ? pickFirstString(env.RESEND_API_KEY, env.EMAIL_API_KEY)
                    : pickFirstString(env.BREVO_API_KEY, env.EMAIL_API_KEY);

    return {
        provider,
        apiKey,
        mailgunDomain: pickFirstString(env.MAILGUN_DOMAIN, options.mailgunDomain),
        enabled: Boolean(apiKey),
    };
}

function itemMatchesSendingDomain(item, sendingDomain) {
    const target = normalizeHostname(sendingDomain);
    if (!target || !item || typeof item !== 'object') {
        return false;
    }

    const directCandidates = [
        item.domain,
        item.name,
        item.hostname,
        item.host,
        item.sending_domain,
    ]
        .map((value) => normalizeHostname(value))
        .filter(Boolean);

    if (directCandidates.includes(target)) {
        return true;
    }

    const subdomain = normalizeHostname(item.subdomain);
    const domain = normalizeHostname(item.domain);
    if (subdomain && domain && `${subdomain}.${domain}` === target) {
        return true;
    }

    return directCandidates.some((value) => target.endsWith(`.${value}`));
}

async function probeCloudflareCustomHostname(domainControl, env = {}, options = {}) {
    const resolved = resolveDomainControl(domainControl);
    const providerConfig = getCloudflareConfig(env);
    const checkedAt = new Date().toISOString();

    if (!resolved.appHostname) {
        return {
            provider: 'cloudflare',
            checkedAt,
            mode: providerConfig.enabled ? 'live' : 'manual',
            supported: providerConfig.enabled,
            ok: true,
            message: 'No branded application hostname is configured yet.',
            domainStatus: DOMAIN_CONTROL_STATUS.UNCONFIGURED,
            sslStatus: DOMAIN_CONTROL_STATUS.UNCONFIGURED,
            dnsRecords: [],
        };
    }

    if (!providerConfig.enabled) {
        return {
            provider: 'cloudflare',
            checkedAt,
            mode: 'manual',
            supported: false,
            ok: false,
            hostname: resolved.appHostname,
            domainStatus: resolved.domainStatus,
            sslStatus: resolved.sslStatus,
            dnsRecords: [],
            message:
                'Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ZONE_ID to enable live custom-hostname and SSL reconciliation.',
        };
    }

    try {
        const data = await fetchJson(
            `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(providerConfig.zoneId)}/custom_hostnames?hostname=${encodeURIComponent(resolved.appHostname)}`,
            {
                method: 'GET',
                headers: {
                    Authorization: `Bearer ${providerConfig.token}`,
                    'Content-Type': 'application/json',
                },
            },
            options.fetchImpl
        );

        const result = Array.isArray(data?.result) ? data.result[0] : null;
        if (!result) {
            const autoProvisionEnabled =
                options.enableCloudflareProvisioning === true ||
                isTruthy(
                    env.DOMAIN_AUTOMATION_ENABLE_CLOUDFLARE_PROVISIONING ||
                    env.CLOUDFLARE_AUTO_PROVISION_CUSTOM_HOSTNAME
                );

            if (autoProvisionEnabled) {
                try {
                    const provisioned = await provisionCloudflareCustomHostname(
                        resolved,
                        providerConfig,
                        options
                    );
                    const provisionedDnsRecords = collectDnsRecords(
                        [
                            provisioned?.ownership_verification_http,
                            provisioned?.ownership_verification,
                            ...(Array.isArray(provisioned?.verification_errors)
                                ? provisioned.verification_errors
                                : []),
                        ],
                        'Publish the Cloudflare ownership verification record for this hostname.'
                    );

                    return {
                        provider: 'cloudflare',
                        checkedAt,
                        mode: 'live',
                        supported: true,
                        ok: true,
                        hostname: resolved.appHostname,
                        hostnameFound: true,
                        autoProvisioned: true,
                        domainStatus: normalizeCloudflareDomainStatus(
                            provisioned?.status || 'pending_validation'
                        ),
                        sslStatus: normalizeCloudflareSslStatus(
                            provisioned?.ssl?.status || provisioned?.ssl_status || 'pending_issuance'
                        ),
                        dnsRecords: provisionedDnsRecords,
                        message:
                            'Cloudflare custom hostname provisioning started; waiting for DNS ownership and certificate issuance.',
                    };
                } catch (provisionError) {
                    return {
                        provider: 'cloudflare',
                        checkedAt,
                        mode: 'live',
                        supported: true,
                        ok: false,
                        hostname: resolved.appHostname,
                        hostnameFound: false,
                        autoProvisioned: false,
                        domainStatus: DOMAIN_CONTROL_STATUS.PROVISIONING,
                        sslStatus: DOMAIN_CONTROL_STATUS.PROVISIONING,
                        dnsRecords: [],
                        error: String(provisionError?.message || provisionError),
                        message: createStatusMessage(
                            'Cloudflare auto-provisioning failed',
                            provisionError?.message
                        ),
                    };
                }
            }

            return {
                provider: 'cloudflare',
                checkedAt,
                mode: 'live',
                supported: true,
                ok: true,
                hostname: resolved.appHostname,
                hostnameFound: false,
                domainStatus: DOMAIN_CONTROL_STATUS.PENDING_DNS,
                sslStatus: DOMAIN_CONTROL_STATUS.PENDING_DNS,
                dnsRecords: [],
                message: 'No Cloudflare custom-hostname record was found yet for this hostname.',
            };
        }

        const verificationRecords = collectDnsRecords(
            [result.ownership_verification_http, result.ownership_verification],
            'Publish the Cloudflare ownership verification record if the hostname is still pending validation.'
        );
        const sslStatus = normalizeCloudflareSslStatus(result?.ssl?.status || result?.ssl_status || result?.status);
        const domainStatus = normalizeCloudflareDomainStatus(result?.status);
        const validationErrors = Array.isArray(result?.ssl?.validation_errors)
            ? result.ssl.validation_errors.map((item) => String(item || '')).filter(Boolean)
            : [];

        return {
            provider: 'cloudflare',
            checkedAt,
            mode: 'live',
            supported: true,
            ok: true,
            hostname: resolved.appHostname,
            hostnameFound: true,
            rawStatus: String(result?.status || ''),
            rawSslStatus: String(result?.ssl?.status || result?.ssl_status || ''),
            domainStatus,
            sslStatus,
            dnsRecords: verificationRecords,
            validationErrors,
            message:
                domainStatus === DOMAIN_CONTROL_STATUS.ACTIVE && sslStatus === DOMAIN_CONTROL_STATUS.ACTIVE
                    ? 'Cloudflare reports the custom hostname and certificate as active.'
                    : 'Cloudflare reports the hostname as still onboarding or validating.',
        };
    } catch (error) {
        return {
            provider: 'cloudflare',
            checkedAt,
            mode: 'live',
            supported: true,
            ok: false,
            hostname: resolved.appHostname,
            domainStatus: resolved.domainStatus,
            sslStatus: resolved.sslStatus,
            dnsRecords: [],
            error: String(error?.message || error),
            message: createStatusMessage('Cloudflare reconciliation failed', error?.message),
        };
    }
}

async function probeResendDomain(resolved, providerConfig, options = {}) {
    const data = await fetchJson(
        `https://api.resend.com/domains/${encodeURIComponent(resolved.sendingDomain)}`,
        {
            method: 'GET',
            headers: {
                Authorization: `Bearer ${providerConfig.apiKey}`,
                'Content-Type': 'application/json',
            },
        },
        options.fetchImpl
    );

    const result = data?.domain || data?.result || data?.data || data;
    const dnsRecords = collectDnsRecords(
        result?.records || result?.dns_records || [],
        'Publish this Resend verification record on the branded sending domain.'
    );
    const emailAuthStatus = normalizeEmailAuthStatus(result?.status || result?.state || result?.verification_status);
    return {
        rawStatus: String(result?.status || result?.state || ''),
        emailAuthStatus,
        dnsRecords,
        message:
            emailAuthStatus === EMAIL_AUTH_STATUS.ACTIVE
                ? 'Resend reports the sending domain as verified.'
                : 'Resend still expects DNS verification for the sending domain.',
    };
}

async function probeSendGridDomain(resolved, providerConfig, options = {}) {
    const data = await fetchJson(
        'https://api.sendgrid.com/v3/whitelabel/domains',
        {
            method: 'GET',
            headers: {
                Authorization: `Bearer ${providerConfig.apiKey}`,
                'Content-Type': 'application/json',
            },
        },
        options.fetchImpl
    );

    const domains = Array.isArray(data) ? data : Array.isArray(data?.result) ? data.result : [];
    const match = domains.find((item) => itemMatchesSendingDomain(item, resolved.sendingDomain));
    const dnsRecords = collectDnsRecords(
        Object.values(match?.dns || {}).filter(Boolean),
        'Publish this SendGrid domain authentication record.'
    );
    const emailAuthStatus = match
        ? match.valid === true
            ? EMAIL_AUTH_STATUS.ACTIVE
            : dnsRecords.length
                ? EMAIL_AUTH_STATUS.PENDING_DNS
                : normalizeEmailAuthStatus(match?.status)
        : EMAIL_AUTH_STATUS.PENDING_DNS;

    return {
        rawStatus: match ? String(match?.status || '') : 'not_found',
        emailAuthStatus,
        dnsRecords,
        message: match
            ? emailAuthStatus === EMAIL_AUTH_STATUS.ACTIVE
                ? 'SendGrid reports the sending domain as authenticated.'
                : 'SendGrid still expects DNS verification for the sending domain.'
            : 'No matching SendGrid authenticated domain was found yet.',
    };
}

async function probeMailgunDomain(resolved, providerConfig, options = {}) {
    const domain = providerConfig.mailgunDomain || resolved.sendingDomain;
    const data = await fetchJson(
        `https://api.mailgun.net/v4/domains/${encodeURIComponent(domain)}/verify`,
        {
            method: 'GET',
            headers: {
                Authorization: `Basic ${btoa(`api:${providerConfig.apiKey}`)}`,
            },
        },
        options.fetchImpl
    );

    const dnsRecords = collectDnsRecords(
        [
            ...(Array.isArray(data?.sending_dns_records) ? data.sending_dns_records : []),
            ...(Array.isArray(data?.receiving_dns_records) ? data.receiving_dns_records : []),
        ],
        'Publish this Mailgun DNS verification record.'
    );
    const emailAuthStatus = normalizeEmailAuthStatus(
        data?.state || data?.status || data?.domain?.state || data?.domain?.status
    );

    return {
        rawStatus: String(data?.state || data?.status || data?.domain?.state || ''),
        emailAuthStatus,
        dnsRecords,
        message:
            emailAuthStatus === EMAIL_AUTH_STATUS.ACTIVE
                ? 'Mailgun reports the sending domain as verified.'
                : 'Mailgun still expects DNS verification for the sending domain.',
    };
}

async function probeBrevoDomain(_resolved, _providerConfig, _options = {}) {
    const resolved = resolveDomainControl(_resolved);
    const providerConfig = _providerConfig || {};
    const fetchImpl = _options.fetchImpl;
    const headers = {
        'api-key': providerConfig.apiKey,
        Accept: 'application/json',
    };

    const listData = await fetchJson(
        'https://api.brevo.com/v3/senders/domains',
        {
            method: 'GET',
            headers,
        },
        fetchImpl
    );

    const domains = Array.isArray(listData?.domains)
        ? listData.domains
        : Array.isArray(listData)
            ? listData
            : [];
    let match = domains.find((item) => itemMatchesSendingDomain(item, resolved.sendingDomain));

    if (!match) {
        try {
            const singleDomain = await fetchJson(
                `https://api.brevo.com/v3/senders/domains/${encodeURIComponent(resolved.sendingDomain)}`,
                {
                    method: 'GET',
                    headers,
                },
                fetchImpl
            );
            const candidate = singleDomain?.domain || singleDomain?.result || singleDomain;
            if (candidate && typeof candidate === 'object') {
                match = candidate;
            }
        } catch {
            // Keep list-based fallback only.
        }
    }

    const dnsRecords = collectDnsRecords(
        [
            ...(Array.isArray(match?.records) ? match.records : []),
            ...(Array.isArray(match?.dnsRecords) ? match.dnsRecords : []),
            match?.dkim_record,
            match?.spf_record,
            match?.tracking_record,
            match?.dmarc_record,
        ].filter(Boolean),
        'Publish this Brevo sending-domain verification record.'
    );

    const rawStatus = String(
        match?.status || match?.state || match?.verification_status || match?.authenticated || ''
    );
    let emailAuthStatus = normalizeEmailAuthStatus(rawStatus);

    if (match?.authenticated === true || match?.verified === true) {
        emailAuthStatus = EMAIL_AUTH_STATUS.ACTIVE;
    } else if (!match) {
        emailAuthStatus = EMAIL_AUTH_STATUS.PENDING_DNS;
    } else if (dnsRecords.length > 0 && emailAuthStatus === EMAIL_AUTH_STATUS.UNCONFIGURED) {
        emailAuthStatus = EMAIL_AUTH_STATUS.PENDING_DNS;
    }

    return {
        rawStatus: rawStatus || (match ? 'pending' : 'not_found'),
        emailAuthStatus,
        dnsRecords,
        manualOnly: false,
        message: match
            ? emailAuthStatus === EMAIL_AUTH_STATUS.ACTIVE
                ? 'Brevo reports the sending domain as authenticated.'
                : 'Brevo still expects DNS verification for the sending domain.'
            : 'No matching Brevo sending domain was found yet.',
    };
}

async function probeEmailAuthDomain(domainControl, env = {}, options = {}) {
    const resolved = resolveDomainControl(domainControl);
    const providerConfig = getEmailProviderConfig(env, options);
    const checkedAt = new Date().toISOString();

    if (!resolved.sendingDomain) {
        return {
            provider: providerConfig.provider,
            checkedAt,
            mode: providerConfig.enabled ? 'live' : 'manual',
            supported: providerConfig.enabled,
            ok: true,
            emailAuthStatus: EMAIL_AUTH_STATUS.UNCONFIGURED,
            dnsRecords: [],
            message: 'No branded sending domain is configured yet.',
        };
    }

    if (!providerConfig.enabled) {
        return {
            provider: providerConfig.provider,
            checkedAt,
            mode: 'manual',
            supported: false,
            ok: false,
            sendingDomain: resolved.sendingDomain,
            emailAuthStatus: resolved.emailAuthStatus,
            dnsRecords: [],
            message: 'Set the provider API key secret to enable live sending-domain reconciliation.',
        };
    }

    try {
        let details;
        switch (providerConfig.provider) {
            case 'resend':
                details = await probeResendDomain(resolved, providerConfig, options);
                break;
            case 'sendgrid':
                details = await probeSendGridDomain(resolved, providerConfig, options);
                break;
            case 'mailgun':
                details = await probeMailgunDomain(resolved, providerConfig, options);
                break;
            case 'brevo':
            default:
                details = await probeBrevoDomain(resolved, providerConfig, options);
                break;
        }

        return {
            provider: providerConfig.provider,
            checkedAt,
            mode: details.manualOnly ? 'manual' : 'live',
            supported: !details.manualOnly,
            ok: true,
            sendingDomain: resolved.sendingDomain,
            ...details,
        };
    } catch (error) {
        return {
            provider: providerConfig.provider,
            checkedAt,
            mode: 'live',
            supported: true,
            ok: false,
            sendingDomain: resolved.sendingDomain,
            emailAuthStatus: resolved.emailAuthStatus,
            dnsRecords: [],
            error: String(error?.message || error),
            message: createStatusMessage('Email-domain reconciliation failed', error?.message),
        };
    }
}

export async function getLiveDomainAutomationSummary(domainControl, env = {}, options = {}) {
    const baseSummary = buildDomainControlSummary(domainControl, env);
    const resolved = resolveDomainControl(baseSummary.domainControl || domainControl || {});

    const [customHostname, emailAuth] = await Promise.all([
        probeCloudflareCustomHostname(resolved, env, options),
        probeEmailAuthDomain(resolved, env, options),
    ]);

    const observedDomainStatus =
        customHostname.supported && customHostname.ok && customHostname.domainStatus
            ? customHostname.domainStatus
            : resolved.domainStatus;
    const observedSslStatus =
        customHostname.supported && customHostname.ok && customHostname.sslStatus
            ? customHostname.sslStatus
            : resolved.sslStatus;
    const observedEmailAuthStatus =
        emailAuth.ok && emailAuth.emailAuthStatus && emailAuth.emailAuthStatus !== EMAIL_AUTH_STATUS.UNCONFIGURED
            ? emailAuth.emailAuthStatus
            : resolved.emailAuthStatus;

    const refreshedDomainControl = resolveDomainControl({
        ...resolved,
        domainStatus: observedDomainStatus,
        sslStatus: observedSslStatus,
        emailAuthStatus: observedEmailAuthStatus,
    });

    const refreshedSummary = buildDomainControlSummary(refreshedDomainControl, env);
    const extraNextSteps = [];

    if (!customHostname.supported && refreshedDomainControl.appHostname) {
        extraNextSteps.push(
            'Add CLOUDFLARE_API_TOKEN and CLOUDFLARE_ZONE_ID secrets to enable live custom-hostname and certificate reconciliation.'
        );
    }
    if (!emailAuth.supported && refreshedDomainControl.sendingDomain) {
        extraNextSteps.push(
            `Live ${emailAuth.provider} sending-domain reconciliation is not available yet; confirm verification in the provider dashboard after DNS is published.`
        );
    }
    if (customHostname.error) {
        extraNextSteps.push(`Cloudflare reconciliation error: ${customHostname.error}`);
    }
    if (emailAuth.error) {
        extraNextSteps.push(`Email-domain reconciliation error: ${emailAuth.error}`);
    }

    const checkedAt = new Date().toISOString();
    const automationSummary = {
        checkedAt,
        supported: {
            cloudflare: Boolean(customHostname.supported),
            emailAuth: Boolean(emailAuth.supported),
        },
        customHostname,
        emailAuth,
    };

    const runbook = buildDomainAutomationRunbook({
        ...refreshedSummary,
        automation: automationSummary,
    });

    return {
        ...refreshedSummary,
        emailDnsRecords: uniqueRecords(emailAuth.dnsRecords || [], refreshedSummary.emailDnsRecords || []),
        dnsRecords: uniqueRecords(customHostname.dnsRecords || [], refreshedSummary.dnsRecords || []),
        nextSteps: [...refreshedSummary.nextSteps, ...extraNextSteps].filter(Boolean),
        runbook,
        nextStepPayloads: runbook.actions,
        automation: automationSummary,
    };
}

export default {
    buildDomainAutomationRunbook,
    getLiveDomainAutomationSummary,
};
