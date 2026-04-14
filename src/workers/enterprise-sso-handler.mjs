/**
 * Enterprise SSO Handler
 *
 * App-layer SSO execution for OIDC and SAML based on tenant auth config.
 */

import { resolveAuthIdentity, AUTH_SSO_MODE } from '../config/auth-identity.mjs';
import {
    AUTH_EVENT_ACTION,
    buildAuthSecurityHeaders,
    extractRoleIdsFromClaims,
    resolveOidcConfig,
    resolveSamlConfig,
} from '../config/auth-runtime.mjs';
import { OAuthAuditLogger } from '../oauth/audit-logger.mjs';
import { createSession } from './session.mjs';

const SSO_STATE_PREFIX = 'auth:sso:state:';
const SSO_STATE_TTL_SECONDS = 600;

function json(status, payload, headers = {}) {
    return new Response(JSON.stringify(payload), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            ...headers,
        },
    });
}

function base64UrlEncodeBytes(bytes) {
    let binary = '';
    for (const value of bytes) {
        binary += String.fromCharCode(value);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlEncodeText(value) {
    return btoa(String(value || ''))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
}

function decodeBase64Any(value = '') {
    const normalized = String(value || '')
        .trim()
        .replace(/-/g, '+')
        .replace(/_/g, '/');
    const padding = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
    return atob(normalized + padding);
}

async function sha256Base64Url(value) {
    const encoder = new TextEncoder();
    const digest = await crypto.subtle.digest('SHA-256', encoder.encode(String(value || '')));
    return base64UrlEncodeBytes(new Uint8Array(digest));
}

function randomState() {
    const bytes = new Uint8Array(18);
    crypto.getRandomValues(bytes);
    return base64UrlEncodeBytes(bytes);
}

function safeParseJson(text) {
    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
}

function decodeJwtPayload(token = '') {
    const parts = String(token || '').split('.');
    if (parts.length < 2) {
        return null;
    }
    try {
        return safeParseJson(decodeBase64Any(parts[1]));
    } catch {
        return null;
    }
}

function extractSamlClaims(xml = '') {
    const claims = {};

    const nameIdMatch = xml.match(/<[^>]*NameID[^>]*>([^<]+)<\/[^>]*NameID>/i);
    if (nameIdMatch && nameIdMatch[1]) {
        claims.nameId = nameIdMatch[1].trim();
    }

    const attributeRegex = /<[^>]*Attribute\b[^>]*Name="([^"]+)"[^>]*>([\s\S]*?)<\/[^>]*Attribute>/gi;
    let attributeMatch;
    while ((attributeMatch = attributeRegex.exec(xml)) !== null) {
        const rawName = String(attributeMatch[1] || '').trim();
        const name = rawName.toLowerCase();
        const values = [];
        const valueRegex = /<[^>]*AttributeValue[^>]*>([\s\S]*?)<\/[^>]*AttributeValue>/gi;
        let valueMatch;
        while ((valueMatch = valueRegex.exec(attributeMatch[2] || '')) !== null) {
            const candidate = String(valueMatch[1] || '')
                .replace(/<[^>]+>/g, '')
                .trim();
            if (candidate) {
                values.push(candidate);
            }
        }
        if (values.length === 0) {
            continue;
        }

        claims[name] = values.length === 1 ? values[0] : values;

        if (!claims.email && (name.includes('email') || name.endsWith(':mail') || name === 'mail')) {
            claims.email = values[0];
        }
        if (!claims.roles && (name.includes('role') || name.includes('group'))) {
            claims.roles = values;
        }
    }

    if (!claims.email && claims.nameId && claims.nameId.includes('@')) {
        claims.email = claims.nameId;
    }

    return claims;
}

function listInstanceOwnerEmails(env = {}, tenant = null) {
    const owners = new Set();
    const push = (value) => {
        if (typeof value !== 'string') {
            return;
        }
        value
            .split(',')
            .map((item) => item.trim().toLowerCase())
            .filter((item) => item.includes('@'))
            .forEach((item) => owners.add(item));
    };

    push(env.WEBMASTER_EMAIL);
    push(env.WEBMASTER_EMAILS);
    push(tenant?.config?.site?.ownerEmail);
    push(tenant?.config?.notifications?.channels?.email?.recipient);

    return [...owners];
}

