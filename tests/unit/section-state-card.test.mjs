/**
 * Phase B — Section state card components.
 *
 * Ensures the reason-driven empty card, tier-aware locked card, and
 * zero-width hidden marker behave as the sectionGate contract expects.
 */

import { describe, it, expect } from 'vitest';
import {
    renderEmptyCard,
    renderLockedCard,
    renderHiddenMarker,
    SECTION_TIER_MAP,
} from '../../src/visualization/cockpit/components/section-state-card.mjs';

describe('renderEmptyCard', () => {
    it('surfaces a "connect GSC" CTA for gsc-not-connected reason', () => {
        const html = renderEmptyCard('pulseKPIs', 'gsc-not-connected');
        expect(html).toContain('section-empty-state');
        expect(html).toContain('data-section="pulseKPIs"');
        expect(html).toContain('data-reason="gsc-not-connected"');
        expect(html).toContain('Connect Google Search Console');
        expect(html).toContain('empty-cta');
        expect(html).toContain('href="/my"');
    });

    it('surfaces a refresh CTA for enrichment-idle reason', () => {
        const html = renderEmptyCard('exploreKeywordOpportunityMap', 'enrichment-idle');
        expect(html).toContain('Analysis in progress');
        expect(html).toContain('Refresh now');
    });

    it('omits the CTA for enrichment-failed (no user action required)', () => {
        const html = renderEmptyCard('exploreIndexing', 'enrichment-failed');
        expect(html).toContain('temporarily unavailable');
        expect(html).not.toContain('empty-cta');
    });

    it('falls back to generic copy for unknown reason', () => {
        const html = renderEmptyCard('someSection', 'totally-unknown');
        expect(html).toContain('Nothing to show yet');
    });

    it('honors opts.emptyHtml override', () => {
        const html = renderEmptyCard('someSection', 'data-missing', {
            emptyHtml: '<div>custom</div>',
        });
        expect(html).toBe('<div>custom</div>');
    });

    it('escapes section name and reason to prevent injection', () => {
        const html = renderEmptyCard('<script>x</script>', '<bad>', {});
        expect(html).not.toContain('<script>x</script>');
        expect(html).toContain('&lt;script&gt;');
    });
});

describe('renderLockedCard', () => {
    it('renders tier-aware upgrade CTA for known premium section', () => {
        const html = renderLockedCard('aiForecasts', 'plan-locked');
        expect(html).toContain('section-locked-state');
        expect(html).toContain('🔒');
        expect(html).toContain('AI Forecasting');
        expect(html).toContain('Pro');
        expect(html).toContain('Upgrade to Pro');
        expect(html).toContain('href="/my/billing"');
    });

    it('falls back to generic label for unknown sections', () => {
        const html = renderLockedCard('someCustomSection', 'plan-locked');
        expect(html).toContain('This feature');
        expect(html).toContain('paid');
    });

    it('uses opts.lockedText override when provided', () => {
        const html = renderLockedCard('aiForecasts', 'plan-locked', {
            lockedText: 'Custom locked message.',
        });
        expect(html).toContain('Custom locked message.');
    });

    it('covers every premium section in SECTION_TIER_MAP', () => {
        const names = Object.keys(SECTION_TIER_MAP);
        expect(names).toContain('aiForecasts');
        expect(names).toContain('aiContentDepth');
        for (const name of names) {
            const html = renderLockedCard(name, 'plan-locked');
            expect(html).toContain(SECTION_TIER_MAP[name].label);
            expect(html).toContain(SECTION_TIER_MAP[name].tier);
        }
    });
});

describe('renderHiddenMarker', () => {
    it('returns a zero-width HTML comment carrying section and reason', () => {
        expect(renderHiddenMarker('adminDiagnostics', 'admin-only')).toBe(
            '<!-- section:adminDiagnostics hidden:admin-only -->'
        );
    });

    it('strips HTML comment terminators from payload to prevent injection', () => {
        const html = renderHiddenMarker('x--y', 'reason--with--dashes');
        // Extract the inner payload (between "<!-- " and " -->") and assert
        // no `--` sequences leaked through that could prematurely close the
        // comment in a streamed response.
        const payload = html.replace(/^<!--\s/, '').replace(/\s-->$/, '');
        expect(payload).not.toContain('--');
        expect(html.startsWith('<!--')).toBe(true);
        expect(html.endsWith('-->')).toBe(true);
    });

    it('defaults missing reason to unknown', () => {
        expect(renderHiddenMarker('x', undefined)).toBe('<!-- section:x hidden:unknown -->');
    });
});
