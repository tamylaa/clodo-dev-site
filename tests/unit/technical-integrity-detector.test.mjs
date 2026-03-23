import { describe, it, expect } from 'vitest';
import { detectTechnicalIntegrity } from '../../src/insights/technical-integrity-detector.mjs';

function makeData(queryPageMap = []) {
    return { gsc: { queryPageMap } };
}

function makeAudit(pages) {
    return {
        pages: pages.map(p => ({
            url: p.url,
            finalUrl: p.finalUrl,
            redirectTrace: p.redirectTrace,
            internalLinkUrls: p.internalLinkUrls || [],
            elements: {
                title: p.title || '',
                metaDescription: p.metaDescription || '',
                canonical: p.canonical ?? null,
                extractionConfidence: p.extractionConfidence || 'high',
                internalLinkUrls: p.internalLinkUrls || [],
            },
        })),
    };
}

describe('technical-integrity-detector', () => {
    it('returns empty when content audit is missing', () => {
        const result = detectTechnicalIntegrity(makeData(), {});
        expect(result).toEqual([]);
    });

    it('detects canonical conflicts and missing canonicals', () => {
        const audit = makeAudit([
            {
                url: 'https://example.com/a',
                canonical: 'https://example.com/a-canonical',
                title: 'Alpha',
                metaDescription: 'Desc',
            },
            {
                url: 'https://example.com/b',
                canonical: null,
                title: 'Beta',
                metaDescription: 'Desc 2',
            },
        ]);

        const result = detectTechnicalIntegrity(makeData(), { contentAudit: audit });
        const canonicalInsight = result.find(r => r.type === 'technical-integrity' && r.title.includes('canonical'));
        expect(canonicalInsight).toBeDefined();
        expect(canonicalInsight.data.canonicalConflictCount).toBe(1);
        expect(canonicalInsight.data.missingCanonicalCount).toBe(1);
    });

    it('detects redirected internal-link hygiene issues', () => {
        const audit = makeAudit([
            {
                url: 'https://example.com/old',
                finalUrl: 'https://example.com/new',
                canonical: 'https://example.com/new',
                title: 'Old page',
                metaDescription: 'Old page desc',
            },
            {
                url: 'https://example.com/hub',
                canonical: 'https://example.com/hub',
                title: 'Hub page',
                metaDescription: 'Hub desc',
                internalLinkUrls: [
                    'https://example.com/old',
                    'https://example.com/old',
                    'https://example.com/old',
                    'https://example.com/new',
                ],
            },
        ]);

        const result = detectTechnicalIntegrity(makeData(), { contentAudit: audit });
        const redirectInsight = result.find(r => r.title.includes('internal links point to redirected URLs'));
        expect(redirectInsight).toBeDefined();
        expect(redirectInsight.data.staleInternalLinkCount).toBeGreaterThanOrEqual(3);
    });

    it('detects multi-hop redirect chains even without stale internal links', () => {
        const audit = makeAudit([
            {
                url: 'https://example.com/old-a',
                finalUrl: 'https://example.com/new-a',
                redirectTrace: [
                    'https://example.com/old-a',
                    'https://example.com/intermediate-a',
                    'https://example.com/archive-a',
                    'https://example.com/new-a',
                ],
                canonical: 'https://example.com/new-a',
                title: 'Old A',
                metaDescription: 'Old A desc',
            },
            {
                url: 'https://example.com/home',
                canonical: 'https://example.com/home',
                title: 'Home',
                metaDescription: 'Homepage',
            },
        ]);

        const result = detectTechnicalIntegrity(makeData(), { contentAudit: audit });
        const redirectInsight = result.find(r => r.type === 'technical-integrity' && r.data?.maxChainDepth);

        expect(redirectInsight).toBeDefined();
        expect(redirectInsight.data.maxChainDepth).toBe(3);
        expect(redirectInsight.data.longChains.length).toBe(1);
        expect(redirectInsight.data.staleInternalLinkCount).toBe(0);
    });

    it('detects redirect loops from redirect traces', () => {
        const audit = makeAudit([
            {
                url: 'https://example.com/loop-a',
                finalUrl: 'https://example.com/loop-a',
                redirectTrace: [
                    'https://example.com/loop-a',
                    'https://example.com/loop-b',
                    'https://example.com/loop-a',
                ],
                canonical: 'https://example.com/loop-a',
                title: 'Loop A',
                metaDescription: 'Loop A desc',
            },
        ]);

        const result = detectTechnicalIntegrity(makeData(), { contentAudit: audit });
        const redirectInsight = result.find(r => r.type === 'technical-integrity' && Array.isArray(r.data?.loops));

        expect(redirectInsight).toBeDefined();
        expect(redirectInsight.data.loops.length).toBe(1);
        expect(redirectInsight.data.loops[0].loopAt).toBe('/loop-a');
    });

    it('detects duplicate title/meta clusters', () => {
        const audit = makeAudit([
            {
                url: 'https://example.com/p1',
                canonical: 'https://example.com/p1',
                title: 'Best SEO Tools for Startups',
                metaDescription: 'Compare the best SEO tools for startup teams in 2026',
            },
            {
                url: 'https://example.com/p2',
                canonical: 'https://example.com/p2',
                title: 'Best SEO Tools for Startups',
                metaDescription: 'Compare the best SEO tools for startup teams in 2026',
            },
        ]);

        const data = makeData([
            { page: 'https://example.com/p1', impressions: 200 },
            { page: 'https://example.com/p2', impressions: 100 },
        ]);

        const result = detectTechnicalIntegrity(data, { contentAudit: audit });
        const dupInsight = result.find(r => r.title.includes('duplicate'));
        expect(dupInsight).toBeDefined();
        expect(dupInsight.data.pageCount).toBe(2);
        expect(dupInsight.data.totalAffectedImpressions).toBe(300);
    });

    it('skips low-confidence pages', () => {
        const audit = makeAudit([
            {
                url: 'https://example.com/low',
                canonical: null,
                title: 'Low confidence page',
                metaDescription: 'Low confidence',
                extractionConfidence: 'low',
            },
        ]);

        const result = detectTechnicalIntegrity(makeData(), { contentAudit: audit });
        expect(result).toEqual([]);
    });
});
