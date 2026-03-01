/**
 * Tests — Tier Gate Middleware
 *
 * Unit tests for feature and tier gating middleware.
 * Tests pure logic functions + middleware behavior with mocked Hono context.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  tierRank,
  tierHasFeature,
  meetsMinimumTier,
  resolveEffectiveTier,
  TIER_ORDER,
} from '../../src/workers/tier-gate.mjs';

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
