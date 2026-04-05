import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * Comprehensive AI Engine Integration Tests
 *
 * Covers:
 *  1. AiEngineClient — Service Binding vs HTTP fallback, all methods
 *  2. /api/ai/* routes via the worker fetch handler
 *  3. /dashboard/ai-* proxy routes
 *  4. Orchestrator runContentRewrites flow
 *  5. recommendation-engine-v2 AI refinement fix
 *  6. predictive-analytics AI forecast enhancement
 *  7. Health check includes AI Engine status
 */

// ── Helpers ────────────────────────────────────────────────────────────

function makeKV(store = new Map()) {
  return {
    get: vi.fn(async (key, type) => {
      const val = store.get(key)
      if (val === undefined) return null
      if (type === 'json') return typeof val === 'string' ? JSON.parse(val) : val
      return val
    }),
    put: vi.fn(async (key, value) => {
      store.set(key, typeof value === 'string' ? value : JSON.stringify(value))
    }),
    delete: vi.fn(async (key) => { store.delete(key) }),
    list: vi.fn(async ({ prefix, limit } = {}) => {
      const keys = []
      for (const k of store.keys()) {
        if (!prefix || k.startsWith(prefix)) {
          keys.push({ name: k })
          if (limit && keys.length >= limit) break
        }
      }
      return { keys }
    })
  }
}

function makeServiceBinding(responses = {}) {
  return {
    fetch: vi.fn(async (req) => {
      const url = new URL(req.url)
      const key = `${req.method || 'GET'}:${url.pathname}`
      const handler = responses[key] || responses[url.pathname]
      if (handler) return handler(req)
      return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 })
    })
  }
}

// ═════════════════════════════════════════════════════════════════════
// 1. AI Engine Client — Unit Tests
// ═════════════════════════════════════════════════════════════════════

