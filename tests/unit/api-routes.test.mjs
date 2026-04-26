import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * API Routes — Comprehensive Tests
 *
 * Covers:
 *   1. handleFeedbackRoutes — all 5 feedback endpoints
 *   2. handleAnalyticsAPI — /api/analytics/overview + loadLatestAnalyticsData
 *   3. handleAIRoutes — AI chat response normalization (all 6 field variants)
 *   4. handleAIRoutes — generate-rewrites endpoint
 *   5. handleActionRoutes — error paths + dismiss error handling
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

function makeServiceBinding(responses = {}) {
  return {
    fetch: vi.fn(async (req) => {
      const url = new URL(typeof req === 'string' ? req : req.url)
      const method = typeof req === 'string' ? 'GET' : req.method
      const key = `${method}:${url.pathname}`
      const handler = responses[key] || responses[url.pathname]
      if (handler) return handler(req)
      return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 })
    })
  }
}

function makeEnv(analyticsData = {}, historyData = {}) {
  return {
    KV_ANALYTICS: makeKV(new Map(Object.entries(analyticsData))),
    KV_HISTORY: makeKV(new Map(Object.entries(historyData))),
    KV_NOTIFICATIONS: makeKV(),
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
// 1. handleFeedbackRoutes
// ═══════════════════════════════════════════════════════════════════

describe('handleFeedbackRoutes', () => {
  let handleFeedbackRoutes

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()

    vi.doMock('../../src/feedback/impact-tracker.mjs', () => ({
      getEffectivenessSummary: vi.fn(async () => ({
        overall: { successRate: 0.7, totalMeasured: 15 },
        recentWins: [{ recId: 'r1', narrative: 'CTR +20%' }],
        recentFailures: []
      })),
      getRecommendationImpact: vi.fn(async (recId) => ({
        recId,
        measurements: [{ daysAfter: 7, success: true }]
      }))
    }))

    vi.doMock('../../src/feedback/quality-scorer.mjs', () => ({
      computeQualityScores: vi.fn(async () => ({
        overall: 0.82,
        byCategory: { content: 0.9, technical: 0.7 }
      })),
      loadLearningMemory: vi.fn(async () => ({
        totalReviewCycles: 5,
        adjustments: []
      }))
    }))

    const mod = await import('../../src/workers/routes/api-routes.mjs')
    handleFeedbackRoutes = mod.handleFeedbackRoutes
  })

  afterEach(() => { vi.restoreAllMocks() })

  it('GET /api/feedback/effectiveness — returns effectiveness summary', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/feedback/effectiveness')
    const res = await handleFeedbackRoutes(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.summary.overall.successRate).toBe(0.7)
    expect(body.summary.recentWins).toHaveLength(1)
  })

  it('GET /api/feedback/effectiveness — respects days param', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/feedback/effectiveness?days=30')
    await handleFeedbackRoutes(req, env)
    const { getEffectivenessSummary } = await import('../../src/feedback/impact-tracker.mjs')
    expect(getEffectivenessSummary).toHaveBeenCalledWith(env, expect.objectContaining({ days: 30 }))
  })

  it('GET /api/feedback/impact/:id — returns impact for specific rec', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/feedback/impact/rec-42')
    const res = await handleFeedbackRoutes(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.impact.recId).toBe('rec-42')
  })

  it('GET /api/feedback/quality — returns quality scores', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/feedback/quality')
    const res = await handleFeedbackRoutes(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.scores.overall).toBe(0.82)
  })

  it('GET /api/feedback/anomalies — returns stored anomalies', async () => {
    const env = makeEnv({
      'latest-anomalies': JSON.stringify({ anomalies: [{ type: 'traffic_drop', severity: 'high' }], stats: { total: 1 } })
    })
    const req = makeRequest('/api/feedback/anomalies')
    const res = await handleFeedbackRoutes(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.anomalies.anomalies).toHaveLength(1)
  })

  it('GET /api/feedback/anomalies — returns empty when no anomalies stored', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/feedback/anomalies')
    const res = await handleFeedbackRoutes(req, env)
    const body = await res.json()
    expect(body.anomalies.anomalies).toHaveLength(0)
  })

  it('GET /api/feedback/learning-memory — returns learning memory', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/feedback/learning-memory')
    const res = await handleFeedbackRoutes(req, env)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.hasMemory).toBe(true)
    expect(body.learningMemory.totalReviewCycles).toBe(5)
  })

  it('should return 404 for unknown feedback route', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/feedback/unknown')
    const res = await handleFeedbackRoutes(req, env)
    expect(res.status).toBe(404)
  })
})


