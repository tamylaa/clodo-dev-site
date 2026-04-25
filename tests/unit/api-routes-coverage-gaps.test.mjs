import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * API Routes — Coverage Gap Tests
 *
 * Targets the top 20 uncovered branches in src/workers/routes/api-routes.mjs
 * identified by coverage analysis. Uses the same mock patterns as the
 * existing api-routes.test.mjs.
 *
 * ┌────┬──────────────────────────────────────────────────────────┬───────────┐
 * │  # │ Uncovered Branch                                        │ Lines     │
 * ├────┼──────────────────────────────────────────────────────────┼───────────┤
 * │  1 │ POST /api/actions/view/:id                              │ 236–244   │
 * │  2 │ POST /api/actions/act/:id + validateBody error          │ 247–256   │
 * │  3 │ POST /api/actions/complete/:id + granular baseline      │ 259–283   │
 * │  4 │ POST /api/actions/dismiss/:id                           │ 286–298   │
 * │  5 │ GET  /api/actions/impact (category + days params)       │ 301–307   │
 * │  6 │ handleActionRoutes catch → 500                          │ 314–318   │
 * │  7 │ POST /api/feedback/dismiss-checkin                      │ 405–415   │
 * │  8 │ POST /api/feedback/apply-to-similar                     │ 418–435   │
 * │  9 │ GET  /api/analytics-consolidated                        │ 468–476   │
 * │ 10 │ POST /api/analytics/analyze (Shopify SEO)               │ 513–619   │
 * │ 11 │ GET  /api/analytics/templates (Shopify templates)       │ 667–727   │
 * │ 12 │ GET  /api/ai/status                                     │ 921–924   │
 * │ 13 │ POST /api/ai/approve-rewrite + 404                      │ 1075–1115 │
 * │ 14 │ POST /api/ai/reject-rewrite + feedback                  │ 1118–1158 │
 * │ 15 │ GET  /api/ai/forecasts (normalizePredictions)           │ 1161–1173 │
 * │ 16 │ POST /api/ai/generate-forecasts                         │ 1176–1191 │
 * │ 17 │ POST /api/ai/generate-schema                            │ 1194–1212 │
 * │ 18 │ AI chat — user's own API key branch                     │ 1001–1003 │
 * │ 19 │ AI chat — Shopify shop context branch                   │ 945–978   │
 * │ 20 │ handleAIRoutes catch → 500                              │ 1217–1220 │
 * └────┴──────────────────────────────────────────────────────────┴───────────┘
 */

// ── Helpers (same patterns as api-routes.test.mjs) ───────────────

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

function makeEnv(analyticsData = {}, historyData = {}) {
  return {
    KV_ANALYTICS: makeKV(new Map(Object.entries(analyticsData))),
    KV_HISTORY: makeKV(new Map(Object.entries(historyData))),
    KV_NOTIFICATIONS: makeKV(),
    KV_CACHE: makeKV(),
    SITE_URL: 'https://example.com'
  }
}

function makeRequest(path, { method = 'GET', body, headers = {} } = {}) {
  const url = `http://localhost${path}`
  const h = new Headers(headers)
  if (body && !h.has('Content-Type')) h.set('Content-Type', 'application/json')
  const init = { method, headers: h }
  if (body) init.body = typeof body === 'string' ? body : JSON.stringify(body)
  return new Request(url, init)
}


// ═══════════════════════════════════════════════════════════════════
// Branches 1–6: handleActionRoutes — all POST routes + impact + error
// ═══════════════════════════════════════════════════════════════════

