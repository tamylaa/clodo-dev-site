/**
 * Phase A — Debug overlay component.
 *
 * Verifies:
 *  - Empty string when debug not enabled (no url, no role)
 *  - Empty string when debug enabled but no telemetry attached
 *  - Renders overlay with sections table + counts when telemetry attached
 *  - Escapes user-influenced fields (section name, reason)
 *  - Issues list rendered when present; fallback "no issues" copy otherwise
 *  - `force: true` bypasses gating
 */

import { describe, it, expect } from 'vitest';
import { buildDebugOverlay } from '../../src/visualization/cockpit/components/debug-overlay.mjs';
import {
    createRenderTelemetry,
    attachRenderTelemetry,
    SECTION_REASON,
    ISSUE_KIND,
} from '../../src/visualization/cockpit/utils/render-telemetry.mjs';

describe('buildDebugOverlay', () => {
    it('returns empty string when debug gating is off and no force', () => {
        const d = {};
        expect(buildDebugOverlay(d, {})).toBe('');
    });

    it('returns empty string when debug enabled but no telemetry attached', () => {
        const d = {};
        expect(buildDebugOverlay(d, { role: 'admin' })).toBe('');
    });

    it('renders overlay with admin role gating', () => {
        const t = createRenderTelemetry();
        t.recordSection('pulse', 'render', SECTION_REASON.RENDERED);
        const d = {};
        attachRenderTelemetry(d, t);

        const html = buildDebugOverlay(d, { role: 'admin' });
        expect(html).toContain('render-diagnostics-overlay');
        expect(html).toContain('Render Diagnostics');
        expect(html).toContain('pulse');
        expect(html).toContain(SECTION_REASON.RENDERED);
    });

    it('renders overlay with ?debug=1 query gating', () => {
        const t = createRenderTelemetry();
        t.recordSection('explore', 'empty', SECTION_REASON.DATA_MISSING);
        const d = {};
        attachRenderTelemetry(d, t);

        const html = buildDebugOverlay(d, { url: 'https://x/my?debug=1' });
        expect(html).toContain('explore');
        expect(html).toContain('empty');
        expect(html).toContain(SECTION_REASON.DATA_MISSING);
    });

    it('shows correct section counts', () => {
        const t = createRenderTelemetry();
        t.recordSection('a', 'render', SECTION_REASON.RENDERED);
        t.recordSection('b', 'render', SECTION_REASON.RENDERED);
        t.recordSection('c', 'empty', SECTION_REASON.DATA_MISSING);
        t.recordSection('d', 'locked', SECTION_REASON.PLAN_LOCKED);
        t.recordSection('e', 'hidden', SECTION_REASON.ADMIN_ONLY);
        const d = {};
        attachRenderTelemetry(d, t);

        const html = buildDebugOverlay(d, { force: true });
        expect(html).toMatch(/>\s*2\s*<\/strong>\s*Rendered/);
        expect(html).toMatch(/>\s*1\s*<\/strong>\s*Empty/);
        expect(html).toMatch(/>\s*1\s*<\/strong>\s*Locked/);
        expect(html).toMatch(/>\s*1\s*<\/strong>\s*Hidden/);
    });

    it('renders issues list when issues present', () => {
        const t = createRenderTelemetry();
        t.recordIssue(ISSUE_KIND.EXTRACTOR_SKIPPED, { source: 'bing' });
        const d = {};
        attachRenderTelemetry(d, t);

        const html = buildDebugOverlay(d, { force: true });
        expect(html).toContain(ISSUE_KIND.EXTRACTOR_SKIPPED);
        expect(html).toContain('bing');
    });

    it('renders "no issues" fallback copy when issues empty', () => {
        const t = createRenderTelemetry();
        t.recordSection('pulse', 'render', SECTION_REASON.RENDERED);
        const d = {};
        attachRenderTelemetry(d, t);

        const html = buildDebugOverlay(d, { force: true });
        expect(html).toContain('No issues recorded');
    });

    it('renders "no sections" fallback copy when sections empty', () => {
        const t = createRenderTelemetry();
        const d = {};
        attachRenderTelemetry(d, t);

        const html = buildDebugOverlay(d, { force: true });
        expect(html).toContain('No sections recorded');
    });

    it('escapes user-influenced fields (XSS guard)', () => {
        const t = createRenderTelemetry();
        t.recordSection('<script>evil</script>', 'render', SECTION_REASON.RENDERED);
        const d = {};
        attachRenderTelemetry(d, t);

        const html = buildDebugOverlay(d, { force: true });
        expect(html).not.toContain('<script>evil');
        expect(html).toContain('&lt;script&gt;evil');
    });

    it('force: true bypasses gating', () => {
        const t = createRenderTelemetry();
        t.recordSection('pulse', 'render', SECTION_REASON.RENDERED);
        const d = {};
        attachRenderTelemetry(d, t);

        const html = buildDebugOverlay(d, { force: true });
        expect(html).toContain('render-diagnostics-overlay');
    });
});