describe('AiEngineClient (enhanced)', () => {
  let AiEngineClient, createAiEngineClient

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()
    const mod = await import('../../src/ai/ai-engine-client.mjs')
    AiEngineClient = mod.AiEngineClient
    createAiEngineClient = mod.createAiEngineClient
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  // ── Constructor / enabled logic ──────────────────────────────────

  it('should prefer Service Binding when both are configured', () => {
    const sb = makeServiceBinding()
    const client = createAiEngineClient({
      AI_ENGINE: sb,
      AI_ENGINE_URL: 'https://example.com',
      AI_ENGINE_TOKEN: 'tok'
    })
    expect(client.enabled).toBe(true)
    expect(client.serviceBinding).toBe(sb)
  })

  it('should enable via HTTP fallback when no Service Binding', () => {
    const client = createAiEngineClient({
      AI_ENGINE_URL: 'https://ai.example.com',
      AI_ENGINE_TOKEN: 'tok'
    })
    expect(client.enabled).toBe(true)
    expect(client.serviceBinding).toBeUndefined()
  })

  it('should enable via Service Binding alone (no URL/token needed)', () => {
    const client = createAiEngineClient({ AI_ENGINE: makeServiceBinding() })
    expect(client.enabled).toBe(true)
  })

  it('should be disabled when nothing is configured', () => {
    const client = createAiEngineClient({})
    expect(client.enabled).toBe(false)
  })

  it('should be disabled with only URL (no token)', () => {
    const client = createAiEngineClient({ AI_ENGINE_URL: 'https://ai.example.com' })
    expect(client.enabled).toBe(false)
  })

  // ── _fetch routing ───────────────────────────────────────────────

  it('should route through Service Binding when available', async () => {
    const sb = makeServiceBinding({
      '/ai/capabilities': () => new Response(JSON.stringify({ capabilities: ['test'] }), { status: 200 })
    })
    const client = createAiEngineClient({ AI_ENGINE: sb })

    const available = await client.isAvailable()
    expect(available).toBe(true)
    expect(sb.fetch).toHaveBeenCalledTimes(1)

    // Verify the constructed Request goes to the SB
    // Note: cf-worker header is set automatically by Cloudflare for service bindings,
    // so the client no longer sends a custom x-ai-engine-service header.
    const calledReq = sb.fetch.mock.calls[0][0]
    expect(calledReq.url).toContain('ai-engine/ai/capabilities')
    expect(calledReq.headers.get('Content-Type')).toBe('application/json')
  })

  it('should fall back to HTTP with Bearer token when no Service Binding', async () => {
    global.fetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ capabilities: ['test'] }), { status: 200 })
    )
    const client = createAiEngineClient({
      AI_ENGINE_URL: 'https://ai.test.com',
      AI_ENGINE_TOKEN: 'secret-123'
    })

    const available = await client.isAvailable()
    expect(available).toBe(true)
    expect(global.fetch).toHaveBeenCalledWith(
      'https://ai.test.com/ai/capabilities',
      expect.objectContaining({
        headers: expect.objectContaining({
          'Authorization': 'Bearer secret-123'
        })
      })
    )
  })

  // ── All methods return null when disabled ────────────────────────

  it('should return null for all methods when disabled', async () => {
    const client = createAiEngineClient({})
    expect(await client.isAvailable()).toBe(false)
    expect(await client.getCapabilities()).toBe(null)
    expect(await client.classifyIntents(['test'])).toBe(null)
    expect(await client.diagnoseAnomalies([], {})).toBe(null)
    expect(await client.clusterKeywords(['test'])).toBe(null)
    expect(await client.rewriteContent([])).toBe(null)
    expect(await client.refineRecommendations([])).toBe(null)
    expect(await client.generateForecast([])).toBe(null)
    expect(await client.converse('hi')).toBe(null)
    expect(await client.batchAnalyze({})).toBe(null)
  })

  // ── getStatus ────────────────────────────────────────────────────

  it('should return full status when AI Engine is available', async () => {
    const sb = makeServiceBinding({
      '/ai/capabilities': () => new Response(JSON.stringify({
        capabilities: ['intent-classify', 'content-rewrite'],
        providers: { anthropic: true }
      }))
    })
    const client = createAiEngineClient({ AI_ENGINE: sb })

    const status = await client.getStatus()
    expect(status.enabled).toBe(true)
    expect(status.available).toBe(true)
    expect(status.connectionMethod).toBe('service-binding')
    expect(status.capabilities).toContain('intent-classify')
  })

  it('should return disabled status when not configured', async () => {
    const client = createAiEngineClient({})
    const status = await client.getStatus()
    expect(status).toEqual({ enabled: false })
  })

  // ── batchAnalyze ─────────────────────────────────────────────────

  it('should call /ai/batch-analyze with payload', async () => {
    const sb = makeServiceBinding({
      'POST:/ai/batch-analyze': async (req) => {
        const body = await req.json()
        return new Response(JSON.stringify({
          intents: body.intents ? [{ intent: 'transactional' }] : [],
          forecasts: body.forecasts ? [{ day: 1, value: 100 }] : []
        }))
      }
    })
    const client = createAiEngineClient({ AI_ENGINE: sb })

    const result = await client.batchAnalyze({
      intents: { keywords: ['buy shoes'] },
      forecasts: { timeSeries: [{ date: '2025-01-01', clicks: 10 }] }
    })

    expect(result.intents).toHaveLength(1)
    expect(result.forecasts).toHaveLength(1)
  })

  // ── converse with history ────────────────────────────────────────

  it('should send history in converse call', async () => {
    let capturedBody = null
    const sb = makeServiceBinding({
      'POST:/ai/chat': async (req) => {
        capturedBody = await req.json()
        return new Response(JSON.stringify({ reply: 'Hello!' }))
      }
    })
    const client = createAiEngineClient({ AI_ENGINE: sb })

    const result = await client.converse('What dropped?', {
      summary: { totalClicks: 100 },
      history: [
        { role: 'user', content: 'Show me traffic' },
        { role: 'assistant', content: 'Here are your metrics...' }
      ]
    })

    expect(result.reply).toBe('Hello!')
    expect(capturedBody.message).toBe('What dropped?')
    expect(capturedBody.history).toHaveLength(2)
    expect(capturedBody.analyticsContext.summary.totalClicks).toBe(100)
  })

  // ── Graceful error handling ──────────────────────────────────────

  it('should return null on network errors for all methods', async () => {
    const sb = makeServiceBinding({
      '/ai/capabilities': () => { throw new Error('Connection refused') }
    })
    // For non-capabilities routes, also throw
    sb.fetch = vi.fn().mockRejectedValue(new Error('Connection refused'))

    const client = createAiEngineClient({ AI_ENGINE: sb })

    expect(await client.isAvailable()).toBe(false)
    expect(await client.getCapabilities()).toBe(null)
    expect(await client.classifyIntents(['test'])).toBe(null)
    expect(await client.rewriteContent([])).toBe(null)
    expect(await client.generateForecast([])).toBe(null)
    expect(await client.converse('test')).toBe(null)
    expect(await client.batchAnalyze({})).toBe(null)
  }, 30000)

  it('should return null on HTTP error responses', async () => {
    const sb = makeServiceBinding()
    sb.fetch = vi.fn().mockResolvedValue(new Response('Internal Error', { status: 500 }))

    const client = createAiEngineClient({ AI_ENGINE: sb })

    expect(await client.classifyIntents(['test'])).toBe(null)
    expect(await client.rewriteContent([])).toBe(null)
  })
})


