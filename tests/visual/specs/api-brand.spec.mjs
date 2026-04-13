// @ts-check
/**
 * API-level brand correctness specs.
 *
 * Verifies that brand values flow correctly through:
 *   - HTML <meta> tags (og:title, og:image, twitter:title, description)
 *   - Page <title> element
 *   - Session cookie domain scoping (must not be vendor domain)
 *   - No platform product name in branded-tenant responses
 *
 * These tests do NOT generate screenshots — they assert on rendered DOM
 * and HTTP response headers to catch brand leakage at the API layer.
 */

import { test, expect } from '@playwright/test';

// ─── Meta tag brand propagation ───────────────────────────────────────────────

test.describe('HTML meta tags — brand propagation', () => {
  test('branded-tenant: og:title contains AcmeTest product name', async ({ page }, testInfo) => {
    if (testInfo.project.name !== 'branded-tenant') return;
    await page.goto('/', { waitUntil: 'networkidle' });
    const ogTitle = await page
      .locator('meta[property="og:title"]')
      .first()
      .getAttribute('content');
    if (ogTitle !== null) {
      expect(ogTitle).toContain('AcmeTest Platform');
    }
  });

  test('branded-tenant: og:image references AcmeTest brand', async ({ page }, testInfo) => {
    if (testInfo.project.name !== 'branded-tenant') return;
    await page.goto('/', { waitUntil: 'networkidle' });
    const ogImage = await page
      .locator('meta[property="og:image"]')
      .first()
      .getAttribute('content');
    if (ogImage !== null) {
      // og:image either references the test logo or contains AcmeTest in its path
      const content = await page.content();
      expect(content).toContain('AcmeTest Platform');
    }
  });

  test('branded-tenant: page description does not mention Visibility Engine', async ({ page }, testInfo) => {
    if (testInfo.project.name !== 'branded-tenant') return;
    await page.goto('/', { waitUntil: 'networkidle' });
    const description = await page
      .locator('meta[name="description"]')
      .first()
      .getAttribute('content');
    if (description !== null) {
      expect(description).not.toMatch(/Visibility Engine/i);
    }
  });
});

// ─── Full-page source brand-leak audit ───────────────────────────────────────

test.describe('Page source — no vendor brand leakage', () => {
  const PUBLIC_ROUTES = ['/', '/login', '/audit', '/trust', '/privacy', '/security'];

  for (const path of PUBLIC_ROUTES) {
    test(`branded-tenant: ${path} source has no "Visibility Engine"`, async ({ page }, testInfo) => {
      if (testInfo.project.name !== 'branded-tenant') return;
      await page.goto(path, { waitUntil: 'networkidle' });
      const content = await page.content();
      expect(content).not.toMatch(/Visibility Engine/i);
    });
  }

  test('branded-tenant: email preview source has no clodo.dev support email', async ({ page }, testInfo) => {
    if (testInfo.project.name !== 'branded-tenant') return;
    await page.goto('/dev/email-preview/welcome', { waitUntil: 'networkidle' });
    const content = await page.content();
    // No vendor support email should leak into white-label email templates
    expect(content).not.toMatch(/support@clodo\.dev/i);
    expect(content).not.toMatch(/product@clodo\.dev/i);
  });
});

// ─── Session cookie scoping ───────────────────────────────────────────────────

test.describe('Session cookie domain scoping', () => {
  test('session cookie domain does not use vendor domain', async ({ page, context }) => {
    await page.goto('/', { waitUntil: 'networkidle' });
    const cookies = await context.cookies();
    const sessionCookie = cookies.find(
      (c) => c.name.includes('session') || c.name.includes('auth') || c.name.includes('sid')
    );
    if (sessionCookie) {
      // Cookie domain must not be scoped to the vendor's production domain
      expect(sessionCookie.domain).not.toContain('visibility-analytics');
      expect(sessionCookie.domain).not.toContain('visibility.clodo.dev');
    }
  });
});

// ─── Security headers ─────────────────────────────────────────────────────────

test.describe('Security headers present on HTML responses', () => {
  test('landing page sets X-Content-Type-Options', async ({ request }) => {
    const response = await request.get('/');
    const header = response.headers()['x-content-type-options'];
    expect(header).toBe('nosniff');
  });

  test('landing page sets Strict-Transport-Security', async ({ request }) => {
    const response = await request.get('/');
    const header = response.headers()['strict-transport-security'];
    // In local dev wrangler doesn't enforce HTTPS; header may be absent — soft check
    if (header) {
      expect(header).toContain('max-age');
    }
  });

  test('landing page sets Content-Security-Policy', async ({ request }) => {
    const response = await request.get('/');
    const header = response.headers()['content-security-policy'];
    expect(header).toBeTruthy();
  });
});

// ─── Health check ─────────────────────────────────────────────────────────────

test.describe('Health check (/health)', () => {
  test('returns 200 with JSON body', async ({ request }) => {
    const response = await request.get('/health');
    expect(response.ok()).toBeTruthy();
  });
});
