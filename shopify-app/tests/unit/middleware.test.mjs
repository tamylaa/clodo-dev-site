/**
 * Tests for authentication middleware (middleware.mjs).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { authenticateRequest, requireAuth, checkRateLimit, requireAuthWithRateLimit } from '../../src/auth/middleware.mjs';
import { createSession } from '../../src/auth/session.mjs';
import { createMockEnv, TEST_SHOP, TEST_API_KEY, TEST_API_SECRET, TEST_ACCESS_TOKEN, generateTestSessionToken } from '../helpers/fixtures.mjs';

describe('Middleware', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
    vi.restoreAllMocks();
  });

  describe('authenticateRequest', () => {
    it('authenticates valid session token with existing session', async () => {
      // Create shop session
      await createSession(TEST_SHOP, { accessToken: TEST_ACCESS_TOKEN, scope: 'read_products' }, env);

      // Generate valid JWT
      const token = await generateTestSessionToken();
      const request = new Request('https://app.test/shopify/api/dashboard', {
        headers: { Authorization: `Bearer ${token}` },
      });

      const auth = await authenticateRequest(request, env);
      expect(auth).not.toBeNull();
      expect(auth.shop).toBe(TEST_SHOP);
      expect(auth.session.accessToken).toBe(TEST_ACCESS_TOKEN);
    });

    it('rejects missing Authorization header', async () => {
      const request = new Request('https://app.test/shopify/api/dashboard');
      const auth = await authenticateRequest(request, env);
      expect(auth).toBeNull();
    });

    it('rejects non-Bearer auth', async () => {
      const request = new Request('https://app.test/shopify/api/dashboard', {
        headers: { Authorization: 'Basic abc123' },
      });
      const auth = await authenticateRequest(request, env);
      expect(auth).toBeNull();
    });

    it('rejects invalid token', async () => {
      const request = new Request('https://app.test/shopify/api/dashboard', {
        headers: { Authorization: 'Bearer invalid.token.here' },
      });
      const auth = await authenticateRequest(request, env);
      expect(auth).toBeNull();
    });

    it('rejects valid token for shop without session', async () => {
      const token = await generateTestSessionToken();
      const request = new Request('https://app.test/shopify/api/dashboard', {
        headers: { Authorization: `Bearer ${token}` },
      });

      // No session created for shop
      const auth = await authenticateRequest(request, env);
      expect(auth).toBeNull();
    });

    it('rejects expired token', async () => {
      await createSession(TEST_SHOP, { accessToken: TEST_ACCESS_TOKEN }, env);

      // Generate token with past expiry
      const header = { alg: 'HS256', typ: 'JWT' };
      const payload = {
        iss: `https://${TEST_SHOP}/admin`,
        dest: `https://${TEST_SHOP}`,
        aud: TEST_API_KEY,
        sub: '12345',
        exp: Math.floor(Date.now() / 1000) - 3600, // expired 1h ago
        nbf: Math.floor(Date.now() / 1000) - 7200,
        iat: Math.floor(Date.now() / 1000) - 7200,
      };

      const encoder = new TextEncoder();
      const headerB64 = btoa(JSON.stringify(header)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      const payloadB64 = btoa(JSON.stringify(payload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      const key = await crypto.subtle.importKey(
        'raw', encoder.encode(TEST_API_SECRET),
        { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
      );
      const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(`${headerB64}.${payloadB64}`));
      const sigB64 = btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

      const token = `${headerB64}.${payloadB64}.${sigB64}`;
      const request = new Request('https://app.test/api', {
        headers: { Authorization: `Bearer ${token}` },
      });

      const auth = await authenticateRequest(request, env);
      expect(auth).toBeNull();
    });
  });

  describe('requireAuth', () => {
    it('calls handler with auth context when valid', async () => {
      await createSession(TEST_SHOP, { accessToken: TEST_ACCESS_TOKEN }, env);
      const token = await generateTestSessionToken();

      const handler = vi.fn().mockResolvedValue(new Response('ok'));
      const wrapped = requireAuth(handler);

      const request = new Request('https://app.test/api', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const mockCtx = { waitUntil: vi.fn() };

      const response = await wrapped(request, env, mockCtx);
      expect(handler).toHaveBeenCalledOnce();
      expect(handler.mock.calls[0][3].shop).toBe(TEST_SHOP);
    });

    it('returns 401 when auth fails', async () => {
      const handler = vi.fn();
      const wrapped = requireAuth(handler);

      const request = new Request('https://app.test/api');
      const response = await wrapped(request, env, {});
      expect(response.status).toBe(401);
      expect(handler).not.toHaveBeenCalled();
    });
  });

  describe('checkRateLimit', () => {
    it('allows requests within limit', async () => {
      const allowed = await checkRateLimit(TEST_SHOP, env);
      expect(allowed).toBe(true);
    });

    it('allows up to max requests in window', async () => {
      for (let i = 0; i < 120; i++) {
        const allowed = await checkRateLimit(TEST_SHOP, env);
        expect(allowed).toBe(true);
      }
    });

    it('blocks requests over limit', async () => {
      // Fill up the limit
      for (let i = 0; i < 120; i++) {
        await checkRateLimit(TEST_SHOP, env);
      }

      const blocked = await checkRateLimit(TEST_SHOP, env);
      expect(blocked).toBe(false);
    });

    it('isolates limits per shop', async () => {
      // Fill up one shop
      for (let i = 0; i < 120; i++) {
        await checkRateLimit(TEST_SHOP, env);
      }

      // Different shop should still be allowed
      const allowed = await checkRateLimit('other-store.myshopify.com', env);
      expect(allowed).toBe(true);
    });
  });
});
