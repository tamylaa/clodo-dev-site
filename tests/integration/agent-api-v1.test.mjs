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
    SITE_URL: 'http://localhost',
    _store: store,
  };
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

  it('should return null for no auth', async () => {
    const { resolveAgentIdentity } = await import('../../src/api/agent-auth.mjs');
    const req = new Request('http://localhost/api/v1/test');
    const result = await resolveAgentIdentity(req, env);
    expect(result.email).toBeNull();
    expect(result.authMethod).toBe('none');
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
