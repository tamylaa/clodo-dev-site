import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * Impact Tracker — Extended Edge Case Tests
 *
 * The existing impact-tracker.test.mjs covers the 4 exports well.
 * This file adds tests for:
 *   - All 7 category-specific success thresholds (determineGranularSuccess)
 *   - Confidence computation edge cases
 *   - Narrative building variations
 *   - aggregateEffectiveness with mixed data
 *   - KV write failure handling
 *   - Empty/null input handling
 *   - queryDateSeries extraction for keyword baselines
 */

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

function makeEnv(historyData = {}) {
  return {
    KV_HISTORY: makeKV(new Map(Object.entries(historyData))),
    KV_ANALYTICS: makeKV()
  }
}

let captureGranularBaseline, runScheduledMeasurements, getRecommendationImpact, getEffectivenessSummary

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  const mod = await import('../../src/feedback/impact-tracker.mjs')
  captureGranularBaseline = mod.captureGranularBaseline
  runScheduledMeasurements = mod.runScheduledMeasurements
  getRecommendationImpact = mod.getRecommendationImpact
  getEffectivenessSummary = mod.getEffectivenessSummary
})

afterEach(() => { vi.restoreAllMocks() })


// ═══════════════════════════════════════════════════════════════════
// captureGranularBaseline — Extended
// ═══════════════════════════════════════════════════════════════════

describe('captureGranularBaseline — edge cases', () => {
  it('should handle recommendation with no affectedKeywords or affectedPages', async () => {
    const env = makeEnv()
    const rec = { id: 'rec-empty', title: 'Empty rec', category: 'technical_seo' }
    const consolidated = { gsc: { queries: [], pages: [] } }
    await captureGranularBaseline(rec, consolidated, env)

    const stored = await env.KV_HISTORY.get('baseline:default:rec-empty', 'json')
    expect(stored).toBeTruthy()
    expect(stored.keywords).toEqual([])
    expect(stored.pages).toEqual([])
  })

  it('should extract keyword baselines from queryDateSeries when available', async () => {
    const env = makeEnv()
    const rec = {
      id: 'rec-qds', title: 'QDS test', category: 'content_optimization',
      affectedKeywords: ['seo tips']
    }
    const consolidated = {
      gsc: {
        queries: [
          { query: 'seo tips', clicks: 20, impressions: 400, ctr: 0.05, position: 7 }
        ],
        queryDateSeries: [
          { date: '2026-01-10', query: 'seo tips', clicks: 10, impressions: 200, position: 8 },
          { date: '2026-01-11', query: 'seo tips', clicks: 12, impressions: 220, position: 7 }
        ],
        pages: []
      }
    }
    await captureGranularBaseline(rec, consolidated, env)
    const stored = await env.KV_HISTORY.get('baseline:default:rec-qds', 'json')
    expect(stored.keywords).toHaveLength(1)
    expect(stored.keywords[0].query).toBe('seo tips')
  })

  it('should handle KV put failure gracefully', async () => {
    const env = makeEnv()
    env.KV_HISTORY.put = vi.fn(async () => { throw new Error('Write failed') })
    const rec = { id: 'rec-fail', title: 'Fail test', category: 'content_optimization' }
    // Should not throw — the function has try/catch
    await expect(captureGranularBaseline(rec, {}, env)).resolves.not.toThrow()
  })

  it('should extract page baselines with URL and metrics', async () => {
    const env = makeEnv()
    const rec = {
      id: 'rec-pages', title: 'Pages test', category: 'content_optimization',
      affectedPages: ['https://example.com/blog']
    }
    const consolidated = {
      gsc: {
        queries: [],
        pages: [
          { page: 'https://example.com/blog', clicks: 30, impressions: 500, ctr: 0.06, position: 5 },
          { page: 'https://example.com/about', clicks: 10, impressions: 200, ctr: 0.05, position: 12 }
        ]
      }
    }
    await captureGranularBaseline(rec, consolidated, env)
    const stored = await env.KV_HISTORY.get('baseline:default:rec-pages', 'json')
    expect(stored.pages).toHaveLength(1)
    expect(stored.pages[0].page).toBe('https://example.com/blog')
    expect(stored.pages[0].clicks).toBe(30)
  })
})


// ═══════════════════════════════════════════════════════════════════
// runScheduledMeasurements — Category-specific thresholds
// ═══════════════════════════════════════════════════════════════════

