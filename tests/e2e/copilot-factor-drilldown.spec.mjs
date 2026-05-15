/**
 * E2E Tests — Copilot Factor Drilldown
 *
 * Tests the interactive factor drilldown feature in the Copilot view:
 * - Factor card click-to-open drilldown panel
 * - Drilldown API integration (opportunities, timeline, milestones)
 * - Panel rendering and styling
 * - Close button functionality
 * - Error handling for missing data
 *
 * Run:
 *   npx playwright test --config tests/e2e/playwright.config.mjs tests/e2e/copilot-factor-drilldown.spec.mjs
 */

import { test, expect } from '@playwright/test';

const FACTOR_CARD_SELECTOR = '.cp-factor-card[data-scoring-category]';

// ── Helpers ──────────────────────────────────────────────────────────────────

async function loadCockpit(page) {
    const paths = ['/cockpit?admin=1', '/cockpit', '/my'];
    for (const path of paths) {
        try {
            await page.goto(path, { waitUntil: 'domcontentloaded', timeout: 8000 }).catch(() => { });

            const hasShell = await page
                .waitForFunction(
                    () => Boolean(
                        document.querySelector('[role="tabpanel"]') ||
                        document.querySelector('#view-pulse')
                    ),
                    { timeout: 5000 }
                )
                .then(() => true)
                .catch(() => false);

            if (hasShell) return { path, success: true };
        } catch (err) {
            // Continue to next path
        }
    }
    return { success: false };
}

async function dismissTourIfPresent(page) {
    try {
        // Try multiple selectors to dismiss tour
        const selectors = [
            'text=Skip tour',  // Exact text match
            '[data-tour-close]',
            '.tour-close',
            '[aria-label="Close tour"]',
            'button:has-text("Skip")',
            '.popover-close'
        ];

        for (const selector of selectors) {
            try {
                const element = await page.locator(selector).first();
                const count = await element.count();
                if (count > 0) {
                    await element.click({ force: true });
                    await page.waitForTimeout(300);
                }
            } catch (e) {
                // Continue to next selector
            }
        }

        // Fallback: if an overlay still exists, hide it to unblock pointer interactions.
        await page.evaluate(() => {
            const overlay = document.getElementById('tour-overlay');
            if (overlay) {
                overlay.remove();
            }
            document.querySelectorAll('.tour-backdrop').forEach((el) => el.remove());
        }).catch(() => { });
    } catch (err) {
        // Ignore if tour close fails
    }
}

// ── Tests ────────────────────────────────────────────────────────────────────

