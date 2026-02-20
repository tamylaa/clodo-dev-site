/**
 * Tests for shopify-app/src/config/constants.mjs
 *
 * Validates:
 *   - All exported constants have correct types and reasonable values
 *   - requireAppUrl() throws when APP_URL is missing
 *   - subscriptionChargeName() builds correct string
 *   - planPricingSummary() reflects plan data
 */

import { describe, it, expect } from 'vitest';
import {
  APP_NAME,
  APP_TITLE_SETUP,
  requireAppUrl,
  subscriptionChargeName,
  planPricingSummary,
  TRIAL_DAYS,
  KV_TTL,
  SEO,
  SCORING,
  PRODUCT_SCORE,
  PAGINATION,
  RATE_LIMIT,
  CRON,
  TEMPLATE,
  UI,
  WEBHOOK,
} from '../../src/config/constants.mjs';

/* ─── APP_NAME ────────────────────────────────────────────── */

describe('APP_NAME', () => {
  it('is a non-empty string', () => {
    expect(typeof APP_NAME).toBe('string');
    expect(APP_NAME.length).toBeGreaterThan(0);
  });

  it('APP_TITLE_SETUP includes APP_NAME', () => {
    expect(APP_TITLE_SETUP).toContain(APP_NAME);
  });
});

/* ─── requireAppUrl ───────────────────────────────────────── */

describe('requireAppUrl', () => {
  it('returns APP_URL when present', () => {
    expect(requireAppUrl({ APP_URL: 'https://example.com' })).toBe('https://example.com');
  });

  it('throws when APP_URL is missing', () => {
    expect(() => requireAppUrl({})).toThrow('APP_URL');
  });

  it('throws when env is null', () => {
    expect(() => requireAppUrl(null)).toThrow('APP_URL');
  });

  it('throws when APP_URL is empty string', () => {
    expect(() => requireAppUrl({ APP_URL: '' })).toThrow('APP_URL');
  });
});

/* ─── subscriptionChargeName ──────────────────────────────── */

describe('subscriptionChargeName', () => {
  it('builds charge name from plan', () => {
    const result = subscriptionChargeName({ name: 'Growth' });
    expect(result).toBe(`${APP_NAME} — Growth`);
  });

  it('includes APP_NAME prefix', () => {
    const result = subscriptionChargeName({ name: 'Pro' });
    expect(result).toContain(APP_NAME);
    expect(result).toContain('Pro');
  });
});

/* ─── planPricingSummary ──────────────────────────────────── */

describe('planPricingSummary', () => {
  it('returns a non-empty string', () => {
    const summary = planPricingSummary();
    expect(typeof summary).toBe('string');
    expect(summary.length).toBeGreaterThan(0);
  });

  it('includes all three plan names', () => {
    const summary = planPricingSummary();
    expect(summary).toContain('Starter');
    expect(summary).toContain('Growth');
    expect(summary).toContain('Pro');
  });

  it('includes prices', () => {
    const summary = planPricingSummary();
    expect(summary).toContain('$29');
    expect(summary).toContain('$79');
    expect(summary).toContain('$149');
  });

  it('uses "and" before the last plan', () => {
    const summary = planPricingSummary();
    expect(summary).toContain(', and Pro');
  });
});

/* ─── TRIAL_DAYS ──────────────────────────────────────────── */

describe('TRIAL_DAYS', () => {
  it('is a positive integer', () => {
    expect(Number.isInteger(TRIAL_DAYS)).toBe(true);
    expect(TRIAL_DAYS).toBeGreaterThan(0);
  });
});

/* ─── KV_TTL ──────────────────────────────────────────────── */

describe('KV_TTL', () => {
  it('is frozen', () => {
    expect(Object.isFrozen(KV_TTL)).toBe(true);
  });

  it('all values are positive numbers', () => {
    for (const [key, val] of Object.entries(KV_TTL)) {
      expect(typeof val).toBe('number');
      expect(val).toBeGreaterThan(0);
    }
  });

  it('NONCE is 10 minutes (600s)', () => {
    expect(KV_TTL.NONCE).toBe(600);
  });

  it('PERSISTENT is 1 year', () => {
    expect(KV_TTL.PERSISTENT).toBe(86400 * 365);
  });

  it('EXTRACTION_RUNNING is 1 hour', () => {
    expect(KV_TTL.EXTRACTION_RUNNING).toBe(3600);
  });

  it('SHOPIFY_DATA is 30 days', () => {
    expect(KV_TTL.SHOPIFY_DATA).toBe(86400 * 30);
  });

  it('GDPR_UNINSTALL is 60 days', () => {
    expect(KV_TTL.GDPR_UNINSTALL).toBe(86400 * 60);
  });

  it('CHANGE_LOG is 90 days', () => {
    expect(KV_TTL.CHANGE_LOG).toBe(86400 * 90);
  });
});

/* ─── SEO ─────────────────────────────────────────────────── */

describe('SEO', () => {
  it('is frozen', () => {
    expect(Object.isFrozen(SEO)).toBe(true);
  });

  it('MIN_TITLE_LENGTH < IDEAL_TITLE_MIN', () => {
    expect(SEO.MIN_TITLE_LENGTH).toBeLessThan(SEO.IDEAL_TITLE_MIN);
  });

  it('IDEAL_TITLE_MIN < IDEAL_TITLE_MAX', () => {
    expect(SEO.IDEAL_TITLE_MIN).toBeLessThan(SEO.IDEAL_TITLE_MAX);
  });

  it('IDEAL_DESC_MIN < IDEAL_DESC_MAX', () => {
    expect(SEO.IDEAL_DESC_MIN).toBeLessThan(SEO.IDEAL_DESC_MAX);
  });

  it('has reasonable handle minimum', () => {
    expect(SEO.MIN_HANDLE_LENGTH).toBeGreaterThanOrEqual(2);
    expect(SEO.MIN_HANDLE_LENGTH).toBeLessThanOrEqual(5);
  });
});

