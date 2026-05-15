import { test, expect } from '@playwright/test';

import { buildCockpitHTML } from '../../src/visualization/cockpit/cockpit-html-refactored.mjs';
import { buildExploreView } from '../../src/visualization/cockpit/components/explore-view.mjs';
import { buildGrowthView } from '../../src/visualization/cockpit/components/growth-view.mjs';
import { getCockpitCSS } from '../../src/visualization/cockpit/cockpit-styles.mjs';
import { getCockpitJS } from '../../src/visualization/cockpit/cockpit-scripts.mjs';

const FIXTURE_ORIGIN = 'https://visibility.clodo.dev';

function makeCockpitData() {
    const now = Date.now();
    return {
        health: { score: 72, grade: 'B', emoji: 'B', breakdown: [], ringColor: 'var(--ring-ok)' },
        kpis: {
            clicks: 500,
            impressions: 10000,
            ctr: 5,
            position: 8,
            potential: 200,
            clicksDelta: 15,
            ctrDelta: 0.3,
            positionDelta: -1.2,
        },
        ranked: [
            {
                rank: 1,
                type: 'insight',
                id: 'ins-1',
                title: 'Fix low CTR pages',
                why: 'CTR is lagging expected benchmarks.',
                severity: 'high',
                score: 3.1,
                estimatedImpact: 3.5,
                effort: 'low',
                effortTime: '15 min',
                pageCount: 2,
                pageDetails: [
                    {
                        url: 'https://example.com/a',
                        path: '/a',
                        whatToDo: ['Rewrite title'],
                        problem: 'Low CTR',
                    },
                    {
                        url: 'https://example.com/b',
                        path: '/b',
                        whatToDo: ['Add meta description'],
                        problem: 'Missing meta',
                    },
                ],
                status: 'generated',
                actions: ['Rewrite titles'],
                evidence: 'GSC data',
            },
        ],
        quickWins: [
            {
                insightId: 'ins-1',
                url: 'https://example.com/a',
                path: '/a',
                task: 'Rewrite title tag',
                time: '5 min',
                severity: 'high',
            },
        ],
        progress: { total: 10, completed: 3, inProgress: 2, dismissed: 1, remaining: 4, pct: 30 },
        meta: {
            timestamp: '2026-04-26 09:00',
            gscEndDate: '2026-04-25',
            dateRange: 'Apr 1-25, 2026',
            sourceCount: 3,
            totalInsights: 10,
            siteDomain: 'example.com',
            siteUrl: 'https://example.com',
            activePropertyDomain: 'example.com',
            activePropertySiteUrl: 'sc-domain:example.com',
            availableProperties: [
                { siteUrl: 'sc-domain:example.com', domain: 'example.com' },
                { siteUrl: 'sc-domain:blog.example.com', domain: 'blog.example.com' },
            ],
            dimensions: { queries: 200, pages: 30, countries: 12 },
            cockpitLazyViewsEnabled: true,
            productName: 'Visibility Engine',
            operatingMode: 'balanced',
            operatingModeLabel: 'Balanced',
            operatingModeRationale: 'Steady operating cadence.',
        },
        allInsights: [],
        aiRecs: [],
        recStatusMap: new Map(),
        scatterData: { series: [] },
        sparklineData: { sparklines: [{ keyword: 'test', direction: 'improving', data: [1, 2, 3] }] },
        geoData: { rows: [{ country: 'USA', clicks: 100, impressions: 2000, avgCTR: 5, avgPosition: 8 }] },
        siteStats: {
            totalPages: 30,
            totalQueries: 200,
            trafficTrend: 'increasing',
            topQueries: [],
            strikingDistance: [],
            highImpLowCtr: [],
            connectedPlatforms: ['GSC', 'Cloudflare', 'AI Engine'],
        },
        keywordTrends: { total: 50, improving: 20, declining: 5, stable: 25 },
        verdict: { grade: 'B', summary: 'Good foundation' },
        findings: [{ type: 'positive', text: 'Traffic growing' }],
        contentAudit: null,
        contentRewrites: null,
        aiEngineStatus: { available: true, connectionMethod: 'service-binding', userHasAccess: true },
        aiForecasts: {
            predictions: [
                {
                    metric: 'clicks',
                    label: 'Clicks',
                    currentValue: 500,
                    predictedValue: 640,
                    delta: 140,
                    deltaPct: 28,
                },
            ],
        },
        aiSummary: 'Site has room for growth',
        impactData: null,
        kpiTrend: {
            days: [
                { date: '2026-04-19', clicks: 15, impressions: 300, ctr: 5 },
                { date: '2026-04-20', clicks: 19, impressions: 340, ctr: 5.6 },
                { date: '2026-04-21', clicks: 18, impressions: 360, ctr: 5 },
                { date: '2026-04-22', clicks: 20, impressions: 370, ctr: 5.4 },
                { date: '2026-04-23', clicks: 21, impressions: 390, ctr: 5.3 },
                { date: '2026-04-24', clicks: 22, impressions: 410, ctr: 5.4 },
                { date: '2026-04-25', clicks: 24, impressions: 430, ctr: 5.6 },
            ],
            hasData: true,
        },
        actionEvents: [{ date: '2026-04-22', title: 'Fixed titles', keywords: ['seo'], pages: [], status: 'completed' }],
        geoOpportunities: [
            {
                country: 'Germany',
                clicks: 5,
                impressions: 500,
                ctr: 1,
                position: 15,
                avgCTR: 5,
                gapPercent: 80,
                recommendation: 'Consider localizing content.',
            },
        ],
        opportunities: [],
        consolidatedData: {
            metadata: { dataLagDays: 1 },
            gsc: { queries: [{ query: 'visibility analytics', clicks: 24, impressions: 430 }] },
        },
        authContext: { isAuthenticated: true, logoutUrl: '/my/logout' },
        agentQueue: [
            {
                id: 'agent-1',
                scope: 'owner@example.com',
                status: 'pending_approval',
                agentAction: 'generate_schema:FAQPage',
                title: 'Add FAQ Schema',
                description: 'Add FAQ structured data to the pricing page.',
                fix: { jsonLd: {} },
                insightType: 'entity-authority',
                severity: 'medium',
                projectedImpact: 10,
                riskLevel: 'low',
                origin: 'insights_engine',
                affectedPages: ['/pricing'],
                affectedKeywords: ['faq schema'],
                rollbackId: null,
                contractId: null,
                outcome: null,
                timeline: [{ status: 'proposed', at: now }],
                createdAt: now - 3600000,
                updatedAt: now - 1800000,
            },
            {
                id: 'agent-2',
                scope: 'owner@example.com',
                status: 'executing',
                agentAction: 'refresh_page_copy',
                title: 'Refresh service page copy',
                description: 'Updating stale service copy.',
                fix: {},
                insightType: 'content-gap',
                severity: 'low',
                projectedImpact: 4,
                riskLevel: 'low',
                origin: 'ai_engine',
                affectedPages: ['/services'],
                affectedKeywords: ['seo services'],
                rollbackId: 'rb-1',
                contractId: 'ct-1',
                outcome: null,
                timeline: [{ status: 'approved', at: now - 7200000 }],
                createdAt: now - 7200000,
                updatedAt: now - 300000,
            },
        ],
        agentLedger: [
            {
                title: 'Added FAQ Schema',
                insightType: 'entity-authority',
                outcome: { classification: 'positive', actualDelta: 12 },
                completedAt: now - 86400000,
            },
        ],
        agentCumulativeImpact: {
            positiveCount: 1,
            neutralCount: 0,
            negativeCount: 0,
            totalClicksGained: 12,
        },
        automationPolicy: {
            enabled: true,
            approvalMode: 'semi_auto',
            quietHoursStart: 22,
            quietHoursEnd: 7,
            dailyLimit: 5,
            cooldownMinutes: 30,
        },
    };
}

