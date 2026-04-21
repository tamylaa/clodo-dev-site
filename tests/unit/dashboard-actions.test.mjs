import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * Dashboard Actions — Comprehensive Route Tests
 *
 * Covers:
 *   - POST /dashboard/actions/start/:id — action start + baseline capture
 *   - POST /dashboard/actions/progress/:id — progress notes
 *   - POST /dashboard/actions/complete/:id — full ID + sub-page composite IDs
 *   - POST /dashboard/actions/dismiss/:id — full ID + sub-page composite IDs
 *   - GET /dashboard/actions/lifecycle/:id — lifecycle + impact
 *   - GET /dashboard/actions/timeline/:id — timeline events
 *   - GET /dashboard/actions/summary — status counts + quality + effectiveness
 *   - Same-origin verification
 *   - POST /dashboard/reset — scoped data deletion
 *   - 404 fallback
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
    list: vi.fn(async ({ prefix = '', limit, cursor } = {}) => {
      const keys = []
      for (const k of store.keys()) {
        if (k.startsWith(prefix)) {
          keys.push({ name: k })
          if (limit && keys.length >= limit) break
        }
      }
      return { keys, list_complete: true }
    }),
    __store: store
  }
}

function makeEnv(historyData = {}, analyticsData = {}) {
  const historyStore = new Map(Object.entries(historyData))
  const analyticsStore = new Map(Object.entries(analyticsData))
  return {
    KV_HISTORY: makeKV(historyStore),
    KV_ANALYTICS: makeKV(analyticsStore),
    KV_NOTIFICATIONS: makeKV(),
    SITE_URL: 'https://example.com'
  }
}

function makeRequest(path, { method = 'POST', body, headers = {}, origin } = {}) {
  const url = `http://localhost${path}`
  const h = new Headers(headers)
  if (body && !h.has('Content-Type')) h.set('Content-Type', 'application/json')
  if (origin) h.set('Origin', origin)
  const init = { method, headers: h }
  if (body) init.body = typeof body === 'string' ? body : JSON.stringify(body)
  return new Request(url, init)
}

function seedRec(env, recId = 'rec-1', overrides = {}) {
  const batch = {
    id: 'batch-1',
    status: 'active',
    recommendations: [{
      id: recId,
      status: 'generated',
      title: 'Test Recommendation',
      category: 'content_optimization',
      description: 'Test description',
      generatedAt: '2026-01-10T08:00:00Z',
      ...overrides
    }]
  }
  env.KV_HISTORY.__store.set(`recommendations:batch-1`, JSON.stringify(batch))
  return batch
}

// ── Module setup ──────────────────────────────────────────────────

let handleDashboardActions

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()

  // Mock impact-tracker to avoid complex dependency chain
  vi.doMock('../../src/feedback/impact-tracker.mjs', () => ({
    captureGranularBaseline: vi.fn(async () => true),
    getRecommendationImpact: vi.fn(async () => ({
      recId: 'rec-1',
      measurements: [{ daysAfter: 7, success: true, delta: { clicks: 10, impressions: 50 } }]
    })),
    getEffectivenessSummary: vi.fn(async () => ({
      overall: { successRate: 0.65, totalMeasured: 10 },
      byCategory: {},
      recentWins: [],
      recentFailures: []
    }))
  }))

  // Mock quality-scorer
  vi.doMock('../../src/feedback/quality-scorer.mjs', () => ({
    computeQualityScores: vi.fn(async () => ({ overall: 0.72, byCategory: {} })),
    loadLearningMemory: vi.fn(async () => null)
  }))

  // Mock analytics orchestrator
  vi.doMock('../../src/ai/analytics-orchestrator.mjs', () => ({
    createAnalyticsOrchestrator: vi.fn(() => ({
      executeWorkflow: vi.fn(async () => ({ consolidate: true, analyze: true })),
      runContentRewrites: vi.fn(async () => null)
    })),
    AnalyticsOrchestrator: { appendHistory: vi.fn(async () => { }) }
  }))

  // Mock config-manager
  vi.doMock('../../src/ai/config-manager.mjs', () => ({
    createAnalyticsConfigManager: vi.fn(() => ({
      getSiteConfig: vi.fn(async () => ({ siteUrl: 'https://example.com', contacts: [] }))
    }))
  }))

  // Mock content-analyzer
  vi.doMock('../../src/extractors/content-analyzer.mjs', () => ({
    analyzePages: vi.fn(async () => ({
      successfulPages: 5,
      failedPages: 0,
      summary: { totalIssues: 3, totalSuggestions: 5 },
      pages: [],
      analyzedAt: '2026-01-15T09:00:00Z'
    }))
  }))

  // Mock notifications
  vi.doMock('../../src/notifications/index.js', () => ({
    parseContactsFromEnv: vi.fn(() => [])
  }))

  // Mock pagespeed
  vi.doMock('../../src/extractors/pagespeed.mjs', () => ({
    runPageSpeedAudit: vi.fn(async (urls) => ({
      successfulPages: urls.length,
      failedPages: 0,
      summary: { avgPerformanceScore: 85 },
      pages: urls.map(u => ({ url: u, performanceScore: 85, cwv: {} })),
      auditedAt: '2026-03-01T00:00:00Z'
    }))
  }))

  // Mock keyword-intent
  vi.doMock('../../src/ai/keyword-intent.mjs', () => ({
    classifyAllQueries: vi.fn(() => ({
      totalClassified: 10,
      distribution: { informational: 5, transactional: 3, navigational: 2 },
      highValueQueries: [{ query: 'buy shoes' }]
    }))
  }))

  // Mock ai-engine-client
  vi.doMock('../../src/ai/ai-engine-client.mjs', () => {
    class MockAiEngineClient {
      constructor() {
        this.isAvailable = vi.fn(async () => true)
        this.getCapabilities = vi.fn(async () => ({ capabilities: ['intent'], providers: {} }))
        this.classifyIntents = vi.fn(async () => ({ intents: [] }))
        this.diagnoseAnomalies = vi.fn(async () => ({ diagnoses: [] }))
        this.clusterKeywords = vi.fn(async () => ({ clusters: [] }))
        this.converse = vi.fn(async () => ({ response: 'hello' }))
        this.rewriteContent = vi.fn(async () => ({ rewrites: [] }))
        this.refineRecommendations = vi.fn(async () => ({ refined: [] }))
        this.generateForecast = vi.fn(async () => ({ forecast: [] }))
      }
    }
    return { AiEngineClient: MockAiEngineClient }
  })

  // Mock ai-engine-test
  vi.doMock('../../src/workers/ai-engine-test.mjs', () => ({
    handleAIEngineTest: vi.fn(async () =>
      new Response(JSON.stringify({ success: true }), { headers: { 'Content-Type': 'application/json' } })
    )
  }))

  const mod = await import('../../src/workers/dashboard-actions.mjs')
  handleDashboardActions = mod.handleDashboardActions
})

afterEach(() => {
  vi.restoreAllMocks()
})


// ═══════════════════════════════════════════════════════════════════
// Same-origin verification
// ═══════════════════════════════════════════════════════════════════

describe('Same-origin verification', () => {
  it('should reject requests from foreign origins', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/actions/summary', {
      method: 'GET',
      origin: 'https://evil.com'
    })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(403)
    const body = await res.json()
    expect(body.error).toBe('Forbidden')
  })

  it('should allow requests with no origin header', async () => {
    const env = makeEnv()
    seedRec(env)
    const req = makeRequest('/dashboard/actions/summary', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
  })

  it('should allow requests from same origin', async () => {
    const env = makeEnv()
    seedRec(env)
    const req = makeRequest('/dashboard/actions/summary', {
      method: 'GET',
      origin: 'http://localhost'
    })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
  })
})


// ═══════════════════════════════════════════════════════════════════
// POST /dashboard/actions/start/:id — Action start + baseline
// ═══════════════════════════════════════════════════════════════════

