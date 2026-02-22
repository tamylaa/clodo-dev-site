import { describe, it, expect } from 'vitest'
import {
  buildWelcomeEmail,
  buildDay1Email,
  buildDay3Email,
  buildDay7Email,
  buildTrialExpiringEmail,
  buildPlanExpiredEmail,
  buildCreditLowEmail,
  buildMilestoneEmail,
  buildReEngagementEmail,
} from '../../src/notifications/lifecycle-emails.mjs'

const baseOpts = {
  email: 'user@test.com',
  cockpitUrl: 'https://app.clodo.dev/my',
  billingUrl: 'https://app.clodo.dev/my/billing',
  settingsUrl: 'https://app.clodo.dev/my/settings',
};

describe('Lifecycle Email Templates', () => {
  // Shared assertions for every template
  function assertValidEmail(result, expectedSubjectContains) {
    expect(result).toHaveProperty('subject');
    expect(result).toHaveProperty('html');
    expect(result).toHaveProperty('text');
    expect(typeof result.subject).toBe('string');
    expect(typeof result.html).toBe('string');
    expect(typeof result.text).toBe('string');
    expect(result.subject.length).toBeGreaterThan(0);
    expect(result.html.length).toBeGreaterThan(100); // Should be real HTML
    expect(result.text.length).toBeGreaterThan(20);
    if (expectedSubjectContains) {
      expect(result.subject.toLowerCase()).toContain(expectedSubjectContains.toLowerCase());
    }
    // HTML structural checks
    expect(result.html).toContain('<!DOCTYPE html');
    expect(result.html).toContain('</html>');
    // Should have support/contact info in footer
    expect(result.html.toLowerCase()).toContain('support');
  }

  describe('buildWelcomeEmail', () => {
    it('should produce valid email with subject, html, text', () => {
      const result = buildWelcomeEmail({ ...baseOpts, trialActivated: true, credits: 20 });
      assertValidEmail(result, 'welcome');
    });

    it('should include cockpit URL in HTML', () => {
      const result = buildWelcomeEmail(baseOpts);
      expect(result.html).toContain(baseOpts.cockpitUrl);
    });

    it('should mention credits', () => {
      const result = buildWelcomeEmail({ ...baseOpts, credits: 20 });
      expect(result.html).toContain('20');
    });

    it('should include settings link', () => {
      const result = buildWelcomeEmail(baseOpts);
      expect(result.html).toContain(baseOpts.settingsUrl);
    });
  });

  describe('buildDay1Email', () => {
    it('should produce valid email', () => {
      const result = buildDay1Email({
        ...baseOpts,
        topKeywords: ['seo tools', 'visibility'],
        totalImpressions: 5000,
      });
      assertValidEmail(result);
    });

    it('should include keyword data when provided', () => {
      const result = buildDay1Email({
        ...baseOpts,
        topKeywords: [{ query: 'test keyword', position: 5.2, clicks: 100 }],
        totalImpressions: 1000,
      });
      expect(result.html).toContain('test keyword');
    });

    it('should work with empty keywords', () => {
      const result = buildDay1Email({ ...baseOpts, topKeywords: [], totalImpressions: 0 });
      assertValidEmail(result);
    });
  });

  describe('buildDay3Email', () => {
    it('should produce valid email', () => {
      const result = buildDay3Email({
        ...baseOpts,
        creditsUsed: 5,
        creditsRemaining: 15,
      });
      assertValidEmail(result);
    });

    it('should show credits remaining', () => {
      const result = buildDay3Email({ ...baseOpts, creditsRemaining: 12 });
      expect(result.html).toContain('12');
    });
  });

  describe('buildDay7Email', () => {
    it('should produce valid email', () => {
      const result = buildDay7Email({
        ...baseOpts,
        trialDaysLeft: 7,
        creditsRemaining: 10,
        impressionsDelta: 150,
        clicksDelta: 25,
      });
      assertValidEmail(result);
    });

    it('should include billing URL for upgrade nudge', () => {
      const result = buildDay7Email({ ...baseOpts, trialDaysLeft: 7 });
      expect(result.html).toContain(baseOpts.billingUrl);
    });
  });

  describe('buildTrialExpiringEmail', () => {
    it('should produce valid email with urgency', () => {
      const result = buildTrialExpiringEmail({
        ...baseOpts,
        daysLeft: 3,
        creditsRemaining: 5,
        keywordsTracked: 42,
      });
      assertValidEmail(result);
    });

    it('should mention days left', () => {
      const result = buildTrialExpiringEmail({ ...baseOpts, daysLeft: 1 });
      expect(result.html).toContain('1');
    });
  });

  describe('buildPlanExpiredEmail', () => {
    it('should produce valid email', () => {
      const result = buildPlanExpiredEmail({
        ...baseOpts,
        planName: 'trial',
      });
      assertValidEmail(result);
    });

    it('should include upgrade CTA', () => {
      const result = buildPlanExpiredEmail({ ...baseOpts });
      expect(result.html).toContain(baseOpts.billingUrl);
    });
  });

  describe('buildCreditLowEmail', () => {
    it('should produce valid email', () => {
      const result = buildCreditLowEmail({
        ...baseOpts,
        creditsRemaining: 3,
      });
      assertValidEmail(result);
    });

    it('should mention remaining credits', () => {
      const result = buildCreditLowEmail({ ...baseOpts, creditsRemaining: 2 });
      expect(result.html).toContain('2');
    });
  });

  describe('buildMilestoneEmail', () => {
    it('should produce valid email', () => {
      const result = buildMilestoneEmail({
        ...baseOpts,
        milestone: '1000 impressions',
        value: 1000,
      });
      assertValidEmail(result);
    });

    it('should mention the milestone', () => {
      const result = buildMilestoneEmail({ ...baseOpts, milestone: '5000 clicks', value: 5000 });
      expect(result.html).toContain('5000');
    });
  });

  describe('buildReEngagementEmail', () => {
    it('should produce valid email', () => {
      const result = buildReEngagementEmail(baseOpts);
      assertValidEmail(result);
    });

    it('should include re-engagement CTA to cockpit', () => {
      const result = buildReEngagementEmail(baseOpts);
      expect(result.html).toContain(baseOpts.cockpitUrl);
    });
  });

  // ── Cross-template consistency ──
  describe('Cross-template consistency', () => {
    const builders = [
      ['welcome', () => buildWelcomeEmail(baseOpts)],
      ['day1', () => buildDay1Email({ ...baseOpts, topKeywords: [{ query: 'test', position: 1, clicks: 10 }], totalImpressions: 100 })],
      ['day3', () => buildDay3Email(baseOpts)],
      ['day7', () => buildDay7Email(baseOpts)],
      ['trialExpiring', () => buildTrialExpiringEmail(baseOpts)],
      ['planExpired', () => buildPlanExpiredEmail(baseOpts)],
      ['creditLow', () => buildCreditLowEmail(baseOpts)],
      ['milestone', () => buildMilestoneEmail({ ...baseOpts, milestone: 'test', value: 1 })],
      ['reEngagement', () => buildReEngagementEmail(baseOpts)],
    ];

    it.each(builders)('%s template should return {subject, html, text}', (_name, builder) => {
      const result = builder();
      expect(result).toHaveProperty('subject');
      expect(result).toHaveProperty('html');
      expect(result).toHaveProperty('text');
    });

    it.each(builders)('%s template should have responsive meta viewport', (_name, builder) => {
      const result = builder();
      expect(result.html).toContain('viewport');
    });

    it.each(builders)('%s template text should not contain HTML tags', (_name, builder) => {
      const result = builder();
      // Plain text version should be free of HTML markup
      expect(result.text).not.toMatch(/<\/?[a-z][^>]*>/i);
    });
  });
});
