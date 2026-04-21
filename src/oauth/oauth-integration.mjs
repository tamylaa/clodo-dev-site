/**
 * OAuth Integration Utilities — Reusable helpers for all endpoints
 *
 * DO NOT EDIT DIRECTLY without updating src/oauth/CLAUDE.md and getting human sign-off.
 * Provides:
 *   - OAuth flow initialization
 *   - Callback processing
 *   - Error handling with user-friendly messages
 *   - Token status checking
 *   - Disconnection workflow
 *
 * Used by:
 *   - Shopify App (shopify-app/src/api/routes.mjs)
 *   - Cockpit Dashboard (src/workers/index.mjs)
 *   - Public Dashboard (dashboard.html + backend)
 */

import { TokenManager } from './token-manager.mjs';
import { TTL } from '../config/ttl.mjs';
import { APP_BRAND_DEFAULTS as PLATFORM_DEFAULTS } from '../config/app-brand.mjs';
import { getMessage } from '../config/i18n-messages.mjs';
import {
  OAUTH_DEFAULT_PROVIDER_LABEL,
  OAUTH_ERROR_FALLBACK_MESSAGE_KEY,
  OAUTH_ERROR_MESSAGE_KEY_BY_CODE,
} from '../config/oauth-error-constants.mjs';
import {
  initiateOAuth as initiateOAuthFlow,
  handleOAuthCallback as processOAuthCallback,
  handleOAuthStatus,
  handleOAuthDisconnect,
} from './oauth-callback-router.mjs';

// ─── OAuth Integration Wrapper ──────────────────────────────────────────────

/**
 * Unified OAuth integration for any endpoint.
 * Handles routing, error recovery, and logging.
 */
export class OAuthIntegration {
  /**
   * @param {Object} env           - Worker environment
   * @param {TenantContext} tenant - Tenant context or object with minimal props
   */
  constructor(env, tenant) {
    this.env = env;
    this.tenant = tenant;
  }

  /**
   * Initiate OAuth flow (commonly called from UI).
   *
   * @param {Object} options
   * @param {string} [options.provider='gsc']     - OAuth provider
   * @param {string} [options.returnUrl='/']      - Where to redirect after success
   * @returns {Promise<{authUrl: string, state: string, provider: string}>}
   */
  async initiate(options = {}) {
    const provider = options.provider || 'gsc';
    const rawReturnUrl = options.returnUrl || '/';

    // Prefer explicit appUrl from request origin (ensures redirect_uri matches browsing domain)
    const appUrl =
      options.appUrl ||
      this.tenant.getAppUrl?.() ||
      this.env.APP_URL ||
      PLATFORM_DEFAULTS.appUrlFallback;

    // Prevent open redirect — allow relative paths and same-origin absolute URLs.
    let returnUrl = '/';
    if (typeof rawReturnUrl === 'string') {
      const candidate = rawReturnUrl.trim();
      if (candidate.startsWith('/') && !candidate.startsWith('//')) {
        returnUrl = candidate;
      } else {
        try {
          const parsedReturnUrl = new URL(candidate);
          const appOrigin = new URL(appUrl).origin;
          if (parsedReturnUrl.origin === appOrigin) {
            returnUrl =
              `${parsedReturnUrl.pathname}${parsedReturnUrl.search}${parsedReturnUrl.hash}` || '/';
          }
        } catch {
          returnUrl = '/';
        }
      }
    }

    // Validate OAuth is enabled — try tenant config, then fallback to env directly
    let oauthConfig =
      this.tenant.getOAuthConfig?.(provider) || this.tenant.oauth?.google?.[provider];

    // Fallback: if tenant config returns null, check env directly for credentials
    if (!oauthConfig && this.env.GOOGLE_CLIENT_ID && this.env.GOOGLE_CLIENT_SECRET) {
      oauthConfig = {
        clientId: this.env.GOOGLE_CLIENT_ID,
        clientSecret: this.env.GOOGLE_CLIENT_SECRET,
        scopes: ['https://www.googleapis.com/auth/webmasters.readonly', 'openid', 'email'],
        provider,
      };
    }

    if (!oauthConfig) {
      throw new Error(
        `OAuth not configured or enabled for provider: ${provider}. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET as Wrangler secrets.`
      );
    }

    // Get client ID — getOAuthConfig returns resolved {clientId, clientSecret}
    const clientId = oauthConfig.clientId || this.env.GOOGLE_CLIENT_ID;
    if (!clientId) {
      throw new Error('Missing GOOGLE_CLIENT_ID');
    }

    // Create auth URL
    const { createAuthorizationUrl, generateRandomState } =
      await import('./google-oauth-handler.mjs');

    const state = generateRandomState();
    const redirectUri = `${appUrl}/api/oauth/google/callback`;

    // Generate URL with PKCE for web clients
    const { url, codeVerifier, codeChallenge } = await createAuthorizationUrl({
      clientId,
      redirectUri,
      scope: oauthConfig.scopes?.join(' ') || 'https://www.googleapis.com/auth/webmasters.readonly',
      state,
      usePKCE: false, // Set to true for SPA if needed
    });

    // Store state for CSRF validation (10-minute TTL)
    const stateKey = `oauth:state:${provider}:${this.tenant.siteId}:${state}`;
    const statePayload = {
      state,
      provider,
      siteId: this.tenant.siteId,
      returnUrl,
      appUrl,
      codeVerifier,
      createdAt: Date.now(),
      // Attribution — threaded from initial landing so conversion is attributable
      visitorId: options.visitorId || null,
      outboundRef: options.outboundRef || null,
    };
    const stateJson = JSON.stringify(statePayload);

    // Validate JSON before storing (defense against double-stringification)
    try {
      const check = JSON.parse(stateJson);
      if (!check.state || !check.provider) {
        throw new Error('State payload missing required fields after serialization');
      }
    } catch (serErr) {
      console.error(`[OAuth] State serialization validation failed:`, serErr.message);
      throw new Error(`OAuth state serialization failed: ${serErr.message}`);
    }

    console.log(`[OAuth] Storing state key: ${stateKey} (${stateJson.length} bytes)`);
    await (this.env.KV_SESSIONS || this.env.KV_ANALYTICS).put(stateKey, stateJson, {
      expirationTtl: TTL.OAUTH_STATE,
    });

    return { authUrl: url, state, provider };
  }

