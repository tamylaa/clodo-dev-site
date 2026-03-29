/**
 * Integration: Insights Engine Pipeline — Confidence & New Detectors
 *
 * Validates that:
 * 1. runInsightsEngine emits confidenceSummary when contentAudit is provided
 * 2. All 5 new detectors appear in detector stats
 * 3. semantic-cannibalization detector receives and uses aiEngine
 * 4. Confidence gating propagates through the full pipeline
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

describe('Insights Engine Pipeline — confidence & aiEngine integration', () => {
    let runInsightsEngine;

    beforeEach(async () => {
        vi.resetModules();
        const mod = await import('../../src/insights/insights-engine.mjs');
        runInsightsEngine = mod.runInsightsEngine;
    });

    afterEach(() => vi.restoreAllMocks());

    const minimalConsolidated = {
        gsc: {
            queries: [
                { query: 'test keyword', clicks: 10, impressions: 100, ctr: 0.1, position: 5 },
            ],
            pages: [
                { page: 'https://example.com/', clicks: 10, impressions: 100, ctr: 0.1, position: 5 },
            ],
            dailyTotals: [],
            queryPageMap: [],
        },
        summary: { totalClicks: 10 },
    };

    it('includes confidenceSummary in output when contentAudit is provided', async () => {
        const contentAudit = {
            pages: [
                { url: 'https://example.com/', extractionConfidence: 'high', elements: { title: 'Home', metaDescription: 'Example home page description.' } },
                { url: 'https://example.com/about', extractionConfidence: 'medium', elements: { title: 'About', metaDescription: 'About page description.' } },
                { url: 'https://example.com/app', extractionConfidence: 'low', elements: { title: 'Loading...', metaDescription: '' } },
            ],
        };

        const result = await runInsightsEngine(minimalConsolidated, { contentAudit });

        expect(result.confidenceSummary).toBeDefined();
        expect(result.confidenceSummary.total).toBe(3);
        expect(result.confidenceSummary.high).toBe(1);
        expect(result.confidenceSummary.medium).toBe(1);
        expect(result.confidenceSummary.low).toBe(1);
    });

    it('returns null confidenceSummary when no contentAudit', async () => {
        const result = await runInsightsEngine(minimalConsolidated);
        expect(result.confidenceSummary).toBeNull();
    });

    it('all 5 new detectors appear in detector stats', async () => {
        const result = await runInsightsEngine(minimalConsolidated);
        const detectorNames = Object.keys(result.summary.detectors);
        expect(detectorNames).toContain('semantic-cannibalization');
        expect(detectorNames).toContain('link-graph');
        expect(detectorNames).toContain('technical-integrity');
        expect(detectorNames).toContain('index-quality');
        expect(detectorNames).toContain('serp-ownership');
    });

    it('semantic-cannibalization detector receives aiEngine when provided', async () => {
        const mockEmbeddings = [[1, 0, 0], [1, 0, 0]];
        const aiEngine = {
            enabled: true,
            generateEmbeddings: vi.fn().mockResolvedValue(mockEmbeddings),
        };

        const contentAudit = {
            pages: [
                { url: 'https://example.com/a', extractionConfidence: 'high', elements: { title: 'SEO Guide Complete', metaDescription: 'A complete SEO guide for professionals.' } },
                { url: 'https://example.com/b', extractionConfidence: 'high', elements: { title: 'SEO Tutorial Complete', metaDescription: 'A complete SEO tutorial for professionals.' } },
            ],
        };

        const result = await runInsightsEngine(minimalConsolidated, {
            contentAudit,
            aiEngine,
        });

        // The semantic-cannibalization detector should have called generateEmbeddings
        expect(aiEngine.generateEmbeddings).toHaveBeenCalled();
        // And detector stats should show it ran
        expect(result.summary.detectors['semantic-cannibalization']).toBeDefined();
        expect(result.summary.detectors['semantic-cannibalization'].error).toBeNull();
    });

    it('surfaces redirect-chain technical-integrity outcomes in full pipeline output', async () => {
        const contentAudit = {
            pages: [
                {
                    url: 'https://example.com/old-path',
                    finalUrl: 'https://example.com/final-path',
                    extractionConfidence: 'high',
                    redirectTrace: [
                        'https://example.com/old-path',
                        'https://example.com/mid-one',
                        'https://example.com/mid-two',
                        'https://example.com/final-path',
                    ],
                    elements: {
                        title: 'Old path title',
                        metaDescription: 'Redirect chain validation case.',
                        internalLinkUrls: [],
                    },
                },
            ],
        };

        const result = await runInsightsEngine(minimalConsolidated, { contentAudit });

        expect(result.summary.detectors['technical-integrity']).toBeDefined();
        expect(result.summary.detectors['technical-integrity'].error).toBeNull();

        const redirectInsight = result.insights.find(i =>
            i.type === 'technical-integrity'
            && i.data?.longChains?.length > 0
        );

        expect(redirectInsight).toBeDefined();
        expect(redirectInsight.data.maxChainDepth).toBeGreaterThanOrEqual(3);
        expect(redirectInsight.data.longChains[0].trace).toContain('/mid-one');
    });
});
