import { describe, it, expect } from 'vitest';
import {
    buildDomainControlConfigLayers,
    buildDomainControlSummary,
    buildHostDnsRecords,
    buildEmailDnsRecords,
    DomainRoutingService,
    DomainBrandingService,
    resolveDomainControlFromConfig,
} from '../../src/tenancy/domain-control-service.mjs';
import { mergeWithDefaults } from '../../src/config/customer-config.schema.mjs';

describe('domain-control-service', () => {
    it('builds host DNS records for branded app and help-centre hosts', () => {
        const records = buildHostDnsRecords(
            {
                appHostname: 'app.clientbrand.com',
                helpCenterUrl: 'https://help.clientbrand.com',
            },
            { CUSTOM_HOSTNAME_TARGET: 'visibility-analytics.example.workers.dev' }
        );

        expect(records).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ type: 'CNAME', host: 'app.clientbrand.com' }),
                expect.objectContaining({ type: 'CNAME', host: 'help.clientbrand.com' }),
            ])
        );
    });

    it('builds placeholder SPF/DKIM/DMARC records for a sending domain', () => {
        const records = buildEmailDnsRecords({ sendingDomain: 'updates.clientbrand.com' });
        expect(records).toHaveLength(4);
        expect(records.some((record) => record.host === '_dmarc.updates.clientbrand.com')).toBe(true);
    });

    it('summarizes readiness and vendor-host leakage', () => {
        const summary = buildDomainControlSummary(
            {
                appHostname: 'app.clientbrand.com',
                appOrigin: 'https://app.clientbrand.com',
                docsUrl: 'https://docs.clodo.dev',
                sendingDomain: 'updates.clientbrand.com',
                domainStatus: 'active',
                sslStatus: 'active',
                emailAuthStatus: 'pending_dns',
            },
            { CUSTOM_HOSTNAME_TARGET: 'visibility-analytics.example.workers.dev' }
        );

        expect(summary.readiness.domainReady).toBe(true);
        expect(summary.readiness.sslReady).toBe(true);
        expect(summary.readiness.brandedEmailReady).toBe(false);
        expect(summary.readiness.vendorLeakFree).toBe(false);
        expect(summary.vendorLeaks.some((item) => item.field === 'docsUrl')).toBe(true);
        expect(summary.nextSteps.length).toBeGreaterThan(0);
    });

    it('builds synchronized legacy and split domain config layers', () => {
        const layers = buildDomainControlConfigLayers({
            appHostname: 'app.clientbrand.com',
            appOrigin: 'https://app.clientbrand.com',
            docsUrl: 'https://help.clientbrand.com',
            supportEmail: 'support@clientbrand.com',
            sendingDomain: 'updates.clientbrand.com',
            domainStatus: 'active',
            sslStatus: 'active',
            emailAuthStatus: 'active',
        });

        expect(layers.domainControl.appHostname).toBe('app.clientbrand.com');
        expect(layers.domainRouting.appHostname).toBe('app.clientbrand.com');
        expect(layers.domainRouting.domainStatus).toBe('active');
        expect(layers.domainBranding.docsUrl).toBe('https://help.clientbrand.com');
        expect(layers.domainBranding.emailAuthStatus).toBe('active');
    });

    it('resolves split domain keys over legacy domainControl values', () => {
        const resolved = resolveDomainControlFromConfig({
            domainControl: {
                appHostname: 'legacy.clientbrand.com',
                docsUrl: 'https://legacy-help.clientbrand.com',
            },
            domainRouting: {
                appHostname: 'app.clientbrand.com',
            },
            domainBranding: {
                docsUrl: 'https://help.clientbrand.com',
            },
        });

        expect(resolved.appHostname).toBe('app.clientbrand.com');
        expect(resolved.docsUrl).toBe('https://help.clientbrand.com');
    });
});

