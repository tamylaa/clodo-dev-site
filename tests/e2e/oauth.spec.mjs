import { test, expect } from '@playwright/test';

// Automated OAuth flow for a dedicated Google test account.
// REQUIRED (one of):
// - Set TEST_GOOGLE_EMAIL and TEST_GOOGLE_PASSWORD (risky; prefer storage state)
// - OR create a `storageState.json` file via Playwright login and set TEST_GOOGLE_STORAGE
//
// WARNING: Google may block automated sign-ins (CAPTCHA/2FA). The recommended
// approach is to create a dedicated low-privilege test account, disable 2FA,
// and generate a `storageState.json` by logging in once interactively and saving
// its state. Store credentials / storageState securely (CI secrets) and do not
// commit them to the repo.

const TEST_EMAIL = process.env.TEST_GOOGLE_EMAIL;
const TEST_PASSWORD = process.env.TEST_GOOGLE_PASSWORD;
const STORAGE = process.env.TEST_GOOGLE_STORAGE; // path to storageState.json

test.describe('E2E - OAuth flow (Google)', () => {
  test('connects via Google OAuth (interactive or storage state)', async ({ browser, page, context, baseURL }) => {
    // Skip if no auth method provided
    test.skip(!((TEST_EMAIL && TEST_PASSWORD) || STORAGE), 'No credentials or storageState provided');

    // If storage state provided, load it into a fresh context
    if (STORAGE) {
      const state = STORAGE;
      const newContext = await browser.newContext({ storageState: state });
      const p = await newContext.newPage();
      const r = await p.goto(`${baseURL}/my`);
      expect(r.status()).toBe(200);
      // Should land on cockpit without sign-in
      await expect(p.locator('text=Sign in')).not.toBeVisible();
      await newContext.close();
      return;
    }

    // Otherwise we will try to drive the Google login flow (less reliable)
    await page.goto('/my');
    // Click connect — selector may vary in your UI; adjust if needed
    await page.click('text=Connect with Google');

    // Wait for popup window (Google OAuth consent) — open in new popup
    const [popup] = await Promise.all([
      page.context().waitForEvent('page'),
      // The click above should have opened the popup
    ]);

    // Wait for Google email field
    await popup.waitForLoadState('domcontentloaded');

    // Fill email
    try {
      await popup.fill('input[type="email"]', TEST_EMAIL, { timeout: 10000 });
      await popup.click('button[id="identifierNext"]');
    } catch (e) {
      // Try alternate selector
      await popup.fill('input[name="identifier"]', TEST_EMAIL);
      await popup.click('button:has-text("Next")');
    }

    // Fill password
    try {
      await popup.waitForSelector('input[type="password"]', { timeout: 10000 });
      await popup.fill('input[type="password"]', TEST_PASSWORD);
      await popup.click('button[id="passwordNext"]');
    } catch (e) {
      // Some Google flows require extra waits — attempt generic selectors
      await popup.fill('input[name="password"]', TEST_PASSWORD);
      await popup.click('button:has-text("Next")');
    }

    // Consent screen — click Allow/Continue if present
    try {
      await popup.waitForSelector('button:has-text("Allow"), button:has-text("Continue"), button:has-text("Accept")', { timeout: 5000 });
      await popup.click('button:has-text("Allow"), button:has-text("Continue"), button:has-text("Accept")');
    } catch (e) {
      // Consent not present or already authorized
    }

    // Wait for redirect back to our domain
    await popup.waitForLoadState('networkidle');
    // Close popup
    try { await popup.close(); } catch {}

    // Verify cockpit loads in main page (may show loading interstitial)
    await page.waitForLoadState('networkidle');
    await expect(page).toHaveTitle(/Visibility Cockpit/);
    await expect(page.locator('text=Sign in')).not.toBeVisible();
  }, { timeout: 120_000 });
});
