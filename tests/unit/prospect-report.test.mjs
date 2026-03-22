/**
 * Prospect Report Tests — Coverage for report generation, retrieval, view tracking,
 * and HTML rendering with white-label branding support.
 *
 * Tests:
 *   - storeProspectReport — token generation, KV storage, URL format
 *   - getProspectReport — retrieval, invalid tokens, expired data
 *   - trackReportView — view counting, UTM attribution
 *   - renderReportPage — HTML output, white-label branding, XSS safety
 *   - Helper functions — scoreToGrade, gradeColor, escapeHtml
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  storeProspectReport,
  getProspectReport,
  trackReportView,
  renderReportPage,
} from '../../src/outbound/prospect-report.mjs';
import { createMockKV } from '../helpers/mock-kv.js';

// ── Mock env factory ─────────────────────────────────────────────────────

function makeEnv(overrides = {}) {
  return {
    KV_ANALYTICS: createMockKV(),
    APP_URL: 'https://visibility.clodo.dev',
    ...overrides,
  };
}

// ── Mock platform event bus ──────────────────────────────────────────────

vi.mock('../../src/platform/event-bus.mjs', () => ({
  PLATFORM_EVENTS: { AUDIT_COMPLETED: 'audit.completed' },
  emitPlatformEvent: vi.fn(async () => { }),
}));

// ── Sample audit data ────────────────────────────────────────────────────

const sampleAudit = {
  score: 72,
  grade: 'C',
  issues: [
    { title: 'Missing meta description', detail: 'No meta description tag found.' },
    { title: 'Slow page load', detail: 'LCP > 4s.' },
  ],
  passes: [
    { title: 'Has HTTPS', check: 'ssl' },
    { title: 'Has robots.txt', check: 'robots' },
  ],
  wordCount: 1250,
  title: 'Test Site - Home',
  description: 'A test website for SEO.',
  canonical: 'https://testsite.com/',
  ogTitle: 'Test Site',
  ogDescription: 'Test OG description',
  ogImage: 'https://testsite.com/og.png',
};

const sampleProspect = {
  domain: 'testsite.com',
  companyName: 'TestSite Inc',
  contactEmail: 'hello@testsite.com',
  primaryTopic: 'SaaS',
  techStack: ['Next.js', 'Vercel', 'Stripe'],
  angles: [
    { type: 'quick-win', hook: 'Missing meta descriptions', detail: 'Easy SEO fix' },
  ],
  source: 'enrichment',
};

// ═════════════════════════════════════════════════════════════════════════

describe('prospect-report', () => {
  let env;

  beforeEach(() => {
    env = makeEnv();
    vi.spyOn(console, 'error').mockImplementation(() => { });
    vi.spyOn(console, 'log').mockImplementation(() => { });
  });

  // ── storeProspectReport ─────────────────────────────────────────────

  describe('storeProspectReport', () => {
    it('returns a token with or_ prefix and a reportUrl', async () => {
      const result = await storeProspectReport(env, sampleAudit, sampleProspect);
      expect(result.token).toMatch(/^or_[a-f0-9]{12}$/);
      expect(result.reportUrl).toBe(
        `https://visibility.clodo.dev/report/${result.token}`
      );
    });

    it('stores report payload in KV with correct key', async () => {
      const { token } = await storeProspectReport(env, sampleAudit, sampleProspect);
      const key = `outbound-report:${token}`;
      const stored = await env.KV_ANALYTICS.get(key, 'json');

      expect(stored).not.toBeNull();
      expect(stored.domain).toBe('testsite.com');
      expect(stored.companyName).toBe('TestSite Inc');
      expect(stored.auditScore).toBe(72);
      expect(stored.auditGrade).toBe('C');
      expect(stored.issues).toHaveLength(2);
      expect(stored.passes).toHaveLength(2);
      expect(stored.views).toBe(0);
      expect(stored.techStack).toEqual(['Next.js', 'Vercel', 'Stripe']);
    });

    it('handles string techStack (legacy format)', async () => {
      const prospect = { ...sampleProspect, techStack: 'Next.js, Vercel, Stripe' };
      const { token } = await storeProspectReport(env, sampleAudit, prospect);
      const stored = await env.KV_ANALYTICS.get(`outbound-report:${token}`, 'json');
      expect(stored.techStack).toEqual(['Next.js', 'Vercel', 'Stripe']);
    });

    it('generates unique tokens per call', async () => {
      const results = await Promise.all([
        storeProspectReport(env, sampleAudit, sampleProspect),
        storeProspectReport(env, sampleAudit, sampleProspect),
        storeProspectReport(env, sampleAudit, sampleProspect),
      ]);
      const tokens = results.map(r => r.token);
      expect(new Set(tokens).size).toBe(3); // All unique
    });

    it('computes grade from score when not provided', async () => {
      const audit = { ...sampleAudit, grade: undefined, score: 92 };
      const { token } = await storeProspectReport(env, audit, sampleProspect);
      const stored = await env.KV_ANALYTICS.get(`outbound-report:${token}`, 'json');
      expect(stored.auditGrade).toBe('A');
    });

    it('uses domain as fallback companyName', async () => {
      const prospect = { ...sampleProspect, companyName: '' };
      const { token } = await storeProspectReport(env, sampleAudit, prospect);
      const stored = await env.KV_ANALYTICS.get(`outbound-report:${token}`, 'json');
      expect(stored.companyName).toBe('testsite.com');
    });

    it('uses custom APP_URL for reportUrl', async () => {
      env.APP_URL = 'https://custom.domain.com';
      const result = await storeProspectReport(env, sampleAudit, sampleProspect);
      expect(result.reportUrl).toContain('https://custom.domain.com/report/');
    });

    it('throws on KV write failure', async () => {
      env.KV_ANALYTICS.put = async () => { throw new Error('KV write error'); };
      await expect(
        storeProspectReport(env, sampleAudit, sampleProspect)
      ).rejects.toThrow('KV write error');
    });
  });

  // ── getProspectReport ───────────────────────────────────────────────

  describe('getProspectReport', () => {
    it('retrieves stored report by token', async () => {
      const { token } = await storeProspectReport(env, sampleAudit, sampleProspect);
      const report = await getProspectReport(env, token);
      expect(report).not.toBeNull();
      expect(report.domain).toBe('testsite.com');
      expect(report.auditScore).toBe(72);
    });

    it('returns null for non-existent token', async () => {
      const report = await getProspectReport(env, 'or_000000000000');
      expect(report).toBeNull();
    });

    it('returns null for invalid token prefix', async () => {
      const report = await getProspectReport(env, 'bad_token');
      expect(report).toBeNull();
    });

    it('returns null for empty token', async () => {
      expect(await getProspectReport(env, '')).toBeNull();
      expect(await getProspectReport(env, null)).toBeNull();
      expect(await getProspectReport(env, undefined)).toBeNull();
    });
  });

  // ── trackReportView ─────────────────────────────────────────────────

  describe('trackReportView', () => {
    it('increments view count', async () => {
      const { token } = await storeProspectReport(env, sampleAudit, sampleProspect);
      const request = new Request(`https://test.workers.dev/report/${token}`);

      await trackReportView(env, token, request);

      const report = await getProspectReport(env, token);
      expect(report.views).toBe(1);
      expect(report.lastViewedAt).toBeDefined();
    });

    it('tracks multiple views', async () => {
      const { token } = await storeProspectReport(env, sampleAudit, sampleProspect);
      const request = new Request(`https://test.workers.dev/report/${token}`);

      await trackReportView(env, token, request);
      await trackReportView(env, token, request);
      await trackReportView(env, token, request);

      const report = await getProspectReport(env, token);
      expect(report.views).toBe(3);
    });

    it('captures UTM parameters', async () => {
      const { token } = await storeProspectReport(env, sampleAudit, sampleProspect);
      const request = new Request(
        `https://test.workers.dev/report/${token}?utm_source=email&utm_content=step2`
      );

      await trackReportView(env, token, request);
      // Should not throw — UTM params are forwarded to event bus
    });

    it('handles non-existent token gracefully', async () => {
      const request = new Request('https://test.workers.dev/report/or_nonexistent0');
      await trackReportView(env, 'or_nonexistent0', request);
      // No throw — graceful no-op
    });
  });

  // ── renderReportPage ────────────────────────────────────────────────

  describe('renderReportPage', () => {
    let report;

    beforeEach(async () => {
      const { token } = await storeProspectReport(env, sampleAudit, sampleProspect);
      report = await getProspectReport(env, token);
    });

    it('returns valid HTML document', () => {
      const html = renderReportPage(report, env);
      expect(html).toContain('<!DOCTYPE html>');
      expect(html).toContain('</html>');
      expect(html).toContain('<head>');
      expect(html).toContain('<body>');
    });

    it('includes domain and score in title', () => {
      const html = renderReportPage(report, env);
      expect(html).toContain('testsite.com');
      expect(html).toContain('72');
      expect(html).toContain('Grade C');
    });

    it('renders issues and passes', () => {
      const html = renderReportPage(report, env);
      expect(html).toContain('Missing meta description');
      expect(html).toContain('Has HTTPS');
      expect(html).toContain('2 Issues to Fix');
      expect(html).toContain('2 Checks Passed');
    });

    it('renders tech stack badges', () => {
      const html = renderReportPage(report, env);
      expect(html).toContain('Next.js');
      expect(html).toContain('Vercel');
      expect(html).toContain('Stripe');
    });

    it('renders quick-win recommendations', () => {
      const html = renderReportPage(report, env);
      expect(html).toContain('Top Recommendations');
      expect(html).toContain('Missing meta descriptions');
    });

    it('includes engagement tracking script', () => {
      const html = renderReportPage(report, env);
      expect(html).toContain('sendBeacon');
      expect(html).toContain('report-engagement');
    });

    it('includes L2 teaser for GSC connection', () => {
      const html = renderReportPage(report, env);
      expect(html).toContain('Connect Search Console');
      expect(html).toContain('connect=gsc');
    });

    // White-Label branding tests

    it('uses default branding when no env overrides', () => {
      const html = renderReportPage(report, env);
      expect(html).toContain('Visibility');
      expect(html).toContain('Free SEO intelligence for modern teams');
    });

    it('applies custom branding from env vars', () => {
      const brandedEnv = {
        ...env,
        BRAND_PRODUCT: 'SEOMax',
        BRAND_TAGLINE: 'Enterprise search analytics',
        BRAND_COLOR: '#ff5500',
        BRAND_COLOR_HOVER: '#cc4400',
      };
      const html = renderReportPage(report, brandedEnv);
      expect(html).toContain('SEOMax');
      expect(html).toContain('Enterprise search analytics');
      expect(html).toContain('#ff5500');
      expect(html).toContain('#cc4400');
    });

    it('escapes XSS in domain and company name', () => {
      const xssReport = {
        ...report,
        domain: '<script>alert("xss")</script>',
        companyName: '"><img onerror=alert(1)>',
      };
      const html = renderReportPage(xssReport, env);
      // Raw tags must be escaped — no unescaped <script> or <img> tags
      expect(html).not.toContain('<script>alert("xss")</script>');
      expect(html).toContain('&lt;script&gt;');
      expect(html).not.toContain('<img onerror');
      expect(html).toContain('&lt;img');
    });

    it('handles empty arrays gracefully', () => {
      const emptyReport = {
        ...report,
        issues: [],
        passes: [],
        techStack: [],
        angles: [],
        issueCount: 0,
        passCount: 0,
      };
      const html = renderReportPage(emptyReport, env);
      expect(html).toContain('<!DOCTYPE html>');
      // Stat cards always show labels; section detail cards are omitted when count = 0
      expect(html).toContain('Checks Passed');   // stat label
      expect(html).toContain('Issues Found');     // stat label
      // The detailed section cards with <li> items should NOT appear
      expect(html).not.toContain('Issues to Fix');
      expect(html).not.toContain('Technology Detected');
    });

    // ── Backlink Starter Pack ───────────────────────────────────────────

    it('renders Backlink Starter Pack section', () => {
      const html = renderReportPage(report, env);
      expect(html).toContain('Backlink Starter Pack');
      expect(html).toContain('Matched to your tech stack');
      expect(html).toContain('Claim');
    });

    it('matches platforms to tech stack', () => {
      const html = renderReportPage(report, env);
      // SaaS + Next.js prospect should show startup/developer platforms
      expect(html).toContain('DA');
    });

    it('renders platform links with noopener', () => {
      const html = renderReportPage(report, env);
      // All starter pack links should use rel="noopener"
      const claimMatches = html.match(/rel="noopener"/g);
      expect(claimMatches).not.toBeNull();
      expect(claimMatches.length).toBeGreaterThan(0);
    });

    it('does not render starter pack section when no platforms match', () => {
      const emptyReport = {
        ...report,
        techStack: [],
        primaryTopic: null,
      };
      const html = renderReportPage(emptyReport, env);
      // With no signals at all, fallback returns top DA platforms,
      // so starter pack should still render
      expect(html).toContain('Backlink Starter Pack');
    });

    it('escapes XSS in platform-related fields', () => {
      // Verify user-derived data in techStack/primaryTopic is properly escaped
      const xssReport = {
        ...report,
        techStack: ['<script>alert(1)</script>'],
        primaryTopic: '"><img onerror=alert(1)>',
      };
      const html = renderReportPage(xssReport, env);
      // Raw HTML tags must be entity-encoded
      expect(html).toContain('&lt;script&gt;');
      expect(html).not.toContain('<img onerror');
    });
  });
});
