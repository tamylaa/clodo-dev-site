import { describe, expect, it } from 'vitest';

import { renderCommunicationsSection } from '../../src/render/settings/communications-entry.mjs';

describe('renderCommunicationsSection', () => {
    it('renders tenant-facing messaging and webhook controls', () => {
        const html = renderCommunicationsSection({
            brandProductName: 'ClientBrand',
            communicationsModel: {
                coverage: { fullyTemplated: false, configuredTemplateCount: 2, totalTemplateCount: 4 },
                email: { senderDisplayName: 'ClientBrand Success' },
                inApp: { bannerStyle: 'brand' },
                webhooks: { sampleEventName: 'partner.user.created' },
                push: { enabled: true, provider: 'onesignal' },
                riskFlags: [],
                nextSteps: ['Finalize billing template copy'],
            },
            instanceCommunications: {
                email: {
                    senderDisplayName: 'ClientBrand Success',
                    replyToAddress: 'support@clientbrand.com',
                    footerText: '',
                    legalFooterText: '',
                    suppressPlatformFooter: false,
                    templates: {
                        onboarding: {},
                        passwordReset: {},
                        billing: {},
                        alerts: {},
                    },
                },
                inApp: { bannerStyle: 'brand', tooltipTone: 'guided' },
                webhooks: { eventNameMode: 'partner_safe', eventNamespace: 'partner' },
                push: { enabled: true, provider: 'onesignal' },
            },
            canManageInstanceBranding: true,
            communicationsRiskNotice: '',
            communicationsNextStepItems: '<li>Finalize billing template copy</li>',
        });

        expect(html).toContain('Communications &amp; Notifications Control');
        expect(html).toContain('Public event naming mode');
        expect(html).toContain('Enable branded push foundation');
        expect(html).toContain('Finalize billing template copy');
    });
});
