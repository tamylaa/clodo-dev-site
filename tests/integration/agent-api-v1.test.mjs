import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Agent API v1 Tests
 *
 * Tests the v1 versioned API routes, OpenAPI spec endpoint,
 * agent auth middleware, and envelope response format.
 */

import worker from '../../src/workers/index-notification.mjs';

// ── Helpers ──────────────────────────────────────────────────────────────

function createMockEnv() {
  const store = new Map();
  const makeKV = () => ({
    get: vi.fn(async (key) => store.get(key) ?? null),
    put: vi.fn(async (key, value) => { store.set(key, typeof value === 'string' ? value : JSON.stringify(value)); }),
    delete: vi.fn(async (key) => { store.delete(key); }),
    list: vi.fn(async ({ prefix } = {}) => {
      const keys = [];
      for (const k of store.keys()) {
        if (!prefix || k.startsWith(prefix)) keys.push({ name: k });
      }
      return { keys };
    }),
  });

  return {
    KV_ANALYTICS: makeKV(),
    KV_NOTIFICATIONS: makeKV(),
    KV_HISTORY: makeKV(),
    ADMIN_TOKEN: 'test-admin-token',
    ENCRYPTION_KEY: 'test-key-32chars-for-vitest-000',
    SITE_URL: 'http://localhost',
    _store: store,
  };
}