function makeGrowthPlan() {
    return {
        generatedAt: '2026-04-26T09:00:00.000Z',
        dataQuality: { warning: 'Sample fixture plan for regression coverage.' },
        current: { dailyImpressions: 420 },
        baseline14Day: { impressions: 6200, clicks: 340, growthPct: 7.8 },
        paths: [
            {
                id: 'quick-wins',
                label: 'Quick wins',
                headline: 'Lift CTR on existing demand.',
                description: 'Refresh titles and descriptions on high-impression pages.',
                effort: 'low',
                timeToImpact: '3-5 days',
                projectedUplift: { impressions: 900, clicks: 42 },
                confidence: 'high',
                signalCount: 2,
                topSignals: [
                    {
                        query: 'visibility analytics',
                        position: 4,
                        actualCTR: 2.2,
                        expectedCTR: 4.8,
                        estimatedClickUplift: 18,
                    },
                ],
            },
            {
                id: 'rank-climbers',
                label: 'Rank climbers',
                headline: 'Push near-page-one terms upward.',
                description: 'Tighten internal links and depth on striking-distance keywords.',
                effort: 'medium',
                timeToImpact: '7-10 days',
                projectedUplift: { impressions: 1300, clicks: 55 },
                confidence: 'medium',
                signalCount: 1,
                topSignals: [
                    {
                        query: 'seo cockpit',
                        currentPosition: 11,
                        targetPosition: 7,
                        impressions: 1800,
                        estimatedClickUplift: 21,
                    },
                ],
            },
            {
                id: 'reach-expander',
                label: 'Reach expander',
                headline: 'Publish missing intent coverage.',
                description: 'Create one fresh supporting page for underserved demand.',
                effort: 'medium',
                timeToImpact: '10-14 days',
                projectedUplift: { impressions: 1600, clicks: 36 },
                confidence: 'medium',
                signalCount: 1,
                topSignals: [
                    {
                        query: 'visibility engine dashboard',
                        position: 17,
                        impressions: 900,
                        type: 'new',
                    },
                ],
            },
        ],
        combinedBestCase: { impressions: 3800, clicks: 133, note: 'If all three paths land cleanly.' },
    };
}

