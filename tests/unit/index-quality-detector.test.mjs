import { describe, it, expect } from 'vitest';
import { detectIndexQuality } from '../../src/insights/index-quality-detector.mjs';

function makeData(queryPageMap = []) {
    return { gsc: { queryPageMap } };
}

function makeIndexing(results) {
    return { results };
}

describe('index-quality-detector', () => {
    it('returns empty when indexing sample is too small', () => {
        const result = detectIndexQuality(makeData(), {
            indexingResults: makeIndexing([{ url: 'https://example.com/a', verdict: 'PASS' }]),
        });
        expect(result).toEqual([]);
    });

    it('emits index quality ratio insight when enough URLs are inspected', () => {
        const results = [];
        for (let i = 0; i < 10; i++) {
            results.push({
                url: `https://example.com/p-${i}`,
                verdict: i < 6 ? 'PASS' : 'FAIL',
                indexingState: i < 6 ? 'INDEXED' : 'CRAWLED_CURRENTLY_NOT_INDEXED',
            });
        }

        const data = makeData([
            { page: 'https://example.com/p-6', impressions: 120 },
            { page: 'https://example.com/p-7', impressions: 80 },
        ]);

        const insights = detectIndexQuality(data, {
            indexingResults: makeIndexing(results),
        });

        const ratioInsight = insights.find(i => i.type === 'index-quality');
        expect(ratioInsight).toBeDefined();
        expect(ratioInsight.data.inspected).toBe(10);
        expect(ratioInsight.data.indexed).toBe(6);
        expect(ratioInsight.data.notIndexed).toBe(4);
        expect(ratioInsight.data.recoverableImpressions).toBe(200);
    });

    it('flags blocking ratio when non-indexed reasons indicate crawl gating', () => {
        const results = [];
        for (let i = 0; i < 12; i++) {
            if (i < 4) {
                results.push({
                    url: `https://example.com/indexed-${i}`,
                    verdict: 'PASS',
                    indexingState: 'INDEXED',
                });
            } else {
                results.push({
                    url: `https://example.com/blocked-${i}`,
                    verdict: 'FAIL',
                    indexingState: 'BLOCKED_BY_ROBOTS_TXT',
                });
            }
        }

        const insights = detectIndexQuality(makeData(), {
            indexingResults: makeIndexing(results),
        });

        const blockingInsight = insights.find(i => i.title.includes('crawl-blocked or excluded'));
        expect(blockingInsight).toBeDefined();
        expect(blockingInsight.data.blockingRatio).toBeGreaterThan(0.2);
    });

    it('returns healthy info severity when indexed ratio is strong', () => {
        const results = [];
        for (let i = 0; i < 20; i++) {
            results.push({
                url: `https://example.com/u-${i}`,
                verdict: i < 18 ? 'PASS' : 'FAIL',
                indexingState: i < 18 ? 'INDEXED' : 'DISCOVERED_CURRENTLY_NOT_INDEXED',
            });
        }

        const insights = detectIndexQuality(makeData(), {
            indexingResults: makeIndexing(results),
        });

        expect(insights[0].severity).toBe('info');
    });
});
