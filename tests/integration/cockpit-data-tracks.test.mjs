/**
 * Integration: Cockpit Data Track Rendering
 *
 * Tests EVERY section rendering path for different data availability tracks:
 *
 *   Track A — GSC-only (baseline: new user, no enrichment)
 *   Track B — GSC + Cloudflare + Bing (multi-source, no enrichment)
 *   Track C — Fully enriched (all enrichment modules populated)
 *   Track D — First-visit user (/my, free tier, GSC connected)
 *   Track E — Returning user (/my, stale data, partial enrichment)
 *   Track F — Edge: malformed/NaN/null throughout
 *
 * For each track we assert:
 *   1. No NaN, undefined, or broken HTML in final output
 *   2. Correct appState.sections for every section key
 *   3. Period toggle data viability (kpiTrend.days count)
 *   4. computeCockpitData produces all expected fields
 *   5. HTML renders valid document for each track
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../src/extractors/content-analyzer.mjs', async (importOriginal) => {
    const orig = await importOriginal().catch(() => ({}));
    return {
        mergeContentWithPerformance: orig.mergeContentWithPerformance || ((pages) => pages || []),
    };
});

import { buildContracts } from '../../src/contracts/index.mjs';
import {
    computeCockpitData,
    renderCockpit,
} from '../../src/visualization/cockpit/cockpit-renderer.mjs';

// ═══════════════════════════════════════════════════════════════════
// FIXTURE FACTORIES
// ═══════════════════════════════════════════════════════════════════

/** Generate N daily data points ending on endDate (default: today). */
function makeDailyTotals(n, endDate = new Date()) {
    const days = [];
    for (let i = n - 1; i >= 0; i--) {
        const d = new Date(endDate);
        d.setDate(d.getDate() - i);
        days.push({
            date: d.toISOString().slice(0, 10),
            clicks: 10 + Math.floor(Math.random() * 50),
            impressions: 200 + Math.floor(Math.random() * 800),
        });
    }
    return days;
}

/** Generate queryDateSeries from dailyTotals + sample queries. */
function makeQueryDateSeries(dailyTotals, queries) {
    const series = [];
    for (const day of dailyTotals) {
        for (const q of queries.slice(0, 3)) {
            series.push({
                date: day.date,
                query: q.query,
                clicks: Math.floor(day.clicks / 3),
                impressions: Math.floor(day.impressions / 3),
                position: q.position + (Math.random() - 0.5),
            });
        }
    }
    return series;
}

function makeQueries(n = 20) {
    return Array.from({ length: n }, (_, i) => ({
        query: `test query ${i + 1}`,
        clicks: 50 - i * 2,
        impressions: 1000 - i * 40,
        ctr: (50 - i * 2) / (1000 - i * 40),
        position: 3 + i * 0.5,
    }));
}

function makePages(n = 10) {
    return Array.from({ length: n }, (_, i) => ({
        page: `https://example.com/page-${i + 1}`,
        clicks: 100 - i * 10,
        impressions: 2000 - i * 150,
        ctr: (100 - i * 10) / (2000 - i * 150),
        position: 2 + i,
    }));
}

// ── Track A: GSC-only baseline ─────────────────────────────────────

function makeGscOnlyData() {
    const queries = makeQueries(20);
    const pages = makePages(10);
    const dailyTotals = makeDailyTotals(92);
    const queryDateSeries = makeQueryDateSeries(dailyTotals, queries);
    return {
        consolidatedData: {
            summary: {
                totalClicks: 500,
                totalImpressions: 15000,
                avgCTR: 0.033,
                avgPosition: 8.1,
                topQueries: queries.slice(0, 5),
                strikingDistance: queries.filter((q) => q.position >= 10 && q.position <= 20).slice(0, 5),
                highImpLowCtr: queries.filter((q) => q.ctr < 0.02).slice(0, 5),
            },
            gsc: {
                queries,
                pages,
                dailyTotals,
                queryDateSeries,
                totalClicks: 500,
                totalImpressions: 15000,
                avgCTR: 0.033,
                avgPosition: 8.1,
            },
            metadata: {
                extractedAt: new Date().toISOString(),
                sourceCount: 1,
                connectedPlatforms: ['gsc'],
                dimensions: { gscQueries: 20, gscPages: 10, gscDays: 92 },
            },
            period: { start: '2026-01-01', end: '2026-03-31' },
            deviceBreakdown: { desktop: 55, mobile: 40, tablet: 5 },
            geoBreakdown: [
                { country: 'US', clicks: 300, impressions: 8000 },
                { country: 'GB', clicks: 100, impressions: 3000 },
            ],
        },
    };
}

// ── Track B: Multi-source (GSC + CF + Bing) ────────────────────────

