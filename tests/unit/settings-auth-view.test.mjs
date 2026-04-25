import { describe, expect, it } from 'vitest';

import { renderAuthIdentitySection } from '../../src/render/settings/auth-entry.mjs';

describe('renderAuthIdentitySection', () => {
    it('renders SSO, cookie, and export controls for tenant auth posture', () => {
        const html = renderAuthIdentitySection({
            authIdentityModel: {
                sso: { configured: true, ready: true, modeLabel: 'OIDC' },
                branding: { mfaRequired: true },
                accessControl: {
                    roleCount: 4,
                    customRoles: [{ id: 'partner_admin', label: 'Partner Admin' }],
                    customPermissions: ['reports.export'],
                },
                audit: { exportFormat: 'jsonl' },
                riskFlags: [],
                nextSteps: ['Confirm IdP certificate rotation'],
            },
            instanceAuthIdentity: {
                ssoMode: 'oidc',
                mfaEnforcement: 'required',
                sessionCookieSameSite: 'lax',
                auditExportFormat: 'jsonl',
                sessionCookieSecureOnly: true,
            },
            canManageInstanceBranding: true,
            authIdentityRiskNotice: '',
            authNextStepItems: '<li>Confirm IdP certificate rotation</li>',
            authIdentityCustomRolesJson: '[{"id":"partner_admin"}]',
            authIdentityCustomPermissionsText: 'reports.export',
            tenantSiteId: 'site-1',
        });

        expect(html).toContain('Auth &amp; Identity Control');
        expect(html).toContain('SSO Mode');
        expect(html).toContain('Session Cookie Domain');
        expect(html).toContain('Audit Export Format');
        expect(html).toContain('Export auth events (JSONL)');
    });
});
