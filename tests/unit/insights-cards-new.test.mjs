import { describe, it, expect } from 'vitest';
import { buildSemanticCannibalizationCard, buildLinkGraphCard, buildOwnershipRootCauseCard } from '../../src/visualization/cockpit/components/insights-cards.mjs';

// ─── Semantic Cannibalization Card ──────────────────────────────────────────

describe('buildSemanticCannibalizationCard', () => {
    it('should return empty string when no insights', () => {
        expect(buildSemanticCannibalizationCard([])).toBe('');
    });

    it('should return empty string when no matching type', () => {
        const insights = [{ type: 'other', severity: 'low' }];
        expect(buildSemanticCannibalizationCard(insights)).toBe('');
    });

    it('should render card for semantic-cannibalization insights', () => {
        const insights = [{
            type: 'semantic-cannibalization',
            severity: 'high',
            title: '85% overlap: /seo-guide ↔ /seo-tutorial',
            description: 'These two pages have 85% content similarity.',
            data: {
                pageA: { url: 'https://example.com/seo-guide', title: 'SEO Guide', impressions: 500 },
                pageB: { url: 'https://example.com/seo-tutorial', title: 'SEO Tutorial', impressions: 300 },
                similarity: 0.85,
                similarityPct: 85,
                strategy: 'consolidate',
                isAlsoKeywordCannibalized: false,
                sharedQueries: [],
            },
            suggestedAction: 'Consolidate the weaker page.',
            projectedImpact: 24,
        }];

        const html = buildSemanticCannibalizationCard(insights);
        expect(html).toContain('explore-card');
        expect(html).toContain('Semantic Content Overlap');
        expect(html).toContain('85% overlap');
        expect(html).toContain('500 imp');
        expect(html).toContain('300 imp');
        expect(html).toContain('Proactive detection');
        expect(html).toContain('Consolidate the weaker page.');
        expect(html).toContain('+24 potential clicks');
    });

    it('should render keyword-cannibalized badge when also keyword cannibalized', () => {
        const insights = [{
            type: 'semantic-cannibalization',
            severity: 'critical',
            title: '95% overlap',
            description: 'Near duplicate.',
            data: {
                pageA: { url: 'https://example.com/a', title: 'A' },
                pageB: { url: 'https://example.com/b', title: 'B' },
                similarity: 0.95,
                similarityPct: 95,
                strategy: 'merge',
                isAlsoKeywordCannibalized: true,
                sharedQueries: ['best seo tools'],
            },
            suggestedAction: 'Merge pages.',
            projectedImpact: 50,
        }];

        const html = buildSemanticCannibalizationCard(insights);
        expect(html).toContain('Also keyword-cannibalised');
        // Critical insight → card should be open
        expect(html).toContain('open');
    });

    it('should handle null/undefined insights gracefully', () => {
        expect(buildSemanticCannibalizationCard(null)).toBe('');
        expect(buildSemanticCannibalizationCard(undefined)).toBe('');
    });

    it('should render share buttons', () => {
        const insights = [{
            type: 'semantic-cannibalization',
            severity: 'low',
            title: '65% overlap',
            description: 'Moderate similarity.',
            data: {
                pageA: { url: 'https://example.com/a', title: 'A' },
                pageB: { url: 'https://example.com/b', title: 'B' },
                similarityPct: 65,
                isAlsoKeywordCannibalized: false,
            },
            suggestedAction: 'Differentiate content.',
            projectedImpact: 0,
        }];

        const html = buildSemanticCannibalizationCard(insights);
        expect(html).toContain('share-btn');
        expect(html).toContain('twitter');
    });
});

// ─── Link Graph Card ────────────────────────────────────────────────────────