// ═════════════════════════════════════════════════════════════════════
// 2. /api/ai/* Routes — Integration Tests
// ═════════════════════════════════════════════════════════════════════

describe('API AI Routes (/api/ai/*)', () => {
  let worker

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()
    worker = (await import('../../src/workers/index-notification.mjs')).default
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  function makeEnv(overrides = {}) {
    const store = new Map()
    store.set('latest-consolidated', JSON.stringify({
      summary: { totalImpressions: 5000, totalClicks: 200 },
      gsc: {
        queries: [{ query: 'test keyword', clicks: 50, impressions: 1000, ctr: 0.05, position: 5 }],
        pages: [{ page: '/test', clicks: 50, impressions: 1000 }]
      }
    }))
    store.set('latest-content-rewrites', JSON.stringify({
      rewrites: [{ url: '/test', title: 'Improved Title' }],
      generatedAt: '2025-01-01T00:00:00Z'
    }))
    return {
      ADMIN_TOKEN: 'test-admin-token',
      ENCRYPTION_KEY: 'test-key-32chars-for-vitest-000',
      KV_ANALYTICS: makeKV(store),
      KV_NOTIFICATIONS: makeKV(),
      KV_HISTORY: makeKV(),
      ...overrides
    }
  }

  it('GET /api/ai/status should return disabled when no AI Engine', async () => {
    const env = makeEnv()
    const req = new Request('http://localhost/api/ai/status')
    const res = await worker.fetch(req, env, {})
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.success).toBe(true)
    expect(body.enabled).toBe(false)
  })

  it('GET /api/ai/status should return connected when Service Binding is healthy', async () => {
    const sb = makeServiceBinding({
      '/ai/capabilities': () => new Response(JSON.stringify({
        capabilities: ['intent-classify', 'content-rewrite'],
        providers: { anthropic: true }
      }))
    })
    const env = makeEnv({ AI_ENGINE: sb })
    const req = new Request('http://localhost/api/ai/status')
    const res = await worker.fetch(req, env, {})
    const body = await res.json()

    expect(body.success).toBe(true)
    expect(body.enabled).toBe(true)
    expect(body.available).toBe(true)
    expect(body.connectionMethod).toBe('service-binding')
  })

  it('POST /api/ai/chat should reject empty message', async () => {
    const sb = makeServiceBinding({
      '/ai/capabilities': () => new Response(JSON.stringify({ capabilities: [] }))
    })
    const env = makeEnv({ AI_ENGINE: sb })
    const req = new Request('http://localhost/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer test-admin-token' },
      body: JSON.stringify({})
    })
    const res = await worker.fetch(req, env, {})
    expect(res.status).toBe(400)
  })

  it('POST /api/ai/chat should return 503 when AI Engine not configured', async () => {
    const env = makeEnv()
    const req = new Request('http://localhost/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer test-admin-token' },
      body: JSON.stringify({ message: 'Hello' })
    })
    const res = await worker.fetch(req, env, {})
    expect(res.status).toBe(503)
  })

  it('POST /api/ai/chat should forward to AI Engine and return response', async () => {
    const sb = makeServiceBinding({
      '/ai/capabilities': () => new Response(JSON.stringify({ capabilities: [] })),
      'POST:/ai/chat': () => new Response(JSON.stringify({
        reply: 'Your traffic has 5000 impressions and 200 clicks.',
        sources: ['consolidated data']
      }))
    })
    const env = makeEnv({ AI_ENGINE: sb })
    const req = new Request('http://localhost/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer test-admin-token' },
      body: JSON.stringify({ message: 'How is my traffic?' })
    })
    const res = await worker.fetch(req, env, {})
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.success).toBe(true)
    expect(body.reply).toContain('impressions')
  })

  it('GET /api/ai/content-rewrites should return stored rewrites', async () => {
    const env = makeEnv()
    const req = new Request('http://localhost/api/ai/content-rewrites')
    const res = await worker.fetch(req, env, {})
    const body = await res.json()

    expect(body.success).toBe(true)
    expect(body.hasData).toBe(true)
    expect(body.rewrites).toHaveLength(1)
  })

  it('GET /api/ai/content-rewrites should return null when no data', async () => {
    const env = makeEnv()
    // Remove the pre-seeded rewrites
    env.KV_ANALYTICS.get = vi.fn(async (key, type) => {
      if (key === 'latest-content-rewrites') return null
      return null
    })
    const req = new Request('http://localhost/api/ai/content-rewrites')
    const res = await worker.fetch(req, env, {})
    const body = await res.json()

    expect(body.success).toBe(true)
    expect(body.hasData).toBe(false)
  })

  it('should return 404 for unknown /api/ai/* routes', async () => {
    const env = makeEnv()
    const req = new Request('http://localhost/api/ai/nonexistent')
    const res = await worker.fetch(req, env, {})
    expect(res.status).toBe(404)
  })
})


