/**
 * Tests — Platform Event Bus
 *
 * Tests unified event emission, KV persistence, PQL accumulation,
 * identity resolution, and event journal.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  emitPlatformEvent,
  linkIdentity,
  resolveShopToEmail,
  resolveEmailToShops,
  getLeadProfile,
  getEventJournal,
  classifyPQL,
  detectSourceNode,
  PLATFORM_EVENTS,
  PQL_THRESHOLDS,
  NODE_REGISTRY,
} from '../../src/platform/event-bus.mjs';

// ── Mock KV ──────────────────────────────────────────────────────────────

function createMockKV() {
  const store = {};
  const metadata = {};
  return {
    get: vi.fn(async (key, type) => {
      const val = store[key];
      if (!val) return null;
      return type === 'json' ? JSON.parse(val) : val;
    }),
    put: vi.fn(async (key, val, opts) => {
      store[key] = typeof val === 'string' ? val : JSON.stringify(val);
      if (opts?.metadata) metadata[key] = opts.metadata;
    }),
    list: vi.fn(async ({ prefix } = {}) => {
      const keys = Object.keys(store)
        .filter(k => !prefix || k.startsWith(prefix))
        .sort()
        .map(name => ({ name, metadata: metadata[name] || null }));
      return { keys };
    }),
    _store: store,
    _metadata: metadata,
  };
}

function createEnv(overrides = {}) {
  return {
    KV_ANALYTICS: createMockKV(),
    ...overrides,
  };
}

function createMockDB() {
  const calls = [];
  return {
    _calls: calls,
    prepare(sql) {
      return {
        bind(...params) {
          return {
            async run() {
              calls.push({ sql, params, method: 'run' });
              return { success: true };
            },
            async first() {
              calls.push({ sql, params, method: 'first' });
              if (sql.includes('telemetry_tenants')) {
                return { tenant_id: params[0] };
              }
              return null;
            },
            async all() {
              calls.push({ sql, params, method: 'all' });
              return { results: [] };
            },
          };
        },
      };
    },
  };
}

// ═══════════════════════════════════════════════════════════════════════
// classifyPQL
// ═══════════════════════════════════════════════════════════════════════

describe('classifyPQL', () => {
  it('cold for score 0', () => expect(classifyPQL(0)).toBe('cold'));
  it('cold for score 19', () => expect(classifyPQL(19)).toBe('cold'));
  it('warm for score 20', () => expect(classifyPQL(20)).toBe('warm'));
  it('warm for score 49', () => expect(classifyPQL(49)).toBe('warm'));
  it('hot for score 50', () => expect(classifyPQL(50)).toBe('hot'));
  it('hot for score 79', () => expect(classifyPQL(79)).toBe('hot'));
  it('pql for score 80', () => expect(classifyPQL(80)).toBe('pql'));
  it('pql for score 200', () => expect(classifyPQL(200)).toBe('pql'));
});

// ═══════════════════════════════════════════════════════════════════════
// detectSourceNode
// ═══════════════════════════════════════════════════════════════════════

describe('detectSourceNode', () => {
  it('detects shopify-app from X-Shop-Plan', () => {
    const req = new Request('https://x.com/api', {
      headers: { 'X-Shop-Plan': 'growth', 'X-Shop-Domain': 'store.myshopify.com' },
    });
    const result = detectSourceNode(req);
    expect(result.node).toBe('shopify-app');
    expect(result.shop).toBe('store.myshopify.com');
    expect(result.planId).toBe('growth');
  });

  it('detects internal worker from cf-worker', () => {
    const req = new Request('https://x.com/api', {
      headers: { 'cf-worker': 'visibility-analytics' },
    });
    expect(detectSourceNode(req).node).toBe('visibility-analytics');
  });

  it('defaults to visibility-cockpit for browser requests', () => {
    const req = new Request('https://x.com/api');
    expect(detectSourceNode(req).node).toBe('visibility-cockpit');
  });
});

// ═══════════════════════════════════════════════════════════════════════
// emitPlatformEvent
// ═══════════════════════════════════════════════════════════════════════

describe('emitPlatformEvent', () => {
  it('persists event to KV and returns eventId', async () => {
    const env = createEnv();
    const result = await emitPlatformEvent(env, PLATFORM_EVENTS.USER_SIGNUP, {
      source: 'test',
    }, { email: 'user@test.com', node: 'visibility-cockpit' });

    expect(result.eventId).toBeTruthy();
    expect(result.persisted).toBe(true);
    expect(result.forwarded).toBe(false); // no MARKETING binding

    // Check KV was written
    expect(env.KV_ANALYTICS.put).toHaveBeenCalled();
  });

  it('forwards to MARKETING when binding exists', async () => {
    const mockMarketing = {
      fetch: vi.fn(async () => new Response('ok', { status: 200 })),
    };
    const env = createEnv({ MARKETING: mockMarketing, TELEMETRY_RETRY_DELAYS_MS: '0,0,0' });

    const result = await emitPlatformEvent(env, PLATFORM_EVENTS.USER_SIGNUP, {}, {
      email: 'u@test.com',
    });

    expect(result.forwarded).toBe(true);
    expect(mockMarketing.fetch).toHaveBeenCalledTimes(1);
    const callReq = mockMarketing.fetch.mock.calls[0][0];
    expect(callReq.url).toBe('https://internal/events');
    const body = await callReq.json();
    expect(body.event).toBe('user.signup');
    expect(body.publicEvent).toBe('partner.account.created');
    expect(body.source).toBe('visibility-analytics');
    expect(body.data._publicEventName).toBe('partner.account.created');
    // Marketing envelope has { event, source, timestamp, data } — no version at top level
    expect(body.data).toBeDefined();
  });

  it('forwards governance decision id and token to MARKETING', async () => {
    const mockMarketing = {
      fetch: vi.fn(async () => new Response('ok', { status: 200 })),
    };
    const env = createEnv({ MARKETING: mockMarketing, TELEMETRY_RETRY_DELAYS_MS: '0,0,0' });

    await emitPlatformEvent(
      env,
      PLATFORM_EVENTS.OUTBOUND_PROSPECT_ENRICHED,
      {
        authorityContract: { decisionId: 'dec-forward-1' },
        authorityDecision: { signedDecisionToken: 'token-abc' },
      },
      { tenantId: 'tenant-a', node: 'visibility-analytics' }
    );

    const req = mockMarketing.fetch.mock.calls[0][0];
    const body = await req.json();
    expect(body.data._authorityDecisionId).toBe('dec-forward-1');
    expect(body.data._authorityDecisionToken).toBe('token-abc');
  });

  it('handles MARKETING binding failure gracefully', async () => {
    const mockMarketing = {
      fetch: vi.fn(async () => { throw new Error('Service down'); }),
    };
    const env = createEnv({ MARKETING: mockMarketing, TELEMETRY_RETRY_DELAYS_MS: '0,0,0' });

    const result = await emitPlatformEvent(env, PLATFORM_EVENTS.USER_SIGNUP, {}, {});
    expect(result.forwarded).toBe(false);
    expect(result.persisted).toBe(true);
  });

  it('retries failed marketing forwards and writes the final envelope to DLQ', async () => {
    const mockMarketing = {
      fetch: vi.fn(async () => new Response('fail', { status: 500 })),
    };
    const env = createEnv({ MARKETING: mockMarketing, TELEMETRY_RETRY_DELAYS_MS: '0,0,0' });

    const result = await emitPlatformEvent(env, PLATFORM_EVENTS.USER_SIGNUP, {}, {
      email: 'retry@test.com',
    });

    expect(result.forwarded).toBe(false);
    expect(result.persisted).toBe(true);
    expect(mockMarketing.fetch).toHaveBeenCalledTimes(4);

    const dlqWrites = env.KV_ANALYTICS.put.mock.calls.filter(([key]) =>
      String(key).startsWith('dlq:marketing:')
    );
    expect(dlqWrites).toHaveLength(1);

    const [, dlqEnvelope] = dlqWrites[0];
    const parsed = JSON.parse(dlqEnvelope);
    expect(parsed.event).toBe('user.signup');
    expect(parsed.source).toBe('visibility-analytics');
    expect(parsed.data._platformEventId).toBeTruthy();
  });

  it('survives with no KV_ANALYTICS', async () => {
    const result = await emitPlatformEvent({}, PLATFORM_EVENTS.USER_SIGNUP, {}, {});
    expect(result.eventId).toBeTruthy();
    expect(result.persisted).toBe(false);
    expect(result.forwarded).toBe(false);
  });

  it('archives CoreEvent rows to D1 when DB is bound', async () => {
    const db = createMockDB();
    const env = createEnv({ DB: db });
    const result = await emitPlatformEvent(
      env,
      PLATFORM_EVENTS.OUTBOUND_EMAIL_SENT,
      { campaignId: 'cmp_1', email: 'lead@example.com' },
      { tenantId: 'tenant-a', node: 'visibility-analytics' }
    );

    expect(result.persisted).toBe(true);
    const insertCall = db._calls.find((call) => call.sql.includes('INSERT OR REPLACE INTO events'));
    expect(insertCall).toBeTruthy();
    expect(insertCall.params[2]).toBe('tenant-a');
    expect(insertCall.params[7]).toBe('outbound.email_sent');
    expect(insertCall.params[8]).toBe('email');
  });

  it('includes PLG stage and PQL delta in event', async () => {
    const mockMarketing = {
      fetch: vi.fn(async (req) => new Response('ok', { status: 200 })),
    };
    const env = createEnv({ MARKETING: mockMarketing });

    await emitPlatformEvent(env, PLATFORM_EVENTS.SHARE_CTA_CLICKED, {}, {});

    const callReq = mockMarketing.fetch.mock.calls[0][0];
    const body = await callReq.json();
    // PLG/PQL data is now nested in data._ fields (marketing envelope compat)
    expect(body.data._plgStage).toBe('intent');
    expect(body.data._pqlDelta).toBe(25);
    // Source must always be 'visibility-analytics' for marketing worker
    expect(body.source).toBe('visibility-analytics');
    // cf-worker header must also be 'visibility-analytics'
    expect(callReq.headers.get('cf-worker')).toBe('visibility-analytics');
  });

  it('links identity when both email and shop provided', async () => {
    const env = createEnv();
    await emitPlatformEvent(env, PLATFORM_EVENTS.USER_APP_INSTALLED, {}, {
      email: 'merchant@shop.com',
      shop: 'cool-store.myshopify.com',
      node: 'shopify-app',
    });

    // Should have written identity:shop:* and identity:email:* keys
    const putCalls = env.KV_ANALYTICS.put.mock.calls.map(c => c[0]);
    expect(putCalls.some(k => k.startsWith('identity:shop:'))).toBe(true);
    expect(putCalls.some(k => k.startsWith('identity:email:'))).toBe(true);
  });

  it('records decision provenance and authority hash in event journal metadata', async () => {
    const env = createEnv();
    await emitPlatformEvent(
      env,
      PLATFORM_EVENTS.OUTBOUND_PROSPECT_ENRICHED,
      {
        authorityContract: {
          decisionId: 'dec-provenance-1',
        },
      },
      { node: 'visibility-analytics', tenantId: 'tenant-a' }
    );

    const journal = await getEventJournal(env, { tenantId: 'tenant-a' });
    expect(journal.events.length).toBe(1);
    expect(journal.events[0].decisionId).toBe('dec-provenance-1');
    expect(journal.events[0].authorityHash).toBeTruthy();
    expect(journal.events[0].actionType).toBe('outbound.prospect_enriched');
  });

  it('suppresses duplicate emits by tenant + decisionId + actionType', async () => {
    const env = createEnv();

    const identity = { node: 'visibility-analytics', tenantId: 'tenant-a' };
    const payload = {
      authorityContract: { decisionId: 'dec-dup-1' },
      actionType: 'outbound_emit',
    };

    const first = await emitPlatformEvent(
      env,
      PLATFORM_EVENTS.OUTBOUND_PROSPECT_ENRICHED,
      payload,
      identity
    );
    const second = await emitPlatformEvent(
      env,
      PLATFORM_EVENTS.OUTBOUND_PROSPECT_ENRICHED,
      payload,
      identity
    );

    expect(first.persisted).toBe(true);
    expect(second.duplicateSuppressed).toBe(true);

    const journal = await getEventJournal(env, { tenantId: 'tenant-a' });
    expect(journal.events.length).toBe(1);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Identity Resolution
// ═══════════════════════════════════════════════════════════════════════

describe('linkIdentity + resolve', () => {
  it('links shop → email and resolves both ways', async () => {
    const env = createEnv();

    await linkIdentity(env, 'admin@store.com', 'my-store.myshopify.com', 'shopify-app');

    // Shop → email
    const email = await resolveShopToEmail(env, 'my-store.myshopify.com');
    expect(email).toBe('admin@store.com');

    // Email → shops
    const shops = await resolveEmailToShops(env, 'admin@store.com');
    expect(shops).toContain('my-store.myshopify.com');
  });

  it('handles multiple shops per email', async () => {
    const env = createEnv();

    await linkIdentity(env, 'admin@multi.com', 'store-a.myshopify.com', 'test');
    await linkIdentity(env, 'admin@multi.com', 'store-b.myshopify.com', 'test');

    const shops = await resolveEmailToShops(env, 'admin@multi.com');
    expect(shops).toContain('store-a.myshopify.com');
    expect(shops).toContain('store-b.myshopify.com');
  });

  it('returns null for unlinked shop', async () => {
    const env = createEnv();
    const result = await resolveShopToEmail(env, 'unknown.myshopify.com');
    expect(result).toBeNull();
  });

  it('returns empty array for unlinked email', async () => {
    const env = createEnv();
    const result = await resolveEmailToShops(env, 'nobody@test.com');
    expect(result).toEqual([]);
  });

  it('handles missing KV gracefully', async () => {
    const email = await resolveShopToEmail({}, 'any.shop');
    expect(email).toBeNull();
    const shops = await resolveEmailToShops({}, 'any@email');
    expect(shops).toEqual([]);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Lead Profile + PQL Accumulation
// ═══════════════════════════════════════════════════════════════════════

describe('getLeadProfile', () => {
  it('returns new profile for unknown identity', async () => {
    const env = createEnv();
    const profile = await getLeadProfile(env, { email: 'new@test.com' });
    expect(profile).not.toBeNull();
    expect(profile.pqlScore).toBe(0);
    expect(profile.pqlSegment).toBe('cold');
    expect(profile.email).toBe('new@test.com');
  });

  it('accumulates PQL score across events', async () => {
    const env = createEnv();
    const identity = { email: 'buyer@test.com', node: 'visibility-cockpit' };

    // Signup (+10)
    await emitPlatformEvent(env, PLATFORM_EVENTS.USER_SIGNUP, {}, identity);
    let profile = await getLeadProfile(env, identity);
    expect(profile.pqlScore).toBe(10);
    expect(profile.pqlSegment).toBe('cold');

    // First analysis (+20)
    await emitPlatformEvent(env, PLATFORM_EVENTS.FIRST_ANALYSIS_RUN, {}, identity);
    profile = await getLeadProfile(env, identity);
    expect(profile.pqlScore).toBe(30);
    expect(profile.pqlSegment).toBe('warm');

    // AI chat used (+10)
    await emitPlatformEvent(env, PLATFORM_EVENTS.AI_CHAT_USED, {}, identity);
    profile = await getLeadProfile(env, identity);
    expect(profile.pqlScore).toBe(40);

    // Share CTA clicked (+25)
    await emitPlatformEvent(env, PLATFORM_EVENTS.SHARE_CTA_CLICKED, {}, identity);
    profile = await getLeadProfile(env, identity);
    expect(profile.pqlScore).toBe(65);
    expect(profile.pqlSegment).toBe('hot');
  });

  it('tracks PLG stages reached', async () => {
    const env = createEnv();
    const identity = { email: 'funnel@test.com' };

    await emitPlatformEvent(env, PLATFORM_EVENTS.USER_SIGNUP, {}, identity);
    await emitPlatformEvent(env, PLATFORM_EVENTS.FIRST_ANALYSIS_RUN, {}, identity);
    await emitPlatformEvent(env, PLATFORM_EVENTS.AI_CHAT_USED, {}, identity);

    const profile = await getLeadProfile(env, identity);
    expect(profile.plgStages).toHaveProperty('acquisition');
    expect(profile.plgStages).toHaveProperty('activation');
    expect(profile.plgStages).toHaveProperty('engagement');
  });

  it('PQL score floors at 0 on churn events', async () => {
    const env = createEnv();
    const identity = { email: 'churn@test.com' };

    await emitPlatformEvent(env, PLATFORM_EVENTS.USER_SIGNUP, {}, identity); // +10
    await emitPlatformEvent(env, PLATFORM_EVENTS.USER_CHURNED, {}, identity); // -50

    const profile = await getLeadProfile(env, identity);
    expect(profile.pqlScore).toBe(0); // floored, not -40
  });

  it('returns null with no KV', async () => {
    const profile = await getLeadProfile({}, { email: 'x@test.com' });
    expect(profile).toBeNull();
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Event Journal
// ═══════════════════════════════════════════════════════════════════════

describe('getEventJournal', () => {
  it('returns events from the recent stream', async () => {
    const env = createEnv();

    await emitPlatformEvent(env, PLATFORM_EVENTS.USER_SIGNUP, {}, { email: 'a@t.com', node: 'cockpit' });
    await emitPlatformEvent(env, PLATFORM_EVENTS.USER_APP_INSTALLED, {}, { shop: 'x.myshopify.com', node: 'shopify-app' });

    const journal = await getEventJournal(env);
    expect(journal.events.length).toBe(2);
    expect(journal.events[0].event).toBe('user.signup');
    expect(journal.events[1].event).toBe('user.app_installed');
  });

  it('supports cursor-based pagination', async () => {
    const env = createEnv();

    await emitPlatformEvent(env, PLATFORM_EVENTS.USER_SIGNUP, {}, { email: 'a@t.com' });
    await emitPlatformEvent(env, PLATFORM_EVENTS.AI_CHAT_USED, {}, { email: 'a@t.com' });
    await emitPlatformEvent(env, PLATFORM_EVENTS.CONTENT_AUDIT_RUN, {}, { email: 'a@t.com' });

    const page1 = await getEventJournal(env, { limit: 2 });
    expect(page1.events.length).toBe(2);
    expect(page1.cursor).toBeTruthy();

    const page2 = await getEventJournal(env, { limit: 10, afterId: page1.cursor });
    expect(page2.events.length).toBe(1);
    expect(page2.events[0].event).toBe('content.audit_run');
  });

  it('supports source filtering', async () => {
    const env = createEnv();

    await emitPlatformEvent(env, PLATFORM_EVENTS.USER_SIGNUP, {}, { node: 'visibility-cockpit' });
    await emitPlatformEvent(env, PLATFORM_EVENTS.USER_APP_INSTALLED, {}, { node: 'shopify-app' });

    const filtered = await getEventJournal(env, { source: 'shopify-app' });
    expect(filtered.events.length).toBe(1);
    expect(filtered.events[0].source).toBe('shopify-app');
  });

  it('supports decisionId filtering', async () => {
    const env = createEnv();

    await emitPlatformEvent(
      env,
      PLATFORM_EVENTS.OUTBOUND_PROSPECT_ENRICHED,
      { authorityContract: { decisionId: 'dec-a' } },
      { tenantId: 'tenant-a' }
    );
    await emitPlatformEvent(
      env,
      PLATFORM_EVENTS.OUTBOUND_PROSPECT_ENRICHED,
      { authorityContract: { decisionId: 'dec-b' } },
      { tenantId: 'tenant-a' }
    );

    const filtered = await getEventJournal(env, {
      tenantId: 'tenant-a',
      decisionId: 'dec-b',
    });

    expect(filtered.events.length).toBe(1);
    expect(filtered.events[0].decisionId).toBe('dec-b');
  });

  it('returns empty for no events', async () => {
    const env = createEnv();
    const journal = await getEventJournal(env);
    expect(journal.events).toEqual([]);
    expect(journal.cursor).toBeNull();
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Constants Shape
// ═══════════════════════════════════════════════════════════════════════

describe('PLATFORM_EVENTS', () => {
  it('has all lifecycle stages', () => {
    expect(PLATFORM_EVENTS.USER_SIGNUP).toBe('user.signup');
    expect(PLATFORM_EVENTS.USER_CONVERTED).toBe('user.converted');
    expect(PLATFORM_EVENTS.USER_CHURNED).toBe('user.churned');
    expect(PLATFORM_EVENTS.APP_UNINSTALLED).toBe('user.app_uninstalled');
    expect(PLATFORM_EVENTS.AI_CHAT_USED).toBe('ai.chat_used');
  });
});

describe('NODE_REGISTRY', () => {
  it('has all core nodes', () => {
    expect(NODE_REGISTRY).toHaveProperty('shopify-app');
    expect(NODE_REGISTRY).toHaveProperty('visibility-cockpit');
    expect(NODE_REGISTRY).toHaveProperty('visibility-analytics');
    expect(NODE_REGISTRY).toHaveProperty('visibility-marketing');
    expect(NODE_REGISTRY).toHaveProperty('skrip');
    expect(NODE_REGISTRY).toHaveProperty('matrikz');
  });

  it('shopify-app uses shop identity', () => {
    expect(NODE_REGISTRY['shopify-app'].identityField).toBe('shop');
  });

  it('cockpit uses email identity', () => {
    expect(NODE_REGISTRY['visibility-cockpit'].identityField).toBe('email');
  });
});