// ═══════════════════════════════════════════════════════════════════
// 2. handleAnalyticsAPI + loadLatestAnalyticsData
// ═══════════════════════════════════════════════════════════════════

describe('handleAnalyticsAPI', () => {
  let handleAnalyticsAPI

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()

    // Mock AI engine client
    vi.doMock('../../src/ai/ai-engine-client.mjs', () => ({
      createAiEngineClient: vi.fn(() => ({
        enabled: false,
        isAvailable: vi.fn(async () => false)
      }))
    }))

    // Mock impact tracker
    vi.doMock('../../src/feedback/impact-tracker.mjs', () => ({
      getEffectivenessSummary: vi.fn(async () => ({
        overall: { successRate: 0.6 },
        recentWins: []
      }))
    }))

    const mod = await import('../../src/workers/routes/api-routes.mjs')
    handleAnalyticsAPI = mod.handleAnalyticsAPI
  })

  afterEach(() => { vi.restoreAllMocks() })

  it('GET /api/analytics/overview — loads and returns all KV data', async () => {
    const env = makeEnv({
      'latest-consolidated': JSON.stringify({ summary: { totalClicks: 500 } }),
      'latest-opportunities': JSON.stringify({ pages: [] }),
      'latest-trends': JSON.stringify({ improving: 10 }),
      'latest-clusters': JSON.stringify({ clusters: [] }),
      'latest-ai-result': JSON.stringify({ recommendations: [{ id: 'r1', title: 'Test' }] }),
      'latest-content-audit': JSON.stringify({ pages: [] }),
      'latest-content-rewrites': JSON.stringify({ rewrites: [] }),
      'latest-intent-analysis': JSON.stringify({ intents: [] }),
      'latest-serp-analysis': JSON.stringify({ features: [] }),
      'latest-indexing': JSON.stringify({ indexed: 20 }),
      'latest-anomalies': JSON.stringify({ anomalies: [] })
    })

    const req = makeRequest('/api/analytics/overview')
    const res = await handleAnalyticsAPI(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.data.consolidatedData.summary.totalClicks).toBe(500)
    expect(body.data.opportunities.pages).toEqual([])
    expect(body.data.trends.improving).toBe(10)
    expect(body.data.aiResult.recommendations).toHaveLength(1)
    expect(body.data.contentAudit).toBeTruthy()
    expect(body.data.intentAnalysis).toBeTruthy()
  })

  it('should load impact data via getEffectivenessSummary', async () => {
    const env = makeEnv({
      'latest-consolidated': JSON.stringify({})
    })
    const req = makeRequest('/api/analytics/overview')
    const res = await handleAnalyticsAPI(req, env)
    const body = await res.json()
    expect(body.data.impactData).toBeTruthy()
    expect(body.data.impactData.overall.successRate).toBe(0.6)
  })

  it('should handle missing KV data gracefully', async () => {
    const env = makeEnv() // empty stores
    const req = makeRequest('/api/analytics/overview')
    const res = await handleAnalyticsAPI(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.data.consolidatedData).toBeNull()
    expect(body.data.opportunities).toBeNull()
  })

  it('should load recommendation batches from KV_HISTORY', async () => {
    const env = makeEnv({
      'latest-consolidated': JSON.stringify({})
    }, {
      'recommendations:b1': JSON.stringify({
        id: 'b1', recommendations: [{ id: 'r1' }, { id: 'r2' }]
      }),
      'recommendations:b2': JSON.stringify({
        id: 'b2', recommendations: [{ id: 'r3' }]
      })
    })
    const req = makeRequest('/api/analytics/overview')
    const res = await handleAnalyticsAPI(req, env)
    const body = await res.json()
    expect(body.data.recommendationBatches).toHaveLength(2)
  })

  it('GET /api/analytics-consolidated/detail returns recommendations family with limit', async () => {
    const env = makeEnv({
      'latest-ai-result': JSON.stringify({
        recommendations: [
          { id: 'r1', title: 'One' },
          { id: 'r2', title: 'Two' },
          { id: 'r3', title: 'Three' }
        ]
      })
    })

    const req = makeRequest('/api/analytics-consolidated/detail?family=recommendations&limit=2')
    const res = await handleAnalyticsAPI(req, env)
    expect(res.status).toBe(200)

    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.family).toBe('recommendations')
    expect(body.total).toBe(3)
    expect(body.items).toHaveLength(2)
  })

  it('GET /api/analytics-consolidated/detail rejects unsupported families', async () => {
    const env = makeEnv({ 'latest-consolidated': JSON.stringify({}) })
    const req = makeRequest('/api/analytics-consolidated/detail?family=unknown')
    const res = await handleAnalyticsAPI(req, env)
    expect(res.status).toBe(400)

    const body = await res.json()
    expect(body.success).toBe(false)
    expect(Array.isArray(body.supportedFamilies)).toBe(true)
  })

  it('should return 404 for unknown analytics route', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/analytics/nonexistent')
    const res = await handleAnalyticsAPI(req, env)
    expect(res.status).toBe(404)
  })

  it('should set Cache-Control header for overview', async () => {
    const env = makeEnv({ 'latest-consolidated': JSON.stringify({}) })
    const req = makeRequest('/api/analytics/overview')
    const res = await handleAnalyticsAPI(req, env)
    expect(res.headers.get('Cache-Control')).toContain('max-age=300')
  })
})