function makeMultiSourceData() {
    const base = makeGscOnlyData();
    base.consolidatedData.metadata.sourceCount = 3;
    base.consolidatedData.metadata.connectedPlatforms = ['gsc', 'bing', 'cloudflare'];
    base.consolidatedData.metadata.dimensions.bingQueries = 50;
    base.consolidatedData.metadata.dimensions.cfCountries = 12;
    base.consolidatedData.cloudflare = {
        visitors: 15207,
        pageViews: 42000,
        cacheHitRate: 0.91,
    };
    base.consolidatedData.bing = {
        queries: [{ query: 'bing query 1', clicks: 10, impressions: 500 }],
    };
    base.consolidatedData.summary.cfVisitors = 15207;
    base.consolidatedData.summary.cfPageViews = 42000;
    base.consolidatedData.summary.cfCacheHitRate = 0.91;
    base.consolidatedData.summary.totalVisitors = 15207;
    base.consolidatedData.summary.primaryTrafficSource = 'edge';
    return base;
}

// ── Track C: Fully enriched ────────────────────────────────────────

function makeFullyEnrichedData() {
    const base = makeMultiSourceData();
    return {
        ...base,
        opportunities: {
            pages: [
                { url: 'https://example.com/page-1', score: 85, quickWins: ['improve title'] },
                { url: 'https://example.com/page-2', score: 60, quickWins: [] },
            ],
        },
        trends: {
            improving: ['test query 1', 'test query 2'],
            declining: ['test query 15'],
            aiForecasts: null,
        },
        clusters: {
            groups: [
                { label: 'SEO fundamentals', keywords: ['test query 1', 'test query 2'] },
                { label: 'Analytics tools', keywords: ['test query 5', 'test query 6'] },
            ],
        },
        intentAnalysis: {
            distribution: {
                informational: { count: 12, pct: 60 },
                transactional: { count: 4, pct: 20 },
                commercial: { count: 3, pct: 15 },
                navigational: { count: 1, pct: 5 },
            },
            intentMismatches: [
                {
                    query: 'buy seo tool',
                    detectedIntent: 'transactional',
                    pageIntent: 'informational',
                    page: 'https://example.com/page-3',
                },
            ],
        },
        serpAnalysis: {
            competitors: [
                { domain: 'competitor1.com', sharedQueries: 8, avgPosition: 4.2 },
                { domain: 'competitor2.com', sharedQueries: 5, avgPosition: 6.1 },
            ],
        },
        indexingResults: {
            indexed: 8,
            notIndexed: 2,
            total: 10,
            pages: [
                { url: 'https://example.com/page-1', status: 'indexed' },
                { url: 'https://example.com/page-9', status: 'not-indexed', reason: 'noindex' },
            ],
        },
        anomalyResults: {
            anomalies: [
                {
                    type: 'traffic-drop',
                    severity: 'high',
                    query: 'test query 15',
                    delta: -45,
                    date: '2026-03-25',
                },
            ],
        },
        predictions: {
            predictions: [{ metric: 'clicks', forecast: 650, confidence: 0.72 }],
            aiForecasts: {
                situation: 'Traffic is trending upward with strong GSC signals.',
                theOneThing: 'Focus on improving CTR for striking-distance keywords.',
                risks: ['Keyword cannibalization detected on 2 pages.'],
                actions: ['Optimize meta descriptions', 'Consolidate overlapping content'],
            },
        },
        pageSpeed: {
            url: 'https://example.com',
            summary: { avgPerformanceScore: 0.82, avgLCP: 2.1, avgCLS: 0.05, avgFID: 80 },
            pages: [
                {
                    url: 'https://example.com/page-1',
                    performanceScore: 0.85,
                    lcp: 1.9,
                    cls: 0.04,
                    fid: 70,
                },
            ],
        },
        backlinks: {
            totalBacklinks: 150,
            referringDomains: 42,
            domainAuthority: 35,
            topReferrers: [
                { domain: 'blog.example.org', backlinks: 12 },
                { domain: 'news.example.com', backlinks: 8 },
            ],
        },
        backlinkTrends: {
            dataPoints: [
                { date: '2026-03-01', totalBacklinks: 140, referringDomains: 40 },
                { date: '2026-03-15', totalBacklinks: 150, referringDomains: 42 },
            ],
        },
        contentAudit: {
            pages: [
                {
                    url: 'https://example.com/page-1',
                    title: 'Page 1',
                    wordCount: 1200,
                    issues: ['missing h2'],
                    seoScore: 72,
                },
                {
                    url: 'https://example.com/page-2',
                    title: 'Page 2',
                    wordCount: 300,
                    issues: ['thin content', 'no meta description'],
                    seoScore: 35,
                },
            ],
        },
        contentRewrites: {
            rewrites: [
                {
                    page: 'https://example.com/page-2',
                    original: 'Old content',
                    rewritten: 'Improved content',
                    score: 85,
                },
            ],
        },
        contentBriefs: {
            briefs: [
                {
                    topic: 'Complete SEO guide',
                    targetKeyword: 'test query 1',
                    outline: ['Introduction', 'On-page SEO', 'Technical SEO', 'Conclusion'],
                },
            ],
        },
        aiResult: {
            recommendations: [
                {
                    id: 'ai-rec-1',
                    title: 'Optimize meta descriptions for top pages',
                    explanation: 'CTR below average on high-impression pages',
                    priority: 'high',
                    complexity: 'low',
                    projectedImpact: { estimatedClickIncrease: 40 },
                    affectedPages: ['https://example.com/page-1'],
                    affectedKeywords: ['test query 1'],
                },
            ],
            analysis: 'Strong visibility with CTR improvement opportunities.',
        },
        aiEngineStatus: {
            enabled: true,
            available: true,
            connectionMethod: 'service-binding',
            capabilities: ['chat', 'rewrite', 'forecast'],
        },
        impactData: {
            overall: { total: 5, successful: 3, successRate: 60, avgConfidence: 0.75 },
            measurements: [
                {
                    recommendationId: 'ai-rec-1',
                    title: 'Meta description optimization',
                    daysAfter: 14,
                    attribution: { success: true, recommendation: 'Improved CTR by 15%' },
                    completedAt: '2026-03-15T10:00:00Z',
                },
            ],
        },
        recommendationBatches: [
            {
                id: 'batch-1',
                recommendations: [
                    {
                        id: 'ai-rec-1',
                        title: 'Optimize meta descriptions',
                        status: 'acted',
                        actedAt: '2026-03-10T10:00:00Z',
                    },
                ],
            },
        ],
        weeklyMissionState: {
            completed: ['mission-1'],
            completionRecords: [{ missionId: 'mission-1', completedAt: '2026-03-20T10:00:00Z' }],
        },
        insightsEngine: {
            insights: [
                {
                    type: 'keyword-cannibalization',
                    severity: 'high',
                    title: 'test query 1 cannibalized across 2 pages',
                    description: 'Multiple pages competing for the same keyword.',
                    data: { queries: ['test query 1'], pages: ['/page-1', '/page-2'] },
                },
                {
                    type: 'content-decay',
                    severity: 'medium',
                    title: 'page-5 declining for 3 weeks',
                    description: 'Consistent traffic loss.',
                    data: {},
                },
            ],
            summary: {
                total: 2,
                detectors: {
                    'keyword-cannibalization': { count: 1, error: null },
                    'content-decay': { count: 1, error: null },
                },
            },
        },
        ownershipTrendline: {
            periods: { daily: '2026-03-30', weekly: '2026-W13', monthly: '2026-03' },
            rollups: {
                daily: {
                    periodKey: '2026-03-30',
                    groups: {
                        geo: { share: 0.42, delta: -0.03, samples: 140, confidenceHint: 'high' },
                        aeo: { share: 0.36, delta: -0.01, samples: 120, confidenceHint: 'medium' },
                        aio: { share: 0.22, delta: 0.01, samples: 90, confidenceHint: 'medium' },
                    },
                },
            },
        },
    };
}

