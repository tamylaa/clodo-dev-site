/**
 * OAuth Token Manager — Secure Token Lifecycle Management
 *
 * Responsibility:
 *   - Encrypt tokens at rest (AES-GCM via Wrangler Secrets)
 *   - Store tokens in KV with tenant scoping
 *   - Auto-refresh tokens before expiry (10% buffer)
 *   - Track revocation status
 *   - Support multiple OAuth apps (test vs. prod)
 *   - Audit logging
 *
 * Storage Structure (per tenant):
 *   `{siteId}:oauth:google:tokens`        → Encrypted token bundle
 *   `{siteId}:oauth:google:metadata`      → Connection metadata
 *   `{siteId}:oauth:google:refresh-state` → Refresh job tracking
 *
 * Usage:
 *   import { TokenManager } from './token-manager.mjs';
 *
 *   const manager = new TokenManager(env, siteId);
 *
 *   // Store new tokens from OAuth callback
 *   await manager.storeTokens({
 *     refreshToken: tokens.refresh_token,
 *     accessToken: tokens.access_token,
 *     expiresIn: tokens.expires_in,
 *     scope: tokens.scope,
 *     userId: 'user@example.com'  // from Google ID token
 *   });
 *
 *   // Get current access token (auto-refresh if needed)
 *   const accessToken = await manager.getAccessToken({ autoRefresh: true });
 *
 *   // Disconnect and revoke tokens
 *   await manager.revokeAndDelete();
 */

import {
  refreshAccessToken as refreshTokenWithGoogle,
  revokeToken as revokeTokenWithGoogle,
  isRecoverableOAuthError,
  getOAuthErrorMessage,
} from './google-oauth-handler.mjs';
import { TTL, TTL_MS, TOKEN_DEFAULTS } from '../config/ttl.mjs';

// ─── Token Manager Class ────────────────────────────────────────────────────

export class TokenManager {
  /**
   * @param {Object} env              - Worker environment bindings
   * @param {string} siteId           - Tenant ID for KV scoping
   * @param {string} [provider='gsc'] - 'gsc', 'drive', etc.
   */
  constructor(env, siteId, provider = 'gsc') {
    this.env = env;
    this.siteId = siteId;
    this.provider = provider;
    this.kvPrefix = `${siteId}:oauth:${provider}`;
  }

  /**
   * Store OAuth tokens after successful authorization code exchange.
   *
   * @param {Object} token
   * @param {string} token.refreshToken        - OAuth refresh token (long-lived)
   * @param {string} token.accessToken         - Access token (short-lived)
   * @param {number} token.expiresIn           - Seconds until expiry
   * @param {string} token.scope               - Granted scopes
   * @param {string} [token.userId]            - User identifier (from ID token)
   * @param {Object} [token.metadata]          - Additional context
   *
   * @returns {Promise<{stored: true, expiresAt: number}>}
   */
  async storeTokens(token) {
    const { refreshToken, accessToken, expiresIn = 3600, scope, userId, metadata = {} } = token;

    if (!refreshToken || !accessToken) {
      throw new Error('[TokenManager] Missing refreshToken or accessToken');
    }

    const now = Date.now();
    const expiresAt = now + expiresIn * 1000;

    // Encrypt sensitive data
    const encryptedTokens = await this._encryptTokens({
      refreshToken,
      accessToken,
    });

    // Validate encryptedTokens is a string (not already stringified)
    if (typeof encryptedTokens !== 'string') {
      throw new Error(
        `[TokenManager] Encryption error: encryptedTokens must be string, got ${typeof encryptedTokens}`
      );
    }

    // Store encrypted tokens
    const tokenData = {
      encryptedTokens, // ✅ Already a string, will NOT be double-stringified
      expiresAt,
      scope,
      userId: userId || 'unknown',
      connectedAt: new Date().toISOString(),
      refreshFailures: 0,
      lastRefreshedAt: now,
      metadata,
    };

    const tokenBundle = JSON.stringify(tokenData);

    // Sanity check: verify JSON is valid before storing
    try {
      JSON.parse(tokenBundle);
    } catch (checkErr) {
      throw new Error(`[TokenManager] Failed to serialize tokens: ${checkErr.message}`);
    }

    await this.env.KV_ANALYTICS.put(
      `${this.kvPrefix}:tokens`,
      tokenBundle,
      { expirationTtl: TTL.OAUTH_TOKEN } // 1 year (refresh token TTL)
    );

    console.log(`[TokenManager] ✓ Tokens stored for ${this.siteId}/${this.provider}`);

    return {
      stored: true,
      expiresAt,
      userId,
      tokenBundle, // Serialized JSON — avoids KV re-read (eventual consistency)
    };
  }

