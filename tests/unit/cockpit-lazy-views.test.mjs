import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * Cockpit Lazy Views — Unit Tests (P0-1 follow-up hardening)
 *
 * Covers:
 *   1. buildCockpitHTML — lazy flag OFF: explore and growth views are fully rendered
 *   2. buildCockpitHTML — lazy flag ON:  explore and growth views are replaced with placeholders
 *   3. Placeholder shape: correct id, data-lazy-view attr, aria attributes, label text
 *   4. streamCockpitHTML — lazy flag propagated to stream chunks
 *   5. extractCockpitViewInner helper (inline — tested via index-notification logic path)
 *   6. Chart / growth init resilience: placeholder does NOT contain chart init hooks
 */

let buildCockpitHTML
let streamCockpitHTML

beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()

    vi.doMock('../../src/visualization/cockpit/cockpit-styles.mjs', () => ({
        getCockpitCSS: vi.fn(() => '/* css */')
    }))
    vi.doMock('../../src/visualization/cockpit/cockpit-scripts.mjs', () => ({
        getCockpitJS: vi.fn(() => '/* js */')
    }))

    const mod = await import('../../src/visualization/cockpit/cockpit-html-refactored.mjs')
    buildCockpitHTML = mod.buildCockpitHTML
    streamCockpitHTML = mod.streamCockpitHTML
})

afterEach(() => {
    vi.restoreAllMocks()
})

// ── Fixture ─────────────────────────────────────────────────────────

function makeData(metaOverrides = {}) {
    return {
        health: { score: 72, grade: 'B', emoji: '🟡', breakdown: [], ringColor: 'var(--ring-ok)' },
        kpis: { clicks: 500, impressions: 10000, ctr: 5.0, position: 8, potential: 200, clicksDelta: 15, ctrDelta: 0.3, positionDelta: -1.2 },
        ranked: [],
        quickWins: [],
        progress: { total: 10, completed: 3, inProgress: 2, dismissed: 1, remaining: 4, pct: 30 },
        meta: {
            timestamp: '2026-01-15 09:00', gscEndDate: '2026-01-14', dateRange: 'Jan 1-14, 2026',
            sourceCount: 3, totalInsights: 10, siteDomain: 'example.com', siteUrl: 'https://example.com',
            dimensions: { queries: 200, pages: 30, countries: 12 },
            ...metaOverrides
        },
        allInsights: [],
        aiRecs: [],
        recStatusMap: new Map(),
        scatterData: { series: [] },
        sparklineData: { sparklines: [] },
        geoData: { rows: [] },
        siteStats: { totalPages: 30, totalQueries: 200, trafficTrend: 'increasing', topQueries: [], strikingDistance: [], highImpLowCtr: [] },
        keywordTrends: { total: 50, improving: 20, declining: 5, stable: 25 },
        verdict: { grade: 'B', summary: 'Good foundation' },
        findings: [],
        contentAudit: null,
        contentRewrites: null,
        aiEngineStatus: { available: true, connectionMethod: 'service-binding', userHasAccess: true },
        aiForecasts: null,
        aiSummary: 'Site has room for growth',
        impactData: null,
        kpiTrend: { days: [], hasData: false },
        actionEvents: [],
        geoOpportunities: [],
    }
}

// ── 1. Flag OFF: full views rendered ─────────────────────────────

describe('buildCockpitHTML — lazy flag OFF (default)', () => {
    it('renders the explore view section with full content when flag is absent', () => {
        const html = buildCockpitHTML(makeData())
        expect(html).toContain('id="view-explore"')
        // Placeholder marker must NOT be present when flag is off
        expect(html).not.toContain('data-lazy-view="explore"')
    })

    it('renders the growth view section with full content when flag is absent', () => {
        const html = buildCockpitHTML(makeData())
        expect(html).toContain('id="view-growth"')
        expect(html).not.toContain('data-lazy-view="growth"')
    })

    it('renders the explore view section with full content when flag is explicitly false', () => {
        const html = buildCockpitHTML(makeData({ cockpitLazyViewsEnabled: false }))
        expect(html).toContain('id="view-explore"')
        expect(html).not.toContain('data-lazy-view="explore"')
    })
})