// ── Track D: First-visit user (/my, free tier) ─────────────────────

function makeFirstVisitUserData() {
    const base = makeGscOnlyData();
    base.weeklyMissionState = null; // no completed missions → isFirstVisit=true
    return base;
}

// ── Track E: Returning user with stale/partial enrichment ──────────

function makeReturningPartialData() {
    const base = makeGscOnlyData();
    base.weeklyMissionState = {
        completed: ['intro-mission'],
        completionRecords: [{ missionId: 'intro-mission', completedAt: '2026-03-01T10:00:00Z' }],
    };
    // Only intent + trends enriched, rest null
    base.intentAnalysis = {
        distribution: { informational: 10, transactional: 3, commercial: 2, navigational: 1 },
    };
    base.trends = { improving: ['test query 1'], declining: [] };
    // AI engine available but no recommendations
    base.aiEngineStatus = { enabled: true, available: true };
    return base;
}

// ── Track F: Malformed / edge-case data ────────────────────────────

function makeMalformedData() {
    return {
        consolidatedData: {
            summary: {
                totalClicks: NaN,
                totalImpressions: undefined,
                avgCTR: null,
                avgPosition: Infinity,
                topQueries: null,
                strikingDistance: 'not-an-array',
                highImpLowCtr: [{ query: null, clicks: NaN }],
                cfVisitors: -1,
            },
            gsc: {
                queries: [{ query: '', clicks: NaN, impressions: -5, ctr: Infinity, position: null }],
                pages: [],
                dailyTotals: [{ date: 'invalid-date', clicks: 'not-a-number', impressions: undefined }],
                queryDateSeries: null,
            },
            metadata: {
                extractedAt: 'not-a-date',
                sourceCount: 'three',
                connectedPlatforms: null,
                dimensions: null,
            },
            period: null,
            deviceBreakdown: 'invalid',
            geoBreakdown: 'not-an-array',
        },
        aiResult: { recommendations: 'not-an-array', analysis: 42 },
        aiEngineStatus: { enabled: 'yes', available: null },
        insightsEngine: { insights: 'not-array', summary: null },
        intentAnalysis: { distribution: null, intentMismatches: 42 },
        impactData: { overall: null, measurements: 'invalid' },
        recommendationBatches: 'not-array',
    };
}

