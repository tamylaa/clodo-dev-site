/**
 * Tests for OAuth flow (oauth.mjs).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { handleInstall, handleCallback, validateShop, exchangeCodeForToken, registerWebhooks, shopKey, REQUIRED_SCOPES, WEBHOOK_TOPICS } from '../../src/auth/oauth.mjs';
import { createMockEnv, TEST_SHOP, TEST_API_KEY, TEST_API_SECRET, TEST_APP_URL, computeTestHmac } from '../helpers/fixtures.mjs';

describe('OAuth', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
    vi.restoreAllMocks();
  });

  /* ── validateShop ─────────────────────────── */

  describe('validateShop', () => {
    it('accepts valid .myshopify.com domains', () => {
      expect(validateShop('my-store.myshopify.com')).toBe(true);
      expect(validateShop('store123.myshopify.com')).toBe(true);
      expect(validateShop('a.myshopify.com')).toBe(true);
    });

    it('rejects invalid domains', () => {
      expect(validateShop('')).toBe(false);
      expect(validateShop(null)).toBe(false);
      expect(validateShop('evil.com')).toBe(false);
      expect(validateShop('store.myshopify.com.evil.com')).toBe(false);
      expect(validateShop('-bad.myshopify.com')).toBe(false);
    });
  });

  /* ── shopKey ──────────────────────────────── */

  describe('shopKey', () => {
    it('creates shop-scoped KV key', () => {
      expect(shopKey('my-store.myshopify.com', 'settings')).toBe('shop:my-store.myshopify.com:settings');
    });
  });

  /* ── handleInstall ────────────────────────── */

  describe('handleInstall', () => {
    it('redirects to Shopify authorize URL with correct params', async () => {
      const request = new Request(`${TEST_APP_URL}/auth/shopify?shop=${TEST_SHOP}`);
      const response = await handleInstall(request, env);

      expect(response.status).toBe(302);
      const location = response.headers.get('Location');
      expect(location).toContain(`https://${TEST_SHOP}/admin/oauth/authorize`);
      expect(location).toContain(`client_id=${TEST_API_KEY}`);
      expect(location).toContain('scope=');
      expect(location).toContain('state=');
      expect(location).toContain(encodeURIComponent(`${TEST_APP_URL}/auth/shopify/callback`));
    });

    it('stores nonce in KV for callback verification', async () => {
      const request = new Request(`${TEST_APP_URL}/auth/shopify?shop=${TEST_SHOP}`);
      await handleInstall(request, env);

      const nonce = await env.KV_SESSIONS.get(`nonce:${TEST_SHOP}`);
      expect(nonce).toBeTruthy();
      expect(nonce.length).toBeGreaterThan(10);
    });

    it('returns 400 for missing shop', async () => {
      const request = new Request(`${TEST_APP_URL}/auth/shopify`);
      const response = await handleInstall(request, env);
      expect(response.status).toBe(400);
    });

    it('returns 400 for invalid shop domain', async () => {
      const request = new Request(`${TEST_APP_URL}/auth/shopify?shop=evil.com`);
      const response = await handleInstall(request, env);
      expect(response.status).toBe(400);
    });
  });

  /* ── handleCallback ───────────────────────── */

  describe('handleCallback', () => {
    it('rejects callback with invalid HMAC', async () => {
      const nonce = 'test-nonce-123';
      await env.KV_SESSIONS.put(`nonce:${TEST_SHOP}`, nonce);

      const params = `code=auth_code&shop=${TEST_SHOP}&state=${nonce}&hmac=invalid_hmac`;
      const request = new Request(`${TEST_APP_URL}/auth/shopify/callback?${params}`);
      const response = await handleCallback(request, env);

      expect(response.status).toBe(403);
      const body = await response.json();
      expect(body.error).toContain('HMAC');
    });

    it('rejects callback with wrong nonce (state)', async () => {
      await env.KV_SESSIONS.put(`nonce:${TEST_SHOP}`, 'correct-nonce');

      // Build valid HMAC for the params
      const queryParams = `code=auth_code&shop=${TEST_SHOP}&state=wrong-nonce`;
      const hmac = await computeTestHmac(TEST_API_SECRET, buildHmacMessage(queryParams));
      const params = `${queryParams}&hmac=${hmac}`;

      const request = new Request(`${TEST_APP_URL}/auth/shopify/callback?${params}`);
      const response = await handleCallback(request, env);

      expect(response.status).toBe(403);
    });

    it('rejects callback with invalid shop domain', async () => {
      const request = new Request(`${TEST_APP_URL}/auth/shopify/callback?shop=evil.com&code=x&state=y&hmac=z`);
      const response = await handleCallback(request, env);
      expect(response.status).toBe(400);
    });

    it('requires authorization code', async () => {
      const nonce = 'test-nonce';
      await env.KV_SESSIONS.put(`nonce:${TEST_SHOP}`, nonce);

      const queryParams = `shop=${TEST_SHOP}&state=${nonce}`;
      const hmac = await computeTestHmac(TEST_API_SECRET, buildHmacMessage(queryParams));

      const request = new Request(`${TEST_APP_URL}/auth/shopify/callback?${queryParams}&hmac=${hmac}`);
      const response = await handleCallback(request, env);

      expect(response.status).toBe(400);
    });
  });

  /* ── REQUIRED_SCOPES ──────────────────────── */

  describe('scopes', () => {
    it('includes read_products', () => {
      expect(REQUIRED_SCOPES).toContain('read_products');
    });

    it('includes read_content', () => {
      expect(REQUIRED_SCOPES).toContain('read_content');
    });
  });

  /* ── WEBHOOK_TOPICS ───────────────────────── */

  describe('WEBHOOK_TOPICS', () => {
    it('includes product lifecycle topics', () => {
      expect(WEBHOOK_TOPICS).toContain('products/create');
      expect(WEBHOOK_TOPICS).toContain('products/update');
      expect(WEBHOOK_TOPICS).toContain('products/delete');
    });

    it('includes app/uninstalled', () => {
      expect(WEBHOOK_TOPICS).toContain('app/uninstalled');
    });
  });
});

/* Helper: build HMAC message from query string (sorted params, exclude hmac/signature) */
function buildHmacMessage(queryString) {
  const params = new URLSearchParams(queryString);
  params.delete('hmac');
  params.delete('signature');
  const sorted = [...params.entries()].sort(([a], [b]) => a.localeCompare(b));
  return sorted.map(([k, v]) => `${k}=${v}`).join('&');
}
