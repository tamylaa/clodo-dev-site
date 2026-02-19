/**
 * Tests for session management (session.mjs).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { createSession, getSession, deleteSession, hasSession, updateSession } from '../../src/auth/session.mjs';
import { createMockEnv, TEST_SHOP, TEST_ACCESS_TOKEN } from '../helpers/fixtures.mjs';

describe('Session', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
  });

  describe('createSession', () => {
    it('stores a session in KV', async () => {
      const session = await createSession(TEST_SHOP, {
        accessToken: TEST_ACCESS_TOKEN,
        scope: 'read_products,read_content',
        installedAt: '2025-01-15T00:00:00Z',
      }, env);

      expect(session.shop).toBe(TEST_SHOP);
      expect(session.accessToken).toBe(TEST_ACCESS_TOKEN);
      expect(session.scope).toBe('read_products,read_content');
      expect(session.installedAt).toBe('2025-01-15T00:00:00Z');
      expect(session.updatedAt).toBeTruthy();
    });

    it('throws if shop is missing', async () => {
      await expect(createSession('', { accessToken: 'x' }, env)).rejects.toThrow();
    });

    it('throws if accessToken is missing', async () => {
      await expect(createSession(TEST_SHOP, {}, env)).rejects.toThrow();
    });
  });

  describe('getSession', () => {
    it('returns stored session', async () => {
      await createSession(TEST_SHOP, { accessToken: TEST_ACCESS_TOKEN, scope: 'read_products' }, env);
      const session = await getSession(TEST_SHOP, env);

      expect(session).not.toBeNull();
      expect(session.accessToken).toBe(TEST_ACCESS_TOKEN);
    });

    it('returns null for unknown shop', async () => {
      const session = await getSession('unknown.myshopify.com', env);
      expect(session).toBeNull();
    });

    it('returns null for empty shop', async () => {
      const session = await getSession('', env);
      expect(session).toBeNull();
    });

    it('returns null for null shop', async () => {
      const session = await getSession(null, env);
      expect(session).toBeNull();
    });
  });

  describe('deleteSession', () => {
    it('removes an existing session', async () => {
      await createSession(TEST_SHOP, { accessToken: TEST_ACCESS_TOKEN }, env);
      await deleteSession(TEST_SHOP, env);
      const session = await getSession(TEST_SHOP, env);
      expect(session).toBeNull();
    });

    it('no-ops for non-existent session', async () => {
      await expect(deleteSession('unknown.myshopify.com', env)).resolves.not.toThrow();
    });
  });

  describe('hasSession', () => {
    it('returns true if session exists', async () => {
      await createSession(TEST_SHOP, { accessToken: TEST_ACCESS_TOKEN }, env);
      expect(await hasSession(TEST_SHOP, env)).toBe(true);
    });

    it('returns false if no session', async () => {
      expect(await hasSession('unknown.myshopify.com', env)).toBe(false);
    });
  });

  describe('updateSession', () => {
    it('merges updates into existing session', async () => {
      await createSession(TEST_SHOP, {
        accessToken: TEST_ACCESS_TOKEN,
        scope: 'read_products',
      }, env);

      const updated = await updateSession(TEST_SHOP, { scope: 'read_products,write_products' }, env);

      expect(updated.scope).toBe('read_products,write_products');
      expect(updated.accessToken).toBe(TEST_ACCESS_TOKEN);
      expect(updated.updatedAt).toBeTruthy();
    });

    it('returns null for non-existent session', async () => {
      const result = await updateSession('unknown.myshopify.com', { scope: 'x' }, env);
      expect(result).toBeNull();
    });
  });
});
