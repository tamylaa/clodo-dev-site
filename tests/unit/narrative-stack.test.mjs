/**
 * narrative-stack.test.mjs
 *
 * Phase D1: Verifies the consolidated narrative card contract:
 *   - Always-visible summary renders headline + severity pill.
 *   - Site-health and streak pills are conditional (hidden when data missing).
 *   - Collapsible body is hidden by default and exposed via aria-expanded.
 *   - `defaultExpanded: true` flips both the attribute and visibility.
 *   - Nested components (pulse-lede, site-health-card, streak-counter)
 *     render verbatim inside the body so existing tooltip/drill-down JS
 *     keeps working.
 */

import { describe, it, expect } from 'vitest';
import { renderNarrativeStack } from '../../src/visualization/cockpit/components/narrative-stack.mjs';

const baseArgs = () => ({
    diagnosis: {
        severity: 'needs_attention',
        headlineText: 'Clicks down 12% vs last week',
        diagnosisText: 'Primary driver: 3 top keywords slipped from page 1.',
    },
    timeContext: { period: '7d', label: 'Last 7 days' },
    meta: { gscEndDate: '2026-04-20' },
    periodKPIs: { clicks: 120, impressions: 5000, ctr: 0.024, position: 8.4 },
    sessionState: null,
    siteHealth: {
        score: 72,
        color: 'amber',
        statusLine: 'Load performance could be improved',
        subscales: { cwv: 60, tech: 85, server: 80 },
        dominantDrag: 'cwv',
    },
    ranked: [],
    streakState: { current: 3, longest: 5, freezeAvailable: true },
    weekState: { completed: 1, total: 3 },
});

describe('renderNarrativeStack', () => {
    it('renders the consolidated section with severity data attribute', () => {
        const html = renderNarrativeStack(baseArgs());
        expect(html).toContain('class="narrative-stack"');
        expect(html).toContain('data-severity="needs_attention"');
        expect(html).toContain('id="narrative-stack-headline"');
        expect(html).toContain('Clicks down 12% vs last week');
    });

    it('expands the body by default and exposes aria state', () => {
        const html = renderNarrativeStack(baseArgs());
        // Default is now expanded so diagnosis context is immediately visible.
        expect(html).toContain('data-expanded="true"');
        expect(html).toContain('aria-expanded="true"');
        // Body container present and NOT hidden
        expect(html).toContain('id="narrative-stack-body"');
        expect(html).not.toMatch(/id="narrative-stack-body"[\s\S]*?\shidden(\s|>)/);
        // Toggle label should say "Hide details" when expanded
        expect(html).toContain('Hide details');
    });

    it('honors defaultExpanded=false by adding the hidden attribute', () => {
        const html = renderNarrativeStack({ ...baseArgs(), defaultExpanded: false });
        expect(html).toContain('data-expanded="false"');
        expect(html).toContain('aria-expanded="false"');
        // Body container present but hidden
        expect(html).toContain('id="narrative-stack-body"');
        expect(html).toMatch(/id="narrative-stack-body"[\s\S]*?hidden/);
        // Toggle label should say "Show details" when collapsed
        expect(html).toContain('Show details');
    });

    it('renders severity + health + streak pills when data present', () => {
        const html = renderNarrativeStack(baseArgs());
        expect(html).toContain('ns-severity-needs_attention');
        expect(html).toContain('ns-health-amber');
        expect(html).toContain('ns-streak');
        expect(html).toContain('>72<'); // health score
        expect(html).toContain('>3<'); // streak weeks
    });

    it('hides the site-health pill when siteHealth is null', () => {
        const html = renderNarrativeStack({ ...baseArgs(), siteHealth: null });
        expect(html).not.toContain('ns-health-amber');
        expect(html).not.toContain('ns-health-green');
        expect(html).not.toContain('ns-health-red');
    });

    it('hides the streak pill when user has no active streak', () => {
        const html = renderNarrativeStack({
            ...baseArgs(),
            streakState: { current: 0, longest: 0, freezeAvailable: false },
        });
        expect(html).not.toContain('class="ns-streak"');
    });

    it('falls back to a neutral summary when diagnosis is absent', () => {
        const html = renderNarrativeStack({ ...baseArgs(), diagnosis: null });
        expect(html).toContain('Gathering data');
        expect(html).toContain('data-severity="on_track"');
    });

    it('renders richer snippet-gap context in the visible summary row', () => {
        const html = renderNarrativeStack({
            ...baseArgs(),
            diagnosis: {
                templateId: 'impression-click-gap',
                severity: 'watch_this',
                headlineText: 'Impressions grew 25% but clicks did not follow',
                diagnosisText: 'Generic fallback text that should not be used for the top summary.',
                estimatedFixTime: '20 minutes',
            },
            timeContext: { period: '28d', label: 'last 28 days' },
            periodKPIs: { clicks: 125, impressions: 5400, ctr: 2.3, position: 8.4 },
        });

        expect(html).toContain('This last 28 days, 125 people chose your site out of 5,400 search appearances');
        expect(html).toContain('2.3% click-through rate');
        expect(html).toContain('snippet gap');
        expect(html).toContain('20 minutes');
    });

    it('embeds the nested pulse-lede output inside the body', () => {
        const html = renderNarrativeStack(baseArgs());
        expect(html).toContain('pulse-lede');
        expect(html).toContain('ns-body-lede');
    });

    it('embeds the nested site-health card inside the body when provided', () => {
        const html = renderNarrativeStack(baseArgs());
        expect(html).toContain('site-health-card');
        expect(html).toContain('ns-body-health');
    });

    it('wires the toggle button to delegated toggleNarrativeStack helper', () => {
        const html = renderNarrativeStack(baseArgs());
        expect(html).toContain('class="ns-toggle"');
        expect(html).toContain('data-action="callFnWithEl"');
        expect(html).toContain('data-fn="toggleNarrativeStack"');
        expect(html).toContain('aria-controls="narrative-stack-body"');
    });
});