  /**
   * Process OAuth callback (called when Google redirects back with code).
   *
   * @param {Object} options
   * @param {string} options.code   - Authorization code from Google
   * @param {string} options.state  - State parameter from Google
   * @returns {Promise<{success: true, userId: string, returnUrl: string}>}
   */
  async handleCallback(options = {}) {
    const { code, state, error, errorDescription } = options;

    // User denied access
    if (error) {
      return {
        success: false,
        error,
        errorDescription,
      };
    }

    if (!code || !state) {
      throw new Error('Missing code or state in callback');
    }

    // Find and validate stored state
    const kvStore = this.env.KV_SESSIONS || this.env.KV_ANALYTICS;

    // Try to find matching state (search since we don't know provider from state alone)
    let storedStateData = null;
    let stateKey = null;

    // Try common providers
    for (const provider of ['gsc', 'drive', 'gmail']) {
      const key = `oauth:state:${provider}:${this.tenant.siteId}:${state}`;
      console.log(`[OAuth] Checking state key: ${key}`);
      try {
        // Use 'json' format flag to avoid manual JSON.parse issues
        const parsed = await kvStore.get(key, 'json');
        if (parsed && typeof parsed === 'object' && parsed.state) {
          storedStateData = parsed;
          stateKey = key;
          console.log(`[OAuth] ✓ Found valid state for provider: ${provider}`);
          break;
        } else if (parsed) {
          // Data exists but is not valid state object
          console.warn(
            `[OAuth] ⚠️  Key ${key} has invalid data type: ${typeof parsed}, value preview: ${String(parsed).slice(0, 80)}`
          );
          // Clean up corrupted entry
          await kvStore
            .delete(key)
            .catch((e) => console.error('[OAuth] Failed to delete invalid state key:', e.message));
        }
      } catch (parseErr) {
        // KV 'json' format throws on invalid JSON — log and clean up
        console.error(`[OAuth] ⚠️  Corrupted state data at ${key}:`, parseErr.message);
        // Try to read raw value for diagnostics
        try {
          const raw = await kvStore.get(key);
          console.error(`[OAuth] Raw value preview: ${String(raw).slice(0, 100)}`);
          await kvStore.delete(key);
          console.log(`[OAuth] Deleted corrupted state key: ${key}`);
        } catch (cleanErr) {
          console.error(`[OAuth] Cleanup failed for ${key}:`, cleanErr.message);
        }
        continue;
      }
    }

    if (!storedStateData) {
      console.error(
        `[OAuth] State validation failed. state=${state}, siteId=${this.tenant.siteId}`
      );
      throw new Error('Invalid or expired state (CSRF check failed)');
    }

    // Delete state (single-use)
    if (stateKey) {
      await kvStore.delete(stateKey);
    }

    const provider = storedStateData.provider;
    const returnUrl = storedStateData.returnUrl || '/';

    // Exchange code for tokens
    const { exchangeCodeForTokens } = await import('./google-oauth-handler.mjs');
    const oauthConfig =
      this.tenant.getOAuthConfig?.(provider) || this.tenant.oauth?.google?.[provider];

    // getOAuthConfig returns resolved {clientId, clientSecret}, or fallback to env directly
    const clientId = oauthConfig?.clientId || this.env.GOOGLE_CLIENT_ID;
    const clientSecret = oauthConfig?.clientSecret || this.env.GOOGLE_CLIENT_SECRET;
    // Use the appUrl stored during initiate (must match exactly for token exchange)
    // Fallback chain: stored state → request origin → tenant config → env
    const appUrl =
      storedStateData.appUrl ||
      options.appUrl ||
      this.tenant.getAppUrl?.() ||
      this.env.APP_URL ||
      PLATFORM_DEFAULTS.appUrlFallback;
    const redirectUri = `${appUrl}/api/oauth/google/callback`;

    const tokens = await exchangeCodeForTokens({
      code,
      clientId,
      clientSecret,
      redirectUri,
      codeVerifier: storedStateData.codeVerifier,
    });

    // Extract email from ID token
    const email = this._extractEmailFromToken(tokens.id_token);

    // Store encrypted tokens
    const manager = new TokenManager(this.env, this.tenant.siteId, provider);
    const storeResult = await manager.storeTokens({
      refreshToken: tokens.refresh_token,
      accessToken: tokens.access_token,
      expiresIn: tokens.expires_in,
      scope: tokens.scope,
      userId: email,
    });

    return {
      success: true,
      provider,
      userId: email || 'Connected',
      returnUrl,
      tokenBundle: storeResult.tokenBundle, // Pass through for user-scoped copy
    };
  }

