import { describe, it, expect } from 'vitest';
import {
    assertPermission,
    buildAuthSecurityHeaders,
    extractRoleIdsFromClaims,
    resolveLoginBranding,
    resolveOidcConfig,
    resolveSamlConfig,
} from '../../src/config/auth-runtime.mjs';

describe('auth-runtime helpers', () => {
    it('resolves OIDC config from auth identity + secret references', () => {
        const request = new Request('https://app.example.com/my');
        const config = resolveOidcConfig(
            {
                ssoMode: 'oidc',
                oidcDiscoveryUrl: 'https://idp.example.com/.well-known/openid-configuration',
                oidcClientIdSecret: 'OIDC_CLIENT_ID',
                oidcClientSecretSecret: 'OIDC_CLIENT_SECRET',
            },
            {
                OIDC_CLIENT_ID: 'client-id-123',
                OIDC_CLIENT_SECRET: 'secret-xyz',
            },
            request
        );

        expect(config.enabled).toBe(true);
        expect(config.clientId).toBe('client-id-123');
        expect(config.clientSecret).toBe('secret-xyz');
        expect(config.redirectUri).toBe('https://app.example.com/api/auth/sso/callback');
    });

    it('resolves SAML config including assertion consumer URL', () => {
        const request = new Request('https://app.example.com/my');
        const config = resolveSamlConfig(
            {
                ssoMode: 'saml',
                samlEntryPoint: 'https://idp.example.com/sso',
                samlEntityId: 'urn:test-app',
                samlCertificateSecret: 'SAML_CERT',
            },
            {
                SAML_CERT: 'CERT_DATA',
            },
            request
        );

        expect(config.enabled).toBe(true);
        expect(config.certificate).toBe('CERT_DATA');
        expect(config.assertionConsumerServiceUrl).toBe('https://app.example.com/api/auth/sso/saml/assertion');
    });

    it('builds login branding descriptor for enterprise SSO', () => {
        const descriptor = resolveLoginBranding({
            request: new Request('https://app.example.com/my'),
            env: {},
            brand: { productName: 'Clodo Visibility' },
            authIdentity: {
                ssoMode: 'saml',
                loginHostname: 'login.example.com',
                loginHelpText: 'Use your company SSO account',
            },
        });

        expect(descriptor.productName).toBe('Clodo Visibility');
        expect(descriptor.ssoEnabled).toBe(true);
        expect(descriptor.ssoMode).toBe('saml');
        expect(descriptor.ssoButtonLabel).toBe('Continue with SAML SSO');
        expect(descriptor.loginHostname).toBe('login.example.com');
        expect(descriptor.subtitle).toContain('Use your company SSO account');
    });

    it('extracts only valid and known role ids from claims', () => {
        const roleIds = extractRoleIdsFromClaims(
            {
                role: 'Tenant_Owner',
                roles: ['viewer', 'unknown_role'],
                groups: 'tenant_admin,invalid role',
            },
            {}
        );

        expect(roleIds).toEqual(['tenant_owner', 'viewer', 'tenant_admin']);
    });

    it('asserts permissions from role definitions and explicit grants', () => {
        expect(
            assertPermission({
                requiredPermissions: ['tenant.export'],
                roleIds: ['tenant_owner'],
                authIdentity: {},
            })
        ).toBe(true);

        expect(
            assertPermission({
                requiredPermissions: ['tenant.export'],
                roleIds: ['tenant_admin'],
                authIdentity: {},
            })
        ).toBe(false);

        expect(
            assertPermission({
                requiredPermissions: ['tenant.export'],
                roleIds: [],
                grantedPermissions: ['*'],
                authIdentity: {},
            })
        ).toBe(true);
    });

    it('builds auth route security headers and marks cookie policy downgrade on http', () => {
        const httpHeaders = buildAuthSecurityHeaders(
            new Request('http://localhost/my'),
            {
                sessionCookieSameSite: 'none',
            },
            {
                cacheControl: 'no-store',
            }
        );

        expect(httpHeaders['Cache-Control']).toBe('no-store');
        expect(httpHeaders['X-Auth-Cookie-Policy-Adjusted']).toBe('1');
        expect(httpHeaders['Strict-Transport-Security']).toBeUndefined();

        const httpsHeaders = buildAuthSecurityHeaders(new Request('https://app.example.com/my'));
        expect(httpsHeaders['Strict-Transport-Security']).toBeTruthy();
    });
});
