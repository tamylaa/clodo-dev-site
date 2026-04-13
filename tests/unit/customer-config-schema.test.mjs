import { describe, it, expect } from 'vitest';
import {
  customerConfigDefaults,
  REQUIRED_FIELDS,
  deepMerge,
  mergeWithDefaults,
} from '../../src/config/customer-config.schema.mjs';

// ─── customerConfigDefaults ──────────────────────────────────────────────────

describe('customerConfigDefaults', () => {
  it('is frozen (immutable)', () => {
    expect(Object.isFrozen(customerConfigDefaults)).toBe(true);
  });

  it('contains all expected top-level sections', () => {
    const sections = Object.keys(customerConfigDefaults);
    expect(sections).toContain('site');
    expect(sections).toContain('credentials');
    expect(sections).toContain('dataSources');
    expect(sections).toContain('scoring');
    expect(sections).toContain('thresholds');
    expect(sections).toContain('features');
    expect(sections).toContain('branding');
    expect(sections).toContain('tenantIsolation');
    expect(sections).toContain('authIdentity');
    expect(sections).toContain('email');
    expect(sections).toContain('notifications');
    expect(sections).toContain('pipeline');
    expect(sections).toContain('ai');
    expect(sections).toContain('shopify');
    expect(sections).toContain('schedule');
    expect(sections).toContain('quotas');
    expect(sections).toContain('embed');
    expect(sections).toContain('operations');
    expect(sections).toContain('mobile');
    expect(sections).toContain('compliance');
  });

  it('has all quota fields defaulting to 0 (use platform defaults)', () => {
    const { quotas } = customerConfigDefaults;
    expect(quotas.apiRequestsPerMinute).toBe(0);
    expect(quotas.oauthRequestsPerMinute).toBe(0);
    expect(quotas.billingRequestsPerMinute).toBe(0);
    expect(quotas.triggerRequestsPerMinute).toBe(0);
    expect(quotas.auditRequestsPerHour).toBe(0);
    expect(quotas.monthlyAiCalls).toBe(0);
    expect(quotas.monthlyTokens).toBe(0);
    expect(quotas.monthlyExtractionRuns).toBe(0);
    expect(quotas.monthlyUrlInspections).toBe(0);
    expect(quotas.contentAuditMaxPages).toBe(0);
  });

  it('has embed.allowedEmbedOrigins defaulting to an empty array', () => {
    expect(customerConfigDefaults.embed.allowedEmbedOrigins).toEqual([]);
  });

  it('has operations.environment defaulting to production', () => {
    expect(customerConfigDefaults.operations.environment).toBe('production');
  });

  it('has operations SLA defaults at 99.9% / 5000ms', () => {
    const { operations } = customerConfigDefaults;
    expect(operations.slaUptimeTarget).toBe(99.9);
    expect(operations.slaResponseTimeMs).toBe(5000);
    expect(operations.maintenanceWindowCron).toBe('');
    expect(operations.alertEmail).toBe('');
  });

  it('has domainControl.statusPageUrl defaulting to empty string', () => {
    expect(customerConfigDefaults.domainControl.statusPageUrl).toBe('');
  });

  it('has domainControl.incidentReportingUrl defaulting to empty string', () => {
    expect(customerConfigDefaults.domainControl.incidentReportingUrl).toBe('');
  });

  it('has domainControl.onboardingUrl defaulting to empty string', () => {
    expect(customerConfigDefaults.domainControl.onboardingUrl).toBe('');
  });

  it('has empty string defaults for required site fields', () => {
    expect(customerConfigDefaults.site.id).toBe('');
    expect(customerConfigDefaults.site.domain).toBe('');
    expect(customerConfigDefaults.site.siteUrl).toBe('');
    expect(customerConfigDefaults.site.name).toBe('');
  });

  it('has sensible scoring weight defaults that sum to ~1.0', () => {
    const { scoring } = customerConfigDefaults;
    const sum = scoring.positionWeight + scoring.ctrWeight +
      scoring.impressionsWeight + scoring.trendWeight + scoring.contentQualityWeight;
    expect(sum).toBeCloseTo(1.0, 2);
  });

  it('has default thresholds within reasonable ranges', () => {
    const { thresholds } = customerConfigDefaults;
    expect(thresholds.minImpressions).toBeGreaterThan(0);
    expect(thresholds.positionThreshold).toBeLessThanOrEqual(100);
    expect(thresholds.anomalyTrafficSurge).toBeGreaterThan(1);
    expect(thresholds.anomalyCtrCollapse).toBeGreaterThan(0);
    expect(thresholds.anomalyCtrCollapse).toBeLessThan(1);
  });

  it('has branding defaults', () => {
    expect(customerConfigDefaults.branding.productName).toBe('Visibility Engine');
    expect(customerConfigDefaults.branding.primaryColor).toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(customerConfigDefaults.branding.theme).toBe('light');
  });

  it('defaults tenant isolation to strict standalone mode', () => {
    expect(customerConfigDefaults.tenantIsolation.tenantRole).toBe('standalone');
    expect(customerConfigDefaults.tenantIsolation.dataIsolationMode).toBe('strict');
    expect(customerConfigDefaults.tenantIsolation.crossTenantLearningMode).toBe('disabled');
    expect(customerConfigDefaults.tenantIsolation.requireExplicitConsent).toBe(true);
  });

  it('defaults auth identity to disabled SSO with secure sessions', () => {
    expect(customerConfigDefaults.authIdentity.ssoMode).toBe('disabled');
    expect(customerConfigDefaults.authIdentity.mfaEnforcement).toBe('optional');
    expect(customerConfigDefaults.authIdentity.sessionCookieSameSite).toBe('lax');
    expect(customerConfigDefaults.authIdentity.sessionCookieSecureOnly).toBe(true);
    expect(customerConfigDefaults.authIdentity.auditExportFormat).toBe('jsonl');
  });

  it('has pipeline defaults with sane timeouts', () => {
    const { pipeline } = customerConfigDefaults;
    expect(pipeline.extractionTimeout).toBeGreaterThanOrEqual(1000);
    expect(pipeline.cacheTtlSeconds).toBeGreaterThan(0);
    expect(pipeline.retentionDays).toBeGreaterThan(0);
  });

  it('has improvement records disabled by default', () => {
    expect(customerConfigDefaults.features.improvementRecords).toBe(false);
  });

  it('has Shopify data source disabled by default', () => {
    expect(customerConfigDefaults.dataSources.shopify).toBe(false);
  });
});


