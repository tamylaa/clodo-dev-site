import { describe, it, expect } from 'vitest';
import { detectCWVRootCauses } from '../../src/insights/cwv-root-cause-detector.mjs';

describe('cwv-root-cause-detector', () => {
    it('returns empty when pagespeed data is unavailable', () => {
        const result = detectCWVRootCauses({}, {});
        expect(result).toEqual([]);
    });

    it('detects poor CWV pages and maps top root causes', () => {
        const pageSpeed = {
            pages: [
                {
                    url: 'https://example.com/a',
                    performanceScore: 42,
                    cwv: {
                        lcp: { rating: 'poor', value: 4200 },
                        inp: { rating: 'needs-improvement', value: 260 },
                        cls: { rating: 'poor', value: 0.31 },
                    },
                    opportunities: [
                        { id: 'render-blocking-resources', severity: 'high', savings: 850 },
                        { id: 'font-display', severity: 'medium', savings: 140 },
                    ],
                },
                {
                    url: 'https://example.com/b',
                    performanceScore: 48,
                    cwv: {
                        lcp: { rating: 'needs-improvement', value: 2800 },
                        inp: { rating: 'poor', value: 410 },
                        cls: { rating: 'good', value: 0.03 },
                    },
                    opportunities: [
                        { id: 'unused-javascript', severity: 'high', savings: 650 },
                        { id: 'third-party-summary', severity: 'high', savings: 430 },
                    ],
                },
                {
                    url: 'https://example.com/c',
                    performanceScore: 91,
                    cwv: {
                        lcp: { rating: 'good', value: 1600 },
                        inp: { rating: 'good', value: 120 },
                        cls: { rating: 'good', value: 0.04 },
                    },
                    opportunities: [],
                },
            ],
        };

        const result = detectCWVRootCauses({}, { pageSpeed });
        expect(result.length).toBe(1);
        expect(result[0].type).toBe('cwv-root-cause');
        expect(result[0].data.failingPages).toBe(2);
        expect(result[0].data.topRootCauses.length).toBeGreaterThan(0);
        expect(result[0].data.topRootCauses[0].rootCause).toBeTruthy();
    });

    it('returns empty when no page has poor CWV ratings', () => {
        const pageSpeed = {
            pages: [
                {
                    url: 'https://example.com/a',
                    performanceScore: 93,
                    cwv: {
                        lcp: { rating: 'good', value: 1800 },
                        inp: { rating: 'good', value: 130 },
                        cls: { rating: 'good', value: 0.02 },
                    },
                    opportunities: [{ id: 'render-blocking-resources', severity: 'medium', savings: 120 }],
                },
            ],
        };

        const result = detectCWVRootCauses({}, { pageSpeed });
        expect(result).toEqual([]);
    });
});
