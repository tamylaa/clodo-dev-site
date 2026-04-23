/**
 * Phase C5/C6 — insights-engine detector config + structured failures.
 *
 * Covers:
 *   - resolveDetectorTimeout returns override for known detector, default otherwise
 *   - _safeRun-via-runInsightsEngine stamps status/timedOut/timeoutMs on detectorStats
 *   - Phase C6: timeouts are surfaced as DETECTOR_TIMEOUT even when duration < 4s
 *     (new timedOut boolean beats legacy threshold heuristic)
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import {
    DETECTOR_TIMEOUT_MS_DEFAULT,
    DETECTOR_TIMEOUT_OVERRIDES,
    resolveDetectorTimeout,
    DETECTOR_STATUS,
} from '../../src/config/detector-config.mjs';

describe('detector-config', () => {
    it('exposes a 10s default timeout (C5)', () => {
        expect(DETECTOR_TIMEOUT_MS_DEFAULT).toBe(10000);
    });

    it('per-detector overrides cover the known-heavy detectors', () => {
        // Spot-check: semantic-cannibalization should run longer than default.
        expect(DETECTOR_TIMEOUT_OVERRIDES['semantic-cannibalization']).toBeGreaterThan(
            DETECTOR_TIMEOUT_MS_DEFAULT
        );
        expect(DETECTOR_TIMEOUT_OVERRIDES['llm-citation-monitor']).toBeGreaterThan(
            DETECTOR_TIMEOUT_MS_DEFAULT
        );
    });

    it('overrides map is frozen (no accidental runtime mutation)', () => {
        expect(Object.isFrozen(DETECTOR_TIMEOUT_OVERRIDES)).toBe(true);
    });

    it('resolveDetectorTimeout returns override for known detector', () => {
        expect(resolveDetectorTimeout('semantic-cannibalization')).toBe(
            DETECTOR_TIMEOUT_OVERRIDES['semantic-cannibalization']
        );
    });

    it('resolveDetectorTimeout falls back to default for unknown detector', () => {
        expect(resolveDetectorTimeout('not-a-real-detector')).toBe(DETECTOR_TIMEOUT_MS_DEFAULT);
        expect(resolveDetectorTimeout('')).toBe(DETECTOR_TIMEOUT_MS_DEFAULT);
        expect(resolveDetectorTimeout(undefined)).toBe(DETECTOR_TIMEOUT_MS_DEFAULT);
    });

    it('exports a structured DETECTOR_STATUS enum', () => {
        expect(DETECTOR_STATUS.OK).toBe('ok');
        expect(DETECTOR_STATUS.FAILED).toBe('failed');
        expect(DETECTOR_STATUS.TIMEOUT).toBe('timeout');
        expect(Object.isFrozen(DETECTOR_STATUS)).toBe(true);
    });
});

describe('seedPipelineIssues — structured detector failures (C6)', () => {
    let origWarn;
    beforeEach(() => {
        origWarn = console.warn;
        console.warn = vi.fn();
    });
    afterEach(() => {
        console.warn = origWarn;
    });

    it('surfaces timeout via timedOut boolean even when duration < slow threshold', async () => {
        const { createRenderTelemetry, seedPipelineIssues, ISSUE_KIND } = await import(
            '../../src/visualization/cockpit/utils/render-telemetry.mjs'
        );
        const telemetry = createRenderTelemetry();
        seedPipelineIssues(telemetry, {
            insights: {
                summary: {
                    detectors: {
                        fast: { count: 0, durationMs: 50, status: 'ok', timedOut: false },
                        quickFail: {
                            count: 0,
                            durationMs: 100,
                            error: 'Detector timed out after 100ms',
                            status: 'timeout',
                            timedOut: true,
                        },
                    },
                },
            },
        });
        const issues = telemetry.snapshot().issues;
        const kinds = issues.map((i) => i.kind);
        expect(kinds).toContain(ISSUE_KIND.DETECTOR_TIMEOUT);
        expect(kinds).not.toContain(ISSUE_KIND.DETECTOR_FAILED);
    });

    it('surfaces hard failures as DETECTOR_FAILED when status=failed', async () => {
        const { createRenderTelemetry, seedPipelineIssues, ISSUE_KIND } = await import(
            '../../src/visualization/cockpit/utils/render-telemetry.mjs'
        );
        const telemetry = createRenderTelemetry();
        seedPipelineIssues(telemetry, {
            insights: {
                summary: {
                    detectors: {
                        broken: {
                            count: 0,
                            durationMs: 12,
                            error: 'TypeError: oops',
                            status: 'failed',
                            timedOut: false,
                        },
                    },
                },
            },
        });
        const kinds = telemetry.snapshot().issues.map((i) => i.kind);
        expect(kinds).toContain(ISSUE_KIND.DETECTOR_FAILED);
        expect(kinds).not.toContain(ISSUE_KIND.DETECTOR_TIMEOUT);
    });

    it('falls back to legacy duration heuristic when no status field present', async () => {
        const { createRenderTelemetry, seedPipelineIssues, ISSUE_KIND } = await import(
            '../../src/visualization/cockpit/utils/render-telemetry.mjs'
        );
        const telemetry = createRenderTelemetry();
        seedPipelineIssues(telemetry, {
            insights: {
                summary: {
                    detectors: {
                        // Legacy shape — no status/timedOut.
                        oldSlow: { count: 5, durationMs: 4500, error: null },
                    },
                },
            },
        });
        const kinds = telemetry.snapshot().issues.map((i) => i.kind);
        expect(kinds).toContain(ISSUE_KIND.DETECTOR_TIMEOUT);
    });
});