// ═══════════════════════════════════════════════════════════════════
// 3. handleAIRoutes — Chat Response Normalization (ALL 6 VARIANTS)
// ═══════════════════════════════════════════════════════════════════

describe('AI Chat Response Normalization', () => {
  let handleAIRoutes

  function setupAIRoutes(converseResponse) {
    return async () => {
      vi.resetModules()
      vi.clearAllMocks()

      vi.doMock('../../src/ai/ai-engine-client.mjs', () => ({
        createAiEngineClient: vi.fn(() => ({
          enabled: true,
          isAvailable: vi.fn(async () => true),
          converse: vi.fn(async () => converseResponse),
          getStatus: vi.fn(async () => ({ available: true })),
          getCapabilities: vi.fn(async () => ({ capabilities: [] }))
        }))
      }))

      const mod = await import('../../src/workers/routes/api-routes.mjs')
      handleAIRoutes = mod.handleAIRoutes
    }
  }

  const chatRequest = (env) => makeRequest('/api/ai/chat', {
    method: 'POST',
    body: { message: 'How is my site doing?' }
  })

  afterEach(() => { vi.restoreAllMocks() })

  it('should normalize "response" field', async () => {
    await setupAIRoutes({ response: 'Your site is doing great!' })()
    const env = makeEnv({ 'latest-consolidated': JSON.stringify({}) })
    const res = await handleAIRoutes(chatRequest(env), env)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.response).toBe('Your site is doing great.')
  })

  it('should normalize "message" field', async () => {
    await setupAIRoutes({ message: 'Traffic is up 20%.' })()
    const env = makeEnv({ 'latest-consolidated': JSON.stringify({}) })
    const res = await handleAIRoutes(chatRequest(env), env)
    const body = await res.json()
    expect(body.response).toBe('Traffic is up 20%.')
  })

  it('should normalize "reply" field', async () => {
    await setupAIRoutes({ reply: 'Here is my analysis.' })()
    const env = makeEnv({ 'latest-consolidated': JSON.stringify({}) })
    const res = await handleAIRoutes(chatRequest(env), env)
    const body = await res.json()
    expect(body.response).toBe('Here is my analysis.')
  })

  it('should normalize "text" field', async () => {
    await setupAIRoutes({ text: 'Analysis complete.' })()
    const env = makeEnv({ 'latest-consolidated': JSON.stringify({}) })
    const res = await handleAIRoutes(chatRequest(env), env)
    const body = await res.json()
    expect(body.response).toBe('Analysis complete.')
  })

  it('should normalize "content" field', async () => {
    await setupAIRoutes({ content: 'Site looks healthy.' })()
    const env = makeEnv({ 'latest-consolidated': JSON.stringify({}) })
    const res = await handleAIRoutes(chatRequest(env), env)
    const body = await res.json()
    expect(body.response).toBe('Site looks healthy.')
  })

  it('should return empty string when no recognized field', async () => {
    await setupAIRoutes({ unknownField: 'value' })()
    const env = makeEnv({ 'latest-consolidated': JSON.stringify({}) })
    const res = await handleAIRoutes(chatRequest(env), env)
    const body = await res.json()
    expect(body.response).toBe('')
  })

  it('should prefer "response" over "message" when both present', async () => {
    await setupAIRoutes({ response: 'From response.', message: 'From message' })()
    const env = makeEnv({ 'latest-consolidated': JSON.stringify({}) })
    const res = await handleAIRoutes(chatRequest(env), env)
    const body = await res.json()
    expect(body.response).toBe('From response.')
  })

  it('should return 400 when message is missing', async () => {
    await setupAIRoutes({})()
    const env = makeEnv({ 'latest-consolidated': JSON.stringify({}) })
    const req = makeRequest('/api/ai/chat', { method: 'POST', body: {} })
    const res = await handleAIRoutes(req, env)
    expect(res.status).toBe(400)
  })

  it('should return 503 when AI engine is not enabled', async () => {
    vi.resetModules()
    vi.clearAllMocks()
    vi.doMock('../../src/ai/ai-engine-client.mjs', () => ({
      createAiEngineClient: vi.fn(() => ({
        enabled: false
      }))
    }))
    const mod = await import('../../src/workers/routes/api-routes.mjs')
    handleAIRoutes = mod.handleAIRoutes

    const env = makeEnv()
    const req = makeRequest('/api/ai/chat', { method: 'POST', body: { message: 'hello' } })
    const res = await handleAIRoutes(req, env)
    expect(res.status).toBe(503)
  })

  it('should return 502 when AI engine returns null', async () => {
    await setupAIRoutes(null)()
    const env = makeEnv({ 'latest-consolidated': JSON.stringify({}) })
    const res = await handleAIRoutes(chatRequest(env), env)
    expect(res.status).toBe(502)
    const body = await res.json()
    expect(body.error).toContain('did not return a response')
  })

  it('should pass conversation history to AI engine', async () => {
    let capturedContext
    vi.resetModules()
    vi.clearAllMocks()
    vi.doMock('../../src/ai/ai-engine-client.mjs', () => ({
      createAiEngineClient: vi.fn(() => ({
        enabled: true,
        isAvailable: vi.fn(async () => true),
        converse: vi.fn(async (msg, ctx) => {
          capturedContext = ctx
          return { response: 'ok' }
        })
      }))
    }))
    const mod = await import('../../src/workers/routes/api-routes.mjs')
    handleAIRoutes = mod.handleAIRoutes

    const env = makeEnv({ 'latest-consolidated': JSON.stringify({ gsc: { queries: [], pages: [] } }) })
    const req = makeRequest('/api/ai/chat', {
      method: 'POST',
      body: { message: 'follow up', history: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }] }
    })
    await handleAIRoutes(req, env)
    expect(capturedContext.history).toHaveLength(2)
  })
})


