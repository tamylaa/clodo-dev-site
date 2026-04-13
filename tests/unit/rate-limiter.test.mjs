/**
 * Rate Limiter — Tests
 *
 * Validates matchRateLimitTier() and getClientIp() used by the Hono middleware.
 * Covers: tier matching order, excluded paths, IP extraction, header spoofing.
 */

import { describe, it, expect } from 'vitest';
import { matchRateLimitTier, getClientIp, resolveRateLimitTier, RATE_LIMIT_TIERS } from '../../src/workers/rate-limiter.mjs';

// ── matchRateLimitTier ───────────────────────────────────────────────────────

describe('matchRateLimitTier', () => {
  it('returns null for excluded paths', () => {
    expect(matchRateLimitTier('/health')).toBeNull();
    expect(matchRateLimitTier('/cockpit')).toBeNull();
    expect(matchRateLimitTier('/cockpit.css')).toBeNull();
    expect(matchRateLimitTier('/cockpit.js')).toBeNull();
    expect(matchRateLimitTier('/')).toBeNull();
  });

  it('matches /api/oauth/ with 30 req/min', () => {
    const tier = matchRateLimitTier('/api/oauth/callback');
    expect(tier).not.toBeNull();
    expect(tier.maxRequests).toBe(30);
    expect(tier.windowSeconds).toBe(60);
  });

  it('matches /my/billing/ with 10 req/min', () => {
    const tier = matchRateLimitTier('/my/billing/checkout');
    expect(tier).not.toBeNull();
    expect(tier.maxRequests).toBe(10);
  });

  it('matches /trigger with 5 req/min', () => {
    const tier = matchRateLimitTier('/trigger');
    expect(tier).not.toBeNull();
    expect(tier.maxRequests).toBe(5);
  });

  it('matches /api/ with 60 req/min (generic catch-all)', () => {
    const tier = matchRateLimitTier('/api/data');
    expect(tier).not.toBeNull();
    expect(tier.maxRequests).toBe(60);
  });

  it('matches /my/ with 60 req/min', () => {
    const tier = matchRateLimitTier('/my/settings');
    expect(tier).not.toBeNull();
    expect(tier.maxRequests).toBe(60);
  });

  it('excludes /api/webhooks/ (signature-verified)', () => {
    const tier = matchRateLimitTier('/api/webhooks/stripe');
    expect(tier).toBeNull();
  });

  it('prefers more specific prefix (first-match wins)', () => {
    // /api/oauth/ should match the OAuth tier (30), not the generic /api/ tier (60)
    const tier = matchRateLimitTier('/api/oauth/token');
    expect(tier.maxRequests).toBe(30);
  });

  it('returns null for unknown paths', () => {
    expect(matchRateLimitTier('/favicon.ico')).toBeNull();
    expect(matchRateLimitTier('/unknown')).toBeNull();
    expect(matchRateLimitTier('/og-image.png')).toBeNull();
  });

  it('handles path with query string (should match on path only)', () => {
    // matchRateLimitTier receives just the pathname, not query string
    // Testing that if passed with query, startsWith still works correctly
    const tier = matchRateLimitTier('/api/data?page=1');
    expect(tier).not.toBeNull();
    expect(tier.maxRequests).toBe(60);
  });

  it('RATE_LIMIT_TIERS is frozen (immutable)', () => {
    expect(Object.isFrozen(RATE_LIMIT_TIERS)).toBe(true);
  });
});

// ── getClientIp ──────────────────────────────────────────────────────────────

describe('getClientIp', () => {
  function req(headers = {}) {
    return new Request('https://example.com/', { headers: new Headers(headers) });
  }

  it('uses CF-Connecting-IP first', () => {
    const r = req({
      'CF-Connecting-IP': '1.2.3.4',
      'X-Forwarded-For': '5.6.7.8, 9.10.11.12',
    });
    expect(getClientIp(r)).toBe('1.2.3.4');
  });

  it('falls back to first X-Forwarded-For IP', () => {
    const r = req({
      'X-Forwarded-For': '10.0.0.1, 192.168.1.1',
    });
    expect(getClientIp(r)).toBe('10.0.0.1');
  });

  it('trims whitespace from X-Forwarded-For', () => {
    const r = req({
      'X-Forwarded-For': '  10.0.0.5 , 192.168.1.1',
    });
    expect(getClientIp(r)).toBe('10.0.0.5');
  });

  it('returns "unknown" when no IP headers present', () => {
    const r = req();
    expect(getClientIp(r)).toBe('unknown');
  });

  it('handles IPv6 addresses', () => {
    const r = req({
      'CF-Connecting-IP': '2001:db8::1',
    });
    expect(getClientIp(r)).toBe('2001:db8::1');
  });
});

// ── resolveRateLimitTier ─────────────────────────────────────────────────────

describe('resolveRateLimitTier', () => {
  it('returns global tier when no tenant config is provided', () => {
    const tier = resolveRateLimitTier('/api/data', null);
    expect(tier).not.toBeNull();
    expect(tier.maxRequests).toBe(60);
  });

  it('returns global tier when tenant quotas are all 0 (default)', () => {
    const tenant = { config: { quotas: { apiRequestsPerMinute: 0 } } };
    const tier = resolveRateLimitTier('/api/data', tenant);
    expect(tier.maxRequests).toBe(60);
  });

  it('overrides global tier with tenant quota when > 0', () => {
    const tenant = { config: { quotas: { apiRequestsPerMinute: 120 } } };
    const tier = resolveRateLimitTier('/api/data', tenant);
    expect(tier.maxRequests).toBe(120);
  });

  it('overrides oauth tier independently', () => {
    const tenant = { config: { quotas: { oauthRequestsPerMinute: 15 } } };
    const tier = resolveRateLimitTier('/api/oauth/callback', tenant);
    expect(tier.maxRequests).toBe(15);
  });

  it('retains other tier properties (prefix, windowSeconds) when overriding', () => {
    const tenant = { config: { quotas: { apiRequestsPerMinute: 200 } } };
    const tier = resolveRateLimitTier('/api/data', tenant);
    expect(tier.prefix).toBe('/api/');
    expect(tier.windowSeconds).toBe(60);
  });

  it('returns null for excluded paths regardless of tenant config', () => {
    const tenant = { config: { quotas: { apiRequestsPerMinute: 999 } } };
    expect(resolveRateLimitTier('/health', tenant)).toBeNull();
    expect(resolveRateLimitTier('/', tenant)).toBeNull();
  });
});