  /**
   * Retrieve and decrypt the current access token.
   * Automatically refreshes if expiry is within 10% of remaining time.
   *
   * @param {Object} options
   * @param {boolean} [options.autoRefresh=true] - Auto-refresh if near expiry
   * @param {Object} [options.oauthConfig]       - Required if autoRefresh=true
   *
   * @returns {Promise<{accessToken: string, expiresAt: number}>}
   *
   * @throws {Error} If tokens not found or refresh fails permanently
   */
  async getAccessToken(options = {}) {
    const { autoRefresh = true, oauthConfig } = options;

    try {
      const rawTokenData = await this.env.KV_ANALYTICS.get(`${this.kvPrefix}:tokens`, 'json');

      const tokenData = await this._normalizeTokenData(rawTokenData);

      if (!tokenData) {
        throw new Error(`[TokenManager] No tokens found for ${this.siteId}/${this.provider}`);
      }

      // Validate token data structure
      if (typeof tokenData !== 'object' || tokenData === null) {
        throw new Error(
          `[TokenManager] Invalid token data format (expected object, got ${typeof tokenData})`
        );
      }

      if (!tokenData.encryptedTokens || typeof tokenData.encryptedTokens !== 'string') {
        throw new Error(`[TokenManager] Missing or invalid encryptedTokens field`);
      }

      const now = Date.now();
      const timeToExpiry = tokenData.expiresAt - now;

      // Calculate 10% of original token lifetime as renewal buffer.
      // Clamp to [60s, 600s] to guard against:
      //   - Missing connectedAt → fallback to (expiresAt - 1h) so lifetime ≈ 1h → threshold = 6min
      //   - connectedAt = 0 or epoch mismatch → threshold would be astronomically large (Bug #3)
      // Without the clamp, a threshold > token lifetime causes immediate infinite refresh loops.
      /** @type {number} Raw threshold in ms before clamping */
      const rawThreshold = tokenData.expiresAt
        ? (tokenData.expiresAt -
            (tokenData.connectedAt
              ? Date.parse(tokenData.connectedAt)
              : tokenData.expiresAt - TTL_MS.ONE_HOUR)) *
          0.1
        : TOKEN_DEFAULTS.RENEWAL_BUFFER_MS;
      const renewalThreshold = Math.min(Math.max(rawThreshold, 60000), 600000);

      // Need to refresh if within 10% of original expiry window
      if (autoRefresh && timeToExpiry < renewalThreshold && oauthConfig) {
        try {
          const { decryptedTokens } = await this._getDecryptedTokens(tokenData);
          await this._refreshTokens(tokenData, decryptedTokens, oauthConfig);
        } catch (error) {
          console.error('[TokenManager] Auto-refresh failed:', error.message);
          if (!isRecoverableOAuthError(error)) {
            // Permanent failure (e.g., token revoked)
            throw error;
          }
          // Recoverable error - continue with existing token if not yet expired
          if (timeToExpiry < 0) {
            throw new Error('[TokenManager] Token expired and refresh failed');
          }
        }
      }

      const { decryptedTokens } = await this._getDecryptedTokens(tokenData);

      return {
        accessToken: decryptedTokens.accessToken,
        expiresAt: tokenData.expiresAt,
        userId: tokenData.userId,
        scope: tokenData.scope,
      };
    } catch (error) {
      if (
        error.message.includes('Failed to parse decrypted JSON') ||
        error.message.includes('Double-stringified')
      ) {
        console.error('[TokenManager] ⚠️  KV Corruption Detected:', error.message);
        console.error(
          `[TokenManager] This likely indicates double-stringified or corrupted token data in KV.`
        );
        console.error(
          `[TokenManager] Consider clearing KV_ANALYTICS:${this.kvPrefix}:tokens and re-authenticating.`
        );
      }
      throw error;
    }
  }