  /**
   * Get OAuth connection status.
   *
   * @param {string} [provider='gsc']
   * @returns {Promise<{connected: boolean, userId?: string, expiresAt?: number, ...}>}
   */
  async getStatus(provider = 'gsc') {
    try {
      const manager = new TokenManager(this.env, this.tenant.siteId, provider);
      const status = await manager.getTokenStatus();
      return status;
    } catch (error) {
      console.error('[OAuthIntegration] Status check failed:', error.message);
      return { connected: false, error: error.message };
    }
  }

  /**
   * Disconnect (revoke and delete tokens).
   *
   * @param {string} [provider='gsc']
   * @returns {Promise<{disconnected: boolean, message: string}>}
   */
  async disconnect(provider = 'gsc') {
    try {
      const manager = new TokenManager(this.env, this.tenant.siteId, provider);
      const result = await manager.revokeAndDelete();
      return { disconnected: true, message: result.message };
    } catch (error) {
      console.error('[OAuthIntegration] Disconnect failed:', error.message);
      return { disconnected: false, error: error.message };
    }
  }

  /**
   * Get access token for API calls (auto-refreshes if needed).
   *
   * @param {string} [provider='gsc']
   * @returns {Promise<string>}
   */
  async getAccessToken(provider = 'gsc') {
    const manager = new TokenManager(this.env, this.tenant.siteId, provider);
    const oauthConfig =
      this.tenant.getOAuthConfig?.(provider) || this.tenant.oauth?.google?.[provider];

    const { accessToken } = await manager.getAccessToken({
      autoRefresh: true,
      oauthConfig: {
        clientId: oauthConfig?.clientId || this.env.GOOGLE_CLIENT_ID,
        clientSecret: oauthConfig?.clientSecret || this.env.GOOGLE_CLIENT_SECRET,
      },
    });

    return accessToken;
  }

  // ── Private Helpers ────────────────────────────────────────────────

  _extractEmailFromToken(idToken) {
    if (!idToken) {
      return null;
    }
    try {
      const parts = idToken.split('.');
      if (parts.length !== 3) {
        return null;
      }

      let payload = parts[1];
      payload += '='.repeat((4 - (payload.length % 4)) % 4);

      const json = JSON.parse(atob(payload));
      return json.email || null;
    } catch {
      return null;
    }
  }
}

// ─── Response Formatters ───────────────────────────────────────────────────

/**
 * Format success response for different content types.
 */
