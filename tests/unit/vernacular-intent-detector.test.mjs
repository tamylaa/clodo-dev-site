import { describe, it, expect } from 'vitest';
import { detectVernacularIntentGaps } from '../../src/insights/vernacular-intent-detector.mjs';

function makeConsolidated(queries) {
    return { gsc: { queries } };
}

function makeQuery(query, impressions) {
    return { query, impressions };
}

describe('detectVernacularIntentGaps', () => {
    it('returns empty when no GSC queries', () => {
        const result = detectVernacularIntentGaps({}, {});
        expect(result).toEqual([]);
    });

    it('returns empty when all queries are low-impression (< 5)', () => {
        const consolidated = makeConsolidated([makeQuery('kya hai yeh', 2)]);
        const result = detectVernacularIntentGaps(consolidated, {});
        expect(result).toEqual([]);
    });

    it('detects non-Latin script queries with impressions >= 5 and no coverage page', () => {
        // Hindi in Devanagari script
        const consolidated = makeConsolidated([makeQuery('क्या है यह सॉफ्टवेयर', 120)]);
        const result = detectVernacularIntentGaps(consolidated, {});
        expect(result).toHaveLength(1);
        expect(result[0].type).toBe('vernacular-intent-gap');
        expect(result[0].data.nonLatinCount).toBe(1);
        expect(result[0].severity).toBe('medium');
    });

    it('detects transliterated Hindi queries', () => {
        const consolidated = makeConsolidated([
            makeQuery('kya hai yeh software', 200),
            makeQuery('kaise karen yeh kaam', 150),
        ]);
        const result = detectVernacularIntentGaps(consolidated, {});
        expect(result).toHaveLength(1);
        expect(result[0].data.transliteratedCount).toBe(2);
        expect(result[0].agentAction).toBe('generate_vernacular_content_brief');
    });

    it('does not flag a query if a coverage page exists', () => {
        const consolidated = makeConsolidated([makeQuery('kya hai yeh software', 100)]);
        const pages = [
            { url: 'https://example.com/kya-hai-software', elements: { title: 'kya hai software guide', h1: '' } },
        ];
        const result = detectVernacularIntentGaps(consolidated, { contentAudit: { pages } });
        // The page URL contains the stem "software" but not "kya" — let's check if still fires
        // "kya" is 3 chars so filtered out; "software" matches. Should not flag.
        expect(result).toHaveLength(0);
    });

    it('escalates severity to high when total impressions >= 500', () => {
        const consolidated = makeConsolidated([
            makeQuery('kya hai yeh software', 300),
            makeQuery('kaise karen install', 250),
        ]);
        const result = detectVernacularIntentGaps(consolidated, {});
        expect(result[0].severity).toBe('high');
        expect(result[0].data.totalImpressions).toBe(550);
    });

    it('detects Arabic script queries as non-Latin demand', () => {
        const consolidated = makeConsolidated([makeQuery('ما هو هذا البرنامج', 140)]);
        const result = detectVernacularIntentGaps(consolidated, {});
        expect(result).toHaveLength(1);
        expect(result[0].data.nonLatinCount).toBe(1);
    });

    it('detects CJK script queries as non-Latin demand', () => {
        const consolidated = makeConsolidated([makeQuery('これは何ですか', 90)]);
        const result = detectVernacularIntentGaps(consolidated, {});
        expect(result).toHaveLength(1);
        expect(result[0].data.nonLatinCount).toBe(1);
        expect(result[0].severity).toBe('low');
    });

    it('supports query payload fallback via keys[0]', () => {
        const consolidated = {
            gsc: {
                queries: [{ keys: ['kya hai platform'], impressions: 120 }],
            },
        };
        const result = detectVernacularIntentGaps(consolidated, {});
        expect(result).toHaveLength(1);
        expect(result[0].data.transliteratedCount).toBe(1);
    });

    it('ignores non-string query values without throwing', () => {
        const consolidated = makeConsolidated([
            { query: 12345, impressions: 100 },
            { query: { nested: true }, impressions: 100 },
        ]);
        expect(() => detectVernacularIntentGaps(consolidated, {})).not.toThrow();
        const result = detectVernacularIntentGaps(consolidated, {});
        expect(result).toEqual([]);
    });
});
