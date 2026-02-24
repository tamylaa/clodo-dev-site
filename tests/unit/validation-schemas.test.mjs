/**
 * Tests — Zod Validation Schemas & Middleware
 *
 * Validates that all schemas reject invalid data and accept valid data.
 */

import { describe, it, expect } from 'vitest';
import {
  GoogleAccountSchema,
  SiteURLSchema,
  GSCQuerySchema,
  CockpitQueryParamsSchema,
  UserSettingsSchema,
  CreditTransactionSchema,
  SubscriptionSchema,
  CachedConsolidatedDataSchema,
  validateQueryParams,
  parseJSON,
} from '../../src/validation/schemas.mjs';

// ─────────────────────────────────────────────────────────────────
// Core Types
// ─────────────────────────────────────────────────────────────────

describe('GoogleAccountSchema', () => {
  it('should accept valid account', () => {
    const data = {
      email: 'user@example.com',
      accessToken: 'ya29.a0AfH6SMBx...',
    };
    expect(() => GoogleAccountSchema.parse(data)).not.toThrow();
  });

  it('should reject invalid email', () => {
    const data = {
      email: 'not-an-email',
      accessToken: 'ya29.a0AfH6SMBx...',
    };
    expect(() => GoogleAccountSchema.parse(data)).toThrow();
  });

  it('should reject missing accessToken', () => {
    const data = {
      email: 'user@example.com',
    };
    expect(() => GoogleAccountSchema.parse(data)).toThrow();
  });
});

describe('SiteURLSchema', () => {
  it('should accept valid URLs', () => {
    expect(() => SiteURLSchema.parse('https://example.com')).not.toThrow();
    expect(() => SiteURLSchema.parse('http://api.test.io')).not.toThrow();
    expect(() => SiteURLSchema.parse('https://sub.domain.co.uk/path')).not.toThrow();
  });

  it('should accept Google SC domain property format', () => {
    expect(() => SiteURLSchema.parse('sc-domain:clodo.dev')).not.toThrow();
    expect(() => SiteURLSchema.parse('sc-domain:example.com')).not.toThrow();
  });

  it('should reject non-URLs', () => {
    expect(() => SiteURLSchema.parse('example.com')).toThrow();
    expect(() => SiteURLSchema.parse('not-a-url')).toThrow();
    expect(() => SiteURLSchema.parse('')).toThrow();
  });
});

// ─────────────────────────────────────────────────────────────────
// GSC Data
// ─────────────────────────────────────────────────────────────────

describe('GSCQuerySchema', () => {
  it('should accept valid query', () => {
    const data = {
      query: 'best seo tips',
      clicks: 10,
      impressions: 100,
      ctr: 0.1,
      position: 5.5,
    };
    expect(() => GSCQuerySchema.parse(data)).not.toThrow();
  });

  it('should reject negative clicks', () => {
    const data = {
      query: 'test',
      clicks: -5,
      impressions: 100,
      ctr: 0.1,
      position: 5,
    };
    expect(() => GSCQuerySchema.parse(data)).toThrow();
  });

  it('should reject CTR > 1', () => {
    const data = {
      query: 'test',
      clicks: 10,
      impressions: 100,
      ctr: 1.5, // Invalid: > 1
      position: 5,
    };
    expect(() => GSCQuerySchema.parse(data)).toThrow();
  });
});

// ─────────────────────────────────────────────────────────────────
// Query Parameters
// ─────────────────────────────────────────────────────────────────

describe('CockpitQueryParamsSchema', () => {
  it('should accept valid query params', () => {
    const data = {
      site: 'https://example.com',
      days: '90',
    };
    const result = CockpitQueryParamsSchema.parse(data);
    expect(result.days).toBe(90);
    expect(result.refresh).toBe(false);
  });

  it('should coerce string numbers to int', () => {
    const data = { days: '28' };
    const result = CockpitQueryParamsSchema.parse(data);
    expect(result.days).toBe(28);
    expect(typeof result.days).toBe('number');
  });

  it('should use default values', () => {
    const result = CockpitQueryParamsSchema.parse({});
    expect(result.days).toBe(90);
    expect(result.refresh).toBe(false);
  });

  it('should reject invalid days (out of range)', () => {
    expect(() => CockpitQueryParamsSchema.parse({ days: '400' })).toThrow(); // > 365
    expect(() => CockpitQueryParamsSchema.parse({ days: '0' })).toThrow(); // < 1
  });

  it('should reject invalid site URL', () => {
    expect(() => CockpitQueryParamsSchema.parse({ site: 'not-a-url' })).toThrow();
  });
});

// ─────────────────────────────────────────────────────────────────
// Settings & Billing
// ─────────────────────────────────────────────────────────────────

