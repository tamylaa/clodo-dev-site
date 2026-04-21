import { describe, it, expect } from 'vitest';
import { detectHreflangIssues } from '../../src/insights/hreflang-detector.mjs';

function makeConsolidated(pages) {
    return { contentAnalysis: { pages } };
}

function makePage(url, hreflangTags = []) {
    return {
        url,
        elements: { url, hreflangTags },
    };
}

describe('detectHreflangIssues', () => {
    it('returns empty when no pages', () => {
        expect(detectHreflangIssues({}, {})).toEqual([]);
        expect(detectHreflangIssues({ contentAnalysis: { pages: [] } })).toEqual([]);
    });

    it('returns empty when no pages have hreflang tags', () => {
        const consolidated = makeConsolidated([
            makePage('https://example.com/', []),
            makePage('https://example.com/about', []),
        ]);
        expect(detectHreflangIssues(consolidated)).toEqual([]);
    });

    it('returns empty when hreflang implementation is correct', () => {
        const consolidated = makeConsolidated([
            makePage('https://example.com/', [
                { hreflang: 'en', href: 'https://example.com/' },
                { hreflang: 'fr', href: 'https://example.fr/' },
            ]),
            makePage('https://example.fr/', [
                { hreflang: 'fr', href: 'https://example.fr/' },
                { hreflang: 'en', href: 'https://example.com/' },
            ]),
        ]);
        expect(detectHreflangIssues(consolidated)).toEqual([]);
    });

    it('detects invalid language codes', () => {
        const consolidated = makeConsolidated([
            makePage('https://example.com/', [
                { hreflang: 'en', href: 'https://example.com/' },
                { hreflang: 'xyz', href: 'https://example.xyz/' },  // invalid
            ]),
        ]);
        const result = detectHreflangIssues(consolidated);
        expect(result.length).toBeGreaterThanOrEqual(1);
        expect(result[0].type).toBe('hreflang');
        expect(result[0].data.invalidCodes.length).toBe(1);
        expect(result[0].data.invalidCodes[0].lang).toBe('xyz');
    });

    it('detects missing self-referencing hreflang', () => {
        const consolidated = makeConsolidated([
            makePage('https://example.com/', [
                { hreflang: 'fr', href: 'https://example.fr/' },
                // Missing self-ref to https://example.com/
            ]),
        ]);
        const result = detectHreflangIssues(consolidated);
        expect(result.length).toBeGreaterThanOrEqual(1);
        expect(result[0].data.missingSelfRef.length).toBe(1);
    });

    it('detects missing return links', () => {
        const consolidated = makeConsolidated([
            makePage('https://example.com/', [
                { hreflang: 'en', href: 'https://example.com/' },
                { hreflang: 'fr', href: 'https://example.fr/' },
            ]),
            // French page does NOT link back to English
            makePage('https://example.fr/', [
                { hreflang: 'fr', href: 'https://example.fr/' },
            ]),
        ]);
        const result = detectHreflangIssues(consolidated);
        expect(result.length).toBeGreaterThanOrEqual(1);
        expect(result[0].data.missingReturnLinks.length).toBe(1);
    });

    it('accepts x-default as valid', () => {
        const consolidated = makeConsolidated([
            makePage('https://example.com/', [
                { hreflang: 'en', href: 'https://example.com/' },
                { hreflang: 'x-default', href: 'https://example.com/' },
            ]),
        ]);
        const result = detectHreflangIssues(consolidated);
        // No invalid codes
        const hasInvalidXDefault = result.some(
            (r) => r.data.invalidCodes?.some((c) => c.lang === 'x-default')
        );
        expect(hasInvalidXDefault).toBe(false);
    });

    it('accepts regional language codes like en-us, fr-ca', () => {
        const consolidated = makeConsolidated([
            makePage('https://example.com/', [
                { hreflang: 'en-us', href: 'https://example.com/' },
                { hreflang: 'en-gb', href: 'https://example.co.uk/' },
            ]),
        ]);
        const result = detectHreflangIssues(consolidated);
        const hasInvalidRegional = result.some(
            (r) => r.data.invalidCodes?.some((c) => c.lang === 'en-us' || c.lang === 'en-gb')
        );
        expect(hasInvalidRegional).toBe(false);
    });

    it('flags partial implementation when many pages lack hreflang', () => {
        const pages = [];
        // 2 pages with hreflang
        pages.push(
            makePage('https://example.com/', [
                { hreflang: 'en', href: 'https://example.com/' },
                { hreflang: 'fr', href: 'https://example.fr/' },
            ]),
            makePage('https://example.fr/', [
                { hreflang: 'fr', href: 'https://example.fr/' },
                { hreflang: 'en', href: 'https://example.com/' },
            ])
        );
        // 20 pages without
        for (let i = 0; i < 20; i++) {
            pages.push(makePage(`https://example.com/page-${i}`, []));
        }
        const consolidated = makeConsolidated(pages);
        const result = detectHreflangIssues(consolidated);
        expect(result.length).toBeGreaterThanOrEqual(1);
        expect(result[0].data.partialCoverage).toBe(true);
    });

    it('provides actionable suggestions based on issue type', () => {
        const consolidated = makeConsolidated([
            makePage('https://example.com/', [
                { hreflang: 'en', href: 'https://example.com/' },
                { hreflang: 'zzzz', href: 'https://example.zz/' },
            ]),
        ]);
        const result = detectHreflangIssues(consolidated);
        expect(result[0].suggestedAction).toContain('ISO 639-1');
    });
});
