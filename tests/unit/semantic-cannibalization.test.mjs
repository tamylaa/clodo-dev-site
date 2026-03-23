import { describe, it, expect, vi, beforeEach } from 'vitest';
import { detectSemanticCannibalization } from '../../src/insights/semantic-cannibalization-detector.mjs';

// ─── Mock AI Engine ─────────────────────────────────────────────────────────

function makeAiEngine(embeddings = null) {
    return {
        generateEmbeddings: vi.fn().mockResolvedValue(embeddings),
    };
}

// ─── Test Fixtures ──────────────────────────────────────────────────────────

function makeContentAudit(pages = []) {
    return {
        pages: pages.map((p, i) => ({
            url: p.url || `https://example.com/page-${i}`,
            elements: {
                title: p.title || `Page ${i} Title`,
                metaDescription: p.description || `Description for page ${i} with enough text to meet minimum length.`,
            },
        })),
    };
}

function makeConsolidated(queryPageMap = []) {
    return {
        gsc: {
            queries: [],
            queryPageMap,
        },
    };
}

// ─── Identical embedding pairs (cosine = 1.0) ─ different embeddings ────────

const SIMILAR_EMBEDDINGS = [
    [0.9, 0.1, 0.3, 0.5],  // Page A
    [0.85, 0.15, 0.28, 0.48], // Page B — very similar to A
    [0.1, 0.9, 0.2, 0.3],  // Page C — different from A/B
];

