/**
 * Tests — Shopify Plan Context
 *
 * Unit tests for the Shopify plan context extraction helper.
 * Ensures correct parsing of X-Shop-Plan / X-Shop-Domain headers
 * and proper plan-based limits resolution.
 */

import { describe, it, expect } from 'vitest';
import {
  extractShopifyPlanContext,
  getShopifyPlanLimit,
  SHOPIFY_PLAN_LIMITS,
} from '../../src/workers/shopify-plan-context.mjs';

// ═══════════════════════════════════════════════════════════════════════
// extractShopifyPlanContext
// ═══════════════════════════════════════════════════════════════════════

describe('extractShopifyPlanContext', () => {
  function makeRequest(headers = {}) {
    return new Request('https://analytics.example.com/api/analytics/analyze', {
      method: 'POST',
      headers: new Headers(headers),
    });
  }

  it('returns null when no X-Shop-Plan header', () => {
    const ctx = extractShopifyPlanContext(makeRequest());
    expect(ctx).toBeNull();
  });

  it('returns null for invalid plan id', () => {
    expect(extractShopifyPlanContext(makeRequest({ 'X-Shop-Plan': 'enterprise' }))).toBeNull();
    expect(extractShopifyPlanContext(makeRequest({ 'X-Shop-Plan': '' }))).toBeNull();
    expect(extractShopifyPlanContext(makeRequest({ 'X-Shop-Plan': 'free' }))).toBeNull();
    expect(extractShopifyPlanContext(makeRequest({ 'X-Shop-Plan': 'trial' }))).toBeNull();
  });

  it('extracts starter plan with limits', () => {
    const ctx = extractShopifyPlanContext(makeRequest({ 'X-Shop-Plan': 'starter' }));
    expect(ctx).not.toBeNull();
    expect(ctx.planId).toBe('starter');
    expect(ctx.shop).toBeNull();
    expect(ctx.limits).toBe(SHOPIFY_PLAN_LIMITS.starter);
    expect(ctx.limits.crawlPages).toBe(15);
    expect(ctx.limits.analysisProducts).toBe(50);
  });

  it('extracts growth plan with limits', () => {
    const ctx = extractShopifyPlanContext(makeRequest({
      'X-Shop-Plan': 'growth',
      'X-Shop-Domain': 'mystore.myshopify.com',
    }));
    expect(ctx.planId).toBe('growth');
    expect(ctx.shop).toBe('mystore.myshopify.com');
    expect(ctx.limits.crawlPages).toBe(70);
    expect(ctx.limits.analysisProducts).toBe(100);
    expect(ctx.limits.aiChatPerHour).toBe(30);
  });

  it('extracts pro plan with limits', () => {
    const ctx = extractShopifyPlanContext(makeRequest({
      'X-Shop-Plan': 'pro',
      'X-Shop-Domain': 'bigstore.myshopify.com',
    }));
    expect(ctx.planId).toBe('pro');
    expect(ctx.shop).toBe('bigstore.myshopify.com');
    expect(ctx.limits.crawlPages).toBe(250);
    expect(ctx.limits.analysisProducts).toBe(200);
    expect(ctx.limits.aiModelTier).toBe('advanced');
    expect(ctx.limits.aiChatPerHour).toBe(100);
  });

  it('shop is null when X-Shop-Domain not provided', () => {
    const ctx = extractShopifyPlanContext(makeRequest({ 'X-Shop-Plan': 'growth' }));
    expect(ctx.shop).toBeNull();
  });
});

// ═══════════════════════════════════════════════════════════════════════
// getShopifyPlanLimit
// ═══════════════════════════════════════════════════════════════════════

describe('getShopifyPlanLimit', () => {
  it('returns correct limit for valid plan and key', () => {
    expect(getShopifyPlanLimit('starter', 'crawlPages')).toBe(15);
    expect(getShopifyPlanLimit('growth', 'crawlPages')).toBe(70);
    expect(getShopifyPlanLimit('pro', 'crawlPages')).toBe(250);
  });

  it('returns correct AI model tier per plan', () => {
    expect(getShopifyPlanLimit('starter', 'aiModelTier')).toBe('standard');
    expect(getShopifyPlanLimit('growth', 'aiModelTier')).toBe('standard');
    expect(getShopifyPlanLimit('pro', 'aiModelTier')).toBe('advanced');
  });

  it('falls back to starter limits for unknown plan', () => {
    expect(getShopifyPlanLimit('unknown', 'crawlPages')).toBe(15);
    expect(getShopifyPlanLimit('', 'crawlPages')).toBe(15);
  });

  it('returns undefined for non-existent limit key', () => {
    expect(getShopifyPlanLimit('starter', 'nonExistentKey')).toBeUndefined();
  });
});

// ═══════════════════════════════════════════════════════════════════════
// SHOPIFY_PLAN_LIMITS shape
// ═══════════════════════════════════════════════════════════════════════

describe('SHOPIFY_PLAN_LIMITS', () => {
  it('is frozen (immutable)', () => {
    expect(Object.isFrozen(SHOPIFY_PLAN_LIMITS)).toBe(true);
  });

  it('has all three plan tiers', () => {
    expect(SHOPIFY_PLAN_LIMITS).toHaveProperty('starter');
    expect(SHOPIFY_PLAN_LIMITS).toHaveProperty('growth');
    expect(SHOPIFY_PLAN_LIMITS).toHaveProperty('pro');
  });

  it('all tiers have all required limit keys', () => {
    const requiredKeys = ['analysisProducts', 'crawlPages', 'aiModelTier', 'aiChatPerHour', 'rewritesPerDay'];
    for (const tier of ['starter', 'growth', 'pro']) {
      for (const key of requiredKeys) {
        expect(SHOPIFY_PLAN_LIMITS[tier]).toHaveProperty(key);
      }
    }
  });

  it('limits increase from starter → growth → pro', () => {
    const s = SHOPIFY_PLAN_LIMITS.starter;
    const g = SHOPIFY_PLAN_LIMITS.growth;
    const p = SHOPIFY_PLAN_LIMITS.pro;
    expect(g.analysisProducts).toBeGreaterThan(s.analysisProducts);
    expect(p.analysisProducts).toBeGreaterThan(g.analysisProducts);
    expect(g.crawlPages).toBeGreaterThan(s.crawlPages);
    expect(p.crawlPages).toBeGreaterThan(g.crawlPages);
    expect(g.aiChatPerHour).toBeGreaterThan(s.aiChatPerHour);
    expect(p.aiChatPerHour).toBeGreaterThan(g.aiChatPerHour);
  });
});