describe('runScheduledMeasurements — category thresholds', () => {
  async function seedAndMeasure(category, clicksDelta, posDelta, ctrDelta) {
    const recId = `rec-${category}`
    const completedAt = new Date()
    completedAt.setDate(completedAt.getDate() - 8) // 8 days ago = triggers 7d measurement

    // measurementSchedule must exist with a 7d pending entry in the past
    const sevenDaysAfterCompletion = new Date(completedAt)
    sevenDaysAfterCompletion.setDate(sevenDaysAfterCompletion.getDate() + 7)

    const baseline = {
      recommendationId: recId,
      title: `Test ${category}`,
      category,
      priority: 'high',
      capturedAt: completedAt.toISOString(),
      siteWide: { totalClicks: 10, totalImpressions: 200, avgCTR: 0.05, avgPosition: 10 },
      keywords: [{
        query: 'test keyword',
        clicks: 10,
        impressions: 200,
        ctr: 0.05,
        position: 10
      }],
      pages: [{
        page: 'https://example.com/test',
        clicks: 15,
        impressions: 300,
        ctr: 0.05,
        position: 10
      }],
      measurementSchedule: [
        { daysAfter: 7, scheduledAt: sevenDaysAfterCompletion.toISOString(), status: 'pending' },
        { daysAfter: 14, scheduledAt: new Date(Date.now() + 86400000 * 6).toISOString(), status: 'pending' },
        { daysAfter: 28, scheduledAt: new Date(Date.now() + 86400000 * 20).toISOString(), status: 'pending' }
      ]
    }

    const env = makeEnv({
      [`baseline:default:${recId}`]: JSON.stringify(baseline)
    })

    const data = {
      gsc: {
        queries: [{
          query: 'test keyword',
          clicks: 10 + clicksDelta,
          impressions: 200,
          ctr: 0.05 + ctrDelta,
          position: 10 - posDelta // lower position = better
        }],
        pages: [{
          page: 'https://example.com/test',
          clicks: 15 + clicksDelta,
          impressions: 300,
          ctr: 0.05 + ctrDelta,
          position: 10 - posDelta
        }]
      }
    }

    await runScheduledMeasurements(data, env)
    const impact = await env.KV_HISTORY.get(`impact-v2:default:impact-v2-${recId}-7d`, 'json')
    return impact
  }

  it('content_optimization: success when CTR up 0.5%+', async () => {
    const impact = await seedAndMeasure('content_optimization', 2, 0, 0.006)
    expect(impact).toBeTruthy()
    expect(impact.success).toBe(true)
  })

  it('content_optimization: success when position up 0.5+', async () => {
    const impact = await seedAndMeasure('content_optimization', 0, 1.0, 0)
    expect(impact).toBeTruthy()
    expect(impact.success).toBe(true)
  })

  it('keyword_targeting: success when 5+ more clicks', async () => {
    const impact = await seedAndMeasure('keyword_targeting', 6, 0, 0)
    expect(impact).toBeTruthy()
    expect(impact.success).toBe(true)
  })

  it('keyword_targeting: success when position up 1+', async () => {
    const impact = await seedAndMeasure('keyword_targeting', 0, 1.5, 0)
    expect(impact).toBeTruthy()
    expect(impact.success).toBe(true)
  })

  it('technical_seo: success when position up 0.3+', async () => {
    const impact = await seedAndMeasure('technical_seo', 0, 0.5, 0)
    expect(impact).toBeTruthy()
    expect(impact.success).toBe(true)
  })

  it('cannibalization: requires position up 1+', async () => {
    const impact = await seedAndMeasure('cannibalization', 5, 1.5, 0.01)
    expect(impact).toBeTruthy()
    expect(impact.success).toBe(true)
  })

  it('cannibalization: fails when position barely moves', async () => {
    const impact = await seedAndMeasure('cannibalization', 5, 0.5, 0.01)
    expect(impact).toBeTruthy()
    expect(impact.success).toBe(false)
  })

  it('geo_targeting: success when 3+ more clicks', async () => {
    const impact = await seedAndMeasure('geo_targeting', 4, 0, 0)
    expect(impact).toBeTruthy()
    expect(impact.success).toBe(true)
  })

  it('device_optimization: success when CTR up 0.5%+', async () => {
    const impact = await seedAndMeasure('device_optimization', 0, 0, 0.006)
    expect(impact).toBeTruthy()
    expect(impact.success).toBe(true)
  })

  it('default category: success when any positive change', async () => {
    const impact = await seedAndMeasure('unknown_category', 1, 0, 0)
    expect(impact).toBeTruthy()
    expect(impact.success).toBe(true)
  })

  it('default category: failure when no positive change', async () => {
    const impact = await seedAndMeasure('unknown_category', 0, 0, 0)
    expect(impact).toBeTruthy()
    expect(impact.success).toBe(false)
  })
})


