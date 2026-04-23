/**
 * Phase A5 — seedPipelineIssues derives issues from consolidator + insights.
 */

import { describe, it, expect } from 'vitest';
import {
    createRenderTelemetry,
    seedPipelineIssues,
    ISSUE_KIND,
} from '../../src/visualization/cockpit/utils/render-telemetry.mjs';

describe('seedPipelineIssues', () => {
    it('is a no-op for missing telemetry', () => {
        expect(() => seedPipelineIssues(null, {})).not.toThrow();
        expect(() => seedPipelineIssues({}, {})).not.toThrow();
    });

    it('records extractor-skipped entries from sourceHealth', () => {
        const t = createRenderTelemetry();
        seedPipelineIssues(t, {
            consolidated: {
                metadata: {
                    sourceHealth: [
                        { source: 'gsc', status: 'ok' },
                        { source: 'bing', status: 'skipped', reason: 'not-connected' },
                    ],
                },
            },
        });
        const snap = t.snapshot();
        const skipped = snap.issues.filter((i) => i.kind === ISSUE_KIND.EXTRACTOR_SKIPPED);
        expect(skipped).toHaveLength(1);
        expect(skipped[0].detail.source).toBe('bing');
    });

    it('records extractor-failed entries from sourceHealth', () => {
        const t = createRenderTelemetry();
        seedPipelineIssues(t, {
            consolidated: {
                metadata: {
                    sourceHealth: [{ source: 'cloudflare', status: 'failed', reason: 'api-5xx' }],
                },
            },
        });
        const snap = t.snapshot();
        const failed = snap.issues.filter((i) => i.kind === ISSUE_KIND.EXTRACTOR_FAILED);
        expect(failed).toHaveLength(1);
        expect(failed[0].detail.source).toBe('cloudflare');
        expect(failed[0].detail.reason).toBe('api-5xx');
    });

    it('records detector-failed from insights.summary.detectors', () => {
        const t = createRenderTelemetry();
        seedPipelineIssues(t, {
            insights: {
                summary: {
                    detectors: {
                        cannibalization: { count: 3, error: null, durationMs: 120 },
                        'quick-wins': { count: 0, error: 'boom', durationMs: 80 },
                    },
                },
            },
        });
        const snap = t.snapshot();
        const failed = snap.issues.filter((i) => i.kind === ISSUE_KIND.DETECTOR_FAILED);
        expect(failed).toHaveLength(1);
        expect(failed[0].detail.detector).toBe('quick-wins');
    });

    it('records detector-timeout for slow detectors (>= threshold)', () => {
        const t = createRenderTelemetry();
        seedPipelineIssues(t, {
            insights: {
                summary: {
                    detectors: {
                        fast: { count: 1, error: null, durationMs: 500 },
                        slow: { count: 1, error: null, durationMs: 5000 },
                    },
                },
            },
        });
        const snap = t.snapshot();
        const timeouts = snap.issues.filter((i) => i.kind === ISSUE_KIND.DETECTOR_TIMEOUT);
        expect(timeouts).toHaveLength(1);
        expect(timeouts[0].detail.detector).toBe('slow');
    });

    it('records stale-data when dataLagDays > 3', () => {
        const t = createRenderTelemetry();
        seedPipelineIssues(t, {
            consolidated: { metadata: { dataLagDays: 7 } },
        });
        const snap = t.snapshot();
        const stale = snap.issues.filter((i) => i.kind === ISSUE_KIND.STALE_DATA);
        expect(stale).toHaveLength(1);
        expect(stale[0].detail.dataLagDays).toBe(7);
    });

    it('does not record stale-data when lag is within normal range', () => {
        const t = createRenderTelemetry();
        seedPipelineIssues(t, {
            consolidated: { metadata: { dataLagDays: 2 } },
        });
        const snap = t.snapshot();
        expect(snap.issues.filter((i) => i.kind === ISSUE_KIND.STALE_DATA)).toHaveLength(0);
    });

    it('combines signals from both consolidator and insights in one snapshot', () => {
        const t = createRenderTelemetry();
        seedPipelineIssues(t, {
            consolidated: {
                metadata: {
                    sourceHealth: [{ source: 'bing', status: 'skipped' }],
                    dataLagDays: 5,
                },
            },
            insights: {
                summary: {
                    detectors: {
                        foo: { count: 0, error: 'boom', durationMs: 1 },
                    },
                },
            },
        });
        const kinds = new Set(t.snapshot().issues.map((i) => i.kind));
        expect(kinds.has(ISSUE_KIND.EXTRACTOR_SKIPPED)).toBe(true);
        expect(kinds.has(ISSUE_KIND.DETECTOR_FAILED)).toBe(true);
        expect(kinds.has(ISSUE_KIND.STALE_DATA)).toBe(true);
    });
});
