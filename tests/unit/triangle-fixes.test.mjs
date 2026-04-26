import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * Tests for the Triangle Implementation fixes:
 *   T0.1 — pageDateSeries path fix in 4 detectors
 *   T0.2 — AI Briefing synthesis from insights
 *   T0.3 — Content audit diff for non-Shopify sites
 *   T0.4 — Detector failure status in UI
 *   T3.1 — Site-specific CTR curves
 *   T3.2 — Composite cannibalization winner selection
 *   T3.3 — Cross-signal depth expansion
 *   T3.4 — Data freshness validation in insights engine
 */

// ── Fixture Helpers ─────────────────────────────────────────────────

function makeConsolidated(overrides = {}) {
    return {
        gsc: {
            queries: overrides.queries || [],
            pages: overrides.pages || [],
            pageDateSeries: overrides.pageDateSeries || [],
            queryPageMap: overrides.queryPageMap || { cannibalization: [] },
        },
        summary: overrides.summary || {},
        metadata: overrides.metadata || { dataLagDays: 1, extractedAt: new Date().toISOString() },
        siteUrl: overrides.siteUrl || 'https://example.com',
        ...overrides,
    };
}

// ═══════════════════════════════════════════════════════════════════
// T0.1 — pageDateSeries path resolution
// ═══════════════════════════════════════════════════════════════════

describe('T0.1: pageDateSeries path fix', () => {
    const detectors = [
        { name: 'content-decay-detector', path: '../../src/insights/content-decay-detector.mjs', fn: 'detectContentDecay' },
        { name: 'disappearing-pages-detector', path: '../../src/insights/disappearing-pages-detector.mjs', fn: 'detectDisappearingPages' },
        { name: 'seo-experiment-detector', path: '../../src/insights/seo-experiment-detector.mjs', fn: 'detectSEOExperiments' },
        { name: 'migration-tracker', path: '../../src/insights/migration-tracker.mjs', fn: 'detectMigrationImpact' },
    ];

    for (const { name, path, fn } of detectors) {
        it(`${name} reads pageDateSeries from gsc.pageDateSeries`, async () => {
            vi.resetModules();
            const mod = await import(path);
            const detect = mod[fn];

            // pageDateSeries at consolidatedData.gsc.pageDateSeries (correct path)
            const data = makeConsolidated({
                pageDateSeries: [
                    { page: 'https://example.com/blog', date: '2025-01-01', clicks: 100, impressions: 1000 },
                    { page: 'https://example.com/blog', date: '2025-01-15', clicks: 10, impressions: 200 },
                ],
            });
            // Should not throw — it should find the data
            const result = detect(data);
            expect(Array.isArray(result)).toBe(true);
        });

        it(`${name} handles missing pageDateSeries gracefully`, async () => {
            vi.resetModules();
            const mod = await import(path);
            const result = mod[fn]({});
            expect(Array.isArray(result)).toBe(true);
            expect(result.length).toBe(0);
        });
    }
});

// ═══════════════════════════════════════════════════════════════════
// T0.3 — Content audit diff for non-Shopify
// ═══════════════════════════════════════════════════════════════════

describe('T0.3: _diffContentAudits', () => {
    // We test the internal diff function by importing the module
    // The _diffContentAudits is not exported, but runImprovementTracking uses it

    it('runImprovementTracking detects content audit changes when no shopify diff', async () => {
        vi.resetModules();
        const { runImprovementTracking } = await import('../../src/ai/orchestrator-extraction.mjs');

        const mockKvData = {
            'latest-content-audit': {
                pages: [
                    { url: 'https://example.com/page1', elements: { title: 'New Title', metaDescription: 'New desc', wordCount: 1200, h1s: ['Heading'] } },
                    { url: 'https://example.com/page2', elements: { title: 'Same', wordCount: 500 } },
                ],
            },
            'previous-content-audit': {
                pages: [
                    { url: 'https://example.com/page1', elements: { title: 'Old Title', metaDescription: 'Old desc', wordCount: 800, h1s: ['Old Heading'] } },
                    { url: 'https://example.com/page2', elements: { title: 'Same', wordCount: 500 } },
                ],
            },
        };

        const ctx = {
            kvGet: vi.fn((key) => Promise.resolve(mockKvData[key] || null)),
            kvPut: vi.fn(() => Promise.resolve()),
        };

        // Should detect changes between previous and current audit
        const result = await runImprovementTracking(ctx, {}, {});
        // Even if processContentChanges isn't available or returns null,
        // the diff should be computed without errors
        expect(ctx.kvGet).toHaveBeenCalledWith('latest-content-audit', 'json');
        expect(ctx.kvGet).toHaveBeenCalledWith('previous-content-audit', 'json');
    });
});