describe('handleActionRoutes — uncovered branches', () => {
  let handleActionRoutes
  let mockTracker

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()

    mockTracker = {
      getActiveRecommendations: vi.fn(async () => []),
      trackRecommendationViewed: vi.fn(async () => { }),
      trackActionTaken: vi.fn(async () => { }),
      trackActionCompleted: vi.fn(async () => { }),
      attachContract: vi.fn(async (id, contractDef, scope) => ({
        id: `contract-${id}`,
        kpi: contractDef.kpi,
        targetDelta: contractDef.targetDelta,
        windowDays: contractDef.windowDays,
        validationDueAt: '2026-05-01T00:00:00.000Z',
      })),
      markActionCompleted: vi.fn(async () => { }),
      updateRecommendationStatus: vi.fn(async () => { }),
      getImpactStatistics: vi.fn(async () => ({ totalActions: 5, completedActions: 3 })),
    }

    vi.doMock('../../src/ai/action-tracker.mjs', () => ({
      createActionTracker: vi.fn(() => mockTracker)
    }))

    vi.doMock('../../src/feedback/impact-tracker.mjs', () => ({
      captureGranularBaseline: vi.fn(async () => { }),
      getEffectivenessSummary: vi.fn(async () => ({ overall: {} })),
    }))

    const mod = await import('../../src/workers/routes/api-routes.mjs')
    handleActionRoutes = mod.handleActionRoutes
  })

  afterEach(() => { vi.restoreAllMocks() })

  // ── Branch 1: POST /api/actions/view/:id (L236–244) ──

  it('POST /api/actions/view/:id — tracks recommendation viewed', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/actions/view/rec-101', {
      method: 'POST',
      body: { contact: 'user@example.com' }
    })
    const res = await handleActionRoutes(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(mockTracker.trackRecommendationViewed).toHaveBeenCalledWith('rec-101', 'user@example.com')
  })

  it('POST /api/actions/view/:id — uses default contact when body is empty', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/actions/view/rec-102', {
      method: 'POST',
      body: {}
    })
    const res = await handleActionRoutes(req, env)
    expect(res.status).toBe(200)
    expect(mockTracker.trackRecommendationViewed).toHaveBeenCalledWith('rec-102', 'unknown')
  })

  // ── Branch 2: POST /api/actions/act/:id (L247–256) ──

  it('POST /api/actions/act/:id — tracks action taken with body data', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/actions/act/rec-201', {
      method: 'POST',
      body: { type: 'automated', description: 'Ran SEO audit script' }
    })
    const res = await handleActionRoutes(req, env)
    expect(res.status).toBe(200)
    expect(mockTracker.trackActionTaken).toHaveBeenCalledWith('rec-201', {
      type: 'automated',
      description: 'Ran SEO audit script'
    })
  })

  it('POST /api/actions/act/:id — uses defaults when body is minimal', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/actions/act/rec-202', {
      method: 'POST',
      body: {}
    })
    const res = await handleActionRoutes(req, env)
    expect(res.status).toBe(200)
    expect(mockTracker.trackActionTaken).toHaveBeenCalledWith('rec-202', {
      type: 'manual',
      description: ''
    })
  })

  // ── Branch 3: POST /api/actions/complete/:id (L259–283) ──

  it('POST /api/actions/complete/:id — marks action completed and captures baseline', async () => {
    const env = makeEnv({
      'latest-consolidated': JSON.stringify({ summary: { totalClicks: 100 } })
    })
    const req = makeRequest('/api/actions/complete/rec-301', {
      method: 'POST',
      body: { notes: 'All titles updated', completedAt: '2026-03-07T00:00:00Z' }
    })
    const res = await handleActionRoutes(req, env)
    expect(res.status).toBe(200)
    expect(mockTracker.markActionCompleted).toHaveBeenCalledWith(
      'rec-301', 'All titles updated', '2026-03-07T00:00:00Z'
    )
  })

  it('POST /api/actions/complete/:id — still succeeds when granular baseline fails', async () => {
    vi.resetModules()
    vi.clearAllMocks()

    vi.doMock('../../src/ai/action-tracker.mjs', () => ({
      createActionTracker: vi.fn(() => ({
        ...mockTracker,
        markActionCompleted: vi.fn(async () => { }),
      }))
    }))

    vi.doMock('../../src/feedback/impact-tracker.mjs', () => ({
      captureGranularBaseline: vi.fn(async () => { throw new Error('Baseline failed') }),
    }))

    const mod = await import('../../src/workers/routes/api-routes.mjs')
    handleActionRoutes = mod.handleActionRoutes

    const env = makeEnv({ 'latest-consolidated': JSON.stringify({}) })
    const req = makeRequest('/api/actions/complete/rec-302', {
      method: 'POST',
      body: { notes: '' }
    })
    const res = await handleActionRoutes(req, env)
    // Should still return 200 — baseline capture is non-critical
    expect(res.status).toBe(200)
  })

  // ── Branch 4: POST /api/actions/dismiss/:id (L286–298) ──

  it('POST /api/actions/dismiss/:id — dismisses with given reason', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/actions/dismiss/rec-401', {
      method: 'POST',
      body: { reason: 'already_done' }
    })
    const res = await handleActionRoutes(req, env)
    expect(res.status).toBe(200)
    expect(mockTracker.updateRecommendationStatus).toHaveBeenCalledWith('rec-401', expect.objectContaining({
      status: 'dismissed',
      reason: 'already_done'
    }))
  })

  it('POST /api/actions/dismiss/:id — uses default reason when body is empty', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/actions/dismiss/rec-402', {
      method: 'POST',
      body: {}
    })
    const res = await handleActionRoutes(req, env)
    expect(res.status).toBe(200)
    expect(mockTracker.updateRecommendationStatus).toHaveBeenCalledWith('rec-402', expect.objectContaining({
      reason: 'not_relevant'
    }))
  })

  it('POST /api/actions/apply/:id — marks completed and schedules verification contract', async () => {
    const env = makeEnv({
      'latest-consolidated': JSON.stringify({
        summary: { totalImpressions: 1200, totalClicks: 60, avgCTR: 0.05, avgPosition: 18.2 }
      })
    })

    const req = makeRequest('/api/actions/apply/rec-450', {
      method: 'POST',
      body: {
        shopId: 'store-1',
        field: 'meta_description',
        previousValue: 'old',
        newValue: 'new',
      }
    })

    const res = await handleActionRoutes(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()

    expect(mockTracker.trackActionTaken).toHaveBeenCalledWith('rec-450', expect.objectContaining({
      type: 'auto_apply'
    }))
    expect(mockTracker.trackActionCompleted).toHaveBeenCalledWith('rec-450', expect.objectContaining({
      source: 'auto_apply'
    }))
    expect(mockTracker.attachContract).toHaveBeenCalledWith(
      'rec-450',
      expect.objectContaining({ kpi: 'ctr', category: 'content_optimization' }),
      'store-1'
    )
    expect(body.verificationScheduled).toBe(true)
    expect(body.contract).toEqual(expect.objectContaining({
      id: 'contract-rec-450',
      kpi: 'ctr',
      windowDays: 14,
    }))
  })

  it('POST /api/actions/apply/:id — succeeds even if contract scheduling fails', async () => {
    mockTracker.attachContract = vi.fn(async () => {
      throw new Error('contract write failed')
    })

    const env = makeEnv()
    const req = makeRequest('/api/actions/apply/rec-451', {
      method: 'POST',
      body: {
        shopId: 'store-2',
        field: 'schema_markup',
        previousValue: '{}',
        newValue: '{"@context":"https://schema.org"}',
      }
    })

    const res = await handleActionRoutes(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.verificationScheduled).toBe(false)
    expect(body.contract).toBeNull()
  })

  // ── Branch 5: GET /api/actions/impact (L301–307) ──

  it('GET /api/actions/impact — returns impact statistics', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/actions/impact')
    const res = await handleActionRoutes(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.stats.totalActions).toBe(5)
    expect(mockTracker.getImpactStatistics).toHaveBeenCalledWith(null, 30)
  })

  it('GET /api/actions/impact — respects category and days params', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/actions/impact?category=content&days=60')
    const res = await handleActionRoutes(req, env)
    expect(res.status).toBe(200)
    expect(mockTracker.getImpactStatistics).toHaveBeenCalledWith('content', 60)
  })

  // ── Branch 6: handleActionRoutes catch block → 500 (L314–318) ──

  it('should return 500 when action tracker creation throws', async () => {
    vi.resetModules()
    vi.clearAllMocks()

    vi.doMock('../../src/ai/action-tracker.mjs', () => ({
      createActionTracker: vi.fn(() => { throw new Error('Tracker init failed') })
    }))

    const mod = await import('../../src/workers/routes/api-routes.mjs')
    handleActionRoutes = mod.handleActionRoutes

    const env = makeEnv()
    const req = makeRequest('/api/actions/recommendations')
    const res = await handleActionRoutes(req, env)
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error).toBe('Internal server error')
  })
})