function resolveSessionRoleIds(authIdentity = {}, claims = {}, actorEmail = '', env = {}, tenant = null) {
    const resolved = resolveAuthIdentity(authIdentity || {});
    const fromClaims = extractRoleIdsFromClaims(claims, resolved);
    if (fromClaims.length > 0) {
        return fromClaims;
    }

    const ownerEmails = listInstanceOwnerEmails(env, tenant);
    const email = String(actorEmail || '').trim().toLowerCase();
    if (email && ownerEmails.includes(email)) {
        return ['tenant_owner'];
    }

    const hasViewer = resolved.roleDefinitions.some((role) => role.id === 'viewer');
    if (hasViewer) {
        return ['viewer'];
    }

    return ['tenant_owner'];
}

async function writeSsoState(env, state, payload) {
    if (!env?.KV_ANALYTICS) {
        throw new Error('KV_ANALYTICS binding is required for SSO state');
    }

    await env.KV_ANALYTICS.put(`${SSO_STATE_PREFIX}${state}`, JSON.stringify(payload), {
        expirationTtl: SSO_STATE_TTL_SECONDS,
    });
}

async function consumeSsoState(env, state) {
    if (!state || !env?.KV_ANALYTICS) {
        return null;
    }

    const key = `${SSO_STATE_PREFIX}${state}`;
    const raw = await env.KV_ANALYTICS.get(key);
    if (!raw) {
        return null;
    }

    await env.KV_ANALYTICS.delete(key).catch(() => { });
    return safeParseJson(raw);
}

async function loadOidcDiscovery(discoveryUrl) {
    const response = await fetch(discoveryUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
        throw new Error(`oidc_discovery_http_${response.status}`);
    }

    const jsonBody = await response.json().catch(() => null);
    if (!jsonBody || !jsonBody.authorization_endpoint || !jsonBody.token_endpoint) {
        throw new Error('oidc_discovery_invalid_payload');
    }

    return jsonBody;
}

async function logSsoEvent(env, tenant, event) {
    if (!tenant?.siteId || !env?.KV_ANALYTICS) {
        return;
    }

    try {
        const auditLogger = new OAuthAuditLogger(env, tenant.siteId);
        await auditLogger.log({
            provider: 'enterprise-sso',
            metadata: {
                subsystem: 'enterprise-sso',
            },
            ...event,
        });
    } catch {
        // auth auditing should not block auth execution
    }
}

function redirectWithHeaders(request, authIdentity, location, cookieHeader = '') {
    const headers = new Headers(buildAuthSecurityHeaders(request, authIdentity, { cacheControl: 'no-store' }));
    headers.set('Location', location);
    if (cookieHeader) {
        headers.append('Set-Cookie', cookieHeader);
    }
    return new Response(null, {
        status: 302,
        headers,
    });
}