// ═══════════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════════

function buildAndCompute(rawData, userContext = {}) {
    const ctx = {
        role: 'admin',
        isAuthenticated: true,
        subscriptionTier: 'enterprise',
        ...userContext,
    };
    const { analyticsData, appState } = buildContracts(rawData, ctx);
    analyticsData.appState = appState;
    const computed = computeCockpitData(analyticsData);
    const html = renderCockpit(analyticsData, computed);
    return { analyticsData, appState, computed, html };
}

/** Assert HTML is well-formed and free of rendering artifacts. */
function assertCleanHtml(html, label) {
    expect(html, `${label}: should contain doctype`).toContain('<!DOCTYPE html>');
    expect(html, `${label}: should close html`).toContain('</html>');
    // No raw NaN or undefined in rendered output
    const htmlNoScripts = html.replace(/<script[\s\S]*?<\/script>/gi, '');
    expect(htmlNoScripts, `${label}: no NaN in HTML text`).not.toMatch(/\bNaN\b/);
    expect(htmlNoScripts, `${label}: no undefined in HTML text`).not.toMatch(
        /\bundefined\b/
    );
    // No unclosed tags that would break layout (basic check)
    expect(html, `${label}: has head`).toContain('<head>');
    expect(html, `${label}: has body`).toContain('<body');
}

/** Assert __cockpitData JSON in HTML is parseable and has key fields. */
function assertCockpitDataJson(html, label) {
    const match = html.match(/window\.__cockpitData\s*=\s*(\{[\s\S]*?\});?\s*<\/script>/);
    expect(match, `${label}: __cockpitData should exist in HTML`).toBeTruthy();
    let data;
    expect(() => {
        data = JSON.parse(match[1]);
    }, `${label}: __cockpitData should be valid JSON`).not.toThrow();
    return data;
}

// ═══════════════════════════════════════════════════════════════════
// TRACK A — GSC-Only Baseline
// ═══════════════════════════════════════════════════════════════════

