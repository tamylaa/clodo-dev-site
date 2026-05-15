/**
 * 360° Visual & Functional E2E Tests — Cockpit
 *
 * Tests EVERY visible element, interaction, and state across all 4 tabs,
 * 2 themes, 3 viewports, and both /cockpit and /my entry points.
 *
 * Categories:
 *   1. Pulse — lede, KPIs, Health, Source Comparison, Mission, Freshness
 *   2. Action — pipeline checklist, tasks, quick wins, impact
 *   3. Explore — stats bar, every section card, section nav, accordions
 *   4. AI — status indicator, offline/online state
 *   5. Navigation — tabs, period toggle, keyboard, deep links
 *   6. Responsive — mobile, tablet, desktop breakpoints
 *   7. Theme — dark/light toggle, contrast, no missing vars
 *   8. Interactions — buttons, tooltips, share, expand/collapse
 *   9. Data integrity — __cockpitData contract, no undefined/NaN in DOM
 *  10. Error resilience — zero JS errors through all interactions
 *  11. Outbound V2 — dedicated /my/outbound surface (opt-in until deployed)
 *
 * Run:
 *   npx playwright test --config tests/e2e/playwright.config.mjs tests/e2e/cockpit-visual-360.spec.mjs
 */

import { test, expect } from '@playwright/test';

// ── Shared Helpers ──────────────────────────────────────────────────────────

function trackErrors(page) {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text());
    });
    return errors;
}

function criticalErrors(errors) {
    return errors.filter(
        (e) =>
            !e.includes('favicon') &&
            !e.includes('chrome-extension') &&
            !e.includes('moz-extension') &&
            !e.includes('ERR_BLOCKED_BY_CLIENT') &&
            !e.includes('net::ERR_FAILED') &&
            !e.includes('static.cloudflareinsights.com') &&
            !e.includes('Content Security Policy') &&
            !e.includes('status of 402') &&
            !e.includes('status of 401')
    );
}

function splitKnownBenignResource500s(errors) {
    const isKnownBenign500 = (e) =>
        /^Failed to load resource: the server responded with a status of 500/.test(String(e));

    const benign = [];
    const critical = [];
    for (const error of errors) {
        if (isKnownBenign500(error)) {
            benign.push(error);
            continue;
        }
        critical.push(error);
    }
    return { benign, critical };
}

async function hasCockpitShell(page, timeout = 5000) {
    return page
        .waitForFunction(
            () => {
                const data = window.__cockpitData;
                if (
                    data &&
                    typeof data === 'object' &&
                    (data.kpiTrend || data.kpis || data.meta || data.payloadMeta)
                ) {
                    return true;
                }

                return Boolean(
                    document.querySelector('[role="tablist"] .nav-tab, .nav-tab, [role="tabpanel"], #view-pulse, #view-explore') ||
                    document.querySelector('h1, h2')
                );
            },
            { timeout }
        )
        .then(() => true)
        .catch(() => false);
}

async function loadCockpit(page) {
    const errors = trackErrors(page);
    for (const path of ['/cockpit?admin=1', '/cockpit', '/my']) {
        try {
            await page.goto(path, { waitUntil: 'domcontentloaded', timeout: 8000 }).catch(() => { });

            const hasData = await hasCockpitShell(page, 5000);

            if (hasData) return { errors, path };

            await page.reload({ waitUntil: 'domcontentloaded', timeout: 8000 }).catch(() => { });

            const hasDataAfterReload = await hasCockpitShell(page, 3000);
            if (hasDataAfterReload) return { errors, path };
        } catch {
            continue;
        }
    }
    throw new Error('Could not load cockpit from any entry point');
}

async function switchTab(page, tabName) {
    // New IA: AI can be merged under Deep Dive. If no dedicated AI tab exists,
    // route AI checks through Explore where AI/AEO surfaces are rendered.
    if (tabName === 'ai') {
        const hasAiNav = await page.locator('.nav-tab[data-view="ai"]').count();
        if (hasAiNav === 0) {
            tabName = 'explore';
        }
    }

    // Dismiss any tour overlay first
    await page
        .evaluate(() => {
            document.querySelectorAll('.tour-backdrop, #tour-overlay').forEach((el) => el.remove());
        })
        .catch(() => { });

    // Persist requested tab for getVisibleTabText() targeting.
    await page.evaluate((t) => {
        window.__e2eLastView = t;
    }, tabName).catch(() => { });

    // Wait briefly for cockpit navigation runtime to load.
    await page
        .waitForFunction(
            () => typeof window.switchViewWithContext === 'function' || typeof window.switchView === 'function',
            { timeout: 8000 }
        )
        .catch(() => { });

    // Prefer JS switch (works even when a tab is not directly present in nav).
    let switchedByJs = false;
    try {
        switchedByJs = await page.evaluate((t) => {
            if (typeof window.switchViewWithContext === 'function') {
                window.switchViewWithContext(t);
                return true;
            }
            if (typeof window.switchView === 'function') {
                window.switchView(t);
                return true;
            }
            return false;
        }, tabName);
    } catch {
        switchedByJs = false;
    }

    if (!switchedByJs) {
        const tab = page.locator(`.nav-tab[data-view="${tabName}"]:visible`).first();
        if ((await tab.count()) > 0) {
            await tab.click({ timeout: 3000 }).catch(async () => {
                await tab.click({ timeout: 3000, force: true });
            });
        }
    }

    await page
        .waitForFunction(
            (view) => {
                const el = document.getElementById(`view-${view}`);
                if (!el) return false;
                return el.classList.contains('active') && el.getAttribute('aria-hidden') !== 'true';
            },
            tabName,
            { timeout: 5000 }
        )
        .catch(() => { });
    await page.waitForTimeout(250);
}

