import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  getSessionUser,
  createSession,
  destroySession,
  userSiteId,
  createRememberCookie,
  getRememberedEmail,
  clearRememberCookie
} from '../../src/workers/session.mjs';

// ── Helpers ──────────────────────────────────────────────────────────────

function makeRequest(cookies = '', url = 'https://visibility.clodo.dev/my') {
  return new Request(url, {
    headers: new Headers(cookies ? { Cookie: cookies } : {})
  });
}

function makeEnv(store = new Map()) {
  const kv = {
    get: vi.fn(async (key, type) => {
      const v = store.get(key);
      if (v === undefined) return null;
      return type === 'json' ? JSON.parse(v) : v;
    }),
    put: vi.fn(async (key, val, opts) => store.set(key, val)),
    delete: vi.fn(async (key) => store.delete(key))
  };
  return { KV_ANALYTICS: kv };
}

// ── Tests ────────────────────────────────────────────────────────────────

describe('session.mjs', () => {

  // ── getSessionUser ─────────────────────────────────────────────────

  describe('getSessionUser()', () => {
    it('returns null when no cookie header', async () => {
      const result = await getSessionUser(makeRequest(), makeEnv());
      expect(result).toBeNull();
    });

    it('returns null when __session cookie is missing', async () => {
      const result = await getSessionUser(makeRequest('other=abc'), makeEnv());
      expect(result).toBeNull();
    });

    it('returns user when valid session exists in KV', async () => {
      const store = new Map();
      store.set('session:abc-123', JSON.stringify({ email: 'test@example.com' }));
      const env = makeEnv(store);
      const result = await getSessionUser(makeRequest('__session=abc-123'), env);
      expect(result).toEqual({ email: 'test@example.com', sessionId: 'abc-123' });
    });

    it('returns null when session not in KV', async () => {
      const result = await getSessionUser(makeRequest('__session=expired'), makeEnv());
      expect(result).toBeNull();
    });

    it('returns null when KV data has no email', async () => {
      const store = new Map();
      store.set('session:no-email', JSON.stringify({ connectedAt: 123 }));
      const result = await getSessionUser(makeRequest('__session=no-email'), makeEnv(store));
      expect(result).toBeNull();
    });

    it('returns null when KV throws', async () => {
      const env = { KV_ANALYTICS: { get: vi.fn(async () => { throw new Error('KV down'); }) } };
      const result = await getSessionUser(makeRequest('__session=crash'), env);
      expect(result).toBeNull();
    });

    it('uses KV_SESSIONS when available', async () => {
      const sessionsKV = { get: vi.fn(async () => JSON.stringify({ email: 'sep@kv.com' })) };
      const env = { KV_SESSIONS: sessionsKV, KV_ANALYTICS: { get: vi.fn() } };
      const result = await getSessionUser(makeRequest('__session=s1'), env);
      expect(sessionsKV.get).toHaveBeenCalledWith('session:s1', 'json');
      expect(env.KV_ANALYTICS.get).not.toHaveBeenCalled();
    });
  });

  // ── createSession ──────────────────────────────────────────────────

  describe('createSession()', () => {
    it('stores session in KV and returns cookie header', async () => {
      const env = makeEnv();
      const request = makeRequest('', 'https://visibility.clodo.dev/my');
      const result = await createSession(env, 'user@site.com', request);

      expect(result.sessionId).toBeTruthy();
      expect(result.cookieHeader).toContain('__session=');
      expect(result.cookieHeader).toContain('HttpOnly');
      expect(result.cookieHeader).toContain('Secure');
      expect(result.cookieHeader).toContain('SameSite=Lax');
      expect(result.cookieHeader).toContain('Path=/');
      expect(result.cookieHeader).toMatch(/Max-Age=\d+/);

      // Verify KV write
      expect(env.KV_ANALYTICS.put).toHaveBeenCalledOnce();
      const [key, val, opts] = env.KV_ANALYTICS.put.mock.calls[0];
      expect(key).toMatch(/^session:/);
      const parsed = JSON.parse(val);
      expect(parsed.email).toBe('user@site.com');
      expect(opts.expirationTtl).toBe(30 * 24 * 60 * 60);
    });

    it('omits Secure flag for HTTP (local dev)', async () => {
      const env = makeEnv();
      const request = makeRequest('', 'http://localhost:8787/my');
      const { cookieHeader } = await createSession(env, 'dev@local.com', request);
      expect(cookieHeader).not.toContain('Secure');
    });

    it('applies tenant-configured cookie domain and SameSite policy', async () => {
      const env = makeEnv();
      const request = makeRequest('', 'https://app.clientbrand.com/my');
      const { cookieHeader } = await createSession(env, 'owner@clientbrand.com', request, {
        authIdentity: {
          sessionCookieDomain: 'app.clientbrand.com',
          sessionCookieSameSite: 'none',
        },
      });
      const rememberCookie = await createRememberCookie(env, 'owner@clientbrand.com', request, {
        authIdentity: {
          sessionCookieDomain: 'app.clientbrand.com',
          sessionCookieSameSite: 'none',
        },
      });

      expect(cookieHeader).toContain('Domain=app.clientbrand.com');
      expect(cookieHeader).toContain('SameSite=None');
      expect(rememberCookie).toContain('Domain=app.clientbrand.com');
      expect(rememberCookie).toContain('SameSite=None');
    });

    it('downgrades SameSite=None on insecure local HTTP requests', async () => {
      const env = makeEnv();
      const request = makeRequest('', 'http://localhost:8787/my');
      const { cookieHeader } = await createSession(env, 'local@test.com', request, {
        authIdentity: {
          sessionCookieSameSite: 'none',
          sessionCookieSecureOnly: false,
        },
      });

      expect(cookieHeader).toContain('SameSite=Lax');
      expect(cookieHeader).not.toContain('SameSite=None');
      expect(cookieHeader).not.toContain('Secure');
    });

    it('generates unique session IDs', async () => {
      const env = makeEnv();
      const req = makeRequest('', 'https://a.com/my');
      const s1 = await createSession(env, 'a@a.com', req);
      const s2 = await createSession(env, 'a@a.com', req);
      expect(s1.sessionId).not.toBe(s2.sessionId);
    });
  });

  // ── destroySession ────────────────────────────────────────────────

  describe('destroySession()', () => {
    it('deletes session from KV and returns expired cookie', async () => {
      const store = new Map();
      store.set('session:del-me', JSON.stringify({ email: 'bye@x.com' }));
      const env = makeEnv(store);
      const cookie = await destroySession(makeRequest('__session=del-me'), env);

      expect(env.KV_ANALYTICS.delete).toHaveBeenCalledWith('session:del-me');
      expect(cookie).toContain('__session=deleted');
      expect(cookie).toContain('Max-Age=0');
    });

    it('returns expired cookie even with no session cookie', async () => {
      const env = makeEnv();
      const cookie = await destroySession(makeRequest(), env);
      expect(cookie).toContain('Max-Age=0');
      expect(env.KV_ANALYTICS.delete).not.toHaveBeenCalled();
    });
  });

  // ── userSiteId ─────────────────────────────────────────────────────

  describe('userSiteId()', () => {
    it('returns user-scoped siteId', () => {
      expect(userSiteId('alice@gmail.com')).toBe('user:alice@gmail.com');
    });
  });

  // ── Remember-Me Cookie ────────────────────────────────────────────

  describe('createRememberCookie()', () => {
    it('returns Set-Cookie with KV UUID and writes to KV', async () => {
      const env = makeEnv();
      const cookie = await createRememberCookie(env, 'test@example.com', makeRequest());
      expect(cookie).toContain('__remember=');
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('Secure');
      expect(cookie).toContain('SameSite=Lax');
      expect(cookie).toContain('Path=/');
      // 90 days in seconds
      expect(cookie).toContain(`Max-Age=${90 * 24 * 60 * 60}`);

      // Extract value
      const value = cookie.split('__remember=')[1].split(';')[0];
      expect(env.KV_ANALYTICS.put).toHaveBeenCalledWith(
        `remember:${value}`,
        'test@example.com',
        expect.any(Object)
      );
    });

    it('omits Secure for HTTP', async () => {
      const env = makeEnv();
      const cookie = await createRememberCookie(env, 'a@b.com', makeRequest('', 'http://localhost:8787'));
      expect(cookie).not.toContain('Secure');
    });

    it('handles emails with special characters', async () => {
      const env = makeEnv();
      const cookie = await createRememberCookie(env, 'user+tag@example.co.uk', makeRequest());
      const value = cookie.split('__remember=')[1].split(';')[0];
      expect(env.KV_ANALYTICS.put).toHaveBeenCalledWith(
        `remember:${value}`,
        'user+tag@example.co.uk',
        expect.any(Object)
      );
    });
  });

  describe('getRememberedEmail()', () => {
    it('returns email from KV with valid remember cookie', async () => {
      const env = makeEnv();
      env.KV_ANALYTICS.get.mockResolvedValueOnce('remembered@gmail.com');
      const result = await getRememberedEmail(makeRequest('__remember=some-uuid'), env);
      expect(result).toBe('remembered@gmail.com');
      expect(env.KV_ANALYTICS.get).toHaveBeenCalledWith('remember:some-uuid');
    });

    it('returns null when no remember cookie', async () => {
      const env = makeEnv();
      expect(await getRememberedEmail(makeRequest(), env)).toBeNull();
      expect(await getRememberedEmail(makeRequest('__session=xyz'), env)).toBeNull();
    });

    it('returns null when KV returns nothing', async () => {
      const env = makeEnv();
      env.KV_ANALYTICS.get.mockResolvedValueOnce(null);
      const result = await getRememberedEmail(makeRequest('__remember=invalid-uuid'), env);
      expect(result).toBeNull();
    });

    it('parses remember cookie alongside other cookies', async () => {
      const env = makeEnv();
      env.KV_ANALYTICS.get.mockResolvedValueOnce('multi@test.com');
      const cookies = '__session=abc; __remember=uuid-here; other=val';
      expect(await getRememberedEmail(makeRequest(cookies), env)).toBe('multi@test.com');
    });
  });

  describe('clearRememberCookie()', () => {
    it('returns expired cookie header and deletes KV', async () => {
      const env = makeEnv();
      const cookie = await clearRememberCookie(makeRequest('__remember=some-uuid'), env);
      expect(cookie).toContain('__remember=deleted');
      expect(cookie).toContain('Max-Age=0');
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('Secure');
      expect(env.KV_ANALYTICS.delete).toHaveBeenCalledWith('remember:some-uuid');
    });
  });
});