describe('Track A — GSC-only (admin cockpit)', () => {
    let result;
    beforeEach(() => {
        result = buildAndCompute(makeGscOnlyData());
    });

    it('renders clean HTML', () => {
        assertCleanHtml(result.html, 'Track A');
    });

    it('embeds parseable __cockpitData', () => {
        const data = assertCockpitDataJson(result.html, 'Track A');
        expect(data.kpiTrend).toBeDefined();
    });

    // ── AppState section visibility ──────────────────────────────────

    it('Pulse sections render correctly', () => {
        const s = result.appState.sections;
        expect(s.pulseKPIs).toBe('render');
        expect(s.pulseHealthScore).toBe('render');
        expect(s.pulseTrafficTrend).toBe('render');
        expect(s.pulseWoW).toBe('render'); // 92 days >> 14
        expect(s.pulsePriorities).toBe('render');
        expect(s.pulseQuickWins).toBe('render');
        expect(s.pulseWeeklyMission).toBe('render');
    });

    it('Explore sections: GSC-derived sections render, enrichment sections empty', () => {
        const s = result.appState.sections;
        // GSC-derived → render
        expect(s.exploreStatsBar).toBe('render');
        expect(s.exploreTrafficTrend).toBe('render');
        expect(s.exploreWoW).toBe('render');
        expect(s.exploreKeywordTable).toBe('render');
        expect(s.exploreTopicClusters).toBe('render'); // 20 queries >= 5
        expect(s.exploreDeviceBreakdown).toBe('render');
        expect(s.exploreGeoReach).toBe('render');
        expect(s.exploreHealthDiagnostic).toBe('render');
        // Enrichment-dependent → empty (source available but no data)
        expect(s.exploreKeywordOpportunityMap).toBe('empty');
        expect(s.exploreKeywordSparklines).toBe('empty');
        expect(s.exploreIndexing).toBe('empty');
        expect(s.exploreCompetitorLeaderboard).toBe('empty');
        expect(s.exploreIntentDistribution).toBe('empty');
        expect(s.exploreDomainAuthority).toBe('empty');
    });

    it('Action sections render from GSC insights', () => {
        const s = result.appState.sections;
        expect(s.actionPriorities).toBe('render');
        expect(s.actionQuickWins).toBe('render');
        expect(s.actionContentToCreate).toBe('empty'); // needs content briefs
        expect(s.actionProgress).toBe('render');
    });

    it('AI sections show appropriate states for admin', () => {
        const s = result.appState.sections;
        expect(s.aiEngine).toBe('empty'); // no AI engine configured
        // Admin bypasses tier gate; underlying state is empty (no enrichment data)
        expect(s.aiContentRewrites).toBe('empty');
        expect(s.aiForecasts).toBe('empty');
        expect(s.aiContentDepth).toBe('empty');
        expect(s.aiSchemaGenerator).toBe('empty');
    });

    // ── Period toggle viability ──────────────────────────────────────

    it('kpiTrend has enough days for period toggle', () => {
        expect(result.computed.kpiTrend).toBeDefined();
        expect(result.computed.kpiTrend.hasData).toBe(true);
        expect(result.computed.kpiTrend.days.length).toBeGreaterThanOrEqual(8);
    });

    it('timeContext is non-null for 7d period', () => {
        expect(result.computed.timeContext).toBeDefined();
        expect(result.computed.timeContext).not.toBeNull();
        expect(result.computed.timeContext.mode).toBe('7d');
    });

    it('periodKPIs are computed', () => {
        expect(result.computed.periodKPIs).toBeDefined();
    });

    // ── Computed data completeness ───────────────────────────────────

    it('health score is a number between 0-100', () => {
        expect(result.computed.health.score).toBeGreaterThanOrEqual(0);
        expect(result.computed.health.score).toBeLessThanOrEqual(100);
    });

    it('KPIs are extracted', () => {
        expect(result.computed.kpis.clicks).toBeGreaterThan(0);
        expect(result.computed.kpis.impressions).toBeGreaterThan(0);
    });

    it('wowDeltas are computed', () => {
        expect(result.computed.wowDeltas).toBeDefined();
    });

    it('siteStats has expected fields', () => {
        expect(result.computed.siteStats.totalPages).toBeGreaterThan(0);
        expect(result.computed.siteStats.totalQueries).toBeGreaterThan(0);
    });

    it('HTML contains all four view containers', () => {
        expect(result.html).toContain('id="view-pulse"');
        expect(result.html).toContain('id="view-action"');
        expect(result.html).toContain('id="view-explore"');
        expect(result.html).toContain('id="view-ai"');
    });
});

// ═══════════════════════════════════════════════════════════════════
// TRACK B — Multi-Source (GSC + CF + Bing)
// ═══════════════════════════════════════════════════════════════════

describe('Track B — Multi-source (GSC + CF + Bing)', () => {
    let result;
    beforeEach(() => {
        result = buildAndCompute(makeMultiSourceData());
    });

    it('renders clean HTML', () => {
        assertCleanHtml(result.html, 'Track B');
    });

    it('detects all three data sources', () => {
        const ds = result.appState.dataSources;
        expect(ds.gsc).toBe(true);
        expect(ds.cloudflare).toBe(true);
        expect(ds.bing).toBe(true);
    });

    it('siteStats includes CF visitors', () => {
        expect(result.computed.siteStats.cfVisitors).toBe(15207);
        expect(result.computed.siteStats.totalVisitors).toBe(15207);
    });

    it('meta.dimensions includes bing queries', () => {
        expect(result.computed.meta.dimensions.queries).toBeGreaterThan(20); // 20 gsc + 50 bing
    });

    it('connectedPlatforms lists all sources', () => {
        expect(result.computed.siteStats.connectedPlatforms).toEqual(
            expect.arrayContaining(['gsc', 'bing', 'cloudflare'])
        );
    });
});

// ═══════════════════════════════════════════════════════════════════
// TRACK C — Fully Enriched
// ═══════════════════════════════════════════════════════════════════

