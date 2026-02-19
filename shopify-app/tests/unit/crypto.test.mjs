/**
 * Tests for crypto utilities (utils/crypto.mjs).
 */
import { describe, it, expect } from 'vitest';
import {
  hmacSha256Hex,
  hmacSha256Base64,
  verifyOAuthHmac,
  verifyWebhookHmac,
  verifySessionToken,
  generateNonce,
  timingSafeEqual,
} from '../../src/utils/crypto.mjs';
import { TEST_API_KEY, TEST_API_SECRET, TEST_SHOP, generateTestSessionToken, computeTestHmac } from '../helpers/fixtures.mjs';

describe('Crypto', () => {

  /* ── HMAC ────────────────────────────────── */

  describe('hmacSha256Hex', () => {
    it('produces a hex string', async () => {
      const result = await hmacSha256Hex('secret', 'data');
      expect(result).toMatch(/^[0-9a-f]+$/);
      expect(result.length).toBe(64); // SHA-256 = 32 bytes = 64 hex chars
    });

    it('is deterministic', async () => {
      const a = await hmacSha256Hex('key', 'msg');
      const b = await hmacSha256Hex('key', 'msg');
      expect(a).toBe(b);
    });

    it('differs for different data', async () => {
      const a = await hmacSha256Hex('key', 'msg1');
      const b = await hmacSha256Hex('key', 'msg2');
      expect(a).not.toBe(b);
    });
  });

  describe('hmacSha256Base64', () => {
    it('produces a base64 string', async () => {
      const result = await hmacSha256Base64('secret', 'data');
      expect(result).toMatch(/^[A-Za-z0-9+/]+=*$/);
    });
  });

  /* ── OAuth HMAC verification ─────────────── */

  describe('verifyOAuthHmac', () => {
    it('verifies valid HMAC', async () => {
      const params = 'code=abc123&shop=test.myshopify.com&state=nonce123';
      const hmac = await computeTestHmac(TEST_API_SECRET, 'code=abc123&shop=test.myshopify.com&state=nonce123');

      const valid = await verifyOAuthHmac(`${params}&hmac=${hmac}`, TEST_API_SECRET);
      expect(valid).toBe(true);
    });

    it('rejects invalid HMAC', async () => {
      const params = 'code=abc&shop=test.myshopify.com&state=nonce&hmac=fakehash0000000000000000000000000000000000000000000000000000000000';
      const valid = await verifyOAuthHmac(params, TEST_API_SECRET);
      expect(valid).toBe(false);
    });

    it('returns false when hmac param is missing', async () => {
      const valid = await verifyOAuthHmac('code=abc&shop=test.myshopify.com', TEST_API_SECRET);
      expect(valid).toBe(false);
    });

    it('sorts params correctly for verification', async () => {
      // Build params in one order, verify works regardless
      const message = 'code=abc&shop=test.myshopify.com&state=nonce&timestamp=123';
      const hmac = await hmacSha256Hex(TEST_API_SECRET, message);

      // Present in different order
      const query = `timestamp=123&state=nonce&code=abc&shop=test.myshopify.com&hmac=${hmac}`;
      const valid = await verifyOAuthHmac(query, TEST_API_SECRET);
      expect(valid).toBe(true);
    });
  });

  /* ── Webhook HMAC verification ───────────── */

  describe('verifyWebhookHmac', () => {
    it('verifies valid webhook HMAC', async () => {
      const body = '{"id":123,"title":"Test"}';
      const hmac = await hmacSha256Base64(TEST_API_SECRET, body);

      const valid = await verifyWebhookHmac(body, hmac, TEST_API_SECRET);
      expect(valid).toBe(true);
    });

    it('rejects tampered body', async () => {
      const body = '{"id":123,"title":"Test"}';
      const hmac = await hmacSha256Base64(TEST_API_SECRET, body);

      const valid = await verifyWebhookHmac('{"id":999}', hmac, TEST_API_SECRET);
      expect(valid).toBe(false);
    });

    it('returns false for missing inputs', async () => {
      expect(await verifyWebhookHmac('', 'hmac', 'secret')).toBe(false);
      expect(await verifyWebhookHmac('body', '', 'secret')).toBe(false);
    });
  });

  /* ── Session token (JWT) ─────────────────── */

  describe('verifySessionToken', () => {
    it('verifies and decodes valid session token', async () => {
      const token = await generateTestSessionToken();
      const payload = await verifySessionToken(token, TEST_API_KEY, TEST_API_SECRET);

      expect(payload.shop).toBe(TEST_SHOP);
      expect(payload.aud).toBe(TEST_API_KEY);
      expect(payload.sub).toBe('12345');
    });

    it('rejects token with wrong secret', async () => {
      const token = await generateTestSessionToken();
      await expect(
        verifySessionToken(token, TEST_API_KEY, 'wrong-secret')
      ).rejects.toThrow('Invalid token signature');
    });

    it('rejects token with wrong audience', async () => {
      const token = await generateTestSessionToken();
      await expect(
        verifySessionToken(token, 'wrong-api-key', TEST_API_SECRET)
      ).rejects.toThrow('Invalid audience');
    });

    it('rejects malformed token', async () => {
      await expect(
        verifySessionToken('not.a.valid.jwt.at.all', TEST_API_KEY, TEST_API_SECRET)
      ).rejects.toThrow();
    });

    it('rejects two-part token', async () => {
      await expect(
        verifySessionToken('only.two', TEST_API_KEY, TEST_API_SECRET)
      ).rejects.toThrow('Invalid token format');
    });
  });

  /* ── Nonce generation ────────────────────── */

  describe('generateNonce', () => {
    it('generates hex string of expected length', () => {
      const nonce = generateNonce();
      expect(nonce).toMatch(/^[0-9a-f]+$/);
      expect(nonce.length).toBe(64); // 32 bytes = 64 hex chars
    });

    it('generates unique values', () => {
      const a = generateNonce();
      const b = generateNonce();
      expect(a).not.toBe(b);
    });

    it('respects custom length', () => {
      const nonce = generateNonce(16);
      expect(nonce.length).toBe(32); // 16 bytes = 32 hex chars
    });
  });

  /* ── Timing-safe compare ─────────────────── */

  describe('timingSafeEqual', () => {
    it('returns true for equal strings', () => {
      expect(timingSafeEqual('abc', 'abc')).toBe(true);
    });

    it('returns false for different strings', () => {
      expect(timingSafeEqual('abc', 'def')).toBe(false);
    });

    it('returns false for different lengths', () => {
      expect(timingSafeEqual('ab', 'abc')).toBe(false);
    });

    it('returns false for non-string inputs', () => {
      expect(timingSafeEqual(null, 'abc')).toBe(false);
      expect(timingSafeEqual('abc', undefined)).toBe(false);
      expect(timingSafeEqual(123, 456)).toBe(false);
    });
  });
});
