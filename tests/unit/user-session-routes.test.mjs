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
    ENCRYPTION_KEY: 'test-key-32chars-for-vitest-000',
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
      const uuid = 'b1a2c3d4-e5f6-7890-abcd-ef1234567890';
      const email = 'expired@user.com';
      const store = new Map([[`remember:${uuid}`, email]]);
      const kv = makeKV(store); // no oauth tokens — only the remember mapping
      const resp = await workerModule.fetch(
        makeRequest('/my/quick-login', {
          method: 'POST',
          headers: { Cookie: `__remember=${uuid}` }
        }),
        makeEnv({ KV_ANALYTICS: kv }),
        ctx
      );
      expect(resp.status).toBe(302);
      expect(resp.headers.get('Location')).toBe('/my');
      expect(resp.headers.get('Set-Cookie')).toContain('__remember=deleted');
    });

    it('creates session and returns JSON when tokens exist', async () => {
      const uuid = 'c2b3d4e5-f6a7-8901-bcde-f01234567891';
      const email = 'valid@user.com';
      const store = new Map();
      // Seed the remember-me UUID mapping and the OAuth tokens
      store.set(`remember:${uuid}`, email);
      store.set(`user:${email}:oauth:gsc:tokens`, JSON.stringify({ access_token: 'tok' }));
      const kv = makeKV(store);

      const resp = await workerModule.fetch(
        makeRequest('/my/quick-login', {
          method: 'POST',
          headers: { Cookie: `__remember=${uuid}` }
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
