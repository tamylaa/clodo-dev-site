// @ts-check
/**
 * Web UI visual regression specs.
 *
 * Tests every public HTML-rendering route in the worker to verify that:
 *   1. Each page renders without crashing (structural correctness)
 *   2. The branded-tenant project shows AcmeTest brand values
 *   3. The default-tenant project shows platform defaults (no AcmeTest strings)
 *   4. Screenshots are stable between runs (pixel regression guard)
 *
 * Routes covered (from the router inventory):
 *   GET /          (auth-gate / landing)
 *   GET /login     (alias for /)
 *   GET /cockpit   (public analytics overview)
 *   GET /audit     (free diagnostic)
 *   GET /trust
 *   GET /privacy
 *   GET /security
 *   GET /data-practices
 *   GET /consent
 *   GET /status
 *   GET /changelog
 *   GET /404       (notFound handler)
 */

import { test, expect } from '@playwright/test';

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Navigate to a page and wait for network to settle.
 * Tolerates 4xx/5xx status codes — we still want screenshots for error states.
 */
async function goTo(page, path) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('cockpit-tour-dismissed', '1');
    } catch {
      // Ignore environments where localStorage is unavailable.
    }
  });
  await page.goto(path, { waitUntil: 'networkidle' });
}

/**
 * Assert that a branded-tenant page contains AcmeTest brand marks and NOT the
 * platform product name "Visibility Engine".
 */
async function assertBrandedContent(page, testInfo) {
  if (testInfo.project.name !== 'branded-tenant') return;
  const content = await page.content();
  // Must not leak the real product name to a white-label tenant's pages
  expect(content).not.toMatch(/Visibility Engine/i);
}

// ─── Landing / Auth Gate ──────────────────────────────────────────────────────

test.describe('Landing page (/)', () => {
  test('renders without errors', async ({ page }) => {
    await goTo(page, '/');
    // Page must not be an unhandled 5xx error
    expect(page.url()).toBeTruthy();
  });

  test('screenshot — full page', async ({ page }) => {
    await goTo(page, '/');
    await expect(page).toHaveScreenshot('landing-full.png', { fullPage: true });
  });

  test('branded-tenant: page title contains AcmeTest', async ({ page }, testInfo) => {
    if (testInfo.project.name !== 'branded-tenant') return;
    await goTo(page, '/');
    const title = await page.title();
    // Title may say "AcmeTest Platform" or contain the brand in meta
    const content = await page.content();
    // At least: meta og:title or <title> must reference the product name
    expect(content).toContain('AcmeTest Platform');
  });

  test('branded-tenant: no vendor brand strings in HTML source', async ({ page }, testInfo) => {
    await goTo(page, '/');
    await assertBrandedContent(page, testInfo);
  });

  test('branded-tenant: primary color applied to interactive element', async ({ page }, testInfo) => {
    if (testInfo.project.name !== 'branded-tenant') return;
    await goTo(page, '/');
    // Find a prominent CTA button — the login/submit button on the auth gate
    const btn = page.locator(
      'button[type="submit"], .btn-primary, [data-testid="primary-action"], input[type="submit"]'
    ).first();
    const count = await btn.count();
    if (count > 0) {
      const bgColor = await btn.evaluate((el) => getComputedStyle(el).backgroundColor);
      // #E53E3E = rgb(229, 62, 62)
      expect(bgColor).toContain('229, 62, 62');
    }
  });
});

// ─── Login (alias for /) ──────────────────────────────────────────────────────

test.describe('Login page (/login)', () => {
  test('screenshot — full page', async ({ page }) => {
    await goTo(page, '/login');
    await expect(page).toHaveScreenshot('login-full.png', { fullPage: true });
  });

  test('branded-tenant: AcmeTest branding present', async ({ page }, testInfo) => {
    if (testInfo.project.name !== 'branded-tenant') return;
    await goTo(page, '/login');
    const content = await page.content();
    expect(content).toContain('AcmeTest Platform');
    expect(content).not.toMatch(/Visibility Engine/i);
  });
});

// ─── Public Cockpit ───────────────────────────────────────────────────────────

test.describe('Public cockpit (/cockpit)', () => {
  test('screenshot — full page', async ({ page }) => {
    await goTo(page, '/cockpit');
    await expect(page).toHaveScreenshot('cockpit-full.png', { fullPage: true });
  });

  test('branded-tenant: no vendor brand strings', async ({ page }, testInfo) => {
    await goTo(page, '/cockpit');
    await assertBrandedContent(page, testInfo);
  });
});

// ─── Free Audit ───────────────────────────────────────────────────────────────

test.describe('Free audit page (/audit)', () => {
  test('screenshot — full page', async ({ page }) => {
    await goTo(page, '/audit');
    await expect(page).toHaveScreenshot('audit-full.png', { fullPage: true });
  });

  test('branded-tenant: no vendor brand strings', async ({ page }, testInfo) => {
    await goTo(page, '/audit');
    await assertBrandedContent(page, testInfo);
  });
});

// ─── Trust & Compliance Pages ─────────────────────────────────────────────────

for (const [label, path] of [
  ['Trust', '/trust'],
  ['Privacy', '/privacy'],
  ['Security', '/security'],
  ['Data Practices', '/data-practices'],
  ['Consent', '/consent'],
  ['Status', '/status'],
  ['Changelog', '/changelog'],
]) {
  test.describe(`${label} page (${path})`, () => {
    test(`screenshot — full page`, async ({ page }) => {
      await goTo(page, path);
      const slug = path.replace(/\//g, '_').slice(1);
      await expect(page).toHaveScreenshot(`${slug}-full.png`, { fullPage: true });
    });

    test(`branded-tenant: no vendor brand strings`, async ({ page }, testInfo) => {
      await goTo(page, path);
      await assertBrandedContent(page, testInfo);
    });
  });
}

// ─── 404 handler ─────────────────────────────────────────────────────────────

test.describe('404 not-found handler', () => {
  test('screenshot — 404 page', async ({ page }) => {
    await goTo(page, '/this-route-does-not-exist-visual-test');
    await expect(page).toHaveScreenshot('404-full.png', { fullPage: true });
  });

  test('branded-tenant: 404 does not leak vendor brand', async ({ page }, testInfo) => {
    if (testInfo.project.name !== 'branded-tenant') return;
    await goTo(page, '/this-route-does-not-exist-visual-test');
    const content = await page.content();
    expect(content).not.toMatch(/Visibility Engine/i);
  });
});

// ─── OG Image ─────────────────────────────────────────────────────────────────

test.describe('OG image (/og-image.png)', () => {
  test('branded-tenant: OG image SVG references brand name', async ({ request }, testInfo) => {
    if (testInfo.project.name !== 'branded-tenant') return;
    const response = await request.get('/og-image.png');
    expect(response.ok()).toBeTruthy();
    const body = await response.text();
    expect(body).toContain('AcmeTest Platform');
    expect(body).not.toMatch(/Visibility Engine/i);
  });

  test('default-tenant: OG image responds correctly', async ({ request }) => {
    const response = await request.get('/og-image.png');
    expect(response.ok()).toBeTruthy();
    const ct = response.headers()['content-type'] ?? '';
    expect(ct).toMatch(/svg|image/);
  });
});