// ═══════════════════════════════════════════════════════════════════
// Branches 7–8: handleFeedbackRoutes — dismiss-checkin + apply-to-similar
// ═══════════════════════════════════════════════════════════════════

describe('handleFeedbackRoutes — uncovered branches', () => {
  let handleFeedbackRoutes

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()

    vi.doMock('../../src/feedback/impact-tracker.mjs', () => ({
      getEffectivenessSummary: vi.fn(async () => ({})),
      getRecommendationImpact: vi.fn(async () => ({})),
    }))

    vi.doMock('../../src/feedback/quality-scorer.mjs', () => ({
      computeQualityScores: vi.fn(async () => ({})),
      loadLearningMemory: vi.fn(async () => null),
    }))

    const mod = await import('../../src/workers/routes/api-routes.mjs')
    handleFeedbackRoutes = mod.handleFeedbackRoutes
  })

  afterEach(() => { vi.restoreAllMocks() })

  // ── Branch 7: POST /api/feedback/dismiss-checkin (L405–415) ──

  it('POST /api/feedback/dismiss-checkin — stores dismissal in KV', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/feedback/dismiss-checkin', {
      method: 'POST',
      body: { checkInId: 'checkin-abc' }
    })
    const res = await handleFeedbackRoutes(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(env.KV_ANALYTICS.put).toHaveBeenCalledWith(
      'dismissed-checkins:default:checkin-abc',
      'true',
      expect.objectContaining({ expirationTtl: expect.any(Number) })
    )
  })

  it('POST /api/feedback/dismiss-checkin — returns 400 when checkInId is missing', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/feedback/dismiss-checkin', {
      method: 'POST',
      body: {}
    })
    const res = await handleFeedbackRoutes(req, env)
    expect(res.status).toBe(400)
  })

  it('POST /api/feedback/dismiss-checkin — returns 400 for invalid JSON', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/feedback/dismiss-checkin', {
      method: 'POST',
      body: 'not-json',
      headers: { 'Content-Type': 'text/plain' }
    })
    // Body won't parse as JSON → should get validation error
    const res = await handleFeedbackRoutes(req, env)
    expect(res.status).toBe(400)
  })

  // ── Branch 8: POST /api/feedback/apply-to-similar (L418–435) ──

  it('POST /api/feedback/apply-to-similar — stores learning in KV', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/feedback/apply-to-similar', {
      method: 'POST',
      body: {
        checkInId: 'checkin-xyz',
        recommendation: { title: 'Optimize images', priority: 'high' }
      }
    })
    const res = await handleFeedbackRoutes(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)

    // Verify KV write
    expect(env.KV_ANALYTICS.put).toHaveBeenCalledWith(
      'checkin-learning:default:checkin-xyz',
      expect.any(String),
      undefined
    )

    // Verify stored shape
    const storedValue = JSON.parse(env.KV_ANALYTICS.put.mock.calls.find(
      c => c[0] === 'checkin-learning:default:checkin-xyz'
    )[1])
    expect(storedValue.type).toBe('apply-to-similar')
    expect(storedValue.recommendation.title).toBe('Optimize images')
  })

  it('POST /api/feedback/apply-to-similar — returns 400 when checkInId is missing', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/feedback/apply-to-similar', {
      method: 'POST',
      body: { recommendation: {} }
    })
    const res = await handleFeedbackRoutes(req, env)
    expect(res.status).toBe(400)
  })
})


// ═══════════════════════════════════════════════════════════════════
// Branch 9: handleAnalyticsAPI — /api/analytics-consolidated
// ═══════════════════════════════════════════════════════════════════