test.describe('Copilot Factor Drilldown', () => {
    test.beforeEach(async ({ page }) => {
        // Skip session refresh for testing
        await page.context().addInitScript(() => {
            window.E2E_SKIP_SESSION_REFRESH = '1';
        });
    });

    test('amplification drilldown matches visual baseline', async ({ page }) => {
        const { success } = await loadCockpit(page);
        expect(success).toBe(true);

        await dismissTourIfPresent(page);

        await page.route('**/api/my/scoring/factor-drilldown/amplification', async (route) => {
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    success: true,
                    userId: 'visual-test-user',
                    engineId: 'discoverability-general',
                    factorId: 'amplification',
                    drilldown: {
                        current: {
                            earned: 2.6,
                            max: 5,
                            percentage: 52,
                            confidence: 'medium',
                            components: {
                                totalApiConnections: 18,
                                activeSurfacesWithApi: 3,
                                effectiveReach: 2.6,
                            },
                            auditNotes: '18 API connections across 3 active surfaces',
                        },
                        opportunities: [
                            {
                                description: 'Expand API distribution by ~24 connections for +2.4 points',
                                type: 'action',
                                priority: 'high',
                                action: 'expand-api-reach',
                                potential: 2.4,
                                details: 'Currently 18 connections; target 42',
                            },
                            {
                                description: 'Repurpose strongest assets into two additional channels',
                                type: 'action',
                                priority: 'medium',
                                action: 'repurpose-top-assets',
                                potential: 1.2,
                            },
                            {
                                description: 'Instrument one additional API integration for verified reach data',
                                type: 'action',
                                priority: 'medium',
                                action: 'instrument-api-source',
                                potential: 0.8,
                            },
                        ],
                        timeline: [
                            {
                                timestamp: '2026-05-11T10:00:00.000Z',
                                factorId: 'amplification',
                                earned: 2.1,
                                max: 5,
                                percentage: 42,
                                confidence: 'medium',
                            },
                            {
                                timestamp: '2026-05-12T10:00:00.000Z',
                                factorId: 'amplification',
                                earned: 2.4,
                                max: 5,
                                percentage: 48,
                                confidence: 'medium',
                            },
                            {
                                timestamp: '2026-05-13T10:00:00.000Z',
                                factorId: 'amplification',
                                earned: 2.6,
                                max: 5,
                                percentage: 52,
                                confidence: 'medium',
                            },
                        ],
                        milestone: {
                            current: 'Growing',
                            next: 'Mature',
                            nextDescription: 'Strong reach with quality focus',
                            nextScore: 75,
                            pointsRemaining: 23,
                        },
                        presenceChecklist: [],
                        prefillMeta: null,
                    },
                }),
            });
        });

        const factorCard = await page.locator(`${FACTOR_CARD_SELECTOR}[data-scoring-category="amplification"]`).first();
        const isPresent = await factorCard.count().then((c) => c > 0);

        if (!isPresent) {
            test.skip();
        }

        await factorCard.click({ force: true });

        const panel = await page.locator('#cp-factor-drilldown-panel').first();
        await expect(panel).toBeVisible();

        await page.waitForFunction(() => {
            const content = document.getElementById('cp-drilldown-content');
            if (!content) return false;
            const text = String(content.textContent || '').trim();
            return text.length > 0 && !/Loading snapshot/i.test(text);
        });

        await expect(panel).toHaveScreenshot('copilot-amplification-drilldown-panel.png', {
            animations: 'disabled',
            caret: 'hide',
        });
    });

    test('drilldown panel exists in DOM (hidden initially)', async ({ page }) => {
        const { success } = await loadCockpit(page);
        expect(success).toBe(true);

        const panel = await page.locator('#cp-factor-drilldown-panel').first();
        const isHidden = await panel.evaluate((el) => el.hidden);
        expect(isHidden).toBe(true);
    });

    test('clicking factor card opens drilldown panel', async ({ page }) => {
        const { success } = await loadCockpit(page);
        expect(success).toBe(true);

        // Dismiss tour if present
        await dismissTourIfPresent(page);

        // Find a factor card with data-scoring-category attribute
        const factorCard = await page.locator(FACTOR_CARD_SELECTOR).first();
        const cardCount = await page.locator(FACTOR_CARD_SELECTOR).count();

        if (cardCount === 0) {
            test.skip(); // Skip if no factor cards found
        }

        const panel = await page.locator('#cp-factor-drilldown-panel').first();
        const panelCount = await page.locator('#cp-factor-drilldown-panel').count();

        if (panelCount === 0) {
            throw new Error('Drilldown panel not found in DOM');
        }

        // Initially hidden
        expect(await panel.evaluate((el) => el.hidden)).toBe(true);

        // Click factor card
        await factorCard.click({ force: true });

        // Wait for fetch to complete and content to load
        await page.waitForTimeout(500);

        // Panel should be revealed
        const isHiddenAfter = await panel.evaluate((el) => el.hidden);
        expect(isHiddenAfter).toBe(false);
    });

    test('drilldown panel displays title with factor name', async ({ page }) => {
        const { success } = await loadCockpit(page);
        expect(success).toBe(true);

        await dismissTourIfPresent(page);

        const factorCard = await page.locator(`${FACTOR_CARD_SELECTOR}[data-scoring-category="presence"]`).first();
        const isPresent = await factorCard.count().then(c => c > 0);

        if (!isPresent) {
            test.skip();
        }

        await factorCard.click({ force: true });
        await page.waitForTimeout(500);

        const title = await page.locator('#cp-drilldown-title').first();
        const titleText = await title.textContent();

        expect(titleText).toContain('Presence');
        expect(titleText).toContain('Snapshot');
    });

    test('drilldown panel loads current score information', async ({ page }) => {
        const { success } = await loadCockpit(page);
        expect(success).toBe(true);

        await dismissTourIfPresent(page);

        const factorCard = await page.locator(`${FACTOR_CARD_SELECTOR}[data-scoring-category="amplification"]`).first();
        const isPresent = await factorCard.count().then(c => c > 0);

        if (!isPresent) {
            test.skip();
        }

        await factorCard.click({ force: true });
        await page.waitForTimeout(1000); // Wait for API call

        const content = await page.locator('#cp-drilldown-content').first();
        const text = await content.textContent();

        // Should either render compact score digest or a clear no-data state
        const hasCurrentPerformance = /Focus now|Score/i.test(text);
        const hasNoDataState = /No drilldown data available\./i.test(text);
        expect(hasCurrentPerformance || hasNoDataState).toBe(true);

        if (hasCurrentPerformance) {
            const hasScorePattern = /Score/i.test(text) && /\d+%/.test(text);
            expect(hasScorePattern).toBe(true);
        }
    });

    test('drilldown panel displays opportunities when available', async ({ page }) => {
        const { success } = await loadCockpit(page);
        expect(success).toBe(true);

        await dismissTourIfPresent(page);

        const factorCard = await page.locator(`${FACTOR_CARD_SELECTOR}[data-scoring-category="qualification"]`).first();
        const isPresent = await factorCard.count().then(c => c > 0);

        if (!isPresent) {
            test.skip();
        }

        await factorCard.click({ force: true });
        await page.waitForTimeout(1000);

        const content = await page.locator('#cp-drilldown-content').first();
        const text = await content.textContent();

        // May contain compact action guidance or explicit no-data state
        const hasExpectedSection = /Do next|Then|Show details|No drilldown data available\./i.test(text);
        expect(hasExpectedSection).toBe(true);
    });

    test('drilldown panel displays timeline when available', async ({ page }) => {
        const { success } = await loadCockpit(page);
        expect(success).toBe(true);

        await dismissTourIfPresent(page);

        const factorCard = await page.locator(`${FACTOR_CARD_SELECTOR}[data-scoring-category="presence"]`).first();
        const isPresent = await factorCard.count().then(c => c > 0);

        if (!isPresent) {
            test.skip();
        }

        await factorCard.click({ force: true });
        await page.waitForTimeout(1000);

        const content = await page.locator('#cp-drilldown-content').first();
        const text = await content.textContent();

        // Timeline is now nested under details; summary should still expose toggle
        const hasTimelineInfo = /Show details|Recent history|timeline|No drilldown data available\./i.test(text);
        expect(hasTimelineInfo).toBe(true);
    });

    test('close button hides the drilldown panel', async ({ page }) => {
        const { success } = await loadCockpit(page);
        expect(success).toBe(true);

        await dismissTourIfPresent(page);

        const factorCard = await page.locator(FACTOR_CARD_SELECTOR).first();
        const isPresent = await factorCard.count().then(c => c > 0);

        if (!isPresent) {
            test.skip();
        }

        // Open panel
        await factorCard.click({ force: true });
        await page.waitForTimeout(500);

        const panel = await page.locator('#cp-factor-drilldown-panel').first();
        expect(await panel.evaluate((el) => el.hidden)).toBe(false);

        // Click close button
        const closeBtn = await page.locator('.cp-drilldown-close').first();
        await closeBtn.click({ force: true });
        await page.waitForTimeout(250);

        // Panel should be hidden
        expect(await panel.evaluate((el) => el.hidden)).toBe(true);
    });

    test('keyboard navigation: Enter key opens drilldown', async ({ page }) => {
        const { success } = await loadCockpit(page);
        expect(success).toBe(true);

        await dismissTourIfPresent(page);

        const factorCard = await page.locator(FACTOR_CARD_SELECTOR).first();
        const isPresent = await factorCard.count().then(c => c > 0);

        if (!isPresent) {
            test.skip();
        }

        // Trigger keyboard interaction directly on the card element
        await factorCard.dispatchEvent('keydown', { key: 'Enter' });
        await page.waitForTimeout(500);

        const panel = await page.locator('#cp-factor-drilldown-panel').first();
        expect(await panel.evaluate((el) => el.hidden)).toBe(false);
    });

    test('keyboard navigation: Space key opens drilldown', async ({ page }) => {
        const { success } = await loadCockpit(page);
        expect(success).toBe(true);

        await dismissTourIfPresent(page);

        const factorCard = await page.locator(FACTOR_CARD_SELECTOR).first();
        const isPresent = await factorCard.count().then(c => c > 0);

        if (!isPresent) {
            test.skip();
        }

        // Trigger keyboard interaction directly on the card element
        await factorCard.dispatchEvent('keydown', { key: ' ' });
        await page.waitForTimeout(500);

        const panel = await page.locator('#cp-factor-drilldown-panel').first();
        expect(await panel.evaluate((el) => el.hidden)).toBe(false);
    });

    test('factor cards have proper accessibility attributes', async ({ page }) => {
        const { success } = await loadCockpit(page);
        expect(success).toBe(true);

        await dismissTourIfPresent(page);

        const factorCard = await page.locator(FACTOR_CARD_SELECTOR).first();
        const isPresent = await factorCard.count().then(c => c > 0);

        if (!isPresent) {
            test.skip();
        }

        // Check for accessibility attributes
        const role = await factorCard.getAttribute('role');
        const tabindex = await factorCard.getAttribute('tabindex');

        expect(role).toBe('button');
        expect(tabindex).toBe('0');
    });

    test('drilldown handles multiple factor switches', async ({ page }) => {
        const { success } = await loadCockpit(page);
        expect(success).toBe(true);

        await dismissTourIfPresent(page);

        const factorCards = await page.locator(FACTOR_CARD_SELECTOR).all();
        const uniqueCategories = await page.locator(FACTOR_CARD_SELECTOR).evaluateAll((cards) => {
            const values = cards
                .map((card) => card.getAttribute('data-scoring-category') || '')
                .map((value) => value.trim().toLowerCase())
                .filter(Boolean);
            return [...new Set(values)];
        });

        if (factorCards.length < 2 || uniqueCategories.length < 2) {
            test.skip();
        }

        const panel = await page.locator('#cp-factor-drilldown-panel').first();
        const title = await page.locator('#cp-drilldown-title').first();

        // Click first factor
        await factorCards[0].click({ force: true });
        await page.waitForTimeout(500);
        const title1 = await title.textContent();

        // Click second factor
        await factorCards[1].click({ force: true });
        await page.waitForTimeout(500);
        const title2 = await title.textContent();

        // Titles should be different (different factors)
        expect(title1).not.toEqual(title2);

        // Panel should still be visible
        expect(await panel.evaluate((el) => el.hidden)).toBe(false);
    });

    test('drilldown panel styling is applied correctly', async ({ page }) => {
        const { success } = await loadCockpit(page);
        expect(success).toBe(true);

        await dismissTourIfPresent(page);

        const factorCard = await page.locator('[data-scoring-category]').first();
        const isPresent = await factorCard.count().then(c => c > 0);

        if (!isPresent) {
            test.skip();
        }

        // Open panel
        await factorCard.click({ force: true });
        await page.waitForTimeout(500);

        const panel = await page.locator('#cp-factor-drilldown-panel').first();

        // Check for expected classes
        const hasClasses = await panel.evaluate(el => {
            const classes = el.className;
            return classes.includes('cp-panel') && classes.includes('cp-factor-drilldown');
        });

        expect(hasClasses).toBe(true);
    });

    test('drilldown panel error state when data load fails', async ({ page }) => {
        const { success } = await loadCockpit(page);
        expect(success).toBe(true);

        await dismissTourIfPresent(page);

        // Intercept API and return error
        await page.route('**/api/my/scoring/factor-drilldown/**', route => {
            route.abort('failed');
        });

        const factorCard = await page.locator('[data-scoring-category]').first();
        const isPresent = await factorCard.count().then(c => c > 0);

        if (!isPresent) {
            test.skip();
        }

        await factorCard.click({ force: true });
        await page.waitForTimeout(1000);

        const content = await page.locator('#cp-drilldown-content').first();
        const text = await content.textContent();

        // Should show error message
        expect(text).toContain('Error');
    });
});