describe('DomainRoutingService', () => {
    it('contains only routing-identity fields — no brand/support fields in its interface', () => {
        const routingFields = Object.keys(DomainRoutingService);
        // The service itself only exposes methods — verify brand-only methods are absent
        expect(routingFields).not.toContain('extractBrandingConfig');
        expect(routingFields).not.toContain('isBrandedEmailReady');
        expect(routingFields).not.toContain('getBrandingVendorLeaks');
    });

    it('extractRoutingIdentity returns only routing-identity fields', () => {
        const result = DomainRoutingService.extractRoutingIdentity({
            appHostname: 'app.clientbrand.com',
            appOrigin: 'https://app.clientbrand.com',
            domainStatus: 'active',
            sslStatus: 'active',
            dnsTarget: 'target.workers.dev',
            // brand/support fields — should NOT appear in result
            docsUrl: 'https://help.clientbrand.com',
            supportEmail: 'support@clientbrand.com',
            sendingDomain: 'mail.clientbrand.com',
            emailAuthStatus: 'active',
        });

        expect(result).toHaveProperty('appHostname', 'app.clientbrand.com');
        expect(result).toHaveProperty('appOrigin', 'https://app.clientbrand.com');
        expect(result).toHaveProperty('domainStatus', 'active');
        expect(result).toHaveProperty('sslStatus', 'active');
        expect(result).toHaveProperty('dnsTarget', 'target.workers.dev');

        // Brand/support fields must not appear in routing identity
        expect(result).not.toHaveProperty('docsUrl');
        expect(result).not.toHaveProperty('supportEmail');
        expect(result).not.toHaveProperty('sendingDomain');
        expect(result).not.toHaveProperty('emailAuthStatus');
        expect(result).not.toHaveProperty('helpCenterUrl');
        expect(result).not.toHaveProperty('notes');
    });

    it('resolves appOrigin from appHostname when appOrigin is not set', () => {
        const result = DomainRoutingService.extractRoutingIdentity({
            appHostname: 'app.clientbrand.com',
        });
        expect(result.appOrigin).toBe('https://app.clientbrand.com');
    });

    it('isHostnameActive returns true when domainStatus is active', () => {
        expect(DomainRoutingService.isHostnameActive({ domainStatus: 'active' })).toBe(true);
        expect(DomainRoutingService.isHostnameActive({ domainStatus: 'pending_dns' })).toBe(false);
        expect(DomainRoutingService.isHostnameActive({ domainStatus: 'unconfigured' })).toBe(false);
        expect(DomainRoutingService.isHostnameActive({})).toBe(false);
    });

    it('isSslActive returns true when sslStatus is active', () => {
        expect(DomainRoutingService.isSslActive({ sslStatus: 'active' })).toBe(true);
        expect(DomainRoutingService.isSslActive({ sslStatus: 'provisioning' })).toBe(false);
        expect(DomainRoutingService.isSslActive({})).toBe(false);
    });

    it('handles sslStatus state transitions correctly', () => {
        const states = ['unconfigured', 'pending_dns', 'provisioning', 'active', 'error'];
        const activeOnly = states.filter((s) =>
            DomainRoutingService.isSslActive({ sslStatus: s })
        );
        expect(activeOnly).toEqual(['active']);
    });
});

describe('DomainBrandingService', () => {
    it('contains only brand/support fields — no routing-identity fields in its interface', () => {
        const brandingFields = Object.keys(DomainBrandingService);
        // The service itself only exposes methods — verify routing-only methods are absent
        expect(brandingFields).not.toContain('extractRoutingIdentity');
        expect(brandingFields).not.toContain('isHostnameActive');
        expect(brandingFields).not.toContain('isSslActive');
    });

    it('extractBrandingConfig returns only brand/support fields', () => {
        const result = DomainBrandingService.extractBrandingConfig({
            // routing-identity fields — should NOT appear in result
            appHostname: 'app.clientbrand.com',
            appOrigin: 'https://app.clientbrand.com',
            domainStatus: 'active',
            sslStatus: 'active',
            dnsTarget: 'target.workers.dev',
            // brand/support fields
            docsUrl: 'https://docs.clientbrand.com',
            helpCenterUrl: 'https://help.clientbrand.com',
            supportPortalUrl: 'https://support.clientbrand.com',
            supportEmail: 'support@clientbrand.com',
            statusPageUrl: 'https://status.clientbrand.com',
            incidentReportingUrl: 'https://incidents.clientbrand.com',
            onboardingUrl: 'https://start.clientbrand.com',
            sendingDomain: 'mail.clientbrand.com',
            emailAuthStatus: 'active',
            notes: 'test notes',
        });

        // Brand/support fields must be present
        expect(result).toHaveProperty('docsUrl', 'https://docs.clientbrand.com');
        expect(result).toHaveProperty('helpCenterUrl', 'https://help.clientbrand.com');
        expect(result).toHaveProperty('supportPortalUrl', 'https://support.clientbrand.com');
        expect(result).toHaveProperty('supportEmail', 'support@clientbrand.com');
        expect(result).toHaveProperty('statusPageUrl', 'https://status.clientbrand.com');
        expect(result).toHaveProperty('incidentReportingUrl', 'https://incidents.clientbrand.com');
        expect(result).toHaveProperty('onboardingUrl', 'https://start.clientbrand.com');
        expect(result).toHaveProperty('sendingDomain', 'mail.clientbrand.com');
        expect(result).toHaveProperty('emailAuthStatus', 'active');
        expect(result).toHaveProperty('notes', 'test notes');

        // Routing-identity fields must not appear in branding config
        expect(result).not.toHaveProperty('appHostname');
        expect(result).not.toHaveProperty('appOrigin');
        expect(result).not.toHaveProperty('domainStatus');
        expect(result).not.toHaveProperty('sslStatus');
        expect(result).not.toHaveProperty('dnsTarget');
    });

    it('isBrandedEmailReady returns true only when domain set + emailAuthStatus is active', () => {
        expect(DomainBrandingService.isBrandedEmailReady({
            sendingDomain: 'mail.clientbrand.com',
            emailAuthStatus: 'active',
        })).toBe(true);

        expect(DomainBrandingService.isBrandedEmailReady({
            sendingDomain: 'mail.clientbrand.com',
            emailAuthStatus: 'pending_dns',
        })).toBe(false);

        expect(DomainBrandingService.isBrandedEmailReady({
            sendingDomain: '',
            emailAuthStatus: 'active',
        })).toBe(false);

        expect(DomainBrandingService.isBrandedEmailReady({})).toBe(false);
    });

    it('getBrandingVendorLeaks identifies vendor-owned hostnames in brand/support URLs', () => {
        const leaks = DomainBrandingService.getBrandingVendorLeaks({
            docsUrl: 'https://docs.clodo.dev', // vendor hostname — should be flagged
            helpCenterUrl: 'https://help.clientbrand.com', // clean — should not be flagged
        });
        expect(leaks.length).toBe(1);
        expect(leaks[0].field).toBe('docsUrl');
    });

    it('getBrandingVendorLeaks returns empty array when all URLs are clean', () => {
        const leaks = DomainBrandingService.getBrandingVendorLeaks({
            docsUrl: 'https://docs.clientbrand.com',
            helpCenterUrl: 'https://help.clientbrand.com',
            supportPortalUrl: 'https://support.clientbrand.com',
        });
        expect(leaks).toHaveLength(0);
    });
});