describe('handleAnalyticsAPI — uncovered branches', () => {
  let handleAnalyticsAPI

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()

    vi.doMock('../../src/ai/ai-engine-client.mjs', () => ({
      createAiEngineClient: vi.fn(() => ({
        enabled: false,
        isAvailable: vi.fn(async () => false)
      }))
    }))

    vi.doMock('../../src/feedback/impact-tracker.mjs', () => ({
      getEffectivenessSummary: vi.fn(async () => ({ overall: {} }))
    }))

    const mod = await import('../../src/workers/routes/api-routes.mjs')
    handleAnalyticsAPI = mod.handleAnalyticsAPI
  })

  afterEach(() => { vi.restoreAllMocks() })

  // ── Branch 9: GET /api/analytics-consolidated (L468–476) ──

  it('GET /api/analytics-consolidated — returns consolidated data without wrapper', async () => {
    const env = makeEnv({
      'latest-consolidated': JSON.stringify({ summary: { totalClicks: 250 } })
    })
    const req = makeRequest('/api/analytics-consolidated')
    const res = await handleAnalyticsAPI(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    // This endpoint returns data directly (no { success, data } wrapper)
    expect(body.consolidatedData.summary.totalClicks).toBe(250)
    // Should have 1-hour cache
    expect(res.headers.get('Cache-Control')).toContain('max-age=3600')
  })
})


// ═══════════════════════════════════════════════════════════════════
// Branches 10–11: Shopify analysis + templates
// ═══════════════════════════════════════════════════════════════════

describe('handleAnalyticsAPI — Shopify routes', () => {
  let handleAnalyticsAPI

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()

    vi.doMock('../../src/ai/ai-engine-client.mjs', () => ({
      createAiEngineClient: vi.fn(() => ({
        enabled: false,
        isAvailable: vi.fn(async () => false)
      }))
    }))

    vi.doMock('../../src/feedback/impact-tracker.mjs', () => ({
      getEffectivenessSummary: vi.fn(async () => ({ overall: {} }))
    }))

    vi.doMock('../../src/ai/recommendation-engine-v2.mjs', () => ({
      generateRecommendations: vi.fn(async () => ({
        recommendations: [{ id: 'r1', title: 'Fix titles' }],
        insights: ['insight1']
      })),
      createTrackedRecommendations: vi.fn((recs) => recs)
    }))

    const mod = await import('../../src/workers/routes/api-routes.mjs')
    handleAnalyticsAPI = mod.handleAnalyticsAPI
  })

  afterEach(() => { vi.restoreAllMocks() })

  // ── Branch 10: POST /api/analytics/analyze (L513–619) ──

  it('POST /api/analytics/analyze — processes Shopify products and returns recommendations', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/analytics/analyze', {
      method: 'POST',
      body: {
        shop: 'test-store.myshopify.com',
        requestType: 'shopify-seo-analysis',
        products: [
          {
            handle: 'cool-widget',
            title: 'Cool Widget',
            metafields_global_title_tag: 'Cool Widget - Best Price',
            metafields_global_description_tag: 'Buy the best cool widget at great prices. This premium widget is the top rated product in category.',
            body_html: '<p>' + 'Lorem ipsum dolor sit amet. '.repeat(50) + '</p>',
            images: [{ alt: 'Widget photo' }, { alt: '' }]
          }
        ],
        pages: [
          {
            handle: 'about-us',
            title: 'About Us',
            body_html: '<p>' + 'About our company. '.repeat(30) + '</p>',
            metafield: { description_tag: 'Learn about our company and mission. We are the best at what we do and strive to deliver value.' }
          }
        ]
      }
    })
    const res = await handleAnalyticsAPI(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.recommendations).toHaveLength(1)
    expect(body.shop).toBe('test-store.myshopify.com')
    expect(body.pagesAnalyzed).toBe(2)
    expect(body.summary).toBeTruthy()
  })

  it('POST /api/analytics/analyze — returns fallback when AI analysis fails', async () => {
    vi.resetModules()
    vi.clearAllMocks()

    vi.doMock('../../src/ai/ai-engine-client.mjs', () => ({
      createAiEngineClient: vi.fn(() => ({ enabled: false }))
    }))
    vi.doMock('../../src/feedback/impact-tracker.mjs', () => ({
      getEffectivenessSummary: vi.fn(async () => ({}))
    }))
    vi.doMock('../../src/ai/recommendation-engine-v2.mjs', () => ({
      generateRecommendations: vi.fn(async () => { throw new Error('AI unavailable') }),
      createTrackedRecommendations: vi.fn((recs) => recs)
    }))

    const mod = await import('../../src/workers/routes/api-routes.mjs')
    handleAnalyticsAPI = mod.handleAnalyticsAPI

    const env = makeEnv()
    const req = makeRequest('/api/analytics/analyze', {
      method: 'POST',
      body: {
        shop: 'fail-store.myshopify.com',
        requestType: 'shopify-seo-analysis',
        products: [{ handle: 'p1', title: 'P1', images: [] }]
      }
    })
    const res = await handleAnalyticsAPI(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.provider).toBe('local-fallback')
    expect(body.error).toContain('temporarily unavailable')
  })

  it('POST /api/analytics/analyze — returns 400 for invalid body', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/analytics/analyze', {
      method: 'POST',
      body: { requestType: 'wrong-type' } // missing shop, wrong requestType
    })
    const res = await handleAnalyticsAPI(req, env)
    expect(res.status).toBe(400)
  })

  // ── Branch 11: GET /api/analytics/templates (L667–727) ──

  it('GET /api/analytics/templates — returns generated templates with X-Shop header', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/analytics/templates', {
      headers: { 'X-Shop': 'template-store.myshopify.com' }
    })
    const res = await handleAnalyticsAPI(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.templates).toHaveLength(2)
    expect(body.templates[0].entityType).toBe('product')
    expect(body.templates[1].entityType).toBe('page')
    expect(body.stats.ready).toBe(true)
  })

  it('GET /api/analytics/templates — returns 400 when X-Shop header is missing', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/analytics/templates')
    const res = await handleAnalyticsAPI(req, env)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toContain('X-Shop')
  })

  it('GET /api/analytics/templates — returns cached templates when available', async () => {
    const cached = JSON.stringify({ templates: [{ id: 'cached-1' }], stats: { ready: true, totalRecords: 1, minimumRequired: 5 } })
    const env = makeEnv()
    env.KV_CACHE.__store.set('shopify-templates:cached-store.myshopify.com', cached)
    const req = makeRequest('/api/analytics/templates', {
      headers: { 'X-Shop': 'cached-store.myshopify.com' }
    })
    const res = await handleAnalyticsAPI(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.templates).toHaveLength(1)
    expect(body.templates[0].id).toBe('cached-1')
  })
})