async function hashApiKey(token) {
  const bytes = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function attachAgentKeyD1(env, rows = []) {
  const byHash = new Map(rows.map((row) => [row.key_hash, { ...row }]));
  const byId = new Map(rows.map((row) => [row.id, { ...row }]));

  for (const row of rows) {
    byHash.set(row.key_hash, row);
    byId.set(row.id, row);
  }

  env.DB = {
    prepare: vi.fn((sql) => ({
      bind: vi.fn((...args) => ({
        first: vi.fn(async () => {
          if (sql.includes('FROM agent_api_keys WHERE key_hash')) {
            const [keyHash] = args;
            return byHash.get(keyHash) || null;
          }

          if (sql.includes('FROM agent_api_keys WHERE id = ?')) {
            const [keyId] = args;
            return byId.get(keyId) || null;
          }

          if (sql.includes('SELECT id FROM agent_api_keys WHERE user_email')) {
            const [userEmail] = args;
            const active = [...byId.values()]
              .filter((row) => row.user_email === userEmail && row.revoked_at == null)
              .sort((a, b) => (b.created_at || 0) - (a.created_at || 0))[0];
            return active ? { id: active.id } : null;
          }

          return null;
        }),
        run: vi.fn(async () => {
          if (sql.includes('UPDATE agent_api_keys SET last_used_at')) {
            const [lastUsedAt, keyId] = args;
            const row = byId.get(keyId);
            if (row) {
              row.last_used_at = lastUsedAt;
            }
          }

          if (sql.includes('UPDATE agent_api_keys SET revoked_at')) {
            const [revokedAt, maybeRotatedFrom, maybeKeyId] = args;
            const keyId = args.length >= 3 ? maybeKeyId : maybeRotatedFrom;
            const row = byId.get(keyId);
            if (row) {
              row.revoked_at = revokedAt;
              if (args.length >= 3) {
                row.rotated_from = maybeRotatedFrom;
              }
            }
          }

          if (sql.includes('INSERT INTO agent_api_keys')) {
            const [id, userEmail, keyHash, createdAt, expiresAt, lastUsedAt, revokedAt, rotatedFrom, metadata] = args;
            const row = {
              id,
              user_email: userEmail,
              key_hash: keyHash,
              created_at: createdAt,
              expires_at: expiresAt,
              last_used_at: lastUsedAt,
              revoked_at: revokedAt,
              rotated_from: rotatedFrom,
              metadata,
            };
            byHash.set(keyHash, row);
            byId.set(id, row);
          }

          return { success: true };
        }),
      })),
    })),
    batch: vi.fn(async (statements = []) => {
      for (const statement of statements) {
        if (statement && typeof statement.run === 'function') {
          await statement.run();
        }
      }
      return { success: true };
    }),
  };

  return { byHash, byId };
}

function makeRequest(path, opts = {}) {
  const method = opts.method || 'GET';
  const headers = new Headers(opts.headers || {});
  const url = `http://localhost${path}`;
  const init = { method, headers };
  if (opts.body) init.body = opts.body;
  return new Request(url, init);
}

async function callAPI(env, path, opts = {}) {
  const req = makeRequest(path, opts);
  const res = await worker.fetch(req, env, {});
  const text = await res.text();
  let body;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { status: res.status, body, headers: res.headers };
}

// ── OpenAPI Spec ────────────────────────────────────────────────────────

describe('Agent API — OpenAPI', () => {
  let env;
  beforeEach(() => { env = createMockEnv(); });

  it('should serve OpenAPI spec at /api/openapi.json', async () => {
    const { status, body } = await callAPI(env, '/api/openapi.json');
    expect(status).toBe(200);
    expect(body.openapi).toBe('3.1.0');
    expect(body.info.title).toContain('API');
    expect(body.info.version).toBe('1.0.0');
    expect(body.paths).toBeDefined();
    expect(body.components.securitySchemes).toBeDefined();
    expect(body.tags).toBeDefined();
  });

  it('should include all expected security schemes', async () => {
    const { body } = await callAPI(env, '/api/openapi.json');
    const schemes = body.components.securitySchemes;
    expect(schemes.bearerToken).toBeDefined();
    expect(schemes.sessionCookie).toBeDefined();
    expect(schemes.adminToken).toBeDefined();
    expect(schemes.webhookSignature).toBeDefined();
  });

  it('should include all expected tags', async () => {
    const { body } = await callAPI(env, '/api/openapi.json');
    const tagNames = body.tags.map((t) => t.name);
    expect(tagNames).toContain('Infrastructure');
    expect(tagNames).toContain('Billing');
    expect(tagNames).toContain('Analytics');
    expect(tagNames).toContain('AI');
    expect(tagNames).toContain('Actions');
    expect(tagNames).toContain('Cockpit');
    expect(tagNames).toContain('OAuth');
    expect(tagNames).toContain('Webhooks');
    expect(tagNames).toContain('Admin');
  });

  it('should set Cache-Control on spec response', async () => {
    const { headers } = await callAPI(env, '/api/openapi.json');
    expect(headers.get('Cache-Control')).toMatch(/public/);
  });
});

// ── v1 Public Routes ────────────────────────────────────────────────────

describe('Agent API — v1 Public Routes', () => {
  let env;
  beforeEach(() => { env = createMockEnv(); });

  it('should serve v1 OpenAPI spec without auth', async () => {
    const { status, body } = await callAPI(env, '/api/v1/openapi.json');
    expect(status).toBe(200);
    expect(body.openapi).toBe('3.1.0');
  });

  it('should serve v1 health in envelope format without auth', async () => {
    const { status, body } = await callAPI(env, '/api/v1/health');
    expect(status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.data).toBeDefined();
    expect(body.data.status).toBe('healthy');
    expect(body.error).toBeNull();
  });

  it('should serve v1 billing tiers without auth', async () => {
    const { status, body } = await callAPI(env, '/api/v1/billing/tiers');
    expect(status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.data).toBeDefined();
  });
});

// ── v1 Auth Enforcement ─────────────────────────────────────────────────

describe('Agent API — v1 Auth', () => {
  let env;
  beforeEach(() => { env = createMockEnv(); });

  it('should reject unauthenticated requests to protected endpoints', async () => {
    const { status, body } = await callAPI(env, '/api/v1/cockpit');
    expect(status).toBe(401);
    expect(body.ok).toBe(false);
    expect(body.error).toContain('Authentication required');
    expect(body.data).toBeNull();
  });

  it('should reject unauthenticated billing/status', async () => {
    const { status, body } = await callAPI(env, '/api/v1/billing/status');
    expect(status).toBe(401);
    expect(body.ok).toBe(false);
  });

  it('should reject unauthenticated analytics endpoints', async () => {
    const endpoints = [
      '/api/v1/analytics/consolidated',
      '/api/v1/analytics/recommendations',
      '/api/v1/analytics/metrics',
      '/api/v1/analytics/insights',
    ];
    for (const ep of endpoints) {
      const { status, body } = await callAPI(env, ep);
      expect(status).toBe(401);
      expect(body.ok).toBe(false);
    }
  });

  it('should reject unauthenticated AI endpoints', async () => {
    const { status, body } = await callAPI(env, '/api/v1/ai/status');
    expect(status).toBe(401);
    expect(body.ok).toBe(false);
  });

  it('should allow admin token to access protected endpoints', async () => {
    const { status, body } = await callAPI(env, '/api/v1/diagnostics/slo', {
      headers: { Authorization: 'Bearer test-admin-token' },
    });
    expect(status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.data).toBeDefined();
  });

  it('should reject non-admin from diagnostics/slo', async () => {
    // Create a user API key
    env._store.set('apikey:vk_testkey123', 'user@test.com');

    const { status, body } = await callAPI(env, '/api/v1/diagnostics/slo', {
      headers: { Authorization: 'Bearer vk_testkey123' },
    });
    expect(status).toBe(403);
    expect(body.ok).toBe(false);
    expect(body.error).toContain('Admin access required');
  });

  it('should authenticate via API key in KV', async () => {
    // Seed API key mapping
    env._store.set('apikey:vk_testkey123', 'user@test.com');

    const { status, body } = await callAPI(env, '/api/v1/billing/status', {
      headers: { Authorization: 'Bearer vk_testkey123' },
    });
    // 200 since billing status will run (billing data may be empty but request is authed)
    expect(status).toBe(200);
    expect(body.ok).toBe(true);
  });

  it('should return KEY_EXPIRED contract for expired D1 key', async () => {
    const token = 'vk_http_expired_key';
    const keyHash = await hashApiKey(token);
    const expiredAt = Math.floor(Date.now() / 1000) - 30;
    attachAgentKeyD1(env, [{
      id: 'ak_http_expired',
      user_email: 'expired-http@example.com',
      key_hash: keyHash,
      created_at: Math.floor(Date.now() / 1000) - 600,
      expires_at: expiredAt,
      last_used_at: null,
      revoked_at: null,
      rotated_from: null,
      metadata: null,
    }]);

    const { status, body } = await callAPI(env, '/api/v1/billing/status', {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(status).toBe(401);
    expect(body.error).toBe('KEY_EXPIRED');
    expect(body.expiredAt).toBe(new Date(expiredAt * 1000).toISOString());
    expect(body.hint).toBe('rotate via POST /api/v1/auth/keys/rotate');
  });

  it('should return KEY_REVOKED contract for revoked D1 key', async () => {
    const token = 'vk_http_revoked_key';
    const keyHash = await hashApiKey(token);
    const revokedAt = Math.floor(Date.now() / 1000) - 10;
    attachAgentKeyD1(env, [{
      id: 'ak_http_revoked',
      user_email: 'revoked-http@example.com',
      key_hash: keyHash,
      created_at: Math.floor(Date.now() / 1000) - 600,
      expires_at: Math.floor(Date.now() / 1000) + 600,
      last_used_at: null,
      revoked_at: revokedAt,
      rotated_from: null,
      metadata: null,
    }]);

    const { status, body } = await callAPI(env, '/api/v1/billing/status', {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(status).toBe(401);
    expect(body.error).toBe('KEY_REVOKED');
    expect(body.revokedAt).toBe(new Date(revokedAt * 1000).toISOString());
  });

  it('should return KEY_NOT_FOUND contract when bearer key is unknown', async () => {
    attachAgentKeyD1(env, []);

    const { status, body } = await callAPI(env, '/api/v1/billing/status', {
      headers: { Authorization: 'Bearer vk_unknown_key' },
    });

    expect(status).toBe(401);
    expect(body.error).toBe('KEY_NOT_FOUND');
  });

  it('rotate with valid key returns new key and old key is rejected afterwards', async () => {
    env.FF_AGENT_KEY_ROTATION_ENDPOINTS = 'true';
    const now = Math.floor(Date.now() / 1000);
    const oldToken = 'vk_rotate_old_key';
    const oldHash = await hashApiKey(oldToken);

    attachAgentKeyD1(env, [{
      id: 'ak_old_rotate',
      user_email: 'rotate-user@example.com',
      key_hash: oldHash,
      created_at: now - 60,
      expires_at: now + 3600,
      last_used_at: null,
      revoked_at: null,
      rotated_from: null,
      metadata: null,
    }]);

    const rotate = await callAPI(env, '/api/v1/auth/keys/rotate', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${oldToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ label: 'CI rotate', ttlDays: 30 }),
    });

    expect(rotate.status).toBe(200);
    expect(rotate.body.key).toMatch(/^vk_[a-f0-9]{64}$/);
    expect(rotate.body.keyId).toMatch(/^ak_/);
    expect(rotate.body.rotatedFrom).toBe('ak_old_rotate');
    expect(typeof rotate.body.expiresAt).toBe('string');

    const oldKeyStatus = await callAPI(env, '/api/v1/billing/status', {
      headers: { Authorization: `Bearer ${oldToken}` },
    });
    expect(oldKeyStatus.status).toBe(401);
    expect(oldKeyStatus.body.error).toBe('KEY_REVOKED');

    const newKeyStatus = await callAPI(env, '/api/v1/billing/status', {
      headers: { Authorization: `Bearer ${rotate.body.key}` },
    });
    expect(newKeyStatus.status).toBe(200);
    expect(newKeyStatus.body.ok).toBe(true);
  });

  it('auth key probe endpoint returns current key metadata for valid key', async () => {
    env.FF_AGENT_KEY_ROTATION_ENDPOINTS = 'true';
    const now = Math.floor(Date.now() / 1000);
    const token = 'vk_probe_current_key';
    const keyHash = await hashApiKey(token);

    attachAgentKeyD1(env, [{
      id: 'ak_probe_current',
      user_email: 'probe-user@example.com',
      key_hash: keyHash,
      created_at: now - 60,
      expires_at: now + 3600,
      last_used_at: null,
      revoked_at: null,
      rotated_from: null,
      metadata: null,
    }]);

    const probe = await callAPI(env, '/api/v1/auth/keys/current', {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(probe.status).toBe(200);
    expect(probe.body.keyId).toBe('ak_probe_current');
    expect(probe.body.email).toBe('probe-user@example.com');
    expect(probe.body.source).toBe('d1');
  });

  it('rotate with expired key returns 401', async () => {
    env.FF_AGENT_KEY_ROTATION_ENDPOINTS = 'true';
    const now = Math.floor(Date.now() / 1000);
    const token = 'vk_rotate_expired';
    const keyHash = await hashApiKey(token);

    attachAgentKeyD1(env, [{
      id: 'ak_rotate_expired',
      user_email: 'expired-rotate@example.com',
      key_hash: keyHash,
      created_at: now - 1000,
      expires_at: now - 20,
      last_used_at: null,
      revoked_at: null,
      rotated_from: null,
      metadata: null,
    }]);

    const rotate = await callAPI(env, '/api/v1/auth/keys/rotate', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ttlDays: 30 }),
    });

    expect(rotate.status).toBe(401);
    expect(rotate.body.error).toBe('KEY_EXPIRED');
  });

  it('revoke own key succeeds and that key is rejected afterwards', async () => {
    env.FF_AGENT_KEY_ROTATION_ENDPOINTS = 'true';
    const now = Math.floor(Date.now() / 1000);
    const ownToken = 'vk_revoke_own_key';
    const ownHash = await hashApiKey(ownToken);

    attachAgentKeyD1(env, [{
      id: 'ak_revoke_own',
      user_email: 'owner@example.com',
      key_hash: ownHash,
      created_at: now - 60,
      expires_at: now + 3600,
      last_used_at: null,
      revoked_at: null,
      rotated_from: null,
      metadata: null,
    }]);

    const revoke = await callAPI(env, '/api/v1/auth/keys/revoke', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ keyId: 'ak_revoke_own' }),
    });

    expect(revoke.status).toBe(200);
    expect(revoke.body.revoked).toBe(true);
    expect(revoke.body.keyId).toBe('ak_revoke_own');
    expect(typeof revoke.body.revokedAt).toBe('string');

    const postRevoke = await callAPI(env, '/api/v1/billing/status', {
      headers: { Authorization: `Bearer ${ownToken}` },
    });
    expect(postRevoke.status).toBe(401);
    expect(postRevoke.body.error).toBe('KEY_REVOKED');
  });

  it('revoke other user key without admin returns 403', async () => {
    env.FF_AGENT_KEY_ROTATION_ENDPOINTS = 'true';
    const now = Math.floor(Date.now() / 1000);
    const callerToken = 'vk_revoke_caller';
    const callerHash = await hashApiKey(callerToken);
    const otherToken = 'vk_revoke_other';
    const otherHash = await hashApiKey(otherToken);

    attachAgentKeyD1(env, [
      {
        id: 'ak_revoke_caller',
        user_email: 'caller@example.com',
        key_hash: callerHash,
        created_at: now - 120,
        expires_at: now + 3600,
        last_used_at: null,
        revoked_at: null,
        rotated_from: null,
        metadata: null,
      },
      {
        id: 'ak_revoke_other',
        user_email: 'other@example.com',
        key_hash: otherHash,
        created_at: now - 120,
        expires_at: now + 3600,
        last_used_at: null,
        revoked_at: null,
        rotated_from: null,
        metadata: null,
      }
    ]);

    const revoke = await callAPI(env, '/api/v1/auth/keys/revoke', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${callerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ keyId: 'ak_revoke_other' }),
    });

    expect(revoke.status).toBe(403);

    const otherStillValid = await callAPI(env, '/api/v1/billing/status', {
      headers: { Authorization: `Bearer ${otherToken}` },
    });
    expect(otherStillValid.status).toBe(200);
    expect(otherStillValid.body.ok).toBe(true);
  });

  it('returns standard 404 for rotate/revoke when FF_AGENT_KEY_ROTATION_ENDPOINTS is OFF', async () => {
    env.FF_AGENT_KEY_ROTATION_ENDPOINTS = 'false';
    const token = 'vk_rotation_flag_off';
    env._store.set(`apikey:${token}`, 'flag-off@example.com');

    const rotate = await callAPI(env, '/api/v1/auth/keys/rotate', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ttlDays: 30 }),
    });

    const revoke = await callAPI(env, '/api/v1/auth/keys/revoke', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ keyId: 'ak_any' }),
    });

    expect(rotate.status).toBe(404);
    expect(revoke.status).toBe(404);
    expect(String(rotate.body?.error || '')).toContain('Unknown v1 endpoint');
    expect(String(revoke.body?.error || '')).toContain('Unknown v1 endpoint');
    expect(String(rotate.body?.error || '').toLowerCase()).not.toContain('feature disabled');
    expect(String(revoke.body?.error || '').toLowerCase()).not.toContain('feature disabled');
  });
});

