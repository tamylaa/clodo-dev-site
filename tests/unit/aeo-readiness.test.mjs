import { describe, expect, it } from 'vitest';
import { evaluateAeoReadiness } from '../../src/analysis/aeo-readiness.mjs';

describe('evaluateAeoReadiness structural extractability checks', () => {
    it('uses question headings, FAQ schema coverage, and direct-answer openings when content audit pages are available', () => {
        const report = evaluateAeoReadiness({
            consolidatedData: {
                gsc: {
                    queries: [
                        { query: 'what is answer engine optimization' },
                        { query: 'how to improve citation share' },
                        { query: 'visibility analytics platform' },
                    ],
                },
            },
            contentAudit: {
                pages: [
                    {
                        url: 'https://example.com/faq',
                        elements: {
                            h2s: ['What is AEO?', 'How does it work?', 'Pricing'],
                            schemas: [{ type: 'FAQPage' }],
                            firstParagraph: 'In short, AEO improves direct answers by combining schema coverage and concise openings.',
                        },
                    },
                    {
                        url: 'https://example.com/guides',
                        elements: {
                            h2s: ['How to improve schema quality', 'When to refresh pages'],
                            schemas: [{ type: 'FAQPage' }],
                            intro: 'The short answer is to pair clear questions with validated FAQ schema and freshness checks.',
                        },
                    },
                ],
            },
            allInsights: [{ title: 'FAQ opportunities', description: 'Question-based snippets available' }],
        });

        const structural = report.dimensions.find((d) => d.key === 'structuralExtractability');

        expect(structural).toBeTruthy();
        expect(structural.notVerifiable).not.toBe(true);
        expect(structural.score).toBeGreaterThan(3);
        expect(structural.evidence.join(' ')).toContain('Question-heading coverage');
        expect(structural.evidence.join(' ')).toContain('FAQ schema coverage');
        expect(structural.evidence.join(' ')).toContain('Direct-answer opening block coverage');
    });

    it('marks structural extractability as not verifiable when no extraction signals are present', () => {
        const report = evaluateAeoReadiness({
            consolidatedData: { gsc: { queries: [] } },
            contentAudit: { pages: [] },
            allInsights: [],
        });

        const structural = report.dimensions.find((d) => d.key === 'structuralExtractability');

        expect(structural).toBeTruthy();
        expect(structural.notVerifiable).toBe(true);
        expect(structural.score).toBeLessThanOrEqual(2.2);
    });
});
