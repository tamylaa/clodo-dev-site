/**
 * Tests for share-admin.mjs — admin cross-user share listing.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { handleAdminListShares } from '../../src/sharing/share-admin.mjs';

// ── Mock KV ──────────────────────────────────────────────────────────

function createMockKV(shares = {}) {
  const store = new Map();

  // Populate store from shares config: { ownerEmail: [shareRecord, ...] }
  for (const [owner, records] of Object.entries(shares)) {
    const tokens = records.map(r => r.token);
    store.set(`shares-by-user:${owner}`, JSON.stringify(tokens));
    for (const record of records) {
      store.set(`share:${record.token}`, JSON.stringify(record));
    }
  }

  const listKeys = [...store.keys()]
    .filter(k => k.startsWith('shares-by-user:'))
    .map(name => ({ name }));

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
    list: vi.fn(async ({ prefix, limit, cursor } = {}) => {
      const matching = listKeys.filter(k => k.name.startsWith(prefix || ''));
      return {
        keys: matching.slice(0, limit || 100),
        list_complete: true,
        cursor: null,
      };
    }),
    _store: store,
  };
}

function makeRecord(overrides = {}) {
  const now = Date.now();
  return {
    token: `vs_${Math.random().toString(36).slice(2)}`,
    owner: 'alice@test.com',
    siteId: 'user:alice@test.com',
    siteDomain: 'alice.com',
    scopes: ['pulse'],
    role: 'viewer',
    label: 'Test Share',
    createdAt: now,
    expiresAt: now + 30 * 24 * 60 * 60 * 1000,
    accessCount: 0,
    lastAccessedAt: null,
    status: 'active',
    tier: 'starter',
    ...overrides,
  };
}

function makeRequest(params = '') {
  return new Request(`https://test.local/admin/shares${params ? '?' + params : ''}`);
}

// ── Tests ────────────────────────────────────────────────────────────

describe('share-admin.mjs', () => {

  describe('handleAdminListShares()', () => {

    it('returns empty list when no shares exist', async () => {
      const env = { KV_ANALYTICS: createMockKV({}) };
      const res = await handleAdminListShares(makeRequest(), env);
      const body = await res.json();

      expect(body.ok).toBe(true);
      expect(body.data.shares).toEqual([]);
      expect(body.data.summary.total).toBe(0);
      expect(body.data.summary.uniqueOwners).toBe(0);
    });

    it('lists shares across multiple owners', async () => {
      const aliceShare = makeRecord({ owner: 'alice@test.com', token: 'vs_alice1' });
      const bobShare = makeRecord({ owner: 'bob@test.com', token: 'vs_bob1', scopes: ['action'] });

      const env = {
        KV_ANALYTICS: createMockKV({
          'alice@test.com': [aliceShare],
          'bob@test.com': [bobShare],
        }),
      };

      const res = await handleAdminListShares(makeRequest(), env);
      const body = await res.json();

      expect(body.ok).toBe(true);
      expect(body.data.shares).toHaveLength(2);
      expect(body.data.summary.total).toBe(2);
      expect(body.data.summary.uniqueOwners).toBe(2);
    });

    it('filters by status', async () => {
      const active = makeRecord({ token: 'vs_active', status: 'active' });
      const paused = makeRecord({ token: 'vs_paused', status: 'paused' });

      const env = {
        KV_ANALYTICS: createMockKV({
          'alice@test.com': [active, paused],
        }),
      };

      const res = await handleAdminListShares(makeRequest('status=active'), env);
      const body = await res.json();

      expect(body.data.shares).toHaveLength(1);
      expect(body.data.shares[0].token).toBe('vs_active');
    });

    it('filters by owner', async () => {
      const aliceShare = makeRecord({ owner: 'alice@test.com', token: 'vs_a1' });
      const bobShare = makeRecord({ owner: 'bob@test.com', token: 'vs_b1' });

      const env = {
        KV_ANALYTICS: createMockKV({
          'alice@test.com': [aliceShare],
          'bob@test.com': [bobShare],
        }),
      };

      const res = await handleAdminListShares(makeRequest('owner=bob@test.com'), env);
      const body = await res.json();

      expect(body.data.shares).toHaveLength(1);
      expect(body.data.shares[0].owner).toBe('bob@test.com');
    });

    it('marks expired shares inline', async () => {
      const expired = makeRecord({
        token: 'vs_old',
        status: 'active',
        expiresAt: Date.now() - 1000, // expired 1 second ago
      });

      const env = {
        KV_ANALYTICS: createMockKV({
          'alice@test.com': [expired],
        }),
      };

      const res = await handleAdminListShares(makeRequest(), env);
      const body = await res.json();

      expect(body.data.shares[0].status).toBe('expired');
      expect(body.data.summary.expired).toBe(1);
      expect(body.data.summary.active).toBe(0);
    });

    it('respects limit parameter', async () => {
      const shares = Array.from({ length: 5 }, (_, i) =>
        makeRecord({ token: `vs_${i}`, createdAt: Date.now() - i * 1000 })
      );

      const env = {
        KV_ANALYTICS: createMockKV({
          'alice@test.com': shares,
        }),
      };

      const res = await handleAdminListShares(makeRequest('limit=2'), env);
      const body = await res.json();

      expect(body.data.shares).toHaveLength(2);
      expect(body.data.pagination.returned).toBe(2);
      expect(body.data.pagination.total).toBe(5);
    });

    it('includes summary stats', async () => {
      const shares = [
        makeRecord({ token: 'vs_1', status: 'active', accessCount: 10 }),
        makeRecord({ token: 'vs_2', status: 'paused', accessCount: 3 }),
        makeRecord({ token: 'vs_3', status: 'revoked', accessCount: 0 }),
      ];

      const env = {
        KV_ANALYTICS: createMockKV({
          'alice@test.com': shares,
        }),
      };

      const res = await handleAdminListShares(makeRequest(), env);
      const body = await res.json();

      expect(body.data.summary.active).toBe(1);
      expect(body.data.summary.paused).toBe(1);
      expect(body.data.summary.revoked).toBe(1);
      expect(body.data.summary.totalAccesses).toBe(13);
    });

    it('sorts by most recently created first', async () => {
      const now = Date.now();
      const old = makeRecord({ token: 'vs_old', createdAt: now - 100000 });
      const recent = makeRecord({ token: 'vs_new', createdAt: now });

      const env = {
        KV_ANALYTICS: createMockKV({
          'alice@test.com': [old, recent],
        }),
      };

      const res = await handleAdminListShares(makeRequest(), env);
      const body = await res.json();

      expect(body.data.shares[0].token).toBe('vs_new');
      expect(body.data.shares[1].token).toBe('vs_old');
    });

    it('strips sensitive fields from output', async () => {
      const share = makeRecord({
        token: 'vs_test',
        brand: { logo: 'url', name: 'Acme' },
      });

      const env = {
        KV_ANALYTICS: createMockKV({
          'alice@test.com': [share],
        }),
      };

      const res = await handleAdminListShares(makeRequest(), env);
      const body = await res.json();

      const s = body.data.shares[0];
      // brand is intentionally excluded from admin listing
      expect(s.brand).toBeUndefined();
      // Fields that SHOULD be present
      expect(s.token).toBe('vs_test');
      expect(s.owner).toBe('alice@test.com');
      expect(s.scopes).toBeDefined();
      expect(s.status).toBeDefined();
    });

    it('handles KV errors gracefully', async () => {
      const env = {
        KV_ANALYTICS: {
          list: vi.fn(async () => { throw new Error('KV unavailable'); }),
          get: vi.fn(),
        },
      };

      const res = await handleAdminListShares(makeRequest(), env);
      expect(res.status).toBe(500);

      const body = await res.json();
      expect(body.ok).toBe(false);
      expect(body.error).toBe('Failed to list shares');
    });
  });
});