// ── 2. Flag ON: placeholders replace heavy views ─────────────────

describe('buildCockpitHTML — lazy flag ON', () => {
    it('replaces explore view with a lazy placeholder when flag is enabled', () => {
        const html = buildCockpitHTML(makeData({ cockpitLazyViewsEnabled: true }))
        expect(html).toContain('id="view-explore"')
        expect(html).toContain('data-lazy-view="explore"')
    })

    it('replaces growth view with a lazy placeholder when flag is enabled', () => {
        const html = buildCockpitHTML(makeData({ cockpitLazyViewsEnabled: true }))
        expect(html).toContain('id="view-growth"')
        expect(html).toContain('data-lazy-view="growth"')
    })

    it('still renders pulse view fully when lazy flag is enabled', () => {
        const html = buildCockpitHTML(makeData({ cockpitLazyViewsEnabled: true }))
        expect(html).toContain('id="view-pulse"')
        expect(html).not.toContain('data-lazy-view="pulse"')
    })

    it('still renders action view fully when lazy flag is enabled', () => {
        const html = buildCockpitHTML(makeData({ cockpitLazyViewsEnabled: true }))
        expect(html).toContain('id="view-action"')
        expect(html).not.toContain('data-lazy-view="action"')
    })
})

// ── 3. Placeholder shape ─────────────────────────────────────────

describe('lazy placeholder attributes', () => {
    it('explore placeholder has correct aria-hidden and aria-busy attributes', () => {
        const html = buildCockpitHTML(makeData({ cockpitLazyViewsEnabled: true }))

        // Extract just the explore section opening tag region
        const exploreMatch = html.match(/<main[^>]*id="view-explore"[^>]*>[\s\S]*?<\/main>/)
        expect(exploreMatch).not.toBeNull()
        const section = exploreMatch[0]
        expect(section).toContain('aria-hidden="true"')
        expect(section).toContain('data-lazy-view="explore"')
        expect(section).toContain('aria-busy="true"')
        expect(section).toContain('aria-live="polite"')
    })

    it('growth placeholder has correct aria-hidden and aria-busy attributes', () => {
        const html = buildCockpitHTML(makeData({ cockpitLazyViewsEnabled: true }))
        const growthMatch = html.match(/<main[^>]*id="view-growth"[^>]*>[\s\S]*?<\/main>/)
        expect(growthMatch).not.toBeNull()
        const section = growthMatch[0]
        expect(section).toContain('aria-hidden="true"')
        expect(section).toContain('data-lazy-view="growth"')
        expect(section).toContain('aria-busy="true"')
    })

    it('explore placeholder label text is present for loading state', () => {
        const html = buildCockpitHTML(makeData({ cockpitLazyViewsEnabled: true }))
        expect(html).toContain('Explore view loading')
    })

    it('growth placeholder label text is present for loading state', () => {
        const html = buildCockpitHTML(makeData({ cockpitLazyViewsEnabled: true }))
        expect(html).toContain('Growth view loading')
    })

    it('explore placeholder does NOT contain explore chart init hooks when lazy', () => {
        const html = buildCockpitHTML(makeData({ cockpitLazyViewsEnabled: true }))
        const exploreMatch = html.match(/<main[^>]*id="view-explore"[^>]*>[\s\S]*?<\/main>/)
        const section = exploreMatch ? exploreMatch[0] : ''
        // The placeholder must not embed full explore-view content
        expect(section).not.toContain('explore-charts')
        expect(section).not.toContain('quadrant-map')
    })
})

// ── 4. streamCockpitHTML — lazy flag propagated ──────────────────

