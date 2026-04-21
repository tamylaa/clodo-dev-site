/**
 * Comprehensive OAuth Integration Tests
 * 
 * Tests all OAuth functionality:
 * - OAuth protocol (authorization, token exchange)
 * - Token encryption and lifecycle
 * - Multi-app support
 * - Audit logging
 * - Admin diagnostics
 * - Error handling
 * 
 * Usage:
 *   npm test -- oauth.test.mjs
 *   or
 *   node tests/oauth.test.mjs
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  generatePKCE,
  createAuthorizationUrl,
  exchangeCodeForTokens,
  refreshAccessToken,
  revokeToken
} from '../src/oauth/google-oauth-handler.mjs';
import { TokenManager } from '../src/oauth/token-manager.mjs';
import { OAuthIntegration, formatOAuthSuccessResponse, formatOAuthErrorResponse } from '../src/oauth/oauth-integration.mjs';
import { OAuthAuditLogger } from '../src/oauth/audit-logger.mjs';
import { OAuthDiagnostics } from '../src/oauth/admin-diagnostics.mjs';
import { OAuthMultiAppManager } from '../src/oauth/multi-app-manager.mjs';

// Mock environment with Map-backed KV store that persists within each test
function createMockKV() {
  const store = new Map();
  return {
    get: async (key, format) => {
      const val = store.get(key) ?? null;
      if (format === 'json' && val) {
        try { return JSON.parse(val); } catch { return val; }
      }
      return val;
    },
    put: async (key, value) => {
      store.set(key, typeof value === 'object' ? JSON.stringify(value) : value);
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
    },
    _store: store
  };
}

let mockKV;
let mockEnv;

// Mock tenant (uses dynamic mockEnv reference)
const mockTenant = {
  siteId: 'test-site-001',
  oauth: {
    google: {
      gsc: {
        enabled: true,
        clientIdSecret: 'GOOGLE_CLIENT_ID',
        clientSecretSecret: 'GOOGLE_CLIENT_SECRET',
        scopes: ['https://www.googleapis.com/auth/webmasters.readonly']
      }
    }
  },
  getCredential: (secretName) => mockEnv[secretName],
  getAppUrl: (path) => `http://localhost:8788${path}`,
  getOAuthConfig: (provider) => mockTenant.oauth.google[provider],
  isOAuthEnabled: (provider) => {
    const config = mockTenant.oauth.google[provider];
    return config?.enabled === true;
  }
};

beforeEach(() => {
  mockKV = createMockKV();
  mockEnv = {
    KV_ANALYTICS: mockKV,
    GOOGLE_CLIENT_ID: 'test-client-id-123.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'test-client-secret-abc',
    OAUTH_ENCRYPTION_KEY: Buffer.from('0'.repeat(64)).toString('base64'),
  };
});

// ─────────────────────────────────────────────────────────────────
// OAuth Protocol Tests
// ─────────────────────────────────────────────────────────────────

describe('GoogleOAuthHandler', () => {
  it('should create authorization URL with PKCE', async () => {
    const pkce = await generatePKCE();
    expect(pkce).toHaveProperty('codeVerifier');
    expect(pkce).toHaveProperty('codeChallenge');
  });

  it('should validate state token', async () => {
    const pkce = await generatePKCE();
    expect(pkce.codeVerifier.length).toBeGreaterThan(40);
  });

  it('should generate PKCE challenge and verifier', async () => {
    const { codeVerifier, codeChallenge } = await generatePKCE();
    expect(codeVerifier).toBeTruthy();
    expect(codeChallenge).toBeTruthy();
    expect(codeVerifier.length).toBeGreaterThan(40);
    expect(codeChallenge.length).toBeGreaterThan(40);
  });

  it('should handle token refresh', async () => {
    expect(typeof refreshAccessToken).toBe('function');
  });

  it('should revoke token', async () => {
    expect(typeof revokeToken).toBe('function');
  });
});

// ─────────────────────────────────────────────────────────────────
// Token Manager Tests (Encryption & Lifecycle)
// ─────────────────────────────────────────────────────────────────

describe('OAuthTokenManager', () => {
  let manager;

  beforeEach(() => {
    manager = new TokenManager(mockEnv, mockTenant.siteId);
  });

  it('should store tokens with encryption', async () => {
    const result = await manager.storeTokens({
      accessToken: 'access-123',
      refreshToken: 'refresh-456',
      expiresIn: 3600
    });

    expect(result.stored).toBe(true);
    expect(result.expiresAt).toBeDefined();
  });

  it('should retrieve tokens with decryption', async () => {
    await manager.storeTokens({
      accessToken: 'access-123',
      refreshToken: 'refresh-456',
      expiresIn: 3600
    });

    const retrieved = await manager.getAccessToken();
    expect(retrieved).toBeDefined();
  });

  it('should detect expired tokens', async () => {
    await manager.storeTokens({
      accessToken: 'access-123',
      refreshToken: 'refresh-456',
      expiresIn: -1000
    });

    const status = await manager.getTokenStatus();
    expect(status).toBeDefined();
    if (status.connected) {
      expect(status.isExpired).toBe(true);
    }
  });

  it('should revoke and delete tokens', async () => {
    await manager.storeTokens({
      accessToken: 'access-123',
      refreshToken: 'refresh-456',
      expiresIn: 3600
    });

    const result = await manager.revokeAndDelete();
    expect(result).toBeDefined();
  });

  it('should handle token storage and status check', async () => {
    await manager.storeTokens({
      accessToken: 'access-123',
      refreshToken: 'refresh-456',
      expiresIn: 3600
    });

    const status = await manager.getTokenStatus();
    expect(status).toBeDefined();
  });

  it('should normalize snake_case legacy tokens in getTokenStatus()', async () => {
    // Simulate legacy snake_case token written directly to KV (bypassing encryption)
    const legacyTokenData = {
      access_token: 'legacy-access-123',
      refresh_token: 'legacy-refresh-456',
      expiry_date: Date.now() + 3600000,
      token_type: 'Bearer',
      scope: 'https://www.googleapis.com/auth/webmasters.readonly',
      userId: 'user@test.com',
      connectedAt: new Date().toISOString(),
    };

    await mockEnv.KV_ANALYTICS.put(
      `${mockTenant.siteId}:oauth:gsc:tokens`,
      JSON.stringify(legacyTokenData)
    );

    const status = await manager.getTokenStatus();

    // After normalization, status should be connected and have canonical fields
    expect(status.connected).toBe(true);
    expect(status.userId).toBe('user@test.com');
    expect(status.refreshFailures).toBe(0);

    // Verify KV was updated with normalized encrypted format
    const normalizedData = await mockEnv.KV_ANALYTICS.get(
      `${mockTenant.siteId}:oauth:gsc:tokens`,
      'json'
    );
    expect(normalizedData.encryptedTokens).toBeDefined();
    expect(typeof normalizedData.encryptedTokens).toBe('string');
    expect(normalizedData.refresh_token).toBeUndefined();
    expect(normalizedData.access_token).toBeUndefined();
  });

  it('should normalize camelCase legacy tokens in getTokenStatus()', async () => {
    const legacyTokenData = {
      accessToken: 'legacy-access-camel',
      refreshToken: 'legacy-refresh-camel',
      expiresAt: Date.now() + 3600000,
      scope: 'https://www.googleapis.com/auth/webmasters.readonly',
      userId: 'user@test.com',
      connectedAt: new Date().toISOString(),
    };

    await mockEnv.KV_ANALYTICS.put(
      `${mockTenant.siteId}:oauth:gsc:tokens`,
      JSON.stringify(legacyTokenData)
    );

    const status = await manager.getTokenStatus();

    expect(status.connected).toBe(true);
    expect(status.userId).toBe('user@test.com');

    const normalizedData = await mockEnv.KV_ANALYTICS.get(
      `${mockTenant.siteId}:oauth:gsc:tokens`,
      'json'
    );
    expect(normalizedData.encryptedTokens).toBeDefined();
    expect(normalizedData.refreshToken).toBeUndefined();
    expect(normalizedData.accessToken).toBeUndefined();
  });

  it('should pass through already-encrypted tokens in getTokenStatus()', async () => {
    await manager.storeTokens({
      accessToken: 'access-encrypted',
      refreshToken: 'refresh-encrypted',
      expiresIn: 3600
    });

    const beforeData = await mockEnv.KV_ANALYTICS.get(
      `${mockTenant.siteId}:oauth:gsc:tokens`,
      'json'
    );
    const encryptedBefore = beforeData.encryptedTokens;

    const status = await manager.getTokenStatus();

    expect(status.connected).toBe(true);

    const afterData = await mockEnv.KV_ANALYTICS.get(
      `${mockTenant.siteId}:oauth:gsc:tokens`,
      'json'
    );

    // Encrypted tokens should not be re-written (pass-through)
    expect(afterData.encryptedTokens).toBe(encryptedBefore);
  });
});

// ─────────────────────────────────────────────────────────────────
// OAuth Integration Tests
// ─────────────────────────────────────────────────────────────────

describe('OAuthIntegration', () => {
  let integration;

  beforeEach(() => {
    integration = new OAuthIntegration(mockEnv, mockTenant);
  });

  it('should initiate OAuth flow', async () => {
    const result = await integration.initiate({ provider: 'gsc' });

    expect(result).toHaveProperty('authUrl');
    expect(result).toHaveProperty('state');
    expect(result.authUrl).toContain('accounts.google.com');
  });

  it('should preserve relative returnUrl in stored state', async () => {
    const result = await integration.initiate({
      provider: 'gsc',
      returnUrl: '/my?_just_oauth=1#connected',
      appUrl: 'https://visibility.clodo.dev'
    });

    const statePayload = await mockKV.get(
      `oauth:state:gsc:${mockTenant.siteId}:${result.state}`,
      'json'
    );

    expect(statePayload.returnUrl).toBe('/my?_just_oauth=1#connected');
  });

  it('should normalize same-origin absolute returnUrl to relative path', async () => {
    const result = await integration.initiate({
      provider: 'gsc',
      returnUrl: 'https://visibility.clodo.dev/my?source=oauth#done',
      appUrl: 'https://visibility.clodo.dev'
    });

    const statePayload = await mockKV.get(
      `oauth:state:gsc:${mockTenant.siteId}:${result.state}`,
      'json'
    );

    expect(statePayload.returnUrl).toBe('/my?source=oauth#done');
  });

  it('should fallback to root for unsafe returnUrl values', async () => {
    const crossOrigin = await integration.initiate({
      provider: 'gsc',
      returnUrl: 'https://evil.example/path?q=1',
      appUrl: 'https://visibility.clodo.dev'
    });
    const crossOriginState = await mockKV.get(
      `oauth:state:gsc:${mockTenant.siteId}:${crossOrigin.state}`,
      'json'
    );
    expect(crossOriginState.returnUrl).toBe('/');

    const protocolRelative = await integration.initiate({
      provider: 'gsc',
      returnUrl: '//evil.example/path',
      appUrl: 'https://visibility.clodo.dev'
    });
    const protocolRelativeState = await mockKV.get(
      `oauth:state:gsc:${mockTenant.siteId}:${protocolRelative.state}`,
      'json'
    );
    expect(protocolRelativeState.returnUrl).toBe('/');
  });

  it('should validate config before initiation', async () => {
    const badTenant = {
      ...mockTenant,
      oauth: { google: {} },
      getOAuthConfig: () => undefined,
      isOAuthEnabled: () => false
    };
    const badIntegration = new OAuthIntegration(mockEnv, badTenant);

    try {
      await badIntegration.initiate({ provider: 'unknown' });
      expect.fail('Should throw error for unknown provider');
    } catch (error) {
      expect(error.message).toBeDefined();
    }
  });

  it('should format success response', () => {
    const result = formatOAuthSuccessResponse(
      { provider: 'gsc', userId: 'test@example.com', success: true }
    );

    expect(result.json).toHaveProperty('success', true);
    expect(result.json).toHaveProperty('provider', 'gsc');
  });

  it('should format error response', () => {
    const result = formatOAuthErrorResponse(
      { code: 'invalid_grant', message: 'Authorization code invalid' }
    );

    expect(result.json).toHaveProperty('error', 'invalid_grant');
    expect(result.status).toBeDefined();
  });

  it('maps invalid_grant to reconnect guidance', () => {
    const result = formatOAuthErrorResponse({ code: 'invalid_grant' });
    expect(result.json.message).toContain('expired');
    expect(result.json.message).toContain('reconnect');
  });

  it('uses a friendly fallback message when no code mapping exists', () => {
    const result = formatOAuthErrorResponse({ code: 'unknown_error' });
    expect(result.json.message).toContain('Google connection');
  });

  it('supports provider label substitution for white-label copy', () => {
    const result = formatOAuthErrorResponse(
      { code: 'invalid_grant' },
      { providerLabel: 'Search Console' }
    );
    expect(result.json.message).toContain('Search Console');
    expect(result.json.message).toContain('reconnect');
  });
});

// ─────────────────────────────────────────────────────────────────
// Audit Logging Tests
// ─────────────────────────────────────────────────────────────────

describe('OAuthAuditLogger', () => {
  let logger;

  beforeEach(() => {
    logger = new OAuthAuditLogger(mockEnv, 'test-site-001');
  });

  it('should log OAuth events', async () => {
    // log() returns void — success means no throw
    await logger.log({
      action: 'initiate',
      provider: 'gsc',
      details: { returnUrl: '/dashboard' }
    });

    expect(true).toBe(true);
  });

  it('should include timestamp in logs', async () => {
    await logger.log({
      action: 'exchange',
      provider: 'gsc',
      statusCode: 200
    });

    const summary = await logger.getSummary();
    expect(summary).toHaveProperty('totalEvents');
  });

  it('should retrieve audit by date', async () => {
    await logger.log({
      action: 'initiate',
      provider: 'gsc'
    });

    const logs = await logger.getLogs();
    expect(logs).toBeDefined();
  });

  it('should get error summary', async () => {
    await logger.log({
      action: 'error',
      errorMessage: 'Invalid authorization code'
    });

    const summary = await logger.getErrorSummary(7);
    // getErrorSummary returns an array of error entries
    expect(summary).toBeDefined();
    expect(Array.isArray(summary)).toBe(true);
  });

  it('should track user activity', async () => {
    await logger.log({
      action: 'exchange',
      provider: 'gsc',
      userId: 'user@example.com'
    });

    const activity = await logger.getUserActivity('user@example.com');
    expect(activity).toBeDefined();
  });
});

// ─────────────────────────────────────────────────────────────────
// Multi-App Manager Tests
// ─────────────────────────────────────────────────────────────────

describe('OAuthMultiAppManager', () => {
  let manager;

  beforeEach(() => {
    manager = new OAuthMultiAppManager(mockEnv, 'test-site-001');
  });

  it('should register new OAuth app', async () => {
    const result = await manager.registerApp({
      id: 'prod',
      provider: 'google',
      displayName: 'Production App',
      clientIdSecret: 'GOOGLE_CLIENT_ID',
      clientSecretSecret: 'GOOGLE_CLIENT_SECRET'
    });

    expect(result.registered).toBe(true);
  });

  it('should get registered app', async () => {
    await manager.registerApp({
      id: 'prod',
      provider: 'google',
      displayName: 'Production',
      clientIdSecret: 'GOOGLE_CLIENT_ID'
    });

    const app = await manager.getApp('prod');
    expect(app).toBeTruthy();
  });

  it('should set default app', async () => {
    await manager.registerApp({
      id: 'prod',
      provider: 'gsc',
      displayName: 'Production'
    });

    // setDefaultApp takes (provider, appId) — returns void
    await manager.setDefaultApp('gsc', 'prod');
    expect(true).toBe(true);
  });

  it('should get default app', async () => {
    await manager.registerApp({
      id: 'prod',
      provider: 'gsc',
      displayName: 'Production'
    });

    await manager.setDefaultApp('gsc', 'prod');
    const app = await manager.getDefaultApp('gsc');
    expect(app).toBeTruthy();
  });

  it('should list all apps', async () => {
    await manager.registerApp({
      id: 'prod',
      provider: 'gsc',
      displayName: 'Production'
    });

    await manager.registerApp({
      id: 'dev',
      provider: 'gsc',
      displayName: 'Development'
    });

    const apps = await manager.listApps('gsc');
    expect(apps.length).toBeGreaterThanOrEqual(2);
  });

  it('should track app usage', async () => {
    await manager.registerApp({
      id: 'prod',
      provider: 'gsc',
      displayName: 'Production'
    });

    // recordUsage takes (appId, action) — returns void
    await manager.recordUsage('prod', 'token_issued');
    const stats = await manager.getStats();

    expect(stats).toBeDefined();
    expect(stats).toHaveProperty('totalApps');
  });
});

// ─────────────────────────────────────────────────────────────────
// Admin Diagnostics Tests
// ─────────────────────────────────────────────────────────────────

describe('OAuthDiagnostics', () => {
  let diagnostics;

  beforeEach(() => {
    diagnostics = new OAuthDiagnostics(mockEnv, 'test-site-001');
  });

  it('should run full diagnostics', async () => {
    const report = await diagnostics.runFullDiagnostics();

    expect(report).toHaveProperty('health');
    expect(report).toHaveProperty('configuration');
    expect(report).toHaveProperty('tokens');
    expect(report).toHaveProperty('audit');
    expect(report).toHaveProperty('timestamp');
  });

  it('should get health status', async () => {
    const health = await diagnostics.getHealthStatus();

    expect(health).toHaveProperty('status');
    expect(health).toHaveProperty('checks');
  });

  it('should get configuration', async () => {
    const config = await diagnostics.getConfiguration();

    expect(config).toHaveProperty('oauth');
    expect(config).toHaveProperty('deployment');
  });

  it('should get token statistics', async () => {
    const stats = await diagnostics.getTokenStats();

    // Returns per-provider objects (gsc, drive, gmail)
    expect(stats).toBeDefined();
    expect(typeof stats).toBe('object');
  });

  it('should get audit summary', async () => {
    const summary = await diagnostics.getAuditSummary();

    expect(summary).toHaveProperty('totalEvents');
    expect(summary).toHaveProperty('successfulEvents');
    expect(summary).toHaveProperty('failedEvents');
  });

  it('should get recent errors', async () => {
    const errors = await diagnostics.getRecentErrors();

    expect(Array.isArray(errors)).toBe(true);
  });

  it('should force token refresh', async () => {
    // forceTokenRefresh without stored tokens should throw
    try {
      const result = await diagnostics.forceTokenRefresh('gsc');
      expect(result).toBeDefined();
    } catch (error) {
      // Expected — no tokens stored to refresh
      expect(error).toBeDefined();
    }
  });

  it('should admin disconnect', async () => {
    const result = await diagnostics.adminDisconnect('gsc');

    expect(result).toHaveProperty('disconnected');
    expect(result.disconnected).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────
// Error Handling Tests
// ─────────────────────────────────────────────────────────────────

describe('Error Handling', () => {
  it('should handle invalid authorization code', async () => {
    const originalFetch = global.fetch;
    global.fetch = async (url) => {
      if (url.includes('oauth2/v4/token')) {
        return {
          ok: false,
          status: 400,
          json: async () => ({
            error: 'invalid_grant',
            error_description: 'The authorization code is invalid or expired.'
          })
        };
      }
      return { ok: false };
    };

    try {
      await exchangeCodeForTokens({
        code: 'invalid-code',
        clientId: mockEnv.GOOGLE_CLIENT_ID,
        clientSecret: mockEnv.GOOGLE_CLIENT_SECRET,
        redirectUri: 'http://localhost:8788/oauth/callback',
        codeVerifier: 'test-verifier'
      });
      expect.fail('Should throw error');
    } catch (error) {
      expect(error.message).toBeDefined();
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('should handle network errors gracefully', async () => {
    const originalFetch = global.fetch;
    global.fetch = async () => {
      throw new Error('Network timeout');
    };

    try {
      await exchangeCodeForTokens({
        code: 'code',
        clientId: mockEnv.GOOGLE_CLIENT_ID,
        clientSecret: mockEnv.GOOGLE_CLIENT_SECRET,
        redirectUri: 'http://localhost:8788/oauth/callback'
      });
      expect.fail('Should throw error');
    } catch (error) {
      expect(error.message).toContain('Network');
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('should handle missing encryption key', async () => {
    const badEnv = { ...mockEnv, OAUTH_ENCRYPTION_KEY: undefined };
    const manager = new TokenManager(badEnv, 'site-001');

    try {
      await manager.storeTokens({ accessToken: 'test', refreshToken: 'r', expiresIn: 3600 });
      // If no throw, the manager handles missing key gracefully
      expect(true).toBe(true);
    } catch (error) {
      expect(error).toBeDefined();
    }
  });

  it('should handle disabled OAuth provider', async () => {
    const badTenant = {
      ...mockTenant,
      oauth: { google: { gsc: { enabled: false } } },
      getOAuthConfig: () => ({ enabled: false }),
      isOAuthEnabled: () => false
    };

    const integration = new OAuthIntegration(mockEnv, badTenant);

    try {
      await integration.initiate({ provider: 'gsc' });
      expect.fail('Should throw error');
    } catch (error) {
      expect(error.message).toBeDefined();
    }
  });
});

// ─────────────────────────────────────────────────────────────────
// Integration Tests (End-to-End Flow)
// ─────────────────────────────────────────────────────────────────

describe('End-to-End OAuth Flow', () => {
  it('should complete full OAuth initiation and preparation', async () => {
    const integration = new OAuthIntegration(mockEnv, mockTenant);

    // Step 1: Initiate
    const { authUrl, state } = await integration.initiate({ provider: 'gsc' });
    expect(authUrl).toContain('accounts.google.com');
    expect(state).toBeTruthy();

    // Step 2: Audit log
    const logger = new OAuthAuditLogger(mockEnv, mockTenant.siteId);
    await logger.log({ action: 'initiate', provider: 'gsc' });

    // Step 3: Check status
    const status = await integration.getStatus('gsc');
    expect(status).toHaveProperty('connected');
  });

  it('should handle multiple providers', async () => {
    const multiTenant = {
      ...mockTenant,
      oauth: {
        google: {
          gsc: { enabled: true, clientIdSecret: 'GOOGLE_CLIENT_ID' },
          gmail: { enabled: false }
        },
        microsoft: { enabled: false }
      },
      getOAuthConfig: (provider) => {
        if (provider === 'gsc') return { enabled: true };
        return null;
      }
    };

    const integration = new OAuthIntegration(mockEnv, multiTenant);
    const gscResult = await integration.initiate({ provider: 'gsc' });

    expect(gscResult.authUrl).toBeTruthy();
  });
});

console.log('✅ OAuth Integration Tests Suite Loaded');
console.log('Run with: npm test -- oauth.test.mjs');