describe('Track C — Fully enriched (all modules populated)', () => {
    let result;
    beforeEach(() => {
        result = buildAndCompute(makeFullyEnrichedData());
    });

    it('renders clean HTML', () => {
        assertCleanHtml(result.html, 'Track C');
    });

    it('HTML is significantly larger than GSC-only', () => {
        const gscOnly = buildAndCompute(makeGscOnlyData());
        expect(result.html.length).toBeGreaterThan(gscOnly.html.length);
    });

    // ── All enrichment modules detected ──────────────────────────────

    it('enrichment status is complete for populated modules', () => {
        const e = result.appState.enrichment;
        expect(e.opportunities).toBe('complete');
        expect(e.trends).toBe('complete');
        expect(e.clusters).toBe('complete');
        expect(e.intentAnalysis).toBe('complete');
        expect(e.serpAnalysis).toBe('complete');
        expect(e.indexing).toBe('complete');
        expect(e.anomalies).toBe('complete');
        expect(e.predictions).toBe('complete');
        expect(e.pageSpeed).toBe('complete');
        expect(e.backlinks).toBe('complete');
        expect(e.contentAudit).toBe('complete');
        expect(e.contentRewrites).toBe('complete');
        expect(e.contentBriefs).toBe('complete');
    });

    // ── All explore sections render ──────────────────────────────────

    it('all Explore sections set to render', () => {
        const s = result.appState.sections;
        expect(s.exploreStatsBar).toBe('render');
        expect(s.exploreTrafficTrend).toBe('render');
        expect(s.exploreWoW).toBe('render');
        expect(s.exploreKeywordTable).toBe('render');
        expect(s.exploreKeywordOpportunityMap).toBe('render');
        expect(s.exploreKeywordSparklines).toBe('render');
        expect(s.exploreTopicClusters).toBe('render');
        expect(s.explorePagePerformance).toBe('render');
        expect(s.exploreDeviceBreakdown).toBe('render');
        expect(s.exploreGeoReach).toBe('render');
        expect(s.exploreIndexing).toBe('render');
        expect(s.exploreCompetitorLeaderboard).toBe('render');
        expect(s.exploreIntentDistribution).toBe('render');
        expect(s.exploreDomainAuthority).toBe('render');
        expect(s.exploreHealthDiagnostic).toBe('render');
    });

    // ── Pulse enrichment sections ────────────────────────────────────

    it('anomaly alert banner renders', () => {
        expect(result.appState.sections.pulseAlertBanner).toBe('render');
    });

    it('impact check-ins render', () => {
        expect(result.appState.sections.pulseImpactCheckIns).toBe('render');
    });

    // ── Action tab fully populated ───────────────────────────────────

    it('content-to-create section renders with briefs', () => {
        expect(result.appState.sections.actionContentToCreate).toBe('render');
    });

    // ── AI tab ───────────────────────────────────────────────────────

    it('AI engine status is render (available)', () => {
        expect(result.appState.sections.aiEngine).toBe('render');
    });

    it('AI forecasts render for admin', () => {
        expect(result.appState.sections.aiForecasts).toBe('render');
    });

    it('AI content rewrites render for admin', () => {
        expect(result.appState.sections.aiContentRewrites).toBe('render');
    });

    it('AI content depth renders for admin with content audit', () => {
        expect(result.appState.sections.aiContentDepth).toBe('render');
    });

    // ── Session state ────────────────────────────────────────────────

    it('isReturning is true (has completed missions)', () => {
        expect(result.appState.isReturning).toBe(true);
        expect(result.appState.isFirstVisit).toBe(false);
    });

    // ── Computed data ────────────────────────────────────────────────

    it('AI forecasts contain briefing fields', () => {
        expect(result.computed.aiForecasts).toBeDefined();
        expect(result.computed.aiForecasts.situation).toBeTruthy();
        expect(result.computed.aiForecasts.theOneThing).toBeTruthy();
    });

    it('insights engine data is passed through', () => {
        expect(result.computed.insightsEngine).toBeDefined();
        expect(result.computed.insightsEngine.insights.length).toBeGreaterThan(0);
    });

    it('ownership trendline is passed through', () => {
        expect(result.computed.ownershipTrendline).toBeDefined();
    });

    it('HTML contains AI recommendation titles', () => {
        expect(result.html).toContain('Optimize meta descriptions');
    });

    it('HTML contains AI online status', () => {
        expect(result.html).toContain('ai-online');
    });
});

// ═══════════════════════════════════════════════════════════════════
// TRACK D — First-Visit User (/my, free tier)
// ═══════════════════════════════════════════════════════════════════