/* ─── SCORING ─────────────────────────────────────────────── */

describe('SCORING', () => {
  it('is frozen', () => {
    expect(Object.isFrozen(SCORING)).toBe(true);
  });

  it('weights sum to a reasonable total', () => {
    const total = SCORING.TITLE_WEIGHT + SCORING.DESCRIPTION_WEIGHT +
                  SCORING.IMAGE_ALT_WEIGHT + SCORING.GSC_BONUS;
    expect(total).toBe(70);
  });

  it('grade cutoffs are in descending order', () => {
    expect(SCORING.GRADE_A).toBeGreaterThan(SCORING.GRADE_B);
    expect(SCORING.GRADE_B).toBeGreaterThan(SCORING.GRADE_C);
    expect(SCORING.GRADE_C).toBeGreaterThan(SCORING.GRADE_D);
  });
});

/* ─── PRODUCT_SCORE ───────────────────────────────────────── */

describe('PRODUCT_SCORE', () => {
  it('is frozen', () => {
    expect(Object.isFrozen(PRODUCT_SCORE)).toBe(true);
  });

  it('MAX is 100', () => {
    expect(PRODUCT_SCORE.MAX).toBe(100);
  });

  it('deductions do not exceed MAX', () => {
    const totalDeductions = PRODUCT_SCORE.MISSING_TITLE +
      PRODUCT_SCORE.MISSING_DESCRIPTION +
      PRODUCT_SCORE.MISSING_ALT_CAP +
      PRODUCT_SCORE.BAD_HANDLE +
      PRODUCT_SCORE.THIN_CONTENT;
    expect(totalDeductions).toBeLessThanOrEqual(PRODUCT_SCORE.MAX);
  });
});

/* ─── PAGINATION ──────────────────────────────────────────── */

describe('PAGINATION', () => {
  it('DEFAULT_LIMIT is within MAX_LIMIT', () => {
    expect(PAGINATION.DEFAULT_LIMIT).toBeLessThanOrEqual(PAGINATION.MAX_LIMIT);
  });

  it('DEFAULT_LIMIT is positive', () => {
    expect(PAGINATION.DEFAULT_LIMIT).toBeGreaterThan(0);
  });
});

/* ─── RATE_LIMIT ──────────────────────────────────────────── */

describe('RATE_LIMIT', () => {
  it('window is at least 30 seconds', () => {
    expect(RATE_LIMIT.WINDOW_SECONDS).toBeGreaterThanOrEqual(30);
  });

  it('max requests is at least 10', () => {
    expect(RATE_LIMIT.MAX_REQUESTS).toBeGreaterThanOrEqual(10);
  });
});

/* ─── CRON ────────────────────────────────────────────────── */

describe('CRON', () => {
  it('daily interval is less than 24 hours', () => {
    expect(CRON.DAILY_MIN_INTERVAL_MS).toBeLessThan(24 * 3600 * 1000);
  });

  it('weekly interval is less than 7 days', () => {
    expect(CRON.WEEKLY_MIN_INTERVAL_MS).toBeLessThan(7 * 24 * 3600 * 1000);
  });

  it('WEEKLY_DAY is a valid day of week', () => {
    expect(CRON.WEEKLY_DAY).toBeGreaterThanOrEqual(0);
    expect(CRON.WEEKLY_DAY).toBeLessThanOrEqual(6);
  });
});

/* ─── TEMPLATE ────────────────────────────────────────────── */

describe('TEMPLATE', () => {
  it('MIN_RECORDS is at least 3', () => {
    expect(TEMPLATE.MIN_RECORDS).toBeGreaterThanOrEqual(3);
  });

  it('UPDATE_INTERVAL_MS is at least 1 day', () => {
    expect(TEMPLATE.UPDATE_INTERVAL_MS).toBeGreaterThanOrEqual(86400 * 1000);
  });

  it('default benchmarks are reasonable', () => {
    expect(TEMPLATE.DEFAULT_TITLE_LENGTH).toBeGreaterThan(30);
    expect(TEMPLATE.DEFAULT_DESCRIPTION_LENGTH).toBeGreaterThan(80);
    expect(TEMPLATE.DEFAULT_BODY_WORD_COUNT).toBeGreaterThan(100);
    expect(TEMPLATE.DEFAULT_IMAGE_COUNT).toBeGreaterThan(0);
  });
});

/* ─── UI ──────────────────────────────────────────────────── */

describe('UI', () => {
  it('SCORE_GOOD > SCORE_OK', () => {
    expect(UI.SCORE_GOOD).toBeGreaterThan(UI.SCORE_OK);
  });

  it('dashboard limits are positive', () => {
    expect(UI.DASHBOARD_RECENT_IMPROVEMENTS).toBeGreaterThan(0);
    expect(UI.DASHBOARD_TOP_PATTERNS).toBeGreaterThan(0);
  });
});

/* ─── WEBHOOK ─────────────────────────────────────────────── */

describe('WEBHOOK', () => {
  it('MAX_CHANGE_LOG is at least 10', () => {
    expect(WEBHOOK.MAX_CHANGE_LOG).toBeGreaterThanOrEqual(10);
  });
});
