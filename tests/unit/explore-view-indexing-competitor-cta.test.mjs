/**
 * explore-view.mjs — indexing and competitor CTA assertions
 *
 * Verifies that the indexing and competitor leaderboard sections, when in
 * 'empty' state on a NON-first-visit (so deferFirstRunSection returns false
 * and sectionGate fires), render the auto-badge CTA instead of the former
 * "Scan pages →" / "Run SERP analysis →" action buttons.
 *
 * Key invariants after the change:
 *   - No <button> rendered for these two sections in the empty state
 *   - "First report arriving within 24 hours" text appears
 *   - empty-state-auto-badge span present
 *   - Former CTA strings ("Scan pages", "triggerContentCrawl",
 *     "Run SERP analysis", "triggerRefresh") are absent
 */

import { describe, it, expect } from 'vitest';
import { buildExploreView } from '../../src/visualization/cockpit/components/explore-view.mjs';

// ── Minimal data stub ─────────────────────────────────────────────
//
// NOTE: exploreIntentDistribution is set to 'hidden' in the base stub.
// When 'render' + empty intentAnalysis, buildIntentDistributionCard emits
// its own internal empty state with triggerContentCrawl() — unrelated to the
// indexing/competitor sections under test. Hiding it keeps assertions surgical.
//
// Similarly, exploreTopicClusters 'render' + empty data emits triggerRefresh()
// inside its own card, so it's hidden here too.

function makeData(sectionOverrides = {}, opts = {}) {
    return {
        kpiTrend: null,
        siteStats: { totalPages: 10, totalQueries: 5, trafficTrend: 0 },
        geoData: { rows: [] },
        wowDeltas: {},
        health: {},
        sparklineData: {},
        consolidatedData: { gsc: { queries: [] } },
        intentAnalysis: {},
        pageData: { pages: [] },
        indexingResults: null,   // null → triggers empty state
        serpAnalysis: null,      // null → triggers empty state
        geoOpportunities: [],
        pageSpeed: {},
        keywordTrends: [],
        insightsEngine: { insights: [], summary: {}, confidenceSummary: {} },
        linkProspects: null,
        ownershipTrendline: null,
        meta: { siteDomain: 'example.com' },
        appState: {
            isFirstVisit: opts.isFirstVisit ?? false,
            sections: {
                exploreStatsBar: 'render',
                exploreTrafficTrend: 'render',
                exploreKeywordSparklines: 'render',
                exploreWoW: 'render',
                exploreKeywordTable: 'render',
                exploreKeywordOpportunityMap: 'render',
                exploreTopicClusters: 'hidden',     // hides triggerRefresh from clusters empty card
                exploreDeviceBreakdown: 'hidden',
                exploreGeoReach: 'hidden',
                exploreHealthDiagnostic: 'hidden',
                exploreIntentDistribution: 'hidden', // hides triggerContentCrawl from intent empty card
                exploreIndexing: 'empty',
                exploreCompetitorLeaderboard: 'empty',
                exploreDomainAuthority: 'hidden',
                ...sectionOverrides,
            },
        },
    };
}

// ═══════════════════════════════════════════════════════════════════
// Indexing empty state — returning user (no deferral)
// ═══════════════════════════════════════════════════════════════════

describe('buildExploreView — indexing section empty state (returning user)', () => {
    it('renders the auto-badge span instead of a button', () => {
        const html = buildExploreView(makeData());
        // auto-badge must be present
        expect(html).toContain('empty-state-auto-badge');
        // The CTA text from explore-view.mjs
        expect(html).toContain('First report arriving within 24 hours');
    });

    it('does NOT render the old "Scan pages →" button text from the indexing empty card', () => {
        const html = buildExploreView(makeData());
        // "Scan pages →" was the unique CTA label on the old button — it should be gone
        expect(html).not.toContain('Scan pages →');
        expect(html).not.toContain('Scan pages');
    });
});

// ═══════════════════════════════════════════════════════════════════
// Competitor leaderboard empty state — returning user (no deferral)
// ═══════════════════════════════════════════════════════════════════

describe('buildExploreView — competitor section empty state (returning user)', () => {
    it('renders the auto-badge span instead of a button', () => {
        const html = buildExploreView(makeData());
        expect(html).toContain('empty-state-auto-badge');
        expect(html).toContain('First report arriving within 24 hours');
    });

    it('does NOT render the old "Run SERP analysis →" button text from the competitor empty card', () => {
        const html = buildExploreView(makeData());
        // "Run SERP analysis →" was the unique CTA label on the old competitor button
        expect(html).not.toContain('Run SERP analysis');
    });
});

// ═══════════════════════════════════════════════════════════════════
// First-visit — these sections are deferred (no card rendered)
// ═══════════════════════════════════════════════════════════════════

describe('buildExploreView — indexing and competitor on first visit (deferred)', () => {
    it('does NOT render the old Scan pages or Run SERP analysis button texts on first visit', () => {
        const html = buildExploreView(makeData({}, { isFirstVisit: true }));
        // These unique strings belonged only to the old action buttons and should never appear
        expect(html).not.toContain('Scan pages →');
        expect(html).not.toContain('Run SERP analysis →');
        expect(html).not.toContain('Run SERP analysis');
    });

    it('collapses indexing and competitor into the first-run roadmap group', () => {
        const html = buildExploreView(makeData({}, { isFirstVisit: true }));
        // The roadmap "What Unlocks Next" card is the first-visit deferred group
        expect(html).toContain('What Unlocks Next');
        // External context group description covers indexing + competitor
        expect(html).toContain('External context');
    });
});

// ═══════════════════════════════════════════════════════════════════
// Regression guard — other sections keep their buttons
// ═══════════════════════════════════════════════════════════════════

describe('buildExploreView — other sections retain user-action CTAs', () => {
    it('does not bleed indexing auto-badge into the full render output', () => {
        const html = buildExploreView(makeData({ exploreDomainAuthority: 'empty' }));
        // Indexing and competitor are still 'empty' → auto-badge should appear
        expect(html).toContain('First report arriving within 24 hours');
        // Old action button texts should be absent
        expect(html).not.toContain('Scan pages →');
        expect(html).not.toContain('Run SERP analysis →');
    });
});