// ═════════════════════════════════════════════════════════════════════
// 3. Dashboard AI Proxy Routes
// ═════════════════════════════════════════════════════════════════════

describe('Dashboard AI Proxy Routes (/dashboard/ai-*)', () => {
  let worker

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()
    worker = (await import('../../src/workers/index-notification.mjs')).default
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  function makeEnvWithAI() {
    const store = new Map()
    store.set('latest-consolidated', JSON.stringify({
      summary: { totalImpressions: 5000, totalClicks: 200 },
      gsc: {
        queries: Array.from({ length: 10 }, (_, i) => ({
          query: `keyword-${i}`, clicks: 50 - i, impressions: 1000 - i * 50,
          ctr: 0.05, position: 5 + i
        })),
        pages: [{ page: '/test', clicks: 100, impressions: 2000 }]
      },
      anomalies: [{ metric: 'clicks', type: 'drop', severity: 'high' }],
      trends: {
        dailyData: Array.from({ length: 10 }, (_, i) => ({
          date: `2025-01-${String(i + 1).padStart(2, '0')}`,
          impressions: 100 + i * 10, clicks: 5 + i, ctr: 0.05, position: 5
        }))
      }
    }))
    store.set('latest-content-audit', JSON.stringify({
      pages: [
        { url: 'https://example.com/test', title: 'Test', seo: { title: 'Test Page', metaDescription: 'A test' } }
      ]
    }))
    store.set('latest-ai-result', JSON.stringify({
      recommendations: [
        { title: 'Fix CTR', description: 'Improve CTR for page /test', category: 'ctr', priority: 'high', actions: ['Update title'] }
      ]
    }))

    const sb = makeServiceBinding({
      '/ai/capabilities': () => new Response(JSON.stringify({
        capabilities: ['intent-classify', 'content-rewrite', 'smart-forecast'],
        providers: { anthropic: true }
      })),
      'POST:/ai/intent-classify': () => new Response(JSON.stringify({
        classifications: [{ query: 'keyword-0', intent: 'informational', confidence: 0.9 }]
      })),
      'POST:/ai/anomaly-diagnose': () => new Response(JSON.stringify({
        diagnoses: [{ cause: 'Algorithm update', confidence: 0.8 }]
      })),
      'POST:/ai/embedding-cluster': () => new Response(JSON.stringify({
        clusters: [{ name: 'SEO Tools', keywords: ['keyword-0', 'keyword-1'] }]
      })),
      'POST:/ai/chat': () => new Response(JSON.stringify({
        reply: 'Your site is doing well with 200 clicks.'
      })),
      'POST:/ai/content-rewrite': () => new Response(JSON.stringify({
        rewrites: [{ url: '/test', title: 'Better Title' }]
      })),
      'POST:/ai/refine-recs': () => new Response(JSON.stringify({
        refined: [{ title: 'Refined Fix CTR', priority: 'critical' }]
      })),
      'POST:/ai/smart-forecast': () => new Response(JSON.stringify({
        forecast: [{ day: 1, impressions: 200, clicks: 10 }]
      }))
    })

    return {
      ADMIN_TOKEN: 'test-token-for-development-only',
      ENCRYPTION_KEY: 'test-key-32chars-for-vitest-000',
      KV_ANALYTICS: makeKV(store),
      KV_NOTIFICATIONS: makeKV(),
      KV_HISTORY: makeKV(),
      AI_ENGINE: sb,
      SITE_URL: 'https://example.com'
    }
  }

  async function dashPost(env, path, body = {}) {
    const req = new Request(`http://localhost${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Referer': 'http://localhost/dashboard' },
      body: JSON.stringify(body)
    })
    const res = await worker.fetch(req, env, {})
    return { status: res.status, body: await res.json() }
  }

  it('POST /dashboard/ai-check should return available with capabilities', async () => {
    const env = makeEnvWithAI()
    const { status, body } = await dashPost(env, '/dashboard/ai-check')
    expect(status).toBe(200)
    expect(body.success).toBe(true)
    expect(body.available).toBe(true)
    expect(body.capabilities).toContain('intent-classify')
  })

  it('POST /dashboard/ai-intent should classify keywords', async () => {
    const env = makeEnvWithAI()
    const { status, body } = await dashPost(env, '/dashboard/ai-intent')
    expect(status).toBe(200)
    expect(body.success).toBe(true)
  })

  it('POST /dashboard/ai-anomaly should diagnose anomalies', async () => {
    const env = makeEnvWithAI()
    const { status, body } = await dashPost(env, '/dashboard/ai-anomaly')
    expect(status).toBe(200)
    expect(body.success).toBe(true)
  })

  it('POST /dashboard/ai-cluster should cluster keywords', async () => {
    const env = makeEnvWithAI()
    const { status, body } = await dashPost(env, '/dashboard/ai-cluster')
    expect(status).toBe(200)
    expect(body.success).toBe(true)
  })

  it('POST /dashboard/ai-chat should forward message', async () => {
    const env = makeEnvWithAI()
    const { status, body } = await dashPost(env, '/dashboard/ai-chat', {
      message: 'How is traffic?',
      history: []
    })
    expect(status).toBe(200)
    expect(body.success).toBe(true)
    expect(body.reply).toBeDefined()
  })

  it('POST /dashboard/ai-chat should reject empty message', async () => {
    const env = makeEnvWithAI()
    const { status, body } = await dashPost(env, '/dashboard/ai-chat', {})
    expect(status).toBe(400)
    expect(body.success).toBe(false)
  })

  it('POST /dashboard/ai-rewrite should generate content rewrites', async () => {
    const env = makeEnvWithAI()
    const { status, body } = await dashPost(env, '/dashboard/ai-rewrite')
    expect(status).toBe(200)
    expect(body.success).toBe(true)
  })

  it('POST /dashboard/ai-refine should refine recommendations', async () => {
    const env = makeEnvWithAI()
    const { status, body } = await dashPost(env, '/dashboard/ai-refine')
    expect(status).toBe(200)
    expect(body.success).toBe(true)
  })

  it('POST /dashboard/ai-forecast should return forecast', async () => {
    const env = makeEnvWithAI()
    const { status, body } = await dashPost(env, '/dashboard/ai-forecast')
    expect(status).toBe(200)
    expect(body.success).toBe(true)
  })

  it('should return 503 when AI Engine not configured', async () => {
    const store = new Map()
    store.set('latest-consolidated', JSON.stringify({ summary: {}, gsc: { queries: [] } }))
    const env = {
      ADMIN_TOKEN: 'test-token-for-development-only',
      ENCRYPTION_KEY: 'test-key-32chars-for-vitest-000',
      KV_ANALYTICS: makeKV(store),
      KV_NOTIFICATIONS: makeKV(),
      KV_HISTORY: makeKV()
      // No AI_ENGINE, no AI_ENGINE_URL
    }
    const { status, body } = await dashPost(env, '/dashboard/ai-intent')
    expect(status).toBe(503)
    expect(body.success).toBe(false)
  })
})


// ═════════════════════════════════════════════════════════════════════
// 4. Orchestrator — runContentRewrites
// ═════════════════════════════════════════════════════════════════════

describe('Orchestrator runContentRewrites', () => {
  let AnalyticsOrchestrator

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()

    vi.doMock('@tamyla/clodo-framework', () => ({
      createDataService: vi.fn(() => ({
        find: vi.fn().mockResolvedValue([]),
        create: vi.fn().mockResolvedValue({ id: 'test-id' })
      })),
      schemaManager: { registerModel: vi.fn(), getModel: vi.fn() }
    }))

    const mod = await import('../../src/ai/analytics-orchestrator.mjs')
    AnalyticsOrchestrator = mod.AnalyticsOrchestrator
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('should skip when AI Engine is not configured', async () => {
    const env = {
      KV_ANALYTICS: makeKV(),
      KV_HISTORY: makeKV(),
      KV_NOTIFICATIONS: makeKV()
    }
    const orchestrator = new AnalyticsOrchestrator(env)
    const result = await orchestrator.runContentRewrites({})
    expect(result).toBeNull()
  })

  it('should skip when no content audit exists', async () => {
    const sb = makeServiceBinding({
      '/ai/capabilities': () => new Response(JSON.stringify({ capabilities: [] }))
    })
    const env = {
      KV_ANALYTICS: makeKV(),
      KV_HISTORY: makeKV(),
      KV_NOTIFICATIONS: makeKV(),
      AI_ENGINE: sb
    }
    const orchestrator = new AnalyticsOrchestrator(env)
    const result = await orchestrator.runContentRewrites({})
    expect(result).toBeNull()
  })

  it('should call rewriteContent and store results to KV', async () => {
    const store = new Map()
    store.set('latest-content-audit', JSON.stringify({
      pages: [
        { url: 'https://example.com/page-1', elements: { title: 'Page 1', metaDescription: 'Desc', h1s: ['Page 1'], wordCount: 1000 } },
        { url: 'https://example.com/page-2', elements: { title: 'Page 2', metaDescription: 'Desc 2', h1s: ['Page 2'], wordCount: 800 } }
      ]
    }))

    const sb = makeServiceBinding({
      '/ai/capabilities': () => new Response(JSON.stringify({ capabilities: ['content-rewrite'] })),
      'POST:/ai/content-rewrite': async (req) => {
        const body = await req.json()
        return new Response(JSON.stringify({
          rewrites: body.pages.map(p => ({
            url: p.url,
            title: { suggested: 'Better: ' + p.title, reasoning: 'More compelling' },
            description: { suggested: 'Better desc for ' + p.url, reasoning: 'Keyword-rich' }
          }))
        }))
      }
    })

    const kvAnalytics = makeKV(store)
    const env = {
      KV_ANALYTICS: kvAnalytics,
      KV_HISTORY: makeKV(),
      KV_NOTIFICATIONS: makeKV(),
      AI_ENGINE: sb,
      SITE_URL: 'https://example.com'
    }

    const consolidatedData = {
      gsc: {
        queryPageMap: [
          { page: 'https://example.com/page-1', query: 'keyword 1', impressions: 500, clicks: 25 },
          { page: 'https://example.com/page-2', query: 'keyword 2', impressions: 300, clicks: 15 }
        ]
      }
    }

    const orchestrator = new AnalyticsOrchestrator(env)
    const result = await orchestrator.runContentRewrites(consolidatedData)

    expect(result).not.toBeNull()
    expect(result.rewrites).toHaveLength(2)

    // Verify it was stored to KV
    expect(kvAnalytics.put).toHaveBeenCalledWith(
      'latest-content-rewrites',
      expect.any(String),
      expect.objectContaining({ expirationTtl: 604800 })
    )

    // Verify the stored data
    const storedRaw = kvAnalytics.put.mock.calls.find(c => c[0] === 'latest-content-rewrites')[1]
    const stored = JSON.parse(storedRaw)
    expect(stored.aiEnhanced).toBe(true)
    expect(stored.pagesProcessed).toBe(2)
  })
})


// ═════════════════════════════════════════════════════════════════════
// 5. Recommendation Engine v2 — AI Refinement Fix
// ═════════════════════════════════════════════════════════════════════

describe('Recommendation Engine v2 — AI refinement', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('should use refined recommendations (not parsed.recommendations) when AI Engine refines', async () => {
    const { generateRecommendations } = await import('../../src/ai/recommendation-engine-v2.mjs')

    const originalRec = {
      id: 'rec-1', priority: 'medium', category: 'content',
      title: 'Original Title', description: 'Original desc'
    }
    const refinedRec = {
      id: 'rec-1', priority: 'critical', category: 'content',
      title: 'AI-Refined Title', description: 'Much better desc'
    }

    // Mock Anthropic to return original rec
    const originalResponse = JSON.stringify({
      recommendations: [originalRec],
      summary: { totalOpportunityScore: 50 }
    })
    let fetchCallCount = 0
    global.fetch = vi.fn().mockImplementation(async (url) => {
      fetchCallCount++
      if (typeof url === 'string' && url.includes('anthropic')) {
        return {
          ok: true,
          json: () => Promise.resolve({
            content: [{ text: originalResponse }],
            usage: { input_tokens: 500, output_tokens: 300 }
          })
        }
      }
      // AI Engine refine call (HTTP fallback)
      return {
        ok: true,
        json: () => Promise.resolve({ refined: [refinedRec] })
      }
    })

    const env = {
      AI_PROVIDER: 'anthropic',
      ANTHROPIC_API_KEY: 'test-key',
      AI_ENGINE_URL: 'https://ai-engine.test.com',
      AI_ENGINE_TOKEN: 'tok',
      SITE_URL: 'https://example.com'
    }

    const result = await generateRecommendations({
      summary: { totalImpressions: 1000, totalClicks: 50 },
      period: { start: '2025-01-01', end: '2025-01-28' },
      metadata: {}
    }, env)

    // The critical fix: result should contain the REFINED rec, not the original
    expect(result.recommendations[0].title).toBe('AI-Refined Title')
    expect(result.recommendations[0].priority).toBe('critical')
  })

  it('should fall back to original recommendations when AI Engine is unavailable', async () => {
    const { generateRecommendations } = await import('../../src/ai/recommendation-engine-v2.mjs')

    const originalResponse = JSON.stringify({
      recommendations: [{ id: 'rec-1', priority: 'high', title: 'Original' }],
      summary: {}
    })

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({
        content: [{ text: originalResponse }],
        usage: { input_tokens: 500, output_tokens: 300 }
      })
    })

    const env = {
      AI_PROVIDER: 'anthropic',
      ANTHROPIC_API_KEY: 'test-key'
      // No AI_ENGINE_URL or AI_ENGINE — refinement skipped
    }

    const result = await generateRecommendations({
      summary: {},
      period: { start: '2025-01-01', end: '2025-01-28' },
      metadata: {}
    }, env)

    expect(result.recommendations[0].title).toBe('Original')
  })
})


// ═════════════════════════════════════════════════════════════════════
// 6. Health Check — AI Engine Status
// ═════════════════════════════════════════════════════════════════════

describe('Health Check with AI Engine', () => {
  let worker

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()

    // The worker entry point imports createLogger from @tamyla/clodo-framework
    // We need to mock it so the health check handler works
    vi.doMock('@tamyla/clodo-framework', () => ({
      createLogger: vi.fn(() => ({
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        debug: vi.fn()
      })),
      createDataService: vi.fn(() => ({
        find: vi.fn().mockResolvedValue([]),
        create: vi.fn().mockResolvedValue({ id: 'test-id' })
      })),
      schemaManager: { registerModel: vi.fn(), getModel: vi.fn() },
      FeatureFlagManager: vi.fn().mockImplementation(() => ({
        isEnabled: vi.fn().mockResolvedValue(false),
        getFlag: vi.fn().mockResolvedValue(null)
      }))
    }))

    worker = (await import('../../src/workers/index-notification.mjs')).default
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('should include ai_engine as not_configured when no bindings', async () => {
    const env = {
      ADMIN_TOKEN: 'test-token-for-development-only',
      ENCRYPTION_KEY: 'test-key-32chars-for-vitest-000',
      KV_ANALYTICS: makeKV(),
      KV_NOTIFICATIONS: makeKV(),
      KV_HISTORY: makeKV()
    }
    const req = new Request('http://localhost/health')
    const res = await worker.fetch(req, env, {})
    const body = await res.json()

    expect(body.status).toBe('healthy')
    const aiCheck = body.checks.find(c => c.name === 'ai_engine')
    expect(aiCheck).toBeDefined()
    expect(aiCheck.status).toBe('not_configured')
  })

  it('should include ai_engine as healthy when Service Binding responds', async () => {
    const sb = makeServiceBinding({
      '/ai/capabilities': () => new Response(JSON.stringify({ capabilities: [] }))
    })
    const env = {
      ADMIN_TOKEN: 'test-token-for-development-only',
      ENCRYPTION_KEY: 'test-key-32chars-for-vitest-000',
      KV_ANALYTICS: makeKV(),
      KV_NOTIFICATIONS: makeKV(),
      KV_HISTORY: makeKV(),
      AI_ENGINE: sb
    }
    const req = new Request('http://localhost/health')
    const res = await worker.fetch(req, env, {})
    const body = await res.json()

    const aiCheck = body.checks.find(c => c.name === 'ai_engine')
    expect(aiCheck.status).toBe('healthy')
    expect(aiCheck.connectionMethod).toBe('service-binding')
  })

  it('should include ai_engine as degraded when Service Binding fails', async () => {
    const sb = makeServiceBinding()
    sb.fetch = vi.fn().mockRejectedValue(new Error('Service unavailable'))

    const env = {
      ADMIN_TOKEN: 'test-token-for-development-only',
      ENCRYPTION_KEY: 'test-key-32chars-for-vitest-000',
      KV_ANALYTICS: makeKV(),
      KV_NOTIFICATIONS: makeKV(),
      KV_HISTORY: makeKV(),
      AI_ENGINE: sb
    }
    const req = new Request('http://localhost/health')
    const res = await worker.fetch(req, env, {})
    const body = await res.json()

    const aiCheck = body.checks.find(c => c.name === 'ai_engine')
    expect(aiCheck.status).toBe('degraded')
  }, 30000)
})
