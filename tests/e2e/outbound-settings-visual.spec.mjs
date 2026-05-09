import { test, expect } from '@playwright/test';

test.describe('Outbound settings visual regression', () => {
    test('outbound card keeps stable layout', async ({ page }) => {
        await page.goto('/my/settings', { waitUntil: 'networkidle' });

        const card = page.locator('#outbound-card');
        await expect(card).toBeVisible();

        // Capture a stable visual region (heading + funnel) to avoid
        // account-state-dependent card height drift.
        const hasFunnelBar = (await page.locator('#outbound-card .funnel-bar').count()) > 0;
        const stableRegion = hasFunnelBar
            ? page.locator('#outbound-card .funnel-bar').first()
            : card;
        await expect(stableRegion).toBeVisible();

        // Wait for scripts to finish attaching toggle handlers and dynamic state.
        await page.waitForTimeout(800);

        await expect(stableRegion).toHaveScreenshot('outbound-settings-stable-region.png', {
            animations: 'disabled',
            caret: 'hide',
            maxDiffPixelRatio: 0.02,
        });
    });
});
