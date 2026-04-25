import { describe, expect, it } from 'vitest';

import {
    SaveSettingsBody,
    canManageInstanceBranding,
    getPreferredBrandingScope,
    normalizeBrandingInput,
} from '../../src/render/settings/user-settings-helpers.mjs';
import { BRANDING_CUSTOM_CODE_LIMITS } from '../../src/config/branding-security-policy.mjs';

describe('user-settings helpers', () => {
    it('allows configured owner emails to publish instance branding', () => {
        expect(
            canManageInstanceBranding(
                { email: 'Owner@Test.com' },
                { WEBMASTER_EMAILS: 'owner@test.com,ops@test.com' },
                { deployMode: 'saas' }
            )
        ).toBe(true);
    });

    it('falls back to dedicated deploy ownership when no owners are configured', () => {
        expect(
            canManageInstanceBranding(
                { email: 'someone@example.com' },
                {},
                { deployMode: 'dedicated' }
            )
        ).toBe(true);

        expect(
            canManageInstanceBranding(
                { email: 'someone@example.com' },
                {},
                { deployMode: 'saas' }
            )
        ).toBe(false);
    });

    it('preserves explicit false branding flags while dropping empty values', () => {
        expect(
            normalizeBrandingInput({
                productName: '',
                customJs: '',
                allowUnsafeCustomJs: false,
            })
        ).toEqual({ allowUnsafeCustomJs: false });
    });

    it('keeps personal scope when instance publishing is not allowed', () => {
        expect(getPreferredBrandingScope({ brandingScope: 'instance' }, false)).toBe('personal');
        expect(getPreferredBrandingScope({ brandingScope: 'instance' }, true)).toBe('instance');
    });

    it('accepts the trusted custom-js opt-in in the save payload schema', () => {
        const result = SaveSettingsBody.safeParse({
            brandingScope: 'instance',
            branding: {
                productName: 'Client Brand',
                logoUrl: 'https://example.com/logo.svg',
                primaryColor: '#123456',
                allowUnsafeCustomJs: true,
            },
        });

        expect(result.success).toBe(true);
    });

    it('rejects custom JS payloads that exceed the enforced safety cap', () => {
        const result = SaveSettingsBody.safeParse({
            brandingScope: 'instance',
            branding: {
                allowUnsafeCustomJs: true,
                customJs: 'x'.repeat(BRANDING_CUSTOM_CODE_LIMITS.customJsMaxChars + 1),
            },
        });

        expect(result.success).toBe(false);
    });
});
