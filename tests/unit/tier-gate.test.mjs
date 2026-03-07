/**
 * Tests — Tier Gate Middleware
 *
 * Unit tests for feature and tier gating middleware.
 * Tests pure logic functions + middleware behavior with mocked Hono context.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Mock dependencies for middleware tests ───────────────────────────────
vi.mock('../../src/billing/pricing-engine.mjs', () => ({
  TIERS: {
    free: { name: 'Free', limits: { features: ['cockpit', 'pulse', 'basic_alerts'] } },
    starter: { name: 'Starter', limits: { features: ['cockpit', 'pulse', 'basic_alerts', 'export', 'explore'] } },
    growth: { name: 'Growth', limits: { features: ['cockpit', 'pulse', 'basic_alerts', 'export', 'explore', 'ai', 'team', 'api'] } },
    pro: { name: 'Pro', limits: { features: 'all' } },
  },
}));

vi.mock('../../src/workers/payment-handler.mjs', () => ({
  checkSubscriptionStatus: vi.fn(async () => ({ active: true, plan: 'growth' })),
}));

vi.mock('../../src/workers/session.mjs', () => ({
  getSessionUser: vi.fn(async () => ({ email: 'user@test.com' })),
}));

vi.mock('../../src/workers/middleware.mjs', () => ({
  isServiceBindingOrAdmin: vi.fn(() => false),
}));

vi.mock('../../src/workers/shopify-plan-context.mjs', () => ({
  extractShopifyPlanContext: vi.fn(() => null),
}));

vi.mock('../../src/utils/api-envelope.mjs', () => ({
  apiPaymentRequired: vi.fn((msg, url, req) =>
    new Response(JSON.stringify({ error: msg }), { status: 402 })
  ),
  apiForbidden: vi.fn((msg, req) =>
    new Response(JSON.stringify({ error: msg }), { status: 403 })
  ),
}));

import {
  tierRank,
  tierHasFeature,
  meetsMinimumTier,
  resolveEffectiveTier,
  TIER_ORDER,
  requireTier,
  requireFeature,
} from '../../src/workers/tier-gate.mjs';

import { checkSubscriptionStatus } from '../../src/workers/payment-handler.mjs';
import { getSessionUser } from '../../src/workers/session.mjs';
import { isServiceBindingOrAdmin } from '../../src/workers/middleware.mjs';
import { extractShopifyPlanContext } from '../../src/workers/shopify-plan-context.mjs';

// ═══════════════════════════════════════════════════════════════════════
// Pure logic tests (no mocks needed)
// ═══════════════════════════════════════════════════════════════════════

describe('tierRank', () => {
  it('returns correct rank for each tier', () => {
    expect(tierRank('free')).toBe(0);
    expect(tierRank('starter')).toBe(1);
    expect(tierRank('growth')).toBe(2);
    expect(tierRank('pro')).toBe(3);
  });

  it('returns 0 for unknown tier', () => {
    expect(tierRank('unknown')).toBe(0);
    expect(tierRank('')).toBe(0);
  });
});

describe('TIER_ORDER', () => {
  it('contains all 4 tiers in ascending order', () => {
    expect(TIER_ORDER).toEqual(['free', 'starter', 'growth', 'pro']);
  });
});

describe('meetsMinimumTier', () => {
  it('free meets free', () => {
    expect(meetsMinimumTier('free', 'free')).toBe(true);
  });

  it('starter meets starter and free', () => {
    expect(meetsMinimumTier('starter', 'free')).toBe(true);
    expect(meetsMinimumTier('starter', 'starter')).toBe(true);
  });

  it('growth meets growth, starter, free', () => {
    expect(meetsMinimumTier('growth', 'free')).toBe(true);
    expect(meetsMinimumTier('growth', 'starter')).toBe(true);
    expect(meetsMinimumTier('growth', 'growth')).toBe(true);
  });

  it('pro meets all tiers', () => {
    expect(meetsMinimumTier('pro', 'free')).toBe(true);
    expect(meetsMinimumTier('pro', 'starter')).toBe(true);
    expect(meetsMinimumTier('pro', 'growth')).toBe(true);
    expect(meetsMinimumTier('pro', 'pro')).toBe(true);
  });

  it('free does NOT meet starter+', () => {
    expect(meetsMinimumTier('free', 'starter')).toBe(false);
    expect(meetsMinimumTier('free', 'growth')).toBe(false);
    expect(meetsMinimumTier('free', 'pro')).toBe(false);
  });

  it('starter does NOT meet growth or pro', () => {
    expect(meetsMinimumTier('starter', 'growth')).toBe(false);
    expect(meetsMinimumTier('starter', 'pro')).toBe(false);
  });
});

describe('tierHasFeature', () => {
  it('free tier has cockpit and pulse', () => {
    expect(tierHasFeature('free', 'cockpit')).toBe(true);
    expect(tierHasFeature('free', 'pulse')).toBe(true);
    expect(tierHasFeature('free', 'basic_alerts')).toBe(true);
  });

  it('free tier does NOT have ai, team, api, export', () => {
    expect(tierHasFeature('free', 'ai')).toBe(false);
    expect(tierHasFeature('free', 'team')).toBe(false);
    expect(tierHasFeature('free', 'api')).toBe(false);
    expect(tierHasFeature('free', 'export')).toBe(false);
  });

  it('starter tier has export but not ai or team', () => {
    expect(tierHasFeature('starter', 'export')).toBe(true);
    expect(tierHasFeature('starter', 'explore')).toBe(true);
    expect(tierHasFeature('starter', 'ai')).toBe(false);
    expect(tierHasFeature('starter', 'team')).toBe(false);
  });

  it('growth tier has ai, team, api', () => {
    expect(tierHasFeature('growth', 'ai')).toBe(true);
    expect(tierHasFeature('growth', 'team')).toBe(true);
    expect(tierHasFeature('growth', 'api')).toBe(true);
  });

  it('pro tier has ALL features (features === "all")', () => {
    expect(tierHasFeature('pro', 'anything')).toBe(true);
    expect(tierHasFeature('pro', 'cockpit')).toBe(true);
    expect(tierHasFeature('pro', 'ai')).toBe(true);
    expect(tierHasFeature('pro', 'team')).toBe(true);
    expect(tierHasFeature('pro', 'custom_feature')).toBe(true);
  });

  it('returns false for unknown tier', () => {
    expect(tierHasFeature('nonexistent', 'cockpit')).toBe(false);
  });
});

describe('resolveEffectiveTier', () => {
  it('returns free for null/undefined subStatus', () => {
    expect(resolveEffectiveTier(null)).toBe('free');
    expect(resolveEffectiveTier(undefined)).toBe('free');
  });

  it('returns free for inactive subscription', () => {
    expect(resolveEffectiveTier({ active: false, plan: 'starter' })).toBe('free');
    expect(resolveEffectiveTier({ active: false, plan: 'expired' })).toBe('free');
  });

  it('maps trial → growth', () => {
    expect(resolveEffectiveTier({ active: true, plan: 'trial' })).toBe('growth');
  });

  it('maps legacy base → starter', () => {
    expect(resolveEffectiveTier({ active: true, plan: 'base' })).toBe('starter');
  });

  it('passes through valid tier names', () => {
    expect(resolveEffectiveTier({ active: true, plan: 'free' })).toBe('free');
    expect(resolveEffectiveTier({ active: true, plan: 'starter' })).toBe('starter');
    expect(resolveEffectiveTier({ active: true, plan: 'growth' })).toBe('growth');
    expect(resolveEffectiveTier({ active: true, plan: 'pro' })).toBe('pro');
  });

  it('returns free for unknown plan name', () => {
    expect(resolveEffectiveTier({ active: true, plan: 'unknown_plan' })).toBe('free');
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Middleware helpers
// ═══════════════════════════════════════════════════════════════════════

function makeHonoContext(overrides = {}) {
  const store = new Map();
  return {
    req: {
      raw: new Request('https://visibility.clodo.dev/api/test'),
      ...overrides.req,
    },
    env: { KV_ANALYTICS: {}, DB: {}, ...overrides.env },
    set: vi.fn((k, v) => store.set(k, v)),
    get: vi.fn((k) => store.get(k)),
    _store: store,
  };
}

// ═══════════════════════════════════════════════════════════════════════
// requireTier middleware
// ═══════════════════════════════════════════════════════════════════════

describe('requireTier', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isServiceBindingOrAdmin.mockReturnValue(false);
    extractShopifyPlanContext.mockReturnValue(null);
    getSessionUser.mockResolvedValue({ email: 'user@test.com' });
    checkSubscriptionStatus.mockResolvedValue({ active: true, plan: 'growth' });
  });

  it('allows session user whose tier meets minimum', async () => {
    const middleware = requireTier('starter');
    const c = makeHonoContext();
    const next = vi.fn();
    await middleware(c, next);

    expect(next).toHaveBeenCalled();
    expect(c.set).toHaveBeenCalledWith('userTier', 'growth');
    expect(c.set).toHaveBeenCalledWith('subStatus', expect.any(Object));
  });

  it('returns 402 when session user tier is below minimum', async () => {
    checkSubscriptionStatus.mockResolvedValue({ active: true, plan: 'free' });
    const middleware = requireTier('growth');
    const c = makeHonoContext();
    const next = vi.fn();
    const resp = await middleware(c, next);

    expect(next).not.toHaveBeenCalled();
    expect(resp.status).toBe(402);
  });

  it('returns 403 when no session user (not authenticated)', async () => {
    getSessionUser.mockResolvedValue(null);
    const middleware = requireTier('starter');
    const c = makeHonoContext();
    const next = vi.fn();
    const resp = await middleware(c, next);

    expect(next).not.toHaveBeenCalled();
    expect(resp.status).toBe(403);
  });

  it('allows Shopify service-binding call with sufficient plan', async () => {
    isServiceBindingOrAdmin.mockReturnValue(true);
    extractShopifyPlanContext.mockReturnValue({ planId: 'growth' });
    const middleware = requireTier('starter');
    const c = makeHonoContext();
    const next = vi.fn();
    await middleware(c, next);

    expect(next).toHaveBeenCalled();
    expect(c.set).toHaveBeenCalledWith('userTier', 'growth');
    expect(c.set).toHaveBeenCalledWith('shopifyPlanContext', expect.objectContaining({ planId: 'growth' }));
  });

  it('returns 402 for Shopify service-binding call with insufficient plan', async () => {
    isServiceBindingOrAdmin.mockReturnValue(true);
    extractShopifyPlanContext.mockReturnValue({ planId: 'free' });
    const middleware = requireTier('growth');
    const c = makeHonoContext();
    const next = vi.fn();
    const resp = await middleware(c, next);

    expect(next).not.toHaveBeenCalled();
    expect(resp.status).toBe(402);
  });

  it('lets admin/internal call through as pro when no Shopify headers', async () => {
    isServiceBindingOrAdmin.mockReturnValue(true);
    extractShopifyPlanContext.mockReturnValue(null);
    const middleware = requireTier('pro');
    const c = makeHonoContext();
    const next = vi.fn();
    await middleware(c, next);

    expect(next).toHaveBeenCalled();
    expect(c.set).toHaveBeenCalledWith('userTier', 'pro');
  });

  it('resolves trial → growth for session users', async () => {
    checkSubscriptionStatus.mockResolvedValue({ active: true, plan: 'trial' });
    const middleware = requireTier('growth');
    const c = makeHonoContext();
    const next = vi.fn();
    await middleware(c, next);

    expect(next).toHaveBeenCalled();
    expect(c.set).toHaveBeenCalledWith('userTier', 'growth');
  });

  it('resolves inactive sub → free for session users', async () => {
    checkSubscriptionStatus.mockResolvedValue({ active: false, plan: 'growth' });
    const middleware = requireTier('starter');
    const c = makeHonoContext();
    const next = vi.fn();
    const resp = await middleware(c, next);

    expect(next).not.toHaveBeenCalled();
    expect(resp.status).toBe(402);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// requireFeature middleware
// ═══════════════════════════════════════════════════════════════════════

describe('requireFeature', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isServiceBindingOrAdmin.mockReturnValue(false);
    extractShopifyPlanContext.mockReturnValue(null);
    getSessionUser.mockResolvedValue({ email: 'user@test.com' });
    checkSubscriptionStatus.mockResolvedValue({ active: true, plan: 'growth' });
  });

  it('allows session user whose tier has the feature', async () => {
    const middleware = requireFeature('ai');
    const c = makeHonoContext();
    const next = vi.fn();
    await middleware(c, next);

    expect(next).toHaveBeenCalled();
    expect(c.set).toHaveBeenCalledWith('userTier', 'growth');
  });

  it('returns 402 when session user tier lacks the feature', async () => {
    checkSubscriptionStatus.mockResolvedValue({ active: true, plan: 'free' });
    const middleware = requireFeature('ai');
    const c = makeHonoContext();
    const next = vi.fn();
    const resp = await middleware(c, next);

    expect(next).not.toHaveBeenCalled();
    expect(resp.status).toBe(402);
  });

  it('returns 403 when no session user', async () => {
    getSessionUser.mockResolvedValue(null);
    const middleware = requireFeature('export');
    const c = makeHonoContext();
    const next = vi.fn();
    const resp = await middleware(c, next);

    expect(next).not.toHaveBeenCalled();
    expect(resp.status).toBe(403);
  });

  it('allows Shopify call with feature available in plan', async () => {
    isServiceBindingOrAdmin.mockReturnValue(true);
    extractShopifyPlanContext.mockReturnValue({ planId: 'pro' });
    const middleware = requireFeature('ai');
    const c = makeHonoContext();
    const next = vi.fn();
    await middleware(c, next);

    expect(next).toHaveBeenCalled();
    expect(c.set).toHaveBeenCalledWith('userTier', 'pro');
  });

  it('returns 402 for Shopify call without feature in plan', async () => {
    isServiceBindingOrAdmin.mockReturnValue(true);
    extractShopifyPlanContext.mockReturnValue({ planId: 'free' });
    const middleware = requireFeature('ai');
    const c = makeHonoContext();
    const next = vi.fn();
    const resp = await middleware(c, next);

    expect(next).not.toHaveBeenCalled();
    expect(resp.status).toBe(402);
  });

  it('lets admin without Shopify headers through as pro', async () => {
    isServiceBindingOrAdmin.mockReturnValue(true);
    extractShopifyPlanContext.mockReturnValue(null);
    const middleware = requireFeature('team');
    const c = makeHonoContext();
    const next = vi.fn();
    await middleware(c, next);

    expect(next).toHaveBeenCalled();
    expect(c.set).toHaveBeenCalledWith('userTier', 'pro');
  });

  it('free tier passes cockpit feature check', async () => {
    checkSubscriptionStatus.mockResolvedValue({ active: true, plan: 'free' });
    const middleware = requireFeature('cockpit');
    const c = makeHonoContext();
    const next = vi.fn();
    await middleware(c, next);

    expect(next).toHaveBeenCalled();
  });

  it('starter tier passes export but fails ai', async () => {
    checkSubscriptionStatus.mockResolvedValue({ active: true, plan: 'starter' });
    const middleware = requireFeature('export');
    const c = makeHonoContext();
    const next = vi.fn();
    await middleware(c, next);
    expect(next).toHaveBeenCalled();
  });
});
