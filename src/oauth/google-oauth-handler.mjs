/**
 * Google OAuth2 Handler — Authorization Code Flow
 * 
 * Implements RFC 6749 (OAuth 2.0) for Google APIs with support for:
 *   - Authorization code grant (web server flow)
 *   - PKCE (Proof Key for Code Exchange) for public clients
 *   - Refresh token grant for automatic token renewal
 *   - Multi-tenant configuration (different Google apps per customer)
 * 
 * Provider: Can be extended to support other OAuth providers (Microsoft, etc.)
 * 
 * Usage:
 *   import { 
 *     createAuthorizationUrl, 
 *     exchangeCodeForTokens, 
 *     refreshAccessToken 
 *   } from './google-oauth-handler.mjs';
 * 
 *   // 1. Redirect user to authorization URL
 *   const { url, state, codeChallenge } = createAuthorizationUrl({
 *     clientId: env.GOOGLE_CLIENT_ID,
 *     redirectUri: 'https://example.com/oauth/callback',
 *     scope: 'webmasters.readonly',
 *     state: generateRandomState(),
 *     usePKCE: true
 *   });
 *   
 *   // 2. Store state for CSRF validation
 *   await kv.put(`oauth-state:${state}`, JSON.stringify({ state, codeChallenge, ...metadata }), { expirationTtl: 600 });
 *   
 *   // 3. User redirected back with code
 *   const tokens = await exchangeCodeForTokens({
 *     code: req.query.code,
 *     state: req.query.state,
 *     clientId: env.GOOGLE_CLIENT_ID,
 *     clientSecret: env.GOOGLE_CLIENT_SECRET,
 *     redirectUri: 'https://example.com/oauth/callback',
 *     codeVerifier: stored.codeVerifier  // if PKCE used
 *   });
 *   
 *   // 4. Later: refresh access token
 *   const newAccessToken = await refreshAccessToken({
 *     refreshToken: stored.refreshToken,
 *     clientId: env.GOOGLE_CLIENT_ID,
 *     clientSecret: env.GOOGLE_CLIENT_SECRET
 *   });
 */

import { GOOGLE_OAUTH } from '../config/api-constants.mjs';

const GOOGLE_AUTH_ENDPOINT = GOOGLE_OAUTH.AUTH_ENDPOINT;
const GOOGLE_TOKEN_ENDPOINT = GOOGLE_OAUTH.TOKEN_ENDPOINT;
const GOOGLE_REVOKE_ENDPOINT = GOOGLE_OAUTH.REVOKE_ENDPOINT;

// ─── State & PKCE Generators ────────────────────────────────────────────────

/**
 * Generate a cryptographically random state string for CSRF protection.
 * @returns {string} Base64url-encoded random state (43 bytes = 256-bit entropy)
 */
export function generateRandomState() {
  const array = crypto.getRandomValues(new Uint8Array(32));
  return base64urlEncode(array);
}

/**
 * Generate PKCE code challenge & verifier for public clients.
 * @returns {{codeVerifier: string, codeChallenge: string}}
 */
export function generatePKCE() {
  // Generate random 43-character string per OAuth spec
  const codeVerifier = base64urlEncode(crypto.getRandomValues(new Uint8Array(32)));
  
  // SHA256 hash of verifier
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier))
    .then(digest => ({
      codeVerifier,
      codeChallenge: base64urlEncode(new Uint8Array(digest))
    }));
}

/**
 * Base64url encode helper (no padding, URL-safe).
 */
function base64urlEncode(buffer) {
  const binary = String.fromCharCode(...new Uint8Array(buffer));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

// ─── Authorization URL Creation ─────────────────────────────────────────────

/**
 * Create a Google authorization URL to redirect the user to.
 * 
 * @param {Object} options
 * @param {string} options.clientId               - Google OAuth app client ID
 * @param {string} options.redirectUri            - Callback URL (must be registered in Google Console)
 * @param {string} options.scope                  - Space-separated OAuth scopes
 * @param {string} options.state                  - CSRF protection state (should be generated fresh)
 * @param {boolean} [options.usePKCE=false]       - Include PKCE for public clients
 * @param {string} [options.accessType='offline'] - 'online' or 'offline' (for refresh token)
 * @param {string} [options.prompt='consent']     - 'prompt=consent' forces re-auth
 * 
 * @returns {{url: string, state: string, codeChallenge?: string, codeVerifier?: string}}
 */
export async function createAuthorizationUrl(options) {
  const {
    clientId,
    redirectUri,
    scope,
    state,
    usePKCE = false,
    accessType = 'offline',
    prompt = 'consent'
  } = options;

  if (!clientId || !redirectUri || !scope) {
    throw new Error('[OAuth] Missing required options: clientId, redirectUri, scope');
  }

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope,
    state,
    access_type: accessType,
    prompt
  });

  let result = {
    url: `${GOOGLE_AUTH_ENDPOINT}?${params}`,
    state
  };

  if (usePKCE) {
    const pkce = await generatePKCE();
    params.append('code_challenge', pkce.codeChallenge);
    params.append('code_challenge_method', 'S256');
    
    result = {
      url: `${GOOGLE_AUTH_ENDPOINT}?${params}`,
      state,
      codeChallenge: pkce.codeChallenge,
      codeVerifier: pkce.codeVerifier
    };
  }

  return result;
}

// ─── Authorization Code Exchange ────────────────────────────────────────────

