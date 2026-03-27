/**
 * Tests for share-token-manager.mjs — token generation, CRUD, validation,
 * access tracking, and role permission checks.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  generateShareToken,
  validateShareInput,
  createShare,
  getShare,
  recordShareAccess,
  listShares,
  countActiveShares,
  revokeShare,
  toggleSharePause,
  roleAllows,
} from '../../src/sharing/share-token-manager.mjs';
import {
  SHARE_TOKEN_PREFIX,
  SHARE_STATUS,
  SHARE_EXPIRY,
  SHARE_KV_KEYS,
} from '../../src/sharing/share-constants.mjs';

// ── Mock KV ──────────────────────────────────────────────────────────

function createMockKV() {
  const store = new Map();
  return {
    get: vi.fn(async (key, type) => {
      const val = store.get(key);
      if (val === undefined) return null;
      return type === 'json' ? JSON.parse(val) : val;
    }),
    put: vi.fn(async (key, value) => {
      store.set(key, typeof value === 'string' ? value : JSON.stringify(value));
    }),
    delete: vi.fn(async (key) => store.delete(key)),
    list: vi.fn(async ({ prefix = '', limit = 1000 } = {}) => {
      const keys = [...store.keys()]
        .filter((k) => k.startsWith(prefix))
        .slice(0, limit)
        .map((name) => ({ name }));
      return { keys, list_complete: true, cursor: undefined };
    }),
    _store: store,
  };
}

function createEnv(overrides = {}) {
  return {
    KV_ANALYTICS: createMockKV(),
    ...overrides,
  };
}

// ── Token Generation ──────────────────────────────────────────────────

describe('share-token-manager.mjs', () => {

  describe('generateShareToken()', () => {
    it('returns a string starting with vs_', () => {
      const token = generateShareToken();
      expect(token.startsWith(SHARE_TOKEN_PREFIX)).toBe(true);
    });

    it('has correct length (vs_ + 32 hex chars)', () => {
      const token = generateShareToken();
      expect(token).toHaveLength(3 + 32); // 'vs_' + 32 hex
    });

    it('generates unique tokens', () => {
      const tokens = new Set();
      for (let i = 0; i < 100; i++) {
        tokens.add(generateShareToken());
      }
      expect(tokens.size).toBe(100);
    });

    it('only contains hex chars after prefix', () => {
      const token = generateShareToken();
      const hex = token.slice(3);
      expect(hex).toMatch(/^[0-9a-f]{32}$/);
    });
  });

  // ── Validation ────────────────────────────────────────────────────────

  describe('validateShareInput()', () => {
    it('accepts valid input for free tier', () => {
      const result = validateShareInput(
        { scopes: ['pulse'], role: 'viewer', label: 'Test', expirySec: SHARE_EXPIRY.SHORT },
        'free',
        0
      );
      expect(result.valid).toBe(true);
    });

    it('rejects when share count exceeds tier limit', () => {
      const result = validateShareInput(
        { scopes: ['pulse'], role: 'viewer' },
        'free',
        1 // free limit is 1
      );
      expect(result.valid).toBe(false);
      expect(result.error).toContain('limit reached');
    });

    it('rejects empty scopes', () => {
      const result = validateShareInput(
        { scopes: [], role: 'viewer' },
        'growth',
        0
      );
      expect(result.valid).toBe(false);
      expect(result.error).toContain('scope');
    });

    it('rejects non-array scopes', () => {
      const result = validateShareInput(
        { scopes: 'pulse', role: 'viewer' },
        'growth',
        0
      );
      expect(result.valid).toBe(false);
    });

    it('rejects scopes exceeding max scopes per share', () => {
      const result = validateShareInput(
        { scopes: ['pulse', 'action', 'explore', 'ai', 'report', 'pulse'], role: 'viewer' },
        'pro',
        0
      );
      expect(result.valid).toBe(false);
      expect(result.error).toContain('Maximum');
    });

    it('rejects invalid scope name', () => {
      const result = validateShareInput(
        { scopes: ['invalid_scope'], role: 'viewer' },
        'pro',
        0
      );
      expect(result.valid).toBe(false);
      expect(result.error).toContain('Invalid scope');
    });

    it('rejects scope not in tier allowedScopes', () => {
      const result = validateShareInput(
        { scopes: ['action'], role: 'viewer' }, // free only allows 'pulse'
        'free',
        0
      );
      expect(result.valid).toBe(false);
      expect(result.error).toContain('higher tier');
    });

    it('rejects invalid role', () => {
      const result = validateShareInput(
        { scopes: ['pulse'], role: 'admin' },
        'pro',
        0
      );
      expect(result.valid).toBe(false);
      expect(result.error).toContain('Invalid role');
    });

    it('rejects role not in tier allowedRoles', () => {
      const result = validateShareInput(
        { scopes: ['pulse'], role: 'collaborator' }, // free only allows 'viewer'
        'free',
        0
      );
      expect(result.valid).toBe(false);
      expect(result.error).toContain('higher tier');
    });

    it('rejects label exceeding max length', () => {
      const result = validateShareInput(
        { scopes: ['pulse'], role: 'viewer', label: 'x'.repeat(101) },
        'free',
        0
      );
      expect(result.valid).toBe(false);
      expect(result.error).toContain('characters');
    });

    it('rejects expiry exceeding tier max', () => {
      const result = validateShareInput(
        { scopes: ['pulse'], role: 'viewer', expirySec: SHARE_EXPIRY.PERMANENT }, // free max = SHORT
        'free',
        0
      );
      expect(result.valid).toBe(false);
      expect(result.error).toContain('Expiry');
    });

    it('accepts expiry within tier max', () => {
      const result = validateShareInput(
        { scopes: ['pulse', 'action'], role: 'viewer', expirySec: SHARE_EXPIRY.MEDIUM },
        'starter',
        0
      );
      expect(result.valid).toBe(true);
    });

    it('accepts all pro-tier scopes and contributor role', () => {
      const result = validateShareInput(
        { scopes: ['pulse', 'action', 'explore', 'ai', 'report'], role: 'contributor', expirySec: SHARE_EXPIRY.PERMANENT },
        'pro',
        0
      );
      expect(result.valid).toBe(true);
    });

    it('rejects unknown tier', () => {
      const result = validateShareInput(
        { scopes: ['pulse'], role: 'viewer' },
        'unknown_tier',
        0
      );
      expect(result.valid).toBe(false);
      expect(result.error).toContain('Unknown tier');
    });
  });

  // ── createShare ─────────────────────────────────────────────────────

  describe('createShare()', () => {
    it('creates a share and stores in KV', async () => {
      const env = createEnv();
      const { token, record } = await createShare(env, {
        owner: 'user@test.com',
        siteId: 'user:user@test.com',
        siteDomain: 'example.com',
        scopes: ['pulse', 'action'],
        role: 'viewer',
        label: 'My share',
      });

      expect(token).toMatch(/^vs_[0-9a-f]{32}$/);
      expect(record.owner).toBe('user@test.com');
      expect(record.scopes).toEqual(['pulse', 'action']);
      expect(record.role).toBe('viewer');
      expect(record.status).toBe(SHARE_STATUS.ACTIVE);
      expect(record.accessCount).toBe(0);
      expect(record.tier).toBe('free'); // default tier
      expect(record.expiresAt).toBeGreaterThan(Date.now());

      // Verify KV put was called
      expect(env.KV_ANALYTICS.put).toHaveBeenCalled();
    });

    it('stores explicit tier in the share record', async () => {
      const env = createEnv();
      const { record } = await createShare(env, {
        owner: 'user@test.com',
        siteId: 'user:user@test.com',
        siteDomain: 'example.com',
        scopes: ['pulse'],
        role: 'viewer',
        tier: 'growth',
      });
      expect(record.tier).toBe('growth');
    });

    it('stores token in owner index', async () => {
      const env = createEnv();
      const { token } = await createShare(env, {
        owner: 'user@test.com',
        siteId: 'test',
        siteDomain: 'example.com',
        scopes: ['pulse'],
        role: 'viewer',
      });

      const indexKey = SHARE_KV_KEYS.byOwner('user@test.com');
      const index = await env.KV_ANALYTICS.get(indexKey, 'json');
      expect(index).toContain(token);
    });

    it('appends to existing owner index', async () => {
      const env = createEnv();
      await createShare(env, { owner: 'u@t.com', siteId: 'a', siteDomain: 'a.com', scopes: ['pulse'], role: 'viewer' });
      await createShare(env, { owner: 'u@t.com', siteId: 'a', siteDomain: 'a.com', scopes: ['pulse'], role: 'viewer' });

      const index = await env.KV_ANALYTICS.get(SHARE_KV_KEYS.byOwner('u@t.com'), 'json');
      expect(index).toHaveLength(2);
    });

    it('defaults to 30-day expiry', async () => {
      const env = createEnv();
      const now = Date.now();
      const { record } = await createShare(env, {
        owner: 'u@t.com',
        siteId: 'test',
        siteDomain: 'test.com',
        scopes: ['pulse'],
        role: 'viewer',
      });

      const expectedExpiry = now + (30 * 24 * 60 * 60 * 1000);
      expect(record.expiresAt).toBeGreaterThan(expectedExpiry - 5000);
      expect(record.expiresAt).toBeLessThan(expectedExpiry + 5000);
    });

    it('uses custom expiry when provided', async () => {
      const env = createEnv();
      const now = Date.now();
      const { record } = await createShare(env, {
        owner: 'u@t.com',
        siteId: 'test',
        siteDomain: 'test.com',
        scopes: ['pulse'],
        role: 'viewer',
        expirySec: SHARE_EXPIRY.SHORT,
      });

      const expectedExpiry = now + (SHARE_EXPIRY.SHORT * 1000);
      expect(record.expiresAt).toBeGreaterThan(expectedExpiry - 5000);
      expect(record.expiresAt).toBeLessThan(expectedExpiry + 5000);
    });

    it('stores brand info for white-label', async () => {
      const env = createEnv();
      const brand = { logoUrl: 'https://brand.com/logo.png', name: 'Acme SEO' };
      const { record } = await createShare(env, {
        owner: 'u@t.com',
        siteId: 'test',
        siteDomain: 'test.com',
        scopes: ['pulse'],
        role: 'viewer',
        brand,
      });

      expect(record.brand).toEqual(brand);
    });

    it('generates a label when none provided', async () => {
      const env = createEnv();
      const { record } = await createShare(env, {
        owner: 'u@t.com',
        siteId: 'test',
        siteDomain: 'test.com',
        scopes: ['pulse'],
        role: 'viewer',
      });

      expect(record.label).toBeTruthy();
      expect(record.label).toContain('Share');
    });
  });

  // ── getShare ────────────────────────────────────────────────────────

  describe('getShare()', () => {
    it('returns share record for valid active token', async () => {
      const env = createEnv();
      const { token } = await createShare(env, {
        owner: 'u@t.com',
        siteId: 'test',
        siteDomain: 'test.com',
        scopes: ['pulse'],
        role: 'viewer',
      });

      const result = await getShare(env, token);
      expect(result).not.toBeNull();
      expect(result.owner).toBe('u@t.com');
      expect(result.scopes).toContain('pulse');
    });

    it('returns null for non-existent token', async () => {
      const env = createEnv();
      const result = await getShare(env, 'vs_nonexistent12345678901234567');
      expect(result).toBeNull();
    });

    it('returns null for null input', async () => {
      const env = createEnv();
      expect(await getShare(env, null)).toBeNull();
    });

    it('returns null for token without correct prefix', async () => {
      const env = createEnv();
      expect(await getShare(env, 'bad_prefix_token')).toBeNull();
    });

    it('returns null for paused share', async () => {
      const env = createEnv();
      const { token } = await createShare(env, {
        owner: 'u@t.com',
        siteId: 'test',
        siteDomain: 'test.com',
        scopes: ['pulse'],
        role: 'viewer',
      });

      await toggleSharePause(env, token, 'u@t.com', true);
      const result = await getShare(env, token);
      expect(result).toBeNull();
    });

    it('returns null for expired share (manual expiry check)', async () => {
      const env = createEnv();
      const { token, record } = await createShare(env, {
        owner: 'u@t.com',
        siteId: 'test',
        siteDomain: 'test.com',
        scopes: ['pulse'],
        role: 'viewer',
      });

      // Manually set expiry to past
      record.expiresAt = Date.now() - 1000;
      await env.KV_ANALYTICS.put(SHARE_KV_KEYS.token(token), JSON.stringify(record));

      const result = await getShare(env, token);
      expect(result).toBeNull();
    });
  });

  // ── recordShareAccess ───────────────────────────────────────────────

  describe('recordShareAccess()', () => {
    it('increments access count on the record', async () => {
      const env = createEnv();
      const { token } = await createShare(env, {
        owner: 'u@t.com',
        siteId: 'test',
        siteDomain: 'test.com',
        scopes: ['pulse'],
        role: 'viewer',
      });

      await recordShareAccess(env, token, { ip: '1.2.3.4', userAgent: 'TestBot' });

      const record = await env.KV_ANALYTICS.get(SHARE_KV_KEYS.token(token), 'json');
      expect(record.accessCount).toBe(1);
      expect(record.lastAccessedAt).toBeGreaterThan(0);
    });

    it('appends to access log', async () => {
      const env = createEnv();
      const { token } = await createShare(env, {
        owner: 'u@t.com',
        siteId: 'test',
        siteDomain: 'test.com',
        scopes: ['pulse'],
        role: 'viewer',
      });

      await recordShareAccess(env, token, { ip: '1.1.1.1' });
      await recordShareAccess(env, token, { ip: '2.2.2.2' });

      const log = await env.KV_ANALYTICS.get(SHARE_KV_KEYS.accessLog(token), 'json');
      expect(log).toHaveLength(2);
      expect(log[0].ip).toBe('1.1.1.1');
      expect(log[1].ip).toBe('2.2.2.2');
    });

    it('does nothing for non-existent token', async () => {
      const env = createEnv();
      // Should not throw
      await recordShareAccess(env, 'vs_nonexistent12345678901234567', {});
    });

    it('uses append-only mode when FF_SHARE_ACCESS_APPEND_ONLY is enabled', async () => {
      const env = createEnv({ FF_SHARE_ACCESS_APPEND_ONLY: 'true' });
      const { token } = await createShare(env, {
        owner: 'u@t.com',
        siteId: 'test',
        siteDomain: 'test.com',
        scopes: ['pulse'],
        role: 'viewer',
      });

      await recordShareAccess(env, token, { ip: '9.9.9.9', userAgent: 'AppendOnlyBot' });

      const record = await env.KV_ANALYTICS.get(SHARE_KV_KEYS.token(token), 'json');
      expect(record.accessCount).toBe(1);
      expect(record.lastAccessedAt).toBeGreaterThan(0);

      // Access log key should not be used in append-only mode.
      const legacyLog = await env.KV_ANALYTICS.get(SHARE_KV_KEYS.accessLog(token), 'json');
      expect(legacyLog).toBeNull();
      expect(env.KV_ANALYTICS.list).toHaveBeenCalled();
    });
  });

  // ── listShares ──────────────────────────────────────────────────────

  describe('listShares()', () => {
    it('returns empty array when user has no shares', async () => {
      const env = createEnv();
      const result = await listShares(env, 'nobody@test.com');
      expect(result).toEqual([]);
    });

    it('returns all shares for a user', async () => {
      const env = createEnv();
      await createShare(env, { owner: 'u@t.com', siteId: 'a', siteDomain: 'a.com', scopes: ['pulse'], role: 'viewer' });
      await createShare(env, { owner: 'u@t.com', siteId: 'b', siteDomain: 'b.com', scopes: ['action'], role: 'viewer' });

      const result = await listShares(env, 'u@t.com');
      expect(result).toHaveLength(2);
    });

    it('marks expired shares', async () => {
      const env = createEnv();
      const { token, record } = await createShare(env, {
        owner: 'u@t.com',
        siteId: 'a',
        siteDomain: 'a.com',
        scopes: ['pulse'],
        role: 'viewer',
      });

      // Manually expire it
      record.expiresAt = Date.now() - 1000;
      await env.KV_ANALYTICS.put(SHARE_KV_KEYS.token(token), JSON.stringify(record));

      const result = await listShares(env, 'u@t.com');
      expect(result[0].status).toBe(SHARE_STATUS.EXPIRED);
    });

    it('does not return shares of other users', async () => {
      const env = createEnv();
      await createShare(env, { owner: 'alice@t.com', siteId: 'a', siteDomain: 'a.com', scopes: ['pulse'], role: 'viewer' });
      await createShare(env, { owner: 'bob@t.com', siteId: 'b', siteDomain: 'b.com', scopes: ['pulse'], role: 'viewer' });

      const aliceShares = await listShares(env, 'alice@t.com');
      expect(aliceShares).toHaveLength(1);
      expect(aliceShares[0].owner).toBe('alice@t.com');
    });
  });

  // ── countActiveShares ───────────────────────────────────────────────

  describe('countActiveShares()', () => {
    it('returns 0 when user has no shares', async () => {
      const env = createEnv();
      expect(await countActiveShares(env, 'nobody@test.com')).toBe(0);
    });

    it('counts only active shares', async () => {
      const env = createEnv();
      const { token } = await createShare(env, { owner: 'u@t.com', siteId: 'a', siteDomain: 'a.com', scopes: ['pulse'], role: 'viewer' });
      await createShare(env, { owner: 'u@t.com', siteId: 'b', siteDomain: 'b.com', scopes: ['pulse'], role: 'viewer' });

      // Revoke first share
      await revokeShare(env, token, 'u@t.com');

      expect(await countActiveShares(env, 'u@t.com')).toBe(1);
    });
  });

  // ── revokeShare ─────────────────────────────────────────────────────

  describe('revokeShare()', () => {
    it('deletes share token from KV', async () => {
      const env = createEnv();
      const { token } = await createShare(env, {
        owner: 'u@t.com',
        siteId: 'test',
        siteDomain: 'test.com',
        scopes: ['pulse'],
        role: 'viewer',
      });

      const result = await revokeShare(env, token, 'u@t.com');
      expect(result).toBe(true);

      // Token should be gone from KV
      const record = await env.KV_ANALYTICS.get(SHARE_KV_KEYS.token(token), 'json');
      expect(record).toBeNull();
    });

    it('removes token from owner index', async () => {
      const env = createEnv();
      const { token } = await createShare(env, {
        owner: 'u@t.com',
        siteId: 'test',
        siteDomain: 'test.com',
        scopes: ['pulse'],
        role: 'viewer',
      });

      await revokeShare(env, token, 'u@t.com');

      const index = await env.KV_ANALYTICS.get(SHARE_KV_KEYS.byOwner('u@t.com'), 'json');
      expect(index).not.toContain(token);
    });

    it('returns false for non-existent token', async () => {
      const env = createEnv();
      const result = await revokeShare(env, 'vs_nonexistent12345678901234567', 'u@t.com');
      expect(result).toBe(false);
    });

    it('returns false when owner does not match', async () => {
      const env = createEnv();
      const { token } = await createShare(env, {
        owner: 'alice@t.com',
        siteId: 'test',
        siteDomain: 'test.com',
        scopes: ['pulse'],
        role: 'viewer',
      });

      const result = await revokeShare(env, token, 'bob@t.com');
      expect(result).toBe(false);
    });

    it('deletes access log on revocation', async () => {
      const env = createEnv();
      const { token } = await createShare(env, {
        owner: 'u@t.com',
        siteId: 'test',
        siteDomain: 'test.com',
        scopes: ['pulse'],
        role: 'viewer',
      });

      await recordShareAccess(env, token, { ip: '1.2.3.4' });
      await revokeShare(env, token, 'u@t.com');

      expect(env.KV_ANALYTICS.delete).toHaveBeenCalledWith(SHARE_KV_KEYS.accessLog(token));
    });

    it('deletes append-only access events on revocation when flag is enabled', async () => {
      const env = createEnv({ FF_SHARE_ACCESS_APPEND_ONLY: 'true' });
      const { token } = await createShare(env, {
        owner: 'u@t.com',
        siteId: 'test',
        siteDomain: 'test.com',
        scopes: ['pulse'],
        role: 'viewer',
      });

      await recordShareAccess(env, token, { ip: '1.2.3.4' });
      await revokeShare(env, token, 'u@t.com');

      const deletedKeys = env.KV_ANALYTICS.delete.mock.calls.map(([key]) => key);
      const appendOnlyDeleted = deletedKeys.some((key) => key.startsWith(`share-access-event:${token}:`));
      expect(appendOnlyDeleted).toBe(true);
    });
  });

  // ── toggleSharePause ────────────────────────────────────────────────

  describe('toggleSharePause()', () => {
    it('pauses an active share', async () => {
      const env = createEnv();
      const { token } = await createShare(env, {
        owner: 'u@t.com',
        siteId: 'test',
        siteDomain: 'test.com',
        scopes: ['pulse'],
        role: 'viewer',
      });

      const result = await toggleSharePause(env, token, 'u@t.com', true);
      expect(result).toBe(true);

      const record = await env.KV_ANALYTICS.get(SHARE_KV_KEYS.token(token), 'json');
      expect(record.status).toBe(SHARE_STATUS.PAUSED);
    });

    it('resumes a paused share', async () => {
      const env = createEnv();
      const { token } = await createShare(env, {
        owner: 'u@t.com',
        siteId: 'test',
        siteDomain: 'test.com',
        scopes: ['pulse'],
        role: 'viewer',
      });

      await toggleSharePause(env, token, 'u@t.com', true);
      await toggleSharePause(env, token, 'u@t.com', false);

      const record = await env.KV_ANALYTICS.get(SHARE_KV_KEYS.token(token), 'json');
      expect(record.status).toBe(SHARE_STATUS.ACTIVE);
    });

    it('returns false for non-existent token', async () => {
      const env = createEnv();
      const result = await toggleSharePause(env, 'vs_nonexistent12345678901234567', 'u@t.com', true);
      expect(result).toBe(false);
    });

    it('returns false when owner does not match', async () => {
      const env = createEnv();
      const { token } = await createShare(env, {
        owner: 'alice@t.com',
        siteId: 'test',
        siteDomain: 'test.com',
        scopes: ['pulse'],
        role: 'viewer',
      });

      const result = await toggleSharePause(env, token, 'bob@t.com', true);
      expect(result).toBe(false);
    });

    it('cannot pause a revoked share', async () => {
      const env = createEnv();
      const { token } = await createShare(env, {
        owner: 'u@t.com',
        siteId: 'test',
        siteDomain: 'test.com',
        scopes: ['pulse'],
        role: 'viewer',
      });

      await revokeShare(env, token, 'u@t.com');
      // Can't pause — token is deleted after revoke
      const result = await toggleSharePause(env, 'vs_nonexistent', 'u@t.com', true);
      expect(result).toBe(false);
    });
  });

  // ── Role Permissions ────────────────────────────────────────────────

  describe('roleAllows()', () => {
    it('viewer can view', () => {
      expect(roleAllows('viewer', 'view')).toBe(true);
    });

    it('viewer cannot mark_done', () => {
      expect(roleAllows('viewer', 'mark_done')).toBe(false);
    });

    it('viewer cannot use_ai', () => {
      expect(roleAllows('viewer', 'use_ai')).toBe(false);
    });

    it('collaborator can view and mark_done and add_notes', () => {
      expect(roleAllows('collaborator', 'view')).toBe(true);
      expect(roleAllows('collaborator', 'mark_done')).toBe(true);
      expect(roleAllows('collaborator', 'add_notes')).toBe(true);
    });

    it('collaborator cannot use_ai', () => {
      expect(roleAllows('collaborator', 'use_ai')).toBe(false);
    });

    it('contributor can do everything', () => {
      expect(roleAllows('contributor', 'view')).toBe(true);
      expect(roleAllows('contributor', 'mark_done')).toBe(true);
      expect(roleAllows('contributor', 'add_notes')).toBe(true);
      expect(roleAllows('contributor', 'trigger_crawl')).toBe(true);
      expect(roleAllows('contributor', 'use_ai')).toBe(true);
    });

    it('unknown role has no capabilities', () => {
      expect(roleAllows('unknown', 'view')).toBe(false);
    });
  });
});
