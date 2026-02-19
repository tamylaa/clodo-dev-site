import { describe, it, expect } from 'vitest';
import { extractDomain, siteUrlToHttps, buildConfigFromEnv } from '../../src/config/env-adapter.mjs';


// ─── extractDomain ───────────────────────────────────────────────────────────

describe('extractDomain', () => {
  it('extracts from sc-domain: prefix', () => {
    expect(extractDomain('sc-domain:example.com')).toBe('example.com');
  });

  it('extracts from https:// URL', () => {
    expect(extractDomain('https://example.com')).toBe('example.com');
  });

  it('extracts from https:// with trailing slash', () => {
    expect(extractDomain('https://example.com/')).toBe('example.com');
  });

  it('extracts from http:// URL', () => {
    expect(extractDomain('http://example.com')).toBe('example.com');
  });

  it('extracts from URL with path', () => {
    expect(extractDomain('https://example.com/path/page')).toBe('example.com');
  });

  it('extracts from URL with port', () => {
    expect(extractDomain('https://example.com:8080/page')).toBe('example.com');
  });

  it('handles bare domain', () => {
    expect(extractDomain('example.com')).toBe('example.com');
  });

  it('lowercases domain', () => {
    expect(extractDomain('sc-domain:EXAMPLE.COM')).toBe('example.com');
  });

  it('returns empty string for null/undefined', () => {
    expect(extractDomain(null)).toBe('');
    expect(extractDomain(undefined)).toBe('');
    expect(extractDomain('')).toBe('');
  });
});


// ─── siteUrlToHttps ──────────────────────────────────────────────────────────

describe('siteUrlToHttps', () => {
  it('converts sc-domain: to https://', () => {
    expect(siteUrlToHttps('sc-domain:example.com')).toBe('https://example.com');
  });

  it('passes through https:// as-is', () => {
    expect(siteUrlToHttps('https://example.com')).toBe('https://example.com');
  });

  it('strips trailing slash from https://', () => {
    expect(siteUrlToHttps('https://example.com/')).toBe('https://example.com');
  });

  it('passes through http:// as-is', () => {
    expect(siteUrlToHttps('http://example.com')).toBe('http://example.com');
  });

  it('prepends https:// to bare domain', () => {
    expect(siteUrlToHttps('example.com')).toBe('https://example.com');
  });

  it('returns empty string for falsy input', () => {
    expect(siteUrlToHttps('')).toBe('');
    expect(siteUrlToHttps(null)).toBe('');
    expect(siteUrlToHttps(undefined)).toBe('');
  });
});


// ─── buildConfigFromEnv ──────────────────────────────────────────────────────

