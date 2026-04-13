import { describe, it, expect } from 'vitest';
import {
    buildDomainAutomationRunbook,
    getLiveDomainAutomationSummary,
} from '../../src/tenancy/domain-automation-service.mjs';

describe('domain-automation-service', () => {
    it('reconciles active custom-hostname and sending-domain verification from live providers', async () => {
        const fetchImpl = async (url) => {
            const href = String(url);
            if (href.includes('/custom_hostnames')) {
                return new Response(
                    JSON.stringify({
                        result: [
                            {
                                hostname: 'app.clientbrand.com',
                                status: 'active',
                                ssl: { status: 'active' },
                            },
                        ],
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } }
                );
            }

            if (href.includes('api.resend.com/domains/')) {
                return new Response(
                    JSON.stringify({
                        domain: {
                            name: 'updates.clientbrand.com',
                            status: 'verified',
                            records: [
                                {
                                    type: 'TXT',
                                    name: 'updates.clientbrand.com',
                                    value: 'v=spf1 include:amazonses.com ~all',
                                },
                            ],
                        },
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } }
                );
            }

            return new Response(JSON.stringify({ error: 'unexpected url' }), {
                status: 404,
                headers: { 'Content-Type': 'application/json' },
            });
        };

        const summary = await getLiveDomainAutomationSummary(
            {
                appHostname: 'app.clientbrand.com',
                appOrigin: 'https://app.clientbrand.com',
                sendingDomain: 'updates.clientbrand.com',
                domainStatus: 'pending_dns',
                sslStatus: 'pending_dns',
                emailAuthStatus: 'pending_dns',
            },
            {
                CLOUDFLARE_API_TOKEN: 'cf_token',
                CLOUDFLARE_ZONE_ID: 'zone_123',
                EMAIL_PROVIDER: 'resend',
                RESEND_API_KEY: 're_token',
            },
            { fetchImpl }
        );

        expect(summary.domainControl.domainStatus).toBe('active');
        expect(summary.domainControl.sslStatus).toBe('active');
        expect(summary.domainControl.emailAuthStatus).toBe('active');
        expect(summary.automation.customHostname.hostnameFound).toBe(true);
        expect(summary.automation.emailAuth.provider).toBe('resend');
        expect(summary.emailDnsRecords.some((record) => record.type === 'TXT')).toBe(true);
        expect(Array.isArray(summary.runbook.actions)).toBe(true);
    });

    it('falls back to manual guidance when automation secrets are not configured', async () => {
        const summary = await getLiveDomainAutomationSummary({
            appHostname: 'app.clientbrand.com',
            sendingDomain: 'updates.clientbrand.com',
            domainStatus: 'pending_dns',
            sslStatus: 'pending_dns',
            emailAuthStatus: 'pending_dns',
        });

        expect(summary.automation.supported.cloudflare).toBe(false);
        expect(summary.automation.customHostname.mode).toBe('manual');
        expect(summary.automation.emailAuth.mode).toBe('manual');
        expect(summary.nextSteps.some((step) => step.includes('CLOUDFLARE_API_TOKEN'))).toBe(true);
        expect(summary.runbook.actions.some((action) => action.id === 'enable_cloudflare_live_reconciliation')).toBe(true);
    });

    it('maps Brevo live API responses to active email-auth status when authenticated', async () => {
        const fetchImpl = async (url) => {
            const href = String(url);
            if (href.includes('/custom_hostnames')) {
                return new Response(
                    JSON.stringify({ result: [] }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } }
                );
            }

            if (href === 'https://api.brevo.com/v3/senders/domains') {
                return new Response(
                    JSON.stringify({
                        domains: [
                            {
                                domain: 'updates.clientbrand.com',
                                authenticated: true,
                                records: [
                                    {
                                        type: 'TXT',
                                        name: 'updates.clientbrand.com',
                                        value: 'brevo-verification-token',
                                    },
                                ],
                            },
                        ],
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } }
                );
            }

            return new Response(JSON.stringify({ error: 'unexpected url' }), {
                status: 404,
                headers: { 'Content-Type': 'application/json' },
            });
        };

        const summary = await getLiveDomainAutomationSummary(
            {
                appHostname: 'app.clientbrand.com',
                sendingDomain: 'updates.clientbrand.com',
                domainStatus: 'pending_dns',
                sslStatus: 'pending_dns',
                emailAuthStatus: 'pending_dns',
            },
            {
                CLOUDFLARE_API_TOKEN: 'cf_token',
                CLOUDFLARE_ZONE_ID: 'zone_123',
                EMAIL_PROVIDER: 'brevo',
                BREVO_API_KEY: 'brevo-token',
            },
            { fetchImpl }
        );

        expect(summary.automation.emailAuth.provider).toBe('brevo');
        expect(summary.automation.emailAuth.mode).toBe('live');
        expect(summary.domainControl.emailAuthStatus).toBe('active');
    });

    it('auto-provisions a missing Cloudflare custom hostname when provisioning flag is enabled', async () => {
        const calls = [];
        const fetchImpl = async (url, init = {}) => {
            const href = String(url);
            const method = String(init?.method || 'GET').toUpperCase();
            calls.push({ href, method });

            if (method === 'GET' && href.includes('/custom_hostnames?hostname=')) {
                return new Response(JSON.stringify({ result: [] }), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' },
                });
            }

            if (method === 'POST' && href.endsWith('/custom_hostnames')) {
                return new Response(
                    JSON.stringify({
                        result: {
                            hostname: 'app.clientbrand.com',
                            status: 'pending_validation',
                            ssl: { status: 'pending_issuance' },
                            ownership_verification: {
                                type: 'TXT',
                                name: '_cf-custom-hostname.app.clientbrand.com',
                                value: 'verify-token',
                            },
                        },
                    }),
                    {
                        status: 200,
                        headers: { 'Content-Type': 'application/json' },
                    }
                );
            }

            if (href === 'https://api.brevo.com/v3/senders/domains') {
                return new Response(JSON.stringify({ domains: [] }), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' },
                });
            }

            return new Response(JSON.stringify({ error: 'unexpected url' }), {
                status: 404,
                headers: { 'Content-Type': 'application/json' },
            });
        };

        const summary = await getLiveDomainAutomationSummary(
            {
                appHostname: 'app.clientbrand.com',
                domainStatus: 'provisioning',
                sslStatus: 'provisioning',
                emailAuthStatus: 'unconfigured',
            },
            {
                CLOUDFLARE_API_TOKEN: 'cf_token',
                CLOUDFLARE_ZONE_ID: 'zone_123',
                DOMAIN_AUTOMATION_ENABLE_CLOUDFLARE_PROVISIONING: 'true',
                EMAIL_PROVIDER: 'brevo',
                BREVO_API_KEY: 'brevo-token',
            },
            { fetchImpl }
        );

        expect(calls.some((entry) => entry.method === 'POST' && entry.href.endsWith('/custom_hostnames'))).toBe(
            true
        );
        expect(summary.automation.customHostname.autoProvisioned).toBe(true);
        expect(summary.domainControl.domainStatus).toBe('pending_dns');
        expect(summary.domainControl.sslStatus).toBe('provisioning');
    });

    it('builds deterministic runbook actions for pending DNS and provider integration gaps', () => {
        const runbook = buildDomainAutomationRunbook({
            domainControl: {
                appHostname: 'app.clientbrand.com',
                sendingDomain: 'updates.clientbrand.com',
                domainStatus: 'pending_dns',
                sslStatus: 'provisioning',
                emailAuthStatus: 'pending_dns',
            },
            dnsRecords: [{ type: 'CNAME', host: 'app', target: 'target.example.com' }],
            emailDnsRecords: [{ type: 'TXT', host: 'updates', target: 'token' }],
            automation: {
                supported: { cloudflare: false, emailAuth: false },
                emailAuth: { provider: 'brevo' },
            },
        }, {
            generatedAt: '2026-04-13T00:00:00.000Z',
        });

        expect(runbook.version).toBe(1);
        expect(runbook.generatedAt).toBe('2026-04-13T00:00:00.000Z');
        expect(runbook.actions.some((item) => item.id === 'publish_app_hostname_dns_records')).toBe(true);
        expect(runbook.actions.some((item) => item.id === 'publish_sending_domain_dns_records')).toBe(true);
        expect(runbook.actions.some((item) => item.id === 'enable_email_provider_live_reconciliation')).toBe(true);
    });
});
