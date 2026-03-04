/**
 * Tests for share-routes.mjs — API route handlers for share CRUD.
 * Tests the JSON API layer that wraps share-token-manager operations.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock dependencies before importing the module under test
vi.mock('../../src/workers/session.mjs', () => ({
  getSessionUser: vi.fn(),
}));
vi.mock('../../src/workers/payment-handler.mjs', () => ({
  checkSubscriptionStatus: vi.fn(),
}));
vi.mock('../../src/sharing/share-events.mjs', () => ({
  emitShareEvent: vi.fn(async () => {}),
}));

import {
  handleListShares,
  handleCreateShare,
  handleRevokeShare,
  handleTogglePause,
} from '../../src/sharing/share-routes.mjs';
import { getSessionUser } from '../../src/workers/session.mjs';
import { checkSubscriptionStatus } from '../../src/workers/payment-handler.mjs';
import { emitShareEvent } from '../../src/sharing/share-events.mjs';
import { SHARE_KV_KEYS } from '../../src/sharing/share-constants.mjs';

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
    _store: store,
  };
}

function createEnv(overrides = {}) {
  return {
    KV_ANALYTICS: createMockKV(),
    MARKETING: { fetch: vi.fn(async () => new Response('ok', { status: 200 })) },
    ...overrides,
  };
}

function makeRequest(path, options = {}) {
  return new Request(`https://visibility.clodo.dev${path}`, {
    method: options.method || 'GET',
    headers: new Headers(options.headers || {}),
    body: options.body || undefined,
  });
}

const mockCtx = { waitUntil: vi.fn() };
const mockTenant = { domain: 'test.com', siteId: 'test' };

beforeEach(() => {
  vi.clearAllMocks();
});

describe('share-routes.mjs', () => {

  // ── handleListShares ──────────────────────────────────────────────

  describe('handleListShares', () => {
    it('returns 401 when not authenticated', async () => {
      getSessionUser.mockResolvedValue(null);

      const req = makeRequest('/my/shares');
      const resp = await handleListShares(req, createEnv(), mockTenant);

      expect(resp.status).toBe(401);
    });

    it('returns shares and tier limits for authenticated user', async () => {
      getSessionUser.mockResolvedValue({ email: 'u@t.com' });
      checkSubscriptionStatus.mockResolvedValue({ active: true, plan: 'growth' });

      const env = createEnv();
      const req = makeRequest('/my/shares');
      const resp = await handleListShares(req, env, mockTenant);

      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.data).toBeTruthy();
      expect(body.data.tier).toBe('growth');
      expect(body.data.limits).toBeTruthy();
      expect(body.data.limits.maxActiveShares).toBe(10);
      expect(body.data.shares).toEqual([]);
    });

    it('resolves free tier when no subscription', async () => {
      getSessionUser.mockResolvedValue({ email: 'u@t.com' });
      checkSubscriptionStatus.mockResolvedValue(null);

      const resp = await handleListShares(makeRequest('/my/shares'), createEnv(), mockTenant);
      const body = await resp.json();

      expect(body.data.tier).toBe('free');
      expect(body.data.limits.maxActiveShares).toBe(1);
    });
  });

  // ── handleCreateShare ─────────────────────────────────────────────

  describe('handleCreateShare', () => {
    it('returns 401 when not authenticated', async () => {
      getSessionUser.mockResolvedValue(null);

      const req = makeRequest('/my/shares', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scopes: ['pulse'], role: 'viewer' }),
      });
      const resp = await handleCreateShare(req, createEnv(), mockTenant, mockCtx);

      expect(resp.status).toBe(401);
    });

    it('returns 400 for invalid JSON body', async () => {
      getSessionUser.mockResolvedValue({ email: 'u@t.com' });

      const req = makeRequest('/my/shares', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: 'not json',
      });
      const resp = await handleCreateShare(req, createEnv(), mockTenant, mockCtx);

      expect(resp.status).toBe(400);
    });

    it('creates share link and returns 201', async () => {
      getSessionUser.mockResolvedValue({ email: 'u@t.com' });
      checkSubscriptionStatus.mockResolvedValue({ active: true, plan: 'growth' });

      const env = createEnv();
      const req = makeRequest('/my/shares', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scopes: ['pulse', 'action'], role: 'viewer', label: 'Test share' }),
      });
      const resp = await handleCreateShare(req, env, mockTenant, mockCtx);

      expect(resp.status).toBe(201);
      const body = await resp.json();
      expect(body.data.token).toMatch(/^vs_/);
      expect(body.data.url).toContain('/s/');
      expect(body.data.scopes).toEqual(['pulse', 'action']);
    });

    it('rejects scope not allowed by tier', async () => {
      getSessionUser.mockResolvedValue({ email: 'u@t.com' });
      checkSubscriptionStatus.mockResolvedValue(null); // free tier

      const req = makeRequest('/my/shares', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scopes: ['action'], role: 'viewer' }), // free only allows pulse
      });
      const resp = await handleCreateShare(req, createEnv(), mockTenant, mockCtx);

      expect(resp.status).toBe(400);
      const body = await resp.json();
      expect(body.error).toContain('higher tier');
    });

    it('rejects when share quota exceeded', async () => {
      getSessionUser.mockResolvedValue({ email: 'u@t.com' });
      checkSubscriptionStatus.mockResolvedValue(null); // free tier (1 max)

      const env = createEnv();

      // Create first share to fill quota
      const req1 = makeRequest('/my/shares', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scopes: ['pulse'], role: 'viewer' }),
      });
      await handleCreateShare(req1, env, mockTenant, mockCtx);

      // Second share should fail
      const req2 = makeRequest('/my/shares', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scopes: ['pulse'], role: 'viewer' }),
      });
      const resp2 = await handleCreateShare(req2, env, mockTenant, mockCtx);

      expect(resp2.status).toBe(400);
      const body = await resp2.json();
      expect(body.error).toContain('limit reached');
    });

    it('emits share.created marketing event', async () => {
      getSessionUser.mockResolvedValue({ email: 'u@t.com' });
      checkSubscriptionStatus.mockResolvedValue({ active: true, plan: 'starter' });

      const env = createEnv();
      const req = makeRequest('/my/shares', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scopes: ['pulse'], role: 'viewer' }),
      });
      await handleCreateShare(req, env, mockTenant, mockCtx);

      expect(mockCtx.waitUntil).toHaveBeenCalled();
    });
  });

  // ── handleRevokeShare ─────────────────────────────────────────────

  describe('handleRevokeShare', () => {
    it('returns 401 when not authenticated', async () => {
      getSessionUser.mockResolvedValue(null);

      const resp = await handleRevokeShare(
        makeRequest('/my/shares/vs_abc', { method: 'DELETE' }),
        createEnv(),
        mockTenant,
        mockCtx,
        'vs_abc'
      );

      expect(resp.status).toBe(401);
    });

    it('returns 404 for non-existent token', async () => {
      getSessionUser.mockResolvedValue({ email: 'u@t.com' });

      const resp = await handleRevokeShare(
        makeRequest('/my/shares/vs_fake', { method: 'DELETE' }),
        createEnv(),
        mockTenant,
        mockCtx,
        'vs_fake'
      );

      expect(resp.status).toBe(404);
    });

    it('revokes an existing share and returns 200', async () => {
      getSessionUser.mockResolvedValue({ email: 'u@t.com' });
      checkSubscriptionStatus.mockResolvedValue({ active: true, plan: 'growth' });

      const env = createEnv();

      // Create a share first
      const createReq = makeRequest('/my/shares', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scopes: ['pulse'], role: 'viewer' }),
      });
      const createResp = await handleCreateShare(createReq, env, mockTenant, mockCtx);
      const { data: { token } } = await createResp.json();

      // Revoke it
      const revokeReq = makeRequest(`/my/shares/${token}`, { method: 'DELETE' });
      const revokeResp = await handleRevokeShare(revokeReq, env, mockTenant, mockCtx, token);

      expect(revokeResp.status).toBe(200);
      const body = await revokeResp.json();
      expect(body.data.revoked).toBe(true);
    });
  });

  // ── handleTogglePause ─────────────────────────────────────────────

  describe('handleTogglePause', () => {
    it('returns 401 when not authenticated', async () => {
      getSessionUser.mockResolvedValue(null);

      const resp = await handleTogglePause(
        makeRequest('/my/shares/vs_abc/pause', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ paused: true }),
        }),
        createEnv(),
        mockTenant,
        'vs_abc'
      );

      expect(resp.status).toBe(401);
    });

    it('pauses a share and returns 200', async () => {
      getSessionUser.mockResolvedValue({ email: 'u@t.com' });
      checkSubscriptionStatus.mockResolvedValue({ active: true, plan: 'growth' });

      const env = createEnv();

      // Create share
      const createReq = makeRequest('/my/shares', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scopes: ['pulse'], role: 'viewer' }),
      });
      const createResp = await handleCreateShare(createReq, env, mockTenant, mockCtx);
      const { data: { token } } = await createResp.json();

      // Pause it
      const pauseReq = makeRequest(`/my/shares/${token}/pause`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paused: true }),
      });
      const pauseResp = await handleTogglePause(pauseReq, env, mockTenant, token);

      expect(pauseResp.status).toBe(200);
      const body = await pauseResp.json();
      expect(body.data.paused).toBe(true);
    });
  });
});
