/**
 * Auth Runtime Helpers
 *
 * App-layer helpers for SSO bootstrapping, login-surface descriptors,
 * permission assertions, and response hardening on auth routes.
 */

import { AUTH_SSO_MODE, resolveAuthIdentity, resolveSessionCookiePolicy } from './auth-identity.mjs';
import { resolveContentSecurityPolicy, SECURITY_HEADERS } from './security-headers.mjs';

export const AUTH_EVENT_ACTION = Object.freeze({
    OIDC_INITIATED: 'oidc_initiated',
    OIDC_CALLBACK_SUCCESS: 'oidc_callback_success',
    SAML_ASSERTION_ACCEPTED: 'saml_assertion_accepted',
    SESSION_ISSUED: 'session_issued',
    PERMISSION_DENIED: 'permission_denied',
});

function normalizeRoleId(value = '') {
    return String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9:_-]/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_+|_+$/g, '');
}

function normalizePermission(value = '') {
    const normalized = String(value || '').trim().toLowerCase();
    if (normalized === '*') {
        return '*';
    }

    return normalized
        .replace(/[^a-z0-9._:-]/g, '.')
        .replace(/\.{2,}/g, '.')
        .replace(/^\.+|\.+$/g, '');
}

function toOrigin(request, env = {}) {
    if (request && request.url) {
        try {
            return new URL(request.url).origin;
        } catch {
            // no-op
        }
    }

    const appUrl = String(env.APP_URL || env.SITE_URL || '').trim();
    if (!appUrl) {
        return '';
    }

    try {
        return new URL(appUrl).origin;
    } catch {
        return '';
    }
}

function resolveSecretValue(env = {}, keyOrValue = '') {
    const reference = String(keyOrValue || '').trim();
    if (!reference) {
        return '';
    }

    const envValue = env?.[reference];
    if (typeof envValue === 'string' && envValue.trim()) {
        return envValue.trim();
    }

    return reference;
}

function normalizePermissionList(value = []) {
    const list = Array.isArray(value)
        ? value
        : value instanceof Set
            ? [...value]
            : typeof value === 'string'
                ? value.split(',')
                : [];

    const normalized = [];
    const seen = new Set();

    for (const item of list) {
        const permission = normalizePermission(item);
        if (!permission || seen.has(permission)) {
            continue;
        }
        seen.add(permission);
        normalized.push(permission);
    }

    return normalized;
}

export function resolveOidcConfig(authIdentity = {}, env = {}, request = null) {
    const resolved = resolveAuthIdentity(authIdentity);
    const origin = toOrigin(request, env);
    const redirectUri = origin ? `${origin}/api/auth/sso/callback` : '';
    const clientId = resolveSecretValue(env, resolved.oidcClientIdSecret);
    const clientSecret = resolveSecretValue(env, resolved.oidcClientSecretSecret);
    const enabled =
        resolved.ssoMode === AUTH_SSO_MODE.OIDC &&
        Boolean(resolved.oidcDiscoveryUrl && clientId && redirectUri);

    return {
        enabled,
        mode: resolved.ssoMode,
        discoveryUrl: resolved.oidcDiscoveryUrl,
        clientId,
        clientSecret,
        redirectUri,
        scope: 'openid profile email',
        loginHostname: resolved.loginHostname,
    };
}

export function resolveSamlConfig(authIdentity = {}, env = {}, request = null) {
    const resolved = resolveAuthIdentity(authIdentity);
    const origin = toOrigin(request, env);
    const assertionConsumerServiceUrl = origin ? `${origin}/api/auth/sso/saml/assertion` : '';
    const certificate = resolveSecretValue(env, resolved.samlCertificateSecret);
    const enabled =
        resolved.ssoMode === AUTH_SSO_MODE.SAML &&
        Boolean(resolved.samlEntryPoint && resolved.samlEntityId && assertionConsumerServiceUrl);

    return {
        enabled,
        mode: resolved.ssoMode,
        entryPoint: resolved.samlEntryPoint,
        entityId: resolved.samlEntityId,
        certificate,
        assertionConsumerServiceUrl,
        relayStateTtlSeconds: 600,
        loginHostname: resolved.loginHostname,
    };
}