// ─── REQUIRED_FIELDS ─────────────────────────────────────────────────────────

describe('REQUIRED_FIELDS', () => {
  it('requires site.id, site.domain, site.siteUrl, site.name', () => {
    expect(REQUIRED_FIELDS).toContain('site.id');
    expect(REQUIRED_FIELDS).toContain('site.domain');
    expect(REQUIRED_FIELDS).toContain('site.siteUrl');
    expect(REQUIRED_FIELDS).toContain('site.name');
  });

  it('has exactly 4 required fields', () => {
    expect(REQUIRED_FIELDS).toHaveLength(4);
  });
});


// ─── deepMerge ───────────────────────────────────────────────────────────────

describe('deepMerge', () => {
  it('returns target when source is null', () => {
    const target = { a: 1 };
    expect(deepMerge(target, null)).toEqual({ a: 1 });
  });

  it('returns target when source is undefined', () => {
    const target = { a: 1 };
    expect(deepMerge(target, undefined)).toEqual({ a: 1 });
  });

  it('returns source when target is null', () => {
    expect(deepMerge(null, { a: 2 })).toEqual({ a: 2 });
  });

  it('overrides primitive values from source', () => {
    const result = deepMerge({ a: 1, b: 2 }, { b: 3 });
    expect(result).toEqual({ a: 1, b: 3 });
  });

  it('deep merges nested objects', () => {
    const target = { site: { id: '', domain: '' } };
    const source = { site: { id: 'abc' } };
    const result = deepMerge(target, source);
    expect(result.site.id).toBe('abc');
    expect(result.site.domain).toBe('');
  });

  it('replaces arrays instead of concatenating', () => {
    const target = { tags: ['a', 'b'] };
    const source = { tags: ['c'] };
    expect(deepMerge(target, source)).toEqual({ tags: ['c'] });
  });

  it('adds new keys from source', () => {
    const result = deepMerge({ a: 1 }, { b: 2 });
    expect(result).toEqual({ a: 1, b: 2 });
  });

  it('does not mutate target', () => {
    const target = { site: { id: 'old' } };
    const source = { site: { id: 'new' } };
    deepMerge(target, source);
    expect(target.site.id).toBe('old');
  });

  it('handles deeply nested structures', () => {
    const target = {
      notifications: { channels: { email: { enabled: false, recipient: '' } } }
    };
    const source = {
      notifications: { channels: { email: { enabled: true } } }
    };
    const result = deepMerge(target, source);
    expect(result.notifications.channels.email.enabled).toBe(true);
    expect(result.notifications.channels.email.recipient).toBe('');
  });
});


