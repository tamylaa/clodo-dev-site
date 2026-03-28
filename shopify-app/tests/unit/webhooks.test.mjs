/**
 * Tests for webhook handler (webhooks/handler.mjs).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { handleWebhook, handleProductChange, handleAppUninstalled, TOPIC_HANDLERS } from '../../src/webhooks/handler.mjs';
import { createSession, getSession } from '../../src/auth/session.mjs';
import { shopKey } from '../../src/auth/oauth.mjs';
import { createMockEnv, TEST_SHOP, TEST_API_SECRET, TEST_ACCESS_TOKEN, MOCK_PRODUCT_WEBHOOK_PAYLOAD, computeTestHmac } from '../helpers/fixtures.mjs';

describe('Webhooks', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
    vi.restoreAllMocks();
  });

  describe('handleWebhook', () => {
    it('verifies HMAC and returns 200 for valid webhook', async () => {
      const body = JSON.stringify(MOCK_PRODUCT_WEBHOOK_PAYLOAD);
      const hmac = await computeTestHmac(TEST_API_SECRET, body, 'base64');

      const request = new Request('https://app.test/webhooks/shopify', {
        method: 'POST',
        headers: {
          'X-Shopify-Topic': 'products/update',
          'X-Shopify-Shop-Domain': TEST_SHOP,
          'X-Shopify-Hmac-Sha256': hmac,
          'Content-Type': 'application/json',
        },
        body,
      });

      const ctx = { waitUntil: vi.fn() };
      const response = await handleWebhook(request, env, ctx);

      expect(response.status).toBe(200);
      const data = await response.json();
      expect(data.received).toBe(true);
      expect(data.topic).toBe('products/update');
    });

    it('rejects invalid HMAC', async () => {
      const body = JSON.stringify(MOCK_PRODUCT_WEBHOOK_PAYLOAD);

      const request = new Request('https://app.test/webhooks/shopify', {
        method: 'POST',
        headers: {
          'X-Shopify-Topic': 'products/update',
          'X-Shopify-Shop-Domain': TEST_SHOP,
          'X-Shopify-Hmac-Sha256': 'invalid_hmac_value',
          'Content-Type': 'application/json',
        },
        body,
      });

      const ctx = { waitUntil: vi.fn() };
      const response = await handleWebhook(request, env, ctx);
      expect(response.status).toBe(401);
    });

    it('rejects non-POST requests', async () => {
      const request = new Request('https://app.test/webhooks/shopify', { method: 'GET' });
      const ctx = { waitUntil: vi.fn() };
      const response = await handleWebhook(request, env, ctx);
      expect(response.status).toBe(405);
    });

    it('rejects missing headers', async () => {
      const request = new Request('https://app.test/webhooks/shopify', {
        method: 'POST',
        body: '{}',
      });
      const ctx = { waitUntil: vi.fn() };
      const response = await handleWebhook(request, env, ctx);
      expect(response.status).toBe(400);
    });

    it('uses waitUntil for async handler dispatch', async () => {
      const body = JSON.stringify(MOCK_PRODUCT_WEBHOOK_PAYLOAD);
      const hmac = await computeTestHmac(TEST_API_SECRET, body, 'base64');

      const request = new Request('https://app.test/webhooks/shopify', {
        method: 'POST',
        headers: {
          'X-Shopify-Topic': 'products/update',
          'X-Shopify-Shop-Domain': TEST_SHOP,
          'X-Shopify-Hmac-Sha256': hmac,
        },
        body,
      });

      const ctx = { waitUntil: vi.fn() };
      await handleWebhook(request, env, ctx);

      expect(ctx.waitUntil).toHaveBeenCalledOnce();
    });

    it('returns 200 when dedup KV write fails (best-effort dedup)', async () => {
      const body = JSON.stringify(MOCK_PRODUCT_WEBHOOK_PAYLOAD);
      const hmac = await computeTestHmac(TEST_API_SECRET, body, 'base64');

      const originalPut = env.KV_SESSIONS.put;
      env.KV_SESSIONS.put = vi.fn(async () => {
        throw new Error('KV put() limit exceeded for the day.');
      });

      const request = new Request('https://app.test/webhooks/shopify', {
        method: 'POST',
        headers: {
          'X-Shopify-Topic': 'products/update',
          'X-Shopify-Shop-Domain': TEST_SHOP,
          'X-Shopify-Hmac-Sha256': hmac,
          'X-Shopify-Webhook-Id': 'dedup-limit-test-id',
          'Content-Type': 'application/json',
        },
        body,
      });

      const ctx = { waitUntil: vi.fn() };
      const response = await handleWebhook(request, env, ctx);

      expect(response.status).toBe(200);
      expect(ctx.waitUntil).toHaveBeenCalledOnce();

      env.KV_SESSIONS.put = originalPut;
    });
  });

  describe('TOPIC_HANDLERS', () => {
    it('has handlers for all expected topics', () => {
      expect(TOPIC_HANDLERS['products/create']).toBeDefined();
      expect(TOPIC_HANDLERS['products/update']).toBeDefined();
      expect(TOPIC_HANDLERS['products/delete']).toBeDefined();
      expect(TOPIC_HANDLERS['collections/update']).toBeDefined();
      expect(TOPIC_HANDLERS['themes/update']).toBeDefined();
      expect(TOPIC_HANDLERS['app/uninstalled']).toBeDefined();
    });
  });

  describe('handleProductChange', () => {
    it('records product change to change log', async () => {
      await handleProductChange(MOCK_PRODUCT_WEBHOOK_PAYLOAD, TEST_SHOP, env);

      const logRaw = await env.KV_SHOP_DATA.get(shopKey(TEST_SHOP, 'change-log'));
      const log = JSON.parse(logRaw);
      expect(log).toHaveLength(1);
      expect(log[0].type).toBe('product');
      expect(log[0].productId).toBe(1001);
      expect(log[0].title).toBe('Premium Widget (Updated)');
    });

    it('marks shop data as stale', async () => {
      await handleProductChange(MOCK_PRODUCT_WEBHOOK_PAYLOAD, TEST_SHOP, env);

      const stale = await env.KV_SHOP_DATA.get(shopKey(TEST_SHOP, 'data-stale'));
      expect(stale).toBe('true');
    });

    it('limits change log to 100 entries', async () => {
      // Add 105 changes
      for (let i = 0; i < 105; i++) {
        await handleProductChange({ id: i, title: `Product ${i}`, handle: `p-${i}`, admin_graphql_api_id: `gid://shopify/Product/${i}` }, TEST_SHOP, env);
      }

      const logRaw = await env.KV_SHOP_DATA.get(shopKey(TEST_SHOP, 'change-log'));
      const log = JSON.parse(logRaw);
      expect(log.length).toBeLessThanOrEqual(100);
    });
  });

  describe('handleAppUninstalled', () => {
    it('deletes the shop session', async () => {
      await createSession(TEST_SHOP, { accessToken: TEST_ACCESS_TOKEN }, env);
      expect(await getSession(TEST_SHOP, env)).not.toBeNull();

      await handleAppUninstalled({}, TEST_SHOP, env);
      expect(await getSession(TEST_SHOP, env)).toBeNull();
    });

    it('marks shop as uninstalled for GDPR compliance', async () => {
      await handleAppUninstalled({}, TEST_SHOP, env);

      const uninstalledRaw = await env.KV_SHOP_DATA.get(shopKey(TEST_SHOP, 'uninstalled'));
      expect(uninstalledRaw).toBeTruthy();
      const data = JSON.parse(uninstalledRaw);
      expect(data.at).toBeTruthy();
    });
  });
});
