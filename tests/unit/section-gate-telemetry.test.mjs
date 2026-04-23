/**
 * Phase A — sectionGate records telemetry when attached.
 *
 * Verifies that sectionGate:
 *  - records {name, state, reason} when telemetry attached
 *  - is a no-op for telemetry when telemetry NOT attached (zero cost)
 *  - reads reason from appState.sectionReasons when present
 *  - falls back to inferred reason when sectionReasons missing
 *  - stamps data-section and data-reason attributes on empty/locked cards
 *  - preserves existing 'no appState' backwards-compat behavior
 */

import { describe, it, expect } from 'vitest';
import { sectionGate } from '../../src/visualization/cockpit/utils/data-helpers.mjs';
import {
    createRenderTelemetry,
    attachRenderTelemetry,
    SECTION_REASON,
} from '../../src/visualization/cockpit/utils/render-telemetry.mjs';

function dataWithSection(state, reason) {
    const d = {
        appState: {
            sections: { testSection: state },
            ...(reason ? { sectionReasons: { testSection: reason } } : {}),
        },
    };
    return d;
}

describe('sectionGate: telemetry recording', () => {
    it('records render state with rendered reason when content is shown', () => {
        const t = createRenderTelemetry();
        const d = dataWithSection('render', SECTION_REASON.RENDERED);
        attachRenderTelemetry(d, t);

        const html = sectionGate('testSection', d, () => '<div>ok</div>');
        expect(html).toBe('<div>ok</div>');

        const snap = t.snapshot();
        expect(snap.sections).toHaveLength(1);
        expect(snap.sections[0]).toMatchObject({
            name: 'testSection',
            state: 'render',
            reason: SECTION_REASON.RENDERED,
        });
    });

    it('records empty state with provided reason code', () => {
        const t = createRenderTelemetry();
        const d = dataWithSection('empty', SECTION_REASON.ENRICHMENT_IDLE);
        attachRenderTelemetry(d, t);

        const html = sectionGate('testSection', d, () => '<div>never</div>');
        expect(html).toContain('data-section="testSection"');
        expect(html).toContain(`data-reason="${SECTION_REASON.ENRICHMENT_IDLE}"`);

        expect(t.snapshot().sections[0].reason).toBe(SECTION_REASON.ENRICHMENT_IDLE);
    });

    it('records locked state with plan-locked reason and stamps data attrs', () => {
        const t = createRenderTelemetry();
        const d = dataWithSection('locked', SECTION_REASON.PLAN_LOCKED);
        attachRenderTelemetry(d, t);

        const html = sectionGate('testSection', d, () => '');
        expect(html).toContain('section-locked-state');
        expect(html).toContain('data-section="testSection"');
        expect(html).toContain(`data-reason="${SECTION_REASON.PLAN_LOCKED}"`);

        expect(t.snapshot().sections[0].state).toBe('locked');
    });

    it('records hidden state with admin-only reason and emits zero-width marker', () => {
        const t = createRenderTelemetry();
        const d = dataWithSection('hidden', SECTION_REASON.ADMIN_ONLY);
        attachRenderTelemetry(d, t);

        const html = sectionGate('testSection', d, () => '');
        // Phase B: hidden sections emit an HTML comment carrying the reason
        // so telemetry/devtools can still observe what was suppressed. Zero
        // visible pixels, zero layout cost.
        expect(html).toBe('<!-- section:testSection hidden:admin-only -->');
        expect(t.snapshot().sections[0]).toMatchObject({
            name: 'testSection',
            state: 'hidden',
            reason: SECTION_REASON.ADMIN_ONLY,
        });
    });

    it('falls back to inferred reason when appState.sectionReasons missing', () => {
        const t = createRenderTelemetry();
        const d = { appState: { sections: { testSection: 'empty' } } };
        attachRenderTelemetry(d, t);

        sectionGate('testSection', d, () => '');

        expect(t.snapshot().sections[0].reason).toBe(SECTION_REASON.DATA_MISSING);
    });

    it('records no-app-state reason when appState absent (backwards compat)', () => {
        const t = createRenderTelemetry();
        const d = {};
        attachRenderTelemetry(d, t);

        const html = sectionGate('testSection', d, () => '<div>legacy</div>');
        expect(html).toBe('<div>legacy</div>');
        expect(t.snapshot().sections[0].reason).toBe(SECTION_REASON.NO_APP_STATE);
    });

    it('is a no-op for telemetry when not attached (zero cost)', () => {
        const d = dataWithSection('render', SECTION_REASON.RENDERED);
        // No attach
        const html = sectionGate('testSection', d, () => '<div>ok</div>');
        expect(html).toBe('<div>ok</div>');
        // No throw, no-op — nothing to assert beyond "did not crash"
    });
});
