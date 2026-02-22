/**
 * Microsoft OAuth Handler — Support Microsoft Graph & Azure AD
 * 
 * Enables integration with:
 *   - Microsoft Graph API
 *   - Bing Webmaster Tools
 *   - Azure AD authentication
 *   - Office 365 services
 * 
 * Usage same as Google handler, just swap provider.
 * Implements RFC 6749 (OAuth 2.0) with Microsoft-specific requirements.
 */

const MICROSOFT_AUTH_ENDPOINT = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize';
const MICROSOFT_TOKEN_ENDPOINT = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
const MICROSOFT_REVOKE_ENDPOINT = 'https://login.microsoftonline.com/common/oauth2/v2.0/logout';

// ─── Microsoft Authorization URL ────────────────────────────────────────────

/**
 * Create Microsoft authorization URL.
 * 
 * @param {Object} options
 * @param {string} options.clientId      - Azure app registration client ID
 * @param {string} options.redirectUri   - Registered redirect URI
 * @param {string} options.scope         - Space-separated scopes
 * @param {string} options.state         - CSRF state
 * @param {string} [options.prompt]      - 'login' | 'consent' | 'select_account'
 * 
 * @returns {{url: string, state: string}}
 */
export function createMicrosoftAuthorizationUrl(options) {
  const {
    clientId,
    redirectUri,
    scope,
    state,
    prompt = 'consent'
  } = options;

  if (!clientId || !redirectUri || !scope) {
    throw new Error('[Microsoft OAuth] Missing required options: clientId, redirectUri, scope');
  }

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope,
    state,
    prompt,
    response_mode: 'query' // vs 'fragment'
  });

  return {
    url: `${MICROSOFT_AUTH_ENDPOINT}?${params}`,
    state
  };
}

// ─── Microsoft Token Exchange ───────────────────────────────────────────────

/**
 * Exchange Microsoft authorization code for tokens.
 * 
 * @param {Object} options
 * @param {string} options.code           - Authorization code from Microsoft
 * @param {string} options.clientId       - Azure app registration client ID
 * @param {string} options.clientSecret   - Azure app registration client secret
 * @param {string} options.redirectUri    - Same redirect URI as auth request
 * 
 * @returns {{
 *   access_token: string,
 *   refresh_token: string,
 *   expires_in: number,
 *   scope: string
 * }}
 */
export async function exchangeMicrosoftCodeForTokens(options) {
  const {
    code,
    clientId,
    clientSecret,
    redirectUri
  } = options;

  if (!code || !clientId || !clientSecret || !redirectUri) {
    throw new Error('[Microsoft OAuth] Missing required options');
  }

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    scope: 'https://graph.microsoft.com/.default'
  });

  try {
    const response = await fetch(MICROSOFT_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body
    });

    if (!response.ok) {
      const error = await response.text();
      console.error(`[Microsoft OAuth] Exchange failed (${response.status}):`, error.slice(0, 500));
      throw new Error(`Token exchange failed: ${response.status}`);
    }

    const tokens = await response.json();
    return {
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expires_in: tokens.expires_in || 3600,
      scope: tokens.scope || 'https://graph.microsoft.com/.default'
    };
  } catch (error) {
    console.error('[Microsoft OAuth] Exchange error:', error.message);
    throw error;
  }
}

// ─── Microsoft Token Refresh ────────────────────────────────────────────────

/**
 * Refresh Microsoft access token.
 * 
 * @param {Object} options
 * @param {string} options.refreshToken  - Microsoft refresh token
 * @param {string} options.clientId      - Azure app registration client ID
 * @param {string} options.clientSecret  - Azure app registration client secret
 * 
 * @returns {{access_token: string, expires_in: number}}
 */
export async function refreshMicrosoftAccessToken(options) {
  const {
    refreshToken,
    clientId,
    clientSecret
  } = options;

  if (!refreshToken || !clientId || !clientSecret) {
    throw new Error('[Microsoft OAuth] Missing required options');
  }

  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
    scope: 'https://graph.microsoft.com/.default offline_access'
  });

  try {
    const response = await fetch(MICROSOFT_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body
    });

    if (!response.ok) {
      const error = await response.text();
      console.error(`[Microsoft OAuth] Refresh failed (${response.status}):`, error.slice(0, 500));

      if (response.status === 400 && error.includes('AADSTS700082')) {
        throw new Error('Refresh token expired');
      }
      throw new Error(`Token refresh failed: ${response.status}`);
    }

    const tokens = await response.json();
    return {
      access_token: tokens.access_token,
      expires_in: tokens.expires_in || 3600
    };
  } catch (error) {
    console.error('[Microsoft OAuth] Token refresh error:', error.message);
    throw error;
  }
}

// ─── Microsoft Token Revocation ─────────────────────────────────────────────

/**
 * Revoke Microsoft token.
 * 
 * @param {Object} options
 * @param {string} options.token         - Access or refresh token
 * @param {string} options.clientId      - Azure app registration client ID
 * @param {string} options.clientSecret  - Azure app registration client secret
 * 
 * @returns {boolean}
 */
export async function revokeMicrosoftToken(options) {
  const {
    token,
    clientId,
    clientSecret
  } = options;

  if (!token || !clientId || !clientSecret) {
    throw new Error('[Microsoft OAuth] Missing required options');
  }

  try {
    const body = new URLSearchParams({
      token,
      client_id: clientId,
      client_secret: clientSecret
    });

    await fetch(MICROSOFT_REVOKE_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body
    });

    console.log('[Microsoft OAuth] Token revoked');
    return true;
  } catch (error) {
    console.error('[Microsoft OAuth] Revocation error:', error.message);
    throw error;
  }
}

// ─── Microsoft Common Scopes ────────────────────────────────────────────────

export const MICROSOFT_SCOPES = {
  graph_default: 'https://graph.microsoft.com/.default',
  mail_read: 'Mail.Read',
  mail_send: 'Mail.Send',
  calendar_read: 'Calendar.Read',
  files_read: 'Files.Read.All',
  offline_access: 'offline_access'
};

/**
 * Build scope string for Microsoft API.
 * 
 * @param {string[]} scopes - Array of scope names
 * @returns {string}
 */
export function buildMicrosoftScope(scopes) {
  return scopes
    .map(s => MICROSOFT_SCOPES[s] || s)
    .join(' ')
    .trim();
}

export default {
  createMicrosoftAuthorizationUrl,
  exchangeMicrosoftCodeForTokens,
  refreshMicrosoftAccessToken,
  revokeMicrosoftToken,
  buildMicrosoftScope,
  MICROSOFT_SCOPES
};