// ─── mergeWithDefaults ───────────────────────────────────────────────────────

describe('mergeWithDefaults', () => {
  it('returns defaults when given empty object', () => {
    const result = mergeWithDefaults({});
    expect(result.branding.productName).toBe('Visibility Engine');
    expect(result.pipeline.retentionDays).toBe(90);
    expect(result.thresholds.minImpressions).toBe(100);
  });

  it('overrides only specified fields', () => {
    const result = mergeWithDefaults({
      site: { id: 'store-abc', domain: 'abc.com', siteUrl: 'sc-domain:abc.com', name: 'ABC Store' },
      thresholds: { minImpressions: 500 }
    });

    // Overridden
    expect(result.site.id).toBe('store-abc');
    expect(result.thresholds.minImpressions).toBe(500);

    // Defaults preserved
    expect(result.site.platform).toBe('custom');
    expect(result.thresholds.minClicks).toBe(5);
    expect(result.branding.primaryColor).toBe('#3b82f6');
  });

  it('preserves all default sections when none are overridden', () => {
    const result = mergeWithDefaults({ site: { id: 'x', domain: 'x.com', siteUrl: 'sc-domain:x.com', name: 'X' } });
    expect(result.dataSources).toBeDefined();
    expect(result.scoring).toBeDefined();
    expect(result.features).toBeDefined();
    expect(result.pipeline).toBeDefined();
    expect(result.shopify).toBeDefined();
  });

  it('allows Shopify-specific fields when platform is shopify', () => {
    const result = mergeWithDefaults({
      site: { id: 'shop1', domain: 'shop1.com', siteUrl: 'sc-domain:shop1.com', name: 'Shop1', platform: 'shopify' },
      shopify: { shopDomain: 'shop1.myshopify.com', planTier: 'growth' },
      dataSources: { shopify: true }
    });

    expect(result.site.platform).toBe('shopify');
    expect(result.shopify.shopDomain).toBe('shop1.myshopify.com');
    expect(result.shopify.planTier).toBe('growth');
    expect(result.dataSources.shopify).toBe(true);
  });

  it('has `embed` section with empty allowedEmbedOrigins by default', () => {
    const result = mergeWithDefaults({});
    expect(result.embed).toBeDefined();
    expect(Array.isArray(result.embed.allowedEmbedOrigins)).toBe(true);
    expect(result.embed.allowedEmbedOrigins).toHaveLength(0);
  });

  it('has `quotas` section with all fields defaulting to 0', () => {
    const result = mergeWithDefaults({});
    expect(result.quotas).toBeDefined();
    const quotaFields = [
      'apiRequestsPerMinute',
      'oauthRequestsPerMinute',
      'billingRequestsPerMinute',
      'triggerRequestsPerMinute',
      'auditRequestsPerHour',
      'monthlyAiCalls',
      'monthlyTokens',
      'monthlyExtractionRuns',
      'monthlyUrlInspections',
      'contentAuditMaxPages',
    ];
    for (const field of quotaFields) {
      expect(result.quotas[field], `quotas.${field} should be 0`).toBe(0);
    }
  });

  it('allows overriding specific quotas', () => {
    const result = mergeWithDefaults({ quotas: { apiRequestsPerMinute: 120 } });
    expect(result.quotas.apiRequestsPerMinute).toBe(120);
    expect(result.quotas.monthlyAiCalls).toBe(0);
  });

  it('allows overriding embed allowedEmbedOrigins', () => {
    const result = mergeWithDefaults({ embed: { allowedEmbedOrigins: ['https://app.partner.com'] } });
    expect(result.embed.allowedEmbedOrigins).toEqual(['https://app.partner.com']);
  });
});
