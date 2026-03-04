/**
 * Share E2E Flow Tests — comprehensive lifecycle testing from
 * both task creator and task executor perspectives.
 *
 * These are integration-style tests that wire together multiple share modules
 * to verify the full share lifecycle:
 *
 *   Creator perspective:
 *     1. Create share link via POST /my/shares
 *     2. View share in management page (GET /my/shares)
 *     3. Pause/resume/revoke share
 *     4. See access count update after recipient view
 *
 *   Executor perspective:
 *     1. Open share link (GET /s/:token) — public endpoint
 *     2. See scoped cockpit data (only allowed scopes visible)
 *     3. Deep-link to specific task
 *     4. Act on task (POST /s/:token/actions/:id/done) — collaborator only
 *     5. CTA engagement tracking (dwell, click)
 *     6. Share attribution on OAuth signup
 *
 *   Multi-recipient scenarios:
 *     1. Same task shared to multiple recipients with different scopes
 *     2. Multiple tasks shared per day — independent links
 *     3. Recipient A gets viewer, recipient B gets collaborator
 *
 *   Agent orchestration:
 *     1. Action sub-scopes split work across agents
 *     2. Context envelope parsed by agent from share page
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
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
  SHARE_SCOPES,
  SHARE_ROLES,
  SHARE_TIER_LIMITS,
  SHARE_KV_KEYS,
  SHARE_EVENTS,
  SHARE_CONTEXT_SCHEMA,
  SHARE_CONTEXT_TYPE,
  resolveLifecyclePhase,
} from '../../src/sharing/share-constants.mjs';
import {
  emitShareEvent,
  handleShareCTATracking,
  getShareAttribution,
  clearShareAttributionCookie,
} from '../../src/sharing/share-events.mjs';

// ── Shared Test Infrastructure ────────────────────────────────────────

function createMockKV() {
  const store = new Map();
  return {
    get: vi.fn(async (key, type) => {
      const val = store.get(key);
      if (val === undefined) return null;
      return type === 'json' ? JSON.parse(val) : val;
    }),
    put: vi.fn(async (key, value, opts) => {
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
    ADMIN_TOKEN: 'test-admin-token',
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

const mockCtx = {
  waitUntil: vi.fn((p) => p?.catch?.(() => {})),
};

beforeEach(() => {
  vi.clearAllMocks();
});

// ══════════════════════════════════════════════════════════════════════
// SCENARIO 1: Happy Path — Full Share Lifecycle
// ══════════════════════════════════════════════════════════════════════

describe('Share E2E Flow — Full Lifecycle', () => {

  it('creator creates share → executor views → creator sees access count', async () => {
    const env = createEnv();

    // ── Step 1: Creator creates a share link ──
    const { token, record } = await createShare(env, {
      owner: 'alice@example.com',
      siteId: 'user:alice@example.com',
      siteDomain: 'example.com',
      scopes: ['pulse', 'action'],
      role: 'viewer',
      label: 'For my SEO writer',
      expirySec: SHARE_EXPIRY.MEDIUM,
      tier: 'growth',
    });

    expect(token).toBeTruthy();
    expect(token.startsWith(SHARE_TOKEN_PREFIX)).toBe(true);
    expect(record.status).toBe(SHARE_STATUS.ACTIVE);
    expect(record.owner).toBe('alice@example.com');
    expect(record.scopes).toEqual(['pulse', 'action']);
    expect(record.role).toBe('viewer');
    expect(record.label).toBe('For my SEO writer');
    expect(record.accessCount).toBe(0);

    // ── Step 2: Verify share is in owner's index ──
    const shares = await listShares(env, 'alice@example.com');
    expect(shares).toHaveLength(1);
    expect(shares[0].token).toBe(token);

    // ── Step 3: Count active shares ──
    const activeCount = await countActiveShares(env, 'alice@example.com');
    expect(activeCount).toBe(1);

    // ── Step 4: Executor opens the share link ──
    const shareData = await getShare(env, token);
    expect(shareData).toBeTruthy();
    expect(shareData.scopes).toEqual(['pulse', 'action']);

    // ── Step 5: Record access (simulates GET /s/:token handler) ──
    await recordShareAccess(env, token, {
      ip: '203.0.113.42',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit',
    });

    // ── Step 6: Creator sees updated access count ──
    const updatedShare = await getShare(env, token);
    expect(updatedShare.accessCount).toBe(1);
    expect(updatedShare.lastAccessedAt).toBeTruthy();
  });

  it('creator creates, pauses, resumes, then revokes share', async () => {
    const env = createEnv();

    // Create
    const { token } = await createShare(env, {
      owner: 'alice@example.com',
      siteId: 'user:alice@example.com',
      siteDomain: 'example.com',
      scopes: ['pulse'],
      role: 'viewer',
    });

    // Verify active
    let share = await getShare(env, token);
    expect(share).toBeTruthy();
    expect(share.status).toBe(SHARE_STATUS.ACTIVE);

    // Pause
    const paused = await toggleSharePause(env, token, 'alice@example.com', true);
    expect(paused).toBe(true);

    // Paused share is NOT accessible via getShare
    share = await getShare(env, token);
    expect(share).toBeNull(); // getShare returns null for paused

    // Resume
    const resumed = await toggleSharePause(env, token, 'alice@example.com', false);
    expect(resumed).toBe(true);

    // Now accessible again
    share = await getShare(env, token);
    expect(share).toBeTruthy();
    expect(share.status).toBe(SHARE_STATUS.ACTIVE);

    // Revoke
    const revoked = await revokeShare(env, token, 'alice@example.com');
    expect(revoked).toBe(true);

    // Revoked share is gone
    share = await getShare(env, token);
    expect(share).toBeNull();

    // Owner index is cleaned up
    const shares = await listShares(env, 'alice@example.com');
    expect(shares).toHaveLength(0);
  });
});

// ══════════════════════════════════════════════════════════════════════
// SCENARIO 2: Multi-Recipient — Same Task, Different Permissions
// ══════════════════════════════════════════════════════════════════════

describe('Share E2E Flow — Multi-Recipient Scenarios', () => {

  it('same task shared to viewer and collaborator with independent links', async () => {
    const env = createEnv();

    // Create viewer link for person A
    const { token: viewerToken } = await createShare(env, {
      owner: 'alice@example.com',
      siteId: 'user:alice@example.com',
      siteDomain: 'example.com',
      scopes: ['action:task-42'],
      role: 'viewer',
      label: 'For reviewer (read-only)',
      tier: 'growth',
    });

    // Create collaborator link for person B
    const { token: collabToken } = await createShare(env, {
      owner: 'alice@example.com',
      siteId: 'user:alice@example.com',
      siteDomain: 'example.com',
      scopes: ['action:task-42'],
      role: 'collaborator',
      label: 'For SEO writer (can act)',
      tier: 'growth',
    });

    expect(viewerToken).not.toBe(collabToken);

    // Verify different permissions
    const viewerShare = await getShare(env, viewerToken);
    const collabShare = await getShare(env, collabToken);

    expect(viewerShare.role).toBe('viewer');
    expect(collabShare.role).toBe('collaborator');

    // Both share the same task scope
    expect(viewerShare.scopes).toEqual(['action:task-42']);
    expect(collabShare.scopes).toEqual(['action:task-42']);

    // Viewer cannot mark tasks done
    expect(roleAllows('viewer', 'mark_done')).toBe(false);
    // Collaborator can
    expect(roleAllows('collaborator', 'mark_done')).toBe(true);

    // Independent access tracking
    await recordShareAccess(env, viewerToken, { ip: '1.1.1.1', userAgent: 'Browser A' });
    await recordShareAccess(env, viewerToken, { ip: '1.1.1.1', userAgent: 'Browser A' });
    await recordShareAccess(env, collabToken, { ip: '2.2.2.2', userAgent: 'Browser B' });

    const updatedViewer = await getShare(env, viewerToken);
    const updatedCollab = await getShare(env, collabToken);

    expect(updatedViewer.accessCount).toBe(2);
    expect(updatedCollab.accessCount).toBe(1);
  });

  it('multiple tasks shared per day — each gets independent token', async () => {
    const env = createEnv();

    const taskIds = ['task-1', 'task-2', 'task-3', 'task-4'];
    const tokens = [];

    for (const taskId of taskIds) {
      const { token } = await createShare(env, {
        owner: 'alice@example.com',
        siteId: 'user:alice@example.com',
        siteDomain: 'example.com',
        scopes: [`action:${taskId}`],
        role: 'viewer',
        label: `Daily task: ${taskId}`,
        tier: 'growth',
      });
      tokens.push(token);
    }

    // All tokens are unique
    const uniqueTokens = new Set(tokens);
    expect(uniqueTokens.size).toBe(4);

    // All appear in owner's share list
    const shares = await listShares(env, 'alice@example.com');
    expect(shares).toHaveLength(4);

    // Each share is independent with its own scope
    for (let i = 0; i < 4; i++) {
      const share = await getShare(env, tokens[i]);
      expect(share.scopes).toEqual([`action:${taskIds[i]}`]);
    }
  });

  it('different owners can share with the same recipient (separate access)', async () => {
    const env = createEnv();

    // Alice shares
    const { token: aliceToken } = await createShare(env, {
      owner: 'alice@example.com',
      siteId: 'user:alice@example.com',
      siteDomain: 'alice-site.com',
      scopes: ['pulse'],
      role: 'viewer',
      tier: 'growth',
    });

    // Bob shares
    const { token: bobToken } = await createShare(env, {
      owner: 'bob@example.com',
      siteId: 'user:bob@example.com',
      siteDomain: 'bob-site.com',
      scopes: ['pulse', 'action'],
      role: 'viewer',
      tier: 'growth',
    });

    // Same "recipient" (IP) views both
    await recordShareAccess(env, aliceToken, { ip: '10.0.0.1', userAgent: 'Same browser' });
    await recordShareAccess(env, bobToken, { ip: '10.0.0.1', userAgent: 'Same browser' });

    // Independent tracking
    const aliceShare = await getShare(env, aliceToken);
    const bobShare = await getShare(env, bobToken);
    expect(aliceShare.accessCount).toBe(1);
    expect(bobShare.accessCount).toBe(1);

    // Each owner only sees their own shares
    const aliceShares = await listShares(env, 'alice@example.com');
    const bobShares = await listShares(env, 'bob@example.com');
    expect(aliceShares).toHaveLength(1);
    expect(bobShares).toHaveLength(1);
  });
});

// ══════════════════════════════════════════════════════════════════════
// SCENARIO 3: Tier Enforcement
// ══════════════════════════════════════════════════════════════════════

describe('Share E2E Flow — Tier Enforcement', () => {

  it('free tier can only create 1 share with pulse/viewer/7d', async () => {
    const env = createEnv();

    // First share succeeds
    const validation1 = validateShareInput(
      { scopes: ['pulse'], role: 'viewer', expirySec: SHARE_EXPIRY.SHORT },
      'free',
      0
    );
    expect(validation1.valid).toBe(true);

    // Create it
    await createShare(env, {
      owner: 'free@example.com',
      siteId: 'user:free@example.com',
      siteDomain: 'free.com',
      scopes: ['pulse'],
      role: 'viewer',
      expirySec: SHARE_EXPIRY.SHORT,
      tier: 'free',
    });

    // Second share blocked by limit
    const validation2 = validateShareInput(
      { scopes: ['pulse'], role: 'viewer' },
      'free',
      1
    );
    expect(validation2.valid).toBe(false);
    expect(validation2.error).toContain('Share limit reached');

    // Free can't use action scope
    const validation3 = validateShareInput(
      { scopes: ['action'], role: 'viewer' },
      'free',
      0
    );
    expect(validation3.valid).toBe(false);
    expect(validation3.error).toContain('higher tier');

    // Free can't use collaborator role
    const validation4 = validateShareInput(
      { scopes: ['pulse'], role: 'collaborator' },
      'free',
      0
    );
    expect(validation4.valid).toBe(false);
    expect(validation4.error).toContain('higher tier');
  });

  it('growth tier allows 10 shares with pulse/action/explore/ai + collaborator', async () => {
    const validation = validateShareInput(
      { scopes: ['pulse', 'action', 'explore', 'ai'], role: 'collaborator' },
      'growth',
      0
    );
    expect(validation.valid).toBe(true);

    // But can't use report scope
    const validation2 = validateShareInput(
      { scopes: ['report'], role: 'viewer' },
      'growth',
      0
    );
    expect(validation2.valid).toBe(false);

    // And can't use contributor role
    const validation3 = validateShareInput(
      { scopes: ['pulse'], role: 'contributor' },
      'growth',
      0
    );
    expect(validation3.valid).toBe(false);
  });

  it('pro tier unlocks everything', async () => {
    const validation = validateShareInput(
      { scopes: ['pulse', 'action', 'explore', 'ai', 'report'], role: 'contributor', expirySec: SHARE_EXPIRY.PERMANENT },
      'pro',
      0
    );
    expect(validation.valid).toBe(true);
  });
});

// ══════════════════════════════════════════════════════════════════════
// SCENARIO 4: PLG Attribution & CTA Tracking
// ══════════════════════════════════════════════════════════════════════

describe('Share E2E Flow — PLG Attribution', () => {

  it('full attribution flow: share → view → engage → CTA click → OAuth signup', async () => {
    const env = createEnv();
    const eventsEmitted = [];
    env.MARKETING.fetch = vi.fn(async (req) => {
      const body = await req.json();
      eventsEmitted.push(body);
      return new Response('ok', { status: 200 });
    });

    // 1. Creator creates share
    const { token } = await createShare(env, {
      owner: 'alice@example.com',
      siteId: 'user:alice@example.com',
      siteDomain: 'example.com',
      scopes: ['pulse'],
      role: 'viewer',
      tier: 'growth',
    });

    await emitShareEvent(env, SHARE_EVENTS.CREATED, { owner: 'alice@example.com', token });
    expect(eventsEmitted).toHaveLength(1);
    expect(eventsEmitted[0].data.plgStage).toBe('awareness');

    // 2. Recipient views share
    await emitShareEvent(env, SHARE_EVENTS.VIEWED, { token, accessCount: 1 });
    expect(eventsEmitted[eventsEmitted.length - 1].data.plgStage).toBe('activation');
    expect(eventsEmitted[eventsEmitted.length - 1].data.pqlScoreHint).toBe(5);

    // 3. Recipient engages (30s dwell)
    await emitShareEvent(env, SHARE_EVENTS.ENGAGED, { token, dwellSeconds: 30 });
    expect(eventsEmitted[eventsEmitted.length - 1].data.plgStage).toBe('engagement');
    expect(eventsEmitted[eventsEmitted.length - 1].data.pqlScoreHint).toBe(25);

    // 4. Recipient clicks CTA — triggers attribution cookie
    const ctaReq = makeRequest('/api/share-cta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, event: 'cta_click' }),
    });
    const ctaResp = await handleShareCTATracking(ctaReq, env, mockCtx);
    expect(ctaResp.status).toBe(200);
    // Should set __share_ref cookie
    const setCookie = ctaResp.headers.get('Set-Cookie');
    expect(setCookie).toContain('__share_ref=');
    expect(setCookie).toContain(token);

    // 5. Recipient signs up — attribution extracted from cookie
    const oauthReq = makeRequest('/my', {
      headers: { Cookie: `__share_ref=${token}` },
    });
    const attribution = getShareAttribution(oauthReq);
    expect(attribution).toBe(token);

    // Emit conversion event
    await emitShareEvent(env, SHARE_EVENTS.CONVERTED, { token, newUser: 'newuser@example.com' });
    expect(eventsEmitted[eventsEmitted.length - 1].data.plgStage).toBe('conversion');
    expect(eventsEmitted[eventsEmitted.length - 1].data.pqlScoreHint).toBe(100);

    // Clear attribution cookie
    const clearCookie = clearShareAttributionCookie();
    expect(clearCookie).toContain('Max-Age=0');
  });

  it('dwell engagement tracking via CTA endpoint', async () => {
    const env = createEnv();

    // 30s dwell
    const req30 = makeRequest('/api/share-cta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'vs_abc', event: 'engaged', dwellSeconds: 30 }),
    });
    const resp30 = await handleShareCTATracking(req30, env, mockCtx);
    expect(resp30.status).toBe(200);
    // No cookie for engaged events (only CTA clicks)
    expect(resp30.headers.get('Set-Cookie')).toBeNull();

    // 120s dwell (stronger signal)
    const req120 = makeRequest('/api/share-cta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'vs_abc', event: 'engaged', dwellSeconds: 120 }),
    });
    const resp120 = await handleShareCTATracking(req120, env, mockCtx);
    expect(resp120.status).toBe(200);
  });
});

// ══════════════════════════════════════════════════════════════════════
// SCENARIO 5: Agent Orchestration via Action Sub-Scopes
// ══════════════════════════════════════════════════════════════════════

describe('Share E2E Flow — Agent Orchestration', () => {

  it('splits work across agents via action sub-scopes', async () => {
    const env = createEnv();

    // Create share for Agent 1 (meta tags tasks)
    const { token: agent1Token } = await createShare(env, {
      owner: 'alice@example.com',
      siteId: 'user:alice@example.com',
      siteDomain: 'example.com',
      scopes: ['action:task-meta-1', 'action:task-meta-2'],
      role: 'collaborator',
      label: 'Agent: Meta Tag Optimizer',
      tier: 'pro',
    });

    // Create share for Agent 2 (schema tasks)
    const { token: agent2Token } = await createShare(env, {
      owner: 'alice@example.com',
      siteId: 'user:alice@example.com',
      siteDomain: 'example.com',
      scopes: ['action:task-schema-1', 'action:task-schema-3'],
      role: 'collaborator',
      label: 'Agent: Schema Markup',
      tier: 'pro',
    });

    // Each agent gets a different token with different task scopes
    expect(agent1Token).not.toBe(agent2Token);

    const share1 = await getShare(env, agent1Token);
    const share2 = await getShare(env, agent2Token);

    expect(share1.scopes).toEqual(['action:task-meta-1', 'action:task-meta-2']);
    expect(share2.scopes).toEqual(['action:task-schema-1', 'action:task-schema-3']);

    // Both have collaborator role to mark tasks done
    expect(share1.role).toBe('collaborator');
    expect(share2.role).toBe('collaborator');
    expect(roleAllows('collaborator', 'mark_done')).toBe(true);
  });

  it('context envelope follows v2.0 schema for machine parsing', () => {
    // Test the lifecycle phase resolution that feeds the context envelope
    expect(resolveLifecyclePhase('ready')).toBe('ready');
    expect(resolveLifecyclePhase('acted')).toBe('in-progress');
    expect(resolveLifecyclePhase('in-progress')).toBe('in-progress');
    expect(resolveLifecyclePhase('completed')).toBe('completed');
    expect(resolveLifecyclePhase('dismissed')).toBe('dismissed');
    expect(resolveLifecyclePhase('unknown-status')).toBe('ready'); // fallback
  });

  it('action sub-scope validation allows action:{id} format', () => {
    const result = validateShareInput(
      { scopes: ['action:task-42', 'action:task-99'], role: 'collaborator' },
      'growth',
      0
    );
    expect(result.valid).toBe(true);
  });

  it('max 5 sub-scopes per share link', () => {
    const result = validateShareInput(
      {
        scopes: ['action:t1', 'action:t2', 'action:t3', 'action:t4', 'action:t5', 'action:t6'],
        role: 'collaborator',
      },
      'pro',
      0
    );
    expect(result.valid).toBe(false);
    expect(result.error).toContain('Maximum 5 scopes');
  });
});

// ══════════════════════════════════════════════════════════════════════
// SCENARIO 6: Access Tracking & Access Log
// ══════════════════════════════════════════════════════════════════════

describe('Share E2E Flow — Access Tracking', () => {

  it('access log tracks IP and user agent', async () => {
    const env = createEnv();

    const { token } = await createShare(env, {
      owner: 'alice@example.com',
      siteId: 'user:alice@example.com',
      siteDomain: 'example.com',
      scopes: ['pulse'],
      role: 'viewer',
    });

    // Simulate 3 views from different IPs
    await recordShareAccess(env, token, { ip: '1.1.1.1', userAgent: 'Chrome' });
    await recordShareAccess(env, token, { ip: '2.2.2.2', userAgent: 'Firefox' });
    await recordShareAccess(env, token, { ip: '3.3.3.3', userAgent: 'Safari' });

    // Check access log
    const logKey = SHARE_KV_KEYS.accessLog(token);
    const log = await env.KV_ANALYTICS.get(logKey, 'json');
    expect(log).toHaveLength(3);
    expect(log[0].ip).toBe('1.1.1.1');
    expect(log[1].ip).toBe('2.2.2.2');
    expect(log[2].ip).toBe('3.3.3.3');
    expect(log[0].ua).toContain('Chrome');

    // Access count is 3
    const share = await getShare(env, token);
    expect(share.accessCount).toBe(3);
  });

  it('access log is capped at MAX_ACCESS_LOG_ENTRIES', async () => {
    const env = createEnv();

    const { token } = await createShare(env, {
      owner: 'alice@example.com',
      siteId: 'user:alice@example.com',
      siteDomain: 'example.com',
      scopes: ['pulse'],
      role: 'viewer',
    });

    // Simulate 60 views (cap is 50)
    for (let i = 0; i < 60; i++) {
      await recordShareAccess(env, token, { ip: `10.0.0.${i}`, userAgent: `UA-${i}` });
    }

    const logKey = SHARE_KV_KEYS.accessLog(token);
    const log = await env.KV_ANALYTICS.get(logKey, 'json');
    expect(log.length).toBeLessThanOrEqual(50);

    // Access count should be 60 (not capped)
    const share = await getShare(env, token);
    expect(share.accessCount).toBe(60);
  });
});

// ══════════════════════════════════════════════════════════════════════
// SCENARIO 7: Edge Cases & Error Handling
// ══════════════════════════════════════════════════════════════════════

describe('Share E2E Flow — Edge Cases', () => {

  it('expired share returns null from getShare', async () => {
    const env = createEnv();

    const { token } = await createShare(env, {
      owner: 'alice@example.com',
      siteId: 'user:alice@example.com',
      siteDomain: 'example.com',
      scopes: ['pulse'],
      role: 'viewer',
      expirySec: 1, // 1 second TTL
    });

    // Manually set expiry in the past
    const raw = await env.KV_ANALYTICS.get(SHARE_KV_KEYS.token(token), 'json');
    raw.expiresAt = Date.now() - 1000;
    await env.KV_ANALYTICS.put(SHARE_KV_KEYS.token(token), JSON.stringify(raw));

    const share = await getShare(env, token);
    expect(share).toBeNull();
  });

  it('revoking another user\'s share is denied', async () => {
    const env = createEnv();

    const { token } = await createShare(env, {
      owner: 'alice@example.com',
      siteId: 'user:alice@example.com',
      siteDomain: 'example.com',
      scopes: ['pulse'],
      role: 'viewer',
    });

    // Bob tries to revoke Alice's share
    const revoked = await revokeShare(env, token, 'bob@example.com');
    expect(revoked).toBe(false);

    // Share is still accessible
    const share = await getShare(env, token);
    expect(share).toBeTruthy();
  });

  it('invalid token format is rejected by getShare', async () => {
    const env = createEnv();

    // Missing prefix
    expect(await getShare(env, 'abc123')).toBeNull();
    // Null
    expect(await getShare(env, null)).toBeNull();
    // Empty
    expect(await getShare(env, '')).toBeNull();
  });

  it('empty scopes are rejected during validation', () => {
    const result = validateShareInput(
      { scopes: [], role: 'viewer' },
      'growth',
      0
    );
    expect(result.valid).toBe(false);
    expect(result.error).toContain('At least one scope');
  });

  it('invalid scope is rejected', () => {
    const result = validateShareInput(
      { scopes: ['nonexistent'], role: 'viewer' },
      'pro',
      0
    );
    expect(result.valid).toBe(false);
    expect(result.error).toContain('Invalid scope');
  });

  it('label length is enforced', () => {
    const longLabel = 'a'.repeat(101);
    const result = validateShareInput(
      { scopes: ['pulse'], role: 'viewer', label: longLabel },
      'pro',
      0
    );
    expect(result.valid).toBe(false);
    expect(result.error).toContain('100 characters');
  });

  it('recordShareAccess is a no-op for deleted tokens', async () => {
    const env = createEnv();
    // Try to record access on a non-existent token — should not throw
    await recordShareAccess(env, 'vs_nonexistent', { ip: '1.2.3.4' });
    // No error thrown
  });

  it('listShares prunes tokens deleted by KV TTL', async () => {
    const env = createEnv();

    // Create two shares
    const { token: t1 } = await createShare(env, {
      owner: 'alice@example.com',
      siteId: 'user:alice@example.com',
      siteDomain: 'example.com',
      scopes: ['pulse'],
      role: 'viewer',
    });
    const { token: t2 } = await createShare(env, {
      owner: 'alice@example.com',
      siteId: 'user:alice@example.com',
      siteDomain: 'example.com',
      scopes: ['action'],
      role: 'viewer',
    });

    // Simulate KV TTL expiring one token by deleting it
    await env.KV_ANALYTICS.delete(SHARE_KV_KEYS.token(t1));

    // listShares should prune the expired token from the index
    const shares = await listShares(env, 'alice@example.com');
    expect(shares).toHaveLength(1);
    expect(shares[0].token).toBe(t2);

    // Owner index should be cleaned up
    const index = await env.KV_ANALYTICS.get(SHARE_KV_KEYS.byOwner('alice@example.com'), 'json');
    expect(index).toEqual([t2]);
  });

  it('CTA tracking rejects invalid JSON with 400', async () => {
    const env = createEnv();
    const req = makeRequest('/api/share-cta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'not-json',
    });
    const resp = await handleShareCTATracking(req, env, mockCtx);
    expect(resp.status).toBe(400); // explicit rejection of malformed body
  });
});

// ══════════════════════════════════════════════════════════════════════
// SCENARIO 8: Role Permission Matrix
// ══════════════════════════════════════════════════════════════════════

describe('Share E2E Flow — Role Permission Matrix', () => {

  it('viewer can only view', () => {
    expect(roleAllows('viewer', 'view')).toBe(true);
    expect(roleAllows('viewer', 'mark_done')).toBe(false);
    expect(roleAllows('viewer', 'add_notes')).toBe(false);
    expect(roleAllows('viewer', 'trigger_crawl')).toBe(false);
    expect(roleAllows('viewer', 'use_ai')).toBe(false);
  });

  it('collaborator can view + mark_done + add_notes', () => {
    expect(roleAllows('collaborator', 'view')).toBe(true);
    expect(roleAllows('collaborator', 'mark_done')).toBe(true);
    expect(roleAllows('collaborator', 'add_notes')).toBe(true);
    expect(roleAllows('collaborator', 'trigger_crawl')).toBe(false);
    expect(roleAllows('collaborator', 'use_ai')).toBe(false);
  });

  it('contributor has full access', () => {
    expect(roleAllows('contributor', 'view')).toBe(true);
    expect(roleAllows('contributor', 'mark_done')).toBe(true);
    expect(roleAllows('contributor', 'add_notes')).toBe(true);
    expect(roleAllows('contributor', 'trigger_crawl')).toBe(true);
    expect(roleAllows('contributor', 'use_ai')).toBe(true);
  });

  it('unknown role has no permissions', () => {
    expect(roleAllows('admin', 'view')).toBe(false);
    expect(roleAllows('', 'view')).toBe(false);
  });
});
