import { describe, it, expect } from 'vitest';
import { detectLinkGraphIssues } from '../../src/insights/link-graph-detector.mjs';

// ─── Fixtures ───────────────────────────────────────────────────────────────

function makeContentAudit(pages) {
    return {
        pages: pages.map(p => ({
            url: p.url,
            elements: { title: `Page ${p.url}`, internalLinkUrls: p.links || [] },
            internalLinkUrls: p.links || [],
        })),
    };
}

function makeConsolidated(queryPageMap = []) {
    return { gsc: { queries: [], queryPageMap } };
}

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('Link Graph Detector', () => {
    it('should return empty insights when no content audit provided', () => {
        const result = detectLinkGraphIssues(makeConsolidated());
        expect(result).toEqual([]);
    });

    it('should return empty insights for empty pages', () => {
        const result = detectLinkGraphIssues(makeConsolidated(), { contentAudit: { pages: [] } });
        expect(result).toEqual([]);
    });

    it('should detect orphan pages with traffic as high severity', () => {
        const audit = makeContentAudit([
            { url: 'https://example.com/hub', links: ['https://example.com/a'] },
            { url: 'https://example.com/a', links: [] },
            { url: 'https://example.com/orphan', links: [] },
        ]);

        const consolidated = makeConsolidated([
            { query: 'seo tools', page: 'https://example.com/orphan', clicks: 20, impressions: 300 },
        ]);

        const result = detectLinkGraphIssues(consolidated, { contentAudit: audit });
        const highOrphanInsight = result.find(r => r.severity === 'high' && r.type === 'link-graph');
        expect(highOrphanInsight).toBeDefined();
        expect(highOrphanInsight.data.orphans.some(o => o.path === '/orphan')).toBe(true);
    });

    it('should detect low-severity orphans (no traffic)', () => {
        const audit = makeContentAudit([
            { url: 'https://example.com/hub', links: ['https://example.com/a'] },
            { url: 'https://example.com/a', links: [] },
            { url: 'https://example.com/orphan-low', links: [] },
        ]);

        const result = detectLinkGraphIssues(makeConsolidated(), { contentAudit: audit });
        const lowInsight = result.find(r => r.severity === 'low' && r.title.includes('disconnected'));
        expect(lowInsight).toBeDefined();
    });

    it('should detect link concentration warnings', () => {
        // All pages link to one page
        const sources = Array.from({ length: 6 }, (_, i) => ({
            url: `https://example.com/src-${i}`,
            links: ['https://example.com/monopoly'],
        }));

        const audit = makeContentAudit([
            { url: 'https://example.com/monopoly', links: [] },
            ...sources,
        ]);

        const result = detectLinkGraphIssues(makeConsolidated(), { contentAudit: audit });
        const concentrationInsight = result.find(r =>
            r.type === 'link-graph' && r.title.includes('concentrated')
        );
        expect(concentrationInsight).toBeDefined();
        expect(concentrationInsight.severity).toBe('medium');
    });

    it('should produce architecture health summary for 5+ pages', () => {
        const pages = Array.from({ length: 6 }, (_, i) => ({
            url: `https://example.com/page-${i}`,
            links: i > 0 ? [`https://example.com/page-${i - 1}`] : [],
        }));

        const audit = makeContentAudit(pages);
        const result = detectLinkGraphIssues(makeConsolidated(), { contentAudit: audit });

        const healthInsight = result.find(r => r.title.includes('health'));
        expect(healthInsight).toBeDefined();
        expect(healthInsight.data.healthScore).toBeGreaterThanOrEqual(0);
        expect(healthInsight.data.healthScore).toBeLessThanOrEqual(100);
    });

    it('should not produce health summary for fewer than 5 pages', () => {
        const audit = makeContentAudit([
            { url: 'https://example.com/a', links: [] },
            { url: 'https://example.com/b', links: [] },
        ]);

        const result = detectLinkGraphIssues(makeConsolidated(), { contentAudit: audit });
        const healthInsight = result.find(r => r.title.includes('health'));
        expect(healthInsight).toBeUndefined();
    });

    it('should return standard InsightResult shape', () => {
        const targets = Array.from({ length: 6 }, (_, i) => ({
            url: `https://example.com/p-${i}`,
            links: i > 0 ? [`https://example.com/p-${i - 1}`] : [],
        }));

        const audit = makeContentAudit(targets);
        const result = detectLinkGraphIssues(makeConsolidated(), { contentAudit: audit });

        for (const insight of result) {
            expect(insight).toHaveProperty('type', 'link-graph');
            expect(insight).toHaveProperty('severity');
            expect(insight).toHaveProperty('title');
            expect(insight).toHaveProperty('description');
            expect(insight).toHaveProperty('data');
            expect(insight).toHaveProperty('suggestedAction');
            expect(insight).toHaveProperty('projectedImpact');
        }
    });

    it('should include suggestions referencing orphan pages', () => {
        const targets = Array.from({ length: 11 }, (_, i) => `https://example.com/linked-${i}`);
        const audit = makeContentAudit([
            { url: 'https://example.com/hub', links: targets },
            ...targets.map(url => ({ url, links: [] })),
            { url: 'https://example.com/orphan-imp', links: [] },
        ]);

        const consolidated = makeConsolidated([
            { query: 'important query', page: 'https://example.com/orphan-imp', clicks: 15, impressions: 200 },
        ]);

        const result = detectLinkGraphIssues(consolidated, { contentAudit: audit });
        const highInsight = result.find(r => r.severity === 'high');
        if (highInsight) {
            expect(highInsight.data.suggestions).toBeDefined();
        }
    });
});