// ═══════════════════════════════════════════════════════════════════
// Branches 12–20: handleAIRoutes — status, approve, reject,
//   forecasts, schema, user-key, shop-context, catch
// ═══════════════════════════════════════════════════════════════════

describe('handleAIRoutes — uncovered branches', () => {
  let handleAIRoutes

  function setupWithAI(overrides = {}) {
    return async () => {
      vi.resetModules()
      vi.clearAllMocks()

      vi.doMock('../../src/ai/ai-engine-client.mjs', () => ({
        createAiEngineClient: vi.fn(() => ({
          enabled: true,
          isAvailable: vi.fn(async () => true),
          converse: vi.fn(async () => ({ response: 'OK' })),
          getStatus: vi.fn(async () => ({ available: true, provider: 'openai' })),
          getCapabilities: vi.fn(async () => ({ capabilities: ['chat', 'schema'] })),
          generateSchema: vi.fn(async () => ({
            schemas: [{ '@type': 'Article', name: 'Test' }],
            pagesProcessed: 1
          })),
          ...overrides
        }))
      }))

      vi.doMock('../../src/ai/analytics-orchestrator.mjs', () => ({
        createAnalyticsOrchestrator: vi.fn(() => ({
          runContentRewrites: vi.fn(async () => ({ rewrites: [] })),
          runPredictiveAnalysis: vi.fn(async () => ({
            aiForecasts: { trend: 'up' },
            predictions: { clicks: { forecast: [{ value: 100 }, { value: 120 }], confidence: 0.8 } },
            opportunities: [{ keyword: 'seo' }]
          }))
        }))
      }))

      const mod = await import('../../src/workers/routes/api-routes.mjs')
      handleAIRoutes = mod.handleAIRoutes
    }
  }

  afterEach(() => { vi.restoreAllMocks() })

  // ── Branch 12: GET /api/ai/status (L921–924) ──

  it('GET /api/ai/status — returns AI engine status', async () => {
    await setupWithAI()()
    const env = makeEnv()
    const req = makeRequest('/api/ai/status')
    const res = await handleAIRoutes(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.available).toBe(true)
    expect(body.provider).toBe('openai')
  })

  // ── Branch 13: POST /api/ai/approve-rewrite (L1075–1115) ──

  it('POST /api/ai/approve-rewrite — approves and creates action item', async () => {
    await setupWithAI()()
    const env = makeEnv({
      'latest-content-rewrites': JSON.stringify({
        rewrites: [
          { id: 'rw-1', url: '/page-a', field: 'title', before: 'Old', after: 'New' },
          { id: 'rw-2', url: '/page-b', field: 'description', before: 'Old desc', after: 'New desc' }
        ]
      })
    })
    const req = makeRequest('/api/ai/approve-rewrite', {
      method: 'POST',
      body: { rewriteId: 'rw-1' }
    })
    const res = await handleAIRoutes(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)

    // Verify rewrite was updated in KV
    const putCalls = env.KV_ANALYTICS.put.mock.calls
    const rewritesPut = putCalls.find(c => c[0] === 'latest-content-rewrites')
    expect(rewritesPut).toBeTruthy()
    const savedRewrites = JSON.parse(rewritesPut[1])
    expect(savedRewrites.rewrites[0].status).toBe('approved')

    // Verify action item was created
    const actionsPut = putCalls.find(c => c[0] === 'latest-actions')
    expect(actionsPut).toBeTruthy()
    const savedActions = JSON.parse(actionsPut[1])
    expect(savedActions.actions[0].type).toBe('approved_rewrite')
  })

  it('POST /api/ai/approve-rewrite — returns 404 when rewrite not found', async () => {
    await setupWithAI()()
    const env = makeEnv({
      'latest-content-rewrites': JSON.stringify({ rewrites: [{ id: 'rw-other' }] })
    })
    const req = makeRequest('/api/ai/approve-rewrite', {
      method: 'POST',
      body: { rewriteId: 'nonexistent' }
    })
    const res = await handleAIRoutes(req, env)
    expect(res.status).toBe(404)
  })

  it('POST /api/ai/approve-rewrite — returns 400 when rewriteId is missing', async () => {
    await setupWithAI()()
    const env = makeEnv()
    const req = makeRequest('/api/ai/approve-rewrite', {
      method: 'POST',
      body: {}
    })
    const res = await handleAIRoutes(req, env)
    expect(res.status).toBe(400)
  })

  // ── Branch 14: POST /api/ai/reject-rewrite (L1118–1158) ──

  it('POST /api/ai/reject-rewrite — rejects rewrite with feedback', async () => {
    await setupWithAI()()
    const env = makeEnv({
      'latest-content-rewrites': JSON.stringify({
        rewrites: [{ id: 'rw-r1', url: '/page-x', status: 'pending' }]
      })
    })
    const req = makeRequest('/api/ai/reject-rewrite', {
      method: 'POST',
      body: { rewriteId: 'rw-r1', feedback: 'Too aggressive change' }
    })
    const res = await handleAIRoutes(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.message).toContain('with feedback')

    const putCalls = env.KV_ANALYTICS.put.mock.calls
    const rewritesPut = putCalls.find(c => c[0] === 'latest-content-rewrites')
    const saved = JSON.parse(rewritesPut[1])
    expect(saved.rewrites[0].status).toBe('rejected')
    expect(saved.rewrites[0].rejectionFeedback).toBe('Too aggressive change')
  })

  it('POST /api/ai/reject-rewrite — rejects without feedback', async () => {
    await setupWithAI()()
    const env = makeEnv({
      'latest-content-rewrites': JSON.stringify({
        rewrites: [{ id: 'rw-r2', url: '/page-y' }]
      })
    })
    const req = makeRequest('/api/ai/reject-rewrite', {
      method: 'POST',
      body: { rewriteId: 'rw-r2' }
    })
    const res = await handleAIRoutes(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.message).toBe('Rewrite rejected')
  })

  it('POST /api/ai/reject-rewrite — returns 404 when rewrite not found', async () => {
    await setupWithAI()()
    const env = makeEnv({
      'latest-content-rewrites': JSON.stringify({ rewrites: [] })
    })
    const req = makeRequest('/api/ai/reject-rewrite', {
      method: 'POST',
      body: { rewriteId: 'nonexistent' }
    })
    const res = await handleAIRoutes(req, env)
    expect(res.status).toBe(404)
  })

  // ── Branch 15: GET /api/ai/forecasts (L1161–1173) — tests normalizePredictions ──

  it('GET /api/ai/forecasts — returns stored forecasts with normalized predictions', async () => {
    await setupWithAI()()
    const env = makeEnv({
      'latest-predictions': JSON.stringify({
        aiForecasts: { trend: 'improving', generatedAt: '2026-03-01T00:00:00Z' },
        predictions: {
          clicks: {
            forecast: [{ value: 100 }, { value: 130 }],
            confidence: 0.85,
            trendStrength: 'strong'
          },
          ctr: {
            forecast: [{ value: 0.024 }, { value: 0.031 }],
            confidence: 0.7,
            trendStrength: 'moderate'
          },
          position: {
            forecast: [{ value: 12.5 }, { value: 10.2 }],
            confidence: 0.6,
            trendStrength: 'improving'
          }
        },
        opportunities: [{ keyword: 'seo tools' }],
        generatedAt: '2026-03-01T00:00:00Z'
      })
    })
    const req = makeRequest('/api/ai/forecasts')
    const res = await handleAIRoutes(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.hasData).toBe(true)
    expect(body.forecasts.trend).toBe('improving')
    expect(body.opportunities).toHaveLength(1)

    // Verify normalizePredictions output
    const predictions = body.predictions
    expect(predictions).toHaveLength(3)

    // Clicks: general metric, rounded
    const clicks = predictions.find(p => p.keyword === 'clicks')
    expect(clicks.currentValue).toBe(100)
    expect(clicks.predictedValue).toBe(130)
    expect(clicks.changePercent).toBe(30)
    expect(clicks.displaySuffix).toBe('')
    expect(clicks.invertSentiment).toBe(false)

    // CTR: ratio metric, converted to %
    const ctr = predictions.find(p => p.keyword === 'ctr')
    expect(ctr.currentValue).toBe(2.4)
    expect(ctr.predictedValue).toBe(3.1)
    expect(ctr.displaySuffix).toBe('%')

    // Position: lower-is-better, 1 decimal
    const position = predictions.find(p => p.keyword === 'position')
    expect(position.currentValue).toBe(12.5)
    expect(position.predictedValue).toBe(10.2)
    expect(position.invertSentiment).toBe(true)
  })

  it('GET /api/ai/forecasts — returns null predictions when none stored', async () => {
    await setupWithAI()()
    const env = makeEnv() // no predictions in KV
    const req = makeRequest('/api/ai/forecasts')
    const res = await handleAIRoutes(req, env)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.forecasts).toBeNull()
    expect(body.predictions).toBeNull()
    expect(body.hasData).toBe(false)
  })

  it('GET /api/ai/forecasts — handles predictions already in array format', async () => {
    await setupWithAI()()
    const env = makeEnv({
      'latest-predictions': JSON.stringify({
        predictions: [{ metric: 'Clicks', currentValue: 50, predictedValue: 60 }],
        generatedAt: '2026-03-01T00:00:00Z'
      })
    })
    const req = makeRequest('/api/ai/forecasts')
    const res = await handleAIRoutes(req, env)
    const body = await res.json()
    // Already an array → returned as-is
    expect(body.predictions).toHaveLength(1)
    expect(body.predictions[0].metric).toBe('Clicks')
  })

  it('GET /api/ai/forecasts — normalizePredictions handles zero current value', async () => {
    await setupWithAI()()
    const env = makeEnv({
      'latest-predictions': JSON.stringify({
        predictions: {
          clicks: {
            forecast: [{ value: 0 }, { value: 50 }],
            confidence: 0.5
          }
        }
      })
    })
    const req = makeRequest('/api/ai/forecasts')
    const res = await handleAIRoutes(req, env)
    const body = await res.json()
    const clicks = body.predictions[0]
    expect(clicks.currentValue).toBe(0)
    expect(clicks.predictedValue).toBe(50)
    expect(clicks.changePercent).toBe(100) // 0→positive = 100%
  })

  // ── Branch 16: POST /api/ai/generate-forecasts (L1176–1191) ──

  it('POST /api/ai/generate-forecasts — triggers forecast generation', async () => {
    await setupWithAI()()
    const env = makeEnv()
    const req = makeRequest('/api/ai/generate-forecasts', { method: 'POST' })
    const res = await handleAIRoutes(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.message).toContain('successfully')
    expect(body.forecasts).toBeTruthy()
    expect(body.opportunities).toBeTruthy()
  })

  it('POST /api/ai/generate-forecasts — returns 503 when AI not enabled', async () => {
    vi.resetModules()
    vi.clearAllMocks()
    vi.doMock('../../src/ai/ai-engine-client.mjs', () => ({
      createAiEngineClient: vi.fn(() => ({ enabled: false }))
    }))
    const mod = await import('../../src/workers/routes/api-routes.mjs')
    handleAIRoutes = mod.handleAIRoutes

    const env = makeEnv()
    const req = makeRequest('/api/ai/generate-forecasts', { method: 'POST' })
    const res = await handleAIRoutes(req, env)
    expect(res.status).toBe(503)
  })

  // ── Branch 17: POST /api/ai/generate-schema (L1194–1212) ──

  it('POST /api/ai/generate-schema — generates schema for pages', async () => {
    await setupWithAI()()
    const env = makeEnv()
    const req = makeRequest('/api/ai/generate-schema', {
      method: 'POST',
      body: {
        pages: [{ url: 'https://example.com/about', title: 'About Us' }],
        schemaTypes: ['Article'],
        enhance: true
      }
    })
    const res = await handleAIRoutes(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.schemas).toHaveLength(1)
  })

  it('POST /api/ai/generate-schema — returns 400 for empty pages array', async () => {
    await setupWithAI()()
    const env = makeEnv()
    const req = makeRequest('/api/ai/generate-schema', {
      method: 'POST',
      body: { pages: [] }
    })
    const res = await handleAIRoutes(req, env)
    expect(res.status).toBe(400)
  })

  it('POST /api/ai/generate-schema — returns 502 when AI returns null', async () => {
    await setupWithAI({ generateSchema: vi.fn(async () => null) })()
    const env = makeEnv()
    const req = makeRequest('/api/ai/generate-schema', {
      method: 'POST',
      body: { pages: [{ url: 'https://example.com/test' }] }
    })
    const res = await handleAIRoutes(req, env)
    expect(res.status).toBe(502)
  })

  it('POST /api/ai/generate-schema — returns 503 when AI not enabled', async () => {
    vi.resetModules()
    vi.clearAllMocks()
    vi.doMock('../../src/ai/ai-engine-client.mjs', () => ({
      createAiEngineClient: vi.fn(() => ({ enabled: false }))
    }))
    const mod = await import('../../src/workers/routes/api-routes.mjs')
    handleAIRoutes = mod.handleAIRoutes

    const env = makeEnv()
    const req = makeRequest('/api/ai/generate-schema', {
      method: 'POST',
      body: { pages: [{ url: 'https://example.com/x' }] }
    })
    const res = await handleAIRoutes(req, env)
    expect(res.status).toBe(503)
  })

  // ── Branch 18: AI chat — user's own API key (L1001–1003) ──

  it('POST /api/ai/chat — routes to direct OpenAI when user API key is present', async () => {
    const converseMock = vi.fn(async () => ({ response: 'From platform AI' }))
    vi.resetModules()
    vi.clearAllMocks()

    vi.doMock('../../src/ai/ai-engine-client.mjs', () => ({
      createAiEngineClient: vi.fn(() => ({
        enabled: true,
        isAvailable: vi.fn(async () => true),
        converse: converseMock
      }))
    }))

    const mod = await import('../../src/workers/routes/api-routes.mjs')
    handleAIRoutes = mod.handleAIRoutes

    const env = makeEnv({ 'latest-consolidated': JSON.stringify({}) })
    const req = makeRequest('/api/ai/chat', {
      method: 'POST',
      body: { message: 'How are my rankings?' }
    })
    // Simulate middleware setting the user's API key
    req._userAiApiKey = 'sk-test-user-key-12345'

    const res = await handleAIRoutes(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    // The user-key branch was taken — the platform AI engine converse was NOT called
    expect(converseMock).not.toHaveBeenCalled()
    // _directOpenAIChat was invoked (source is either 'user-openai-key' or 'error' depending on AIProvider availability)
    expect(body.source).toBeDefined()
    expect(body.source).not.toBe('platform')
  })

  // ── Branch 19: AI chat — Shopify shop context (L945–978) ──

  it('POST /api/ai/chat — uses Shopify shop context when present', async () => {
    let capturedContext
    vi.resetModules()
    vi.clearAllMocks()

    vi.doMock('../../src/ai/ai-engine-client.mjs', () => ({
      createAiEngineClient: vi.fn(() => ({
        enabled: true,
        isAvailable: vi.fn(async () => true),
        converse: vi.fn(async (msg, ctx) => {
          capturedContext = ctx
          return { response: 'Shopify analysis complete.' }
        })
      }))
    }))

    const mod = await import('../../src/workers/routes/api-routes.mjs')
    handleAIRoutes = mod.handleAIRoutes

    const env = makeEnv()
    const req = makeRequest('/api/ai/chat', {
      method: 'POST',
      body: {
        message: 'Analyze my store',
        shopContext: {
          shop: 'my-store.myshopify.com',
          summary: { totalProducts: 50 },
          recommendations: [{ title: 'Fix images', category: 'content', priority: 'high', status: 'active' }],
          pages: [{ url: '/products/test', title: 'Test Product', wordCount: 200 }],
          patterns: ['missing-alt-text'],
          brokenLinks: ['/dead-link']
        }
      }
    })
    // Simulate middleware setting Shopify plan context
    req._shopifyPlanContext = { planId: 'growth', shop: 'my-store.myshopify.com' }

    const res = await handleAIRoutes(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)

    // Verify Shopify context was passed (not global KV data)
    expect(capturedContext.shop).toBe('my-store.myshopify.com')
    expect(capturedContext.plan).toBe('growth')
    expect(capturedContext.recommendations).toHaveLength(1)
    expect(capturedContext.contentPages).toHaveLength(1)
    expect(capturedContext.patterns).toHaveLength(1)
    expect(capturedContext.brokenLinks).toHaveLength(1)
  })

  // ── Branch 20: handleAIRoutes catch block → 500 (L1217–1220) ──

  it('should return 500 when AI engine import throws', async () => {
    vi.resetModules()
    vi.clearAllMocks()

    vi.doMock('../../src/ai/ai-engine-client.mjs', () => ({
      createAiEngineClient: vi.fn(() => { throw new Error('Module init explosion') })
    }))

    const mod = await import('../../src/workers/routes/api-routes.mjs')
    handleAIRoutes = mod.handleAIRoutes

    const env = makeEnv()
    const req = makeRequest('/api/ai/status')
    const res = await handleAIRoutes(req, env)
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error).toBe('Internal server error')
  })

  it('should return 404 for unknown AI route', async () => {
    await setupWithAI()()
    const env = makeEnv()
    const req = makeRequest('/api/ai/nonexistent-route')
    const res = await handleAIRoutes(req, env)
    expect(res.status).toBe(404)
  })
})


