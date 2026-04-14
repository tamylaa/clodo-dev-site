import { describe, expect, it } from 'vitest';
import {
    buildEmailTemplateContext,
    resolveCommunications,
    resolveInAppMessagePolicy,
} from '../../src/config/communications.mjs';

describe('buildEmailTemplateContext', () => {
    it('maps email type to billing template overrides', () => {
        const communications = resolveCommunications({
            email: {
                templates: {
                    billing: {
                        subject: 'Billing warning',
                        headline: 'Your plan is expiring',
                        introText: 'Renew now to avoid interruptions',
                    },
                },
            },
        });

        const context = buildEmailTemplateContext({
            emailType: 'trial_expiring',
            template: {
                subject: 'Fallback subject',
            },
            communications,
            recipientEmail: 'owner@example.com',
        });

        expect(context.templateKey).toBe('billing');
        expect(context.subject).toBe('Billing warning');
        expect(context.copy.headline).toBe('Your plan is expiring');
        expect(context.copy.introText).toBe('Renew now to avoid interruptions');
        expect(context.recipientEmail).toBe('owner@example.com');
    });

    it('falls back to base template subject when override is absent', () => {
        const context = buildEmailTemplateContext({
            emailType: 'welcome',
            template: {
                subject: 'Welcome to ClientBrand',
            },
            communications: {},
        });

        expect(context.templateKey).toBe('onboarding');
        expect(context.subject).toBe('Welcome to ClientBrand');
    });
});

describe('resolveInAppMessagePolicy', () => {
    it('suppresses platform-authored content when vendor messages are disabled', () => {
        const policy = resolveInAppMessagePolicy({
            inApp: {
                suppressVendorMessages: true,
            },
        });

        expect(
            policy.shouldSuppressMessage('setup_banner', {
                isPlatformAuthored: true,
            })
        ).toBe(true);
    });

    it('suppresses platform setup banner for suppressed style without custom copy', () => {
        const policy = resolveInAppMessagePolicy({
            inApp: {
                bannerStyle: 'suppressed',
            },
        });

        expect(
            policy.shouldSuppressMessage('setup_banner', {
                isPlatformAuthored: true,
            })
        ).toBe(true);
    });

    it('allows setup banner with tenant custom copy even when style is suppressed', () => {
        const policy = resolveInAppMessagePolicy({
            inApp: {
                bannerStyle: 'suppressed',
                setupBannerTitle: 'Finish ClientBrand setup',
            },
        });

        expect(
            policy.shouldSuppressMessage('setup_banner', {
                isPlatformAuthored: false,
                hasCustomCopy: true,
            })
        ).toBe(false);
    });
});