describe('buildConfigFromEnv', () => {
  it('returns empty object for no env', () => {
    expect(buildConfigFromEnv(null)).toEqual({});
    expect(buildConfigFromEnv(undefined)).toEqual({});
  });

  it('maps SITE_URL to site fields', () => {
    const config = buildConfigFromEnv({ SITE_URL: 'sc-domain:test.com' });
    expect(config.site.siteUrl).toBe('sc-domain:test.com');
    expect(config.site.domain).toBe('test.com');
    expect(config.site.id).toBe('test.com');
    expect(config.site.name).toBe('Test');
  });

  it('uses siteId override when provided', () => {
    const config = buildConfigFromEnv({ SITE_URL: 'sc-domain:test.com' }, 'my-custom-id');
    expect(config.site.id).toBe('my-custom-id');
  });

  it('maps notification env vars', () => {
    const config = buildConfigFromEnv({
      SITE_URL: 'sc-domain:x.com',
      NOTIFY_EMAIL: 'true',
      WEBMASTER_EMAIL: 'owner@x.com',
      NOTIFY_WHATSAPP: 'true',
      WEBMASTER_WHATSAPP: '+1234567890',
      NOTIFY_SLACK: 'true',
      SLACK_WEBHOOK_URL: 'https://hooks.slack.com/abc',
      SLACK_CHANNEL: '#seo',
    });

    expect(config.notifications.channels.email.enabled).toBe(true);
    expect(config.notifications.channels.email.recipient).toBe('owner@x.com');
    expect(config.notifications.channels.whatsapp.enabled).toBe(true);
    expect(config.notifications.channels.whatsapp.phoneNumber).toBe('+1234567890');
    expect(config.notifications.channels.slack.enabled).toBe(true);
    expect(config.notifications.channels.slack.webhookUrl).toBe('https://hooks.slack.com/abc');
    expect(config.notifications.channels.slack.channel).toBe('#seo');
  });

  it('disables notifications when env vars not set', () => {
    const config = buildConfigFromEnv({ SITE_URL: 'sc-domain:x.com' });
    expect(config.notifications.channels.email.enabled).toBe(false);
    expect(config.notifications.channels.whatsapp.enabled).toBe(false);
    expect(config.notifications.channels.slack.enabled).toBe(false);
  });

  it('maps EMAIL_PROVIDER', () => {
    const config = buildConfigFromEnv({ SITE_URL: 'sc-domain:x.com', EMAIL_PROVIDER: 'sendgrid' });
    expect(config.email.provider).toBe('sendgrid');
  });

  it('does not include email section when no EMAIL_PROVIDER', () => {
    const config = buildConfigFromEnv({ SITE_URL: 'sc-domain:x.com' });
    expect(config.email).toBeUndefined();
  });

  it('maps pipeline env vars', () => {
    const config = buildConfigFromEnv({
      SITE_URL: 'sc-domain:x.com',
      ANALYTICS_RETENTION_DAYS: '180',
      CACHE_TTL_SECONDS: '600',
      EXTRACTION_TIMEOUT: '45000',
      AI_ANALYSIS_ENABLED: 'true',
    });

    expect(config.pipeline.retentionDays).toBe(180);
    expect(config.pipeline.cacheTtlSeconds).toBe(600);
    expect(config.pipeline.extractionTimeout).toBe(45000);
    expect(config.pipeline.aiAnalysisEnabled).toBe(true);
  });

  it('does not include pipeline section when no pipeline vars', () => {
    const config = buildConfigFromEnv({ SITE_URL: 'sc-domain:x.com' });
    expect(config.pipeline).toBeUndefined();
  });

  it('maps AI_ENGINE_URL', () => {
    const config = buildConfigFromEnv({
      SITE_URL: 'sc-domain:x.com',
      AI_ENGINE_URL: 'https://ai.example.com',
      AI_ENGINE: { fetch: () => {} }, // mock service binding
    });

    expect(config.ai.engineUrl).toBe('https://ai.example.com');
    expect(config.ai.useServiceBinding).toBe(true);
  });

  it('sets useServiceBinding=false when no service binding', () => {
    const config = buildConfigFromEnv({
      SITE_URL: 'sc-domain:x.com',
      AI_ENGINE_URL: 'https://ai.example.com',
    });

    expect(config.ai.useServiceBinding).toBe(false);
  });

  it('infers data sources from available credentials', () => {
    const config = buildConfigFromEnv({
      SITE_URL: 'sc-domain:x.com',
      GOOGLE_SEARCH_CONSOLE_CLIENT_ID: 'gsc-id',
      BING_WEBMASTER_API_KEY: 'bing-key',
      PAGESPEED_API_KEY: 'ps-key',
    });

    expect(config.dataSources.gsc).toBe(true);
    expect(config.dataSources.bing).toBe(true);
    expect(config.dataSources.pagespeed).toBe(true);
  });

  it('detects gsc from service account key', () => {
    const config = buildConfigFromEnv({
      SITE_URL: 'sc-domain:x.com',
      GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_KEY: 'some-key',
    });

    expect(config.dataSources.gsc).toBe(true);
  });

  it('maps auth method', () => {
    const config = buildConfigFromEnv({
      SITE_URL: 'sc-domain:x.com',
      GOOGLE_SEARCH_CONSOLE_AUTH_METHOD: 'service_account',
    });

    expect(config.credentials.gscAuthMethod).toBe('service_account');
  });

  it('defaults auth method to oauth', () => {
    const config = buildConfigFromEnv({ SITE_URL: 'sc-domain:x.com' });
    expect(config.credentials.gscAuthMethod).toBe('oauth');
  });

  it('maps NOTIFICATION_FREQUENCY', () => {
    const config = buildConfigFromEnv({
      SITE_URL: 'sc-domain:x.com',
      NOTIFICATION_FREQUENCY: 'weekly',
    });
    expect(config.notifications.frequency).toBe('weekly');
  });

  it('defaults NOTIFICATION_FREQUENCY to daily', () => {
    const config = buildConfigFromEnv({ SITE_URL: 'sc-domain:x.com' });
    expect(config.notifications.frequency).toBe('daily');
  });

  it('handles domain name to display name conversion', () => {
    const config = buildConfigFromEnv({ SITE_URL: 'sc-domain:my-cool-store.com' });
    expect(config.site.name).toBe('My Cool Store');
  });

  it('defaults siteId to default-site when no SITE_URL', () => {
    const config = buildConfigFromEnv({});
    expect(config.site.id).toBe('default-site');
  });
});
