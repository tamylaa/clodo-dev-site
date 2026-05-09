import { test, expect } from '@playwright/test';

test.describe('Outbound approval pending visual regression', () => {
    test('approval badge state keeps stable layout', async ({ page }) => {
        test.skip(process.env.E2E_APPROVAL_PENDING_ASSERT !== '1', 'Approval pending baseline is opt-in.');

        await page.goto('/my/settings', { waitUntil: 'networkidle' });

        const card = page.locator('#outbound-card');
        const pendingBadge = page.getByText(/awaiting review/i);

        await expect(card).toBeVisible();
        await expect(pendingBadge).toBeVisible();

        await page.waitForTimeout(800);

        await expect(card).toHaveScreenshot('outbound-approval-pending-card.png', {
            animations: 'disabled',
            caret: 'hide',
            maxDiffPixelRatio: 0.02,
            mask: [pendingBadge],
        });
    });
});