describe('UserSettingsSchema', () => {
  it('should accept valid settings', () => {
    const data = {
      bingApiKey: 'bing-key-123',
      emailNotifications: true,
      theme: 'dark',
    };
    expect(() => UserSettingsSchema.parse(data)).not.toThrow();
  });

  it('should reject invalid theme', () => {
    const data = {
      theme: 'neon-pink', // Invalid: not 'light' or 'dark'
    };
    expect(() => UserSettingsSchema.parse(data)).toThrow();
  });

  it('should use default values', () => {
    const result = UserSettingsSchema.parse({});
    expect(result.emailNotifications).toBe(true);
    expect(result.theme).toBe('dark');
  });
});

describe('CreditTransactionSchema', () => {
  it('should accept valid transaction', () => {
    const data = {
      userId: 'user@example.com',
      amount: 100,
      type: 'purchase',
      reason: 'User bought 100 credits',
    };
    expect(() => CreditTransactionSchema.parse(data)).not.toThrow();
  });

  it('should reject non-positive amount', () => {
    const data = {
      userId: 'user@example.com',
      amount: 0,
      type: 'purchase',
      reason: 'test',
    };
    expect(() => CreditTransactionSchema.parse(data)).toThrow();
  });

  it('should reject invalid type', () => {
    const data = {
      userId: 'user@example.com',
      amount: 100,
      type: 'invalid-type',
      reason: 'test',
    };
    expect(() => CreditTransactionSchema.parse(data)).toThrow();
  });
});

describe('SubscriptionSchema', () => {
  it('should accept valid subscription', () => {
    const data = {
      userId: 'user@example.com',
      plan: 'pro',
      creditLimit: 1000,
      activatedAt: 1000000,
      status: 'active',
    };
    expect(() => SubscriptionSchema.parse(data)).not.toThrow();
  });

  it('should reject invalid plan', () => {
    const data = {
      userId: 'user@example.com',
      plan: 'platinum', // Not free, pro, or enterprise
      creditLimit: 1000,
      activatedAt: 1000000,
    };
    expect(() => SubscriptionSchema.parse(data)).toThrow();
  });

  it('should reject invalid status', () => {
    const data = {
      userId: 'user@example.com',
      plan: 'pro',
      creditLimit: 1000,
      activatedAt: 1000000,
      status: 'suspended', // Not in enum
    };
    expect(() => SubscriptionSchema.parse(data)).toThrow();
  });
});

// ─────────────────────────────────────────────────────────────────
// Helper Functions
// ─────────────────────────────────────────────────────────────────

describe('validateQueryParams', () => {
  it('should parse and validate URL search params', () => {
    const url = 'https://example.com?days=90&refresh=1';
    const result = validateQueryParams(url, CockpitQueryParamsSchema);
    expect(result.days).toBe(90);
    expect(result.refresh).toBe(true);
  });

  it('should throw on invalid params', () => {
    const url = 'https://example.com?days=400'; // Out of range
    expect(() => validateQueryParams(url, CockpitQueryParamsSchema)).toThrow('Invalid query params');
  });
});

describe('parseJSON', () => {
  it('should parse and validate JSON', () => {
    const json = JSON.stringify({
      userId: 'user@example.com',
      plan: 'pro',
      creditLimit: 1000,
      activatedAt: 1000000,
      status: 'active',
    });
    const result = parseJSON(json, SubscriptionSchema);
    expect(result.plan).toBe('pro');
  });

  it('should throw on invalid JSON syntax', () => {
    expect(() => parseJSON('{invalid json}', SubscriptionSchema)).toThrow('Invalid JSON');
  });

  it('should throw on schema validation failure', () => {
    const json = JSON.stringify({
      userId: 'user@example.com',
      plan: 'invalid-plan',
      creditLimit: 1000,
      activatedAt: 1000000,
    });
    expect(() => parseJSON(json, SubscriptionSchema)).toThrow('Invalid JSON');
  });
});

// ─────────────────────────────────────────────────────────────────
// Cached Data
// ─────────────────────────────────────────────────────────────────

describe('CachedConsolidatedDataSchema', () => {
  it('should accept valid cached data', () => {
    const data = {
      data: {
        summary: {
          totalClicks: 100,
          totalImpressions: 1000,
          avgCtr: 0.1,
          avgPosition: 5.5,
        },
        queries: [],
        pages: [],
      },
      cachedAt: 1000000,
      siteUrl: 'https://example.com',
      days: 90,
    };
    expect(() => CachedConsolidatedDataSchema.parse(data)).not.toThrow();
  });

  it('should reject if siteUrl is not a URL', () => {
    const data = {
      data: {
        summary: {
          totalClicks: 100,
          totalImpressions: 1000,
          avgCtr: 0.1,
          avgPosition: 5.5,
        },
        queries: [],
        pages: [],
      },
      cachedAt: 1000000,
      siteUrl: 'not-a-url',
      days: 90,
    };
    expect(() => CachedConsolidatedDataSchema.parse(data)).toThrow();
  });
});
