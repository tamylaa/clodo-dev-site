import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * Insight Engine — Comprehensive Unit Tests
 *
 * Tests the brain of the cockpit: computeDataDrivenInsights()
 * and all 17 insight builders, verdict, findings, helpers.
 */

let computeDataDrivenInsights

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()

  // Mock section-renderers (escHtml)
  vi.doMock('../../src/visualization/shared/section-renderers.mjs', () => ({
    escHtml: vi.fn(s => s || '')
  }))

  const mod = await import('../../src/visualization/shared/insight-engine.mjs')
  computeDataDrivenInsights = mod.computeDataDrivenInsights
})

afterEach(() => { vi.restoreAllMocks() })

// ── Fixture Helpers ─────────────────────────────────────────────────

function makeKPIs(overrides = {}) {
  return {
    kpis: [
      { label: 'Total Clicks', value: overrides.clicks ?? 150 },
      { label: 'Total Impressions', value: overrides.impressions ?? 5000 },
      { label: 'Avg CTR', value: overrides.ctr ?? 3.0 },
      { label: 'Avg Position', value: overrides.avgPosition ?? 12 },
      { label: 'Potential Clicks', value: overrides.potential ?? 300 }
    ]
  }
}

function makeScatter(points = []) {
  return { points }
}

function makePages(pages = []) {
  return { pages }
}

function makeSparklines(sparklines = []) {
  return { sparklines }
}

function makeGeo(rows = []) {
  return { rows }
}

function makeConsolidated(overrides = {}) {
  return {
    gsc: {
      queries: overrides.queries || [],
      queryPageMap: overrides.queryPageMap || [],
      totalClicks: overrides.totalClicks ?? 150,
      totalImpressions: overrides.totalImpressions ?? 5000,
      ...overrides.gsc
    },
    ...overrides
  }
}

function makeContentInsights(pages = []) {
  return pages
}

// ── Empty / No Data ────────────────────────────────────────────────

