import { describe, it, expect } from 'vitest';
import { TTL, TTL_MS, TIMEOUTS } from '../../src/config/ttl.mjs';

describe('TTL constants', () => {
  it('exports TTL as an object', () => {
    expect(typeof TTL).toBe('object');
    expect(TTL).not.toBeNull();
  });

  it('all TTL values are positive numbers (seconds)', () => {
    for (const [key, val] of Object.entries(TTL)) {
      expect(typeof val).toBe('number');
      expect(val).toBeGreaterThan(0);
    }
  });

  it('CONSOLIDATED_DATA is 7 days in seconds', () => {
    expect(TTL.CONSOLIDATED_DATA).toBe(86400 * 7);
  });

  it('SESSION is 30 days in seconds', () => {
    expect(TTL.SESSION).toBe(86400 * 30);
  });

  it('CSRF_TOKEN is 10 minutes', () => {
    expect(TTL.CSRF_TOKEN).toBe(600);
  });

  it('AI_WELCOME_RESULT is 3 days', () => {
    expect(TTL.AI_WELCOME_RESULT).toBe(86400 * 3);
  });

  it('COUPON_USAGE is 1 year', () => {
    expect(TTL.COUPON_USAGE).toBe(86400 * 365);
  });

  it('RATE_LIMIT_WINDOW is 1 hour', () => {
    expect(TTL.RATE_LIMIT_WINDOW).toBe(3600);
  });
});

describe('TTL_MS constants', () => {
  it('ONE_DAY is 86400000ms', () => {
    expect(TTL_MS.ONE_DAY).toBe(86400000);
  });

  it('ONE_WEEK is 7 days in ms', () => {
    expect(TTL_MS.ONE_WEEK).toBe(86400000 * 7);
  });

  it('ONE_HOUR is 3600000ms', () => {
    expect(TTL_MS.ONE_HOUR).toBe(3600000);
  });
});

describe('TIMEOUTS constants', () => {
  it('CONTENT_FETCH is 12s', () => {
    expect(TIMEOUTS.CONTENT_FETCH).toBe(12000);
  });

  it('GSC_QUERY is 15s', () => {
    expect(TIMEOUTS.GSC_QUERY).toBe(15000);
  });

  it('PAGESPEED is 30s', () => {
    expect(TIMEOUTS.PAGESPEED).toBe(30000);
  });

  it('BACKLINKS is 15s', () => {
    expect(TIMEOUTS.BACKLINKS).toBe(15000);
  });
});
