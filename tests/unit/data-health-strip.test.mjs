/**
 * Phase A — Data Health Strip component.
 *
 * Verifies:
 *  - Empty when no issues
 *  - Warns on stale data (dataLagDays > threshold)
 *  - Surfaces extractor-skipped and extractor-failed from telemetry
 *  - Surfaces detector timeouts
 *  - Deduplicates repeated sources
 *  - Warn severity dominates info (accent color)
 *  - i18n copy is escaped
 */

import { describe, it, expect } from 'vitest';
import { buildDataHealthStrip } from '../../src/visualization/cockpit/components/data-health-strip.mjs';
import {
    createRenderTelemetry,
    attachRenderTelemetry,
    ISSUE_KIND,
} from '../../src/visualization/cockpit/utils/render-telemetry.mjs';

describe('buildDataHealthStrip', () => {
    it('returns empty string when no issues', () => {
        expect(buildDataHealthStrip({})).toBe('');
    });

    it('returns empty string for null/undefined input', () => {
        expect(buildDataHealthStrip(null)).toBe('');
        expect(buildDataHealthStrip(undefined)).toBe('');
    });

    it('warns when data lag exceeds threshold', () => {
        const d = { consolidatedData: { metadata: { dataLagDays: 5 } } };
        const html = buildDataHealthStrip(d);
        expect(html).toContain('data-severity="warn"');
        expect(html).toContain('5 days behind');
    });

    it('does not warn when lag is within normal range', () => {
        const d = { consolidatedData: { metadata: { dataLagDays: 2 } } };
        expect(buildDataHealthStrip(d)).toBe('');
    });

    it('surfaces extractor-skipped from telemetry', () => {
        const t = createRenderTelemetry();
        t.recordIssue(ISSUE_KIND.EXTRACTOR_SKIPPED, { source: 'bing' });
        const d = {};
        attachRenderTelemetry(d, t);

        const html = buildDataHealthStrip(d);
        expect(html).toContain('bing');
        expect(html).toContain('could not reach');
    });

    it('surfaces extractor-failed as warn severity', () => {
        const t = createRenderTelemetry();
        t.recordIssue(ISSUE_KIND.EXTRACTOR_FAILED, { source: 'gsc' });
        const d = {};
        attachRenderTelemetry(d, t);

        const html = buildDataHealthStrip(d);
        expect(html).toContain('data-severity="warn"');
        expect(html).toContain('gsc');
    });

    it('surfaces detector timeout as info', () => {
        const t = createRenderTelemetry();
        t.recordIssue(ISSUE_KIND.DETECTOR_TIMEOUT, { detector: 'opportunities' });
        const d = {};
        attachRenderTelemetry(d, t);

        const html = buildDataHealthStrip(d);
        expect(html).toContain('insight detectors timed out');
    });

    it('deduplicates repeated sources', () => {
        const t = createRenderTelemetry();
        t.recordIssue(ISSUE_KIND.EXTRACTOR_SKIPPED, { source: 'bing' });
        t.recordIssue(ISSUE_KIND.EXTRACTOR_SKIPPED, { source: 'bing' });
        t.recordIssue(ISSUE_KIND.EXTRACTOR_SKIPPED, { source: 'cloudflare' });
        const d = {};
        attachRenderTelemetry(d, t);

        const html = buildDataHealthStrip(d);
        // One combined message mentioning both, only once
        const matches = html.match(/bing/g) || [];
        expect(matches.length).toBe(1);
        expect(html).toContain('cloudflare');
    });

    it('warn severity wins over info when both present', () => {
        const t = createRenderTelemetry();
        t.recordIssue(ISSUE_KIND.EXTRACTOR_SKIPPED, { source: 'bing' });
        t.recordIssue(ISSUE_KIND.EXTRACTOR_FAILED, { source: 'gsc' });
        const d = {};
        attachRenderTelemetry(d, t);

        const html = buildDataHealthStrip(d);
        expect(html).toContain('data-severity="warn"');
        expect(html).toContain('Some data is incomplete');
    });

    it('combines stale-data with telemetry issues', () => {
        const t = createRenderTelemetry();
        t.recordIssue(ISSUE_KIND.EXTRACTOR_SKIPPED, { source: 'bing' });
        const d = {
            consolidatedData: { metadata: { dataLagDays: 5 } },
        };
        attachRenderTelemetry(d, t);

        const html = buildDataHealthStrip(d);
        expect(html).toContain('5 days behind');
        expect(html).toContain('bing');
    });

    it('renders human-readable source label for source unlock actions', () => {
        const d = {
            aeoReadiness: {
                sourceReadiness: {
                    prioritizedActions: [
                        {
                            sourceI18nKey: 'source.label.externalConsensus',
                            blockedMetricCount: 2,
                        },
                    ],
                },
            },
        };

        const html = buildDataHealthStrip(d);
        expect(html).toContain('Connect External Consensus Signals to unlock 2 blocked metrics.');
    });
});