  /**
   * Get token status without retrieving sensitive data.
   *
   * @returns {Promise<{connected: boolean, userId: string, expiresAt: number, scope: string, connectedAt: string}>}
   */
  async getTokenStatus() {
    const rawTokenData = await this.env.KV_ANALYTICS.get(`${this.kvPrefix}:tokens`, 'json');
    const tokenData = await this._normalizeTokenData(rawTokenData);

    if (!tokenData) {
      return { connected: false };
    }

    const now = Date.now();
    const isExpired = tokenData.expiresAt < now;

    return {
      connected: true,
      userId: tokenData.userId,
      expiresAt: tokenData.expiresAt,
      isExpired,
      scope: tokenData.scope,
      connectedAt: tokenData.connectedAt,
      refreshFailures: tokenData.refreshFailures || 0,
      lastRefreshError: tokenData.lastRefreshError || null,
      lastRefreshErrorAt: tokenData.lastRefreshErrorAt || null,
    };
  }

  /**
   * Revoke tokens and delete from storage (disconnect account).
   *
   * @returns {Promise<{revoked: boolean, message: string}>}
   */
  async revokeAndDelete() {
    try {
      const tokenData = await this.env.KV_ANALYTICS.get(`${this.kvPrefix}:tokens`, 'json');

      if (!tokenData) {
        console.log(`[TokenManager] No tokens to revoke for ${this.siteId}/${this.provider}`);
        return { revoked: false, message: 'No tokens found' };
      }

      // Decrypt and revoke refresh token
      const { decryptedTokens } = await this._getDecryptedTokens(tokenData);

      try {
        await revokeTokenWithGoogle({ token: decryptedTokens.refreshToken });
      } catch (error) {
        console.warn('[TokenManager] Refresh token revocation failed (continuing):', error.message);
        // Continue deletion even if revocation fails
      }

      // Delete from KV
      await this.env.KV_ANALYTICS.delete(`${this.kvPrefix}:tokens`);
      await this.env.KV_ANALYTICS.delete(`${this.kvPrefix}:metadata`);
      await this.env.KV_ANALYTICS.delete(`${this.kvPrefix}:refresh-state`);

      console.log(
        `[TokenManager] ✓ Tokens revoked and deleted for ${this.siteId}/${this.provider}`
      );

      return {
        revoked: true,
        message: 'Tokens revoked and deleted',
      };
    } catch (error) {
      console.error('[TokenManager] Revoke and delete failed:', error.message);
      throw error;
    }
  }

  /**
   * Force synchronous token refresh (admin operation).
   *
   * @param {Object} oauthConfig
   * @param {string} oauthConfig.clientId
   * @param {string} oauthConfig.clientSecret
   *
   * @returns {Promise<{refreshed: boolean, newExpiresAt: number}>}
   */
  async forceRefresh(oauthConfig) {
    const tokenData = await this.env.KV_ANALYTICS.get(`${this.kvPrefix}:tokens`, 'json');

    if (!tokenData) {
      throw new Error(`[TokenManager] No tokens found for refresh`);
    }

    const { decryptedTokens } = await this._getDecryptedTokens(tokenData);
    await this._refreshTokens(tokenData, decryptedTokens, oauthConfig);

    const updated = await this.env.KV_ANALYTICS.get(`${this.kvPrefix}:tokens`, 'json');

    return {
      refreshed: true,
      newExpiresAt: updated.expiresAt,
    };
  }

  // ── Private Helper Methods ──────────────────────────────────────────────

  /**
   * Encrypt tokens using AES-GCM.
   * Encryption key comes from Wrangler Secrets.
   *
   * @private
   */
  async _encryptTokens(tokens) {
    const key = await this._getEncryptionKey();
    const iv = crypto.getRandomValues(new Uint8Array(12)); // 96-bit IV for GCM

    const algOptions = {
      name: 'AES-GCM',
      iv,
    };

    const plaintext = JSON.stringify(tokens);
    const encoded = new TextEncoder().encode(plaintext);

    const ciphertext = await crypto.subtle.encrypt(algOptions, key, encoded);

    // Return IV + ciphertext (IV needed for decryption)
    const combined = new Uint8Array(iv.length + ciphertext.byteLength);
    combined.set(iv, 0);
    combined.set(new Uint8Array(ciphertext), iv.length);

    return btoa(String.fromCharCode(...combined));
  }