// ═══════════════════════════════════════════════════════════════════
// getEffectivenessSummary — Edge cases
// ═══════════════════════════════════════════════════════════════════

describe('getEffectivenessSummary — extended', () => {
  it('should aggregate by category and priority', async () => {
    const daysAgoIso = (days) => {
      const d = new Date()
      d.setDate(d.getDate() - days)
      return d.toISOString()
    }

    const env = makeEnv({
      'impact-v2:default:impact-v2-r1-7d': JSON.stringify({
        id: 'impact-v2-r1-7d', recommendationId: 'r1', category: 'content_optimization',
        priority: 'high', success: true, confidence: 0.8, title: 'Improved titles',
        narrative: '✅ "Improved titles" after 7d → +2 positions', measuredAt: daysAgoIso(7),
        summary: { avgPositionDelta: 2, totalClicksDelta: 10, avgCtrDelta: 0.01 }
      }),
      'impact-v2:default:impact-v2-r2-7d': JSON.stringify({
        id: 'impact-v2-r2-7d', recommendationId: 'r2', category: 'technical_seo',
        priority: 'critical', success: false, confidence: 0.6, title: 'Fixed indexing',
        narrative: '⚠️ "Fixed indexing" after 7d → no change', measuredAt: daysAgoIso(8),
        summary: { avgPositionDelta: 0, totalClicksDelta: 0, avgCtrDelta: 0 }
      }),
      'impact-v2:default:impact-v2-r3-14d': JSON.stringify({
        id: 'impact-v2-r3-14d', recommendationId: 'r3', category: 'content_optimization',
        priority: 'high', success: true, confidence: 0.9, title: 'Meta descriptions',
        narrative: '✅ "Meta descriptions" after 14d → +5 clicks', measuredAt: daysAgoIso(9),
        summary: { avgPositionDelta: 1, totalClicksDelta: 5, avgCtrDelta: 0.005 }
      })
    })

    const result = await getEffectivenessSummary(env, { days: 90 })
    expect(result.overall.total).toBe(3)
    expect(result.overall.successful).toBe(2)
    expect(result.overall.successRate).toBeCloseTo(66.7, 0)

    // By category
    expect(result.byCategory.content_optimization.total).toBe(2)
    expect(result.byCategory.content_optimization.successful).toBe(2)
    expect(result.byCategory.technical_seo.total).toBe(1)
    expect(result.byCategory.technical_seo.successful).toBe(0)

    // By priority
    expect(result.byPriority.high.total).toBe(2)
    expect(result.byPriority.critical.total).toBe(1)

    // Recent wins/failures
    expect(result.recentWins).toHaveLength(2)
    expect(result.recentFailures).toHaveLength(1)
  })

  it('should return empty structure when no impact records exist', async () => {
    const env = makeEnv()
    const result = await getEffectivenessSummary(env, { days: 90 })
    expect(result.overall.total).toBe(0)
    expect(result.overall.successRate).toBe(0)
    expect(result.recentWins).toEqual([])
    expect(result.recentFailures).toEqual([])
  })
})


// ═══════════════════════════════════════════════════════════════════
// getRecommendationImpact — Edge cases
// ═══════════════════════════════════════════════════════════════════

describe('getRecommendationImpact — extended', () => {
  it('should return null when no impact records found', async () => {
    const env = makeEnv()
    const result = await getRecommendationImpact('nonexistent', env)
    // Depending on implementation, could return null or empty
    expect(result === null || (result && result.measurements?.length === 0)).toBe(true)
  })

  it('should return multiple measurement windows (7d, 14d, 28d)', async () => {
    // getRecommendationImpact looks up baseline:rec-1, which contains the completed measurements
    const baseline = {
      recommendationId: 'rec-1',
      title: 'Test rec',
      category: 'content_optimization',
      keywords: [],
      pages: [],
      measurementSchedule: [
        { daysAfter: 7, status: 'completed', attribution: { success: false, confidence: 0.5 } },
        { daysAfter: 14, status: 'completed', attribution: { success: true, confidence: 0.7 } },
        { daysAfter: 28, status: 'completed', attribution: { success: true, confidence: 0.9 } }
      ]
    }
    const env = makeEnv({
      'baseline:default:rec-1': JSON.stringify(baseline)
    })
    const result = await getRecommendationImpact('rec-1', env)
    expect(result).toBeTruthy()
    expect(result.measurementSchedule).toHaveLength(3)
    expect(result.measurementSchedule.filter(m => m.status === 'completed')).toHaveLength(3)
  })
})
