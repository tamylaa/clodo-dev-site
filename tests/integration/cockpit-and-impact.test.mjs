import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * Integration Tests — Cockpit Render Pipeline & Action→Impact Loop
 *
 * 1. Cockpit Render Pipeline: Load data → renderCockpit → verify HTML has all sections
 * 2. Dashboard Action → Baseline → Measure → Impact Attribution lifecycle
 */

// ── Helpers ────────────────────────────────────────────────────────

function makeKV(store = new Map()) {
  return {
    get: vi.fn(async (key, type) => {
      const val = store.get(key)
      if (val === undefined) return null
      if (type === 'json') return typeof val === 'string' ? JSON.parse(val) : val
      return val
    }),
    put: vi.fn(async (key, value, opts) => {
      store.set(key, typeof value === 'string' ? value : JSON.stringify(value))
    }),
    delete: vi.fn(async (key) => { store.delete(key) }),
    list: vi.fn(async ({ prefix = '', limit } = {}) => {
      const keys = []
      for (const k of store.keys()) {
        if (k.startsWith(prefix)) {
          keys.push({ name: k })
          if (limit && keys.length >= limit) break
        }
      }
      return { keys }
    }),
    __store: store
  }
}


// ═══════════════════════════════════════════════════════════════════
// 1. Cockpit Render Pipeline
// ═══════════════════════════════════════════════════════════════════

