import { test, expect } from '@playwright/test';

test.describe('Outbound workspace v2', () => {
    test.skip(process.env.E2E_OUTBOUND_V2 !== '1', 'Outbound V2 smoke test is opt-in until the route is deployed.');

    test('renders the dedicated outbound workspace', async ({ page }) => {
        await page.goto('/my/outbound', { waitUntil: 'domcontentloaded' });

        await expect(page.locator('main.outbound-workspace')).toBeVisible({ timeout: 15_000 });
        await expect(page.getByRole('heading', { name: /Outbound workspace/i })).toBeVisible();
        await expect(page.locator('.stats-grid .metric-card')).toHaveCount(6);
        await expect(page.locator('a[href*="/my/outbound/pending"]').first()).toBeVisible();
        await expect(page.locator('#outbound-primary-action')).toBeVisible();
    });
});