// ═══════════════════════════════════════════════════════════════════
// Bonus: normalizeRewrites + normalizePredictions edge cases
// (accessed via exported function and route respectively)
// ═══════════════════════════════════════════════════════════════════

describe('normalizeRewrites — edge cases', () => {
  let normalizeRewrites

  beforeEach(async () => {
    vi.resetModules()
    const mod = await import('../../src/workers/routes/api-routes.mjs')
    normalizeRewrites = mod.normalizeRewrites
  })

  it('returns empty array for non-array input', () => {
    expect(normalizeRewrites(null)).toEqual([])
    expect(normalizeRewrites(undefined)).toEqual([])
    expect(normalizeRewrites('string')).toEqual([])
    expect(normalizeRewrites(42)).toEqual([])
  })

  it('normalizes nested object title/description via rwStr', () => {
    const rewrites = [
      {
        url: '/page-1',
        title: { suggested: 'New Title' },
        description: { rewrite: 'New Desc' },
        reasoning: { text: 'Because SEO' }
      }
    ]
    const result = normalizeRewrites(rewrites)
    expect(result[0].title).toBe('New Title')
    expect(result[0].description).toBe('New Desc')
    expect(result[0].reasoning).toBe('Because SEO')
  })

  it('falls back to pagesReference for original values', () => {
    const rewrites = [
      { url: 'https://example.com/about', title: 'New Title', description: 'New Desc' }
    ]
    const pagesRef = [
      { url: 'https://example.com/about', title: 'Original Title', description: 'Original Desc' }
    ]
    const result = normalizeRewrites(rewrites, pagesRef)
    expect(result[0].originalTitle).toBe('Original Title')
    expect(result[0].originalDescription).toBe('Original Desc')
  })

  it('prioritizes rewrite originalTitle over pagesReference', () => {
    const rewrites = [
      {
        url: 'https://example.com/about',
        title: 'New',
        description: 'New',
        originalTitle: 'From Rewrite',
        originalDescription: 'From Rewrite Desc'
      }
    ]
    const pagesRef = [
      { url: 'https://example.com/about', title: 'From Pages', description: 'From Pages Desc' }
    ]
    const result = normalizeRewrites(rewrites, pagesRef)
    expect(result[0].originalTitle).toBe('From Rewrite')
    expect(result[0].originalDescription).toBe('From Rewrite Desc')
  })
})