function extractViewInner(html, viewId) {
    const escapedViewId = String(viewId || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(
        `<(main|section)\\b[^>]*\\bid=["']${escapedViewId}["'][^>]*>([\\s\\S]*?)<\\/\\1>`,
        'i'
    );
    const match = pattern.exec(html || '');
    return match ? match[2] : null;
}

function criticalErrors(errors) {
    return errors.filter((entry) => {
        return !entry.includes('favicon') && !entry.includes('Content Security Policy');
    });
}

function trackErrors(page) {
    const errors = [];
    page.on('pageerror', (err) => errors.push(String(err.message || err)));
    page.on('console', (msg) => {
        if (msg.type() === 'error') {
            errors.push(msg.text());
        }
    });
    return errors;
}

async function installFixtureRoutes(page) {
    const data = makeCockpitData();
    const html = buildCockpitHTML(data);
    const css = getCockpitCSS();
    const js = getCockpitJS();
    const growthPlan = makeGrowthPlan();

    await page.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());

        if (request.method() === 'POST' && url.pathname === '/api/client-performance') {
            await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
            return;
        }

        if (request.method() === 'POST' && url.pathname === '/api/client-error') {
            await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
            return;
        }

        if (url.pathname === '/my' || url.pathname === '/cockpit') {
            await route.fulfill({ status: 200, contentType: 'text/html', body: html });
            return;
        }

        if (url.pathname === '/cockpit.css') {
            await route.fulfill({ status: 200, contentType: 'text/css', body: css });
            return;
        }

        if (url.pathname === '/cockpit.js') {
            await route.fulfill({ status: 200, contentType: 'application/javascript', body: js });
            return;
        }

        if (url.pathname === '/api/my/cockpit-view') {
            const view = url.searchParams.get('view');
            const fullHtml = view === 'explore' ? buildExploreView(data) : view === 'growth' ? buildGrowthView(data) : '';
            const partialHtml = fullHtml ? extractViewInner(fullHtml, `view-${view}`) : '';
            await route.fulfill({
                status: partialHtml ? 200 : 404,
                contentType: 'application/json',
                body: JSON.stringify(partialHtml ? { html: partialHtml } : { error: 'unknown view' }),
            });
            return;
        }

        if (url.pathname === '/api/my/growth-plan' || url.pathname === '/api/my/growth-plan/generate') {
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify(
                    url.pathname.endsWith('/generate')
                        ? { success: true, data: growthPlan }
                        : { success: true, data: { plan: growthPlan } }
                ),
            });
            return;
        }

        if (url.pathname === '/api/my/recommendations') {
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ ranked: data.ranked }),
            });
            return;
        }

        if (url.pathname === '/api/my/cockpit-data') {
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ pending: false, meta: { refreshing: false } }),
            });
            return;
        }

        if (url.pathname === '/api/agent/queue' && request.method() === 'GET') {
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ pendingApproval: data.agentQueue.filter((item) => item.status === 'pending_approval') }),
            });
            return;
        }

        if (url.pathname === '/api/v1/automation/policy' && request.method() === 'PUT') {
            await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
            return;
        }

        if (url.pathname.startsWith('/api/agent/queue/')) {
            const parts = url.pathname.split('/');
            const agentId = parts[parts.length - 1];
            const queueId = parts[parts.length - 2];

            if (request.method() === 'GET') {
                const item = data.agentQueue.find((entry) => entry.id === agentId) || data.agentQueue[0];
                await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: item }) });
                return;
            }

            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ ok: true, success: true, id: queueId }),
            });
            return;
        }

        if (url.pathname === '/api/ai/forecasts') {
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ success: true, forecasts: data.aiForecasts }),
            });
            return;
        }

        if (url.pathname === '/api/ai/chat') {
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ response: 'Focus on the low CTR pricing pages first.' }),
            });
            return;
        }

        if (url.pathname.startsWith('/api/')) {
            await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
            return;
        }

        if (url.pathname.startsWith('/dashboard/')) {
            await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
            return;
        }

        if (/\.(ico|png|svg|jpg|jpeg|webp)$/i.test(url.pathname)) {
            await route.fulfill({ status: 204, body: '' });
            return;
        }

        await route.fulfill({ status: 404, contentType: 'text/plain', body: 'not found' });
    });
}

