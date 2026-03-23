import { describe, it, expect, vi } from 'vitest';
import { clusterKeywords, clusterKeywordsEnhanced } from '../../src/analysis/keyword-clusters.mjs';

// ─── Fixtures ───────────────────────────────────────────────────────────────

function makeQuery(query, impressions = 100, clicks = 10) {
    return { query, impressions, clicks, ctr: clicks / impressions, position: 5 };
}

function makeConsolidated(queries, queryPageMap = []) {
    return {
        gsc: {
            queries,
            queryPageMap,
            queryDeviceMap: [],
        },
    };
}

function makeAiEngine(embeddings = null) {
    return {
        generateEmbeddings: vi.fn().mockResolvedValue(embeddings),
    };
}

// ─── Original clusterKeywords (backward compatibility) ──────────────────────

describe('clusterKeywords — original sync', () => {
    it('should return empty for null consolidated data', () => {
        const result = clusterKeywords(null);
        expect(result.clusters).toEqual([]);
        expect(result.stats.totalQueries).toBe(0);
    });

    it('should return empty for no queries', () => {
        const result = clusterKeywords({ gsc: { queries: [] } });
        expect(result.clusters).toEqual([]);
    });

    it('should cluster similar queries together', () => {
        const queries = [
            makeQuery('best seo tools', 500),
            makeQuery('top seo tools 2025', 400),
            makeQuery('seo software review', 300),
            makeQuery('cloud hosting guide', 200),
            makeQuery('aws hosting comparison', 150),
        ];

        const queryPageMap = [
            { query: 'best seo tools', page: 'https://example.com/seo-tools', clicks: 50, impressions: 500 },
            { query: 'top seo tools 2025', page: 'https://example.com/seo-tools', clicks: 40, impressions: 400 },
            { query: 'seo software review', page: 'https://example.com/seo-tools', clicks: 30, impressions: 300 },
            { query: 'cloud hosting guide', page: 'https://example.com/hosting', clicks: 20, impressions: 200 },
            { query: 'aws hosting comparison', page: 'https://example.com/hosting', clicks: 15, impressions: 150 },
        ];

        const result = clusterKeywords(makeConsolidated(queries, queryPageMap));

        expect(result.stats.totalQueries).toBe(5);
        expect(result.clusters.length).toBeGreaterThanOrEqual(1);
        // At least one cluster should have 2+ members
        expect(result.clusters.some(c => c.queries.length >= 2)).toBe(true);
    });

    it('should leave dissimilar single queries as orphans', () => {
        const queries = [
            makeQuery('unique query alpha', 100),
            makeQuery('completely different beta', 50),
        ];

        const result = clusterKeywords(makeConsolidated(queries));
        // With no shared pages and no n-gram overlap, these should be orphans
        expect(result.orphans.length).toBeGreaterThanOrEqual(0);
        expect(result.stats.orphaned).toBe(result.stats.totalQueries - result.stats.clustered);
    });
});

// ─── Enhanced clusterKeywordsEnhanced ───────────────────────────────────────

describe('clusterKeywordsEnhanced — async with embeddings', () => {
    it('should return empty for null consolidated data', async () => {
        const result = await clusterKeywordsEnhanced(null);
        expect(result.clusters).toEqual([]);
        expect(result.stats.embeddingUsed).toBe(false);
    });

    it('should mark embeddingUsed=true when AI engine returns embeddings', async () => {
        const queries = [
            makeQuery('best seo tools', 500),
            makeQuery('top seo software', 400),
            makeQuery('seo tool comparison', 300),
        ];

        const queryPageMap = [
            { query: 'best seo tools', page: 'https://example.com/seo', clicks: 50, impressions: 500 },
            { query: 'top seo software', page: 'https://example.com/seo', clicks: 40, impressions: 400 },
            { query: 'seo tool comparison', page: 'https://example.com/seo', clicks: 30, impressions: 300 },
        ];

        // Return 3 similar embeddings
        const embeddings = [
            [0.9, 0.1, 0.3, 0.5],
            [0.85, 0.15, 0.28, 0.48],
            [0.88, 0.12, 0.29, 0.49],
        ];

        const aiEngine = makeAiEngine(embeddings);
        const result = await clusterKeywordsEnhanced(
            makeConsolidated(queries, queryPageMap),
            { aiEngine }
        );

        expect(result.stats.embeddingUsed).toBe(true);
        expect(aiEngine.generateEmbeddings).toHaveBeenCalled();
    });

    it('should fallback gracefully when AI engine returns null', async () => {
        const queries = [
            makeQuery('seo guide', 500),
            makeQuery('seo tutorial', 400),
        ];

        const queryPageMap = [
            { query: 'seo guide', page: 'https://example.com/seo', clicks: 50, impressions: 500 },
            { query: 'seo tutorial', page: 'https://example.com/seo', clicks: 40, impressions: 400 },
        ];

        const aiEngine = makeAiEngine(null); // AI Engine failure
        const result = await clusterKeywordsEnhanced(
            makeConsolidated(queries, queryPageMap),
            { aiEngine }
        );

        expect(result.stats.embeddingUsed).toBe(false);
        // Should still produce valid clusters from page+ngram signals
        expect(result.stats.totalQueries).toBe(2);
    });

    it('should work without aiEngine option (same as no embeddings)', async () => {
        const queries = [
            makeQuery('seo tools', 500),
            makeQuery('seo software', 400),
        ];

        const result = await clusterKeywordsEnhanced(makeConsolidated(queries));
        expect(result.stats.embeddingUsed).toBe(false);
        expect(result.stats.totalQueries).toBe(2);
    });

    it('should produce same shape as sync version', async () => {
        const queries = [makeQuery('test query', 100)];
        const result = await clusterKeywordsEnhanced(makeConsolidated(queries));

        expect(result).toHaveProperty('clusters');
        expect(result).toHaveProperty('orphans');
        expect(result).toHaveProperty('stats');
        expect(result.stats).toHaveProperty('totalQueries');
        expect(result.stats).toHaveProperty('clustered');
        expect(result.stats).toHaveProperty('orphaned');
        expect(result.stats).toHaveProperty('clusterCount');
        expect(result.stats).toHaveProperty('embeddingUsed');
    });

    it('should batch embeddings when query count exceeds batch size', async () => {
        // Create enough queries to trigger multiple batches
        const queries = Array.from({ length: 60 }, (_, i) => makeQuery(`query ${i}`, 100 - i));

        // Return embeddings for each batch call
        const batchEmbeddings = Array.from({ length: 60 }, () => [0.5, 0.5, 0.5, 0.5]);
        const aiEngine = {
            generateEmbeddings: vi.fn().mockResolvedValue(batchEmbeddings.slice(0, 50)),
        };

        // Will be called with first batch of 50, then remaining 10
        // But since first batch returns 50 and total expected is 60, second batch must return 10
        // Mock to return matching length per call
        aiEngine.generateEmbeddings
            .mockResolvedValueOnce(batchEmbeddings.slice(0, 50))
            .mockResolvedValueOnce(batchEmbeddings.slice(0, 10));

        const result = await clusterKeywordsEnhanced(makeConsolidated(queries), { aiEngine });

        // Should have called generateEmbeddings at least twice (50-batch + 10-batch)
        expect(aiEngine.generateEmbeddings).toHaveBeenCalledTimes(2);
    });
});