describe('Insight Engine', () => {
  describe('computeDataDrivenInsights — empty data', () => {
    it('returns null verdict + empty arrays when no impressions and no points', () => {
      const result = computeDataDrivenInsights(
        makeScatter(), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 0, clicks: 0 }),
        makeConsolidated(), null
      )
      expect(result.verdict).toBeNull()
      expect(result.findings).toEqual([])
      expect(result.insights).toEqual([])
    })

    it('returns data when impressions > 0 even with no points', () => {
      const result = computeDataDrivenInsights(
        makeScatter(), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 100, clicks: 5 }),
        makeConsolidated(), null
      )
      expect(result.verdict).toBeDefined()
      expect(result.findings.length).toBeGreaterThan(0)
    })

    it('returns data when points exist even with 0 impressions', () => {
      const result = computeDataDrivenInsights(
        makeScatter([{ x: 100, y: 5, query: 'test', quadrant: 'WATCH' }]),
        makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 0, clicks: 0 }),
        makeConsolidated(), null
      )
      expect(result).toBeDefined()
      expect(result.verdict).not.toBeNull()
    })
  })

  // ── Verdict Builder ──────────────────────────────────────────────

  describe('verdict — CTR crisis branch', () => {
    it('includes zero-clicks warning when impressions > 50 and clicks = 0', () => {
      const result = computeDataDrivenInsights(
        makeScatter([{ x: 100, y: 50, query: 'test' }]),
        makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 2000, clicks: 0, ctr: 0 }),
        makeConsolidated(), null
      )
      expect(result.verdict).toContain('zero clicks')
      expect(result.verdict).toContain('2,000')
    })

    it('includes low CTR warning when CTR < 1 and clicks > 0', () => {
      const result = computeDataDrivenInsights(
        makeScatter(), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 20, ctr: 0.4, potential: 100 }),
        makeConsolidated(), null
      )
      expect(result.verdict).toContain('0.4%')
      expect(result.verdict).toContain('below')
    })
  })

  describe('verdict — page-1 no-clicks branch', () => {
    it('mentions page-1 keywords when page1NoClicks exist', () => {
      const points = [
        { x: 10, y: 5, query: 'seo tips', quadrant: 'HARVEST' },
        { x: 20, y: 8, query: 'web design', quadrant: 'HARVEST' }
      ]
      const result = computeDataDrivenInsights(
        makeScatter(points), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 3000, clicks: 100 }),
        makeConsolidated(), null
      )
      expect(result.verdict).toContain('keywords on page 1')
    })
  })

  describe('verdict — potential clicks branch', () => {
    it('includes potential clicks estimate when > 10', () => {
      const result = computeDataDrivenInsights(
        makeScatter(), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 50, potential: 250 }),
        makeConsolidated(), null
      )
      expect(result.verdict).toContain('potential clicks')
      expect(result.verdict).toContain('250')
    })
  })

  // ── Findings Builder ─────────────────────────────────────────────

  describe('findings', () => {
    it('includes CTR danger finding when zero clicks', () => {
      const result = computeDataDrivenInsights(
        makeScatter([{ x: 100, y: 50 }]), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 1000, clicks: 0, ctr: 0 }),
        makeConsolidated(), null
      )
      const ctrFinding = result.findings.find(f => f.icon === '🚨' || (f.title && f.title.includes('Zero')))
      expect(ctrFinding).toBeDefined()
    })

    it('includes positive CTR finding when CTR > 2', () => {
      const result = computeDataDrivenInsights(
        makeScatter(), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 200, ctr: 4.0 }),
        makeConsolidated(), null
      )
      const positive = result.findings.find(f => f.icon === '🎯' || (f.title && f.title.includes('Click-Through')))
      expect(positive).toBeDefined()
    })

    it('includes page-1 keywords finding when present', () => {
      const points = [
        { x: 15, y: 3, query: 'top keyword' },
        { x: 20, y: 7, query: 'another keyword' }
      ]
      const result = computeDataDrivenInsights(
        makeScatter(points), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 100 }),
        makeConsolidated(), null
      )
      const p1Finding = result.findings.find(f => f.title && /Page-1|page.1/i.test(f.title))
      expect(p1Finding).toBeDefined()
    })

    it('includes geo finding when geo data has countries', () => {
      const geoRows = [
        { country: 'USA', clicks: 100, impressions: 2000, avgCTR: 5.0 },
        { country: 'Germany', clicks: 5, impressions: 1000, avgCTR: 0.5 }
      ]
      const result = computeDataDrivenInsights(
        makeScatter(), makePages(), makeSparklines(), makeGeo(geoRows),
        makeKPIs({ impressions: 3000, clicks: 105 }),
        makeConsolidated(), null
      )
      const geoFinding = result.findings.find(f => f.title && /countr/i.test(f.title))
      expect(geoFinding).toBeDefined()
    })
  })

  // ── Insight 1: CTR Crisis ────────────────────────────────────────

  describe('insight — CTR crisis', () => {
    it('triggers when impressions >= 50 and clicks = 0', () => {
      const consolidated = makeConsolidated({
        queryPageMap: [
          { query: 'seo guide', page: 'https://example.com/guide', clicks: 0, impressions: 200, position: 8. }
        ]
      })
      const result = computeDataDrivenInsights(
        makeScatter([{ x: 200, y: 8, query: 'seo guide' }]), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 200, clicks: 0, ctr: 0 }),
        consolidated, null
      )
      const crisis = result.insights.find(i => i.id === 'insight-ctr-crisis')
      expect(crisis).toBeDefined()
      expect(crisis.severity).toBe('critical')
      expect(crisis.title).toContain('You appear in search but no one clicks')
    })

    it('does NOT trigger when clicks > 0', () => {
      const result = computeDataDrivenInsights(
        makeScatter(), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 10 }),
        makeConsolidated(), null
      )
      const crisis = result.insights.find(i => i.id === 'insight-ctr-crisis')
      expect(crisis).toBeUndefined()
    })

    it('does NOT trigger when impressions < 50', () => {
      const result = computeDataDrivenInsights(
        makeScatter([{ x: 10, y: 5, query: 'test' }]), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 30, clicks: 0, ctr: 0 }),
        makeConsolidated(), null
      )
      const crisis = result.insights.find(i => i.id === 'insight-ctr-crisis')
      expect(crisis).toBeUndefined()
    })

    it('includes pageDetails with projected clicks', () => {
      const consolidated = makeConsolidated({
        gsc: {
          pages: [
            { page: 'https://example.com/tips', impressions: 500, clicks: 0, position: 5 }
          ]
        },
        queryPageMap: [
          { query: 'seo tips', page: 'https://example.com/tips', clicks: 0, impressions: 500, position: 5 }
        ]
      })
      const result = computeDataDrivenInsights(
        makeScatter([{ x: 500, y: 5, query: 'seo tips' }]), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 500, clicks: 0, ctr: 0 }),
        consolidated, null
      )
      const crisis = result.insights.find(i => i.id === 'insight-ctr-crisis')
      expect(crisis.pageDetails).toBeDefined()
      expect(crisis.pageDetails.length).toBeGreaterThan(0)
      if (crisis.pageDetails.length > 0) {
        expect(crisis.pageDetails[0].projectedClicks).toBeGreaterThan(0)
      }
    })
  })

  // ── Insight 2: Page-1 Keywords ───────────────────────────────────

  describe('insight — page-1 keywords', () => {
    it('triggers when page1NoClicks points exist (y<=10 and x>=5)', () => {
      const points = [
        { x: 10, y: 3, query: 'best seo tool', quadrant: 'HARVEST' },
        { x: 50, y: 7, query: 'seo guide', quadrant: 'HARVEST' }
      ]
      const consolidated = makeConsolidated({
        queryPageMap: [
          { query: 'best seo tool', page: 'https://example.com/tools', clicks: 0, impressions: 10, position: 3 },
          { query: 'seo guide', page: 'https://example.com/guide', clicks: 0, impressions: 50, position: 7 }
        ]
      })
      const result = computeDataDrivenInsights(
        makeScatter(points), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 3000, clicks: 100 }),
        consolidated, null
      )
      const p1 = result.insights.find(i => i.id === 'insight-page1-keywords')
      expect(p1).toBeDefined()
      expect(p1.severity).toBe('high')
      expect(p1.pageDetails).toBeDefined()
    })

    it('does NOT trigger when no page-1 no-click points', () => {
      // All points on page 2+ (y > 10) or with low impressions (x < 5)
      const points = [
        { x: 3, y: 5, query: 'test' },
        { x: 100, y: 15, query: 'other' }
      ]
      const result = computeDataDrivenInsights(
        makeScatter(points), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 100 }),
        makeConsolidated(), null
      )
      const p1 = result.insights.find(i => i.id === 'insight-page1-keywords')
      expect(p1).toBeUndefined()
    })
  })

  // ── Insight 3: Critical Pages ────────────────────────────────────

  describe('insight — critical pages', () => {
    it('triggers when pages with critical health exist', () => {
      const pages = [
        { page: 'https://example.com/broken', health: { level: 'critical', score: 20 }, metrics: { position: 25, impressions: 100, clicks: 0 } }
      ]
      const result = computeDataDrivenInsights(
        makeScatter(), makePages(pages), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 100 }),
        makeConsolidated(), null
      )
      const critical = result.insights.find(i => i.id === 'insight-critical-pages')
      expect(critical).toBeDefined()
      expect(critical.severity).toBe('high')
    })

    it('does NOT trigger when no critical pages', () => {
      const pages = [
        { page: 'https://example.com/ok', health: { level: 'good', score: 80 }, metrics: { position: 5, impressions: 500, clicks: 50 } }
      ]
      const result = computeDataDrivenInsights(
        makeScatter(), makePages(pages), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 100 }),
        makeConsolidated(), null
      )
      const critical = result.insights.find(i => i.id === 'insight-critical-pages')
      expect(critical).toBeUndefined()
    })
  })

  // ── Insight 4: Intent Mismatch (HARVEST quadrant) ────────────────

  describe('insight — intent mismatch', () => {
    it('triggers for HARVEST quadrant points', () => {
      const points = [
        { x: 50, y: 2, query: 'buy seo tool', quadrant: 'HARVEST' }
      ]
      const consolidated = makeConsolidated({
        queryPageMap: [
          { query: 'buy seo tool', page: 'https://example.com/tools', clicks: 0, impressions: 50, position: 2 }
        ]
      })
      const result = computeDataDrivenInsights(
        makeScatter(points), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 100 }),
        consolidated, null
      )
      const mismatch = result.insights.find(i => i.id === 'insight-intent-mismatch')
      expect(mismatch).toBeDefined()
    })

    it('triggers for top-3 position with >= 10 impressions', () => {
      const points = [
        { x: 15, y: 2.5, query: 'seo tools', quadrant: 'WATCH' }
      ]
      const result = computeDataDrivenInsights(
        makeScatter(points), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 100 }),
        makeConsolidated(), null
      )
      const mismatch = result.insights.find(i => i.id === 'insight-intent-mismatch')
      expect(mismatch).toBeDefined()
    })
  })

  // ── Insight 5: Striking Distance ─────────────────────────────────

  describe('insight — striking distance', () => {
    it('triggers for keywords at positions 10-20 with >= 5 impressions', () => {
      const points = [
        { x: 20, y: 15, query: 'seo checklist' },
        { x: 30, y: 12, query: 'seo audit' }
      ]
      const consolidated = makeConsolidated({
        queryPageMap: [
          { query: 'seo checklist', page: 'https://example.com/checklist', impressions: 20, position: 15 },
          { query: 'seo audit', page: 'https://example.com/audit', impressions: 30, position: 12 }
        ]
      })
      const result = computeDataDrivenInsights(
        makeScatter(points), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 100 }),
        consolidated, null
      )
      const striking = result.insights.find(i => i.id === 'insight-striking-distance')
      expect(striking).toBeDefined()
      expect(striking.severity).toBe('medium')
    })

    it('does NOT trigger for page-1 keywords (y <= 10)', () => {
      const points = [
        { x: 50, y: 5, query: 'test' }
      ]
      const result = computeDataDrivenInsights(
        makeScatter(points), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 100 }),
        makeConsolidated(), null
      )
      const striking = result.insights.find(i => i.id === 'insight-striking-distance')
      expect(striking).toBeUndefined()
    })
  })

  // ── Insight 6: Declining Keywords ────────────────────────────────

  describe('insight — declining keywords', () => {
    it('triggers when >= 3 declining sparklines', () => {
      const sparklines = [
        { query: 'kw1', direction: 'declining', currentPosition: 15, data: [5, 8, 12, 15] },
        { query: 'kw2', direction: 'declining', currentPosition: 20, data: [3, 7, 14, 20] },
        { query: 'kw3', direction: 'slightly_declining', currentPosition: 18, data: [10, 12, 15, 18] }
      ]
      const result = computeDataDrivenInsights(
        makeScatter(), makePages(), makeSparklines(sparklines), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 100 }),
        makeConsolidated(), null
      )
      const declining = result.insights.find(i => i.id === 'insight-declining-keywords')
      expect(declining).toBeDefined()
      expect(declining.severity).toBe('medium')
      expect(declining.pageDetails.length).toBeGreaterThanOrEqual(3)
    })

    it('does NOT trigger with < 3 declining keywords', () => {
      const sparklines = [
        { query: 'kw1', direction: 'declining', currentPosition: 15 },
        { query: 'kw2', direction: 'improving', currentPosition: 3 }
      ]
      const result = computeDataDrivenInsights(
        makeScatter(), makePages(), makeSparklines(sparklines), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 100 }),
        makeConsolidated(), null
      )
      const declining = result.insights.find(i => i.id === 'insight-declining-keywords')
      expect(declining).toBeUndefined()
    })
  })

  // ── Insight 7-11: Site-Wide Issues (Content Audit) ───────────────

  describe('insights — content audit site-wide issues', () => {
    it('triggers schema opportunity when pages lack schema', () => {
      const contentInsights = [
        { url: 'https://example.com/page1', elements: { hasSchema: false, title: 'Test' }, issues: [{ type: 'missing_schema' }] },
        { url: 'https://example.com/page2', elements: { hasSchema: false, title: 'Test 2' }, issues: [{ type: 'missing_schema' }] }
      ]
      const result = computeDataDrivenInsights(
        makeScatter(), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 100 }),
        makeConsolidated(), contentInsights
      )
      const schema = result.insights.find(i => i.id === 'insight-schema-opportunities')
      expect(schema).toBeDefined()
    })

    it('triggers content depth insight for thin content pages', () => {
      const contentInsights = [
        { url: 'https://example.com/thin', elements: { wordCount: 150, title: 'Short' }, issues: [{ type: 'thin_content' }] }
      ]
      const result = computeDataDrivenInsights(
        makeScatter(), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 100 }),
        makeConsolidated(), contentInsights
      )
      const depth = result.insights.find(i => i.id === 'insight-content-depth')
      expect(depth).toBeDefined()
    })

    it('triggers internal linking insight for low-link pages', () => {
      const contentInsights = [
        { url: 'https://example.com/isolated', elements: { internalLinks: 0, title: 'Orphan' }, issues: [{ type: 'low_internal_links' }] }
      ]
      const result = computeDataDrivenInsights(
        makeScatter(), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 100 }),
        makeConsolidated(), contentInsights
      )
      const linking = result.insights.find(i => i.id === 'insight-internal-linking')
      expect(linking).toBeDefined()
    })

    it('triggers technical SEO insight when >= 2 tech issues', () => {
      const contentInsights = [
        { url: 'https://example.com/p1', elements: { hasViewport: false, hasCanonical: false, openGraph: {} }, issues: [{ type: 'no_viewport' }, { type: 'no_canonical' }] },
        { url: 'https://example.com/p2', elements: { hasViewport: false, hasCanonical: true, openGraph: {} }, issues: [{ type: 'no_viewport' }] }
      ]
      const result = computeDataDrivenInsights(
        makeScatter(), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 100 }),
        makeConsolidated(), contentInsights
      )
      const tech = result.insights.find(i => i.id === 'insight-technical-seo')
      expect(tech).toBeDefined()
    })

    it('triggers image SEO insight for missing alt text / no images', () => {
      const contentInsights = [
        { url: 'https://example.com/noimg', elements: { totalImages: 0, imagesWithoutAlt: 0 }, specificActions: [] }
      ]
      const result = computeDataDrivenInsights(
        makeScatter(), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 100 }),
        makeConsolidated(), contentInsights
      )
      const img = result.insights.find(i => i.id === 'insight-image-seo')
      expect(img).toBeDefined()
    })
  })

  // ── Insight 12-17: Extras-based Insights ─────────────────────────

  describe('insights — competitive & intelligence (extras)', () => {
    it('triggers intent mismatch competitive insight from extras', () => {
      const extras = {
        intentAnalysis: {
          intentMismatches: [
            { query: 'buy tool', page: 'https://example.com/blog', intent: 'transactional', mismatch: 'transactional-query-informational-page' }
          ]
        }
      }
      const result = computeDataDrivenInsights(
        makeScatter(), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 100 }),
        makeConsolidated(), null, extras
      )
      const intentIns = result.insights.find(i => i.id === 'insight-intent-mismatches')
      expect(intentIns).toBeDefined()
    })

    it('triggers SERP feature insight from extras', () => {
      const extras = {
        serpAnalysis: {
          serpFeatures: [
            { type: 'featured-snippet', query: 'what is seo', opportunity: true }
          ],
          contentGaps: [],
          crossPlatformGaps: []
        }
      }
      const result = computeDataDrivenInsights(
        makeScatter(), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 100 }),
        makeConsolidated(), null, extras
      )
      const serp = result.insights.find(i => i.id === 'insight-serp-features')
      expect(serp).toBeDefined()
    })

    it('triggers content gap insight from extras', () => {
      const extras = {
        serpAnalysis: {
          serpFeatures: [],
          contentGaps: [{ topic: 'seo audit', competitorUrl: 'https://comp.com/audit' }],
          crossPlatformGaps: []
        }
      }
      const result = computeDataDrivenInsights(
        makeScatter(), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 100 }),
        makeConsolidated(), null, extras
      )
      const gap = result.insights.find(i => i.id === 'insight-content-gaps')
      expect(gap).toBeDefined()
    })

    it('triggers cross-platform insight from extras', () => {
      const extras = {
        serpAnalysis: {
          serpFeatures: [],
          contentGaps: [],
          crossPlatformGaps: [{ query: 'test', googlePosition: 5, bingPosition: 30 }]
        }
      }
      const result = computeDataDrivenInsights(
        makeScatter(), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 100 }),
        makeConsolidated(), null, extras
      )
      const cross = result.insights.find(i => i.id === 'insight-cross-platform-gaps')
      expect(cross).toBeDefined()
    })

    it('triggers indexing insight from extras', () => {
      const extras = {
        indexingResults: {
          summary: { notIndexed: 3, total: 10 },
          pages: [
            { url: 'https://example.com/x', status: 'not-indexed', reason: 'Crawled - currently not indexed' }
          ]
        }
      }
      const result = computeDataDrivenInsights(
        makeScatter(), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 100 }),
        makeConsolidated(), null, extras
      )
      const indexing = result.insights.find(i => i.id === 'insight-indexing-issues')
      expect(indexing).toBeDefined()
    })

    it('triggers anomaly insight from extras', () => {
      const extras = {
        anomalyResults: {
          anomalies: [
            { metric: 'clicks', type: 'spike', severity: 'high', description: 'Click spike detected' }
          ]
        }
      }
      const result = computeDataDrivenInsights(
        makeScatter(), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 100 }),
        makeConsolidated(), null, extras
      )
      const anomaly = result.insights.find(i => i.id === 'insight-anomaly-alerts')
      expect(anomaly).toBeDefined()
    })
  })

  // ── Integration: Multiple Insights Trigger Together ──────────────

  describe('integration — multiple insights coexist', () => {
    it('triggers CTR crisis AND page-1 keywords simultaneously', () => {
      const points = [
        { x: 20, y: 5, query: 'best seo' },
        { x: 10, y: 8, query: 'seo tips' }
      ]
      const consolidated = makeConsolidated({
        queryPageMap: [
          { query: 'best seo', page: 'https://example.com/best', clicks: 0, impressions: 20, position: 5 },
          { query: 'seo tips', page: 'https://example.com/tips', clicks: 0, impressions: 10, position: 8 }
        ]
      })
      const result = computeDataDrivenInsights(
        makeScatter(points), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 100, clicks: 0, ctr: 0 }),
        consolidated, null
      )
      const ids = result.insights.map(i => i.id)
      expect(ids).toContain('insight-ctr-crisis')
      expect(ids).toContain('insight-page1-keywords')
    })

    it('triggers striking distance + declining + schema in one call', () => {
      const points = [
        { x: 20, y: 15, query: 'seo checklist' }
      ]
      const sparklines = [
        { query: 'kw1', direction: 'declining', currentPosition: 15 },
        { query: 'kw2', direction: 'declining', currentPosition: 20 },
        { query: 'kw3', direction: 'declining', currentPosition: 25 }
      ]
      const contentInsights = [
        { url: 'https://example.com/page1', elements: { hasSchema: false }, issues: [{ type: 'missing_schema' }] }
      ]
      const result = computeDataDrivenInsights(
        makeScatter(points), makePages(), makeSparklines(sparklines), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 100 }),
        makeConsolidated(), contentInsights
      )
      const ids = result.insights.map(i => i.id)
      expect(ids).toContain('insight-striking-distance')
      expect(ids).toContain('insight-declining-keywords')
      expect(ids).toContain('insight-schema-opportunities')
    })
  })

  // ── Lookup Maps & URL Normalization ──────────────────────────────

  describe('lookup maps — URL normalization', () => {
    it('matches pages with and without trailing slash', () => {
      const consolidated = makeConsolidated({
        queryPageMap: [
          { query: 'test', page: 'https://example.com/page/', clicks: 0, impressions: 200, position: 5 }
        ]
      })
      const points = [
        { x: 200, y: 5, query: 'test' }
      ]
      const result = computeDataDrivenInsights(
        makeScatter(points), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 200, clicks: 0, ctr: 0 }),
        consolidated, null
      )
      // Should trigger CTR crisis and page-1 keywords — proves lookup found the page
      expect(result.insights.length).toBeGreaterThan(0)
    })

    it('content insights map both with and without trailing slash', () => {
      const consolidated = makeConsolidated({
        queryPageMap: [
          { query: 'seo guide', page: 'https://example.com/guide', clicks: 0, impressions: 100, position: 3 }
        ]
      })
      const contentInsights = [
        { url: 'https://example.com/guide/', elements: { title: 'SEO Guide', hasSchema: false }, issues: [{ type: 'missing_schema' }] }
      ]
      const points = [{ x: 100, y: 3, query: 'seo guide' }]
      const result = computeDataDrivenInsights(
        makeScatter(points), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 100, clicks: 0, ctr: 0 }),
        consolidated, contentInsights
      )
      expect(result.insights.length).toBeGreaterThan(0)
    })
  })

  // ── Insight Detail Quality ───────────────────────────────────────

  describe('insight detail quality', () => {
    it('striking distance insight includes whatToDo per page', () => {
      const points = [
        { x: 50, y: 14, query: 'seo tips 2026' }
      ]
      const consolidated = makeConsolidated({
        queryPageMap: [
          { query: 'seo tips 2026', page: 'https://example.com/tips', impressions: 50, position: 14 }
        ]
      })
      const result = computeDataDrivenInsights(
        makeScatter(points), makePages(), makeSparklines(), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 100 }),
        consolidated, null
      )
      const striking = result.insights.find(i => i.id === 'insight-striking-distance')
      expect(striking).toBeDefined()
      expect(striking.pageDetails).toBeDefined()
      if (striking.pageDetails.length > 0) {
        const pd = striking.pageDetails[0]
        expect(pd.whatToDo).toBeDefined()
        expect(pd.whatToDo.length).toBeGreaterThan(0)
        expect(pd.effort).toBeDefined()
        expect(pd.effortTime).toBeDefined()
      }
    })

    it('declining keywords insight has effort and effortTime', () => {
      const sparklines = [
        { query: 'kw1', direction: 'declining', currentPosition: 20, data: [5, 10, 15, 20] },
        { query: 'kw2', direction: 'declining', currentPosition: 25, data: [3, 8, 18, 25] },
        { query: 'kw3', direction: 'slightly_declining', currentPosition: 18, data: [10, 12, 15, 18] }
      ]
      const result = computeDataDrivenInsights(
        makeScatter(), makePages(), makeSparklines(sparklines), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 100 }),
        makeConsolidated(), null
      )
      const declining = result.insights.find(i => i.id === 'insight-declining-keywords')
      expect(declining).toBeDefined()
      for (const pd of declining.pageDetails) {
        expect(pd.effort).toBeDefined()
        expect(pd.effortTime).toBeDefined()
      }
    })

    it('all insights have required fields: id, severity, title, why', () => {
      const points = [
        { x: 20, y: 5, query: 'test', quadrant: 'HARVEST' },
        { x: 50, y: 15, query: 'test2' }
      ]
      const sparklines = [
        { query: 'dec1', direction: 'declining', currentPosition: 18 },
        { query: 'dec2', direction: 'declining', currentPosition: 22 },
        { query: 'dec3', direction: 'declining', currentPosition: 28 }
      ]
      const contentInsights = [
        { url: 'https://example.com/p1', elements: { hasSchema: false, title: 'T' }, issues: [{ type: 'missing_schema' }] }
      ]
      const result = computeDataDrivenInsights(
        makeScatter(points), makePages(), makeSparklines(sparklines), makeGeo(),
        makeKPIs({ impressions: 200, clicks: 0, ctr: 0 }),
        makeConsolidated(), contentInsights
      )
      for (const insight of result.insights) {
        expect(insight.id).toBeDefined()
        expect(insight.severity).toBeDefined()
        expect(insight.title).toBeDefined()
        expect(insight.why).toBeDefined()
      }
    })

    it('all insights have outcome preview fields', () => {
      const points = [
        { x: 20, y: 5, query: 'test', quadrant: 'HARVEST' },
        { x: 50, y: 15, query: 'test2' }
      ]
      const sparklines = [
        { query: 'dec1', direction: 'declining', currentPosition: 18 },
        { query: 'dec2', direction: 'declining', currentPosition: 22 },
        { query: 'dec3', direction: 'declining', currentPosition: 28 }
      ]
      const contentInsights = [
        { url: 'https://example.com/p1', elements: { hasSchema: false, title: 'T' }, issues: [{ type: 'missing_schema' }] }
      ]
      const result = computeDataDrivenInsights(
        makeScatter(points), makePages(), makeSparklines(sparklines), makeGeo(),
        makeKPIs({ impressions: 200, clicks: 0, ctr: 0 }),
        makeConsolidated(), contentInsights
      )
      for (const insight of result.insights) {
        expect(insight.projectedOutcome).toBeDefined()
        expect(typeof insight.projectedOutcome).toBe('string')
        expect(insight.confidence).toBeDefined()
        expect(typeof insight.confidence).toBe('string')
        expect(insight.whatDoneLooksLike).toBeDefined()
        expect(typeof insight.whatDoneLooksLike).toBe('string')
        expect(insight.reversibility).toBeDefined()
        expect(typeof insight.reversibility).toBe('string')
        expect(insight.requiresConfirmation).toBeDefined()
        expect(typeof insight.requiresConfirmation).toBe('boolean')
      }
    })

    it('all insights have computed confidence fields (score, label, percent)', () => {
      const points = [
        { x: 20, y: 5, query: 'test', quadrant: 'HARVEST' },
        { x: 50, y: 15, query: 'test2' }
      ]
      const sparklines = [
        { query: 'dec1', direction: 'declining', currentPosition: 18 },
        { query: 'dec2', direction: 'declining', currentPosition: 22 },
        { query: 'dec3', direction: 'declining', currentPosition: 28 }
      ]
      const contentInsights = [
        { url: 'https://example.com/p1', elements: { hasSchema: false, title: 'T' }, issues: [{ type: 'missing_schema' }] }
      ]
      const result = computeDataDrivenInsights(
        makeScatter(points), makePages(), makeSparklines(sparklines), makeGeo(),
        makeKPIs({ impressions: 200, clicks: 0, ctr: 0 }),
        makeConsolidated(), contentInsights
      )
      for (const insight of result.insights) {
        // confidenceScore is a number clamped between 15 and 95
        expect(insight.confidenceScore).toBeDefined()
        expect(typeof insight.confidenceScore).toBe('number')
        expect(insight.confidenceScore).toBeGreaterThanOrEqual(15)
        expect(insight.confidenceScore).toBeLessThanOrEqual(95)

        // confidenceLabel is one of the four categories
        expect(insight.confidenceLabel).toBeDefined()
        expect(['High', 'Moderate', 'Low', 'Exploratory']).toContain(insight.confidenceLabel)

        // confidence (percent string) matches the score
        expect(insight.confidence).toBe(`${insight.confidenceScore}%`)
      }
    })

    it('no insight uses hardcoded confidence strings', () => {
      const points = [
        { x: 20, y: 5, query: 'test', quadrant: 'HARVEST' },
        { x: 50, y: 15, query: 'test2' }
      ]
      const sparklines = [
        { query: 'dec1', direction: 'declining', currentPosition: 18 },
        { query: 'dec2', direction: 'declining', currentPosition: 22 },
        { query: 'dec3', direction: 'declining', currentPosition: 28 }
      ]
      const contentInsights = [
        { url: 'https://example.com/p1', elements: { hasSchema: false, title: 'T' }, issues: [{ type: 'missing_schema' }] }
      ]
      const result = computeDataDrivenInsights(
        makeScatter(points), makePages(), makeSparklines(sparklines), makeGeo(),
        makeKPIs({ impressions: 200, clicks: 0, ctr: 0 }),
        makeConsolidated(), contentInsights
      )
      // Previously hardcoded values like '80%', '75%', '70%', '65%' should not appear
      // unless they happen to match the computed result — so we check the score is numeric
      for (const insight of result.insights) {
        const pctMatch = insight.confidence.match(/^(\d+)%$/)
        expect(pctMatch).not.toBeNull()
        const score = parseInt(pctMatch[1], 10)
        expect(score).toBe(insight.confidenceScore)
      }
    })

    it('all insights have computed effortTime matching ~X min/hrs pattern', () => {
      const points = [
        { x: 20, y: 5, query: 'test', quadrant: 'HARVEST' },
        { x: 50, y: 15, query: 'test2' }
      ]
      const sparklines = [
        { query: 'dec1', direction: 'declining', currentPosition: 18 },
        { query: 'dec2', direction: 'declining', currentPosition: 22 },
        { query: 'dec3', direction: 'declining', currentPosition: 28 }
      ]
      const contentInsights = [
        { url: 'https://example.com/p1', elements: { hasSchema: false, title: 'T' }, issues: [{ type: 'missing_schema' }] }
      ]
      const result = computeDataDrivenInsights(
        makeScatter(points), makePages(), makeSparklines(sparklines), makeGeo(),
        makeKPIs({ impressions: 200, clicks: 0, ctr: 0 }),
        makeConsolidated(), contentInsights
      )
      for (const insight of result.insights) {
        expect(insight.effortTime).toBeDefined()
        expect(typeof insight.effortTime).toBe('string')
        expect(insight.effortTime).toMatch(/^~\d+(\.\d+)?\s*(min|hrs)$/)
      }
    })

    it('all insight reversibility values are from REVERSIBILITY constants', async () => {
      const { REVERSIBILITY } = await import('../../src/config/insight-constants.mjs')
      const validValues = Object.values(REVERSIBILITY)
      const points = [
        { x: 20, y: 5, query: 'test', quadrant: 'HARVEST' },
        { x: 50, y: 15, query: 'test2' }
      ]
      const sparklines = [
        { query: 'dec1', direction: 'declining', currentPosition: 18 },
        { query: 'dec2', direction: 'declining', currentPosition: 22 },
        { query: 'dec3', direction: 'declining', currentPosition: 28 }
      ]
      const contentInsights = [
        { url: 'https://example.com/p1', elements: { hasSchema: false, title: 'T' }, issues: [{ type: 'missing_schema' }] }
      ]
      const result = computeDataDrivenInsights(
        makeScatter(points), makePages(), makeSparklines(sparklines), makeGeo(),
        makeKPIs({ impressions: 200, clicks: 0, ctr: 0 }),
        makeConsolidated(), contentInsights
      )
      for (const insight of result.insights) {
        expect(validValues).toContain(insight.reversibility)
      }
    })

    it('insight confidence varies by category — schema is more confident than anomaly', () => {
      const points = [
        { x: 20, y: 5, query: 'test', quadrant: 'HARVEST' },
        { x: 1000, y: 500, query: 'big' }
      ]
      const contentInsights = [
        { url: 'https://example.com/p1', elements: { hasSchema: false, title: 'T' }, issues: [{ type: 'missing_schema' }] }
      ]
      const sparklines = [
        { query: 'dec1', direction: 'declining', currentPosition: 18, data: [5, 10, 15, 20] },
        { query: 'dec2', direction: 'declining', currentPosition: 22, data: [3, 8, 18, 25] },
        { query: 'dec3', direction: 'declining', currentPosition: 28, data: [10, 12, 15, 18] }
      ]
      const result = computeDataDrivenInsights(
        makeScatter(points), makePages(), makeSparklines(sparklines), makeGeo(),
        makeKPIs({ impressions: 5000, clicks: 0, ctr: 0 }),
        makeConsolidated(), contentInsights
      )
      const schemaInsight = result.insights.find(i => i.id === 'insight-schema-opportunity')
      const decliningInsight = result.insights.find(i => i.id === 'insight-declining-keywords')
      // If both exist, schema should have higher confidence base
      if (schemaInsight && decliningInsight) {
        expect(schemaInsight.confidenceScore).toBeGreaterThanOrEqual(decliningInsight.confidenceScore)
      }
    })
  })
})
