import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * API Endpoint Integration Tests
 * 
 * Tests the worker fetch handler directly with mock Request objects
 * and mock KV bindings — no wrangler dev server needed.
 */

// Import the worker default export (has fetch handler)
import worker from '../../src/workers/index-notification.mjs'

// ── helpers ──────────────────────────────────────────────────────

function createMockEnv() {
  const store = new Map()
  const makeKV = () => ({
    get: vi.fn(async (key, type) => {
      const val = store.get(key)
      if (val === undefined) return null
      if (type === 'json') return JSON.parse(val)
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
  })

  return {
    KV_ANALYTICS: makeKV(),
    KV_NOTIFICATIONS: makeKV(),
    KV_HISTORY: makeKV(),
    ADMIN_TOKEN: 'test-admin-token',
    ENCRYPTION_KEY: 'test-key-32chars-for-vitest-000',
    _store: store  // exposed so tests can inspect raw state
  }
}

function makeRequest(path, opts = {}) {
  const method = opts.method || 'GET'
  const headers = new Headers(opts.headers || {})
  // Simulate same-origin dashboard request (Referer from same host)
  if (!headers.has('Referer')) headers.set('Referer', 'http://localhost/dashboard')
  const url = `http://localhost${path}`
  const init = { method, headers }
  if (opts.body) init.body = opts.body
  return new Request(url, init)
}

async function callWorker(env, path, opts = {}) {
  const req = makeRequest(path, opts)
  const res = await worker.fetch(req, env, {})
  const text = await res.text()
  let body
  try { body = text ? JSON.parse(text) : null } catch { body = text }
  return { status: res.status, body }
}

// ── tests ────────────────────────────────────────────────────────

describe('API endpoint integration', () => {
  let env

  beforeEach(() => {
    vi.clearAllMocks()
    env = createMockEnv()
  })

  // ── Health check ───────────────────────────────────────────────

  it('should return healthy status from /health', async () => {
    const res = await callWorker(env, '/health')
    expect(res.status).toBe(200)
    expect(res.body.status).toBe('healthy')
    expect(res.body.service).toBe('visibility-analytics')
    // 3 KV checks + 1 AI Engine check (not_configured counts as healthy)
    expect(res.body.checks).toHaveLength(4)
    expect(res.body.checks.every(c => c.status === 'healthy' || c.status === 'not_configured')).toBe(true)
  })

  it('should serve cockpit at root', async () => {
    const req = makeRequest('/')
    const res = await worker.fetch(req, env, {})
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toMatch(/^text\/html/)
    expect(await res.text()).toContain('cockpit') // Should contain cockpit HTML
  })

  // ── 404 for unknown routes ─────────────────────────────────────

  it('should return 404 for unknown routes', async () => {
    const res = await callWorker(env, '/nonexistent')
    expect(res.status).toBe(404)
    expect(res.body.error).toBe('Not found')
  })

  // ── Full action lifecycle ──────────────────────────────────────

  it('should seed a recommendation and run the action flow', async () => {
    // Clear any previous test data
    await callWorker(env, '/__test/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix: 'recommendations:' })
    })

    const baselineDate = new Date()
    baselineDate.setDate(baselineDate.getDate() - 30)

    const batch = {
      batchId: 'e2e-batch-1',
      recommendations: [
        {
          id: 'e2e-rec-1',
          status: 'generated',
          title: 'E2E Recommendation',
          description: 'Test via API',
          category: 'content_optimization',
          baselineMetrics: {
            date: baselineDate.toISOString(),
            impressions: 100,
            clicks: 5,
            ctr: 0.05,
            position: 5
          },
          generatedAt: new Date().toISOString(),
          estimatedImpact: 'medium'
        }
      ]
    }

    // Seed the recommendation
    const seed = await callWorker(env, '/__test/seed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(batch)
    })
    expect(seed.status).toBe(200)
    expect(seed.body.success).toBe(true)

    // Verify recommendations endpoint
    const recs = await callWorker(env, '/api/actions/recommendations')
    expect(recs.status).toBe(200)
    expect(recs.body.success).toBe(true)
    expect(recs.body.recommendations.some(r => r.id === 'e2e-rec-1')).toBe(true)

    // Mark viewed
    const v = await callWorker(env, '/api/actions/view/e2e-rec-1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer test-admin-token' },
      body: JSON.stringify({ contact: 'e2e' })
    })
    expect(v.status).toBe(200)

    // Act
    const a = await callWorker(env, '/api/actions/act/e2e-rec-1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer test-admin-token' },
      body: JSON.stringify({ type: 'manual', description: 'done' })
    })
    expect(a.status).toBe(200)

    // Complete
    const c = await callWorker(env, '/api/actions/complete/e2e-rec-1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer test-admin-token' },
      body: JSON.stringify({ notes: 'finished', completedAt: new Date().toISOString() })
    })
    expect(c.status).toBe(200)

    // Trigger measurement
    const measure = await callWorker(env, '/__test/measure', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recId: 'e2e-rec-1',
        baselineMetrics: batch.recommendations[0].baselineMetrics,
        currentMetrics: {
          date: new Date().toISOString(),
          impressions: 150,
          clicks: 20,
          ctr: 0.133,
          position: 3
        }
      })
    })
    expect(measure.status).toBe(200)
    expect(measure.body.success).toBe(true)
    expect(measure.body.impact.recommendationId).toBe('e2e-rec-1')

    // Get impact stats
    const stats = await callWorker(env, '/api/actions/impact')
    expect(stats.status).toBe(200)
    expect(stats.body.success).toBe(true)
    expect(stats.body.stats.total).toBeGreaterThanOrEqual(1)
  })

  // ── Malformed JSON handling ────────────────────────────────────

  it('should return 400 for malformed JSON on /__test/seed', async () => {
    const res = await callWorker(env, '/__test/seed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{notjson'
    })
    expect(res.status).toBe(400)
    expect(res.body.error).toBe('Invalid JSON')
  })

  it('should return 400 for malformed JSON on /__test/measure', async () => {
    const res = await callWorker(env, '/__test/measure', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{foo'
    })
    expect(res.status).toBe(400)
    expect(res.body.error).toBe('Invalid JSON')
  })

  it('should return 400 for malformed JSON on /__test/clear', async () => {
    const res = await callWorker(env, '/__test/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{x'
    })
    expect(res.status).toBe(400)
    expect(res.body.error).toBe('Invalid JSON')
  })

  // ── Missing required fields ────────────────────────────────────

  it('should return 400 for seed payload missing required fields', async () => {
    const res = await callWorker(env, '/__test/seed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ foo: 'bar' })
    })
    expect(res.status).toBe(400)
    expect(res.body.error).toBe('Invalid seed payload')
  })

  it('should return 400 for measure payload missing required fields', async () => {
    const res = await callWorker(env, '/__test/measure', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recId: 'x' })
    })
    expect(res.status).toBe(400)
    expect(res.body.error).toBe('Invalid measure payload')
  })

  // ── Manual trigger ─────────────────────────────────────────────

  it('should reject manual trigger without auth', async () => {
    const res = await callWorker(env, '/trigger', { method: 'POST' })
    expect(res.status).toBe(401)
    expect(res.body.error).toBe('Unauthorized')
  })

  // ── Dashboard ──────────────────────────────────────────────────

  it('should serve dashboard HTML', async () => {
    const res = await callWorker(env, '/dashboard', {
      headers: { Authorization: 'Bearer test-admin-token' },
    })
    expect(res.status).toBe(200)
    // body is raw HTML string since it's not JSON
    expect(typeof res.body).toBe('string')
    expect(res.body).toContain('SEO Analytics Dashboard')
  })
})