  /**
   * Decrypt tokens using AES-GCM.
   *
   * @private
   */
  async _decryptTokens(encrypted) {
    try {
      // Validate encrypted data format
      if (!encrypted || typeof encrypted !== 'string') {
        throw new Error(`[TokenManager] Invalid encrypted data format: ${typeof encrypted}`);
      }

      const key = await this._getEncryptionKey();

      // Decode base64
      let combined;
      try {
        combined = Uint8Array.from(atob(encrypted), (c) => c.charCodeAt(0));
      } catch (decodeErr) {
        throw new Error(`[TokenManager] Failed to decode base64: ${decodeErr.message}`);
      }

      // Extract IV (first 12 bytes) and ciphertext
      const iv = combined.slice(0, 12);
      const ciphertext = combined.slice(12);

      if (iv.length !== 12 || ciphertext.length === 0) {
        throw new Error(
          `[TokenManager] Invalid encrypted data structure: IV=${iv.length}B, ciphertext=${ciphertext.length}B`
        );
      }

      const algOptions = {
        name: 'AES-GCM',
        iv,
      };

      const plaintext = await crypto.subtle.decrypt(algOptions, key, ciphertext);
      const text = new TextDecoder().decode(plaintext);

      // Validate JSON format before parsing
      if (typeof text !== 'string' || text.trim().length === 0) {
        throw new Error(`[TokenManager] Decrypted text is empty or invalid`);
      }

      // Check for double-stringification (data starting with '"')
      if (text.startsWith('"') && text.endsWith('"')) {
        console.warn(
          `[TokenManager] ⚠️  Double-stringified tokens detected (starts/ends with quotes)`
        );
        // Try to parse as if it were double-stringified
        try {
          const parsed = JSON.parse(text);
          if (typeof parsed === 'string') {
            console.warn(`[TokenManager] Recovering from double-stringification...`);
            return JSON.parse(parsed);
          }
          return parsed;
        } catch (recoveryErr) {
          throw new Error(
            `[TokenManager] Failed to parse decrypted text (possibly corrupted): ${text.slice(0, 100)}`
          );
        }
      }

      try {
        return JSON.parse(text);
      } catch (parseErr) {
        throw new Error(
          `[TokenManager] Failed to parse decrypted JSON (${text.slice(0, 50)}...): ${parseErr.message}`
        );
      }
    } catch (error) {
      console.error('[TokenManager] Decryption failed:', error.message);
      throw error;
    }
  }

  /**
   * Get decrypted tokens from stored token data.
   *
   * @private
   */
  async _getDecryptedTokens(tokenData) {
    const decryptedTokens = await this._decryptTokens(tokenData.encryptedTokens);
    return { decryptedTokens };
  }

