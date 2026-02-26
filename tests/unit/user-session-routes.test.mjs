import { describe, it, expect, vi, beforeEach } from 'vitest';
import workerModule from '../../src/workers/index-notification.mjs';

// ── Helpers ──────────────────────────────────────────────────────────────

function makeKV(store = new Map()) {
  return {
    get: vi.fn(async (key, type) => {
      const v = store.get(key);
      if (v === undefined) return null;
      return type === 'json' ? JSON.parse(v) : v;
    }),
    put: vi.fn(async (key, val) => store.set(key, typeof val === 'string' ? val : JSON.stringify(val))),
    delete: vi.fn(async (key) => store.delete(key)),
    list: vi.fn(async () => ({ keys: [] }))
  };
}

function makeEnv(overrides = {}) {
  return {
    ADMIN_TOKEN: 'test-admin',
    SITE_URL: 'https://visibility.clodo.dev',
    KV_ANALYTICS: makeKV(),
    KV_NOTIFICATIONS: makeKV(),
    KV_HISTORY: makeKV(),
    R2_ANALYTICS: { get: vi.fn(async () => null), put: vi.fn(), list: vi.fn(async () => ({ objects: [], truncated: false })) },
    ...overrides,
  };
}

function makeRequest(path, options = {}) {
  const url = `https://visibility.clodo.dev${path}`;
  return new Request(url, {
    method: options.method || 'GET',
    headers: new Headers(options.headers || {}),
    body: options.body || undefined,
  });
}

const ctx = { waitUntil: vi.fn() };

// ── Tests ────────────────────────────────────────────────────────────────

describe('User Session Routes', () => {

  // ── /my/logout ─────────────────────────────────────────────────────

  describe('GET /my/logout', () => {
    it('redirects to /my with 302', async () => {
      const resp = await workerModule.fetch(makeRequest('/my/logout'), makeEnv(), ctx);
      expect(resp.status).toBe(302);
      expect(resp.headers.get('Location')).toBe('/my');
    });

    it('clears session cookie', async () => {
      const resp = await workerModule.fetch(makeRequest('/my/logout'), makeEnv(), ctx);
      const cookies = resp.headers.get('Set-Cookie');
      expect(cookies).toContain('__session=deleted');
      expect(cookies).toContain('Max-Age=0');
    });

    it('does NOT clear remember cookie (preserve for welcome-back)', async () => {
      const resp = await workerModule.fetch(
        makeRequest('/my/logout', { headers: { Cookie: '__session=abc; __remember=' + btoa('user@test.com') } }),
        makeEnv(),
        ctx
      );
      // Should only have one Set-Cookie clearing __session, NOT __remember
      const cookies = resp.headers.get('Set-Cookie');
      expect(cookies).toContain('__session=deleted');
      expect(cookies).not.toContain('__remember=deleted');
    });
  });

  // ── /my/forget ─────────────────────────────────────────────────────

  describe('GET /my/forget', () => {
    it('redirects to /my with 302', async () => {
      const resp = await workerModule.fetch(makeRequest('/my/forget'), makeEnv(), ctx);
      expect(resp.status).toBe(302);
      expect(resp.headers.get('Location')).toBe('/my');
    });

    it('clears remember cookie', async () => {
      const resp = await workerModule.fetch(makeRequest('/my/forget'), makeEnv(), ctx);
      const cookies = resp.headers.get('Set-Cookie');
      expect(cookies).toContain('__remember=deleted');
      expect(cookies).toContain('Max-Age=0');
    });
  });

  // ── /my/quick-login ────────────────────────────────────────────────

  describe('POST /my/quick-login', () => {
    it('returns 401 when no remember cookie', async () => {
      const resp = await workerModule.fetch(
        makeRequest('/my/quick-login', { method: 'POST' }),
        makeEnv(),
        ctx
      );
      expect(resp.status).toBe(401);
      const body = await resp.json();
      expect(body.error).toBeTruthy();
    });

    it('redirects with remember-cookie cleared when tokens are gone from KV', async () => {
      const encoded = btoa('expired@user.com');
      const resp = await workerModule.fetch(
        makeRequest('/my/quick-login', {
          method: 'POST',
          headers: { Cookie: `__remember=${encoded}` }
        }),
        makeEnv(), // KV returns null for token lookup
        ctx
      );
      expect(resp.status).toBe(302);
      expect(resp.headers.get('Location')).toBe('/my');
      expect(resp.headers.get('Set-Cookie')).toContain('__remember=deleted');
    });

    it('creates session and returns JSON when tokens exist', async () => {
      const email = 'valid@user.com';
      const encoded = btoa(email);
      const store = new Map();
      // Store tokens under the correct key format
      store.set(`user:${email}:oauth:gsc:tokens`, JSON.stringify({ access_token: 'tok' }));
      const kv = makeKV(store);

      const resp = await workerModule.fetch(
        makeRequest('/my/quick-login', {
          method: 'POST',
          headers: { Cookie: `__remember=${encoded}` }
        }),
        makeEnv({ KV_ANALYTICS: kv }),
        ctx
      );

      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.success).toBe(true);
      // Should have a __session cookie set (not cleared)
      const cookie = resp.headers.get('Set-Cookie');
      expect(cookie).toContain('__session=');
      expect(cookie).not.toContain('__session=deleted');
    });
  });
});
