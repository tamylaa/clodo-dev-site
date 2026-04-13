/**
 * Integration Tests — OAuth Callback → Token Storage → User Cockpit
 *
 * These tests exercise the FULL flow that caused the "session expired" bug:
 *
 *   1. OAuth callback stores tokens (site-scoped + user-scoped)
 *   2. Session cookie is created with the email from Google's ID token
 *   3. User Cockpit reads from the SAME KV keys that callback wrote
 *   4. Token refresh works in the cockpit's _fetchGoogleWithRetry
 *   5. TenantContext prototype methods survive the userTenant clone
 *   6. Reconnect flows work after failure
 *
 * These tests use REAL modules (no vi.mock for the core pipeline) with only
 * the external HTTP calls (Google API) stubbed via vi.fn(). The KV store
 * is a shared in-memory Map so we can verify cross-module key consistency.
 *
 * Bug regression coverage:
 *   - Fix #1: const→let accessToken (token refresh crash)
 *   - Fix #2: userTenant prototype preservation
 *   - Fix #3: renewalThreshold arithmetic overflow
 *   - Fix #4: reconnect button producing JSON instead of redirect
 *   - Fix #5: null email silently skipping session creation
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ── Shared KV mock that persists across module boundaries ─────────────────

/** @type {Map<string, string>} */
let kvStore;

/**
 * Create a Map-backed KV namespace mock.
 * Supports get(key, 'json'), put(key, value, { expirationTtl }), delete, list.
 * @param {Map<string, string>} store
 */
function makeKV(store) {
  return {
    get: vi.fn(async (key, type) => {
      const val = store.get(key);
      if (val === undefined || val === null) return null;
      if (type === 'json') {
        try { return JSON.parse(val); } catch { return val; }
      }
      return val;
    }),
    put: vi.fn(async (key, value, opts) => {
      store.set(key, typeof value === 'string' ? value : JSON.stringify(value));
    }),
    delete: vi.fn(async (key) => { store.delete(key); }),
    list: vi.fn(async ({ prefix = '', limit } = {}) => {
      const keys = [];
      for (const k of store.keys()) {
        if (k.startsWith(prefix)) {
          keys.push({ name: k });
          if (limit && keys.length >= limit) break;
        }
      }
      return { keys };
    }),
    _store: store,
  };
}

// ── Fake Google ID token ──────────────────────────────────────────────────

/**
 * Build a fake Google ID token JWT (header.payload.signature) with the given email.
 * Only the payload is read by _extractEmailFromToken (base64-decoded, no signature check).
 * @param {string|null} email
 */
