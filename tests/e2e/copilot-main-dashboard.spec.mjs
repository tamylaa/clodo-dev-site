/**
 * E2E Tests - Copilot Main Dashboard (/my)
 *
 * Validates Copilot in the main authenticated dashboard path:
 * - /my loads with dashboard shell and Copilot tab
 * - Copilot narrative sections are visible
 * - Factor cards render and open drilldown
 * - Copilot view keeps a visual baseline
 *
 * Run:
 *   npx playwright test --config tests/e2e/playwright.config.mjs tests/e2e/copilot-main-dashboard.spec.mjs
 */

import { test, expect } from '@playwright/test';

const FACTOR_CARD_SELECTOR = '.cp-factor-card[data-scoring-category]';

async function loadMainDashboard(page) {
    await page.goto('/my', { waitUntil: 'domcontentloaded', timeout: 25000 });

    const redirectedToAuth = await page.evaluate(() => {
        const url = window.location.pathname + window.location.search;
        return /\/login|\/auth/i.test(url);
    });

    if (redirectedToAuth) {
        throw new Error('Expected /my dashboard, but request redirected to auth flow.');
    }

    await page.waitForFunction(
        () => Boolean(document.querySelector('#tab-copilot') || document.querySelector('#view-copilot')),
        { timeout: 12000 }
    );
}

async function dismissTourIfPresent(page) {
    const selectors = [
        'text=Skip tour',
        '[data-tour-close]',
        '.tour-close',
        '[aria-label="Close tour"]',
        'button:has-text("Skip")',
        '.popover-close',
    ];

    for (const selector of selectors) {
        const target = page.locator(selector).first();
        if (await target.count().catch(() => 0)) {
            await target.click({ force: true }).catch(() => { });
            await page.waitForTimeout(250);
        }
    }

    await page
        .evaluate(() => {
            const overlay = document.getElementById('tour-overlay');
            if (overlay) overlay.remove();
            document.querySelectorAll('.tour-backdrop').forEach((el) => el.remove());
        })
        .catch(() => { });
}

async function openCopilotView(page) {
    const copilotTab = page.locator('#tab-copilot').first();
    if (await copilotTab.count().then((count) => count > 0)) {
        await copilotTab.click({ force: true }).catch(() => { });
    }

    await page.waitForFunction(() => {
        const view = document.getElementById('view-copilot');
        if (!view) return false;
        return view.classList.contains('active') || view.getAttribute('aria-hidden') !== 'true';
    });
}

test.describe('Copilot Main Dashboard (/my)', () => {
    test('main /my loads Copilot shell and tab', async ({ page }) => {
        await loadMainDashboard(page);
        await dismissTourIfPresent(page);
        await openCopilotView(page);

        await expect(page.locator('#tab-copilot').first()).toBeVisible();
        await expect(page.locator('#view-copilot').first()).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Copilot' }).first()).toBeVisible();
    });

    test('Copilot main sections are present', async ({ page }) => {
        await loadMainDashboard(page);
        await dismissTourIfPresent(page);
        await openCopilotView(page);

        const headings = [
            'What this actually means for you',
            'Surface Area Reminder',
            'Distribution Surface Registry',
            'Dual-Journey Stage Map',
            'Flywheel Momentum',
            'Your Judgment Calls',
            'Proof of Audience Progress',
        ];

        for (const text of headings) {
            await expect(page.getByRole('heading', { name: text }).first()).toBeVisible();
        }
    });

    test('factor cards render and drilldown opens on /my', async ({ page }) => {
        await loadMainDashboard(page);
        await dismissTourIfPresent(page);
        await openCopilotView(page);

        const cards = page.locator(FACTOR_CARD_SELECTOR);
        await expect(cards).toHaveCount(3);

        await expect(page.locator(`${FACTOR_CARD_SELECTOR}[data-scoring-category="presence"]`).first()).toBeVisible();
        await expect(page.locator(`${FACTOR_CARD_SELECTOR}[data-scoring-category="amplification"]`).first()).toBeVisible();
        await expect(page.locator(`${FACTOR_CARD_SELECTOR}[data-scoring-category="qualification"]`).first()).toBeVisible();

        await page.locator(`${FACTOR_CARD_SELECTOR}[data-scoring-category="amplification"]`).first().click({ force: true });

        const panel = page.locator('#cp-factor-drilldown-panel').first();
        await expect(panel).toBeVisible();

        await page.waitForFunction(() => {
            const content = document.getElementById('cp-drilldown-content');
            if (!content) return false;
            const text = String(content.textContent || '').trim();
            return text.length > 0 && !/Loading snapshot/i.test(text);
        });
    });

    test('Copilot /my view matches visual baseline', async ({ page }) => {
        await loadMainDashboard(page);
        await dismissTourIfPresent(page);
        await openCopilotView(page);

        const view = page.locator('#view-copilot').first();
        await expect(view).toBeVisible();

        await expect(view).toHaveScreenshot('copilot-main-dashboard-my.png', {
            animations: 'disabled',
            caret: 'hide',
        });
    });
});