// ── v1 Envelope Format ──────────────────────────────────────────────────

describe('Agent API — v1 Response Envelope', () => {
  let env;
  beforeEach(() => { env = createMockEnv(); });

  it('should wrap health response in envelope', async () => {
    const { body } = await callAPI(env, '/api/v1/health');
    expect(body).toHaveProperty('ok');
    expect(body).toHaveProperty('data');
    expect(body).toHaveProperty('error');
    expect(body).toHaveProperty('meta');
  });

  it('should wrap errors in envelope for 401', async () => {
    const { body } = await callAPI(env, '/api/v1/cockpit');
    expect(body.ok).toBe(false);
    expect(body.data).toBeNull();
    expect(typeof body.error).toBe('string');
  });

  it('should return 404 in envelope for unknown v1 routes', async () => {
    const { status, body } = await callAPI(env, '/api/v1/nonexistent', {
      headers: { Authorization: 'Bearer test-admin-token' },
    });
    expect(status).toBe(404);
    expect(body.ok).toBe(false);
    expect(body.error).toContain('Unknown v1 endpoint');
  });
});

// ── Agent Auth Module ───────────────────────────────────────────────────

describe('Agent Auth — resolveAgentIdentity', () => {
  let env;

  beforeEach(() => { env = createMockEnv(); });

  it('should resolve admin from admin token', async () => {
    const { resolveAgentIdentity } = await import('../../src/api/agent-auth.mjs');
    const req = new Request('http://localhost/api/v1/test', {
      headers: { Authorization: 'Bearer test-admin-token' },
    });
    const result = await resolveAgentIdentity(req, env);
    expect(result.email).toBe('__admin__');
    expect(result.authMethod).toBe('admin_token');
  });

  it('should resolve user from API key', async () => {
    const { resolveAgentIdentity } = await import('../../src/api/agent-auth.mjs');
    env._store.set('apikey:vk_abc123', 'agent@example.com');
    const req = new Request('http://localhost/api/v1/test', {
      headers: { Authorization: 'Bearer vk_abc123' },
    });
    const result = await resolveAgentIdentity(req, env);
    expect(result.email).toBe('agent@example.com');
    expect(result.authMethod).toBe('api_key');
  });

  it('should resolve user from valid D1 API key', async () => {
    const { resolveAgentIdentity } = await import('../../src/api/agent-auth.mjs');
    const token = 'vk_d1_valid_key';
    const keyHash = await hashApiKey(token);
    attachAgentKeyD1(env, [{
      id: 'ak_valid',
      key_hash: keyHash,
      user_email: 'd1-agent@example.com',
      created_at: Math.floor(Date.now() / 1000) - 10,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      revoked_at: null,
      metadata: JSON.stringify({ scope: 'default' }),
    }]);

    const req = new Request('http://localhost/api/v1/test', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const result = await resolveAgentIdentity(req, env);

    expect(result.email).toBe('d1-agent@example.com');
    expect(result.authMethod).toBe('api_key');
  });

  it('should reject expired D1 API key even if KV mapping exists', async () => {
    const { resolveAgentIdentity } = await import('../../src/api/agent-auth.mjs');
    const token = 'vk_d1_expired_key';
    const keyHash = await hashApiKey(token);
    attachAgentKeyD1(env, [{
      id: 'ak_expired',
      key_hash: keyHash,
      user_email: 'expired-agent@example.com',
      created_at: Math.floor(Date.now() / 1000) - 120,
      expires_at: Math.floor(Date.now() / 1000) - 30,
      revoked_at: null,
      metadata: null,
    }]);
    env._store.set(`apikey:${token}`, 'legacy@example.com');
    env.FF_AGENT_KEYS_KV_FALLBACK = 'true';

    const req = new Request('http://localhost/api/v1/test', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const result = await resolveAgentIdentity(req, env);

    expect(result.email).toBeNull();
    expect(result.authMethod).toBe('none');
  });

  it('should resolve legacy KV key during migration fallback', async () => {
    const { resolveAgentIdentity } = await import('../../src/api/agent-auth.mjs');
    const token = 'vk_legacy_kv_key';
    env._store.set(`apikey:${token}`, 'legacy-agent@example.com');
    env.FF_AGENT_KEYS_KV_FALLBACK = 'true';
    attachAgentKeyD1(env, []);

    const req = new Request('http://localhost/api/v1/test', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const result = await resolveAgentIdentity(req, env);

    expect(result.email).toBe('legacy-agent@example.com');
    expect(result.authMethod).toBe('api_key');
  });

  it('should return null for no auth', async () => {
    const { resolveAgentIdentity } = await import('../../src/api/agent-auth.mjs');
    const req = new Request('http://localhost/api/v1/test');
    const result = await resolveAgentIdentity(req, env);
    expect(result.email).toBeNull();
    expect(result.authMethod).toBe('none');
  });
});

describe('Agent Auth — resolveAgentKey (T2-01)', () => {
  let env;

  beforeEach(() => { env = createMockEnv(); });

  it('valid D1 key resolves correctly and updates last_used_at', async () => {
    const { resolveAgentKey } = await import('../../src/api/agent-auth.mjs');
    const now = Math.floor(Date.now() / 1000);
    const token = 'vk_d1_valid_key_last_used';
    const keyHash = await hashApiKey(token);
    const d1 = attachAgentKeyD1(env, [{
      id: 'ak_valid_last_used',
      user_email: 'd1-valid@example.com',
      key_hash: keyHash,
      created_at: now - 120,
      expires_at: now + 3600,
      last_used_at: null,
      revoked_at: null,
      rotated_from: null,
      metadata: JSON.stringify({ label: 'primary' }),
    }]);

    const result = await resolveAgentKey(token, env);

    expect(result.valid).toBe(true);
    expect(result.email).toBe('d1-valid@example.com');
    expect(result.keyId).toBe('ak_valid_last_used');
    expect(result.source).toBe('d1');
    expect(d1.byHash.get(keyHash)?.last_used_at).toBeTypeOf('number');
  });

  it('expired D1 key returns KEY_EXPIRED with correct timestamp', async () => {
    const { resolveAgentKey } = await import('../../src/api/agent-auth.mjs');
    const now = Math.floor(Date.now() / 1000);
    const expiredAt = now - 25;
    const token = 'vk_d1_expired_contract';
    const keyHash = await hashApiKey(token);
    attachAgentKeyD1(env, [{
      id: 'ak_expired_contract',
      user_email: 'd1-expired@example.com',
      key_hash: keyHash,
      created_at: now - 1000,
      expires_at: expiredAt,
      last_used_at: null,
      revoked_at: null,
      rotated_from: null,
      metadata: null,
    }]);

    const result = await resolveAgentKey(token, env);

    expect(result.valid).toBe(false);
    expect(result.reason).toBe('KEY_EXPIRED');
    expect(result.expiredAt).toBe(expiredAt);
  });

  it('legacy KV key resolves via fallback and logs legacy usage', async () => {
    const { resolveAgentKey } = await import('../../src/api/agent-auth.mjs');
    const token = 'vk_legacy_fallback_tracking';
    env._store.set(`apikey:${token}`, 'legacy-agent@example.com');
    env.FF_AGENT_KEYS_D1_READ = 'true';
    env.FF_AGENT_KEYS_KV_FALLBACK = 'true';
    attachAgentKeyD1(env, []);

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => { });
    const result = await resolveAgentKey(token, env);

    expect(result.valid).toBe(true);
    expect(result.email).toBe('legacy-agent@example.com');
    expect(result.source).toBe('kv_legacy');
    expect(warnSpy).toHaveBeenCalled();
    expect(warnSpy.mock.calls[0][0]).toMatchObject({ event: 'legacy_key_used' });

    warnSpy.mockRestore();
  });

  it('revoked D1 key returns KEY_REVOKED regardless of expiry', async () => {
    const { resolveAgentKey } = await import('../../src/api/agent-auth.mjs');
    const now = Math.floor(Date.now() / 1000);
    const revokedAt = now - 10;
    const token = 'vk_d1_revoked_key';
    const keyHash = await hashApiKey(token);
    attachAgentKeyD1(env, [{
      id: 'ak_revoked_contract',
      user_email: 'd1-revoked@example.com',
      key_hash: keyHash,
      created_at: now - 1200,
      expires_at: now - 20,
      last_used_at: null,
      revoked_at: revokedAt,
      rotated_from: null,
      metadata: null,
    }]);

    const result = await resolveAgentKey(token, env);

    expect(result.valid).toBe(false);
    expect(result.reason).toBe('KEY_REVOKED');
    expect(result.revokedAt).toBe(revokedAt);
  });

  it('returns hard 401 AUTH_DISABLED and skips KV lookup when both auth paths are OFF', async () => {
    env.FF_AGENT_KEYS_D1_READ = 'false';
    env.FF_AGENT_KEYS_KV_FALLBACK = 'false';
    env.KV_CACHE = {
      get: vi.fn(async () => null),
      put: vi.fn(async () => { }),
      delete: vi.fn(async () => { }),
      list: vi.fn(async () => ({ keys: [] })),
    };
    const token = 'vk_dual_off_auth';
    env._store.set(`apikey:${token}`, 'dual-off@example.com');
    env.KV_ANALYTICS.get.mockClear();

    const { status, body } = await callAPI(env, '/api/v1/billing/status', {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(status).toBe(401);
    expect(body.error).toBe('AUTH_DISABLED');
    expect(env.KV_ANALYTICS.get).not.toHaveBeenCalled();
  });
});

// ── P0-A: Service-binding auth bypass regression ────────────────────────

describe('Agent Auth — service-binding bypass prevention', () => {
  let env;

  beforeEach(() => { env = createMockEnv(); });

  it('should NOT grant __service__ based on hostname alone (CVE-style bypass)', async () => {
    const { resolveAgentIdentity } = await import('../../src/api/agent-auth.mjs');
    // Simulate request from a non-.dev, non-localhost, non-.workers.dev hostname
    // This was previously enough to gain __service__ access
    const req = new Request('https://evil.example.com/api/v1/test');
    const result = await resolveAgentIdentity(req, env);
    expect(result.email).toBeNull();
    expect(result.authMethod).toBe('none');
  });

  it('should NOT grant __service__ for custom-domain requests without secret', async () => {
    const { resolveAgentIdentity } = await import('../../src/api/agent-auth.mjs');
    const req = new Request('https://visibility.clodo.com/api/v1/test');
    const result = await resolveAgentIdentity(req, env);
    expect(result.email).toBeNull();
    expect(result.authMethod).toBe('none');
  });

  it('should grant __service__ ONLY with valid X-Internal-Secret', async () => {
    const { resolveAgentIdentity } = await import('../../src/api/agent-auth.mjs');
    env.INTERNAL_SECRET = 'test-internal-secret';
    const req = new Request('https://internal.service/api/v1/test', {
      headers: { 'X-Internal-Secret': 'test-internal-secret' },
    });
    const result = await resolveAgentIdentity(req, env);
    expect(result.email).toBe('__service__');
    expect(result.authMethod).toBe('service_binding');
  });

  it('should reject wrong X-Internal-Secret', async () => {
    const { resolveAgentIdentity } = await import('../../src/api/agent-auth.mjs');
    env.INTERNAL_SECRET = 'test-internal-secret';
    const req = new Request('https://internal.service/api/v1/test', {
      headers: { 'X-Internal-Secret': 'wrong-secret' },
    });
    const result = await resolveAgentIdentity(req, env);
    expect(result.email).toBeNull();
    expect(result.authMethod).toBe('none');
  });

  it('should not grant __service__ when INTERNAL_SECRET is unset', async () => {
    const { resolveAgentIdentity } = await import('../../src/api/agent-auth.mjs');
    // env.INTERNAL_SECRET is undefined by default in createMockEnv
    const req = new Request('https://internal.service/api/v1/test', {
      headers: { 'X-Internal-Secret': 'any-value' },
    });
    const result = await resolveAgentIdentity(req, env);
    expect(result.email).toBeNull();
    expect(result.authMethod).toBe('none');
  });
});

// ── P0-B: Session identity type-safety regression ───────────────────────

describe('Agent Auth — session identity returns string email', () => {
  let env;

  beforeEach(() => { env = createMockEnv(); });

  it('should return email as string (not session object) from cookie auth', async () => {
    const { resolveAgentIdentity } = await import('../../src/api/agent-auth.mjs');
    // Seed a valid session in KV (store as object since mock get() doesn't
    // auto-parse 'json' format like real KV does)
    const sessionId = 'test-session-id-abc';
    env._store.set(`session:${sessionId}`, { email: 'user@example.com', connectedAt: Date.now() });

    const req = new Request('http://localhost/api/v1/test', {
      headers: { Cookie: `__session=${sessionId}` },
    });
    const result = await resolveAgentIdentity(req, env);

    // Critical: email must be a string, not { email, sessionId } object
    expect(result.email).toBe('user@example.com');
    expect(typeof result.email).toBe('string');
    expect(result.authMethod).toBe('session');
  });

  it('should produce valid rate-limit key from session identity', async () => {
    const { resolveAgentIdentity } = await import('../../src/api/agent-auth.mjs');
    const sessionId = 'rl-test-session';
    env._store.set(`session:${sessionId}`, { email: 'rl-user@test.com', connectedAt: Date.now() });

    const req = new Request('http://localhost/api/v1/test', {
      headers: { Cookie: `__session=${sessionId}` },
    });
    const result = await resolveAgentIdentity(req, env);

    // Rate-limit key must not be "rl:agent:[object Object]"
    const rlKey = `rl:agent:${result.email}`;
    expect(rlKey).toBe('rl:agent:rl-user@test.com');
    expect(rlKey).not.toContain('[object Object]');
  });
});

// ── Agent Auth — API Key Generation ──────────────────────────────────────

describe('Agent Auth — generateAPIKey', () => {
  let env;
  beforeEach(() => { env = createMockEnv(); });

  it('should generate a key with vk_ prefix', async () => {
    const { generateAPIKey } = await import('../../src/api/agent-auth.mjs');
    const key = await generateAPIKey(env, 'user@test.com');
    expect(key).toMatch(/^vk_[a-f0-9]{64}$/);
  });

  it('should store bi-directional mapping', async () => {
    const { generateAPIKey } = await import('../../src/api/agent-auth.mjs');
    const key = await generateAPIKey(env, 'two@test.com');
    // apikey:key → email (plaintext key, email as value)
    expect(env._store.get(`apikey:${key}`)).toBe('two@test.com');
    // user:apikey:<hash> → key (hashed email key, key as value)
    const userKeyEntries = [...env._store.entries()].filter(([k]) => k.startsWith('user:apikey:'));
    expect(userKeyEntries.length).toBe(1);
    expect(userKeyEntries[0][1]).toBe(key);
  });

  it('should revoke old key when generating new one', async () => {
    const { generateAPIKey } = await import('../../src/api/agent-auth.mjs');
    const key1 = await generateAPIKey(env, 'replace@test.com');
    const key2 = await generateAPIKey(env, 'replace@test.com');

    expect(key1).not.toBe(key2);
    // Old key should be deleted
    expect(env._store.has(`apikey:${key1}`)).toBe(false);
    // New key should exist
    expect(env._store.get(`apikey:${key2}`)).toBe('replace@test.com');
  });
});

// ── OpenAPI Spec Validation ──────────────────────────────────────────────

describe('OpenAPI Spec — Structure', () => {
  it('should export the spec object', async () => {
    const { OPENAPI_SPEC } = await import('../../src/api/openapi-spec.mjs');
    expect(OPENAPI_SPEC.openapi).toBe('3.1.0');
    expect(OPENAPI_SPEC.info.title).toContain('API');
  });

  it('should have paths defined', async () => {
    const { OPENAPI_SPEC } = await import('../../src/api/openapi-spec.mjs');
    expect(Object.keys(OPENAPI_SPEC.paths).length).toBeGreaterThan(10);
  });

  it('should have schemas for Error, HealthCheck, BillingStatus', async () => {
    const { OPENAPI_SPEC } = await import('../../src/api/openapi-spec.mjs');
    const schemas = OPENAPI_SPEC.components.schemas;
    expect(schemas.Error).toBeDefined();
    expect(schemas.HealthCheck).toBeDefined();
    expect(schemas.BillingStatus).toBeDefined();
    expect(schemas.TierInfo).toBeDefined();
  });

  it('should reference correct schema types', async () => {
    const { OPENAPI_SPEC } = await import('../../src/api/openapi-spec.mjs');
    const healthPath = OPENAPI_SPEC.paths['/health'];
    expect(healthPath.get.operationId).toBe('getHealth');
    expect(healthPath.get.tags).toContain('Infrastructure');
  });
});
