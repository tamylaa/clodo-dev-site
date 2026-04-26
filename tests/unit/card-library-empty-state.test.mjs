/**
 * card-library.mjs — buildEmptyStateCard behavioural tests
 *
 * Covers the two rendering paths added/modified:
 *   1. ctaAction provided → renders a <button> with delegated action attrs
 *   2. ctaAction null/falsy → renders <span class="empty-state-auto-badge">
 *      instead of a button (no user action implied)
 *   3. hookText override — auto-badge sections show "Updating automatically"
 *      in the ec-hook slot, not "Setup required"
 *   4. Custom hookText param overrides both defaults
 */

import { describe, it, expect } from 'vitest';
import { buildEmptyStateCard } from '../../src/visualization/cockpit/components/card-library.mjs';

const BASE_CONFIG = {
    icon: '🧪',
    heading: 'Test Section Heading',
    body: 'Some explanation of why data is not here yet.',
    sectionTitle: 'Test Section',
    sectionIcon: '🧪',
};

// ═══════════════════════════════════════════════════════════════════
// 1. Button path (ctaAction provided)
// ═══════════════════════════════════════════════════════════════════

describe('buildEmptyStateCard — button CTA path (ctaAction provided)', () => {
    it('renders a <button> when ctaAction is a non-empty string', () => {
        const html = buildEmptyStateCard({
            ...BASE_CONFIG,
            ctaText: 'Do the thing →',
            ctaAction: 'triggerSomething()',
        });

        expect(html).toContain('<button class="empty-state-cta"');
        expect(html).toContain('data-action="callFn"');
        expect(html).toContain('data-fn="triggerSomething"');
        expect(html).toContain('Do the thing →');
    });

    it('does NOT render an auto-badge span when ctaAction is provided', () => {
        const html = buildEmptyStateCard({
            ...BASE_CONFIG,
            ctaText: 'Scan Now →',
            ctaAction: 'startScan()',
        });

        expect(html).not.toContain('empty-state-auto-badge');
    });

    it('shows "Setup required" in ec-hook when ctaAction is provided and hookText not set', () => {
        const html = buildEmptyStateCard({
            ...BASE_CONFIG,
            ctaText: 'Connect →',
            ctaAction: 'openSettings()',
        });

        expect(html).toContain('Setup required');
        expect(html).not.toContain('Updating automatically');
    });
});

// ═══════════════════════════════════════════════════════════════════
// 2. Auto-badge path (ctaAction null / falsy)
// ═══════════════════════════════════════════════════════════════════

describe('buildEmptyStateCard — auto-badge path (ctaAction null)', () => {
    it('renders a <span class="empty-state-auto-badge"> when ctaAction is null', () => {
        const html = buildEmptyStateCard({
            ...BASE_CONFIG,
            ctaText: 'First report arriving within 24 hours',
            ctaAction: null,
        });

        expect(html).toContain('<span class="empty-state-auto-badge">');
        expect(html).toContain('⟳');
        expect(html).toContain('First report arriving within 24 hours');
    });

    it('does NOT render a <button> when ctaAction is null', () => {
        const html = buildEmptyStateCard({
            ...BASE_CONFIG,
            ctaText: 'Updating',
            ctaAction: null,
        });

        expect(html).not.toContain('<button');
        expect(html).not.toContain('onclick=');
    });

    it('renders a <span class="empty-state-auto-badge"> when ctaAction is undefined', () => {
        const html = buildEmptyStateCard({
            ...BASE_CONFIG,
            ctaText: 'Auto-updating',
            // ctaAction intentionally absent
        });

        expect(html).toContain('<span class="empty-state-auto-badge">');
        expect(html).not.toContain('<button');
    });

    it('falls back to "Updates automatically" text when ctaText is also omitted', () => {
        const html = buildEmptyStateCard({
            ...BASE_CONFIG,
            ctaAction: null,
        });

        expect(html).toContain('Updates automatically');
        expect(html).toContain('<span class="empty-state-auto-badge">');
    });

    it('shows "Updating automatically" in ec-hook when ctaAction is null', () => {
        const html = buildEmptyStateCard({
            ...BASE_CONFIG,
            ctaAction: null,
        });

        expect(html).toContain('Updating automatically');
        expect(html).not.toContain('Setup required');
    });
});

// ═══════════════════════════════════════════════════════════════════
// 3. hookText override
// ═══════════════════════════════════════════════════════════════════

describe('buildEmptyStateCard — hookText override', () => {
    it('uses custom hookText over the default "Setup required" for button CTAs', () => {
        const html = buildEmptyStateCard({
            ...BASE_CONFIG,
            ctaText: 'Do it →',
            ctaAction: 'act()',
            hookText: 'Custom status label',
        });

        expect(html).toContain('Custom status label');
        expect(html).not.toContain('Setup required');
    });

    it('uses custom hookText over the default "Updating automatically" for auto-badge', () => {
        const html = buildEmptyStateCard({
            ...BASE_CONFIG,
            ctaAction: null,
            hookText: 'Arrives overnight',
        });

        expect(html).toContain('Arrives overnight');
        expect(html).not.toContain('Updating automatically');
    });
});

// ═══════════════════════════════════════════════════════════════════
// 4. Structural output — always present regardless of CTA type
// ═══════════════════════════════════════════════════════════════════

describe('buildEmptyStateCard — structural output', () => {
    it('always renders the heading and body text', () => {
        for (const ctaAction of [null, 'doSomething()']) {
            const html = buildEmptyStateCard({
                ...BASE_CONFIG,
                ctaText: 'x',
                ctaAction,
            });
            expect(html).toContain('Test Section Heading');
            expect(html).toContain('Some explanation of why data is not here yet.');
        }
    });

    it('always renders the icon', () => {
        const html = buildEmptyStateCard({ ...BASE_CONFIG, ctaAction: null });
        // icon appears in ec-icon and empty-state-icon slots
        expect(html.match(/🧪/g)?.length).toBeGreaterThanOrEqual(2);
    });

    it('always wraps output in a <details class="explore-card"> element', () => {
        const html = buildEmptyStateCard({ ...BASE_CONFIG, ctaAction: null });
        expect(html).toContain('<details class="explore-card"');
        expect(html).toContain('</details>');
    });
});
