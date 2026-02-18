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
    }))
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
    const env = makeEnv({ 'baseline:rec-1': JSON.stringify({ capturedAt: '2026-01-10T08:00:00Z' }) })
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
    expect(body.message).toContain('Impact will be measured')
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
    const env = makeEnv({ 'baseline:rec-1': JSON.stringify({ capturedAt: '2026-01-10T08:00:00Z' }) })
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
    expect(body.activeRecommendations).toHaveLength(3) // generated + acted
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