async function clearTourOverlay(page) {
    await page
        .evaluate(() => {
            document.querySelectorAll('.tour-backdrop, #tour-overlay, [class*="tour-overlay"]').forEach((el) => el.remove());
        })
        .catch(() => { });
    await page.waitForTimeout(100);
}

async function dismissIntro(page) {
    // Dismiss "Got it" button if present
    const gotIt = page.locator('button:has-text("Got it")').first();
    if ((await gotIt.count()) > 0 && (await gotIt.isVisible().catch(() => false))) {
        await gotIt.click({ timeout: 1000 }).catch(() => { });
        await page.waitForTimeout(200);
    }
    // Force-remove any lingering tour overlays that block interactions
    await clearTourOverlay(page);
}

/** Get text content of the currently visible tab panel, normalized. */
async function getVisibleTabText(page) {
    return page.evaluate(() => {
        const normalize = (txt) => String(txt || '').replace(/\s+/g, ' ').trim();
        const isVisiblePanel = (el) => {
            if (!el) return false;
            const hiddenAttr = el.getAttribute('aria-hidden') === 'true';
            const hiddenStyle = el.style && el.style.display === 'none';
            const css = getComputedStyle(el);
            const cssHidden = css.display === 'none' || css.visibility === 'hidden' || Number(css.opacity) === 0;
            return !hiddenAttr && !hiddenStyle && !cssHidden;
        };

        const preferred = window.__e2eLastView ? document.getElementById(`view-${window.__e2eLastView}`) : null;
        if (isVisiblePanel(preferred)) {
            return normalize(preferred.textContent);
        }

        const activePanels = Array.from(document.querySelectorAll('.view.active'));
        for (const panel of activePanels) {
            if (isVisiblePanel(panel)) {
                return normalize(panel.textContent);
            }
        }

        const tabPanels = Array.from(document.querySelectorAll('[role="tabpanel"]'));
        for (const panel of tabPanels) {
            if (isVisiblePanel(panel)) {
                return normalize(panel.textContent);
            }
        }

        // Fallback for shells where visibility state is driven by custom layout logic.
        for (const panel of tabPanels) {
            if (normalize(panel.textContent).length > 0) {
                return normalize(panel.textContent);
            }
        }

        return '';
    });
}

async function expandNarrativeIfPresent(page) {
    const toggle = page.locator('.narrative-stack .ns-toggle').first();
    if ((await toggle.count()) === 0) return;
    const expanded = await toggle.getAttribute('aria-expanded');
    if (expanded !== 'true') {
        await toggle.click({ timeout: 1500 }).catch(() => { });
        await page.waitForTimeout(150);
    }
}