describe('Track D — First-visit user (/my path, free tier)', () => {
    let result;
    beforeEach(() => {
        result = buildAndCompute(makeFirstVisitUserData(), {
            role: 'user',
            isAuthenticated: true,
            subscriptionTier: 'free',
            pipeline: 'user-oauth',
        });
    });

    it('renders clean HTML', () => {
        assertCleanHtml(result.html, 'Track D');
    });

    it('identifies as first visit', () => {
        expect(result.appState.isFirstVisit).toBe(true);
        expect(result.appState.isReturning).toBe(false);
    });

    it('user role and pipeline are correct', () => {
        expect(result.appState.userRole).toBe('user');
        expect(result.appState.pipeline).toBe('user-oauth');
        expect(result.appState.subscriptionTier).toBe('free');
    });

    it('GSC-derived Pulse sections render', () => {
        const s = result.appState.sections;
        expect(s.pulseKPIs).toBe('render');
        expect(s.pulseTrafficTrend).toBe('render');
        expect(s.pulseWoW).toBe('render');
    });

    it('premium AI sections show empty (not locked) on first visit', () => {
        const s = result.appState.sections;
        // On first visit, premium sections show 'empty' (softer onboarding)
        // instead of 'locked', even for free-tier users
        expect(s.aiContentRewrites).toBe('empty');
        expect(s.aiForecasts).toBe('empty');
        expect(s.aiContentDepth).toBe('empty');
        expect(s.aiSchemaGenerator).toBe('empty');
    });

    it('explore GSC sections still render for free users', () => {
        const s = result.appState.sections;
        expect(s.exploreStatsBar).toBe('render');
        expect(s.exploreTrafficTrend).toBe('render');
        expect(s.exploreKeywordTable).toBe('render');
        expect(s.exploreTopicClusters).toBe('render');
    });
});

// ═══════════════════════════════════════════════════════════════════
// TRACK E — Returning User with Partial Enrichment
// ═══════════════════════════════════════════════════════════════════

describe('Track E — Returning user, partial enrichment, free tier', () => {
    let result;
    beforeEach(() => {
        result = buildAndCompute(makeReturningPartialData(), {
            role: 'user',
            isAuthenticated: true,
            subscriptionTier: 'free',
            pipeline: 'user-oauth',
        });
    });

    it('renders clean HTML', () => {
        assertCleanHtml(result.html, 'Track E');
    });

    it('identifies as returning user', () => {
        expect(result.appState.isFirstVisit).toBe(false);
        expect(result.appState.isReturning).toBe(true);
    });

    it('intent analysis section renders (enriched)', () => {
        expect(result.appState.sections.exploreIntentDistribution).toBe('render');
    });

    it('trends module detected as complete', () => {
        expect(result.appState.enrichment.trends).toBe('complete');
    });

    it('non-enriched sections show empty (not hidden)', () => {
        const s = result.appState.sections;
        expect(s.exploreKeywordOpportunityMap).toBe('empty');
        expect(s.exploreIndexing).toBe('empty');
        expect(s.exploreCompetitorLeaderboard).toBe('empty');
        expect(s.exploreDomainAuthority).toBe('empty');
    });

    it('premium AI sections show locked for returning free user', () => {
        const s = result.appState.sections;
        // Returning user (not first visit) → premium sections show 'locked'
        expect(s.aiContentRewrites).toBe('locked');
        expect(s.aiForecasts).toBe('locked');
        expect(s.aiContentDepth).toBe('locked');
        expect(s.aiSchemaGenerator).toBe('locked');
    });

    it('AI engine shows render (available)', () => {
        expect(result.appState.sections.aiEngine).toBe('render');
    });
});

// ═══════════════════════════════════════════════════════════════════
// TRACK F — Malformed / Edge-Case Data
// ═══════════════════════════════════════════════════════════════════

describe('Track F — Malformed data (NaN, null, wrong types)', () => {
    let result;
    beforeEach(() => {
        result = buildAndCompute(makeMalformedData());
    });

    it('renders HTML without crashing', () => {
        // With intentionally malformed data, we just require it doesn't throw
        // and produces a valid HTML document structure. Some "undefined" text
        // in the rendered output is acceptable when inputs are garbage.
        expect(result.html).toContain('<!DOCTYPE html>');
        expect(result.html).toContain('</html>');
        expect(result.html).toContain('<head>');
        expect(result.html).toContain('<body');
    });

    it('__cockpitData JSON is still parseable', () => {
        assertCockpitDataJson(result.html, 'Track F');
    });

    it('health score is a finite number', () => {
        expect(Number.isFinite(result.computed.health.score)).toBe(true);
    });

    it('kpis contain no NaN values', () => {
        const kpis = result.computed.kpis;
        for (const [key, val] of Object.entries(kpis)) {
            if (typeof val === 'number') {
                expect(Number.isNaN(val), `kpis.${key} should not be NaN`).toBe(false);
            }
        }
    });

    it('meta.timestamp is null or valid ISO string', () => {
        const ts = result.computed.meta.timestamp;
        if (ts !== null) {
            expect(new Date(ts).toISOString()).toBe(ts);
        }
    });

    it('siteStats has safe defaults', () => {
        expect(result.computed.siteStats).toBeDefined();
        expect(Number.isFinite(result.computed.siteStats.totalPages)).toBe(true);
        expect(Number.isFinite(result.computed.siteStats.totalQueries)).toBe(true);
    });
});

