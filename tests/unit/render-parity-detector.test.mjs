import { describe, it, expect } from 'vitest';
import { detectRenderParity } from '../../src/insights/render-parity-detector.mjs';

function makePage(url, elements = {}) {
    return {
        url,
        elements: {
            title: elements.title || '',
            h1s: elements.h1s || [],
            canonical: elements.canonical || null,
            wordCount: elements.wordCount || 0,
        },
    };
}

describe('render-parity-detector', () => {
    it('returns empty when one side is missing', () => {
        const result = detectRenderParity({ gsc: { queryPageMap: [] } }, { contentAudit: { pages: [] } });
        expect(result).toEqual([]);
    });

    it('detects mismatches between raw and rendered content', () => {
        const consolidated = {
            gsc: {
                queryPageMap: [{ page: 'https://example.com/a', impressions: 200 }],
            },
        };

        const raw = {
            pages: [
                makePage('https://example.com/a', {
                    title: 'Raw Title',
                    h1s: ['Raw Heading'],
                    canonical: 'https://example.com/a',
                    wordCount: 120,
                }),
            ],
        };

        const rendered = {
            pages: [
                makePage('https://example.com/a', {
                    title: 'Rendered Title',
                    h1s: ['Rendered Heading'],
                    canonical: 'https://example.com/a-final',
                    wordCount: 420,
                }),
            ],
        };

        const result = detectRenderParity(consolidated, {
            contentAudit: raw,
            renderedContentAudit: rendered,
        });

        expect(result.length).toBe(1);
        expect(result[0].type).toBe('render-parity');
        expect(result[0].data.count).toBe(1);
        expect(result[0].data.examples[0].titleMismatch).toBe(true);
        expect(result[0].data.examples[0].contentMismatch).toBe(true);
        expect(result[0].data.totalAffectedImpressions).toBe(200);
    });

    it('returns empty when pages are parity-clean', () => {
        const raw = {
            pages: [
                makePage('https://example.com/a', {
                    title: 'Same',
                    h1s: ['Same H1'],
                    canonical: 'https://example.com/a',
                    wordCount: 300,
                }),
            ],
        };
        const rendered = {
            pages: [
                makePage('https://example.com/a', {
                    title: 'Same',
                    h1s: ['Same H1'],
                    canonical: 'https://example.com/a',
                    wordCount: 320,
                }),
            ],
        };

        const result = detectRenderParity({}, { contentAudit: raw, renderedContentAudit: rendered });
        expect(result).toEqual([]);
    });
});