export function formatOAuthSuccessResponse(data, options = {}) {
  const format = options.format || 'json';
  const returnUrl = data.returnUrl || '/';

  if (format === 'html') {
    return {
      html: `<!DOCTYPE html>
        <html>
          <head>
            <style>
              body { 
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
                display: flex; align-items: center; justify-content: center;
                height: 100vh; background: #f5f5f5; margin: 0;
              }
              .container {
                background: white;
                padding: 40px;
                border-radius: 8px;
                box-shadow: 0 2px 8px rgba(0,0,0,0.1);
                text-align: center;
              }
              .success-icon { font-size: 3em; color: #22c55e; margin-bottom: 10px; }
              h2 { margin: 0 0 10px 0; color: #1f2937; }
              p { color: #6b7280; margin: 5px 0; }
              button {
                margin-top: 20px;
                padding: 10px 20px;
                background: #3b82f6;
                color: white;
                border: none;
                border-radius: 4px;
                cursor: pointer;
                font-size: 1em;
              }
              button:hover { background: #2563eb; }
            </style>
          </head>
          <body>
            <div class="container">
              <div class="success-icon">✓</div>
              <h2>Connected!</h2>
              <p>${data.provider === 'gsc' ? 'Google Search Console' : 'Service'} connected successfully.</p>
              <p style="font-size: 0.9em; color: #999;">User: ${escapeHtml(data.userId || 'Connected')}</p>
              <button onclick="proceed()">Continue</button>
            </div>
            <script>
              function proceed() {
                if (window.opener) {
                  window.opener.postMessage({type: 'oauth-success', data: JSON.parse('${escapeJsString(JSON.stringify(data))}')}, window.location.origin);
                  window.close();
                } else {
                  window.location.href = '${escapeJsString(returnUrl)}';
                }
              }
              setTimeout(proceed, 2000);
            </script>
          </body>
        </html>`,
      status: 200,
    };
  }

  // Default: JSON
  return {
    json: {
      success: true,
      provider: data.provider,
      userId: data.userId,
      returnUrl,
    },
    status: 200,
  };
}

/**
 * Format error response.
 */
export function formatOAuthErrorResponse(error, options = {}) {
  const format = options.format || 'json';
  const status = options.status || 400;
  const locale = options.locale || 'en';
  const providerLabel =
    options.providerLabel || error.providerLabel || OAUTH_DEFAULT_PROVIDER_LABEL;
  const messageKey =
    OAUTH_ERROR_MESSAGE_KEY_BY_CODE[error.code] || OAUTH_ERROR_FALLBACK_MESSAGE_KEY;

  const message = getMessage(messageKey, { provider: providerLabel }, locale);

  if (format === 'html') {
    return {
      html: `<!DOCTYPE html>
        <html>
          <head>
            <style>
              body {
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
                display: flex; align-items: center; justify-content: center;
                height: 100vh; background: #f5f5f5; margin: 0;
              }
              .container {
                background: white;
                padding: 40px;
                border-radius: 8px;
                box-shadow: 0 2px 8px rgba(0,0,0,0.1);
                text-align: center;
                max-width: 400px;
              }
              .error-icon { font-size: 3em; color: #ef4444; margin-bottom: 10px; }
              h2 { margin: 0 0 10px 0; color: #1f2937; }
              p { color: #6b7280; margin: 5px 0; }
              .details { font-size: 0.85em; color: #999; margin-top: 15px; }
              button {
                margin-top: 20px;
                padding: 10px 20px;
                background: #3b82f6;
                color: white;
                border: none;
                border-radius: 4px;
                cursor: pointer;
              }
              button:hover { background: #2563eb; }
            </style>
          </head>
          <body>
            <div class="container">
              <div class="error-icon">✕</div>
              <h2>Connection Failed</h2>
              <p>${escapeHtml(message)}</p>
              <div class="details">${escapeHtml(error.details || '')}</div>
              <button onclick="if(window.opener){window.close()}else{history.back()}">Close</button>
            </div>
          </body>
        </html>`,
      status,
    };
  }

  return {
    json: {
      success: false,
      error: error.code || 'oauth_error',
      message,
      details: error.details,
    },
    status,
  };
}

// ─── Helpers ───────────────────────────────────────────────────────────────

import { escapeHtml, escapeJsString } from '../utils/sanitize.mjs';

export default {
  OAuthIntegration,
  formatOAuthSuccessResponse,
  formatOAuthErrorResponse,
};
