import { test, expect } from '@playwright/test';

// This test assumes you've injected a session cookie for the test user, e.g.
// __session=<uuid>
// Either use `scripts/inject-test-user.mjs` or set COOKIE_SESSION env var.

const SESSION_COOKIE = process.env.COOKIE_SESSION;
const TEST_EMAIL = process.env.TEST_EMAIL || 'clodoprod@gmail.com';

test.describe('E2E - cockpit with injected session', () => {
  test('loads cockpit when session cookie present', async ({ page, baseURL }) => {
    test.skip(!SESSION_COOKIE, 'No session cookie provided');

    await page.context().addCookies([{
      name: '__session',
      value: SESSION_COOKIE,
      domain: new URL(baseURL).hostname,
      path: '/',
      httpOnly: true,
      secure: true
    }]);

    const r = await page.goto('/my');
    expect(r.status()).toBe(200);
    await expect(page).toHaveTitle(/Visibility Cockpit/);
    await expect(page.locator('text="Sign in"')).not.toBeVisible();
    // Cockpit page loaded and no sign-in prompt shown is sufficient for this scaffold
  });
});
