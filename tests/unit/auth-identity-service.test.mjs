import { describe, it, expect } from 'vitest';
import { buildAuthIdentitySummary } from '../../src/tenancy/auth-identity-service.mjs';

describe('auth-identity-service', () => {
    it('defaults to disabled SSO with secure session controls', () => {
        const summary = buildAuthIdentitySummary({});

        expect(summary.sso.configured).toBe(false);
        expect(summary.sso.ready).toBe(false);
        expect(summary.sessions.sameSite).toBe('lax');
        expect(summary.sessions.secureOnly).toBe(true);
        expect(summary.accessControl.roleCount).toBeGreaterThan(0);
        expect(summary.audit.exportable).toBe(true);
    });

    it('summarizes OIDC, MFA, custom roles, and cookie scoping', () => {
        const summary = buildAuthIdentitySummary({
            ssoMode: 'oidc',
            oidcDiscoveryUrl: 'https://login.microsoftonline.com/example/v2.0/.well-known/openid-configuration',
            oidcClientIdSecret: 'AZURE_CLIENT_ID',
            mfaEnforcement: 'required',
            sessionCookieDomain: 'app.clientbrand.com',
            sessionCookieSameSite: 'none',
            auditExportFormat: 'jsonl',
            roleDefinitions: [
                {
                    id: 'partner_admin',
                    label: 'Partner Admin',
                    permissions: ['tenant.manage', 'auth.manage'],
                },
            ],
            customPermissions: ['reports.export'],
        });

        expect(summary.sso.ready).toBe(true);
        expect(summary.branding.mfaRequired).toBe(true);
        expect(summary.sessions.domainScoped).toBe(true);
        expect(summary.accessControl.customRoleCount).toBeGreaterThanOrEqual(1);
        expect(summary.audit.siemCompatible).toBe(true);
    });
});