async function loadFixtureCockpit(page) {
    await installFixtureRoutes(page);
    await page.goto(`${FIXTURE_ORIGIN}/my?lazy_views=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle');
    await page.waitForFunction(() => Boolean(window.__cockpitData && window.switchView));
}

async function switchView(page, view) {
    await page.evaluate(async (targetView) => {
        await window.switchView(targetView);
    }, view);

    await page.waitForFunction((targetView) => {
        const el = document.getElementById(`view-${targetView}`);
        if (!el) return false;
        return el.classList.contains('active') || el.getAttribute('aria-hidden') !== 'true';
    }, view);
    await page.waitForTimeout(150);
}

async function exerciseView(page, view) {
    if (view === 'pulse') {
        await page.evaluate(() => {
            document.querySelector('#view-pulse .view-btn[data-view="change"]')?.click();
        });
        await page.waitForTimeout(100);
        await page.evaluate(() => {
            document.querySelector('#view-pulse .view-btn[data-view="values"]')?.click();
        });
        return;
    }

    if (view === 'action') {
        const allTab = page.locator('#view-action .mission-tab[data-tab="all"]').first();
        if (await allTab.count()) {
            await allTab.click();
            await expect(allTab).toHaveAttribute('aria-selected', 'true');
        }
        return;
    }

    if (view === 'explore') {
        const search = page.locator('#view-explore .page-search-input').first();
        if (await search.count()) {
            await search.fill('pricing');
            await search.fill('');
        }
        return;
    }

    if (view === 'ai') {
        const chip = page.locator('#view-ai .ai-suggest-chip').first();
        if (await chip.count()) {
            await chip.click();
            await page.waitForSelector('#ai-chat-messages .ai-msg-system');
        }
        return;
    }

    if (view === 'growth') {
        const generate = page.locator('#view-growth #gr-generate-btn').first();
        if (await generate.count()) {
            await generate.click();
            await page.waitForSelector('#view-growth .gr-path-card');
            const toggle = page.locator('#view-growth .gr-toggle-signals').first();
            if (await toggle.count()) {
                await toggle.click();
                await expect(toggle).toHaveAttribute('aria-expanded', 'true');
            }
        }
        return;
    }

    if (view === 'agent') {
        const detailBtn = page.locator('#view-agent .btn-detail').first();
        if (await detailBtn.count()) {
            await detailBtn.click();
            await page.waitForSelector('#agent-detail-overlay .agent-detail-content');
            await page.locator('#agent-detail-overlay .agent-detail-close').click();
        }
    }
}

function getScreenshotTarget(page, view) {
    if (view === 'agent') {
        return page.locator('#view-agent').first();
    }
    return page.locator(`#view-${view} .view-shell`).first();
}

test.describe('Cockpit deferred closure coverage', () => {
    test('lazy Explore and Growth views hydrate and initialize after DOM injection', async ({ page }) => {
        const errors = trackErrors(page);

        await loadFixtureCockpit(page);

        await expect(page.locator('#view-explore[data-lazy-view="explore"]')).toHaveCount(1);
        await expect(page.locator('#view-growth[data-lazy-view="growth"]')).toHaveCount(1);

        await switchView(page, 'explore');

        await page.waitForFunction(() => !document.getElementById('view-explore')?.hasAttribute('data-lazy-view'));
        await page.waitForFunction(() => !document.getElementById('view-growth')?.hasAttribute('data-lazy-view'));
        await page.waitForFunction(() => window.__exploreLoaded === true);

        await expect(page.locator('#view-explore .view-shell').first()).toBeVisible();
        await expect(page.locator('#view-growth .view-shell').first()).toBeVisible();

        await switchView(page, 'growth');
        await page.waitForFunction(() => window.__growthLoaded === true);
        await expect(page.locator('#view-growth .gr-path-card').first()).toBeVisible();

        const nonBenign = criticalErrors(errors);
        expect(nonBenign, nonBenign.join('\n')).toHaveLength(0);
    });

    test('browser interactions stay healthy across all six cockpit views', async ({ page }) => {
        const errors = trackErrors(page);
        const views = ['pulse', 'action', 'explore', 'ai', 'growth', 'agent'];

        await loadFixtureCockpit(page);

        for (const view of views) {
            await switchView(page, view);
            await expect(page.locator(`#view-${view}`)).toBeVisible();
            await exerciseView(page, view);
        }

        const nonBenign = criticalErrors(errors);
        expect(nonBenign, nonBenign.join('\n')).toHaveLength(0);
    });

    test('all six cockpit views keep visual baselines', async ({ page }) => {
        const views = ['pulse', 'action', 'explore', 'ai', 'growth', 'agent'];

        await loadFixtureCockpit(page);

        for (const view of views) {
            await switchView(page, view);
            const target = getScreenshotTarget(page, view);
            await expect(target).toBeVisible();
            await expect(target).toHaveScreenshot(`cockpit-${view}-view.png`, {
                animations: 'disabled',
                caret: 'hide',
            });
        }
    });

    test('guarded recursive traversal keeps insight-to-resolution paths usable', async ({ page }) => {
        const errors = trackErrors(page);

        await loadFixtureCockpit(page);

        const report = await page.evaluate(async () => {
            const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
            const tabIds = ['tab-pulse', 'tab-action', 'tab-explore', 'tab-loop', 'tab-copilot'];

            const unsafePattern = /(refresh|share|download|email|whatsapp|slack|log out|theme|more actions|manage billing|settings)/i;
            const resolutionPattern = /(start|fix|done|next page|complete|save|apply|scan my pages|add note|review)/i;
            const insightPattern = /(why this matters|watch this|opportunit|insight|understand your audience|mission)/i;

            function isExplicitlyUnsafe(el) {
                if (!el) {
                    return false;
                }
                const selfFlag = el.getAttribute('data-crawl-safe');
                if (selfFlag === 'false') {
                    return true;
                }
                const parentUnsafe = el.closest('[data-crawl-safe="false"]');
                return Boolean(parentUnsafe);
            }

            function normalizeText(el) {
                return (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim();
            }

            function isVisible(el) {
                if (!el) return false;
                const style = getComputedStyle(el);
                if (style.display === 'none' || style.visibility === 'hidden') return false;
                const rect = el.getBoundingClientRect();
                return rect.width > 0 && rect.height > 0;
            }

            function nodeDepth(el, panel) {
                let depth = 0;
                let current = el;
                while (current && current !== panel) {
                    current = current.parentElement;
                    depth += 1;
                }
                return depth;
            }

            function candidates(panel) {
                const nodes = Array.from(panel.querySelectorAll('button, [role="button"], summary, [aria-expanded], a[href^="#"]'));
                return nodes.filter((el) => isVisible(el) && normalizeText(el).length > 0);
            }

            const summary = {
                tabsAccessible: 0,
                totalVisitedNodes: 0,
                totalUnsafeBlocked: 0,
                explicitUnsafeBlocked: 0,
                fallbackUnsafeBlocked: 0,
                totalFailedClicks: 0,
                maxDepthObserved: 0,
                unlabeledInteractiveCount: 0,
                tabs: [],
            };

            for (const tabId of tabIds) {
                const tab = document.getElementById(tabId);
                if (!tab) {
                    summary.tabs.push({ tabId, accessible: false, reason: 'tab-not-found' });
                    continue;
                }

                tab.click();
                await sleep(220);

                const panelId = tab.getAttribute('aria-controls');
                const panel = panelId ? document.getElementById(panelId) : null;
                if (!panel || getComputedStyle(panel).display === 'none') {
                    summary.tabs.push({ tabId, panelId, accessible: false, reason: 'panel-not-visible' });
                    continue;
                }

                summary.tabsAccessible += 1;
                const panelText = (panel.textContent || '').toLowerCase();
                const hasInsightSignals = insightPattern.test(panelText);

                const seen = new Set();
                let blockedUnsafe = 0;
                let blockedUnsafeExplicit = 0;
                let blockedUnsafeFallback = 0;
                let failedClicks = 0;
                let resolutionClicks = 0;
                let minResolutionDepth = null;
                let panelMaxDepth = 0;

                let pass = 0;
                let discoveredNew = true;
                while (discoveredNew && pass < 4) {
                    discoveredNew = false;
                    pass += 1;
                    const list = candidates(panel);

                    for (const node of list) {
                        const label = normalizeText(node).slice(0, 140);
                        const depth = nodeDepth(node, panel);
                        panelMaxDepth = Math.max(panelMaxDepth, depth);
                        const key = `${node.tagName}|${label}|${depth}`;

                        if (seen.has(key)) {
                            continue;
                        }
                        seen.add(key);
                        discoveredNew = true;

                        if (isExplicitlyUnsafe(node)) {
                            blockedUnsafe += 1;
                            blockedUnsafeExplicit += 1;
                            continue;
                        }

                        if (unsafePattern.test(label)) {
                            blockedUnsafe += 1;
                            blockedUnsafeFallback += 1;
                            continue;
                        }

                        try {
                            node.scrollIntoView({ block: 'center' });
                            node.click();
                            await sleep(90);

                            if (resolutionPattern.test(label)) {
                                resolutionClicks += 1;
                                if (minResolutionDepth === null || depth < minResolutionDepth) {
                                    minResolutionDepth = depth;
                                }
                            }
                        } catch {
                            failedClicks += 1;
                        }
                    }
                }

                const unlabeledNow = candidates(panel).filter((el) => normalizeText(el).length === 0).length;
                summary.unlabeledInteractiveCount += unlabeledNow;
                summary.totalVisitedNodes += seen.size;
                summary.totalUnsafeBlocked += blockedUnsafe;
                summary.explicitUnsafeBlocked += blockedUnsafeExplicit;
                summary.fallbackUnsafeBlocked += blockedUnsafeFallback;
                summary.totalFailedClicks += failedClicks;
                summary.maxDepthObserved = Math.max(summary.maxDepthObserved, panelMaxDepth);

                summary.tabs.push({
                    tabId,
                    panelId,
                    accessible: true,
                    hasInsightSignals,
                    visitedNodes: seen.size,
                    blockedUnsafe,
                    blockedUnsafeExplicit,
                    blockedUnsafeFallback,
                    failedClicks,
                    panelMaxDepth,
                    resolutionClicks,
                    minResolutionDepth,
                });
            }

            return summary;
        });

        expect(report.tabsAccessible).toBe(5);
        expect(report.totalFailedClicks).toBe(0);
        expect(report.unlabeledInteractiveCount).toBe(0);
        expect(report.explicitUnsafeBlocked).toBeGreaterThan(0);

        const actionTab = report.tabs.find((entry) => entry.tabId === 'tab-action');
        expect(actionTab).toBeTruthy();
        expect(actionTab.hasInsightSignals).toBe(true);
        expect(actionTab.resolutionClicks).toBeGreaterThan(0);

        // Keep the tree reasonably shallow so users can resolve insights without excessive drilling.
        expect(report.maxDepthObserved).toBeLessThanOrEqual(12);
        expect(actionTab.minResolutionDepth).not.toBeNull();
        expect(actionTab.minResolutionDepth).toBeLessThanOrEqual(10);

        const nonBenign = criticalErrors(errors);
        expect(nonBenign, nonBenign.join('\n')).toHaveLength(0);
    });
});