async function handleInitiate(request, env, tenant) {
    const url = new URL(request.url);
    const returnUrl = url.searchParams.get('returnUrl') || '/my';
    const authIdentity = tenant?.config?.authIdentity || {};
    const resolved = resolveAuthIdentity(authIdentity);

    if (resolved.ssoMode === AUTH_SSO_MODE.OIDC) {
        const oidc = resolveOidcConfig(authIdentity, env, request);
        if (!oidc.enabled) {
            return json(400, { ok: false, error: 'OIDC is not fully configured for this tenant' });
        }

        const discovery = await loadOidcDiscovery(oidc.discoveryUrl);
        const state = randomState();
        const codeVerifier = base64UrlEncodeText(`${crypto.randomUUID()}-${crypto.randomUUID()}`);
        const codeChallenge = await sha256Base64Url(codeVerifier);

        await writeSsoState(env, state, {
            mode: AUTH_SSO_MODE.OIDC,
            tenantSiteId: tenant?.siteId || '',
            returnUrl,
            codeVerifier,
            tokenEndpoint: discovery.token_endpoint,
            issuer: discovery.issuer || '',
            createdAtMs: Date.now(),
        });

        const authorizeUrl = new URL(discovery.authorization_endpoint);
        authorizeUrl.searchParams.set('client_id', oidc.clientId);
        authorizeUrl.searchParams.set('response_type', 'code');
        authorizeUrl.searchParams.set('scope', oidc.scope);
        authorizeUrl.searchParams.set('redirect_uri', oidc.redirectUri);
        authorizeUrl.searchParams.set('state', state);
        authorizeUrl.searchParams.set('code_challenge', codeChallenge);
        authorizeUrl.searchParams.set('code_challenge_method', 'S256');

        await logSsoEvent(env, tenant, {
            action: AUTH_EVENT_ACTION.OIDC_INITIATED,
            userId: 'anonymous',
            details: {
                mode: AUTH_SSO_MODE.OIDC,
                returnUrl,
            },
        });

        return redirectWithHeaders(request, authIdentity, authorizeUrl.toString());
    }

    if (resolved.ssoMode === AUTH_SSO_MODE.SAML) {
        const saml = resolveSamlConfig(authIdentity, env, request);
        if (!saml.enabled) {
            return json(400, { ok: false, error: 'SAML is not fully configured for this tenant' });
        }

        const state = randomState();
        await writeSsoState(env, state, {
            mode: AUTH_SSO_MODE.SAML,
            tenantSiteId: tenant?.siteId || '',
            returnUrl,
            createdAtMs: Date.now(),
        });

        const redirectUrl = new URL(saml.entryPoint);
        redirectUrl.searchParams.set('RelayState', state);
        redirectUrl.searchParams.set('acs', saml.assertionConsumerServiceUrl);

        await logSsoEvent(env, tenant, {
            action: AUTH_EVENT_ACTION.OIDC_INITIATED,
            userId: 'anonymous',
            details: {
                mode: AUTH_SSO_MODE.SAML,
                returnUrl,
            },
        });

        return redirectWithHeaders(request, authIdentity, redirectUrl.toString());
    }

    return json(400, { ok: false, error: 'Enterprise SSO is disabled for this tenant' });
}

async function handleOidcCallback(request, env, tenant) {
    const url = new URL(request.url);
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    if (!code || !state) {
        return json(400, { ok: false, error: 'Missing code/state in OIDC callback' });
    }

    const stateData = await consumeSsoState(env, state);
    if (!stateData || stateData.mode !== AUTH_SSO_MODE.OIDC) {
        return json(400, { ok: false, error: 'OIDC state is missing or expired' });
    }

    if (stateData.tenantSiteId && stateData.tenantSiteId !== tenant?.siteId) {
        return json(400, { ok: false, error: 'OIDC state tenant mismatch' });
    }

    const authIdentity = tenant?.config?.authIdentity || {};
    const oidc = resolveOidcConfig(authIdentity, env, request);
    if (!oidc.enabled) {
        return json(400, { ok: false, error: 'OIDC config unavailable at callback time' });
    }

    const tokenBody = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: oidc.redirectUri,
        client_id: oidc.clientId,
        code_verifier: String(stateData.codeVerifier || ''),
    });
    if (oidc.clientSecret) {
        tokenBody.set('client_secret', oidc.clientSecret);
    }

    const tokenResponse = await fetch(String(stateData.tokenEndpoint || ''), {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenBody.toString(),
    });

    if (!tokenResponse.ok) {
        return json(400, { ok: false, error: `OIDC token exchange failed (${tokenResponse.status})` });
    }

    const tokenJson = await tokenResponse.json().catch(() => null);
    if (!tokenJson || !tokenJson.id_token) {
        return json(400, { ok: false, error: 'OIDC token payload missing id_token' });
    }

    const claims = decodeJwtPayload(tokenJson.id_token) || {};
    const email = String(claims.email || claims.preferred_username || claims.sub || '').trim().toLowerCase();
    if (!email || !email.includes('@')) {
        return json(400, { ok: false, error: 'OIDC callback did not provide a usable user email' });
    }

    const roleIds = resolveSessionRoleIds(authIdentity, claims, email, env, tenant);
    const session = await createSession(env, email, request, {
        siteId: tenant?.siteId,
        authIdentity,
        roleIds,
        authMethod: 'oidc',
        displayName: String(claims.name || claims.given_name || email).trim(),
        authClaims: {
            subject: String(claims.sub || ''),
            issuer: String(claims.iss || stateData.issuer || ''),
        },
    });

    await logSsoEvent(env, tenant, {
        action: AUTH_EVENT_ACTION.OIDC_CALLBACK_SUCCESS,
        userId: email,
        details: {
            roleIds,
        },
    });

    await logSsoEvent(env, tenant, {
        action: AUTH_EVENT_ACTION.SESSION_ISSUED,
        userId: email,
        details: {
            authMethod: 'oidc',
            roleIds,
        },
    });

    const returnUrl = String(stateData.returnUrl || '/my');
    return redirectWithHeaders(request, authIdentity, returnUrl, session.cookieHeader);
}

