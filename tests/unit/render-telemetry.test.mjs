/**
 * Phase A — Render telemetry module unit tests.
 *
 * Verifies:
 *  - createRenderTelemetry: record/snapshot shape, caps, counts
 *  - attach/get/is helpers
 *  - shouldEnableDebug precedence (admin > query > off)
 *  - Reason enum + Issue kind enum are frozen (no accidental mutation)
 */

import { describe, it, expect } from 'vitest';
import {
    createRenderTelemetry,
    attachRenderTelemetry,
    getRenderTelemetry,
    isTelemetryEnabled,
    shouldEnableDebug,
    SECTION_REASON,
    ISSUE_KIND,
} from '../../src/visualization/cockpit/utils/render-telemetry.mjs';

describe('render-telemetry: createRenderTelemetry', () => {
    it('records sections and returns a JSON-safe snapshot', () => {
        const t = createRenderTelemetry();
        t.recordSection('pulseKPIs', 'render', SECTION_REASON.RENDERED);
        t.recordSection('aiForecasts', 'locked', SECTION_REASON.PLAN_LOCKED, { tier: 'Pro' });
        t.recordSection('adminDiagnostics', 'hidden', SECTION_REASON.ADMIN_ONLY);

        const snap = t.snapshot();
        expect(snap.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
        expect(snap.sections).toHaveLength(3);
        expect(snap.sections[1]).toEqual({
            name: 'aiForecasts',
            state: 'locked',
            reason: SECTION_REASON.PLAN_LOCKED,
            meta: { tier: 'Pro' },
        });
        expect(snap.counts).toEqual({ render: 1, empty: 0, locked: 1, hidden: 1 });

        // Snapshot must survive JSON roundtrip
        const roundtrip = JSON.parse(JSON.stringify(snap));
        expect(roundtrip.sections).toHaveLength(3);
    });

    it('records pipeline issues with structured detail', () => {
        const t = createRenderTelemetry();
        t.recordIssue(ISSUE_KIND.DETECTOR_TIMEOUT, { detector: 'cannibalization', ms: 5000 });
        t.recordIssue(ISSUE_KIND.EXTRACTOR_SKIPPED, { source: 'bing', reason: 'missing-api-key' });

        const snap = t.snapshot();
        expect(snap.issues).toHaveLength(2);
        expect(snap.issues[0].kind).toBe(ISSUE_KIND.DETECTOR_TIMEOUT);
        expect(snap.issues[0].detail.detector).toBe('cannibalization');
        expect(snap.issues[0].at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });

    it('caps recorded sections and issues defensively', () => {
        const t = createRenderTelemetry({ maxSections: 3, maxIssues: 2 });
        for (let i = 0; i < 10; i++) {
            t.recordSection(`section-${i}`, 'render', SECTION_REASON.RENDERED);
            t.recordIssue(ISSUE_KIND.DETECTOR_FAILED, { i });
        }
        const snap = t.snapshot();
        expect(snap.sections).toHaveLength(3);
        expect(snap.issues).toHaveLength(2);
    });

    it('ignores invalid section/issue inputs silently', () => {
        const t = createRenderTelemetry();
        t.recordSection('', 'render', 'x');
        t.recordSection(null, 'render', 'x');
        t.recordIssue('', {});
        t.recordIssue(null, {});

        const snap = t.snapshot();
        expect(snap.sections).toHaveLength(0);
        expect(snap.issues).toHaveLength(0);
    });

    it('coerces non-object detail into { value }', () => {
        const t = createRenderTelemetry();
        t.recordIssue(ISSUE_KIND.STALE_DATA, 'more than 3 days');
        const snap = t.snapshot();
        expect(snap.issues[0].detail).toEqual({ value: 'more than 3 days' });
    });
});

describe('render-telemetry: attach/get/isTelemetryEnabled', () => {
    it('attaches non-enumerable telemetry (not visible in JSON)', () => {
        const t = createRenderTelemetry();
        const d = { foo: 'bar' };
        attachRenderTelemetry(d, t);
        expect(isTelemetryEnabled(d)).toBe(true);
        expect(getRenderTelemetry(d)).toBe(t);
        expect(JSON.parse(JSON.stringify(d))).toEqual({ foo: 'bar' });
    });

    it('is a no-op if telemetry already attached (idempotent)', () => {
        const t1 = createRenderTelemetry();
        const t2 = createRenderTelemetry();
        const d = {};
        attachRenderTelemetry(d, t1);
        attachRenderTelemetry(d, t2);
        expect(getRenderTelemetry(d)).toBe(t1);
    });

    it('tolerates non-object inputs', () => {
        expect(attachRenderTelemetry(null, createRenderTelemetry())).toBe(null);
        expect(getRenderTelemetry(undefined)).toBeNull();
        expect(isTelemetryEnabled(null)).toBe(false);
    });
});

describe('render-telemetry: shouldEnableDebug', () => {
    it('enables for admin role regardless of URL', () => {
        expect(shouldEnableDebug({ role: 'admin' })).toBe(true);
    });

    it('enables when ?debug=1 present', () => {
        expect(shouldEnableDebug({ url: 'https://example.com/my?debug=1' })).toBe(true);
    });

    it('does not enable for other debug values', () => {
        expect(shouldEnableDebug({ url: 'https://example.com/my?debug=0' })).toBe(false);
        expect(shouldEnableDebug({ url: 'https://example.com/my' })).toBe(false);
    });

    it('accepts a URL instance', () => {
        expect(shouldEnableDebug({ url: new URL('https://example.com/my?debug=1') })).toBe(true);
    });

    it('is safe against malformed URLs', () => {
        expect(shouldEnableDebug({ url: '::not-a-url::' })).toBe(false);
    });

    it('defaults to false with no context', () => {
        expect(shouldEnableDebug()).toBe(false);
        expect(shouldEnableDebug({})).toBe(false);
    });
});

describe('render-telemetry: enum integrity', () => {
    it('SECTION_REASON is frozen (no accidental mutation)', () => {
        expect(Object.isFrozen(SECTION_REASON)).toBe(true);
        expect(() => {
            SECTION_REASON.NEW_VALUE = 'x';
        }).toThrow();
    });

    it('ISSUE_KIND is frozen', () => {
        expect(Object.isFrozen(ISSUE_KIND)).toBe(true);
    });
});
