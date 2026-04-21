import { describe, it, expect } from 'vitest';
import { detectLocalSEOOpportunities } from '../../src/insights/local-seo-detector.mjs';

function makeConsolidated(queries) {
    return { gsc: { queries } };
}

function makeQuery(query, impressions, clicks = 0, position = 50) {
    return { query, impressions, clicks, position };
}

describe('detectLocalSEOOpportunities', () => {
    it('returns empty when no GSC queries', () => {
        expect(detectLocalSEOOpportunities({}, {})).toEqual([]);
        expect(detectLocalSEOOpportunities({ gsc: {} })).toEqual([]);
        expect(detectLocalSEOOpportunities({ gsc: { queries: [] } })).toEqual([]);
    });

    it('returns empty when too few local queries', () => {
        const consolidated = makeConsolidated([
            makeQuery('seo tools', 500, 10, 5),
            makeQuery('analytics dashboard', 300, 5, 8),
        ]);
        expect(detectLocalSEOOpportunities(consolidated)).toEqual([]);
    });

    it('detects "near me" queries as local intent', () => {
        const consolidated = makeConsolidated([
            makeQuery('seo agency near me', 200, 20, 15),
            makeQuery('web design nearby', 150, 10, 20),
            makeQuery('marketing company near me', 100, 5, 25),
            makeQuery('analytics tools', 500, 50, 3),
        ]);
        const result = detectLocalSEOOpportunities(consolidated);
        expect(result.length).toBeGreaterThanOrEqual(1);
        expect(result[0].type).toBe('local-seo');
        expect(result[0].data.totalLocalQueries).toBe(3);
    });

    it('classifies owned vs unowned local queries by position', () => {
        const consolidated = makeConsolidated([
            makeQuery('seo near me', 200, 20, 3),        // owned (pos ≤ 10)
            makeQuery('web design near me', 150, 10, 5),  // owned
            makeQuery('marketing nearby', 100, 5, 25),    // unowned
        ]);
        const result = detectLocalSEOOpportunities(consolidated);
        expect(result[0].data.ownedCount).toBe(2);
        expect(result[0].data.unownedCount).toBe(1);
    });

    it('assigns severity based on unowned count', () => {
        const queries = [];
        for (let i = 0; i < 15; i++) {
            queries.push(makeQuery(`service ${i} near me`, 100, 5, 30));
        }
        const consolidated = makeConsolidated(queries);
        const result = detectLocalSEOOpportunities(consolidated);
        expect(result[0].severity).toBe('high');
    });

    it('generates GBP insight when direction/hours queries exist', () => {
        const consolidated = makeConsolidated([
            makeQuery('acme corp near me', 200, 20, 15),
            makeQuery('acme corp hours', 100, 10, 12),
            makeQuery('acme corp directions', 80, 8, 14),
            makeQuery('acme corp reviews', 60, 4, 20),
        ]);
        const result = detectLocalSEOOpportunities(consolidated);
        const gbpInsight = result.find((r) => r.title.includes('Business Profile'));
        expect(gbpInsight).toBeDefined();
        expect(gbpInsight.data.gbpQueryCount).toBeGreaterThanOrEqual(2);
    });

    it('includes projected impact based on unowned impressions', () => {
        const consolidated = makeConsolidated([
            makeQuery('seo near me', 200, 20, 3),
            makeQuery('marketing near me', 300, 15, 30),
            makeQuery('web design nearby', 400, 10, 50),
        ]);
        const result = detectLocalSEOOpportunities(consolidated);
        expect(result[0].projectedImpact).toBeGreaterThan(0);
    });

    it('returns top 10 local queries and top 5 unowned', () => {
        const queries = [];
        for (let i = 0; i < 20; i++) {
            queries.push(makeQuery(`service ${i} near me`, 100 + i * 10, 5, 30));
        }
        const consolidated = makeConsolidated(queries);
        const result = detectLocalSEOOpportunities(consolidated);
        expect(result[0].data.topLocal.length).toBeLessThanOrEqual(10);
        expect(result[0].data.topUnowned.length).toBeLessThanOrEqual(5);
    });

    it('filters out low-impression queries', () => {
        const consolidated = makeConsolidated([
            makeQuery('seo near me', 2, 0, 50),  // below MIN_IMPRESSIONS
            makeQuery('marketing near me', 1, 0, 60),
            makeQuery('web nearby', 1, 0, 70),
        ]);
        const result = detectLocalSEOOpportunities(consolidated);
        expect(result).toEqual([]);
    });
});