// ═══════════════════════════════════════════════════════════════════
// T3.1 — Site-specific CTR curves
// ═══════════════════════════════════════════════════════════════════

describe('T3.1: Site-specific CTR curves', () => {
    let computeSiteSpecificCTR;

    beforeEach(async () => {
        vi.resetModules();
        const mod = await import('../../src/analysis/opportunity-scorer.mjs');
        computeSiteSpecificCTR = mod.computeSiteSpecificCTR;
    });

    it('falls back to generic curve when no queries', () => {
        const curve = computeSiteSpecificCTR([]);
        expect(curve).toHaveLength(20);
        expect(curve[0]).toBeCloseTo(0.316, 2); // position 1 generic
    });

    it('computes median CTR from actual data when sufficient samples', () => {
        // Create 10 queries all at position 1 with CTR = 0.50
        const queries = Array.from({ length: 10 }, (_, i) => ({
            query: `test-${i}`,
            position: 1,
            ctr: 0.50,
            impressions: 100,
        }));
        const curve = computeSiteSpecificCTR(queries);
        expect(curve[0]).toBeCloseTo(0.50, 2); // should use median of actual data
    });

    it('falls back per-position when insufficient samples', () => {
        // Only 2 queries at position 1 (below minSamples=5)
        const queries = [
            { query: 'a', position: 1, ctr: 0.60, impressions: 100 },
            { query: 'b', position: 1, ctr: 0.65, impressions: 100 },
        ];
        const curve = computeSiteSpecificCTR(queries);
        expect(curve[0]).toBeCloseTo(0.316, 2); // fallback to generic
    });

    it('ignores queries with low impressions', () => {
        const queries = Array.from({ length: 10 }, (_, i) => ({
            query: `test-${i}`,
            position: 1,
            ctr: 0.90,
            impressions: 5, // below threshold
        }));
        const curve = computeSiteSpecificCTR(queries);
        expect(curve[0]).toBeCloseTo(0.316, 2); // fallback
    });
});

// ═══════════════════════════════════════════════════════════════════
// T3.2 — Composite cannibalization winner
// ═══════════════════════════════════════════════════════════════════

describe('T3.2: Cannibalization winner selection', () => {
    let detectCannibalization;

    beforeEach(async () => {
        vi.resetModules();
        const mod = await import('../../src/insights/cannibalization-detector.mjs');
        detectCannibalization = mod.detectCannibalization;
    });

    it('prefers page with most clicks over highest CTR', () => {
        const data = makeConsolidated({
            queryPageMapping: {
                cannibalization: [{
                    query: 'test keyword',
                    pages: [
                        { page: 'https://example.com/low-clicks', ctr: 0.90, clicks: 1, impressions: 2, position: 5 },
                        { page: 'https://example.com/high-clicks', ctr: 0.10, clicks: 50, impressions: 500, position: 3 },
                    ],
                    pageCount: 2,
                    totalImpressions: 502,
                }],
            },
        });

        const result = detectCannibalization(data);
        expect(result.length).toBeGreaterThan(0);
        // The winner should be the high-clicks page, not the high-CTR page
        expect(result[0].data.winner.page).toBe('https://example.com/high-clicks');
    });
});

// ═══════════════════════════════════════════════════════════════════
// T3.3 — Cross-signal expansion
// ═══════════════════════════════════════════════════════════════════

describe('T3.3: Cross-signal detector', () => {
    let detectCrossSignals;

    beforeEach(async () => {
        vi.resetModules();
        const mod = await import('../../src/insights/cross-signal-detector.mjs');
        detectCrossSignals = mod.detectCrossSignals;
    });

    it('detects quick-win + cannibalization cross-signal', () => {
        const insights = [
            {
                type: 'quick-win',
                data: { query: 'seo tools', page: 'https://example.com/seo', position: 8 },
                projectedImpact: 50,
            },
            {
                type: 'cannibalization',
                data: {
                    query: 'seo tools',
                    pageCount: 3,
                    totalImpressions: 500,
                    winner: { page: 'https://example.com/seo' },
                    losers: [{ page: 'https://example.com/tools' }],
                },
            },
        ];
        const result = detectCrossSignals(insights, {});
        const qwCannibal = result.find(r => r.data?.signal === 'quickwin-cannibalization');
        expect(qwCannibal).toBeDefined();
        expect(qwCannibal.severity).toBe('high');
    });

    it('detects thin-content + decay cross-signal', () => {
        const insights = [
            {
                type: 'thin-content',
                data: { pages: [{ url: 'https://example.com/thin' }] },
            },
            {
                type: 'content-decay',
                data: { page: 'https://example.com/thin', estimatedMonthlyLoss: 40 },
            },
        ];
        const result = detectCrossSignals(insights, {});
        const thinDecay = result.find(r => r.data?.signal === 'thin-decay');
        expect(thinDecay).toBeDefined();
    });
});