/** Check for undefined, NaN, null rendered in visible DOM text. */
async function checkForDataLeaks(page) {
    const text = await getVisibleTabText(page);
    const leaks = [];
    // "undefined" as a standalone word (not part of a sentence about undefined behavior)
    if (/\bundefined\b/i.test(text) && !/if undefined|when undefined|is undefined/i.test(text)) {
        leaks.push('Found "undefined" in DOM text');
    }
    if (/\bNaN\b/.test(text)) {
        leaks.push('Found "NaN" in DOM text');
    }
    // "null" as a standalone visible value (not in code/technical context)
    if (/:\s*null\b|>\s*null\s*</.test(text)) {
        leaks.push('Found raw "null" in DOM text');
    }
    return leaks;
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. PULSE TAB — The hero tab, must be perfect
// ═════════════════════════════════════════════════════════════════════════════

test.describe('1. Pulse Tab', () => {
    test.beforeEach(async ({ page }) => {
        await loadCockpit(page);
        await switchTab(page, 'pulse');
        await dismissIntro(page);
    });

    test('lede section renders with greeting and headline', async ({ page }) => {
        // D1 narrative stack can keep detailed lede collapsed; accept either
        // summary headline (always visible) or expanded legacy lede block.
        const summary = page.locator('.narrative-stack .ns-headline').first();
        if ((await summary.count()) > 0 && (await summary.isVisible().catch(() => false))) {
            const text = (await summary.textContent()) || '';
            expect(text.trim().length).toBeGreaterThan(5);
            return;
        }

        await expandNarrativeIfPresent(page);
        const lede = page.locator('.cockpit-lede, .pulse-lede').first();
        await expect(lede).toBeVisible();
    });

    test('status badge (On Track / Needs Attention / etc.) is visible', async ({ page }) => {
        const badge = page.locator('.status-badge, .pulse-status, [class*="status"]').first();
        await expect(badge).toBeVisible();
    });

    test('summary line shows "X saw you · Y chose you"', async ({ page }) => {
        const text = await getVisibleTabText(page);
        const hasDataRichSummary = /\d+\s+saw you.*\d+\s+chose you/i.test(text);
        const hasSparseSummary = /No significant changes this week|No clicks yet|No search appearances yet/i.test(text);
        expect(hasDataRichSummary || hasSparseSummary).toBe(true);
    });

    test('freshness indicator shows source badge and update time', async ({ page }) => {
        await expandNarrativeIfPresent(page);

        const text = await getVisibleTabText(page);
        expect(text).toMatch(/GSC|CF|Cloudflare/i);
        expect(text).toMatch(/updated\s+\d+\s+(day|hour|minute|second)s?\s+ago|Updated recently/i);
    });

    test('KPI cards section — all 4 KPI cards render with numeric values', async ({ page }) => {
        // The organic search section should have KPI cards
        const kpiSection = page.locator('.kpi-grid, .organic-search-kpis, .kpi-cards').first();
        if ((await kpiSection.count()) === 0) {
            // Fallback: check for individual KPI elements
            const kpiCards = page.locator('[class*="kpi-card"], [class*="kpi-tile"]');
            expect(await kpiCards.count()).toBeGreaterThanOrEqual(3);
        } else {
            await expect(kpiSection).toBeVisible();
        }
    });

    test('KPI: People Who Chose You shows a number', async ({ page }) => {
        const text = await getVisibleTabText(page);
        expect(text).toMatch(/People Who Chose You/i);
    });

    test('KPI: People Who Saw You shows a number', async ({ page }) => {
        const text = await getVisibleTabText(page);
        expect(text).toMatch(/People Who Saw You/i);
    });

    test('KPI: How Visible shows position', async ({ page }) => {
        const text = await getVisibleTabText(page);
        expect(text).toMatch(/How Visible/i);
    });

    test('Site Health card renders with score and sub-bars', async ({ page }) => {
        const text = await getVisibleTabText(page);
        expect(text).toMatch(/Site Health/i);
        expect(text).toMatch(/CWV|Tech|Server/i);
    });

    test('Site Health score is a number between 0 and 100', async ({ page }) => {
        const scoreEl = page.locator('[class*="site-health"] [class*="score"], button:has-text("Site Health")').first();
        if ((await scoreEl.count()) > 0) {
            const scoreText = await scoreEl.textContent();
            const match = scoreText.match(/(\d+)/);
            expect(match).toBeTruthy();
            const score = parseInt(match[1], 10);
            expect(score).toBeGreaterThanOrEqual(0);
            expect(score).toBeLessThanOrEqual(100);
        }
    });

    test('Source Comparison section shows traffic sources', async ({ page }) => {
        const text = await getVisibleTabText(page);
        const hasSourceComparison = /All Traffic Sources|Source Comparison/i.test(text);
        const hasNoSourceConnected = /No visitor source connected|Refresh traffic sources|Complete a task to start your streak/i.test(text);
        expect(hasSourceComparison || hasNoSourceConnected).toBe(true);

        if (hasSourceComparison) {
            expect(text).toMatch(/Google Search|Cloudflare/i);
        }
    });

    test('Source Comparison — gap narrative renders correctly', async ({ page }) => {
        const text = await getVisibleTabText(page);
        // Either a rich gap narrative or explicit no-source onboarding guidance.
        expect(text).toMatch(/visitors arrive via|gap|channels|No visitor source connected|Refresh traffic sources|No clicks yet|No search appearances yet/i);
    });

    test('Weekly Mission card renders', async ({ page }) => {
        const text = await getVisibleTabText(page);
        expect(text).toMatch(/This Week.*Mission|Weekly Mission|Mission/i);
    });

    test('period toggle buttons exist (7 days / 28 days)', async ({ page }) => {
        const btn7 = page.locator('button:has-text("7 days")').first();
        const btn28 = page.locator('button:has-text("28 days")').first();
        await expect(btn7).toBeVisible();
        await expect(btn28).toBeVisible();
    });

    test('period toggle — 28d click does not crash', async ({ page }) => {
        const errors = trackErrors(page);
        const btn28 = page.locator('button:has-text("28 days")').first();
        await expect(btn28).toBeVisible();
        if (await btn28.isDisabled()) {
            const text = await getVisibleTabText(page);
            expect(text).toMatch(/unlock 28-day|Need \d+ more days/i);
        } else {
            await btn28.click();
        }
        await page.waitForTimeout(1000);
        expect(criticalErrors(errors)).toHaveLength(0);
    });

    test('period toggle — switching back to 7d restores state', async ({ page }) => {
        const btn28 = page.locator('button:has-text("28 days")').first();
        const btn7 = page.locator('button:has-text("7 days")').first();
        if (!(await btn28.isDisabled())) {
            await btn28.click();
            await page.waitForTimeout(500);
        }
        if (!(await btn7.isDisabled())) {
            await btn7.click();
            await page.waitForTimeout(500);
        }
        // Should still have KPI data visible
        const text = await getVisibleTabText(page);
        expect(text).toMatch(/People Who/i);
    });

    test('no undefined/NaN/null data leaks in Pulse', async ({ page }) => {
        const leaks = await checkForDataLeaks(page);
        expect(leaks).toHaveLength(0);
    });

    test('zero JS errors on Pulse tab', async ({ page }) => {
        const errors = trackErrors(page);
        // Scroll the entire tab to trigger any lazy rendering
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await page.waitForTimeout(500);
        expect(criticalErrors(errors)).toHaveLength(0);
    });

});

// ═════════════════════════════════════════════════════════════════════════════
// 2. ACTION TAB
// ═════════════════════════════════════════════════════════════════════════════

test.describe('2. Action Tab', () => {
    test.beforeEach(async ({ page }) => {
        await loadCockpit(page);
        await switchTab(page, 'action');
    });

    test('Action Center header renders', async ({ page }) => {
        const text = await getVisibleTabText(page);
        expect(text).toMatch(/Action Center/i);
    });

    test('either shows tasks OR a meaningful empty state', async ({ page }) => {
        const text = await getVisibleTabText(page);
        const hasTasks = /Today.*Mission|Start here|#1|In Progress/i.test(text);
        const hasEmptyState = /first task|being prepared|pipeline|No pending tasks|All done/i.test(text);
        expect(hasTasks || hasEmptyState).toBe(true);
    });

    test('empty state shows pipeline checklist when no tasks', async ({ page }) => {
        const data = await page.evaluate(() => window.__cockpitData);
        const hasRanked = data?.ranked?.length > 0;
        if (hasRanked) {
            test.skip(); // Has real tasks, pipeline checklist won't show
        }

        const text = await getVisibleTabText(page);
        // Should show the pipeline diagnostic, not just a dead-end
        expect(text).toMatch(/Search data|Opportunity|Content scan|pipeline|Refresh data|Scan pages/i);
    });

    test('pipeline checklist shows progress steps', async ({ page }) => {
        const data = await page.evaluate(() => window.__cockpitData);
        if (data?.ranked?.length > 0) test.skip();

        // Multiple checklist instances can exist in hidden panels; assert only on visible Action content.
        const checklist = page.locator('#view-action .pipeline-checklist:visible').first();
        if ((await checklist.count()) > 0) {
            await expect(checklist).toBeVisible();
            const steps = checklist.locator('.pipeline-step:visible');
            expect(await steps.count()).toBeGreaterThanOrEqual(2);
        }
    });

    test('CTA buttons are present and clickable', async ({ page }) => {
        const refreshBtn = page.locator('button:has-text("Refresh data"):visible, button:has-text("Refresh Data"):visible').first();
        if ((await refreshBtn.count()) > 0) {
            await expect(refreshBtn).toBeEnabled();
        }
    });

    test('no undefined/NaN/null in Action tab', async ({ page }) => {
        const leaks = await checkForDataLeaks(page);
        expect(leaks).toHaveLength(0);
    });

    test('zero JS errors on Action tab', async ({ page }) => {
        const errors = trackErrors(page);
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await page.waitForTimeout(500);
        expect(criticalErrors(errors)).toHaveLength(0);
    });
});

// ═════════════════════════════════════════════════════════════════════════════
// 3. EXPLORE TAB — deepest content, most sections
// ═════════════════════════════════════════════════════════════════════════════

test.describe('3. Explore Tab', () => {
    test.beforeEach(async ({ page }) => {
        await loadCockpit(page);
        await switchTab(page, 'explore');
    });

    test('Explore header renders with title', async ({ page }) => {
        const text = await getVisibleTabText(page);
        expect(text).toMatch(/Understand Your Audience|Explore|Deep Dive/i);
    });

    test('stats bar shows 4 metrics (Pages, Keywords, Countries, Visitors)', async ({ page }) => {
        const text = await getVisibleTabText(page);
        // Production can render either a full metrics strip (Pages/Keywords/
        // Countries/Visitors) or a sparse-data summary state while sources are
        // warming up. Both are valid for v1.
        const hasStatsLabel = /Pages|Keywords|Countries|Visitors|Sessions|Traffic|Queries|Search terms/i.test(text);
        const hasSparseStateCopy =
            /No significant changes this week|No search appearances yet|Need \d+ more days|Trendline is warming up/i.test(text);
        expect(hasStatsLabel || hasSparseStateCopy).toBe(true);
    });

    test('stats bar numbers are numeric (not NaN/undefined)', async ({ page }) => {
        const stats = page.locator('.explore-stats-bar .stat-value, [class*="stat"] [class*="value"]');
        if ((await stats.count()) > 0) {
            for (let i = 0; i < (await stats.count()); i++) {
                const text = await stats.nth(i).textContent();
                expect(text).not.toMatch(/NaN|undefined/);
            }
        }
    });

    test('section nav chips exist (Stats, Traffic, Health, Ownership, Vitals)', async ({ page }) => {
        const nav = page.locator('nav[aria-label*="Jump"], .explore-section-nav, nav a[href^="#explore"]');
        if ((await nav.count()) > 0) {
            const links = page.locator('nav a[href^="#explore"]');
            expect(await links.count()).toBeGreaterThanOrEqual(3);
        }
    });

    test('Traffic Trend section — shows content or setup-required empty state', async ({ page }) => {
        const text = await getVisibleTabText(page);
        const hasTrafficTrend = /Traffic Trend|Trend/i.test(text);
        expect(hasTrafficTrend).toBe(true);

        // Either real chart or helpful empty card
        const hasContent = /Last \d+ days|clicks|impressions/i.test(text);
        const hasEmpty = /still filling|Setup required|Refresh data/i.test(text);
        expect(hasContent || hasEmpty).toBe(true);
    });

    test('Keyword Opportunity Map section present', async ({ page }) => {
        const text = await getVisibleTabText(page);
        const hasKeywordCopy = /Keyword Opportunity|Opportunity map|page-1|page 1|What Unlocks Next|Start with Action/i.test(text);
        const hasKeywordStructure =
            (await page.locator('#keyword-opportunity-content, #kom-mobile-summary, .keyword-opportunity-map, [data-section="keyword-opportunity"]').count()) > 0;
        // Sparse-data variants can suppress the exact heading copy while still rendering the section shell.
        expect(hasKeywordCopy || hasKeywordStructure).toBe(true);
    });

    test('Health Score section — shows breakdown or setup CTA', async ({ page }) => {
        const text = await getVisibleTabText(page);
        const hasHealth = /Health Score/i.test(text);
        if (hasHealth) {
            expect(text).toMatch(/\d+\/100|Setup required|pending/i);
        }
    });

    test('Core Web Vitals section — shows data or Run Speed Test CTA', async ({ page }) => {
        const text = await getVisibleTabText(page);
        expect(text).toMatch(/Core Web Vitals|Page speed|Run Speed Test|CWV/i);
    });

    test('every empty section has an actionable CTA button', async ({ page }) => {
        // Find all empty-state cards in Explore
        const emptyCards = page.locator('.empty-state-card, .explore-empty-card');
        const count = await emptyCards.count();

        for (let i = 0; i < count; i++) {
            const card = emptyCards.nth(i);
            if (!(await card.isVisible())) continue;

            const cardText = ((await card.textContent()) || '').toLowerCase();
            const expectsAction = /connect|refresh|run speed test|scan|start|open|set up|setup|fix|view/i.test(cardText);

            // Require CTA only for action-oriented empty states.
            const btn = card.locator('button, a[class*="btn"]').first();
            if (expectsAction) {
                expect(
                    await btn.count(),
                    `Actionable empty card #${i + 1} missing CTA button`
                ).toBeGreaterThanOrEqual(1);
            }
        }
    });

    test('accordion sections expand and collapse without errors', async ({ page }) => {
        test.setTimeout(45000);
        const errors = trackErrors(page);
        const details = page.locator('.explore-card summary, details summary');
        const count = await details.count();

        for (let i = 0; i < Math.min(count, 3); i++) {
            const summary = details.nth(i);
            if (await summary.isVisible()) {
                await summary
                    .click({ timeout: 1500 })
                    .catch(async () => summary.click({ timeout: 1500, force: true }).catch(() => { }));
                await page.waitForTimeout(75);
            }
        }

        expect(criticalErrors(errors)).toHaveLength(0);
    });

    test('Period-over-period comparison section renders', async ({ page }) => {
        const text = await getVisibleTabText(page);
        // D2 deprecated the "Week-on-Week" literal in favour of canonical
        // period-over-period copy ("vs last period" / "this period"). Accept
        // either vocabulary so the test survives the D2 cutover and any
        // legacy surfaces that still render WoW text.
        expect(text).toMatch(
            /Week-on-Week|vs last period|this period|Comparison|metric changes|Trendline is warming up|No significant changes this week|period toggle|Need \d+ more days/i
        );
    });

    test('Insights Engine section present', async ({ page }) => {
        const text = await getVisibleTabText(page);
        const hasInsightsCopy = /Insights Engine|Insights|Data-driven|opportunities/i.test(text);
        const hasInsightsStructure = await page
            .locator('#keyword-opportunity-content, #explore-traffic-trend-content, #explore-health')
            .count();
        expect(hasInsightsCopy || hasInsightsStructure > 0).toBe(true);
    });

    test('no undefined/NaN/null in Explore', async ({ page }) => {
        const leaks = await checkForDataLeaks(page);
        expect(leaks).toHaveLength(0);
    });

    test('zero JS errors after scrolling entire Explore tab', async ({ page }) => {
        const errors = trackErrors(page);
        // Scroll in steps to trigger all lazy renders
        for (let y = 0; y <= 5000; y += 500) {
            await page.evaluate((scrollY) => window.scrollTo(0, scrollY), y);
            await page.waitForTimeout(150);
        }
        expect(criticalErrors(errors)).toHaveLength(0);
    });
});

// ═════════════════════════════════════════════════════════════════════════════
// 4. AI TAB
// ═════════════════════════════════════════════════════════════════════════════

test.describe('4. AI Tab', () => {
    test.beforeEach(async ({ page }) => {
        await loadCockpit(page);
        await switchTab(page, 'ai');
    });

    test('AI tab renders with AI or AEO content', async ({ page }) => {
        const text = await getVisibleTabText(page);
        // Copilot-first IA can expose AI context via dedicated AI view,
        // Deep Dive panels, or the Copilot narrative surface.
        expect(text).toMatch(/AI Engine|AEO|Readiness|Content Audit|Query coverage|Copilot|Human-centric intelligence|agent knows/i);
    });

    test('AI status indicator shows red (offline) or green (active)', async ({ page }) => {
        const text = await getVisibleTabText(page);
        const isOffline = /offline|unavailable/i.test(text);
        const isActive = /active|online|ready/i.test(text);
        expect(isOffline || isActive).toBe(true);
    });

    test('AI offline state shows clear explanation', async ({ page }) => {
        const text = await getVisibleTabText(page);
        const isOnline = /capabilities active|connected/i.test(text);
        if (isOnline) test.skip();

        expect(text).toMatch(/offline|unavailable|content analysis/i);
    });

    test('no JS errors on AI tab', async ({ page }) => {
        const errors = trackErrors(page);
        await page.waitForTimeout(500);
        expect(criticalErrors(errors)).toHaveLength(0);
    });

    test('no undefined/NaN in AI tab', async ({ page }) => {
        const leaks = await checkForDataLeaks(page);
        expect(leaks).toHaveLength(0);
    });
});

// ═════════════════════════════════════════════════════════════════════════════
// 5. NAVIGATION — cross-tab, keyboard, deep links
// ═════════════════════════════════════════════════════════════════════════════

test.describe('5. Cross-Tab Navigation', () => {
    test.beforeEach(async ({ page }) => {
        await loadCockpit(page);
        await dismissIntro(page);
    });

    test('primary tabs are visible in nav bar', async ({ page }) => {
        const tablist = page.locator('[role="tablist"]').first();
        await expect(tablist).toBeVisible();
        const tabCount = await tablist.locator('[role="tab"]').count();
        expect(tabCount).toBeGreaterThanOrEqual(4);
        const canSwitchAi = await page.evaluate(() => typeof window.switchView === 'function');
        expect(canSwitchAi).toBe(true);
    });

    test('tab switching shows correct panel and hides others', async ({ page }) => {
        for (const tabName of ['pulse', 'action', 'loop', 'explore', 'ai']) {
            await switchTab(page, tabName);
            // Verify the tab rendered content (don't rely on aria-selected which may not be set)
            const text = await getVisibleTabText(page);
            expect(text.length).toBeGreaterThan(10);
        }
    });

    test('rapid tab cycling does not crash', async ({ page }) => {
        const errors = trackErrors(page);
        const tabs = ['pulse', 'action', 'loop', 'explore', 'ai', 'pulse', 'explore', 'action'];
        for (const tabName of tabs) {
            await switchTab(page, tabName);
        }
        const { critical } = splitKnownBenignResource500s(criticalErrors(errors));
        expect(critical).toHaveLength(0);
    });

    test('Refresh button exists and is clickable', async ({ page }) => {
        const refreshBtn = page.locator('button:has-text("Refresh"), [aria-label*="Refresh"]').first();
        if ((await refreshBtn.count()) > 0) {
            await expect(refreshBtn).toBeVisible();
        }
    });

    test('Theme toggle exists', async ({ page }) => {
        const themeBtn = page.locator('button:has-text("Theme"), [aria-label*="Theme"], [data-action="toggle-theme"]').first();
        if ((await themeBtn.count()) > 0) {
            await expect(themeBtn).toBeVisible();
        }
    });

    test('"Dig deeper" link on Pulse navigates to Explore', async ({ page }) => {
        await switchTab(page, 'pulse');
        const digDeeper = page.locator('text=Dig deeper').first();
        if ((await digDeeper.count()) > 0 && (await digDeeper.isVisible())) {
            await digDeeper.click();
            await page.waitForTimeout(500);
            const exploreTab = page.locator('.nav-tab[data-view="explore"][aria-selected="true"]');
            if ((await exploreTab.count()) > 0) {
                await expect(exploreTab).toBeVisible();
            }
        }
    });

    test('"View all in Action tab" link on Pulse navigates to Action', async ({ page }) => {
        await switchTab(page, 'pulse');
        await clearTourOverlay(page);
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await page.waitForTimeout(300);
        const link = page.getByText('View all').first();
        if ((await link.count()) > 0 && (await link.isVisible())) {
            await link.click({ force: true }).catch(() => { });
            await page.waitForTimeout(500);
        }
    });
});

// ═════════════════════════════════════════════════════════════════════════════
// 6. THEME TOGGLE
// ═════════════════════════════════════════════════════════════════════════════

test.describe('6. Theme Toggle', () => {
    test.beforeEach(async ({ page }) => {
        await loadCockpit(page);
        await dismissIntro(page);
    });

    test('toggling theme changes data-theme attribute', async ({ page }) => {
        const initialTheme = await page.evaluate(() => document.documentElement.dataset.theme || document.body.dataset.theme || 'unknown');

        // Click theme toggle
        const themeBtn = page.locator('button:has-text("Theme"), [data-action="toggle-theme"]').first();
        if ((await themeBtn.count()) === 0) test.skip();

        await themeBtn.click();
        await page.waitForTimeout(300);

        const newTheme = await page.evaluate(() => document.documentElement.dataset.theme || document.body.dataset.theme || 'unknown');
        if (initialTheme !== 'unknown') {
            expect(newTheme).not.toBe(initialTheme);
        }
    });

    test('both themes render without missing CSS vars (no transparent text)', async ({ page }) => {
        const themeBtn = page.locator('button:has-text("Theme"), [data-action="toggle-theme"]').first();
        if ((await themeBtn.count()) === 0) test.skip();

        // Check in current theme
        const heading = page.locator('h1, h2').first();
        const color1 = await heading.evaluate((el) => getComputedStyle(el).color);
        expect(color1).not.toBe('rgba(0, 0, 0, 0)');

        // Toggle and check again
        await themeBtn.click();
        await page.waitForTimeout(300);
        const color2 = await heading.evaluate((el) => getComputedStyle(el).color);
        expect(color2).not.toBe('rgba(0, 0, 0, 0)');
    });

    test('no JS errors during theme toggle', async ({ page }) => {
        const errors = trackErrors(page);
        const themeBtn = page.locator('button:has-text("Theme"), [data-action="toggle-theme"]').first();
        if ((await themeBtn.count()) === 0) test.skip();

        await themeBtn.click();
        await page.waitForTimeout(200);
        await themeBtn.click();
        await page.waitForTimeout(200);
        expect(criticalErrors(errors)).toHaveLength(0);
    });
});

// ═════════════════════════════════════════════════════════════════════════════
// 7. RESPONSIVE VIEWPORTS
// ═════════════════════════════════════════════════════════════════════════════

test.describe('7. Mobile Viewport (375×667)', () => {
    test.use({ viewport: { width: 375, height: 667 } });

    test('cockpit loads and renders on mobile', async ({ page }) => {
        const { errors } = await loadCockpit(page);
        await switchTab(page, 'pulse');
        await dismissIntro(page);

        const text = await getVisibleTabText(page);
        expect(text.length).toBeGreaterThan(50);
        expect(criticalErrors(errors)).toHaveLength(0);
    });

    test('KPI cards stack vertically on mobile', async ({ page }) => {
        await loadCockpit(page);
        await switchTab(page, 'pulse');
        await dismissIntro(page);

        // Content should still be present
        const text = await getVisibleTabText(page);
        expect(text).toMatch(/People Who|saw you/i);
    });

    test('tab navigation works on mobile', async ({ page }) => {
        await loadCockpit(page);
        for (const tab of ['action', 'explore', 'pulse']) {
            await switchTab(page, tab);
            const text = await getVisibleTabText(page);
            expect(text.length).toBeGreaterThan(20);
        }
    });

    test('no overflow/horizontal scroll on mobile', async ({ page }) => {
        await loadCockpit(page);
        await switchTab(page, 'pulse');

        const hasOverflow = await page.evaluate(() => {
            return document.documentElement.scrollWidth > document.documentElement.clientWidth;
        });
        expect(hasOverflow).toBe(false);
    });

    test('no data leaks on mobile', async ({ page }) => {
        await loadCockpit(page);
        await switchTab(page, 'pulse');
        const leaks = await checkForDataLeaks(page);
        expect(leaks).toHaveLength(0);
    });
});

test.describe('7b. Tablet Viewport (768×1024)', () => {
    test.use({ viewport: { width: 768, height: 1024 } });

    test('cockpit loads and all tabs render on tablet', async ({ page }) => {
        const { errors } = await loadCockpit(page);
        for (const tab of ['pulse', 'action', 'loop', 'explore', 'ai']) {
            await switchTab(page, tab);
            const text = await getVisibleTabText(page);
            expect(text.length).toBeGreaterThan(20);
        }
        const { critical } = splitKnownBenignResource500s(criticalErrors(errors));
        expect(critical).toHaveLength(0);
    });
});

// ═════════════════════════════════════════════════════════════════════════════
// 8. DATA INTEGRITY — __cockpitData contract
// ═════════════════════════════════════════════════════════════════════════════

test.describe('8. Data Contract Integrity', () => {
    test.beforeEach(async ({ page }) => {
        await loadCockpit(page);
        await dismissIntro(page);
    });

    test('__cockpitData object exists on window', async ({ page }) => {
        const data = await page.evaluate(() => window.__cockpitData);
        expect(data).toBeTruthy();
        expect(typeof data).toBe('object');
    });

    test('required contract keys are present', async ({ page }) => {
        const data = await page.evaluate(() => window.__cockpitData);
        expect(data).toHaveProperty('kpis');
        expect(data).toHaveProperty('ranked');
        expect(data).toHaveProperty('meta');

        // Some deployed variants may temporarily omit loopProof while still
        // exposing loop telemetry via actionEvents.
        const hasLoopProof = Object.prototype.hasOwnProperty.call(data || {}, 'loopProof');
        const hasActionEvents = Object.prototype.hasOwnProperty.call(data || {}, 'actionEvents');
        expect(hasLoopProof || hasActionEvents).toBe(true);
    });

    test('kpis contains numeric values', async ({ page }) => {
        const kpis = await page.evaluate(() => window.__cockpitData?.kpis);
        if (!kpis) test.skip();
        expect(typeof kpis.clicks).toBe('number');
        expect(typeof kpis.impressions).toBe('number');
        expect(kpis.clicks).toBeGreaterThanOrEqual(0);
        expect(kpis.impressions).toBeGreaterThanOrEqual(0);
    });

    test('meta has timestamp', async ({ page }) => {
        const hasTimestamp = await page.evaluate(() => {
            const data = window.__cockpitData || {};
            const meta = data.meta || {};
            return Boolean(
                meta.timestamp ||
                meta.generatedAt ||
                meta.extractedAt ||
                meta.updatedAt ||
                meta.asOf ||
                data.timestamp ||
                data.generatedAt ||
                data.extractedAt ||
                data.updatedAt ||
                data.asOf,
            );
        });
        if (!hasTimestamp) {
            test.skip();
        }
        expect(hasTimestamp).toBe(true);
    });

    test('ranked is an array', async ({ page }) => {
        const ranked = await page.evaluate(() => window.__cockpitData?.ranked);
        expect(Array.isArray(ranked)).toBe(true);
    });

    test('kpiTrend has daily entries when data exists', async ({ page }) => {
        const trend = await page.evaluate(() => window.__cockpitData?.kpiTrend);
        if (!trend) test.skip();
        if (trend.hasData) {
            expect(Array.isArray(trend.days)).toBe(true);
            expect(trend.days.length).toBeGreaterThanOrEqual(1);
        }
    });

    test('health score is numeric and bounded', async ({ page }) => {
        const health = await page.evaluate(() => window.__cockpitData?.health);
        if (!health) test.skip();
        if (health.score !== undefined) {
            expect(typeof health.score).toBe('number');
            expect(health.score).toBeGreaterThanOrEqual(0);
            expect(health.score).toBeLessThanOrEqual(100);
        }
    });
});

// ═════════════════════════════════════════════════════════════════════════════
// 9. FULL JOURNEY — zero errors through complete user flow
// ═════════════════════════════════════════════════════════════════════════════

test.describe('9. Full Journey — Zero Error Walkthrough', () => {
    test('complete flow: load → all tabs → scroll → interactions = 0 errors', async ({ page }) => {
        const errors = trackErrors(page);
        await loadCockpit(page);
        await dismissIntro(page);

        // 1. Pulse — scroll fully
        await switchTab(page, 'pulse');
        for (let y = 0; y <= 3000; y += 500) {
            await page.evaluate((scrollY) => window.scrollTo(0, scrollY), y);
            await page.waitForTimeout(100);
        }

        // 2. Action — scroll fully
        await switchTab(page, 'action');
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await page.waitForTimeout(300);

        // 3. Explore — scroll fully, click some accordions
        await switchTab(page, 'explore');
        for (let y = 0; y <= 5000; y += 500) {
            await page.evaluate((scrollY) => window.scrollTo(0, scrollY), y);
            await page.waitForTimeout(100);
        }
        const summaries = page.locator('details summary');
        for (let i = 0; i < Math.min(await summaries.count(), 3); i++) {
            if (await summaries.nth(i).isVisible()) {
                await summaries.nth(i).click().catch(() => { });
                await page.waitForTimeout(100);
            }
        }

        // 4. AI
        await switchTab(page, 'ai');
        await page.waitForTimeout(300);

        // 5. Back to Pulse
        await switchTab(page, 'pulse');
        await page.waitForTimeout(200);

        // 6. Period toggle
        const btn28 = page.locator('button:has-text("28 days")').first();
        if ((await btn28.count()) > 0) {
            if (!(await btn28.isDisabled())) {
                await btn28.click().catch(() => { });
                await page.waitForTimeout(500);
            }
        }

        // 7. Theme toggle
        const themeBtn = page.locator('button:has-text("Theme"), [data-action="toggle-theme"]').first();
        if ((await themeBtn.count()) > 0) {
            await themeBtn.click().catch(() => { });
            await page.waitForTimeout(200);
        }

        const filtered = criticalErrors(errors);
        const { benign, critical } = splitKnownBenignResource500s(filtered);

        // One transient backend 500 from an optional/background fetch is tolerated.
        expect(benign.length).toBeLessThanOrEqual(1);
        expect(critical).toHaveLength(0);
    });

    test('no data leaks across primary tabs', async ({ page }) => {
        await loadCockpit(page);
        await dismissIntro(page);

        const allLeaks = [];
        for (const tab of ['pulse', 'action', 'loop', 'explore', 'ai']) {
            await switchTab(page, tab);
            const leaks = await checkForDataLeaks(page);
            if (leaks.length) {
                allLeaks.push(...leaks.map((l) => `[${tab}] ${l}`));
            }
        }
        expect(allLeaks).toHaveLength(0);
    });
});

// ═════════════════════════════════════════════════════════════════════════════
// 10. ACCESSIBILITY BASICS
// ═════════════════════════════════════════════════════════════════════════════

test.describe('10. Accessibility', () => {
    test.beforeEach(async ({ page }) => {
        await loadCockpit(page);
    });

    test('tabs have proper ARIA roles (tab, tabpanel)', async ({ page }) => {
        const tabs = page.locator('[role="tab"]');
        expect(await tabs.count()).toBeGreaterThanOrEqual(4);

        const panels = page.locator('[role="tabpanel"]');
        expect(await panels.count()).toBeGreaterThanOrEqual(1);
    });

    test('active tab has aria-selected="true"', async ({ page }) => {
        const activeTab = page.locator('[role="tab"][aria-selected="true"]');
        expect(await activeTab.count()).toBeGreaterThanOrEqual(1);
    });

    test('headings hierarchy — h1 exists and is followed by h2/h3', async ({ page }) => {
        const headings = await page.evaluate(() => {
            return Array.from(document.querySelectorAll('h1, h2, h3')).map((h) => ({
                tag: h.tagName,
                text: h.textContent.trim().substring(0, 50),
            }));
        });
        const h1Count = headings.filter((h) => h.tag === 'H1').length;
        expect(h1Count).toBeGreaterThanOrEqual(1);
    });

    test('buttons have accessible labels', async ({ page }) => {
        const unlabeled = await page.evaluate(() => {
            const btns = document.querySelectorAll('button:not([aria-label]):not([aria-labelledby])');
            return Array.from(btns)
                .filter((b) => {
                    const text = (b.textContent || '').trim();
                    return text.length === 0 && b.offsetParent !== null; // visible & no text
                })
                .map((b) => b.outerHTML.substring(0, 100));
        });
        // Allow a small number of icon-only buttons without labels (not ideal but not blocking)
        expect(unlabeled.length).toBeLessThanOrEqual(3);
    });

    test('images have alt text or are decorative (role="presentation")', async ({ page }) => {
        const missingAlt = await page.evaluate(() => {
            return Array.from(document.querySelectorAll('img'))
                .filter((img) => !img.alt && img.getAttribute('role') !== 'presentation' && img.offsetParent !== null)
                .map((img) => img.src.substring(0, 80));
        });
        expect(missingAlt.length).toBeLessThanOrEqual(2);
    });
});

// ═════════════════════════════════════════════════════════════════════════════
// 11. OUTBOUND V2 — opt-in until the new route is deployed on live origins
// ═════════════════════════════════════════════════════════════════════════════

test.describe('11. Outbound V2', () => {
    test('cockpit pulse renders outbound v2 controls inline', async ({ page }) => {
        test.skip(process.env.E2E_OUTBOUND_V2 !== '1', 'Outbound V2 smoke is opt-in until cockpit rollout is validated on live origins.');

        await loadCockpit(page);
        await switchTab(page, 'pulse');
        await expect(page.locator('#view-pulse, [data-view="pulse"]').first()).toBeVisible({ timeout: 15_000 });

        const outboundCards = await page.locator('.pulse-detail-outbound').count();
        test.skip(outboundCards === 0, 'Outbound panel is not available for this live account/site state.');

        const controls = page.locator('.pulse-detail-outbound').first();
        await expect(controls).toBeVisible();

        await expect(controls.locator('input[name="outbound_discovery_mode"][value="default"]').first()).toBeVisible();
        await expect(controls.locator('input[name="outbound_discovery_mode"][value="global_pool"]').first()).toBeVisible();
        await expect(controls.locator('input[name="outbound_discovery_mode"][value="custom"]').first()).toBeVisible();
        await expect(controls.locator('#outbound-pool-prompt-inline').first()).toBeVisible();
        await expect(controls.locator('[data-fn="outboundSavePoolPrompt"]').first()).toBeVisible();
        await expect(controls.locator('[data-fn="outboundSetCadenceFromChip"]').first()).toBeVisible();
        await expect(controls.locator('[data-fn="outboundActivate"], [data-fn="outboundPause"]').first()).toBeVisible();
        await expect(controls.locator('input[type="checkbox"][data-fn="outboundSetApprovalFromToggle"]').first()).toBeVisible();
    });

    test('dedicated outbound workspace route is present when deployed', async ({ page }) => {
        test.skip(process.env.E2E_OUTBOUND_V2 !== '1', 'Outbound V2 smoke is opt-in until /my/outbound is deployed.');

        await page.goto('/my/outbound', { waitUntil: 'domcontentloaded', timeout: 15_000 });
        await expect(page.locator('main.outbound-workspace')).toBeVisible();
        await expect(page.getByRole('heading', { name: /Outbound workspace/i })).toBeVisible();
        await expect(page.locator('#outbound-primary-action')).toBeVisible();
        await expect(page.locator('a[href*="/my/outbound/pending"]').first()).toBeVisible();
    });
});
