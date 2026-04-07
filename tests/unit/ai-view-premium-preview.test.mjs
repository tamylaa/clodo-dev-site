/**
 * ai-view.mjs — premium section preview cards (empty state)
 *
 * Verifies that when appState.sections marks the four premium AI sections
 * as 'empty' (which happens for free-tier users on first visit — the
 * premiumSection() helper in factory.mjs passes 'empty' not 'locked' for
 * isFirstVisit === true), buildAIView renders feature preview cards
 * instead of a generic "No data available" placeholder.
 *
 * Sections under test:
 *   - aiContentRewrites  → "AI rewrites titles and descriptions to win more clicks"
 *   - aiSchemaGenerator  → "Auto-generate schema that earns rich results"
 *   - aiContentDepth     → "See exactly where your content falls short…"
 *   - aiForecasts        → "Know next week's traffic before it happens"
 *
 * Each preview card must contain:
 *   - ai-preview-section wrapper
 *   - ai-feature-preview card
 *   - A specific preview heading (value proposition)
 *   - ai-preview-bullets list
 *   - Upgrade CTA link to /my/billing
 *
 * The old generic placeholder ("📭") must NOT appear for these sections.
 */

import { describe, it, expect } from 'vitest';
import { buildAIView } from '../../src/visualization/cockpit/components/ai-view.mjs';

// ── Minimal data stub ─────────────────────────────────────────────
// aiEngineStatus.available = false → skips the full AI rendering path and
// falls back to the simplified "offline" layout.
// To exercise sectionGate for the premium subsections, we need
// aiEngineStatus.available = true so the main layout is rendered.

function makeAIData(sectionOverrides = {}) {
    return {
        aiEngineStatus: {
            available: true,
            showUpgradePrompt: false,
            capabilities: [],
        },
        contentRewrites: null,
        aiForecasts: null,
        aiSummary: null,
        kpis: { impressions: 1000, clicks: 50, ctr: 0.05, position: 15 },
        siteStats: { cfVisitors: 500, trafficTrend: 'stable' },
        ranked: [],
        contentInsights: null,
        contentAudit: null,
        appState: {
            isFirstVisit: true,
            sections: {
                aiContentRewrites: 'empty',
                aiForecasts: 'empty',
                aiSchemaGenerator: 'empty',
                aiContentDepth: 'empty',
                ...sectionOverrides,
            },
        },
    };
}

// ═══════════════════════════════════════════════════════════════════
// aiContentRewrites
// ═══════════════════════════════════════════════════════════════════

describe('buildAIView — aiContentRewrites empty state preview card', () => {
    it('renders the ai-preview-section wrapper', () => {
        const html = buildAIView(makeAIData());
        expect(html).toContain('ai-preview-section');
    });

    it('renders the rewrite feature preview heading', () => {
        const html = buildAIView(makeAIData());
        expect(html).toContain('AI rewrites titles and descriptions to win more clicks');
    });

    it('renders upgrade CTA linking to /my/billing for rewrites', () => {
        const html = buildAIView(makeAIData());
        expect(html).toContain('href="/my/billing"');
        expect(html).toContain('Unlock Content Rewrites');
    });

    it('renders ai-preview-bullets for rewrites', () => {
        const html = buildAIView(makeAIData());
        expect(html).toContain('ai-preview-bullets');
    });

    it('does NOT show the generic 📭 placeholder for rewrites', () => {
        const html = buildAIView(makeAIData());
        // The generic sectionGate empty fallback — should not appear for premium sections
        expect(html).not.toContain('No data available yet. Connect a data source or run analysis.');
    });
});

// ═══════════════════════════════════════════════════════════════════
// aiSchemaGenerator
// ═══════════════════════════════════════════════════════════════════

describe('buildAIView — aiSchemaGenerator empty state preview card', () => {
    it('renders the schema preview heading', () => {
        const html = buildAIView(makeAIData());
        expect(html).toContain('Auto-generate schema that earns rich results');
    });

    it('renders upgrade CTA for schema generator', () => {
        const html = buildAIView(makeAIData());
        expect(html).toContain('Unlock Schema Generator');
    });

    it('renders the 🧾 icon in the schema preview', () => {
        const html = buildAIView(makeAIData());
        expect(html).toContain('🧾');
    });
});

// ═══════════════════════════════════════════════════════════════════
// aiContentDepth
// ═══════════════════════════════════════════════════════════════════

describe('buildAIView — aiContentDepth empty state preview card', () => {
    it('renders the content depth preview heading', () => {
        const html = buildAIView(makeAIData());
        expect(html).toContain('See exactly where your content falls short');
    });

    it('renders upgrade CTA for content depth', () => {
        const html = buildAIView(makeAIData());
        expect(html).toContain('Unlock Content Depth');
    });

    it('renders the 📊 icon in the content depth preview', () => {
        const html = buildAIView(makeAIData());
        expect(html).toContain('📊');
    });
});

// ═══════════════════════════════════════════════════════════════════
// aiForecasts
// ═══════════════════════════════════════════════════════════════════

describe('buildAIView — aiForecasts empty state preview card', () => {
    it('renders the forecasts preview heading', () => {
        const html = buildAIView(makeAIData());
        expect(html).toContain("Know next week's traffic before it happens");
    });

    it('renders upgrade CTA for forecasts', () => {
        const html = buildAIView(makeAIData());
        expect(html).toContain('Unlock Forecasts');
    });

    it('renders the 📈 icon in the forecasts preview', () => {
        const html = buildAIView(makeAIData());
        expect(html).toContain('📈');
    });

    it('renders ai-preview-bullets for forecasts', () => {
        const html = buildAIView(makeAIData());
        // forecasts preview has 3 bullets — check at least one
        expect(html).toContain('7-day visitor predictions');
    });
});

// ═══════════════════════════════════════════════════════════════════
// Locked state — still shows lock UI when not first visit
// ═══════════════════════════════════════════════════════════════════

describe('buildAIView — locked state still renders locked card', () => {
    it('renders locked text for rewrites when state is locked', () => {
        const html = buildAIView(makeAIData({
            aiContentRewrites: 'locked',
            aiForecasts: 'locked',
            aiSchemaGenerator: 'locked',
            aiContentDepth: 'locked',
        }));
        expect(html).toContain('section-locked-state');
        expect(html).toContain('🔒');
    });

    it('does NOT show feature preview headings when state is locked', () => {
        const html = buildAIView(makeAIData({
            aiContentRewrites: 'locked',
        }));
        expect(html).not.toContain('AI rewrites titles and descriptions to win more clicks');
    });
});

// ═══════════════════════════════════════════════════════════════════
// All four preview cards present simultaneously
// ═══════════════════════════════════════════════════════════════════

describe('buildAIView — all four premium sections empty simultaneously', () => {
    it('contains all four ai-preview-section blocks in one render', () => {
        const html = buildAIView(makeAIData());
        const count = (html.match(/ai-preview-section/g) || []).length;
        // 4 sections × 1 wrapper each = at least 4 occurrences
        expect(count).toBeGreaterThanOrEqual(4);
    });

    it('contains all four /my/billing upgrade CTA links', () => {
        const html = buildAIView(makeAIData());
        const count = (html.match(/href="\/my\/billing"/g) || []).length;
        expect(count).toBeGreaterThanOrEqual(4);
    });
});