// ═══════════════════════════════════════════════════════════════════
// 4. AI content rewrites endpoint
// ═══════════════════════════════════════════════════════════════════

describe('AI content-rewrites & generate-rewrites', () => {
  let handleAIRoutes

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()

    vi.doMock('../../src/ai/ai-engine-client.mjs', () => ({
      createAiEngineClient: vi.fn(() => ({
        enabled: true,
        isAvailable: vi.fn(async () => true)
      }))
    }))

    vi.doMock('../../src/ai/analytics-orchestrator.mjs', () => ({
      createAnalyticsOrchestrator: vi.fn(() => ({
        runContentRewrites: vi.fn(async () => ({
          rewrites: [{ url: 'https://example.com/a', title: { before: 'Old', after: 'New' } }]
        }))
      }))
    }))

    const mod = await import('../../src/workers/routes/api-routes.mjs')
    handleAIRoutes = mod.handleAIRoutes
  })

  afterEach(() => { vi.restoreAllMocks() })

  it('GET /api/ai/content-rewrites — returns stored rewrites', async () => {
    const env = makeEnv({
      'latest-content-rewrites': JSON.stringify({ rewrites: [{ url: '/a' }, { url: '/b' }] })
    })
    const req = makeRequest('/api/ai/content-rewrites')
    const res = await handleAIRoutes(req, env)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.rewrites).toHaveLength(2)
    expect(body.hasData).toBe(true)
  })

  it('GET /api/ai/content-rewrites — handles empty storage', async () => {
    const env = makeEnv()
    const req = makeRequest('/api/ai/content-rewrites')
    const res = await handleAIRoutes(req, env)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.rewrites).toEqual([])
    expect(body.hasData).toBe(false)
  })

  it('POST /api/ai/generate-rewrites — triggers rewrite generation', async () => {
    const env = makeEnv({
      'latest-consolidated': JSON.stringify({}),
      'latest-content-rewrites': JSON.stringify({
        rewrites: [{ url: 'https://example.com/a', title: { before: 'Old', after: 'New' } }],
        pages: [{ url: 'https://example.com/a' }]
      })
    })
    const req = makeRequest('/api/ai/generate-rewrites', { method: 'POST' })
    const res = await handleAIRoutes(req, env)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.rewrites).toHaveLength(1)
    expect(body.pagesProcessed).toBe(1)
  })
})