const IDENTICAL_EMBEDDINGS = [
    [1, 0, 0, 0],
    [1, 0, 0, 0],
];

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('Semantic Cannibalization Detector', () => {
    it('should return empty when no AI engine is provided', async () => {
        const result = await detectSemanticCannibalization(
            makeConsolidated(),
            { contentAudit: makeContentAudit([{ title: 'A' }, { title: 'B' }]) }
        );
        expect(result).toEqual([]);
    });

    it('should return empty when no content audit is provided', async () => {
        const aiEngine = makeAiEngine(SIMILAR_EMBEDDINGS);
        const result = await detectSemanticCannibalization(
            makeConsolidated(),
            { aiEngine }
        );
        expect(result).toEqual([]);
    });

    it('should return empty when content audit has fewer than 2 pages', async () => {
        const aiEngine = makeAiEngine([[1, 0, 0]]);
        const result = await detectSemanticCannibalization(
            makeConsolidated(),
            { contentAudit: makeContentAudit([{ title: 'Only one page with enough description text here' }]), aiEngine }
        );
        expect(result).toEqual([]);
    });

    it('should detect near-duplicate pages', async () => {
        const aiEngine = makeAiEngine(IDENTICAL_EMBEDDINGS);
        const audit = makeContentAudit([
            { url: 'https://example.com/seo-guide', title: 'Complete SEO Guide', description: 'Everything you need to know about search engine optimization and ranking well.' },
            { url: 'https://example.com/seo-tutorial', title: 'SEO Tutorial Guide', description: 'Everything you need to know about search engine optimization and ranking well.' },
        ]);

        const result = await detectSemanticCannibalization(
            makeConsolidated(),
            { contentAudit: audit, aiEngine }
        );

        expect(result.length).toBe(1);
        expect(result[0].type).toBe('semantic-cannibalization');
        expect(result[0].data.similarity).toBeCloseTo(1.0);
        expect(result[0].data.strategy).toBe('merge');
    });

    it('should detect high-similarity pairs above threshold', async () => {
        const aiEngine = makeAiEngine(SIMILAR_EMBEDDINGS);
        const audit = makeContentAudit([
            { url: 'https://example.com/page-a', title: 'SEO Tools Review', description: 'A comprehensive review of the best SEO tools available on the market today.' },
            { url: 'https://example.com/page-b', title: 'Best SEO Software', description: 'A comprehensive guide to the best SEO software solutions for businesses.' },
            { url: 'https://example.com/page-c', title: 'Cloud Hosting Guide', description: 'Everything about cloud hosting infrastructure and deployment strategies.' },
        ]);

        const result = await detectSemanticCannibalization(
            makeConsolidated(),
            { contentAudit: audit, aiEngine }
        );

        // A and B are similar, C is different from both
        // Check that at least the A↔B pair was caught
        const abPair = result.find(r =>
            (r.data.pageA.url.includes('page-a') && r.data.pageB.url.includes('page-b')) ||
            (r.data.pageA.url.includes('page-b') && r.data.pageB.url.includes('page-a'))
        );

        expect(abPair).toBeDefined();
        expect(abPair.data.similarity).toBeGreaterThan(0.65);
    });

    it('should not flag dissimilar pages', async () => {
        // Orthogonal embeddings = 0 similarity
        const aiEngine = makeAiEngine([
            [1, 0, 0, 0],
            [0, 1, 0, 0],
        ]);
        const audit = makeContentAudit([
            { url: 'https://example.com/seo', title: 'SEO Guide with enough detail to meet the minimum threshold' },
            { url: 'https://example.com/cooking', title: 'Cooking Recipes with enough detail to meet the minimum threshold' },
        ]);

        const result = await detectSemanticCannibalization(
            makeConsolidated(),
            { contentAudit: audit, aiEngine }
        );

        expect(result.length).toBe(0);
    });

    it('should gracefully return empty when AI engine returns null', async () => {
        const aiEngine = makeAiEngine(null); // Simulates AI engine failure
        const audit = makeContentAudit([
            { title: 'Page A with sufficient description text for embedding' },
            { title: 'Page B with sufficient description text for embedding' },
        ]);

        const result = await detectSemanticCannibalization(
            makeConsolidated(),
            { contentAudit: audit, aiEngine }
        );

        expect(result).toEqual([]);
    });

    it('should cross-reference GSC data for shared queries', async () => {
        const aiEngine = makeAiEngine(IDENTICAL_EMBEDDINGS);
        const audit = makeContentAudit([
            { url: 'https://example.com/page-a', title: 'SEO Tools Review 2025', description: 'A deep dive into the best SEO tools for modern businesses' },
            { url: 'https://example.com/page-b', title: 'Top SEO Tools Compared', description: 'Compare the top SEO tools side by side with detailed analysis' },
        ]);

        const consolidated = makeConsolidated([
            { query: 'best seo tools', page: 'https://example.com/page-a', clicks: 50, impressions: 500 },
            { query: 'best seo tools', page: 'https://example.com/page-b', clicks: 30, impressions: 300 },
            { query: 'seo tool review', page: 'https://example.com/page-a', clicks: 20, impressions: 200 },
        ]);

        const result = await detectSemanticCannibalization(
            consolidated,
            { contentAudit: audit, aiEngine }
        );

        expect(result.length).toBe(1);
        expect(result[0].data.isAlsoKeywordCannibalized).toBe(true);
        expect(result[0].data.sharedQueries).toContain('best seo tools');
        expect(result[0].data.combinedImpressions).toBe(1000); // (500+200) page-a + 300 page-b
    });

    it('should assign severity based on similarity and impressions', async () => {
        const aiEngine = makeAiEngine(IDENTICAL_EMBEDDINGS);
        const audit = makeContentAudit([
            { url: 'https://example.com/page-a', title: 'High Traffic Page with valuable content', description: 'This page has a lot of search impressions and traffic from multiple queries.' },
            { url: 'https://example.com/page-b', title: 'Near Duplicate High Traffic Content', description: 'This page also has a lot of search impressions and traffic from multiple queries.' },
        ]);

        const consolidated = makeConsolidated([
            { query: 'popular query', page: 'https://example.com/page-a', clicks: 100, impressions: 600 },
            { query: 'popular query 2', page: 'https://example.com/page-b', clicks: 80, impressions: 400 },
        ]);

        const result = await detectSemanticCannibalization(
            consolidated,
            { contentAudit: audit, aiEngine }
        );

        expect(result.length).toBe(1);
        // Near duplicate with traffic → critical
        expect(result[0].severity).toBe('critical');
    });

    it('should include proper InsightResult shape', async () => {
        const aiEngine = makeAiEngine(IDENTICAL_EMBEDDINGS);
        const audit = makeContentAudit([
            { url: 'https://example.com/a', title: 'First Page Title Here', description: 'First page description with enough text content for embedding.' },
            { url: 'https://example.com/b', title: 'Second Page Title Here', description: 'Second page description with enough text content for embedding.' },
        ]);

        const result = await detectSemanticCannibalization(
            makeConsolidated(),
            { contentAudit: audit, aiEngine }
        );

        expect(result.length).toBe(1);
        const insight = result[0];
        expect(insight).toHaveProperty('type', 'semantic-cannibalization');
        expect(insight).toHaveProperty('severity');
        expect(insight).toHaveProperty('title');
        expect(insight).toHaveProperty('description');
        expect(insight).toHaveProperty('data');
        expect(insight).toHaveProperty('suggestedAction');
        expect(insight).toHaveProperty('projectedImpact');
        expect(insight).toHaveProperty('shareText');
        expect(insight.data).toHaveProperty('similarity');
        expect(insight.data).toHaveProperty('strategy');
    });
});