/**
 * Exchange an authorization code for access/refresh tokens.
 * 
 * @param {Object} options
 * @param {string} options.code                   - Authorization code from callback
 * @param {string} options.clientId               - Google OAuth app client ID
 * @param {string} options.clientSecret           - Google OAuth app client secret
 * @param {string} options.redirectUri            - Same redirect URI as in auth request
 * @param {string} [options.codeVerifier]         - PKCE code verifier (if PKCE used)
 * 
 * @returns {{
 *   access_token: string,
 *   refresh_token: string,
 *   expires_in: number,
 *   scope: string,
 *   token_type: 'Bearer',
 *   id_token?: string
 * }}
 * 
 * @throws {Error} If token exchange fails
 */
export async function exchangeCodeForTokens(options) {
  const {
    code,
    clientId,
    clientSecret,
    redirectUri,
    codeVerifier
  } = options;

  if (!code || !clientId || !clientSecret || !redirectUri) {
    throw new Error('[OAuth] Missing required options: code, clientId, clientSecret, redirectUri');
  }

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri
  });

  // Add PKCE verifier if provided (public clients)
  if (codeVerifier) {
    body.append('code_verifier', codeVerifier);
  }

  try {
    const response = await fetch(GOOGLE_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body
    });

    if (!response.ok) {
      const error = await response.text();
      console.error(`[OAuth] Token exchange failed (${response.status}):`, error.slice(0, 500));
      throw new Error(`Token exchange failed: ${response.status}`);
    }

    const tokens = await response.json();
    return {
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expires_in: tokens.expires_in || 3600,
      scope: tokens.scope,
      token_type: tokens.token_type || 'Bearer',
      ...(tokens.id_token && { id_token: tokens.id_token })
    };
  } catch (error) {
    console.error('[OAuth] Token exchange error:', error.message);
    throw error;
  }
}

// ─── Token Refresh ──────────────────────────────────────────────────────────

/**
 * Refresh an access token using a refresh token.
 * 
 * @param {Object} options
 * @param {string} options.refreshToken          - OAuth refresh token
 * @param {string} options.clientId              - Google OAuth app client ID
 * @param {string} options.clientSecret          - Google OAuth app client secret
 * 
 * @returns {{
 *   access_token: string,
 *   expires_in: number,
 *   token_type: 'Bearer'
 * }}
 * 
 * @throws {Error} If refresh fails (e.g., token revoked)
 */
export async function refreshAccessToken(options) {
  const {
    refreshToken,
    clientId,
    clientSecret
  } = options;

  if (!refreshToken || !clientId || !clientSecret) {
    throw new Error('[OAuth] Missing required options: refreshToken, clientId, clientSecret');
  }

  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret
  });

  try {
    const response = await fetch(GOOGLE_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body
    });

    if (!response.ok) {
      const error = await response.text();
      console.error(`[OAuth] Refresh failed (${response.status}):`, error.slice(0, 500));
      
      // Specific errors
      if (response.status === 400 && error.includes('invalid_grant')) {
        throw new Error('Token revoked or expired');
      }
      throw new Error(`Token refresh failed: ${response.status}`);
    }

    const tokens = await response.json();
    return {
      access_token: tokens.access_token,
      expires_in: tokens.expires_in || 3600,
      token_type: tokens.token_type || 'Bearer'
    };
  } catch (error) {
    console.error('[OAuth] Token refresh error:', error.message);
    throw error;
  }
}

// ─── Token Revocation ───────────────────────────────────────────────────────

/**
 * Revoke an access or refresh token.
 * Useful for "disconnect" functionality.
 * 
 * @param {Object} options
 * @param {string} options.token                 - Access or refresh token to revoke
 * 
 * @returns {boolean} True if revocation succeeded
 */
export async function revokeToken(options) {
  const { token } = options;

  if (!token) {
    throw new Error('[OAuth] Missing token to revoke');
  }

  try {
    const response = await fetch(GOOGLE_REVOKE_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token })
    });

    // Google returns 200 for both successful and already-revoked tokens
    if (response.ok) {
      console.log('[OAuth] ✓ Token revoked successfully');
      return true;
    }

    console.warn('[OAuth] Token revocation returned non-OK status:', response.status);
    return false;
  } catch (error) {
    console.error('[OAuth] Revocation error:', error.message);
    throw error;
  }
}

// ─── Error Handling Helpers ─────────────────────────────────────────────────

/**
 * Determine if an error is recoverable (user should retry).
 * @param {Error} error
 * @returns {boolean}
 */
export function isRecoverableOAuthError(error) {
  const message = error.message || '';
  
  // Temporary network/server errors
  if (message.includes('503') || message.includes('timeout') || message.includes('ECONNREFUSED')) {
    return true;
  }
  
  // Not permanent revocation
  return !message.includes('invalid_grant');
}

/**
 * Get human-readable error message.
 * @param {Error} error
 * @returns {string}
 */
export function getOAuthErrorMessage(error) {
  const message = error.message || '';
  
  if (message.includes('invalid_grant')) {
    return 'Token was revoked or expired. Please reconnect.';
  }
  if (message.includes('redirect_uri_mismatch')) {
    return 'Redirect URI mismatch. Check OAuth configuration.';
  }
  if (message.includes('unauthorized_client')) {
    return 'Invalid client credentials. Check Google Console configuration.';
  }
  if (message.includes('timeout')) {
    return 'Request timeout. Please try again.';
  }
  if (message.includes('503') || message.includes('400')) {
    return 'Google service temporarily unavailable. Please try again.';
  }
  
  return message || 'Unknown OAuth error';
}

export default {
  generateRandomState,
  generatePKCE,
  createAuthorizationUrl,
  exchangeCodeForTokens,
  refreshAccessToken,
  revokeToken,
  isRecoverableOAuthError,
  getOAuthErrorMessage
};