// ═══════════════════════════════════════════════════════════════════
// 4.5. processAIResponse — AI response formatting rules
// ═══════════════════════════════════════════════════════════════════

describe('processAIResponse', () => {
  let processAIResponse

  beforeEach(async () => {
    vi.resetModules()
    const mod = await import('../../src/workers/routes/api-routes.mjs')
    processAIResponse = mod.processAIResponse
  })

  it('should remove enthusiastic phrases', () => {
    const input = 'Great question! That is excellent. Good point about the CTR.'
    const result = processAIResponse(input)
    expect(result).toBe('That is. point about the CTR.')
  })

  it('should convert bullet points to prose', () => {
    const input = 'Here are the issues:\n- Low CTR\n- Poor titles\n- Missing keywords'
    const result = processAIResponse(input)
    expect(result).toBe('Here are the issues: Low CTR Poor titles Missing keywords.')
  })

  it('should limit to maximum 3 paragraphs', () => {
    const input = 'Para 1.\n\nPara 2.\n\nPara 3.\n\nPara 4.\n\nPara 5.'
    const result = processAIResponse(input)
    const paragraphs = result.split('\n\n')
    expect(paragraphs.length).toBeLessThanOrEqual(3)
  })

  it('should remove passive endings', () => {
    const input = 'Your CTR is low. Would you like me to help? Let me know if you need anything.'
    const result = processAIResponse(input)
    expect(result).toBe('Your CTR is low.')
  })

  it('should format task references with arrow notation', () => {
    const context = {
      recommendations: [
        { title: 'Optimize Title Tags' },
        { title: 'Improve Meta Descriptions' }
      ]
    }
    const input = 'You should work on Optimize Title Tags and also Improve Meta Descriptions.'
    const result = processAIResponse(input, context)
    expect(result).toBe('You should work on → See task: Optimize Title Tags and also → See task: Improve Meta Descriptions.')
  })

  it('should handle multiple task reference patterns', () => {
    const context = {
      recommendations: [{ title: 'Fix Mobile Issues' }]
    }
    const inputs = [
      'Consider the task Fix Mobile Issues.',
      'Fix Mobile Issues is important.',
      'You need to Fix Mobile Issues now.'
    ]
    inputs.forEach(input => {
      const result = processAIResponse(input, context)
      expect(result).toContain('→ See task: Fix Mobile Issues')
    })
  })

  it('should clean up extra whitespace and punctuation', () => {
    const input = '  This   has    extra   spaces!!  '
    const result = processAIResponse(input)
    expect(result).toBe('This has extra spaces.')
  })

  it('should ensure responses end with proper punctuation', () => {
    const inputs = ['No punctuation', 'Ends with question?', 'Ends with exclamation!']
    inputs.forEach(input => {
      const result = processAIResponse(input)
      expect(result).toMatch(/[.!?]$/)
    })
  })

  it('should handle empty or null input', () => {
    expect(processAIResponse('')).toBe('')
    expect(processAIResponse(null)).toBe(null)
    expect(processAIResponse(undefined)).toBe(undefined)
  })

  it('should preserve exact numbers and data-driven content', () => {
    const input = 'Your impressions dropped 28% this week from 15,420 to 11,082 clicks.'
    const result = processAIResponse(input)
    expect(result).toBe('Your impressions dropped 28% this week from 15,420 to 11,082 clicks.')
  })
})