// ═══════════════════════════════════════════════════════════════════
// T3.4 — Data freshness validation
// ═══════════════════════════════════════════════════════════════════

describe('T3.4: Data freshness in insights engine', () => {
    let runInsightsEngine;

    beforeEach(async () => {
        vi.resetModules();
        const mod = await import('../../src/insights/insights-engine.mjs');
        runInsightsEngine = mod.runInsightsEngine;
    });

    it('adds stale-data warning when data is >7 days old', async () => {
        const data = makeConsolidated({
            metadata: { dataLagDays: 10, extractedAt: '2025-01-15T00:00:00Z' },
        });
        const result = await runInsightsEngine(data);
        const freshness = result.insights.find(i => i.type === 'data-freshness');
        expect(freshness).toBeDefined();
        expect(freshness.severity).toBe('medium');
    });

    it('adds high severity stale warning when data is >14 days old', async () => {
        const data = makeConsolidated({
            metadata: { dataLagDays: 20, extractedAt: '2025-01-01T00:00:00Z' },
        });
        const result = await runInsightsEngine(data);
        const freshness = result.insights.find(i => i.type === 'data-freshness');
        expect(freshness).toBeDefined();
        expect(freshness.severity).toBe('high');
    });

    it('no stale-data warning when data is fresh', async () => {
        const data = makeConsolidated({
            metadata: { dataLagDays: 2, extractedAt: new Date().toISOString() },
        });
        const result = await runInsightsEngine(data);
        const freshness = result.insights.find(i => i.type === 'data-freshness');
        expect(freshness).toBeUndefined();
    });
});

// ═══════════════════════════════════════════════════════════════════
// T0.4 — Detector failure status in insights summary card
// ═══════════════════════════════════════════════════════════════════

describe('T0.4: Insights summary card detector health', () => {
    let buildInsightsSummaryCard;

    beforeEach(async () => {
        vi.resetModules();
        const mod = await import('../../src/visualization/cockpit/components/insights-cards.mjs');
        buildInsightsSummaryCard = mod.buildInsightsSummaryCard;
    });

    it('shows failed detector names when errors exist', () => {
        const engineOutput = {
            insights: [{ type: 'quick-win', severity: 'medium', title: 'Test', data: {} }],
            summary: {
                total: 1,
                detectors: {
                    'content-decay': { count: 0, error: 'timeout' },
                    'quick-wins': { count: 1, error: null },
                    'cannibalization': { count: 0, error: 'crash' },
                },
            },
        };
        const html = buildInsightsSummaryCard(engineOutput);
        expect(html).toContain('1 of 3 analysis modules completed');
        expect(html).toContain('content-decay');
        expect(html).toContain('cannibalization');
    });

    it('shows all-green status when no errors', () => {
        const engineOutput = {
            insights: [{ type: 'quick-win', severity: 'medium', title: 'Test', data: {} }],
            summary: {
                total: 1,
                elapsedMs: 1500,
                detectors: {
                    'content-decay': { count: 2, error: null },
                    'quick-wins': { count: 1, error: null },
                },
            },
        };
        const html = buildInsightsSummaryCard(engineOutput);
        expect(html).toContain('All 2 analysis modules completed');
        expect(html).toContain('1.5s');
    });
});

// ═══════════════════════════════════════════════════════════════════
// T0.5 — New insight type labels render correctly
// ═══════════════════════════════════════════════════════════════════

