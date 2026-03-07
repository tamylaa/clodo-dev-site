/**
 * Tests for GDPR endpoints (gdpr/endpoints.mjs).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { handleGdprRequest, handleCustomerDataRequest, handleCustomerRedact, handleShopRedact } from '../../src/gdpr/endpoints.mjs';
import { createSession, getSession } from '../../src/auth/session.mjs';
import { shopKey } from '../../src/auth/oauth.mjs';
import { createMockEnv, TEST_SHOP, TEST_API_SECRET, TEST_ACCESS_TOKEN, computeTestHmac } from '../helpers/fixtures.mjs';

describe('GDPR Endpoints', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
  });

  describe('handleGdprRequest routing', () => {
    it('rejects non-POST requests', async () => {
      const request = new Request('https://app.test/gdpr/customers/data_request', { method: 'GET' });
      const response = await handleGdprRequest(request, env);
      expect(response.status).toBe(405);
    });

    it('routes to customer data request', async () => {
      const body = JSON.stringify({ shop_domain: TEST_SHOP, customer: { id: 123 } });
      const hmac = await computeTestHmac(TEST_API_SECRET, body, 'base64');
      const request = new Request('https://app.test/gdpr/customers/data_request', {
        method: 'POST',
        body,
        headers: { 'Content-Type': 'application/json', 'X-Shopify-Hmac-Sha256': hmac },
      });
      const response = await handleGdprRequest(request, env);
      expect(response.status).toBe(200);
      const data = await response.json();
      expect(data.received).toBe(true);
    });

    it('routes to customer redact', async () => {
      const body = JSON.stringify({ shop_domain: TEST_SHOP, customer: { id: 456 } });
      const hmac = await computeTestHmac(TEST_API_SECRET, body, 'base64');
      const request = new Request('https://app.test/gdpr/customers/redact', {
        method: 'POST',
        body,
        headers: { 'X-Shopify-Hmac-Sha256': hmac },
      });
      const response = await handleGdprRequest(request, env);
      expect(response.status).toBe(200);
    });

    it('routes to shop redact', async () => {
      // Seed some shop data first
      await env.KV_SHOP_DATA.put(shopKey(TEST_SHOP, 'settings'), '{"test": true}');
      await env.KV_SHOP_DATA.put(shopKey(TEST_SHOP, 'analytics-data'), '{"data": true}');

      const body = JSON.stringify({ shop_domain: TEST_SHOP });
      const hmac = await computeTestHmac(TEST_API_SECRET, body, 'base64');
      const request = new Request('https://app.test/gdpr/shop/redact', {
        method: 'POST',
        body,
        headers: { 'X-Shopify-Hmac-Sha256': hmac },
      });
      const response = await handleGdprRequest(request, env);
      expect(response.status).toBe(200);
      const data = await response.json();
      expect(data.purged).toBe(true);
    });

    it('returns 404 for unknown GDPR endpoint', async () => {
      const body = '{}';
      const hmac = await computeTestHmac(TEST_API_SECRET, body, 'base64');
      const request = new Request('https://app.test/gdpr/unknown', {
        method: 'POST',
        body,
        headers: { 'X-Shopify-Hmac-Sha256': hmac },
      });
      const response = await handleGdprRequest(request, env);
      expect(response.status).toBe(404);
    });
  });

  describe('handleCustomerDataRequest', () => {
    it('responds that no customer data is stored', async () => {
      const response = await handleCustomerDataRequest(
        { shop_domain: TEST_SHOP, customer: { id: 123 } },
        TEST_SHOP,
        env
      );
      const data = await response.json();
      expect(data.message).toContain('does not store individual customer data');
    });
  });

  describe('handleCustomerRedact', () => {
    it('responds as no-op since we store no customer data', async () => {
      const response = await handleCustomerRedact(
        { shop_domain: TEST_SHOP, customer: { id: 456 } },
        TEST_SHOP,
        env
      );
      const data = await response.json();
      expect(data.message).toContain('No customer data to redact');
    });
  });

  describe('handleShopRedact', () => {
    it('purges all shop data from KV', async () => {
      // Seed shop data
      await env.KV_SHOP_DATA.put(shopKey(TEST_SHOP, 'settings'), '{}');
      await env.KV_SHOP_DATA.put(shopKey(TEST_SHOP, 'analytics-data'), '{}');
      await env.KV_SHOP_DATA.put(shopKey(TEST_SHOP, 'shopify-data'), '{}');
      await createSession(TEST_SHOP, { accessToken: TEST_ACCESS_TOKEN }, env);

      const response = await handleShopRedact(
        { shop_domain: TEST_SHOP },
        TEST_SHOP,
        env
      );

      const data = await response.json();
      expect(data.purged).toBe(true);

      // Verify data is deleted
      expect(await env.KV_SHOP_DATA.get(shopKey(TEST_SHOP, 'settings'))).toBeNull();
      expect(await env.KV_SHOP_DATA.get(shopKey(TEST_SHOP, 'analytics-data'))).toBeNull();
      expect(await getSession(TEST_SHOP, env)).toBeNull();
    });
  });
});