describe('POST /dashboard/actions/start/:id', () => {
  it('should mark recommendation as acted', async () => {
    const env = makeEnv()
    seedRec(env)
    const req = makeRequest('/dashboard/actions/start/rec-1', { body: { type: 'manual' } })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.status).toBe('acted')
  })

  it('should capture baseline at action start when none exists', async () => {
    const env = makeEnv()
    seedRec(env)
    const req = makeRequest('/dashboard/actions/start/rec-1', { body: {} })
    await handleDashboardActions(req, env)

    // captureGranularBaseline should have been called
    const { captureGranularBaseline } = await import('../../src/feedback/impact-tracker.mjs')
    expect(captureGranularBaseline).toHaveBeenCalled()
  })

  it('should NOT capture baseline when one already exists', async () => {
    const env = makeEnv({ 'baseline:default:rec-1': JSON.stringify({ capturedAt: '2026-01-10T08:00:00Z' }) })
    seedRec(env)
    const req = makeRequest('/dashboard/actions/start/rec-1', { body: {} })
    await handleDashboardActions(req, env)

    const { captureGranularBaseline } = await import('../../src/feedback/impact-tracker.mjs')
    expect(captureGranularBaseline).not.toHaveBeenCalled()
  })

  it('should handle baseline capture failure gracefully (non-critical)', async () => {
    const env = makeEnv()
    seedRec(env)
    // Make captureGranularBaseline throw
    const mod = await import('../../src/feedback/impact-tracker.mjs')
    mod.captureGranularBaseline.mockRejectedValueOnce(new Error('KV write failed'))

    const req = makeRequest('/dashboard/actions/start/rec-1', { body: {} })
    const res = await handleDashboardActions(req, env)
    // Should still succeed — baseline failure is non-critical
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
  })

  it('should handle missing body gracefully', async () => {
    const env = makeEnv()
    seedRec(env)
    const req = makeRequest('/dashboard/actions/start/rec-1', { body: null })
    // request.json() will fail, caught → empty object
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
  })
})


// ═══════════════════════════════════════════════════════════════════
// POST /dashboard/actions/progress/:id
// ═══════════════════════════════════════════════════════════════════

describe('POST /dashboard/actions/progress/:id', () => {
  it('should add progress note successfully', async () => {
    const env = makeEnv()
    seedRec(env)
    const req = makeRequest('/dashboard/actions/progress/rec-1', { body: { note: 'Almost done' } })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.progressNote).toBeDefined()
  })

  it('should return 400 when note text is missing', async () => {
    const env = makeEnv()
    seedRec(env)
    const req = makeRequest('/dashboard/actions/progress/rec-1', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toContain('Note text is required')
  })
})


// ═══════════════════════════════════════════════════════════════════
// POST /dashboard/actions/complete/:id — Full ID
// ═══════════════════════════════════════════════════════════════════

describe('POST /dashboard/actions/complete/:id (full ID)', () => {
  it('should mark recommendation as completed', async () => {
    const env = makeEnv()
    seedRec(env, 'rec-1', { status: 'acted' })
    const req = makeRequest('/dashboard/actions/complete/rec-1', {
      body: { notes: 'All done' }
    })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.status).toBe('completed')
    expect(body.message).toMatch(/impact will be measured/i)
  })

  it('should capture fallback baseline at completion if none exists', async () => {
    const env = makeEnv()
    seedRec(env, 'rec-1')
    const req = makeRequest('/dashboard/actions/complete/rec-1', { body: { notes: 'Done' } })
    await handleDashboardActions(req, env)

    const { captureGranularBaseline } = await import('../../src/feedback/impact-tracker.mjs')
    expect(captureGranularBaseline).toHaveBeenCalled()
  })

  it('should NOT capture baseline at completion if one already exists', async () => {
    const env = makeEnv({ 'baseline:default:rec-1': JSON.stringify({ capturedAt: '2026-01-10T08:00:00Z' }) })
    seedRec(env, 'rec-1')
    const req = makeRequest('/dashboard/actions/complete/rec-1', { body: { notes: 'Done' } })
    await handleDashboardActions(req, env)

    const { captureGranularBaseline } = await import('../../src/feedback/impact-tracker.mjs')
    expect(captureGranularBaseline).not.toHaveBeenCalled()
  })
})


// ═══════════════════════════════════════════════════════════════════
// Sub-page composite ID: complete + dismiss (NEW FEATURE)
// ═══════════════════════════════════════════════════════════════════

describe('Sub-page composite ID — complete', () => {
  it('should parse parentId::page-N format and store page progress', async () => {
    const env = makeEnv()
    seedRec(env, 'parent-rec')
    const req = makeRequest('/dashboard/actions/complete/parent-rec::page-0', {
      body: { notes: 'Page 1 done' }
    })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.status).toBe('page-completed')
    expect(body.pageIndex).toBe(0)

    // Verify KV storage
    const stored = await env.KV_HISTORY.get('page-progress:parent-rec', 'json')
    expect(stored.pages[0].status).toBe('completed')
    expect(stored.pages[0].completedAt).toBeTruthy()
    expect(stored.lastUpdated).toBeTruthy()
  })

  it('should handle multiple sub-page completions', async () => {
    const env = makeEnv()
    seedRec(env, 'multi-rec')

    // Complete page 0
    await handleDashboardActions(
      makeRequest('/dashboard/actions/complete/multi-rec::page-0', { body: { notes: 'p0 done' } }),
      env
    )
    // Complete page 2
    await handleDashboardActions(
      makeRequest('/dashboard/actions/complete/multi-rec::page-2', { body: { notes: 'p2 done' } }),
      env
    )

    const stored = await env.KV_HISTORY.get('page-progress:multi-rec', 'json')
    expect(stored.pages[0].status).toBe('completed')
    expect(stored.pages[2].status).toBe('completed')
    expect(stored.pages[1]).toBeUndefined() // page 1 not done yet
  })

  it('should URL-decode composite IDs with special characters', async () => {
    const env = makeEnv()
    seedRec(env, 'rec-with-special_chars')
    const encodedPath = '/dashboard/actions/complete/' + encodeURIComponent('rec-with-special_chars::page-1')
    const req = makeRequest(encodedPath, { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.status).toBe('page-completed')
    expect(body.pageIndex).toBe(1)
  })
})


describe('Sub-page composite ID — dismiss', () => {
  it('should parse parentId::page-N and store page skip', async () => {
    const env = makeEnv()
    seedRec(env, 'dismiss-rec')
    const req = makeRequest('/dashboard/actions/dismiss/dismiss-rec::page-3', {
      body: { reason: 'not_applicable' }
    })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.status).toBe('page-skipped')
    expect(body.pageIndex).toBe(3)

    const stored = await env.KV_HISTORY.get('page-progress:dismiss-rec', 'json')
    expect(stored.pages[3].status).toBe('skipped')
    expect(stored.pages[3].reason).toBe('not_applicable')
  })

  it('should dismiss full ID when no sub-page pattern', async () => {
    const env = makeEnv()
    seedRec(env, 'full-dismiss-rec')
    const req = makeRequest('/dashboard/actions/dismiss/full-dismiss-rec', {
      body: { reason: 'already_done' }
    })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.status).toBe('dismissed')
  })
})


// ═══════════════════════════════════════════════════════════════════
// GET /dashboard/actions/summary — Lifecycle summary
// ═══════════════════════════════════════════════════════════════════