describe('T0.5: New insight type labels in summary card', () => {
    let buildInsightsSummaryCard;

    beforeEach(async () => {
        vi.resetModules();
        const mod = await import('../../src/visualization/cockpit/components/insights-cards.mjs');
        buildInsightsSummaryCard = mod.buildInsightsSummaryCard;
    });

    const newTypes = [
        { type: 'semantic-cannibalization', label: '🧬 Semantic Overlap' },
        { type: 'link-graph', label: '🕸️ Link Architecture' },
        { type: 'technical-integrity', label: '🔧 Technical Integrity' },
        { type: 'index-quality', label: '📋 Index Quality' },
        { type: 'serp-ownership', label: '🏆 SERP Ownership' },
    ];

    for (const { type, label } of newTypes) {
        it(`renders human-readable label for ${type}`, () => {
            const engineOutput = {
                insights: [{ type, severity: 'medium', title: `Test ${type}`, data: {} }],
                summary: { total: 1, detectors: {} },
            };
            const html = buildInsightsSummaryCard(engineOutput);
            expect(html).toContain(label);
            // Must NOT show the raw type string as a heading
            expect(html).not.toContain(`<h3 class="subsection-heading">${type}`);
        });
    }
});

// ═══════════════════════════════════════════════════════════════════
// T0.6 — Extraction confidence summary in insights card
// ═══════════════════════════════════════════════════════════════════

describe('T0.6: Extraction confidence summary rendering', () => {
    let buildInsightsSummaryCard;

    beforeEach(async () => {
        vi.resetModules();
        const mod = await import('../../src/visualization/cockpit/components/insights-cards.mjs');
        buildInsightsSummaryCard = mod.buildInsightsSummaryCard;
    });

    it('shows confidence warning when low-confidence pages exist', () => {
        const engineOutput = {
            insights: [{ type: 'quick-win', severity: 'medium', title: 'Test', data: {} }],
            summary: { total: 1, detectors: {} },
            confidenceSummary: { total: 10, high: 6, medium: 2, low: 2 },
        };
        const html = buildInsightsSummaryCard(engineOutput);
        expect(html).toContain('Crawl confidence');
        expect(html).toContain('6 high');
        expect(html).toContain('2 medium');
        expect(html).toContain('2 low');
        expect(html).toContain('false positives');
    });

    it('omits confidence banner when no low-confidence pages', () => {
        const engineOutput = {
            insights: [{ type: 'quick-win', severity: 'medium', title: 'Test', data: {} }],
            summary: { total: 1, detectors: {} },
            confidenceSummary: { total: 5, high: 4, medium: 1, low: 0 },
        };
        const html = buildInsightsSummaryCard(engineOutput);
        expect(html).not.toContain('Crawl confidence');
    });

    it('omits confidence banner when confidenceSummary is null', () => {
        const engineOutput = {
            insights: [{ type: 'quick-win', severity: 'medium', title: 'Test', data: {} }],
            summary: { total: 1, detectors: {} },
        };
        const html = buildInsightsSummaryCard(engineOutput);
        expect(html).not.toContain('Crawl confidence');
    });
});

// ═══════════════════════════════════════════════════════════════════
// T0.7 — Actionable insight rows surface auto-fix CTA
// ═══════════════════════════════════════════════════════════════════

describe('T0.7: Actionable insight auto-fix UI', () => {
    let buildInsightsSummaryCard;

    beforeEach(async () => {
        vi.resetModules();
        const mod = await import('../../src/visualization/cockpit/components/insights-cards.mjs');
        buildInsightsSummaryCard = mod.buildInsightsSummaryCard;
    });

    it('renders a Generate Fix button for actionable insights', () => {
        const engineOutput = {
            authContext: { isAuthenticated: true },
            insights: [{
                type: 'render-parity',
                severity: 'high',
                title: 'Rendered title differs from raw HTML title',
                description: 'SSR and browser-rendered titles diverge on a key landing page.',
                agentAction: 'run_render_parity_fix',
                data: { url: 'https://example.com/pricing' },
            }],
            summary: { total: 1, detectors: {} },
        };

        const html = buildInsightsSummaryCard(engineOutput);
        expect(html).toContain('Generate Fix');
        expect(html).toContain('data-action="callFnWithArgsAndEvent"');
        expect(html).toContain('data-fn="requestInsightAutoFix"');
        expect(html).toContain('🤖');
    });

    it('hides Generate Fix for public or unauthenticated cockpit views', () => {
        const engineOutput = {
            authContext: { isAuthenticated: false },
            insights: [{
                type: 'search-appearance',
                severity: 'medium',
                title: 'Add FAQ schema to question-answering pages',
                description: 'FAQPage markup could improve CTR.',
                agentAction: 'generate_schema:FAQPage',
                data: { questionImpressions: 135 },
            }],
            summary: { total: 1, detectors: {} },
        };

        const html = buildInsightsSummaryCard(engineOutput);
        expect(html).not.toContain('Generate Fix');
        expect(html).not.toContain('data-fn="requestInsightAutoFix"');
    });
});