describe('streamCockpitHTML — lazy flag propagated to chunks', () => {
    // streamCockpitHTML returns a Response (ReadableStream body), not an async iterable.
    // Consume the full body text via response.text().

    it('stream with lazy flag OFF yields full explore chunk', async () => {
        const response = streamCockpitHTML(makeData())
        expect(response).toBeInstanceOf(Response)
        const html = await response.text()
        expect(html).toContain('id="view-explore"')
        expect(html).not.toContain('data-lazy-view="explore"')
    })

    it('stream with lazy flag ON yields placeholder explore chunk', async () => {
        const response = streamCockpitHTML(makeData({ cockpitLazyViewsEnabled: true }))
        const html = await response.text()
        expect(html).toContain('id="view-explore"')
        expect(html).toContain('data-lazy-view="explore"')
    })

    it('stream with lazy flag ON yields placeholder growth chunk', async () => {
        const response = streamCockpitHTML(makeData({ cockpitLazyViewsEnabled: true }))
        const html = await response.text()
        expect(html).toContain('data-lazy-view="growth"')
    })
})

// ── 5. extractCockpitViewInner — regex helper ────────────────────

describe('extractCockpitViewInner (inline helper logic)', () => {
    // We test the helper logic directly by replicating the regex
    // to avoid importing from the worker entry file.
    function extractInner(html, viewId) {
        const escapedId = String(viewId || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const pattern = new RegExp(
            `<(main|section)\\b[^>]*\\bid=["']${escapedId}["'][^>]*>([\\s\\S]*?)<\\/\\1>`,
            'i'
        )
        const match = pattern.exec(html || '')
        return match ? match[2] : null
    }

    it('extracts inner content from a main element by id', () => {
        const html = `<main id="view-explore" class="view">EXPLORE_INNER</main>`
        expect(extractInner(html, 'view-explore')).toContain('EXPLORE_INNER')
    })

    it('extracts inner content from a section element by id', () => {
        const html = `<section id="view-growth">GROWTH_INNER</section>`
        expect(extractInner(html, 'view-growth')).toContain('GROWTH_INNER')
    })

    it('returns null when no matching element is found', () => {
        const html = `<main id="view-pulse">PULSE</main>`
        expect(extractInner(html, 'view-explore')).toBeNull()
    })

    it('returns null for empty html input', () => {
        expect(extractInner('', 'view-explore')).toBeNull()
        expect(extractInner(null, 'view-explore')).toBeNull()
    })

    it('handles ids with hyphens correctly (no regex escape issues)', () => {
        const html = `<main id="view-explore-beta">BETA</main>`
        expect(extractInner(html, 'view-explore-beta')).toContain('BETA')
    })
})

// ── 6. First-activation chart init safety ───────────────────────

describe('first-activation chart/growth init safety', () => {
    it('full explore view is renderable from buildExploreView without throwing', async () => {
        const { buildExploreView } = await import(
            '../../src/visualization/cockpit/components/explore-view.mjs'
        )
        const minimalPayload = {
            keywordTrends: { total: 0, improving: 0, declining: 0, stable: 0 },
            intentAnalysis: null,
            siteStats: { totalPages: 0, totalQueries: 0, trafficTrend: null, topQueries: [], strikingDistance: [], highImpLowCtr: [] },
            pageData: null,
            indexingResults: null,
            serpAnalysis: null,
            geoOpportunities: [],
            pageSpeed: null,
            health: { score: 0, grade: 'C', breakdown: [] },
            kpiTrend: { days: [], hasData: false },
            wowDeltas: null,
            sparklineData: { sparklines: [] },
            consolidatedData: null,
            geoData: { rows: [] },
            meta: { siteDomain: 'example.com', dateRange: 'Jan 2026' },
        }
        expect(() => buildExploreView(minimalPayload)).not.toThrow()
        const html = buildExploreView(minimalPayload)
        expect(html).toContain('id="view-explore"')
    })

    it('full growth view is renderable from buildGrowthView without throwing', async () => {
        const { buildGrowthView } = await import(
            '../../src/visualization/cockpit/components/growth-view.mjs'
        )
        const minimalPayload = {
            growthPlan: null,
            kpis: { clicks: 0, impressions: 0, ctr: 0, position: 0 },
            meta: { siteDomain: 'example.com', dateRange: 'Jan 2026' },
            health: { score: 0, grade: 'C', breakdown: [] },
            ranked: [],
        }
        expect(() => buildGrowthView(minimalPayload)).not.toThrow()
        const html = buildGrowthView(minimalPayload)
        expect(html).toContain('id="view-growth"')
    })
})