describe('schema backward-compat shim (domainControl → domainRouting + domainBranding)', () => {
    it('back-fills domainRouting from flat domainControl when domainRouting not present', () => {
        const result = mergeWithDefaults({
            domainControl: {
                appHostname: 'app.legacy.com',
                appOrigin: 'https://app.legacy.com',
                domainStatus: 'active',
                sslStatus: 'active',
                dnsTarget: 'workers.dev',
            },
        });

        expect(result.domainRouting.appHostname).toBe('app.legacy.com');
        expect(result.domainRouting.appOrigin).toBe('https://app.legacy.com');
        expect(result.domainRouting.domainStatus).toBe('active');
        expect(result.domainRouting.sslStatus).toBe('active');
        expect(result.domainRouting.dnsTarget).toBe('workers.dev');
    });

    it('back-fills domainBranding from flat domainControl when domainBranding not present', () => {
        const result = mergeWithDefaults({
            domainControl: {
                docsUrl: 'https://docs.legacy.com',
                helpCenterUrl: 'https://help.legacy.com',
                supportEmail: 'support@legacy.com',
                sendingDomain: 'mail.legacy.com',
                emailAuthStatus: 'active',
                notes: 'legacy note',
            },
        });

        expect(result.domainBranding.docsUrl).toBe('https://docs.legacy.com');
        expect(result.domainBranding.helpCenterUrl).toBe('https://help.legacy.com');
        expect(result.domainBranding.supportEmail).toBe('support@legacy.com');
        expect(result.domainBranding.sendingDomain).toBe('mail.legacy.com');
        expect(result.domainBranding.emailAuthStatus).toBe('active');
        expect(result.domainBranding.notes).toBe('legacy note');
    });

    it('does not overwrite domainRouting when explicitly set in stored config', () => {
        const result = mergeWithDefaults({
            domainControl: { appHostname: 'old.legacy.com' },
            domainRouting: { appHostname: 'new.brand.com' },
        });

        // Explicitly-set domainRouting must win over shim back-fill
        expect(result.domainRouting.appHostname).toBe('new.brand.com');
    });

    it('does not overwrite domainBranding when explicitly set in stored config', () => {
        const result = mergeWithDefaults({
            domainControl: { docsUrl: 'https://old-docs.legacy.com' },
            domainBranding: { docsUrl: 'https://new-docs.brand.com' },
        });

        // Explicitly-set domainBranding must win over shim back-fill
        expect(result.domainBranding.docsUrl).toBe('https://new-docs.brand.com');
    });

    it('flat domainControl key still resolves correctly via the shim (full round-trip)', () => {
        const stored = {
            domainControl: {
                appHostname: 'app.acme.com',
                docsUrl: 'https://docs.acme.com',
                domainStatus: 'active',
                emailAuthStatus: 'active',
                sendingDomain: 'mail.acme.com',
            },
        };
        const result = mergeWithDefaults(stored);

        // Original flat key preserved
        expect(result.domainControl.appHostname).toBe('app.acme.com');
        // New routing key populated from shim
        expect(result.domainRouting.appHostname).toBe('app.acme.com');
        expect(result.domainRouting.domainStatus).toBe('active');
        // New branding key populated from shim
        expect(result.domainBranding.docsUrl).toBe('https://docs.acme.com');
        expect(result.domainBranding.sendingDomain).toBe('mail.acme.com');
    });
});