export function resolveLoginBranding({ authIdentity = {}, brand = {}, request = null, env = {} } = {}) {
    const resolved = resolveAuthIdentity(authIdentity);
    const origin = toOrigin(request, env);
    const productName = String(brand?.productName || brand?.name || 'Visibility Analytics').trim();
    const loginHostname = resolved.loginHostname || (origin ? new URL(origin).hostname : '');
    const loginOrigin = loginHostname ? `https://${loginHostname}` : origin;

    return {
        productName,
        title: `${productName} sign in`,
        subtitle: resolved.loginHelpText || 'Sign in to continue to your analytics workspace.',
        helpText: resolved.loginHelpText || '',
        ssoMode: resolved.ssoMode,
        ssoEnabled: resolved.ssoMode !== AUTH_SSO_MODE.DISABLED,
        ssoButtonLabel:
            resolved.ssoMode === AUTH_SSO_MODE.SAML ? 'Continue with SAML SSO' : 'Continue with enterprise SSO',
        loginHostname,
        passwordResetUrl: resolved.passwordResetUrl || (loginOrigin ? `${loginOrigin}/my/forget` : ''),
        mfaHelpUrl: resolved.mfaHelpUrl || '',
    };
}

export function extractRoleIdsFromClaims(claims = {}, authIdentity = {}) {
    const resolved = resolveAuthIdentity(authIdentity);
    const availableRoleIds = new Set(resolved.roleDefinitions.map((role) => normalizeRoleId(role.id)));
    const rawRoleValues = [];

    const pushIfString = (value) => {
        if (typeof value === 'string' && value.trim()) {
            rawRoleValues.push(value.trim());
        }
    };

    const pushMany = (value) => {
        if (Array.isArray(value)) {
            value.forEach(pushIfString);
            return;
        }

        if (typeof value === 'string') {
            value
                .split(',')
                .map((item) => item.trim())
                .filter(Boolean)
                .forEach(pushIfString);
        }
    };

    pushIfString(claims.role);
    pushMany(claims.roles);
    pushMany(claims.groups);
    pushMany(claims.role_ids);
    pushMany(claims.roleIds);

    const deduped = [];
    const seen = new Set();
    for (const value of rawRoleValues) {
        const roleId = normalizeRoleId(value);
        if (!roleId || seen.has(roleId) || !availableRoleIds.has(roleId)) {
            continue;
        }
        seen.add(roleId);
        deduped.push(roleId);
    }

    return deduped;
}

export function assertPermission({
    requiredPermissions = [],
    roleIds = [],
    authIdentity = {},
    grantedPermissions = null,
} = {}) {
    const required = normalizePermissionList(requiredPermissions);
    if (required.length === 0) {
        return true;
    }

    const granted = new Set(normalizePermissionList(grantedPermissions));
    if (granted.has('*')) {
        return true;
    }

    for (const permission of required) {
        if (granted.has(permission)) {
            return true;
        }
    }

    const normalizedRoleIds = Array.isArray(roleIds)
        ? roleIds.map((value) => normalizeRoleId(value)).filter(Boolean)
        : [];

    if (normalizedRoleIds.length === 0) {
        return false;
    }

    const resolved = resolveAuthIdentity(authIdentity);
    const roleMap = new Map(resolved.roleDefinitions.map((role) => [normalizeRoleId(role.id), role]));
    const permissionSet = new Set(granted);

    for (const roleId of normalizedRoleIds) {
        const role = roleMap.get(roleId);
        if (!role || !Array.isArray(role.permissions)) {
            continue;
        }
        for (const permission of role.permissions) {
            permissionSet.add(normalizePermission(permission));
        }
    }

    if (permissionSet.has('*')) {
        return true;
    }

    return required.some((permission) => permissionSet.has(permission));
}

export function buildAuthSecurityHeaders(request, authIdentity = {}, options = {}) {
    const policy = resolveSessionCookiePolicy(request, authIdentity || {});
    const contentType = String(options.contentType || 'text/html');
    const headers = {
        'Cache-Control': options.cacheControl || 'no-store',
        'Pragma': 'no-cache',
        'X-Content-Type-Options': SECURITY_HEADERS.X_CONTENT_TYPE_OPTIONS,
        'X-Frame-Options': SECURITY_HEADERS.X_FRAME_OPTIONS,
        'Referrer-Policy': SECURITY_HEADERS.REFERRER_POLICY,
        'Permissions-Policy': SECURITY_HEADERS.PERMISSIONS_POLICY,
        'X-XSS-Protection': SECURITY_HEADERS.X_XSS_PROTECTION,
        'Content-Security-Policy': options.contentSecurityPolicy || resolveContentSecurityPolicy(contentType),
    };

    try {
        const protocol = request ? new URL(request.url).protocol : 'https:';
        if (protocol === 'https:') {
            headers['Strict-Transport-Security'] = SECURITY_HEADERS.STRICT_TRANSPORT_SECURITY;
        }
    } catch {
        // no-op
    }

    if (policy.policyModified) {
        headers['X-Auth-Cookie-Policy-Adjusted'] = '1';
    }

    return headers;
}

export default {
    AUTH_EVENT_ACTION,
    resolveOidcConfig,
    resolveSamlConfig,
    resolveLoginBranding,
    extractRoleIdsFromClaims,
    assertPermission,
    buildAuthSecurityHeaders,
};