// ═══════════════════════════════════════════════════════════════════
// 5. handleActionRoutes — Error paths
// ═══════════════════════════════════════════════════════════════════

describe('handleActionRoutes error handling', () => {
  let handleActionRoutes

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()
    const mod = await import('../../src/workers/routes/api-routes.mjs')
    handleActionRoutes = mod.handleActionRoutes
  })

  afterEach(() => { vi.restoreAllMocks() })

  it('should return 404 for unknown action route', async () => {
    const env = makeEnv({}, {})
    const req = makeRequest('/api/actions/unknown')
    const res = await handleActionRoutes(req, env)
    expect(res.status).toBe(404)
  })

  it('should return 200 with empty recommendations when KV throws (error caught internally)', async () => {
    const env = makeEnv()
    // Make KV throw — but actionTracker.getActiveRecommendations catches internally
    env.KV_HISTORY.list = vi.fn(async () => { throw new Error('KV error') })
    const req = makeRequest('/api/actions/recommendations')
    const res = await handleActionRoutes(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.recommendations).toEqual([])
  })

  it('should return generated auto-fixes from latest-insights-engine (GET)', async () => {
    const env = makeEnv({
      'latest-insights-engine': JSON.stringify({
        agentActionable: [
          {
            type: 'entity-authority',
            severity: 'high',
            title: 'Missing sameAs',
            agentAction: 'generate_schema:sameAs',
            data: { entities: [{ name: 'Acme Corp' }] }
          }
        ]
      })
    }, {})

    const req = makeRequest('/api/actions/auto-fixes')
    const res = await handleActionRoutes(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.count).toBe(1)
    expect(body.fixes[0].agentAction).toBe('generate_schema:sameAs')
  })

  it('should generate auto-fixes from posted insights payload (POST)', async () => {
    const env = makeEnv({}, {})
    const req = makeRequest('/api/actions/auto-fixes', {
      method: 'POST',
      body: {
        insights: [
          {
            type: 'cwv-root-cause',
            severity: 'high',
            title: 'CWV root causes',
            agentAction: 'run_pagespeed_fix_sprint',
            data: {
              topCauses: [
                { rootCause: 'Render blocking resources', fix: 'Defer non-critical CSS', estimatedSavingsMs: 700 }
              ]
            }
          }
        ]
      }
    })

    const res = await handleActionRoutes(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.count).toBe(1)
    expect(body.fixes[0].fix.action).toBe('run_pagespeed_fix_sprint')
    expect(body.fixes[0].fix.checklist).toHaveLength(1)
  })

  it('should fallback to latest insights and include only agent-actionable entries', async () => {
    const env = makeEnv({
      'latest-insights-engine': JSON.stringify({
        insights: [
          {
            type: 'quick-win',
            severity: 'medium',
            title: 'No action insight'
          },
          {
            type: 'search-appearance',
            severity: 'high',
            title: 'Missing schema',
            agentAction: 'generate_schema:Organization',
            data: {}
          }
        ]
      })
    }, {})

    const req = makeRequest('/api/actions/auto-fixes')
    const res = await handleActionRoutes(req, env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.count).toBe(1)
    expect(body.fixes[0].agentAction).toBe('generate_schema:Organization')
  })
})