// ─── Confidence Gating Tests ────────────────────────────────────────────────

describe('Semantic Cannibalization Detector — Confidence Gating', () => {
    it('should exclude low-confidence pages from embedding analysis', async () => {
        const aiEngine = makeAiEngine(IDENTICAL_EMBEDDINGS);
        // Two high-confidence pages + one low-confidence page
        const audit = {
            pages: [
                {
                    url: 'https://example.com/good-a',
                    extractionConfidence: 'high',
                    elements: { title: 'SEO Guide Complete Edition', metaDescription: 'Everything about search engine optimization best practices.' },
                },
                {
                    url: 'https://example.com/good-b',
                    extractionConfidence: 'high',
                    elements: { title: 'SEO Tutorial Complete Edition', metaDescription: 'Everything about search engine optimization best practices.' },
                },
                {
                    url: 'https://example.com/js-shell',
                    extractionConfidence: 'low',
                    elements: { title: 'Loading...', metaDescription: '' },
                },
            ],
        };

        const result = await detectSemanticCannibalization(
            makeConsolidated(),
            { contentAudit: audit, aiEngine }
        );

        // The low-confidence page should NOT generate embeddings
        // Only the two high-confidence pages should be analyzed
        const embeddingCall = aiEngine.generateEmbeddings.mock.calls[0];
        expect(embeddingCall[0]).toHaveLength(2);

        // Should include info insight about excluded pages
        const infoInsight = result.find(r => r.severity === 'info');
        expect(infoInsight).toBeDefined();
        expect(infoInsight.data.excludedLowConfidence).toBe(1);
    });

    it('should defer scan when all pages are low confidence', async () => {
        const aiEngine = makeAiEngine(IDENTICAL_EMBEDDINGS);
        const audit = {
            pages: [
                {
                    url: 'https://example.com/shell-a',
                    extractionConfidence: 'low',
                    elements: { title: 'Loading...', metaDescription: '' },
                },
                {
                    url: 'https://example.com/shell-b',
                    extractionConfidence: 'low',
                    elements: { title: 'Loading...', metaDescription: '' },
                },
            ],
        };

        const result = await detectSemanticCannibalization(
            makeConsolidated(),
            { contentAudit: audit, aiEngine }
        );

        expect(result).toHaveLength(1);
        expect(result[0].severity).toBe('info');
        expect(result[0].title).toContain('deferred');
        expect(result[0].data.excludedLowConfidence).toBe(2);
        // AI engine should NOT have been called
        expect(aiEngine.generateEmbeddings).not.toHaveBeenCalled();
    });

    it('should allow medium-confidence pages through gating', async () => {
        const aiEngine = makeAiEngine(IDENTICAL_EMBEDDINGS);
        const audit = {
            pages: [
                {
                    url: 'https://example.com/med-a',
                    extractionConfidence: 'medium',
                    elements: { title: 'SEO Guide Complete Edition', metaDescription: 'Everything about search engine optimization best practices.' },
                },
                {
                    url: 'https://example.com/med-b',
                    extractionConfidence: 'medium',
                    elements: { title: 'SEO Tutorial Complete Edition', metaDescription: 'Everything about search engine optimization best practices.' },
                },
            ],
        };

        const result = await detectSemanticCannibalization(
            makeConsolidated(),
            { contentAudit: audit, aiEngine }
        );

        // Medium-confidence pages should be processed (not excluded)
        expect(aiEngine.generateEmbeddings).toHaveBeenCalled();
        // Should detect near-duplicate since embeddings are identical
        const semantic = result.filter(r => r.severity !== 'info');
        expect(semantic.length).toBe(1);
        expect(semantic[0].type).toBe('semantic-cannibalization');
    });

    it('should default to eligible when extractionConfidence is missing', async () => {
        const aiEngine = makeAiEngine(IDENTICAL_EMBEDDINGS);
        // Pages with no extractionConfidence field (legacy data)
        const audit = makeContentAudit([
            { url: 'https://example.com/a', title: 'SEO Guide Full Edition', description: 'Everything about search engine optimization best practices.' },
            { url: 'https://example.com/b', title: 'SEO Tutorial Full Edition', description: 'Everything about search engine optimization best practices.' },
        ]);

        const result = await detectSemanticCannibalization(
            makeConsolidated(),
            { contentAudit: audit, aiEngine }
        );

        // Should still generate embeddings for legacy pages (backward compat)
        expect(aiEngine.generateEmbeddings).toHaveBeenCalled();
        const semantic = result.filter(r => r.severity !== 'info');
        expect(semantic.length).toBe(1);
    });
});