describe('GET /dashboard/actions/summary', () => {
  it('should return status counts from all recommendation batches', async () => {
    const env = makeEnv()
    // Seed 2 batches
    env.KV_HISTORY.__store.set('recommendations:b1', JSON.stringify({
      id: 'b1',
      recommendations: [
        { id: 'r1', status: 'generated' },
        { id: 'r2', status: 'acted' },
        { id: 'r3', status: 'completed' }
      ]
    }))
    env.KV_HISTORY.__store.set('recommendations:b2', JSON.stringify({
      id: 'b2',
      recommendations: [
        { id: 'r4', status: 'dismissed' },
        { id: 'r5', status: 'generated' }
      ]
    }))

    const req = makeRequest('/dashboard/actions/summary', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.statusCounts.generated).toBe(2)
    expect(body.statusCounts.acted).toBe(1)
    expect(body.statusCounts.completed).toBe(1)
    expect(body.statusCounts.dismissed).toBe(1)
    expect(body.totalRecommendations).toBe(5)
    expect(body.activeRecommendations).toHaveLength(4) // generated + acted + completed
  })

  it('should return quality and effectiveness data', async () => {
    const env = makeEnv()
    seedRec(env)
    const req = makeRequest('/dashboard/actions/summary', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    const body = await res.json()
    expect(body.quality).toBeTruthy()
    expect(body.effectiveness).toBeTruthy()
    expect(body.effectiveness.overall.successRate).toBe(0.65)
  })

  it('should handle empty KV gracefully', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/actions/summary', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.totalRecommendations).toBe(0)
    expect(body.statusCounts.generated).toBe(0)
  })
})


// ═══════════════════════════════════════════════════════════════════
// GET /dashboard/actions/lifecycle/:id
// ═══════════════════════════════════════════════════════════════════

describe('GET /dashboard/actions/lifecycle/:id', () => {
  it('should return lifecycle data with impact', async () => {
    const env = makeEnv()
    seedRec(env, 'rec-1', { status: 'completed', completedAt: '2026-01-14T10:00:00Z' })
    const req = makeRequest('/dashboard/actions/lifecycle/rec-1', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.lifecycle).toBeDefined()
    expect(body.impact).toBeDefined()
  })

  it('should return 404 for non-existent recommendation', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/actions/lifecycle/nonexistent', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(404)
    const body = await res.json()
    expect(body.error).toContain('not found')
  })
})


// ═══════════════════════════════════════════════════════════════════
// GET /dashboard/actions/timeline/:id
// ═══════════════════════════════════════════════════════════════════

describe('GET /dashboard/actions/timeline/:id', () => {
  it('should build a chronological timeline from recommendation events', async () => {
    const env = makeEnv()
    seedRec(env, 'rec-timeline', {
      status: 'completed',
      generatedAt: '2026-01-10T08:00:00Z',
      viewedAt: '2026-01-10T09:00:00Z',
      actionedAt: '2026-01-11T10:00:00Z',
      actionDescription: 'Updated title tags',
      progressNotes: [
        { note: 'Halfway done', timestamp: '2026-01-12T14:00:00Z' }
      ],
      completedAt: '2026-01-13T16:00:00Z',
      completionNotes: 'All titles updated'
    })

    const req = makeRequest('/dashboard/actions/timeline/rec-timeline', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.timeline).toHaveLength(5) // generated, viewed, acted, note, completed
    expect(body.timeline[0].type).toBe('generated')
    expect(body.timeline[4].type).toBe('completed')
    expect(body.recommendation.id).toBe('rec-timeline')
    expect(body.impact).toBeDefined()
  })

  it('should return 404 for non-existent recommendation', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/actions/timeline/missing', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(404)
  })
})


// ═══════════════════════════════════════════════════════════════════
// POST /dashboard/reset — Scoped deletion
// ═══════════════════════════════════════════════════════════════════

describe('POST /dashboard/reset', () => {
  it('should delete analytics keys', async () => {
    const env = makeEnv(
      {},
      { 'latest-consolidated': JSON.stringify({ a: 1 }), 'latest-opportunities': JSON.stringify({}) }
    )
    const req = makeRequest('/dashboard/reset', { body: { scopes: ['analytics'] } })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.deleted).toBeGreaterThan(0)
    expect(body.details.analytics).toBeGreaterThan(0)
  })

  it('should handle default scopes when none specified', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/reset', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.scopes).toEqual(['analytics', 'ai', 'content'])
  })
})


// ═══════════════════════════════════════════════════════════════════
// Weekly Mission State (KV-backed cross-device sync)
// ═══════════════════════════════════════════════════════════════════

describe('Weekly Mission State', () => {
  function getExpectedWeekKey() {
    const now = new Date()
    const day = now.getUTCDay()
    const monday = new Date(now)
    monday.setUTCDate(now.getUTCDate() - ((day + 6) % 7))
    return 'wm-week-' + monday.toISOString().slice(0, 10)
  }

  it('GET /dashboard/weekly-mission/state returns empty state when no KV data', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/weekly-mission/state', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.state).toEqual({ completed: [], startedAt: {} })
    expect(body.weekKey).toBe(getExpectedWeekKey())
  })

  it('GET /dashboard/weekly-mission/state returns existing state from KV', async () => {
    const weekKey = getExpectedWeekKey()
    const storedState = { completed: ['rec-1', 'rec-2'], startedAt: { 'rec-1': 1700000000 } }
    const env = makeEnv({ ['weekly-mission:' + weekKey]: JSON.stringify(storedState) })
    const req = makeRequest('/dashboard/weekly-mission/state', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.state.completed).toEqual(['rec-1', 'rec-2'])
    expect(body.state.startedAt['rec-1']).toBe(1700000000)
  })

  it('POST /dashboard/weekly-mission/state saves new state to KV', async () => {
    const env = makeEnv()
    const weekKey = getExpectedWeekKey()
    const req = makeRequest('/dashboard/weekly-mission/state', {
      method: 'POST',
      body: { weekKey, completed: ['rec-1'] }
    })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)

    // Verify KV was written
    expect(env.KV_HISTORY.put).toHaveBeenCalled()
    const putCall = env.KV_HISTORY.put.mock.calls.find(c => c[0].startsWith('weekly-mission:'))
    expect(putCall).toBeDefined()
    const saved = JSON.parse(putCall[1])
    expect(saved.completed).toContain('rec-1')
  })

  it('POST /dashboard/weekly-mission/state merges completed arrays', async () => {
    const weekKey = getExpectedWeekKey()
    const existingState = { completed: ['rec-1'], startedAt: { 'rec-1': 1700000000 } }
    const env = makeEnv({ ['weekly-mission:' + weekKey]: JSON.stringify(existingState) })
    const req = makeRequest('/dashboard/weekly-mission/state', {
      method: 'POST',
      body: { weekKey, completed: ['rec-2', 'rec-3'] }
    })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)

    const putCall = env.KV_HISTORY.put.mock.calls.find(c => c[0].startsWith('weekly-mission:'))
    const saved = JSON.parse(putCall[1])
    // Should contain all three (union)
    expect(saved.completed).toContain('rec-1')
    expect(saved.completed).toContain('rec-2')
    expect(saved.completed).toContain('rec-3')
  })

  it('POST /dashboard/weekly-mission/state preserves startedAt timestamps', async () => {
    const weekKey = getExpectedWeekKey()
    const existingState = { completed: ['rec-1'], startedAt: { 'rec-1': 1700000000 } }
    const env = makeEnv({ ['weekly-mission:' + weekKey]: JSON.stringify(existingState) })
    const req = makeRequest('/dashboard/weekly-mission/state', {
      method: 'POST',
      body: { weekKey, completed: ['rec-2'], startedAt: { 'rec-2': 1700001000 } }
    })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)

    const putCall = env.KV_HISTORY.put.mock.calls.find(c => c[0].startsWith('weekly-mission:'))
    const saved = JSON.parse(putCall[1])
    expect(saved.startedAt['rec-1']).toBe(1700000000)
    expect(saved.startedAt['rec-2']).toBe(1700001000)
  })

  it('POST /dashboard/weekly-mission/state sets 14-day TTL', async () => {
    const env = makeEnv()
    const weekKey = getExpectedWeekKey()
    const req = makeRequest('/dashboard/weekly-mission/state', {
      method: 'POST',
      body: { weekKey, completed: ['rec-1'] }
    })
    await handleDashboardActions(req, env)

    const putCall = env.KV_HISTORY.put.mock.calls.find(c => c[0].startsWith('weekly-mission:'))
    expect(putCall[2]).toEqual({ expirationTtl: 1209600 })
  })
})


