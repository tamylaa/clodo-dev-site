import { describe, expect, it } from 'vitest';

import { renderDomainControlSection } from '../../src/workers/settings-domain-control-view.mjs';

describe('renderDomainControlSection', () => {
    it('renders rollout guidance, readiness state, and reconcile affordances', () => {
        const html = renderDomainControlSection({
            domainControlReady: true,
            domainControlSummary: 'app.clientbrand.com',
            helpCenterSummary: 'https://help.clientbrand.com',
            instanceDomainControl: {
                appHostname: 'app.clientbrand.com',
                appOrigin: 'https://app.clientbrand.com',
                docsUrl: 'https://help.clientbrand.com',
                supportEmail: 'support@clientbrand.com',
                sendingDomain: 'updates.clientbrand.com',
                domainStatus: 'active',
                sslStatus: 'active',
                emailAuthStatus: 'active',
            },
            canManageInstanceBranding: true,
            vendorLeakNotice: '',
            nextStepItems: '<li>Verify branded DNS records</li>',
            dnsPreviewRecords: '<div>TXT updates.clientbrand.com</div>',
        });

        expect(html).toContain('Domain &amp; Delivery Control');
        expect(html).toContain('Run automated readiness check');
        expect(html).toContain('Branded Sending Domain');
        expect(html).toContain('Recommended DNS records');
        expect(html).toContain('Verify branded DNS records');
    });
});