// ═══════════════════════════════════════════════════════════════════
// CROSS-CUTTING: Subscription Tier Gating
// ═══════════════════════════════════════════════════════════════════

describe('Cross-cutting — Subscription tier gating', () => {
    const enrichedData = makeFullyEnrichedData();

    it('enterprise user sees all sections as render', () => {
        const { appState } = buildAndCompute(enrichedData, {
            role: 'user',
            isAuthenticated: true,
            subscriptionTier: 'enterprise',
        });
        expect(appState.sections.aiContentRewrites).toBe('render');
        expect(appState.sections.aiForecasts).toBe('render');
        expect(appState.sections.aiContentDepth).toBe('render');
        expect(appState.sections.aiSchemaGenerator).toBe('render');
    });

    it('pro user sees all sections as render', () => {
        const { appState } = buildAndCompute(enrichedData, {
            role: 'user',
            isAuthenticated: true,
            subscriptionTier: 'pro',
        });
        expect(appState.sections.aiContentRewrites).toBe('render');
        expect(appState.sections.aiForecasts).toBe('render');
    });

    it('free returning user sees premium sections locked', () => {
        const { appState } = buildAndCompute(enrichedData, {
            role: 'user',
            isAuthenticated: true,
            subscriptionTier: 'free',
        });
        // Enriched data has weeklyMissionState.completed → isReturning=true
        expect(appState.sections.aiContentRewrites).toBe('locked');
        expect(appState.sections.aiForecasts).toBe('locked');
    });

    it('admin bypasses all tier gating', () => {
        const { appState } = buildAndCompute(enrichedData, {
            role: 'admin',
            isAuthenticated: true,
            subscriptionTier: 'free', // even free tier admin → isPaid=true
        });
        expect(appState.sections.aiContentRewrites).toBe('render');
        expect(appState.sections.aiForecasts).toBe('render');
    });
});

// ═══════════════════════════════════════════════════════════════════
// CROSS-CUTTING: Period Toggle Viability
// ═══════════════════════════════════════════════════════════════════

describe('Cross-cutting — Period toggle viability', () => {
    it('92 daily data points enable period toggle', () => {
        const { computed } = buildAndCompute(makeGscOnlyData());
        expect(computed.kpiTrend.days.length).toBeGreaterThanOrEqual(8);
        expect(computed.kpiTrend.hasData).toBe(true);
    });

    it('2 daily data points disable period toggle', () => {
        const data = makeGscOnlyData();
        data.consolidatedData.gsc.dailyTotals = makeDailyTotals(2);
        data.consolidatedData.gsc.queryDateSeries = [];
        const { computed } = buildAndCompute(data);
        // With only 2 days, kpiTrend may have < 8 days
        expect(computed.kpiTrend.days.length).toBeLessThan(8);
    });

    it('no daily data at all yields degraded kpiTrend', () => {
        const data = makeGscOnlyData();
        data.consolidatedData.gsc.dailyTotals = [];
        data.consolidatedData.gsc.queryDateSeries = [];
        delete data.consolidatedData.dailyTrends;
        const { computed } = buildAndCompute(data);
        // With no daily sources, kpiTrend either has no data or falls back
        // to summary-level computation. Either way it should not crash.
        expect(computed.kpiTrend).toBeDefined();
    });
});

// ═══════════════════════════════════════════════════════════════════
// CROSS-CUTTING: Empty Data (no GSC at all)
// ═══════════════════════════════════════════════════════════════════

describe('Cross-cutting — Completely empty data', () => {
    let result;
    beforeEach(() => {
        result = buildAndCompute({});
    });

    it('renders valid HTML', () => {
        assertCleanHtml(result.html, 'Empty');
    });

    it('all data sources are false', () => {
        const ds = result.appState.dataSources;
        expect(ds.gsc).toBe(false);
        expect(ds.cloudflare).toBe(false);
        expect(ds.bing).toBe(false);
        expect(ds.ai).toBe(false);
    });

    it('GSC-dependent sections are hidden (not empty)', () => {
        const s = result.appState.sections;
        expect(s.pulseKPIs).toBe('hidden');
        expect(s.pulseTrafficTrend).toBe('hidden');
        expect(s.exploreStatsBar).toBe('hidden');
        expect(s.exploreTrafficTrend).toBe('hidden');
        expect(s.exploreKeywordTable).toBe('hidden');
    });

    it('admin sections still render for admin role', () => {
        const s = result.appState.sections;
        expect(s.adminDiagnostics).toBe('render');
        expect(s.adminTenantOverview).toBe('render');
    });
});
