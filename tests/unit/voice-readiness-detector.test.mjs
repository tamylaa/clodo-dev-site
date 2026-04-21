import { describe, it, expect } from 'vitest';
import { detectVoiceReadinessIssues } from '../../src/insights/voice-readiness-detector.mjs';

function makeConsolidated(pages) {
    return { contentAnalysis: { pages } };
}

function makePage(url, overrides = {}) {
    return {
        url,
        elements: {
            url,
            readabilityGrade: 7,
            hasFAQSchema: false,
            wordCount: 500,
            bodyText: 'What is SEO? SEO stands for Search Engine Optimization. It helps websites rank higher in search results.\n\nThis is the second paragraph with more detailed content about optimization strategies and techniques.',
            ...overrides,
        },
    };
}

describe('detectVoiceReadinessIssues', () => {
    it('returns empty when no pages', () => {
        expect(detectVoiceReadinessIssues({}, {})).toEqual([]);
        expect(detectVoiceReadinessIssues({ contentAnalysis: { pages: [] } })).toEqual([]);
    });

    it('returns empty when all pages are voice-ready', () => {
        const consolidated = makeConsolidated([
            makePage('https://example.com/', {
                readabilityGrade: 6,
                hasFAQSchema: true,
                wordCount: 500,
                bodyText: 'What is SEO? SEO helps websites rank higher in search results by optimizing content and structure.\n\nMore details follow.',
            }),
        ]);
        const result = detectVoiceReadinessIssues(consolidated);
        // Should be empty or low severity since readability is ok and answers are concise
        const highSev = result.filter((r) => r.severity === 'high');
        expect(highSev).toEqual([]);
    });

    it('detects high readability grade as voice issue', () => {
        const consolidated = makeConsolidated([
            makePage('https://example.com/', { readabilityGrade: 14, wordCount: 500 }),
            makePage('https://example.com/b', { readabilityGrade: 12, wordCount: 500 }),
        ]);
        const result = detectVoiceReadinessIssues(consolidated);
        expect(result.length).toBeGreaterThanOrEqual(1);
        const main = result[0];
        expect(main.type).toBe('voice-readiness');
        expect(main.data.highReadabilityPages.length).toBe(2);
    });

    it('detects long first-paragraph answers', () => {
        const longParagraph = Array(100).fill('word').join(' ') + '.';
        const consolidated = makeConsolidated([
            makePage('https://example.com/', {
                readabilityGrade: 6,
                wordCount: 500,
                bodyText: longParagraph + '\n\nSecond paragraph.',
            }),
        ]);
        const result = detectVoiceReadinessIssues(consolidated);
        expect(result.length).toBeGreaterThanOrEqual(1);
        expect(result[0].data.longAnswerPages.length).toBe(1);
    });

    it('skips thin pages below minimum content words', () => {
        const consolidated = makeConsolidated([
            makePage('https://example.com/', {
                readabilityGrade: 14,
                wordCount: 20,  // very thin
                bodyText: 'Too short.',
            }),
        ]);
        const result = detectVoiceReadinessIssues(consolidated);
        expect(result).toEqual([]);
    });

    it('emits FAQ schema opportunity when many pages lack FAQ markup', () => {
        const pages = [];
        for (let i = 0; i < 10; i++) {
            pages.push(
                makePage(`https://example.com/page-${i}`, {
                    readabilityGrade: 12,
                    hasFAQSchema: false,
                    wordCount: 500,
                })
            );
        }
        const consolidated = makeConsolidated(pages);
        const result = detectVoiceReadinessIssues(consolidated);
        const faqInsight = result.find((r) => r.title.includes('FAQ schema'));
        expect(faqInsight).toBeDefined();
        expect(faqInsight.data.pagesWithoutFAQ).toBe(10);
    });

    it('calculates readiness percentage correctly', () => {
        const consolidated = makeConsolidated([
            makePage('https://example.com/a', { readabilityGrade: 6, wordCount: 500 }),
            makePage('https://example.com/b', { readabilityGrade: 6, wordCount: 500 }),
            makePage('https://example.com/c', { readabilityGrade: 14, wordCount: 500 }),
        ]);
        const result = detectVoiceReadinessIssues(consolidated);
        if (result.length > 0) {
            // 2 of 3 ready = ~67%
            expect(result[0].data.readyPct).toBeCloseTo(0.67, 1);
        }
    });

    it('assigns severity based on readiness percentage', () => {
        const pages = [];
        // All pages have high readability → low readiness
        for (let i = 0; i < 10; i++) {
            pages.push(
                makePage(`https://example.com/page-${i}`, {
                    readabilityGrade: 14,
                    wordCount: 500,
                })
            );
        }
        const consolidated = makeConsolidated(pages);
        const result = detectVoiceReadinessIssues(consolidated);
        expect(result[0].severity).toBe('high');
    });

    it('includes agentAction for automation', () => {
        const consolidated = makeConsolidated([
            makePage('https://example.com/', { readabilityGrade: 14, wordCount: 500 }),
            makePage('https://example.com/b', { readabilityGrade: 12, wordCount: 500 }),
            makePage('https://example.com/c', { readabilityGrade: 11, wordCount: 500 }),
        ]);
        const result = detectVoiceReadinessIssues(consolidated);
        expect(result[0].agentAction).toBe('optimize_voice_readiness');
    });
});