  /**
   * Normalize and repair legacy token storage formats.
   *
   * @private
   */
  async _normalizeTokenData(tokenData) {
    if (!tokenData || typeof tokenData !== 'object') {
      return tokenData;
    }

    // Current format already valid.
    if (typeof tokenData.encryptedTokens === 'string') {
      return tokenData;
    }

    // Legacy nested format: { tokens: { encryptedTokens, ... }, ... }
    if (tokenData.tokens && typeof tokenData.tokens.encryptedTokens === 'string') {
      const normalized = {
        ...tokenData,
        ...tokenData.tokens,
      };
      delete normalized.tokens;
      await this.env.KV_ANALYTICS.put(`${this.kvPrefix}:tokens`, JSON.stringify(normalized), {
        expirationTtl: TTL.OAUTH_TOKEN,
      });
      return normalized;
    }

    const legacyRefreshToken = tokenData.refreshToken || tokenData.refresh_token;
    const legacyAccessToken = tokenData.accessToken || tokenData.access_token;

    // Legacy plaintext format: { refreshToken, accessToken, ... } or snake_case variants.
    if (legacyRefreshToken && legacyAccessToken) {
      const connectedAt = tokenData.connectedAt || new Date().toISOString();
      const expiresAt =
        typeof tokenData.expiresAt === 'number' && Number.isFinite(tokenData.expiresAt)
          ? tokenData.expiresAt
          : typeof tokenData.expiry_date === 'number' && Number.isFinite(tokenData.expiry_date)
            ? tokenData.expiry_date
            : Date.now() + TTL_MS.ONE_HOUR;

      const encryptedTokens = await this._encryptTokens({
        refreshToken: legacyRefreshToken,
        accessToken: legacyAccessToken,
      });

      const normalized = {
        ...tokenData,
        encryptedTokens,
        expiresAt,
        connectedAt,
        refreshFailures: tokenData.refreshFailures || 0,
        lastRefreshedAt: tokenData.lastRefreshedAt || Date.now(),
      };

      delete normalized.refreshToken;
      delete normalized.accessToken;
      delete normalized.refresh_token;
      delete normalized.access_token;
      delete normalized.expiry_date;
      delete normalized.token_type;

      await this.env.KV_ANALYTICS.put(`${this.kvPrefix}:tokens`, JSON.stringify(normalized), {
        expirationTtl: TTL.OAUTH_TOKEN,
      });
      return normalized;
    }

    return tokenData;
  }

  /**
   * Get symmetric encryption key from Wrangler Secrets.
   * Falls back to env.OAUTH_ENCRYPTION_KEY if available.
   *
   * @private
   */
  async _getEncryptionKey() {
    // Get key from secret (should be 32 bytes for AES-256)
    const keyString = this.env.OAUTH_ENCRYPTION_KEY;

    if (!keyString) {
      throw new Error('[TokenManager] Missing OAUTH_ENCRYPTION_KEY secret');
    }

    // Import as raw key — parse hex string to actual bytes
    let keyBytes;
    if (/^[0-9a-f]{64}$/i.test(keyString)) {
      // Hex-encoded 256-bit key (64 hex chars = 32 bytes)
      keyBytes = new Uint8Array(32);
      for (let i = 0; i < 32; i++) {
        keyBytes[i] = parseInt(keyString.slice(i * 2, i * 2 + 2), 16);
      }
    } else {
      // Raw string fallback — take first 32 bytes
      keyBytes = new TextEncoder().encode(keyString.slice(0, 32));
    }

    return crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, [
      'encrypt',
      'decrypt',
    ]);
  }

  /**
   * Refresh access token using refresh token.
   * Updates stored token data on success.
   *
   * @private
   */
  async _refreshTokens(tokenData, decryptedTokens, oauthConfig) {
    const { clientId, clientSecret } = oauthConfig;

    if (!clientId || !clientSecret) {
      throw new Error('[TokenManager] Missing OAuth config for refresh');
    }

    try {
      const newTokens = await refreshTokenWithGoogle({
        refreshToken: decryptedTokens.refreshToken,
        clientId,
        clientSecret,
      });

      // Encrypt new access token and update storage
      const updated = {
        ...tokenData,
        encryptedTokens: await this._encryptTokens({
          refreshToken: decryptedTokens.refreshToken, // Refresh token unchanged
          accessToken: newTokens.access_token,
        }),
        expiresAt: Date.now() + newTokens.expires_in * 1000,
        lastRefreshedAt: Date.now(),
        refreshFailures: 0,
      };

      await this.env.KV_ANALYTICS.put(`${this.kvPrefix}:tokens`, JSON.stringify(updated), {
        expirationTtl: TTL.OAUTH_TOKEN,
      });

      console.log(`[TokenManager] ✓ Token refreshed for ${this.siteId}/${this.provider}`);
    } catch (error) {
      // Track refresh failures for monitoring
      const updated = {
        ...tokenData,
        refreshFailures: (tokenData.refreshFailures || 0) + 1,
        lastRefreshErrorAt: new Date().toISOString(),
        lastRefreshError: error.message,
      };

      await this.env.KV_ANALYTICS.put(`${this.kvPrefix}:tokens`, JSON.stringify(updated), {
        expirationTtl: TTL.OAUTH_TOKEN,
      });

      console.error(`[TokenManager] Token refresh failed:`, error.message);
      throw error;
    }
  }
}

export default TokenManager;