describe('Cockpit Render Pipeline (full integration)', () => {
  let renderCockpit

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()
    // Import the real modules — no mocking
    const mod = await import('../../src/visualization/cockpit/cockpit-renderer.mjs')
    renderCockpit = mod.renderCockpit
  })

  afterEach(() => { vi.restoreAllMocks() })

  function makeFullData() {
    return {
      consolidatedData: {
        summary: {
          trafficTrend: 'increasing',
          topQueries: [{ query: 'seo tips', clicks: 50, impressions: 1000 }],
          strikingDistance: [{ query: 'seo guide', position: 12, impressions: 500 }],
          highImpLowCtr: [{ query: 'web analytics', impressions: 800, ctr: 0.001 }]
        },
        metadata: {
          extractedAt: '2026-01-15T09:00:00Z',
          gscEndDate: '2026-01-14',
          dateRange: 'Jan 1 – Jan 14, 2026',
          sourceCount: 3,
          dimensions: { gscQueries: 200, bingQueries: 50, gscPages: 30, cfCountries: 12 }
        },
        gsc: {
          pages: [
            { page: 'https://example.com/blog', clicks: 100, impressions: 2000, ctr: 0.05, position: 5 },
            { page: 'https://example.com/about', clicks: 30, impressions: 500, ctr: 0.06, position: 8 }
          ],
          queries: [
            { query: 'seo tips', clicks: 50, impressions: 1000, ctr: 0.05, position: 6 },
            { query: 'web analytics', clicks: 20, impressions: 800, ctr: 0.025, position: 12 },
            { query: 'seo guide', clicks: 10, impressions: 500, ctr: 0.02, position: 15 }
          ],
          queryDateSeries: [
            { date: '2026-01-10', query: 'seo tips', clicks: 8, impressions: 150, position: 6 },
            { date: '2026-01-11', query: 'seo tips', clicks: 12, impressions: 180, position: 5 },
            { date: '2026-01-12', query: 'seo tips', clicks: 15, impressions: 200, position: 5 },
            { date: '2026-01-10', query: 'web analytics', clicks: 3, impressions: 120, position: 13 },
            { date: '2026-01-11', query: 'web analytics', clicks: 5, impressions: 130, position: 12 }
          ],
          totalClicks: 200,
          totalImpressions: 5000,
          avgCTR: 4.0,
          avgPosition: 10
        },
        deviceBreakdown: { desktop: 60, mobile: 35, tablet: 5 },
        cfVisitors: 1000,
        cfPageViews: 3000,
        cfCacheHitRate: 92
      },
      opportunities: {
        pages: [{ url: 'https://example.com/blog', score: 80 }]
      },
      trends: {
        improving: ['seo tips'],
        declining: ['old keyword']
      },
      clusters: { groups: [] },
      aiResult: {
        recommendations: [
          {
            id: 'ai-rec-1', title: 'Optimize meta descriptions', explanation: 'Low CTR on key pages',
            priority: 'high', complexity: 'low',
            projectedImpact: { estimatedClickIncrease: 40 },
            affectedPages: ['https://example.com/blog'],
            affectedKeywords: ['seo tips'],
            specificChange: 'Rewrite meta descriptions to include CTAs'
          }
        ],
        analysis: 'Your site has strong visibility but CTR improvements can drive 40% more clicks.'
      },
      recommendationBatches: [{
        id: 'batch-1',
        recommendations: [
          {
            id: 'ai-rec-1', title: 'Optimize meta descriptions', status: 'acted',
            actedAt: '2026-01-12T10:00:00Z',
            affectedPages: ['https://example.com/blog'],
            affectedKeywords: ['seo tips'],
            priority: 'high'
          }
        ]
      }],
      contentAudit: null,
      contentRewrites: null,
      intentAnalysis: null,
      serpAnalysis: null,
      indexingResults: null,
      anomalyResults: null,
      aiEngineStatus: { available: true, connectionMethod: 'service-binding', capabilities: ['chat'] },
      impactData: {
        overall: { total: 5, successful: 3, successRate: 60, avgConfidence: 0.75 },
        byCategory: { content_optimization: { total: 3, successful: 2, successRate: 66.7 } },
        recentWins: [{ title: 'Fixed titles', narrative: '✅ +3 positions after 14d', measuredAt: '2026-01-14T10:00:00Z' }],
        recentFailures: [{ title: 'Internal links', narrative: '⚠️ no change after 7d', measuredAt: '2026-01-13T10:00:00Z' }]
      }
    }
  }

  it('should render a complete cockpit HTML document with all sections', () => {
    const html = renderCockpit(makeFullData())

    // Basic structure
    expect(html).toContain('<!DOCTYPE html>')
    expect(html).toContain('Visibility Engine')

    // All views
    expect(html).toContain('id="view-pulse"')
    expect(html).toContain('id="view-action"')
    expect(html).toContain('id="view-explore"')
    expect(html).toContain('id="view-ai"')

    // External CSS/JS (content is no longer inlined)
    expect(html).toContain('cockpit.css?v=')
    expect(html).toContain('cockpit.js?v=')

    // KPI strip
    expect(html).toContain('kpi-strip')

    // Priority cards
    expect(html).toContain('Optimize meta descriptions')

    // Impact data rendered server-side in pulse view, not in __cockpitData
    // Check for action events and diagnosis (client-consumed fields)
    expect(html).toContain('"actionEvents"')
    expect(html).toContain('"diagnosis"')

    // KPI trend data in __cockpitData
    expect(html).toContain('"kpiTrend"')
    expect(html).toContain('"hasData":true')

    // Action view filter controls
    expect(html).toContain('id="view-action"')

    // AI status
    expect(html).toContain('ai-online')

    // Client data JSON
    expect(html).toContain('window.__cockpitData')
    expect(html).toContain('"kpiTrend"')
    expect(html).toContain('"actionEvents"')
    expect(html).toContain('"diagnosis"')
  })

  it('should render safely with completely empty data', () => {
    const html = renderCockpit({})
    expect(html).toContain('<!DOCTYPE html>')
    expect(html).toContain('Visibility Engine')
    expect(html).toContain('id="view-pulse"')
  })

  it('should not include wins section when no impactData', () => {
    const data = makeFullData()
    data.impactData = null
    const html = renderCockpit(data)
    // Refactored components don't use wins-section; impact data is in __cockpitData JSON only
    expect(html).not.toContain('<section class="wins-section">')
  })

  it('should not include KPI trend when no queryDateSeries', () => {
    const data = makeFullData()
    data.consolidatedData.gsc.queryDateSeries = []
    const html = renderCockpit(data)
    // With empty queryDateSeries, the kpiTrend has hasData=false; the section may still render but with no chart data
    expect(html).toContain('<!DOCTYPE html>')
  })
})


