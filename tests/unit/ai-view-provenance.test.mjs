import { describe, it, expect } from 'vitest';
import { buildAIView } from '../../src/visualization/cockpit/components/ai-view.mjs';

function baseData(overrides = {}) {
    return {
        aiEngineStatus: {
            available: true,
            showUpgradePrompt: false,
            capabilities: [],
            userHasAccess: true,
        },
        contentRewrites: null,
        aiForecasts: {
            situation: 'Traffic visibility is stable this week.',
            overallOutlook: 'Slight upside if CTR work continues.',
            predictions: [
                {
                    metric: 'Clicks',
                    currentValue: 100,
                    predictedValue: 108,
                    changePercent: 8,
                    confidence: 0.8,
                },
            ],
            generatedAt: new Date(Date.now() - 3600 * 1000).toISOString(),
        },
        aiResultMeta: null,
        payloadMeta: null,
        aiSummary: null,
        kpis: { impressions: 1000, clicks: 50, ctr: 5, position: 12 },
        siteStats: { totalPages: 10 },
        ranked: [],
        contentInsights: null,
        contentAudit: null,
        appState: {
            sections: {
                aiContentRewrites: 'render',
                aiForecasts: 'render',
                aiSchemaGenerator: 'render',
                aiContentDepth: 'render',
            },
        },
        ...overrides,
    };
}

describe('buildAIView provenance/freshness indicators', () => {
    it('shows deterministic fallback provenance when payload metadata marks fallback source', () => {
        const html = buildAIView(
            baseData({
                payloadMeta: {
                    families: {
                        aiForecasts: { source: 'deterministic-fallback' },
                    },
                },
            })
        );

        expect(html).toContain('Deterministic fallback');
    });

    it('shows AI enriched provenance when payload metadata marks ai-or-hybrid source', () => {
        const html = buildAIView(
            baseData({
                payloadMeta: {
                    families: {
                        aiForecasts: { source: 'ai-or-hybrid' },
                    },
                },
            })
        );

        expect(html).toContain('AI enriched');
    });

    it('uses aiResultMeta timestamp when forecast generatedAt is missing', () => {
        const html = buildAIView(
            baseData({
                aiForecasts: {
                    situation: 'Traffic visibility is stable this week.',
                    overallOutlook: 'Slight upside if CTR work continues.',
                    predictions: [{ metric: 'Clicks', currentValue: 100, predictedValue: 108, changePercent: 8 }],
                },
                aiResultMeta: {
                    generatedAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
                    source: 'platform',
                },
                payloadMeta: {
                    families: {
                        aiForecasts: { source: 'ai-or-hybrid' },
                    },
                },
            })
        );

        expect(html).toContain('AI enriched');
        expect(html).toMatch(/h ago|m ago|updated recently/);
    });
});