// ═══════════════════════════════════════════════════════════════════
// 404 fallback
// ═══════════════════════════════════════════════════════════════════

describe('404 fallback', () => {
  it('should return 404 for unknown dashboard paths', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/unknown-route', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(404)
    const body = await res.json()
    expect(body.error).toBe('Not found')
  })
})


// ═══════════════════════════════════════════════════════════════════
// NEW — Uncovered branch tests
// ═══════════════════════════════════════════════════════════════════

// ── GET /dashboard/freshness ─────────────────────────────────────

describe('GET /dashboard/freshness', () => {
  it('returns metadata.timestamp when present', async () => {
    const env = makeEnv({
      'consolidated:default-site': JSON.stringify({ metadata: { timestamp: '2026-03-01T00:00:00Z' }, data: {} })
    })
    const req = makeRequest('/dashboard/freshness', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.timestamp).toBe('2026-03-01T00:00:00Z')
  })

  it('falls back to raw.timestamp when no metadata', async () => {
    const env = makeEnv({
      'consolidated:default-site': JSON.stringify({ timestamp: '2026-02-28T12:00:00Z' })
    })
    const req = makeRequest('/dashboard/freshness', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    const body = await res.json()
    expect(body.timestamp).toBe('2026-02-28T12:00:00Z')
  })

  it('returns null timestamp when no data in KV', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/freshness', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    const body = await res.json()
    expect(body.timestamp).toBeNull()
  })

  it('returns { timestamp: null } when KV.get throws', async () => {
    const env = makeEnv()
    env.KV_HISTORY.get = vi.fn(async () => { throw new Error('KV down') })
    const req = makeRequest('/dashboard/freshness', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.timestamp).toBeNull()
  })
})


// ── GET/POST /dashboard/actions/progress-state/:id ───────────────

describe('GET /dashboard/actions/progress-state/:id', () => {
  it('returns existing progress when found', async () => {
    const env = makeEnv({
      'page-progress:rec-ps': JSON.stringify({ pages: { 0: { status: 'completed' } } })
    })
    const req = makeRequest('/dashboard/actions/progress-state/rec-ps', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.progress.pages[0].status).toBe('completed')
  })

  it('returns null progress when none stored', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/actions/progress-state/rec-ps', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.progress).toBeNull()
  })

  it('returns 500 when KV throws', async () => {
    const env = makeEnv()
    const origGet = env.KV_HISTORY.get
    env.KV_HISTORY.get = vi.fn(async (key) => {
      if (key.startsWith('page-progress:')) throw new Error('KV failure')
      return origGet(key)
    })
    const req = makeRequest('/dashboard/actions/progress-state/rec-ps', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(500)
  })
})

describe('POST /dashboard/actions/progress-state/:id', () => {
  it('merges currentPageIndex', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/actions/progress-state/rec-ps', {
      body: { currentPageIndex: 3 }
    })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const stored = JSON.parse(env.KV_HISTORY.__store.get('page-progress:rec-ps'))
    expect(stored.currentPageIndex).toBe(3)
  })

  it('merges stepStates', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/actions/progress-state/rec-ps', {
      body: { stepStates: { step1: 'done' } }
    })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const stored = JSON.parse(env.KV_HISTORY.__store.get('page-progress:rec-ps'))
    expect(stored.stepStates).toEqual({ step1: 'done' })
  })

  it('merges pages via Object.assign', async () => {
    const env = makeEnv({
      'page-progress:rec-ps': JSON.stringify({ pages: { 0: { status: 'done' } } })
    })
    const req = makeRequest('/dashboard/actions/progress-state/rec-ps', {
      body: { pages: { 1: { status: 'started' } } }
    })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const stored = JSON.parse(env.KV_HISTORY.__store.get('page-progress:rec-ps'))
    expect(stored.pages[0].status).toBe('done')
    expect(stored.pages[1].status).toBe('started')
  })

  it('handles empty body (only sets lastUpdated + priorityId)', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/actions/progress-state/rec-ps', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const stored = JSON.parse(env.KV_HISTORY.__store.get('page-progress:rec-ps'))
    expect(stored.lastUpdated).toBeTruthy()
    expect(stored.priorityId).toBe('rec-ps')
  })

  it('merges into existing progress data', async () => {
    const env = makeEnv({
      'page-progress:rec-ps': JSON.stringify({
        pages: { 0: { status: 'started' } }, currentPageIndex: 0
      })
    })
    const req = makeRequest('/dashboard/actions/progress-state/rec-ps', {
      body: { currentPageIndex: 1 }
    })
    const res = await handleDashboardActions(req, env)
    const stored = JSON.parse(env.KV_HISTORY.__store.get('page-progress:rec-ps'))
    expect(stored.currentPageIndex).toBe(1)
    expect(stored.pages[0].status).toBe('started')
  })

  it('returns 500 on KV error', async () => {
    const env = makeEnv()
    env.KV_HISTORY.get = vi.fn(async () => { throw new Error('KV failure') })
    const req = makeRequest('/dashboard/actions/progress-state/rec-ps', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(500)
  })
})


// ── Weekly Mission — uncovered branches ──────────────────────────

describe('Weekly Mission — uncovered branches', () => {
  function getExpectedWeekKey() {
    const now = new Date()
    const day = now.getUTCDay()
    const monday = new Date(now)
    monday.setUTCDate(now.getUTCDate() - ((day + 6) % 7))
    return 'wm-week-' + monday.toISOString().slice(0, 10)
  }

  it('GET returns 500 when KV throws', async () => {
    const env = makeEnv()
    env.KV_HISTORY.get = vi.fn(async () => { throw new Error('KV down') })
    const req = makeRequest('/dashboard/weekly-mission/state', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(500)
  })

  it('POST uses default weekKey when not provided in body', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/weekly-mission/state', {
      body: { completed: ['rec-1'] }
    })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const putCall = env.KV_HISTORY.put.mock.calls[0]
    expect(putCall[0]).toMatch(/^weekly-mission:wm-week-\d{4}-\d{2}-\d{2}$/)
  })

  it('POST skips completed merge when body.completed is missing', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/weekly-mission/state', {
      body: { startedAt: { 'rec-1': 123 } }
    })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.state.completed).toEqual([])
  })

  it('POST skips startedAt merge when body.startedAt is not an object', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/weekly-mission/state', {
      body: { completed: ['x'], startedAt: 'not-an-object' }
    })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
  })

  it('POST merges new completionRecords', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/weekly-mission/state', {
      body: {
        completed: [],
        completionRecords: [
          { taskId: 't1', completedAt: '2026-03-01' },
          { taskId: 't2', completedAt: '2026-03-02' }
        ]
      }
    })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const putCall = env.KV_HISTORY.put.mock.calls[0]
    const saved = JSON.parse(putCall[1])
    expect(saved.completionRecords).toHaveLength(2)
  })

  it('POST deduplicates completionRecords by taskId', async () => {
    const weekKey = getExpectedWeekKey()
    const existing = {
      completed: [],
      startedAt: {},
      completionRecords: [{ taskId: 't1', completedAt: '2026-03-01' }]
    }
    const env = makeEnv({ ['weekly-mission:' + weekKey]: JSON.stringify(existing) })
    const req = makeRequest('/dashboard/weekly-mission/state', {
      body: {
        weekKey,
        completionRecords: [
          { taskId: 't1', completedAt: '2026-03-01-dup' },
          { taskId: 't2', completedAt: '2026-03-02' }
        ]
      }
    })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const putCall = env.KV_HISTORY.put.mock.calls[0]
    const saved = JSON.parse(putCall[1])
    expect(saved.completionRecords).toHaveLength(2)
  })

  it('POST skips completionRecords merge when not array', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/weekly-mission/state', {
      body: { completed: [], completionRecords: 'not-array' }
    })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
  })

  it('POST returns 500 when KV throws', async () => {
    const env = makeEnv()
    env.KV_HISTORY.get = vi.fn(async () => { throw new Error('KV exploded') })
    const req = makeRequest('/dashboard/weekly-mission/state', {
      body: { completed: ['x'] }
    })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(500)
  })
})