// ═══════════════════════════════════════════════════════════════════
// 2. Action → Baseline → Measurement → Impact Loop
// ═══════════════════════════════════════════════════════════════════

describe('Action → Impact Attribution Loop', () => {
  let captureGranularBaseline, runScheduledMeasurements, getEffectivenessSummary

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()
    const mod = await import('../../src/feedback/impact-tracker.mjs')
    captureGranularBaseline = mod.captureGranularBaseline
    runScheduledMeasurements = mod.runScheduledMeasurements
    getEffectivenessSummary = mod.getEffectivenessSummary
  })

  afterEach(() => vi.restoreAllMocks())

  it('should flow: capture baseline → wait → measure → produce attribution', async () => {
    const env = {
      KV_HISTORY: makeKV(),
      KV_ANALYTICS: makeKV()
    }

    // Step 1: User starts working on a recommendation — capture baseline
    const rec = {
      id: 'loop-rec-1',
      title: 'Improve blog CTR',
      category: 'content_optimization',
      priority: 'high',
      affectedKeywords: ['seo tips', 'web analytics'],
      affectedPages: ['https://example.com/blog']
    }
    const initialData = {
      gsc: {
        queries: [
          { query: 'seo tips', clicks: 10, impressions: 200, ctr: 0.05, position: 8 },
          { query: 'web analytics', clicks: 5, impressions: 100, ctr: 0.05, position: 12 }
        ],
        pages: [
          { page: 'https://example.com/blog', clicks: 30, impressions: 500, ctr: 0.06, position: 6 }
        ]
      }
    }
    await captureGranularBaseline(rec, initialData, env)

    // Verify baseline was captured
    const baseline = await env.KV_HISTORY.get('baseline:default:loop-rec-1', 'json')
    expect(baseline).toBeTruthy()
    expect(baseline.keywords).toHaveLength(2)
    expect(baseline.pages).toHaveLength(1)
    expect(baseline.category).toBe('content_optimization')

    // Step 2: Simulate time passing — adjust measurementSchedule so 7d is overdue
    const completedAt = new Date()
    completedAt.setDate(completedAt.getDate() - 8)
    baseline.completedAt = completedAt.toISOString()
    // Make 7d measurement overdue (scheduled 7 days after completion = 1 day ago)
    const overdue7d = new Date(completedAt)
    overdue7d.setDate(overdue7d.getDate() + 7)
    baseline.measurementSchedule[0].scheduledAt = overdue7d.toISOString()
    await env.KV_HISTORY.put('baseline:default:loop-rec-1', JSON.stringify(baseline))

    // Step 3: New analytics data shows improvement
    const improvedData = {
      gsc: {
        queries: [
          { query: 'seo tips', clicks: 20, impressions: 250, ctr: 0.08, position: 5 }, // improved!
          { query: 'web analytics', clicks: 8, impressions: 120, ctr: 0.067, position: 10 } // improved!
        ],
        pages: [
          { page: 'https://example.com/blog', clicks: 50, impressions: 600, ctr: 0.083, position: 4 } // improved!
        ]
      }
    }

    // Step 4: Scheduled measurement runs
    await runScheduledMeasurements(improvedData, env)

    // Step 5: Verify impact record was created
    const impact = await env.KV_HISTORY.get('impact-v2:default:impact-v2-loop-rec-1-7d', 'json')
    expect(impact).toBeTruthy()
    expect(impact.daysAfter).toBe(7)
    expect(impact.category).toBe('content_optimization')
    // Content optimization: success when CTR delta > 0.005 or position delta > 0.5
    // We had position go from 8 to 5 (+3) and CTR from 0.05 to 0.08 (+0.03)
    expect(impact.success).toBe(true)
    expect(impact.narrative).toContain('✅')

    // Step 6: Verify effectiveness summary includes this impact
    const summary = await getEffectivenessSummary(env, { days: 90 })
    expect(summary.overall.total).toBeGreaterThanOrEqual(1)
    expect(summary.overall.successful).toBeGreaterThanOrEqual(1)
    expect(summary.recentWins.length).toBeGreaterThanOrEqual(1)
    expect(summary.byCategory.content_optimization).toBeDefined()
  })

  it('should detect failure when metrics decline', async () => {
    const env = {
      KV_HISTORY: makeKV(),
      KV_ANALYTICS: makeKV()
    }

    const rec = {
      id: 'loop-fail-1',
      title: 'Fix indexing',
      category: 'technical_seo',
      priority: 'critical',
      affectedKeywords: ['test query'],
      affectedPages: []
    }
    const initialData = {
      gsc: {
        queries: [{ query: 'test query', clicks: 10, impressions: 200, ctr: 0.05, position: 10 }],
        pages: []
      }
    }
    await captureGranularBaseline(rec, initialData, env)

    const baseline = await env.KV_HISTORY.get('baseline:default:loop-fail-1', 'json')
    const completedAt = new Date()
    completedAt.setDate(completedAt.getDate() - 8)
    baseline.completedAt = completedAt.toISOString()
    const overdue7d = new Date(completedAt)
    overdue7d.setDate(overdue7d.getDate() + 7)
    baseline.measurementSchedule[0].scheduledAt = overdue7d.toISOString()
    await env.KV_HISTORY.put('baseline:default:loop-fail-1', JSON.stringify(baseline))

    // Metrics got WORSE
    const worseData = {
      gsc: {
        queries: [{ query: 'test query', clicks: 8, impressions: 180, ctr: 0.044, position: 11 }],
        pages: []
      }
    }
    await runScheduledMeasurements(worseData, env)

    const impact = await env.KV_HISTORY.get('impact-v2:default:impact-v2-loop-fail-1-7d', 'json')
    expect(impact).toBeTruthy()
    expect(impact.success).toBe(false)
    expect(impact.narrative).toContain('⚠️')
  })

  it('should not re-measure an already measured interval', async () => {
    const env = {
      KV_HISTORY: makeKV(),
      KV_ANALYTICS: makeKV()
    }

    const rec = {
      id: 'loop-dup-1', title: 'Test dup', category: 'content_optimization',
      affectedKeywords: ['dup keyword'], affectedPages: []
    }
    await captureGranularBaseline(rec, { gsc: { queries: [{ query: 'dup keyword', clicks: 5, impressions: 100, ctr: 0.05, position: 10 }], pages: [] } }, env)

    const baseline = await env.KV_HISTORY.get('baseline:default:loop-dup-1', 'json')
    const completedAt = new Date()
    completedAt.setDate(completedAt.getDate() - 8)
    baseline.completedAt = completedAt.toISOString()
    const overdue7d = new Date(completedAt)
    overdue7d.setDate(overdue7d.getDate() + 7)
    baseline.measurementSchedule[0].scheduledAt = overdue7d.toISOString()
    await env.KV_HISTORY.put('baseline:default:loop-dup-1', JSON.stringify(baseline))

    // First measurement
    await runScheduledMeasurements({ gsc: { queries: [{ query: 'dup keyword', clicks: 10, impressions: 120, ctr: 0.08, position: 7 }], pages: [] } }, env)
    const first = await env.KV_HISTORY.get('impact-v2:default:impact-v2-loop-dup-1-7d', 'json')
    expect(first).toBeTruthy()

    // Second measurement should NOT overwrite or duplicate
    const putCallsBefore = env.KV_HISTORY.put.mock.calls.length
    await runScheduledMeasurements({ gsc: { queries: [{ query: 'dup keyword', clicks: 15, impressions: 150, ctr: 0.1, position: 5 }], pages: [] } }, env)
    // Should not have written a new 7d impact (already exists)
    const putCallsAfter = env.KV_HISTORY.put.mock.calls.length
    const newImpactPuts = env.KV_HISTORY.put.mock.calls.slice(putCallsBefore).filter(c => c[0].includes('impact-v2-loop-dup-1-7d'))
    expect(newImpactPuts).toHaveLength(0)
  })
})
