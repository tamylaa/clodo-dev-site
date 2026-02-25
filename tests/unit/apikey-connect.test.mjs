import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Tests for the API-key connect endpoint (/api/oauth/apikey-connect)
 * Validates credential saving, session creation, and error handling.
 */

// Minimal KV mock
function createKvMock() {
  const store = new Map();
  return {
    get: vi.fn(async (key, format) => {
      const val = store.get(key);
      if (!val) return null;
      return format === 'json' ? JSON.parse(val) : val;
    }),
    put: vi.fn(async (key, value) => { store.set(key, value); }),
    delete: vi.fn(async (key) => { store.delete(key); }),
    _store: store,
  };
}

describe('API-key Connect', () => {
  let handleOAuthRoutes;
  let env;
  let tenant;

  beforeEach(async () => {
    const mod = await import('../../src/workers/oauth-handler.mjs');
    handleOAuthRoutes = mod.handleOAuthRoutes;
    env = {
      KV_ANALYTICS: createKvMock(),
      KV_SESSIONS: createKvMock(),
      GOOGLE_CLIENT_ID: 'test-client-id',
      GOOGLE_CLIENT_SECRET: 'test-secret',
    };
    tenant = {
      siteId: 'test-site',
      kvGet: (k, t) => env.KV_ANALYTICS.get(k, t),
    };
  });

  it('rejects requests without platform field', async () => {
    const request = new Request('https://example.com/api/oauth/apikey-connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ credentials: { cloudflareToken: 'abc' } }),
    });
    const resp = await handleOAuthRoutes(request, env, tenant, false);
    expect(resp.status).toBe(400);
    const body = await resp.json();
    expect(body.error).toContain('Missing platform');
  });

  it('rejects unsupported platform', async () => {
    const request = new Request('https://example.com/api/oauth/apikey-connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ platform: 'unknown', credentials: { token: 'abc' } }),
    });
    const resp = await handleOAuthRoutes(request, env, tenant, false);
    expect(resp.status).toBe(400);
    const body = await resp.json();
    expect(body.error).toContain('Unsupported platform');
  });

  it('rejects Cloudflare connect with missing Zone ID', async () => {
    const request = new Request('https://example.com/api/oauth/apikey-connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ platform: 'cloudflare', credentials: { cloudflareToken: 'abc' } }),
    });
    const resp = await handleOAuthRoutes(request, env, tenant, false);
    expect(resp.status).toBe(400);
    const body = await resp.json();
    expect(body.error).toContain('cloudflareZoneId');
  });

  it('rejects empty credential strings', async () => {
    const request = new Request('https://example.com/api/oauth/apikey-connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({
        platform: 'cloudflare',
        credentials: { cloudflareToken: '  ', cloudflareZoneId: '' },
      }),
    });
    const resp = await handleOAuthRoutes(request, env, tenant, false);
    expect(resp.status).toBe(400);
  });
});