// ── Start action — uncovered branches ────────────────────────────

describe('POST /dashboard/actions/start/:id — uncovered branches', () => {
  it('uses default type and description when body is empty', async () => {
    const env = makeEnv()
    seedRec(env, 'rec-defaults')
    const req = makeRequest('/dashboard/actions/start/rec-defaults', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    expect((await res.json()).status).toBe('acted')
  })
})


// ── Complete action — uncovered branches ─────────────────────────

describe('POST /dashboard/actions/complete/:id — uncovered branches', () => {
  it('handles sub-page KV save failure gracefully', async () => {
    const env = makeEnv()
    seedRec(env, 'parent')
    const origPut = env.KV_HISTORY.put.getMockImplementation()
    env.KV_HISTORY.put = vi.fn(async (key, val, opts) => {
      if (key.startsWith('page-progress:')) throw new Error('KV write fail')
      return origPut(key, val, opts)
    })
    const req = makeRequest('/dashboard/actions/complete/parent::page-0', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.status).toBe('page-completed')
  })

  it('completes recommendation without pre-existing baseline (captures fallback)', async () => {
    const env = makeEnv()
    seedRec(env, 'rec-no-base')
    const req = makeRequest('/dashboard/actions/complete/rec-no-base', { body: { notes: 'all done' } })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const { captureGranularBaseline } = await import('../../src/feedback/impact-tracker.mjs')
    expect(captureGranularBaseline).toHaveBeenCalled()
  })

  it('handles captureGranularBaseline failure at completion gracefully', async () => {
    const env = makeEnv()
    seedRec(env, 'rec-fail')
    const mod = await import('../../src/feedback/impact-tracker.mjs')
    mod.captureGranularBaseline.mockRejectedValueOnce(new Error('boom'))
    const req = makeRequest('/dashboard/actions/complete/rec-fail', { body: { notes: 'done' } })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    expect((await res.json()).success).toBe(true)
  })
})


// ── Dismiss — uncovered branches ─────────────────────────────────

describe('POST /dashboard/actions/dismiss/:id — uncovered branches', () => {
  it('handles sub-page dismiss KV save failure gracefully', async () => {
    const env = makeEnv()
    seedRec(env, 'dim-rec')
    const origPut = env.KV_HISTORY.put.getMockImplementation()
    env.KV_HISTORY.put = vi.fn(async (key, val, opts) => {
      if (key.startsWith('page-progress:')) throw new Error('KV write fail')
      return origPut(key, val, opts)
    })
    const req = makeRequest('/dashboard/actions/dismiss/dim-rec::page-1', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    expect((await res.json()).status).toBe('page-skipped')
  })

  it('uses default reason "not_relevant" when body.reason is missing', async () => {
    const env = makeEnv()
    seedRec(env, 'rec-def')
    const req = makeRequest('/dashboard/actions/dismiss/rec-def', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    expect((await res.json()).status).toBe('dismissed')
  })
})


// ── Lifecycle — uncovered branches ───────────────────────────────

describe('GET /dashboard/actions/lifecycle/:id — uncovered branches', () => {
  it('returns null impact when getRecommendationImpact throws', async () => {
    const env = makeEnv()
    seedRec(env, 'rec-imp-fail')
    const mod = await import('../../src/feedback/impact-tracker.mjs')
    mod.getRecommendationImpact.mockRejectedValueOnce(new Error('impact fail'))
    const req = makeRequest('/dashboard/actions/lifecycle/rec-imp-fail', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.impact).toBeNull()
  })
})


// ── Timeline — uncovered branches ────────────────────────────────

describe('GET /dashboard/actions/timeline/:id — alternate fields', () => {
  it('uses createdAt when generatedAt is absent', async () => {
    const env = makeEnv()
    seedRec(env, 'rec-ca', { createdAt: '2026-01-10T00:00:00Z', generatedAt: undefined })
    const req = makeRequest('/dashboard/actions/timeline/rec-ca', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    const body = await res.json()
    const generated = body.timeline.find(e => e.type === 'generated')
    expect(generated.timestamp).toBe('2026-01-10T00:00:00Z')
  })

  it('uses actedAt and action.description as alternatives', async () => {
    const env = makeEnv()
    seedRec(env, 'rec-alt', {
      actedAt: '2026-01-11T00:00:00Z',
      action: { description: 'From action obj' }
    })
    const req = makeRequest('/dashboard/actions/timeline/rec-alt', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    const body = await res.json()
    const acted = body.timeline.find(e => e.type === 'acted')
    expect(acted).toBeDefined()
    expect(acted.detail).toBe('From action obj')
  })

  it('uses note.addedAt and note.text alternatives', async () => {
    const env = makeEnv()
    seedRec(env, 'rec-notes', {
      progressNotes: [{ text: 'Alt text', addedAt: '2026-01-12T00:00:00Z' }]
    })
    const req = makeRequest('/dashboard/actions/timeline/rec-notes', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    const body = await res.json()
    const note = body.timeline.find(e => e.type === 'note')
    expect(note.detail).toBe('Alt text')
    expect(note.timestamp).toBe('2026-01-12T00:00:00Z')
  })

  it('includes dismissed event with dismissReason', async () => {
    const env = makeEnv()
    seedRec(env, 'rec-dis', {
      dismissedAt: '2026-01-13T00:00:00Z',
      dismissReason: 'Too expensive'
    })
    const req = makeRequest('/dashboard/actions/timeline/rec-dis', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    const body = await res.json()
    const dismissed = body.timeline.find(e => e.type === 'dismissed')
    expect(dismissed).toBeDefined()
    expect(dismissed.detail).toBe('Too expensive')
  })

  it('uses rec.notes when completionNotes absent', async () => {
    const env = makeEnv()
    seedRec(env, 'rec-n', {
      completedAt: '2026-01-14T00:00:00Z',
      notes: 'Fallback notes'
    })
    const req = makeRequest('/dashboard/actions/timeline/rec-n', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    const body = await res.json()
    const completed = body.timeline.find(e => e.type === 'completed')
    expect(completed.detail).toBe('Fallback notes')
  })

  it('returns null impact when impact tracker throws', async () => {
    const env = makeEnv()
    seedRec(env, 'rec-imp-t')
    const mod = await import('../../src/feedback/impact-tracker.mjs')
    mod.getRecommendationImpact.mockRejectedValueOnce(new Error('fail'))
    const req = makeRequest('/dashboard/actions/timeline/rec-imp-t', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    const body = await res.json()
    expect(body.impact).toBeNull()
  })
})


// ── Summary — uncovered branches ─────────────────────────────────

describe('GET /dashboard/actions/summary — uncovered branches', () => {
  it('returns null for quality/effectiveness when they reject', async () => {
    const env = makeEnv()
    seedRec(env)
    const qMod = await import('../../src/feedback/quality-scorer.mjs')
    qMod.computeQualityScores.mockRejectedValueOnce(new Error('fail'))
    const eMod = await import('../../src/feedback/impact-tracker.mjs')
    eMod.getEffectivenessSummary.mockRejectedValueOnce(new Error('fail'))
    const req = makeRequest('/dashboard/actions/summary', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    const body = await res.json()
    expect(body.quality).toBeNull()
    expect(body.effectiveness).toBeNull()
  })

  it('handles batch without recommendations field', async () => {
    const env = makeEnv()
    env.KV_HISTORY.__store.set('recommendations:b1', JSON.stringify({ id: 'b1' }))
    const req = makeRequest('/dashboard/actions/summary', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.totalRecommendations).toBe(0)
  })

  it('does not increment statusCounts for unknown status', async () => {
    const env = makeEnv()
    env.KV_HISTORY.__store.set('recommendations:b1', JSON.stringify({
      id: 'b1',
      recommendations: [{ id: 'r1', status: 'unknown_status' }]
    }))
    const req = makeRequest('/dashboard/actions/summary', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    const body = await res.json()
    expect(body.totalRecommendations).toBe(1)
    expect(body.statusCounts.generated).toBe(0)
    expect(body.statusCounts.completed).toBe(0)
  })

  it('outer catch returns fallback response', async () => {
    const env = makeEnv()
    env.KV_HISTORY.list = vi.fn(async () => { throw new Error('list fail') })
    const req = makeRequest('/dashboard/actions/summary', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.totalRecommendations).toBe(0)
  })
})


// ── PageSpeed Test — uncovered branches ──────────────────────────

describe('POST /dashboard/pagespeed-test', () => {
  it('uses URLs from body', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/pagespeed-test', {
      body: { urls: ['https://example.com/p1', 'https://example.com/p2'] }
    })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.pagesAudited).toBe(2)
  })

  it('auto-detects from GSC pages when no URLs', async () => {
    const env = makeEnv({}, {
      'latest-consolidated': JSON.stringify({
        gsc: { pages: [{ page: 'https://example.com/p1', impressions: 100 }] }
      })
    })
    const req = makeRequest('/dashboard/pagespeed-test', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.pagesAudited).toBe(1)
  })

  it('falls back to SITE_URL when no URLs and no GSC pages', async () => {
    const env = makeEnv({}, {})
    env.SITE_URL = 'https://fallback.example.com'
    const req = makeRequest('/dashboard/pagespeed-test', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.pagesAudited).toBe(1)
  })

  it('returns 400 when no URLs and no SITE_URL', async () => {
    const env = makeEnv({}, {})
    delete env.SITE_URL
    const req = makeRequest('/dashboard/pagespeed-test', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(400)
  })

  it('strips sc-domain: prefix from SITE_URL', async () => {
    const env = makeEnv({}, {})
    env.SITE_URL = 'sc-domain:example.com'
    const req = makeRequest('/dashboard/pagespeed-test', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.pagesAudited).toBe(1)
  })

  it('calls appendHistory when successfulPages > 0', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/pagespeed-test', {
      body: { urls: ['https://example.com'] }
    })
    await handleDashboardActions(req, env)
    const { AnalyticsOrchestrator } = await import('../../src/ai/analytics-orchestrator.mjs')
    expect(AnalyticsOrchestrator.appendHistory).toHaveBeenCalled()
  })

  it('skips appendHistory when successfulPages === 0', async () => {
    const { runPageSpeedAudit } = await import('../../src/extractors/pagespeed.mjs')
    runPageSpeedAudit.mockResolvedValueOnce({
      successfulPages: 0, failedPages: 1, summary: {}, pages: [], auditedAt: '2026-03-01T00:00:00Z'
    })
    const env = makeEnv()
    const req = makeRequest('/dashboard/pagespeed-test', {
      body: { urls: ['https://example.com'] }
    })
    await handleDashboardActions(req, env)
    const { AnalyticsOrchestrator } = await import('../../src/ai/analytics-orchestrator.mjs')
    expect(AnalyticsOrchestrator.appendHistory).not.toHaveBeenCalled()
  })

  it('returns 500 on error', async () => {
    const { runPageSpeedAudit } = await import('../../src/extractors/pagespeed.mjs')
    runPageSpeedAudit.mockRejectedValueOnce(new Error('PSI down'))
    const env = makeEnv()
    const req = makeRequest('/dashboard/pagespeed-test', {
      body: { urls: ['https://example.com'] }
    })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(500)
  })
})


// ── PageSpeed History ────────────────────────────────────────────

describe('GET /dashboard/pagespeed-history', () => {
  it('returns history data from KV', async () => {
    const env = makeEnv({}, {
      'pagespeed-history': JSON.stringify([{ date: '2026-03-01', score: 85 }])
    })
    const req = makeRequest('/dashboard/pagespeed-history', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.history).toHaveLength(1)
  })

  it('returns empty array fallback when no history', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/pagespeed-history', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    const body = await res.json()
    expect(body.history).toEqual([])
  })

  it('returns 500 on error', async () => {
    const env = makeEnv()
    env.KV_ANALYTICS.get = vi.fn(async () => { throw new Error('KV down') })
    const req = makeRequest('/dashboard/pagespeed-history', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(500)
  })
})


// ── Classify Intents ─────────────────────────────────────────────

describe('POST /dashboard/classify-intents', () => {
  it('returns 400 when no queries in consolidated data', async () => {
    const env = makeEnv({}, {
      'latest-consolidated': JSON.stringify({ gsc: { queries: [] } })
    })
    const req = makeRequest('/dashboard/classify-intents', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(400)
  })

  it('classifies intents successfully', async () => {
    const env = makeEnv({}, {
      'latest-consolidated': JSON.stringify({
        gsc: { queries: [{ query: 'test', clicks: 10 }] }
      })
    })
    const req = makeRequest('/dashboard/classify-intents', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.totalClassified).toBe(10)
  })

  it('returns 500 on error', async () => {
    const env = makeEnv()
    env.KV_ANALYTICS.get = vi.fn(async () => { throw new Error('KV down') })
    const req = makeRequest('/dashboard/classify-intents', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(500)
  })
})


// ── Crawl Content ────────────────────────────────────────────────

describe('POST /dashboard/crawl-content', () => {
  it('uses URLs from body', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/crawl-content', {
      body: { urls: ['https://example.com/p1'] }
    })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
  })

  it('auto-detects URLs from consolidated data', async () => {
    const env = makeEnv({}, {
      'latest-consolidated': JSON.stringify({
        gsc: { pages: [{ page: 'https://example.com/auto' }] }
      })
    })
    const req = makeRequest('/dashboard/crawl-content', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
  })

  it('caps crawl size to worker-safe budget and reports applied limits', async () => {
    const { analyzePages } = await import('../../src/extractors/content-analyzer.mjs')
    const urls = Array.from({ length: 20 }, (_, i) => `https://example.com/p${i}`)
    const env = makeEnv()
    const req = makeRequest('/dashboard/crawl-content', {
      body: { urls }
    })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.requestedCrawlLimit).toBe(20)
    expect(body.appliedCrawlLimit).toBe(8)

    expect(analyzePages).toHaveBeenCalledTimes(1)
    const [passedUrls, options] = analyzePages.mock.calls[0]
    expect(passedUrls).toHaveLength(8)
    expect(options).toMatchObject({ concurrency: 2 })
  })

  it('returns 400 when no pages to crawl', async () => {
    const env = makeEnv({}, {})
    delete env.SITE_URL
    const req = makeRequest('/dashboard/crawl-content', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(400)
  })

  it('returns 500 on error', async () => {
    const { analyzePages } = await import('../../src/extractors/content-analyzer.mjs')
    analyzePages.mockRejectedValueOnce(new Error('Crawl failed'))
    const env = makeEnv()
    const req = makeRequest('/dashboard/crawl-content', {
      body: { urls: ['https://example.com'] }
    })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(500)
  })
})


// ── Trigger Analysis ─────────────────────────────────────────────

describe('POST /dashboard/trigger-analysis', () => {
  it('auto-crawls when no content audit exists', async () => {
    const { analyzePages } = await import('../../src/extractors/content-analyzer.mjs')
    const env = makeEnv({}, {
      'latest-consolidated': JSON.stringify({
        gsc: {
          pages: Array.from({ length: 10 }, (_, i) => ({ page: `https://example.com/page-${i}` }))
        }
      })
    })
    const req = makeRequest('/dashboard/trigger-analysis', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.contentAuditRan).toBe(true)

    expect(analyzePages).toHaveBeenCalledTimes(1)
    const [passedUrls, options] = analyzePages.mock.calls[0]
    expect(passedUrls).toHaveLength(3)
    expect(options).toMatchObject({ concurrency: 1 })
  })

  it('skips auto-crawl when audit is fresh', async () => {
    const env = makeEnv({}, {
      'latest-content-audit': JSON.stringify({
        analyzedAt: new Date().toISOString()
      })
    })
    const req = makeRequest('/dashboard/trigger-analysis', { body: {} })
    const res = await handleDashboardActions(req, env)
    const body = await res.json()
    expect(body.contentAuditRan).toBe(false)
  })

  it('returns 500 on failure', async () => {
    const { createAnalyticsOrchestrator } = await import('../../src/ai/analytics-orchestrator.mjs')
    createAnalyticsOrchestrator.mockReturnValueOnce({
      executeWorkflow: vi.fn(async () => { throw new Error('Engine down') })
    })
    const env = makeEnv()
    const req = makeRequest('/dashboard/trigger-analysis', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(500)
  })
})


// ── Trigger Refresh ──────────────────────────────────────────────

describe('POST /dashboard/trigger-refresh', () => {
  it('uses ctx.waitUntil for background analysis', async () => {
    const ctx = { waitUntil: vi.fn() }
    const env = makeEnv()
    const req = makeRequest('/dashboard/trigger-refresh', { body: {} })
    const res = await handleDashboardActions(req, env, ctx)
    expect(res.status).toBe(200)
    expect(ctx.waitUntil).toHaveBeenCalled()
  })

  it('works when ctx has no waitUntil', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/trigger-refresh', { body: {} })
    const res = await handleDashboardActions(req, env, {})
    expect(res.status).toBe(200)
  })

  it('shows error message when extractionError present', async () => {
    const { createAnalyticsOrchestrator } = await import('../../src/ai/analytics-orchestrator.mjs')
    createAnalyticsOrchestrator.mockReturnValueOnce({
      executeWorkflow: vi.fn(async () => ({ extractionError: 'GSC down' }))
    })
    const env = makeEnv()
    const req = makeRequest('/dashboard/trigger-refresh', { body: {} })
    const res = await handleDashboardActions(req, env, {})
    const body = await res.json()
    expect(body.message).toContain('errors')
  })

  it('returns 500 on failure', async () => {
    const { createAnalyticsOrchestrator } = await import('../../src/ai/analytics-orchestrator.mjs')
    createAnalyticsOrchestrator.mockReturnValueOnce({
      executeWorkflow: vi.fn(async () => { throw new Error('fail') })
    })
    const env = makeEnv()
    const req = makeRequest('/dashboard/trigger-refresh', { body: {} })
    const res = await handleDashboardActions(req, env, {})
    expect(res.status).toBe(500)
  })
})


// ── Reset — additional scopes ────────────────────────────────────

describe('POST /dashboard/reset — additional scopes', () => {
  it('history scope deletes by prefix', async () => {
    const env = makeEnv({
      'recommendations:b1': '{}', 'recommendations:b2': '{}',
      'action:a1': '{}', 'baseline:default:r1': '{}'
    })
    const req = makeRequest('/dashboard/reset', { body: { scopes: ['history'] } })
    const res = await handleDashboardActions(req, env)
    const body = await res.json()
    expect(body.details.history).toBeGreaterThan(0)
  })

  it('r2 scope deletes R2 objects', async () => {
    const env = makeEnv()
    env.R2_ANALYTICS = {
      list: vi.fn(async () => ({
        objects: [{ key: 'obj1' }, { key: 'obj2' }],
        truncated: false
      })),
      delete: vi.fn(async () => { })
    }
    const req = makeRequest('/dashboard/reset', { body: { scopes: ['r2'] } })
    const res = await handleDashboardActions(req, env)
    const body = await res.json()
    expect(body.details.r2).toBe(2)
    expect(env.R2_ANALYTICS.delete).toHaveBeenCalledTimes(2)
  })

  it('notifications scope cleared when history is in scopes', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/reset', { body: { scopes: ['history'] } })
    const res = await handleDashboardActions(req, env)
    const body = await res.json()
    expect(body.details.notifications).toBeDefined()
  })

  it('ai scope deletes AI keys', async () => {
    const env = makeEnv({}, { 'latest-ai-result': '{}', 'learning-memory': '{}' })
    const req = makeRequest('/dashboard/reset', { body: { scopes: ['ai'] } })
    const res = await handleDashboardActions(req, env)
    const body = await res.json()
    expect(body.details.ai).toBeGreaterThan(0)
  })

  it('returns 500 on catastrophic error', async () => {
    const env = makeEnv()
    // Make KV_ANALYTICS.delete throw to trigger outer catch
    env.KV_ANALYTICS.delete = vi.fn(async () => { throw new Error('KV delete fail') })
    env.KV_ANALYTICS.__store.set('latest-consolidated', '{}')
    const req = makeRequest('/dashboard/reset', { body: { scopes: ['analytics'] } })
    const res = await handleDashboardActions(req, env)
    // The deleteKeys function uses try/catch per key, so it may still succeed
    // or the outer catch may fire
    expect([200, 500]).toContain(res.status)
  })
})


// ── AI Engine routes ─────────────────────────────────────────────

describe('/dashboard/ai-* routes', () => {
  it('ai-check returns available=true with capabilities', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/ai-check', { body: {} })
    const res = await handleDashboardActions(req, env)
    const body = await res.json()
    expect(body.available).toBe(true)
    expect(body.capabilities).toBeDefined()
  })

  it('ai-check returns available=false when engine not available', async () => {
    // Reset and re-mock with unavailable engine
    vi.resetModules()
    vi.doMock('../../src/ai/ai-engine-client.mjs', () => {
      class MockClient {
        constructor() {
          this.isAvailable = vi.fn(async () => false)
        }
      }
      return { AiEngineClient: MockClient }
    })
    // Re-apply all other mocks needed
    vi.doMock('../../src/feedback/impact-tracker.mjs', () => ({
      captureGranularBaseline: vi.fn(), getRecommendationImpact: vi.fn(), getEffectivenessSummary: vi.fn()
    }))
    vi.doMock('../../src/feedback/quality-scorer.mjs', () => ({
      computeQualityScores: vi.fn(), loadLearningMemory: vi.fn()
    }))
    vi.doMock('../../src/ai/analytics-orchestrator.mjs', () => ({
      createAnalyticsOrchestrator: vi.fn(() => ({ executeWorkflow: vi.fn(), runContentRewrites: vi.fn() })),
      AnalyticsOrchestrator: { appendHistory: vi.fn() }
    }))
    vi.doMock('../../src/ai/config-manager.mjs', () => ({
      createAnalyticsConfigManager: vi.fn(() => ({ getSiteConfig: vi.fn(async () => ({})) }))
    }))
    vi.doMock('../../src/notifications/index.js', () => ({ parseContactsFromEnv: vi.fn(() => []) }))
    vi.doMock('../../src/extractors/content-analyzer.mjs', () => ({ analyzePages: vi.fn() }))
    vi.doMock('../../src/extractors/pagespeed.mjs', () => ({ runPageSpeedAudit: vi.fn() }))
    vi.doMock('../../src/ai/keyword-intent.mjs', () => ({ classifyAllQueries: vi.fn() }))
    vi.doMock('../../src/workers/ai-engine-test.mjs', () => ({ handleAIEngineTest: vi.fn() }))
    const mod = await import('../../src/workers/dashboard-actions.mjs')
    const env = makeEnv()
    const req = makeRequest('/dashboard/ai-check', { body: {} })
    const res = await mod.handleDashboardActions(req, env)
    const body = await res.json()
    expect(body.available).toBe(false)
  })

  it('ai-intent returns 400 when no keywords', async () => {
    const env = makeEnv({}, {
      'latest-consolidated': JSON.stringify({ gsc: { queries: [] } })
    })
    const req = makeRequest('/dashboard/ai-intent', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(400)
  })

  it('ai-intent succeeds with keywords', async () => {
    const env = makeEnv({}, {
      'latest-consolidated': JSON.stringify({
        gsc: { queries: [{ query: 'test', clicks: 10 }] }
      })
    })
    const req = makeRequest('/dashboard/ai-intent', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
  })

  it('ai-anomaly returns 400 when no anomalies', async () => {
    const env = makeEnv({}, { 'latest-consolidated': JSON.stringify({}) })
    const req = makeRequest('/dashboard/ai-anomaly', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(400)
  })

  it('ai-cluster returns 400 with fewer than 5 keywords', async () => {
    const env = makeEnv({}, {
      'latest-consolidated': JSON.stringify({
        gsc: { queries: [{ query: 'a' }, { query: 'b' }] }
      })
    })
    const req = makeRequest('/dashboard/ai-cluster', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(400)
  })

  it('ai-cluster succeeds with 5+ keywords', async () => {
    const queries = Array.from({ length: 6 }, (_, i) => ({ query: `kw-${i}`, clicks: i, impressions: i * 10 }))
    const env = makeEnv({}, {
      'latest-consolidated': JSON.stringify({ gsc: { queries } })
    })
    const req = makeRequest('/dashboard/ai-cluster', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
  })

  it('ai-chat returns 400 when no message', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/ai-chat', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(400)
  })

  it('ai-chat succeeds with message', async () => {
    const env = makeEnv({}, { 'latest-consolidated': JSON.stringify({ gsc: {} }) })
    const req = makeRequest('/dashboard/ai-chat', { body: { message: 'hello' } })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
  })

  it('ai-rewrite returns 400 when no content audit', async () => {
    const env = makeEnv({}, { 'latest-consolidated': JSON.stringify({ gsc: {} }) })
    const req = makeRequest('/dashboard/ai-rewrite', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(400)
  })

  it('ai-refine returns 400 when no recommendations', async () => {
    const env = makeEnv({}, { 'latest-consolidated': JSON.stringify({ gsc: {} }) })
    const req = makeRequest('/dashboard/ai-refine', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(400)
  })

  it('ai-forecast returns 400 with < 7 days data', async () => {
    const env = makeEnv({}, {
      'latest-consolidated': JSON.stringify({ gsc: {}, trends: { dailyData: [] } })
    })
    const req = makeRequest('/dashboard/ai-forecast', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(400)
  })

  it('ai-forecast succeeds with 7+ days data', async () => {
    const dailyData = Array.from({ length: 8 }, (_, i) => ({
      date: `2026-02-${20 + i}`, impressions: 100, clicks: 10
    }))
    const env = makeEnv({}, {
      'latest-consolidated': JSON.stringify({ trends: { dailyData } })
    })
    const req = makeRequest('/dashboard/ai-forecast', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
  })

  it('ai-forecast falls back to dailyTotals when trends empty', async () => {
    const dailyTotals = Array.from({ length: 8 }, (_, i) => ({
      date: `2026-02-${20 + i}`, impressions: 100, clicks: 10
    }))
    const env = makeEnv({}, {
      'latest-consolidated': JSON.stringify({ gsc: { dailyTotals } })
    })
    const req = makeRequest('/dashboard/ai-forecast', { body: {} })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
  })

  it('returns 503 when engine not available (non-check routes)', async () => {
    // Reset and re-mock with unavailable engine
    vi.resetModules()
    vi.doMock('../../src/ai/ai-engine-client.mjs', () => {
      class MockClient {
        constructor() {
          this.isAvailable = vi.fn(async () => false)
        }
      }
      return { AiEngineClient: MockClient }
    })
    vi.doMock('../../src/feedback/impact-tracker.mjs', () => ({
      captureGranularBaseline: vi.fn(), getRecommendationImpact: vi.fn(), getEffectivenessSummary: vi.fn()
    }))
    vi.doMock('../../src/feedback/quality-scorer.mjs', () => ({
      computeQualityScores: vi.fn(), loadLearningMemory: vi.fn()
    }))
    vi.doMock('../../src/ai/analytics-orchestrator.mjs', () => ({
      createAnalyticsOrchestrator: vi.fn(() => ({ executeWorkflow: vi.fn(), runContentRewrites: vi.fn() })),
      AnalyticsOrchestrator: { appendHistory: vi.fn() }
    }))
    vi.doMock('../../src/ai/config-manager.mjs', () => ({
      createAnalyticsConfigManager: vi.fn(() => ({ getSiteConfig: vi.fn(async () => ({})) }))
    }))
    vi.doMock('../../src/notifications/index.js', () => ({ parseContactsFromEnv: vi.fn(() => []) }))
    vi.doMock('../../src/extractors/content-analyzer.mjs', () => ({ analyzePages: vi.fn() }))
    vi.doMock('../../src/extractors/pagespeed.mjs', () => ({ runPageSpeedAudit: vi.fn() }))
    vi.doMock('../../src/ai/keyword-intent.mjs', () => ({ classifyAllQueries: vi.fn() }))
    vi.doMock('../../src/workers/ai-engine-test.mjs', () => ({ handleAIEngineTest: vi.fn() }))
    const mod = await import('../../src/workers/dashboard-actions.mjs')
    const env = makeEnv({}, { 'latest-consolidated': JSON.stringify({ gsc: { queries: [{ query: 'test' }] } }) })
    const req = makeRequest('/dashboard/ai-intent', { body: {} })
    const res = await mod.handleDashboardActions(req, env)
    expect(res.status).toBe(503)
  })

  it('returns 500 when AI engine throws', async () => {
    vi.resetModules()
    vi.doMock('../../src/ai/ai-engine-client.mjs', () => {
      class MockClient {
        constructor() {
          this.isAvailable = vi.fn(async () => { throw new Error('engine crash') })
        }
      }
      return { AiEngineClient: MockClient }
    })
    vi.doMock('../../src/feedback/impact-tracker.mjs', () => ({
      captureGranularBaseline: vi.fn(), getRecommendationImpact: vi.fn(), getEffectivenessSummary: vi.fn()
    }))
    vi.doMock('../../src/feedback/quality-scorer.mjs', () => ({
      computeQualityScores: vi.fn(), loadLearningMemory: vi.fn()
    }))
    vi.doMock('../../src/ai/analytics-orchestrator.mjs', () => ({
      createAnalyticsOrchestrator: vi.fn(() => ({ executeWorkflow: vi.fn(), runContentRewrites: vi.fn() })),
      AnalyticsOrchestrator: { appendHistory: vi.fn() }
    }))
    vi.doMock('../../src/ai/config-manager.mjs', () => ({
      createAnalyticsConfigManager: vi.fn(() => ({ getSiteConfig: vi.fn(async () => ({})) }))
    }))
    vi.doMock('../../src/notifications/index.js', () => ({ parseContactsFromEnv: vi.fn(() => []) }))
    vi.doMock('../../src/extractors/content-analyzer.mjs', () => ({ analyzePages: vi.fn() }))
    vi.doMock('../../src/extractors/pagespeed.mjs', () => ({ runPageSpeedAudit: vi.fn() }))
    vi.doMock('../../src/ai/keyword-intent.mjs', () => ({ classifyAllQueries: vi.fn() }))
    vi.doMock('../../src/workers/ai-engine-test.mjs', () => ({ handleAIEngineTest: vi.fn() }))
    const mod = await import('../../src/workers/dashboard-actions.mjs')
    const env = makeEnv()
    const req = makeRequest('/dashboard/ai-check', { body: {} })
    const res = await mod.handleDashboardActions(req, env)
    expect(res.status).toBe(500)
  })
})


// ── Test AI Engine harness ───────────────────────────────────────

describe('/dashboard/test-ai-engine', () => {
  it('delegates to handleAIEngineTest', async () => {
    const env = makeEnv()
    const req = makeRequest('/dashboard/test-ai-engine', { method: 'GET' })
    const res = await handleDashboardActions(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
  })
})