async function handleSamlAssertion(request, env, tenant) {
    const authIdentity = tenant?.config?.authIdentity || {};
    const saml = resolveSamlConfig(authIdentity, env, request);
    if (!saml.enabled) {
        return json(400, { ok: false, error: 'SAML is not fully configured for this tenant' });
    }

    const formData = await request.formData().catch(() => null);
    if (!formData) {
        return json(400, { ok: false, error: 'Invalid SAML assertion body' });
    }

    const relayState = String(formData.get('RelayState') || '').trim();
    const samlResponse = String(formData.get('SAMLResponse') || '').trim();
    if (!relayState || !samlResponse) {
        return json(400, { ok: false, error: 'SAML assertion requires RelayState and SAMLResponse' });
    }

    const stateData = await consumeSsoState(env, relayState);
    if (!stateData || stateData.mode !== AUTH_SSO_MODE.SAML) {
        return json(400, { ok: false, error: 'SAML relay state is missing or expired' });
    }

    if (stateData.tenantSiteId && stateData.tenantSiteId !== tenant?.siteId) {
        return json(400, { ok: false, error: 'SAML state tenant mismatch' });
    }

    let xml;
    try {
        xml = decodeBase64Any(samlResponse);
    } catch {
        return json(400, { ok: false, error: 'SAMLResponse is not valid base64' });
    }

    if (saml.entityId && !xml.includes(saml.entityId)) {
        return json(400, { ok: false, error: 'SAML audience/entity validation failed' });
    }

    const claims = extractSamlClaims(xml);
    const email = String(claims.email || claims.nameid || claims.nameId || '').trim().toLowerCase();
    if (!email || !email.includes('@')) {
        return json(400, { ok: false, error: 'SAML assertion did not contain a valid email identity' });
    }

    const roleIds = resolveSessionRoleIds(authIdentity, claims, email, env, tenant);
    const session = await createSession(env, email, request, {
        siteId: tenant?.siteId,
        authIdentity,
        roleIds,
        authMethod: 'saml',
        displayName: String(claims.displayname || claims.name || email).trim(),
        authClaims: {
            subject: String(claims.nameId || email),
            issuer: String(claims.issuer || saml.entryPoint),
        },
    });

    await logSsoEvent(env, tenant, {
        action: AUTH_EVENT_ACTION.SAML_ASSERTION_ACCEPTED,
        userId: email,
        details: {
            roleIds,
        },
    });

    await logSsoEvent(env, tenant, {
        action: AUTH_EVENT_ACTION.SESSION_ISSUED,
        userId: email,
        details: {
            authMethod: 'saml',
            roleIds,
        },
    });

    const returnUrl = String(stateData.returnUrl || '/my');
    return redirectWithHeaders(request, authIdentity, returnUrl, session.cookieHeader);
}

export async function handleEnterpriseSsoRoutes(request, env, tenant, _ctx = null) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    if (method === 'GET' && path === '/api/auth/sso/initiate') {
        return handleInitiate(request, env, tenant);
    }

    if (method === 'GET' && path === '/api/auth/sso/callback') {
        return handleOidcCallback(request, env, tenant);
    }

    if (method === 'POST' && path === '/api/auth/sso/saml/assertion') {
        return handleSamlAssertion(request, env, tenant);
    }

    return json(404, { ok: false, error: 'SSO route not found' });
}

export default {
    handleEnterpriseSsoRoutes,
};