describe('buildLinkGraphCard', () => {
    it('should return empty string when no insights', () => {
        expect(buildLinkGraphCard([])).toBe('');
    });

    it('should return empty string when no matching type', () => {
        expect(buildLinkGraphCard([{ type: 'other', severity: 'low' }])).toBe('');
    });

    it('should render health score dashboard', () => {
        const insights = [{
            type: 'link-graph',
            severity: 'low',
            title: 'Link architecture health: 72/100',
            description: '10 pages with 35 internal links.',
            data: {
                healthScore: 72,
                totalPages: 10,
                totalInternalLinks: 35,
                avgLinksPerPage: 3.5,
                orphanCount: 2,
                hubCount: 1,
                authorityCount: 1,
                hubs: [{ path: '/hub', outlinks: 12 }],
                authorities: [{ path: '/main', inlinks: 9 }],
            },
            suggestedAction: 'Improve architecture.',
            projectedImpact: 0,
        }];

        const html = buildLinkGraphCard(insights);
        expect(html).toContain('explore-card');
        expect(html).toContain('Link Architecture');
        expect(html).toContain('72/100');
        expect(html).toContain('Health Score');
        expect(html).toContain('35');
        expect(html).toContain('3.5');
    });

    it('should render orphan insights with severity', () => {
        const insights = [
            {
                type: 'link-graph',
                severity: 'high',
                title: '2 orphan pages with search traffic',
                description: 'Pages receiving impressions but poorly connected.',
                data: {
                    orphanCount: 2,
                    healthScore: 55,
                    orphans: [
                        { path: '/orphan-1', inlinks: 0, impressions: 300, clicks: 20 },
                        { path: '/orphan-2', inlinks: 1, impressions: 100, clicks: 5 },
                    ],
                    suggestions: [
                        { from: '/hub', to: '/orphan-1', reason: 'Shared topic' },
                    ],
                },
                suggestedAction: 'Add internal links.',
                projectedImpact: 8,
            },
            {
                type: 'link-graph',
                severity: 'low',
                title: 'Link architecture health: 55/100',
                description: '20 pages.',
                data: { healthScore: 55, totalPages: 20, totalInternalLinks: 40, avgLinksPerPage: 2.0, hubs: [], authorities: [] },
                suggestedAction: 'Improve.',
                projectedImpact: 0,
            },
        ];

        const html = buildLinkGraphCard(insights);
        expect(html).toContain('/orphan-1');
        expect(html).toContain('300 imp');
        expect(html).toContain('0 inlink');
        // High severity orphans → card should be open
        expect(html).toContain('open');
        // Should include suggestions
        expect(html).toContain('Suggestions');
        expect(html).toContain('/hub');
    });

    it('should render concentration warning', () => {
        const insights = [{
            type: 'link-graph',
            severity: 'medium',
            title: 'Link equity concentrated on /home',
            description: '45% of all internal links point to a single page.',
            data: {
                topPage: '/home',
                topPageShare: 0.45,
                totalInternalLinks: 100,
                healthScore: 60,
            },
            suggestedAction: 'Distribute links.',
            projectedImpact: 1,
        }];

        const html = buildLinkGraphCard(insights);
        expect(html).toContain('Link equity concentrated');
        expect(html).toContain('Distribute links.');
    });

    it('should handle null/undefined insights gracefully', () => {
        expect(buildLinkGraphCard(null)).toBe('');
        expect(buildLinkGraphCard(undefined)).toBe('');
    });

    it('should render share buttons', () => {
        const insights = [{
            type: 'link-graph',
            severity: 'info',
            title: 'Link architecture health: 85/100',
            description: 'Healthy.',
            data: { healthScore: 85, totalPages: 10, totalInternalLinks: 50, avgLinksPerPage: 5, hubs: [], authorities: [] },
            suggestedAction: 'Keep it up.',
            projectedImpact: 0,
        }];

        const html = buildLinkGraphCard(insights);
        expect(html).toContain('share-btn');
    });
});

// ─── Ownership Root-Cause Card ─────────────────────────────────────────────

describe('buildOwnershipRootCauseCard', () => {
    it('renders root-cause breakdown when rollups exist', () => {
        const html = buildOwnershipRootCauseCard({
            periods: { daily: '2026-03-23', weekly: '2026-W13', monthly: '2026-03' },
            rollups: {
                daily: {
                    periodKey: '2026-03-23',
                    groups: {
                        geo: { share: 0.44, delta: -0.03, samples: 150, confidenceHint: 'high' },
                        aeo: { share: 0.35, delta: -0.01, samples: 120, confidenceHint: 'medium' },
                        aio: { share: 0.21, delta: 0.02, samples: 90, confidenceHint: 'medium' },
                    },
                },
                weekly: {
                    periodKey: '2026-W13',
                    groups: {
                        geo: { share: 0.45, delta: -0.02, samples: 600, confidenceHint: 'high' },
                        aeo: { share: 0.34, delta: 0.0, samples: 500, confidenceHint: 'medium' },
                        aio: { share: 0.21, delta: 0.01, samples: 300, confidenceHint: 'medium' },
                    },
                },
                monthly: {
                    periodKey: '2026-03',
                    groups: {
                        geo: { share: 0.46, delta: -0.04, samples: 2200, confidenceHint: 'high' },
                        aeo: { share: 0.33, delta: -0.01, samples: 1800, confidenceHint: 'medium' },
                        aio: { share: 0.21, delta: 0.0, samples: 1100, confidenceHint: 'high' },
                    },
                },
            },
        });

        expect(html).toContain('Ownership Root Cause');
        expect(html).toContain('Surface-level diagnosis');
        expect(html).toContain('GEO');
        expect(html).toContain('AEO');
        expect(html).toContain('AIO');
        expect(html).toContain('44% share');
        expect(html).toContain('decline in monthly baseline');
    });

    it('renders warmup fallback when rollups are missing', () => {
        const html = buildOwnershipRootCauseCard(null);
        expect(html).toContain('Ownership Root Cause');
        expect(html).toContain('Trendline is warming up');
        expect(html).toContain('Daily ownership rollups are not available yet');
    });
});
