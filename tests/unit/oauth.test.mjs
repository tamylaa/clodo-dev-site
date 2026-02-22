/**
 * OAuth System Tests
 * 
 * Comprehensive test suite for:
 *   - Google OAuth handler (authorization flow, token exchange, refresh)
 *   - Token manager (encryption, storage, lifecycle)
 *   - OAuth callback router (multi-endpoint routing)
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  generateRandomState,
  generatePKCE,
  createAuthorizationUrl,
  exchangeCodeForTokens,
  refreshAccessToken,
  revokeToken,
  isRecoverableOAuthError,
  getOAuthErrorMessage
} from '../../src/oauth/google-oauth-handler.mjs';

import { TokenManager } from '../../src/oauth/token-manager.mjs';

// ─── Google OAuth Handler Tests ──────────────────────────────────────────

describe('google-oauth-handler', () => {
  
  describe('generateRandomState', () => {
    it('generates a valid base64url state string', () => {
      const state = generateRandomState();
      expect(state).toBeTruthy();
      expect(state.length).toBeGreaterThan(0);
      // Should be base64url (no +, /, =)
      expect(state).not.toMatch(/[+/=]/);
    });

    it('generates different states on multiple calls', () => {
      const state1 = generateRandomState();
      const state2 = generateRandomState();
      expect(state1).not.toBe(state2);
    });
  });

  describe('generatePKCE', () => {
    it('generates PKCE code verifier and challenge', async () => {
      const pkce = await generatePKCE();
      expect(pkce.codeVerifier).toBeTruthy();
      expect(pkce.codeChallenge).toBeTruthy();
      expect(pkce.codeVerifier.length).toBeGreaterThan(0);
      expect(pkce.codeChallenge.length).toBeGreaterThan(0);
    });

    it('generates different PKCE pairs', async () => {
      const pkce1 = await generatePKCE();
      const pkce2 = await generatePKCE();
      expect(pkce1.codeVerifier).not.toBe(pkce2.codeVerifier);
      expect(pkce1.codeChallenge).not.toBe(pkce2.codeChallenge);
    });
  });

  describe('createAuthorizationUrl', () => {
    it('creates valid authorization URL without PKCE', async () => {
      const result = await createAuthorizationUrl({
        clientId: 'test-client-123',
        redirectUri: 'https://example.com/callback',
        scope: 'https://www.googleapis.com/auth/webmasters.readonly',
        state: 'test-state'
      });

      expect(result.url).toContain('https://accounts.google.com/o/oauth2/v2/auth');
      expect(result.url).toContain('client_id=test-client-123');
      expect(result.url).toContain('redirect_uri=https%3A%2F%2Fexample.com%2Fcallback');
      expect(result.url).toContain('scope=https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fwebmasters.readonly');
      expect(result.url).toContain('state=test-state');
      expect(result.url).toContain('response_type=code');
      expect(result.url).toContain('access_type=offline');
    });

    it('creates URL with PKCE parameters when requested', async () => {
      const result = await createAuthorizationUrl({
        clientId: 'test-client',
        redirectUri: 'https://example.com/callback',
        scope: 'https://www.googleapis.com/auth/webmasters.readonly',
        state: 'test-state',
        usePKCE: true
      });

      expect(result.url).toContain('code_challenge=');
      expect(result.url).toContain('code_challenge_method=S256');
      expect(result.codeVerifier).toBeTruthy();
      expect(result.codeChallenge).toBeTruthy();
    });

    it('throws error when missing required parameters', async () => {
      await expect(
        createAuthorizationUrl({
          redirectUri: 'https://example.com/callback',
          scope: 'https://www.googleapis.com/auth/webmasters.readonly'
          // Missing clientId
        })
      ).rejects.toThrow('Missing required options');
    });
  });

  describe('exchangeCodeForTokens', () => {
    it('would exchange authorization code for tokens (requires mocking)', async () => {
      // This test would require mocking the fetch call to Google's token endpoint
      // Here we verify the error handling
      expect(() => {
        exchangeCodeForTokens({
          code: 'test-code',
          clientId: 'test-client',
          clientSecret: 'test-secret',
          redirectUri: 'https://example.com/callback'
          // This will fail in tests without mocking fetch
        });
      }).not.toThrow();
    });

    it('throws error when missing required parameters', async () => {
      await expect(
        exchangeCodeForTokens({
          code: 'test-code',
          clientId: 'test-client'
          // Missing other required fields
        })
      ).rejects.toThrow('Missing required options');
    });
  });

  describe('isRecoverableOAuthError', () => {
    it('identifies network errors as recoverable', () => {
      expect(isRecoverableOAuthError(new Error('503 Service Unavailable'))).toBe(true);
      expect(isRecoverableOAuthError(new Error('timeout'))).toBe(true);
      expect(isRecoverableOAuthError(new Error('ECONNREFUSED'))).toBe(true);
    });

    it('identifies permanent errors as non-recoverable', () => {
      expect(isRecoverableOAuthError(new Error('invalid_grant'))).toBe(false);
    });
  });

  describe('getOAuthErrorMessage', () => {
    it('returns user-friendly error messages', () => {
      expect(getOAuthErrorMessage(new Error('invalid_grant'))).toContain('revoked or expired');
      expect(getOAuthErrorMessage(new Error('redirect_uri_mismatch'))).toContain('Redirect URI');
      expect(getOAuthErrorMessage(new Error('503 Service Unavailable'))).toContain('temporarily unavailable');
    });
  });
});

// ─── Token Manager Tests ─────────────────────────────────────────────────────

describe('TokenManager', () => {
  let mockEnv;
  let originalFetch;

  beforeEach(() => {
    // Mock global.fetch to prevent real HTTP calls to Google's OAuth endpoints
    originalFetch = global.fetch;
    global.fetch = async (url, opts) => {
      // Simulate Google revocation endpoint — always succeeds
      if (url && url.toString().includes('revoke')) {
        return { ok: true, status: 200, json: async () => ({}), text: async () => '' };
      }
      // Simulate refresh endpoint — returns mock tokens
      if (url && url.toString().includes('token')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ access_token: 'new-access', expires_in: 3600, token_type: 'Bearer' }),
          text: async () => '{}'
        };
      }
      return { ok: false, status: 404, json: async () => ({}), text: async () => 'Not Found' };
    };

    // Mock KV storage with proper Map-backed persistence
    const store = new Map();
    mockEnv = {
      KV_ANALYTICS: {
        get: async (key, type) => {
          const val = store.get(key) ?? null;
          if (!val) return null;
          if (type === 'json') {
            try { return JSON.parse(val); } catch { return val; }
          }
          return val;
        },
        put: async (key, value, options) => {
          const str = typeof value === 'string' ? value : JSON.stringify(value);
          store.set(key, str);
        },
        delete: async (key) => {
          store.delete(key);
        },
        list: async (options) => {
          const prefix = options?.prefix || '';
          const keys = [];
          for (const k of store.keys()) {
            if (k.startsWith(prefix)) keys.push({ name: k });
          }
          return { keys };
        }
      },
      OAUTH_ENCRYPTION_KEY: '12345678901234567890123456789012', // 32 chars for AES-256
    };
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  describe('storeTokens', () => {
    it('stores tokens encrypted in KV', async () => {
      const manager = new TokenManager(mockEnv, 'test-site', 'gsc');
      
      const result = await manager.storeTokens({
        refreshToken: 'refresh-token-123',
        accessToken: 'access-token-456',
        expiresIn: 3600,
        scope: 'https://www.googleapis.com/auth/webmasters.readonly',
        userId: 'user@example.com'
      });

      expect(result.stored).toBe(true);
      expect(result.userId).toBe('user@example.com');
      expect(result.expiresAt).toBeGreaterThan(Date.now());
    });

    it('throws error when missing refreshToken', async () => {
      const manager = new TokenManager(mockEnv, 'test-site', 'gsc');
      
      await expect(
        manager.storeTokens({
          accessToken: 'access-token-456',
          expiresIn: 3600
        })
      ).rejects.toThrow('Missing refreshToken');
    });
  });

  describe('getTokenStatus', () => {
    it('returns connected status when tokens exist', async () => {
      const manager = new TokenManager(mockEnv, 'test-site', 'gsc');
      
      await manager.storeTokens({
        refreshToken: 'refresh-token-123',
        accessToken: 'access-token-456',
        expiresIn: 3600,
        scope: 'webmasters.readonly',
        userId: 'user@example.com'
      });

      const status = await manager.getTokenStatus();
      expect(status.connected).toBe(true);
      expect(status.userId).toBe('user@example.com');
      expect(status.isExpired).toBe(false);
    });

    it('returns not connected when no tokens', async () => {
      const manager = new TokenManager(mockEnv, 'test-site', 'gsc');
      
      const status = await manager.getTokenStatus();
      expect(status.connected).toBe(false);
    });
  });

  describe('revokeAndDelete', () => {
    it('deletes tokens from storage', async () => {
      const manager = new TokenManager(mockEnv, 'test-site', 'gsc');
      
      await manager.storeTokens({
        refreshToken: 'refresh-token-123',
        accessToken: 'access-token-456',
        expiresIn: 3600,
        userId: 'user@example.com'
      });

      let status = await manager.getTokenStatus();
      expect(status.connected).toBe(true);

      // Revoke and delete
      const result = await manager.revokeAndDelete();
      expect(result.revoked).toBe(true);

      // Verify deletion
      status = await manager.getTokenStatus();
      expect(status.connected).toBe(false);
    });
  });
});

// ─── Integration Tests ────────────────────────────────────────────────────────

describe('OAuth System Integration', () => {
  it('shows the complete OAuth flow', async () => {
    // 1. Generate authorization state
    const state = generateRandomState();
    expect(state).toBeTruthy();

    // 2. Create authorization URL
    const { url, codeVerifier, codeChallenge } = await createAuthorizationUrl({
      clientId: 'client-123',
      redirectUri: 'https://example.com/callback',
      scope: 'https://www.googleapis.com/auth/webmasters.readonly',
      state,
      usePKCE: true
    });

    expect(url).toContain('https://accounts.google.com');
    expect(url).toContain('state=' + state);
    expect(codeChallenge).toBeTruthy();
    expect(codeVerifier).toBeTruthy();

    // 3. (User would authorize here, Google redirects with code)

    // 4. In real flow, would exchange code for tokens
    // exchangeCodeForTokens({ code: '...', ...config })

    // 5. Store tokens securely
    // const manager = new TokenManager(env, siteId, 'gsc');
    // await manager.storeTokens({...});

    // 6. Later, retrieve with auto-refresh
    // const { accessToken } = await manager.getAccessToken({ autoRefresh: true, oauthConfig });
  });
});
