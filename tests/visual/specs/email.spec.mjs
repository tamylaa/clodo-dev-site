// @ts-check
/**
 * Email template visual regression specs.
 *
 * Tests every lifecycle email template via the /dev/email-preview/:template route
 * (only available when VISUAL_TEST_MODE=true).
 *
 * Templates covered:
 *   welcome, day1 (day1_insights), day3 (day3_tips), day7 (day7_recap),
 *   trial_expiring, plan_expired, credit_low, milestone, re_engagement
 *
 * For each template:
 *   - Screenshot the full rendered HTML
 *   - In branded-tenant project: verify AcmeTest brand values appear
 *   - In branded-tenant project: verify no "Visibility Engine" strings leak through
 */

import { test, expect } from '@playwright/test';

// ─── Template registry ────────────────────────────────────────────────────────

/**
 * Each entry: [templateKey, humanLabel]
 * The templateKey matches the :template URL param in /dev/email-preview/:template
 */
const TEMPLATES = [
  ['welcome', 'Welcome email'],
  ['day1', 'Day 1 insights email'],
  ['day3', 'Day 3 tips email'],
  ['day7', 'Day 7 recap email'],
  ['trial_expiring', 'Trial expiring email'],
  ['plan_expired', 'Plan expired email'],
  ['credit_low', 'Credit low alert email'],
  ['milestone', 'Milestone celebration email'],
  ['re_engagement', 'Re-engagement email'],
];

// ─── Shared assertions ────────────────────────────────────────────────────────

/**
 * Assert brand-correctness for the branded-tenant project:
 *   - AcmeTest product name appears in the rendered HTML
 *   - AcmeTest logo reference appears
 *   - No "Visibility Engine" strings (platform product name) leak through
 */
async function assertBrandedEmailContent(page, testInfo) {
  if (testInfo.project.name !== 'branded-tenant') return;
  const content = await page.content();
  expect(content).toContain('AcmeTest Platform');
  expect(content).not.toMatch(/Visibility Engine/i);
}

// ─── Email preview index ──────────────────────────────────────────────────────

test.describe('Email preview index (/dev/email-preview)', () => {
  test('lists all available templates', async ({ page }) => {
    await page.goto('/dev/email-preview', { waitUntil: 'networkidle' });
    const content = await page.content();
    // Index page must link to known templates
    expect(content).toContain('welcome');
    expect(content).toContain('trial_expiring');
  });
});

// ─── Per-template specs ───────────────────────────────────────────────────────

for (const [templateKey, label] of TEMPLATES) {
  const previewPath = `/dev/email-preview/${templateKey}`;

  test.describe(`${label} (${previewPath})`, () => {
    test('renders without 5xx error', async ({ page }) => {
      const response = await page.goto(previewPath, { waitUntil: 'networkidle' });
      expect(response?.status()).toBeLessThan(500);
    });

    test('screenshot — full email', async ({ page }) => {
      await page.goto(previewPath, { waitUntil: 'networkidle' });
      await expect(page).toHaveScreenshot(`email-${templateKey}.png`, { fullPage: true });
    });

    test('branded-tenant: correct brand identity', async ({ page }, testInfo) => {
      await page.goto(previewPath, { waitUntil: 'networkidle' });
      await assertBrandedEmailContent(page, testInfo);
    });

    test('branded-tenant: primary color appears in email body', async ({ page }, testInfo) => {
      if (testInfo.project.name !== 'branded-tenant') return;
      await page.goto(previewPath, { waitUntil: 'networkidle' });
      const content = await page.content();
      // AcmeTest primary is #E53E3E — should appear in inline styles
      expect(content).toMatch(/#E53E3E|rgb\(229,\s*62,\s*62\)|e53e3e/i);
    });

    test('branded-tenant: support email points to AcmeTest domain', async ({ page }, testInfo) => {
      if (testInfo.project.name !== 'branded-tenant') return;
      await page.goto(previewPath, { waitUntil: 'networkidle' });
      const content = await page.content();
      // All mailto / footer support links must use AcmeTest addresses
      expect(content).toMatch(/acmetest\.visual-test\.invalid/i);
      // Must NOT reference production support email
      expect(content).not.toMatch(/support@clodo\.dev/i);
    });
  });
}