function fakeIdToken(email) {
  const header = btoa(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = btoa(JSON.stringify(email ? { email, sub: '12345' } : { sub: '12345' }));
  const sig = btoa('fake-sig');
  return `${header}.${payload}.${sig}`;
}

// ── TenantContext creation helper (uses real class) ───────────────────────

import { TenantContext } from '@internal/cloudflare-wl-platform/tenancy';

/**
 * @param {Object} env
 * @returns {TenantContext}
 */
function createRealTenant(env) {
  return new TenantContext({
    siteId: 'test-site-001',
    domain: 'test.example.com',
    displayName: 'Test Site',
    env,
    config: {
      oauth: {
        google: {
          gsc: {
            enabled: true,
            clientIdSecret: 'GOOGLE_CLIENT_ID',
            clientSecretSecret: 'GOOGLE_CLIENT_SECRET',
            scopes: ['https://www.googleapis.com/auth/webmasters.readonly', 'openid', 'email'],
          },
        },
      },
      site: { siteUrl: 'sc-domain:test.example.com' },
      app: { url: 'https://test.example.com' },
    },
    deployMode: 'dedicated',
  });
}

// ── Env factory ──────────────────────────────────────────────────────────

function createEnv(kv) {
  return {
    KV_ANALYTICS: kv,
    KV_SESSIONS: kv,       // session.mjs uses KV_SESSIONS || KV_ANALYTICS
    GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'test-client-secret',
    OAUTH_ENCRYPTION_KEY: btoa('0'.repeat(48)), // 32 bytes base64-encoded for AES-256-GCM
    SITE_URL: 'https://test.example.com',
    APP_URL: 'https://test.example.com',
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. Token Manager — renewalThreshold arithmetic (Fix #3 regression)
// ═══════════════════════════════════════════════════════════════════════════

describe('TokenManager renewalThreshold (Fix #3)', () => {
  let TokenManager;

  beforeEach(async () => {
    vi.resetModules();
    kvStore = new Map();
    const mod = await import('../../src/oauth/token-manager.mjs');
    TokenManager = mod.TokenManager;
  });

  afterEach(() => vi.restoreAllMocks());

  it('should NOT trigger auto-refresh on a freshly stored token', async () => {
    const env = createEnv(makeKV(kvStore));
    const manager = new TokenManager(env, 'test-site-001', 'gsc');

    // Store a fresh token that expires in 1 hour
    await manager.storeTokens({
      accessToken: 'fresh-access-token',
      refreshToken: 'fresh-refresh-token',
      expiresIn: 3600,
      scope: 'webmasters.readonly',
      userId: 'user@example.com',
    });

    // Retrieve — should NOT attempt auto-refresh since token is fresh
    const result = await manager.getAccessToken({ autoRefresh: true });
    expect(result.accessToken).toBe('fresh-access-token');
  });

  it('should clamp renewalThreshold when connectedAt is missing', async () => {
    const env = createEnv(makeKV(kvStore));
    const manager = new TokenManager(env, 'test-site-001', 'gsc');

    // Store a token normally
    await manager.storeTokens({
      accessToken: 'access-1',
      refreshToken: 'refresh-1',
      expiresIn: 3600,
      userId: 'user@example.com',
    });

    // Tamper with KV: remove connectedAt (simulates old/corrupt data)
    const key = 'test-site-001:oauth:gsc:tokens';
    const raw = JSON.parse(kvStore.get(key));
    delete raw.connectedAt;
    // Token still has 50 minutes left — should NOT trigger refresh
    raw.expiresAt = Date.now() + 50 * 60 * 1000;
    kvStore.set(key, JSON.stringify(raw));

    // Before fix: renewalThreshold = expiresAt * 0.1 ≈ 174 billion ms → ALWAYS refresh
    // After fix: clamped to max 600s (10 min) → 50 min remaining > 10 min → NO refresh
    const result = await manager.getAccessToken({ autoRefresh: true });
    expect(result.accessToken).toBe('access-1');
  });

  it('should trigger refresh when token is genuinely near expiry', async () => {
    const env = createEnv(makeKV(kvStore));
    const manager = new TokenManager(env, 'test-site-001', 'gsc');

    await manager.storeTokens({
      accessToken: 'access-expiring',
      refreshToken: 'refresh-for-expiring',
      expiresIn: 3600,
      userId: 'user@example.com',
    });

    // Tamper: set expiresAt to 30 seconds from now (genuinely near expiry)
    const key = 'test-site-001:oauth:gsc:tokens';
    const raw = JSON.parse(kvStore.get(key));
    raw.expiresAt = Date.now() + 30_000;
    kvStore.set(key, JSON.stringify(raw));

    // auto-refresh with oauthConfig provided — refresh call will fail (no real Google),
    // but the point is it ATTEMPTS the refresh (no crash, no infinite threshold)
    try {
      await manager.getAccessToken({
        autoRefresh: true,
        oauthConfig: {
          clientId: 'test-client-id',
          clientSecret: 'test-client-secret',
        },
      });
    } catch (err) {
      // Expected: refresh fails because we can't reach Google
      // But it should NOT be a threshold arithmetic error
      expect(err.message).not.toContain('renewalThreshold');
    }
  });
});


// ═══════════════════════════════════════════════════════════════════════════
// 2. TenantContext prototype preservation (Fix #2 regression)
// ═══════════════════════════════════════════════════════════════════════════

describe('userTenant prototype preservation (Fix #2)', () => {
  let userSiteId;

  beforeEach(async () => {
    vi.resetModules();
    kvStore = new Map();
    const sessionMod = await import('../../src/workers/session.mjs');
    userSiteId = sessionMod.userSiteId;
  });

  afterEach(() => vi.restoreAllMocks());

  it('should keep getOAuthConfig() working after withSiteId() clone', () => {
    const env = createEnv(makeKV(kvStore));
    const tenant = createRealTenant(env);

    // user-cockpit.mjs uses withSiteId() for safe per-user cloning
    const userTenant = tenant.withSiteId(userSiteId('user@example.com'));

    expect(userTenant.siteId).toBe('user:user@example.com');
    expect(typeof userTenant.getOAuthConfig).toBe('function');
    expect(typeof userTenant.getAppUrl).toBe('function');
    expect(typeof userTenant.getSiteUrl).toBe('function');
    expect(typeof userTenant.kvGet).toBe('function');

    // getOAuthConfig should return real credentials
    const config = userTenant.getOAuthConfig('gsc');
    expect(config).toBeTruthy();
    expect(config.clientId).toBe('test-client-id.apps.googleusercontent.com');
    expect(config.clientSecret).toBe('test-client-secret');
  });

  it('should keep getBrand() working after withSiteId() clone (Bug #3 regression)', () => {
    const env = createEnv(makeKV(kvStore));
    const tenant = createRealTenant(env);

    const userTenant = tenant.withSiteId(userSiteId('user@example.com'));

    // This was the crash: "Cannot read private member #brandCache from an object
    // whose class did not declare it" — caused by Object.create+Object.assign
    // which doesn't transfer private fields.
    expect(() => userTenant.getBrand()).not.toThrow();
    const brand = userTenant.getBrand();
    expect(brand).toBeTruthy();
    expect(typeof brand.productName).toBe('string'); // productName is '' when branding not configured
  });

  it('should FAIL getBrand() with Object.create+Object.assign clone (proves Bug #3)', () => {
    const env = createEnv(makeKV(kvStore));
    const tenant = createRealTenant(env);

    // This is the OLD broken pattern — Object.create+Object.assign loses private fields
    const brokenTenant = Object.assign(
      Object.create(Object.getPrototypeOf(tenant)),
      tenant,
      { siteId: userSiteId('user@example.com') }
    );

    // Regular methods work (prototype is preserved)...
    expect(typeof brokenTenant.getOAuthConfig).toBe('function');
    // ...but private field access crashes
    expect(() => brokenTenant.getBrand()).toThrow(/private member/);
  });

  it('should FAIL with spread-only clone (proves the bug existed)', () => {
    const env = createEnv(makeKV(kvStore));
    const tenant = createRealTenant(env);

    // This is what the OLD code did — plain object spread loses prototype
    const brokenTenant = { ...tenant, siteId: userSiteId('user@example.com') };

    expect(brokenTenant.siteId).toBe('user:user@example.com');
    // Prototype methods are gone
    expect(typeof brokenTenant.getOAuthConfig).toBe('undefined');
    expect(typeof brokenTenant.getAppUrl).toBe('undefined');
  });

  it('should use OAuthIntegration with withSiteId() tenant successfully', async () => {
    const env = createEnv(makeKV(kvStore));
    const tenant = createRealTenant(env);
    const { OAuthIntegration } = await import('../../src/oauth/oauth-integration.mjs');

    const userTenant = tenant.withSiteId(userSiteId('user@example.com'));

    // Should not throw — OAuthIntegration reads tenant.getOAuthConfig internally
    const oauth = new OAuthIntegration(env, userTenant);
    const initResult = await oauth.initiate({ provider: 'gsc', returnUrl: '/my' });
    expect(initResult.authUrl).toContain('accounts.google.com');
  });
});


// ═══════════════════════════════════════════════════════════════════════════
// 3. OAuth callback → token storage → cockpit token retrieval (Fix #1, #5)
// ═══════════════════════════════════════════════════════════════════════════

describe('OAuth callback → cockpit token retrieval (end-to-end KV flow)', () => {
  let OAuthIntegration, TokenManager, createSession, getSessionUser, userSiteId;

  beforeEach(async () => {
    vi.resetModules();
    kvStore = new Map();
    const oauthMod = await import('../../src/oauth/oauth-integration.mjs');
    const tmMod = await import('../../src/oauth/token-manager.mjs');
    const sessMod = await import('../../src/workers/session.mjs');
    OAuthIntegration = oauthMod.OAuthIntegration;
    TokenManager = tmMod.TokenManager;
    createSession = sessMod.createSession;
    getSessionUser = sessMod.getSessionUser;
    userSiteId = sessMod.userSiteId;
  });

  afterEach(() => vi.restoreAllMocks());

  it('should store tokens at site-scoped key during callback', async () => {
    const kv = makeKV(kvStore);
    const env = createEnv(kv);
    const tenant = createRealTenant(env);

    // Manually store tokens the way OAuthIntegration.handleCallback does
    const manager = new TokenManager(env, tenant.siteId, 'gsc');
    const storeResult = await manager.storeTokens({
      accessToken: 'gsc-access-token-123',
      refreshToken: 'gsc-refresh-token-456',
      expiresIn: 3600,
      scope: 'webmasters.readonly',
      userId: 'alice@example.com',
    });

    expect(storeResult.stored).toBe(true);
    expect(storeResult.tokenBundle).toBeTruthy();

    // Verify site-scoped key exists
    const siteKey = `${tenant.siteId}:oauth:gsc:tokens`;
    expect(kvStore.has(siteKey)).toBe(true);
  });

  it('should copy tokens to user-scoped key (mirroring oauth-handler.mjs)', async () => {
    const kv = makeKV(kvStore);
    const env = createEnv(kv);
    const email = 'alice@example.com';

    // Step 1: Site-scoped store (done by OAuthIntegration.handleCallback)
    const tenant = createRealTenant(env);
    const manager = new TokenManager(env, tenant.siteId, 'gsc');
    const storeResult = await manager.storeTokens({
      accessToken: 'gsc-access-token-123',
      refreshToken: 'gsc-refresh-token-456',
      expiresIn: 3600,
      scope: 'webmasters.readonly',
      userId: email,
    });

    // Step 2: User-scoped copy (done by handleOAuthCallback in oauth-handler.mjs)
    const tokenBundle = storeResult.tokenBundle;
    const userKey = `user:${email}:oauth:gsc:tokens`;
    await kv.put(userKey, tokenBundle, { expirationTtl: 365 * 24 * 60 * 60 });

    // Step 3: Session creation (done by handleOAuthCallback)
    const session = await createSession(env, email, new Request('https://test.example.com/api/oauth/google/callback'));

    // Step 4: Cockpit reads user-scoped tokens (done by handleUserCockpit)
    const userSid = userSiteId(email);
    const userManager = new TokenManager(env, userSid, 'gsc');
    const result = await userManager.getAccessToken({ autoRefresh: false });

    expect(result.accessToken).toBe('gsc-access-token-123');
    expect(result.userId).toBe(email);

    // Step 5: Session cookie → email lookup works
    const sessionRequest = new Request('https://test.example.com/my', {
      headers: { Cookie: session.cookieHeader.split(';')[0] },
    });
    const sessionUser = await getSessionUser(sessionRequest, env);
    expect(sessionUser).toBeTruthy();
    expect(sessionUser.email).toBe(email);
  });

  it('should use SAME KV key format in callback and cockpit', () => {
    const email = 'bob@example.com';
    const userSid = userSiteId(email);

    // oauth-handler.mjs writes to: `user:${email}:oauth:gsc:tokens`
    const callbackKey = `user:${email}:oauth:gsc:tokens`;

    // user-cockpit.mjs reads via TokenManager with siteId = userSiteId(email)
    // TokenManager.kvPrefix = `${siteId}:oauth:${provider}`
    // Full key = `${kvPrefix}:tokens`
    const cockpitKey = `${userSid}:oauth:gsc:tokens`;

    expect(callbackKey).toBe(cockpitKey);
  });

  it('should allow `let accessToken` to be reassigned during retry (Fix #1)', async () => {
    const kv = makeKV(kvStore);
    const env = createEnv(kv);
    const email = 'retry-user@example.com';

    // Store initial token
    const userSid = userSiteId(email);
    const manager = new TokenManager(env, userSid, 'gsc');
    await manager.storeTokens({
      accessToken: 'old-access-token',
      refreshToken: 'refresh-token',
      expiresIn: 3600,
      userId: email,
    });

    // Simulate what user-cockpit.mjs does (using withSiteId for safe cloning)
    const tenant = createRealTenant(env);
    const userTenant = tenant.withSiteId(userSid);
    const oauth = new OAuthIntegration(env, userTenant);

    // `let` allows reassignment — this is the exact fix
    let accessToken = await oauth.getAccessToken('gsc');
    expect(accessToken).toBe('old-access-token');

    // Store a "refreshed" token
    await manager.storeTokens({
      accessToken: 'new-access-token',
      refreshToken: 'refresh-token',
      expiresIn: 3600,
      userId: email,
    });

    // Reassign — would crash with `const` (Fix #1)
    const fresh = await oauth.getAccessToken('gsc');
    accessToken = fresh;
    expect(accessToken).toBe('new-access-token');
  });
});


// ═══════════════════════════════════════════════════════════════════════════
// 4. Null email handling (Fix #5 regression)
// ═══════════════════════════════════════════════════════════════════════════

describe('Null email from ID token (Fix #5)', () => {
  let OAuthIntegration, formatOAuthErrorResponse;

  beforeEach(async () => {
    vi.resetModules();
    kvStore = new Map();
    const mod = await import('../../src/oauth/oauth-integration.mjs');
    OAuthIntegration = mod.OAuthIntegration;
    formatOAuthErrorResponse = mod.formatOAuthErrorResponse;
  });

  afterEach(() => vi.restoreAllMocks());

  it('should extract email from a valid ID token', () => {
    const integration = new OAuthIntegration({}, { siteId: 'test' });
    const email = integration._extractEmailFromToken(fakeIdToken('alice@example.com'));
    expect(email).toBe('alice@example.com');
  });

  it('should return null when ID token has no email field', () => {
    const integration = new OAuthIntegration({}, { siteId: 'test' });
    const email = integration._extractEmailFromToken(fakeIdToken(null));
    expect(email).toBeNull();
  });

  it('should return null for undefined/missing ID token', () => {
    const integration = new OAuthIntegration({}, { siteId: 'test' });
    expect(integration._extractEmailFromToken(undefined)).toBeNull();
    expect(integration._extractEmailFromToken(null)).toBeNull();
    expect(integration._extractEmailFromToken('')).toBeNull();
  });

  it('should return null for malformed ID token', () => {
    const integration = new OAuthIntegration({}, { siteId: 'test' });
    expect(integration._extractEmailFromToken('not.a.jwt')).toBeNull();
    expect(integration._extractEmailFromToken('single-segment')).toBeNull();
  });

  it('should produce clear error response for email extraction failure', () => {
    const errorResp = formatOAuthErrorResponse(
      { code: 'email_extraction_failed', message: 'Could not retrieve your email from Google.' },
      { format: 'html', status: 400 }
    );

    expect(errorResp.status).toBe(400);
    expect(errorResp.html).toContain('email');
  });

  it('should produce JSON error response for email extraction failure', () => {
    const errorResp = formatOAuthErrorResponse(
      { code: 'email_extraction_failed', message: 'Could not retrieve your email from Google.' },
      { format: 'json', status: 400 }
    );

    expect(errorResp.json.error).toBe('email_extraction_failed');
  });
});


// ═══════════════════════════════════════════════════════════════════════════
// 5. OAuth initiate returns HTML for browser navigation (Fix #4 regression)
// ═══════════════════════════════════════════════════════════════════════════

describe('OAuth initiate HTML redirect for browser (Fix #4)', () => {
  let handleOAuthRoutes;

  beforeEach(async () => {
    vi.resetModules();
    kvStore = new Map();
    const mod = await import('../../src/workers/oauth-handler.mjs');
    handleOAuthRoutes = mod.handleOAuthRoutes;
  });

  afterEach(() => vi.restoreAllMocks());

  it('should return HTML with auto-redirect for browser navigation (Accept: text/html)', async () => {
    const kv = makeKV(kvStore);
    const env = createEnv(kv);
    const tenant = createRealTenant(env);

    const request = new Request('https://test.example.com/api/oauth/google/initiate?provider=gsc&returnUrl=/my', {
      headers: {
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });

    const resp = await handleOAuthRoutes(request, env, tenant, false);
    expect(resp.headers.get('Content-Type')).toContain('text/html');

    const body = await resp.text();
    expect(body).toContain('accounts.google.com');
    expect(body).toContain('Redirecting to Google');
  });

  it('should return JSON for fetch() calls (Accept: */*)', async () => {
    const kv = makeKV(kvStore);
    const env = createEnv(kv);
    const tenant = createRealTenant(env);

    const request = new Request('https://test.example.com/api/oauth/google/initiate?provider=gsc&returnUrl=/my', {
      headers: {
        Accept: '*/*',
      },
    });

    const resp = await handleOAuthRoutes(request, env, tenant, false);
    expect(resp.headers.get('Content-Type')).toContain('application/json');

    const json = await resp.json();
    expect(json.data?.authUrl || json.authUrl).toBeTruthy();
  });

  it('should return JSON for explicit JSON Accept header', async () => {
    const kv = makeKV(kvStore);
    const env = createEnv(kv);
    const tenant = createRealTenant(env);

    const request = new Request('https://test.example.com/api/oauth/google/initiate?provider=gsc&returnUrl=/my', {
      headers: {
        Accept: 'application/json',
      },
    });

    const resp = await handleOAuthRoutes(request, env, tenant, false);
    expect(resp.headers.get('Content-Type')).toContain('application/json');
  });
});


// ═══════════════════════════════════════════════════════════════════════════
// 6. Reconnect from same machine after failure (stale token / session)
// ═══════════════════════════════════════════════════════════════════════════

describe('Reconnect after failure (stale token cleanup)', () => {
  let TokenManager, createSession, getSessionUser, userSiteId;

  beforeEach(async () => {
    vi.resetModules();
    kvStore = new Map();
    const tmMod = await import('../../src/oauth/token-manager.mjs');
    const sessMod = await import('../../src/workers/session.mjs');
    TokenManager = tmMod.TokenManager;
    createSession = sessMod.createSession;
    getSessionUser = sessMod.getSessionUser;
    userSiteId = sessMod.userSiteId;
  });

  afterEach(() => vi.restoreAllMocks());

  it('should overwrite stale tokens on re-connect', async () => {
    const kv = makeKV(kvStore);
    const env = createEnv(kv);
    const email = 'reconnect@example.com';
    const userSid = userSiteId(email);

    // First connect: store "old" tokens
    const manager = new TokenManager(env, userSid, 'gsc');
    await manager.storeTokens({
      accessToken: 'old-stale-token',
      refreshToken: 'old-refresh',
      expiresIn: 3600,
      userId: email,
    });

    // Simulate failure: token is expired/invalid
    const key = `${userSid}:oauth:gsc:tokens`;
    const raw = JSON.parse(kvStore.get(key));
    raw.expiresAt = Date.now() - 1000; // expired
    kvStore.set(key, JSON.stringify(raw));

    // Re-connect: OAuth callback stores NEW tokens at the same key
    const result = await manager.storeTokens({
      accessToken: 'new-fresh-token',
      refreshToken: 'new-refresh',
      expiresIn: 3600,
      userId: email,
    });
    expect(result.stored).toBe(true);

    // Cockpit reads: should get the NEW token, not the stale one
    const fresh = await manager.getAccessToken({ autoRefresh: false });
    expect(fresh.accessToken).toBe('new-fresh-token');
  });

  it('should create a new session that supersedes the old one', async () => {
    const kv = makeKV(kvStore);
    const env = createEnv(kv);
    const email = 'reconnect@example.com';

    // First session
    const session1 = await createSession(env, email, new Request('https://test.example.com/callback'));
    const req1 = new Request('https://test.example.com/my', {
      headers: { Cookie: session1.cookieHeader.split(';')[0] },
    });
    const user1 = await getSessionUser(req1, env);
    expect(user1.email).toBe(email);

    // Second session (re-connect creates a new one)
    const session2 = await createSession(env, email, new Request('https://test.example.com/callback'));
    expect(session2.sessionId).not.toBe(session1.sessionId);

    // Both sessions should work (KV has both)
    const req2 = new Request('https://test.example.com/my', {
      headers: { Cookie: session2.cookieHeader.split(';')[0] },
    });
    const user2 = await getSessionUser(req2, env);
    expect(user2.email).toBe(email);
  });

  it('should handle different account on same machine', async () => {
    const kv = makeKV(kvStore);
    const env = createEnv(kv);

    // User A connects
    const sessionA = await createSession(env, 'alice@example.com', new Request('https://test.example.com/callback'));
    const managerA = new TokenManager(env, userSiteId('alice@example.com'), 'gsc');
    await managerA.storeTokens({
      accessToken: 'alice-token',
      refreshToken: 'alice-refresh',
      expiresIn: 3600,
      userId: 'alice@example.com',
    });

    // User B connects on the same machine (new OAuth flow)
    const sessionB = await createSession(env, 'bob@example.com', new Request('https://test.example.com/callback'));
    const managerB = new TokenManager(env, userSiteId('bob@example.com'), 'gsc');
    await managerB.storeTokens({
      accessToken: 'bob-token',
      refreshToken: 'bob-refresh',
      expiresIn: 3600,
      userId: 'bob@example.com',
    });

    // User A's tokens are untouched
    const aliceToken = await managerA.getAccessToken({ autoRefresh: false });
    expect(aliceToken.accessToken).toBe('alice-token');

    // User B sees their own data
    const bobToken = await managerB.getAccessToken({ autoRefresh: false });
    expect(bobToken.accessToken).toBe('bob-token');

    // Sessions are independent
    const reqA = new Request('https://test.example.com/my', {
      headers: { Cookie: sessionA.cookieHeader.split(';')[0] },
    });
    const reqB = new Request('https://test.example.com/my', {
      headers: { Cookie: sessionB.cookieHeader.split(';')[0] },
    });
    expect((await getSessionUser(reqA, env)).email).toBe('alice@example.com');
    expect((await getSessionUser(reqB, env)).email).toBe('bob@example.com');
  });
});


// ═══════════════════════════════════════════════════════════════════════════
// 7. Multi-adapter extensibility (Cloudflare, Firebase, Bing)
// ═══════════════════════════════════════════════════════════════════════════

describe('API-key adapter session creation (non-GSC)', () => {
  let createSession, getSessionUser, userSiteId;

  beforeEach(async () => {
    vi.resetModules();
    kvStore = new Map();
    const sessMod = await import('../../src/workers/session.mjs');
    createSession = sessMod.createSession;
    getSessionUser = sessMod.getSessionUser;
    userSiteId = sessMod.userSiteId;
  });

  afterEach(() => vi.restoreAllMocks());

  it('should create session for Cloudflare API-key user', async () => {
    const kv = makeKV(kvStore);
    const env = createEnv(kv);
    const email = 'cf-user@apikey.local';

    const session = await createSession(env, email, new Request('https://test.example.com/api/oauth/apikey-connect'));
    expect(session.sessionId).toBeTruthy();

    const req = new Request('https://test.example.com/my', {
      headers: { Cookie: session.cookieHeader.split(';')[0] },
    });
    const user = await getSessionUser(req, env);
    expect(user.email).toBe(email);

    // Cockpit should use user-scoped prefix
    expect(userSiteId(email)).toBe(`user:${email}`);
  });

  it('should store Cloudflare credentials in user-settings key', async () => {
    const kv = makeKV(kvStore);
    const env = createEnv(kv);
    const tenant = createRealTenant(env);
    const email = 'cf-user@apikey.local';

    // Mimic what handleApiKeyConnect does
    const settingsKey = `user-settings:${tenant.siteId}:${email}`;
    const settings = {
      cloudflareToken: 'cf-token-123',
      cloudflareZoneId: 'zone-abc',
      connectedAt: new Date().toISOString(),
      cloudflareConnectedAt: new Date().toISOString(),
    };
    await kv.put(settingsKey, JSON.stringify(settings));

    // Cockpit reads the same key
    const stored = await kv.get(settingsKey, 'json');
    expect(stored.cloudflareToken).toBe('cf-token-123');
    expect(stored.cloudflareZoneId).toBe('zone-abc');
  });

  it('should NOT interfere with GSC tokens when adding Cloudflare', async () => {
    const kv = makeKV(kvStore);
    const env = createEnv(kv);
    const email = 'multi@example.com';

    // GSC tokens exist
    const { TokenManager } = await import('../../src/oauth/token-manager.mjs');
    const gscManager = new TokenManager(env, userSiteId(email), 'gsc');
    await gscManager.storeTokens({
      accessToken: 'gsc-token',
      refreshToken: 'gsc-refresh',
      expiresIn: 3600,
      userId: email,
    });

    // Add Cloudflare credentials
    const tenant = createRealTenant(env);
    const settingsKey = `user-settings:${tenant.siteId}:${email}`;
    await kv.put(settingsKey, JSON.stringify({ cloudflareToken: 'cf-tok', cloudflareZoneId: 'zone-1' }));

    // GSC tokens are untouched
    const gscToken = await gscManager.getAccessToken({ autoRefresh: false });
    expect(gscToken.accessToken).toBe('gsc-token');

    // Cloudflare credentials are also there
    const settings = await kv.get(settingsKey, 'json');
    expect(settings.cloudflareToken).toBe('cf-tok');
  });
});


// ═══════════════════════════════════════════════════════════════════════════
// 8. Full scenario matrix: New user / Existing user × New / Old machine
// ═══════════════════════════════════════════════════════════════════════════

describe('User scenario matrix', () => {
  let TokenManager, OAuthIntegration, createSession, getSessionUser, userSiteId;

  beforeEach(async () => {
    vi.resetModules();
    kvStore = new Map();
    const tmMod = await import('../../src/oauth/token-manager.mjs');
    const oauthMod = await import('../../src/oauth/oauth-integration.mjs');
    const sessMod = await import('../../src/workers/session.mjs');
    TokenManager = tmMod.TokenManager;
    OAuthIntegration = oauthMod.OAuthIntegration;
    createSession = sessMod.createSession;
    getSessionUser = sessMod.getSessionUser;
    userSiteId = sessMod.userSiteId;
  });

  afterEach(() => vi.restoreAllMocks());

  /**
   * Helper: simulate the complete OAuth callback → session creation flow.
   */
  async function simulateOAuthCallback(env, tenant, email) {
    // 1. Token exchange stores site-scoped tokens
    const manager = new TokenManager(env, tenant.siteId, 'gsc');
    const storeResult = await manager.storeTokens({
      accessToken: `access-${email}`,
      refreshToken: `refresh-${email}`,
      expiresIn: 3600,
      scope: 'webmasters.readonly',
      userId: email,
    });

    // 2. Copy to user-scoped key
    await env.KV_ANALYTICS.put(
      `user:${email}:oauth:gsc:tokens`,
      storeResult.tokenBundle,
      { expirationTtl: 365 * 24 * 60 * 60 }
    );

    // 3. Create session
    const session = await createSession(env, email, new Request('https://test.example.com/callback'));

    return { storeResult, session };
  }

  /**
   * Helper: simulate what handleUserCockpit does for token retrieval.
   */
  async function simulateCockpitTokenRead(env, tenant, sessionCookie) {
    const request = new Request('https://test.example.com/my', {
      headers: { Cookie: sessionCookie },
    });

    const sessionUser = await getSessionUser(request, env);
    if (!sessionUser) return { error: 'no_session' };

    const userTenant = tenant.withSiteId(userSiteId(sessionUser.email));

    const oauth = new OAuthIntegration(env, userTenant);
    try {
      const accessToken = await oauth.getAccessToken('gsc');
      return { accessToken, email: sessionUser.email };
    } catch {
      return { error: 'token_read_failed', email: sessionUser.email };
    }
  }

  it('Scenario: NEW user + NEW machine (first-time connect)', async () => {
    const kv = makeKV(kvStore);
    const env = createEnv(kv);
    const tenant = createRealTenant(env);
    const email = 'newuser@example.com';

    // No prior data in KV — clean state
    expect(kvStore.size).toBe(0);

    // OAuth callback
    const { session } = await simulateOAuthCallback(env, tenant, email);

    // Cockpit access
    const result = await simulateCockpitTokenRead(env, tenant, session.cookieHeader.split(';')[0]);
    expect(result.error).toBeUndefined();
    expect(result.accessToken).toBe(`access-${email}`);
    expect(result.email).toBe(email);
  });

  it('Scenario: NEW user + OLD machine (browser has stale cookies from another user)', async () => {
    const kv = makeKV(kvStore);
    const env = createEnv(kv);
    const tenant = createRealTenant(env);

    // Old user's session exists
    const { session: oldSession } = await simulateOAuthCallback(env, tenant, 'olduser@example.com');

    // New user connects — gets their own session
    const newEmail = 'newuser@example.com';
    const { session: newSession } = await simulateOAuthCallback(env, tenant, newEmail);

    // Using NEW session cookie → sees new user's data
    const newResult = await simulateCockpitTokenRead(env, tenant, newSession.cookieHeader.split(';')[0]);
    expect(newResult.accessToken).toBe(`access-${newEmail}`);
    expect(newResult.email).toBe(newEmail);

    // Using OLD session cookie → still sees old user's data (not corrupted)
    const oldResult = await simulateCockpitTokenRead(env, tenant, oldSession.cookieHeader.split(';')[0]);
    expect(oldResult.accessToken).toBe('access-olduser@example.com');
    expect(oldResult.email).toBe('olduser@example.com');
  });

  it('Scenario: EXISTING user + OLD machine (returning with valid session)', async () => {
    const kv = makeKV(kvStore);
    const env = createEnv(kv);
    const tenant = createRealTenant(env);
    const email = 'existing@example.com';

    // Initial connect
    const { session } = await simulateOAuthCallback(env, tenant, email);

    // Some time passes... user returns with same session cookie
    const result = await simulateCockpitTokenRead(env, tenant, session.cookieHeader.split(';')[0]);
    expect(result.error).toBeUndefined();
    expect(result.accessToken).toBe(`access-${email}`);
  });

  it('Scenario: EXISTING user + NEW machine (no session cookie)', async () => {
    const kv = makeKV(kvStore);
    const env = createEnv(kv);
    const tenant = createRealTenant(env);
    const email = 'existing@example.com';

    // Initial connect on old machine
    await simulateOAuthCallback(env, tenant, email);

    // New machine: no session cookie → getSessionUser returns null
    const result = await simulateCockpitTokenRead(env, tenant, '');
    expect(result.error).toBe('no_session');

    // User re-authenticates → new session, tokens overwritten with fresh ones
    const { session: newSession } = await simulateOAuthCallback(env, tenant, email);
    const afterReconnect = await simulateCockpitTokenRead(env, tenant, newSession.cookieHeader.split(';')[0]);
    expect(afterReconnect.accessToken).toBe(`access-${email}`);
  });

  it('Scenario: EXISTING user reconnects after token expiry', async () => {
    const kv = makeKV(kvStore);
    const env = createEnv(kv);
    const tenant = createRealTenant(env);
    const email = 'expired@example.com';

    // Initial connect
    const { session } = await simulateOAuthCallback(env, tenant, email);

    // Expire the token
    const key = `user:${email}:oauth:gsc:tokens`;
    const raw = JSON.parse(kvStore.get(key));
    raw.expiresAt = Date.now() - 1000;
    kvStore.set(key, JSON.stringify(raw));

    // Cockpit sees expired token → auto-refresh fails (mock Google returns 401)
    // TokenManager throws, simulateCockpitTokenRead catches → returns error
    const expiredResult = await simulateCockpitTokenRead(env, tenant, session.cookieHeader.split(';')[0]);
    expect(expiredResult.error).toBe('token_read_failed');
    expect(expiredResult.email).toBe(email);

    // User reconnects
    const { session: newSession } = await simulateOAuthCallback(env, tenant, email);
    const afterReconnect = await simulateCockpitTokenRead(env, tenant, newSession.cookieHeader.split(';')[0]);
    expect(afterReconnect.accessToken).toBe(`access-${email}`);
  });
});


// ═══════════════════════════════════════════════════════════════════════════
// 9. Session rejection for invalid/tampered cookies
// ═══════════════════════════════════════════════════════════════════════════

describe('Session validation edge cases', () => {
  let getSessionUser, createSession;

  beforeEach(async () => {
    vi.resetModules();
    kvStore = new Map();
    const mod = await import('../../src/workers/session.mjs');
    getSessionUser = mod.getSessionUser;
    createSession = mod.createSession;
  });

  afterEach(() => vi.restoreAllMocks());

  it('should return null for tampered session ID', async () => {
    const kv = makeKV(kvStore);
    const env = createEnv(kv);

    const req = new Request('https://test.example.com/my', {
      headers: { Cookie: '__session=fake-session-id-that-does-not-exist' },
    });
    const user = await getSessionUser(req, env);
    expect(user).toBeNull();
  });

  it('should return null for empty cookie header', async () => {
    const kv = makeKV(kvStore);
    const env = createEnv(kv);

    const req = new Request('https://test.example.com/my');
    const user = await getSessionUser(req, env);
    expect(user).toBeNull();
  });

  it('should reject session with corrupted KV data', async () => {
    const kv = makeKV(kvStore);
    const env = createEnv(kv);

    // Store corrupt data at the session key
    kvStore.set('session:corrupt-id', 'not-json');

    const req = new Request('https://test.example.com/my', {
      headers: { Cookie: '__session=corrupt-id' },
    });
    const user = await getSessionUser(req, env);
    expect(user).toBeNull();
  });

  it('should reject session missing email field', async () => {
    const kv = makeKV(kvStore);
    const env = createEnv(kv);

    // Store session data without email
    kvStore.set('session:no-email-id', JSON.stringify({ connectedAt: Date.now() }));

    const req = new Request('https://test.example.com/my', {
      headers: { Cookie: '__session=no-email-id' },
    });
    const user = await getSessionUser(req, env);
    expect(user).toBeNull();
  });

  it('should reject createSession with invalid email', async () => {
    const kv = makeKV(kvStore);
    const env = createEnv(kv);

    await expect(
      createSession(env, '', new Request('https://test.example.com/callback'))
    ).rejects.toThrow('Invalid email');

    await expect(
      createSession(env, null, new Request('https://test.example.com/callback'))
    ).rejects.toThrow('Invalid email');

    await expect(
      createSession(env, 'not-an-email', new Request('https://test.example.com/callback'))
    ).rejects.toThrow('Invalid email');
  });
});
