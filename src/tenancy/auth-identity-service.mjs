/**
 * Auth Identity Service
 *
 * Produces an operator-friendly summary of SSO readiness, MFA posture,
 * session-cookie policy, RBAC extensibility, and audit exportability.
 */

import {
    AUTH_AUDIT_EXPORT_FORMAT,
    AUTH_SSO_MODE,
    DEFAULT_AUTH_ROLE_IDS,
    MFA_ENFORCEMENT_MODE,
    resolveAuthIdentity,
} from '../config/auth-identity.mjs';

function labelize(value = '', fallback = 'Not configured') {
    const text = String(value || fallback).replace(/_/g, ' ').trim();
    return text ? text.replace(/\b\w/g, (char) => char.toUpperCase()) : fallback;
}

export function buildAuthIdentitySummary(config = {}) {
    const authIdentity = resolveAuthIdentity(config);
    const customRoles = authIdentity.roleDefinitions.filter(
        (role) => !DEFAULT_AUTH_ROLE_IDS.includes(role.id)
    );
    const ssoConfigured = authIdentity.ssoMode !== AUTH_SSO_MODE.DISABLED;
    const ssoReady = authIdentity.ssoMode === AUTH_SSO_MODE.OIDC
        ? Boolean(authIdentity.oidcDiscoveryUrl && authIdentity.oidcClientIdSecret)
        : authIdentity.ssoMode === AUTH_SSO_MODE.SAML
            ? Boolean(
                authIdentity.samlEntryPoint &&
                authIdentity.samlEntityId &&
                authIdentity.samlCertificateSecret
            )
            : false;

    const riskFlags = [];
    const nextSteps = [];

    if (authIdentity.ssoMode === AUTH_SSO_MODE.OIDC && !ssoReady) {
        riskFlags.push('OIDC is enabled but the discovery URL or client secret references are incomplete.');
    }

    if (authIdentity.ssoMode === AUTH_SSO_MODE.SAML && !ssoReady) {
        riskFlags.push('SAML is enabled but the IdP entry point, entity ID, or certificate secret is incomplete.');
    }

    if (authIdentity.mfaEnforcement !== MFA_ENFORCEMENT_MODE.REQUIRED) {
        nextSteps.push('Require MFA for tenant owners/admins before broad enterprise rollout.');
    }

    if (!authIdentity.passwordResetUrl) {
        nextSteps.push('Add a branded password reset or account recovery URL for white-label login flows.');
    }

    if (!authIdentity.sessionCookieDomain) {
        nextSteps.push('Set an explicit session cookie domain only if you need shared auth across branded subdomains.');
    }

    if (!ssoConfigured) {
        nextSteps.push('Choose OIDC or SAML when the tenant is ready for enterprise SSO onboarding.');
    }

    return {
        authIdentity,
        sso: {
            mode: authIdentity.ssoMode,
            modeLabel: labelize(authIdentity.ssoMode, 'Disabled'),
            configured: ssoConfigured,
            ready: ssoReady,
        },
        branding: {
            loginHostname: authIdentity.loginHostname,
            loginHelpText: authIdentity.loginHelpText,
            passwordResetUrl: authIdentity.passwordResetUrl,
            mfaHelpUrl: authIdentity.mfaHelpUrl,
            mfaRequired: authIdentity.mfaEnforcement === MFA_ENFORCEMENT_MODE.REQUIRED,
        },
        sessions: {
            cookieDomain: authIdentity.sessionCookieDomain,
            sameSite: authIdentity.sessionCookieSameSite,
            secureOnly: authIdentity.sessionCookieSecureOnly !== false,
            domainScoped: Boolean(authIdentity.sessionCookieDomain),
        },
        accessControl: {
            roleCount: authIdentity.roleDefinitions.length,
            customRoleCount: customRoles.length,
            customPermissionCount: authIdentity.customPermissions.length,
            roles: authIdentity.roleDefinitions,
            customRoles,
            customPermissions: authIdentity.customPermissions,
        },
        audit: {
            exportFormat: authIdentity.auditExportFormat,
            exportable: true,
            siemCompatible: authIdentity.auditExportFormat === AUTH_AUDIT_EXPORT_FORMAT.JSONL,
        },
        riskFlags,
        nextSteps,
    };
}
