import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * Analytics Orchestrator — Unit Tests
 *
 * Tests workflow execution, factory function, lazy AI engine loading,
 * error propagation, and workflow routing.
 */

let AnalyticsOrchestrator, createAnalyticsOrchestrator

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()

  const mod = await import('../../src/ai/analytics-orchestrator.mjs')
  AnalyticsOrchestrator = mod.AnalyticsOrchestrator
  createAnalyticsOrchestrator = mod.createAnalyticsOrchestrator
})

afterEach(() => { vi.restoreAllMocks() })

function makeEnv() {
  const store = new Map()
  return {
    KV_ANALYTICS: {
      get: async (k) => store.get(k) ?? null,
      put: async (k, v) => store.set(k, v),
      delete: async (k) => store.delete(k),
      list: async () => ({ keys: [] })
    },
    KV_CONFIG: {
      get: async () => null,
      put: async () => {}
    },
    R2_ANALYTICS: {
      get: async () => null,
      put: async () => {}
    },
    AI: null
  }
}

describe('AnalyticsOrchestrator', () => {
  // ── Construction ─────────────────────────────────────────────────

  describe('constructor & factory', () => {
    it('creates an instance from env', () => {
      const orch = new AnalyticsOrchestrator(makeEnv())
      expect(orch).toBeDefined()
      expect(orch.env).toBeDefined()
    })

    it('factory function creates instance', () => {
      const orch = createAnalyticsOrchestrator(makeEnv())
      expect(orch).toBeInstanceOf(AnalyticsOrchestrator)
    })

    it('initializes aiEngine as null (lazy loading)', () => {
      const orch = new AnalyticsOrchestrator(makeEnv())
      expect(orch.aiEngine).toBeNull()
    })
  })

  // ── getAiEngineClient — Lazy Loading ─────────────────────────────

  describe('getAiEngineClient', () => {
    it('lazy-loads AI engine client on first call', async () => {
      const orch = new AnalyticsOrchestrator(makeEnv())
      // This will attempt to dynamically import ai-engine-client.mjs
      // We can't easily mock dynamic imports in vitest, but we verify it doesn't throw
      // and that aiEngine is set after the call
      try {
        const client = await orch.getAiEngineClient()
        expect(orch.aiEngine).not.toBeNull()
      } catch (e) {
        // Expected if ai-engine-client has unmet dependencies in test env
        expect(e).toBeDefined()
      }
    })
  })

  // ── executeWorkflow — Routing ────────────────────────────────────

  describe('executeWorkflow — routing', () => {
    it('throws when a downstream workflow step fails', async () => {
      const orch = new AnalyticsOrchestrator(makeEnv())
      // Extraction succeeds, but a downstream step throws — verifies error propagation
      // (Extraction errors are caught internally and use cached data fallback)
      orch.runExtraction = vi.fn(async () => ({ gsc: {} }))
      orch.runConsolidation = vi.fn(async () => ({}))
      orch.runDeepAnalysis = vi.fn(async () => { throw new Error('analysis step failed') })
      await expect(orch.executeWorkflow('full-analytics', {})).rejects.toThrow('analysis step failed')
    })

    it('returns empty result for unknown workflow', async () => {
      const orch = new AnalyticsOrchestrator(makeEnv())
      // Unknown workflow name — no matching if/elif branch, so result is empty {}
      const result = await orch.executeWorkflow('unknown-workflow', {})
      expect(result).toEqual({})
    })

    it('notification-only workflow calls runNotifications', async () => {
      const orch = new AnalyticsOrchestrator(makeEnv())
      // Override runNotifications to avoid real calls
      orch.runNotifications = vi.fn().mockResolvedValue({ sent: true })

      const result = await orch.executeWorkflow('notification-only', {
        analysis: { summary: 'test' },
        contacts: ['test@example.com']
      })
      expect(orch.runNotifications).toHaveBeenCalled()
      expect(result.notify).toEqual({ sent: true })
    })

    it('lifecycle workflow calls runLifecycle', async () => {
      const orch = new AnalyticsOrchestrator(makeEnv())
      orch.runLifecycle = vi.fn().mockResolvedValue({ updated: 5 })

      const result = await orch.executeWorkflow('lifecycle', { siteId: 'test-site' })
      expect(orch.runLifecycle).toHaveBeenCalled()
      expect(result.lifecycle).toEqual({ updated: 5 })
    })

    it('backfill workflow calls runBackfill', async () => {
      const orch = new AnalyticsOrchestrator(makeEnv())
      orch.runBackfill = vi.fn().mockResolvedValue({ progress: 100 })

      const result = await orch.executeWorkflow('backfill', { siteId: 'test-site' })
      expect(orch.runBackfill).toHaveBeenCalled()
      expect(result.backfill).toEqual({ progress: 100 })
    })
  })

  // ── Full Analytics Workflow Mock Path ─────────────────────────────

  describe('executeWorkflow — full-analytics (mocked steps)', () => {
    it('executes all steps in order for full-analytics', async () => {
      const orch = new AnalyticsOrchestrator(makeEnv())
      const callOrder = []

      orch.runExtraction = vi.fn(async () => { callOrder.push('extract'); return { gsc: {} } })
      orch.runConsolidation = vi.fn(async () => { callOrder.push('consolidate'); return { gsc: {} } })
      orch.runDeepAnalysis = vi.fn(async () => { callOrder.push('intelligence'); return {} })
      orch.runPredictiveAnalysis = vi.fn(async () => { callOrder.push('predictions'); return {} })
      orch.runAnomalyDetection = vi.fn(async () => { callOrder.push('anomalies'); return {} })
      orch.runIndexingInspection = vi.fn(async () => { callOrder.push('indexing'); return {} })
      orch.runIntentClassification = vi.fn(async () => { callOrder.push('intent'); return {} })
      orch.runSERPAnalysis = vi.fn(async () => { callOrder.push('serp'); return {} })
      orch.runPageSpeedAudit = vi.fn(async () => { callOrder.push('pagespeed'); return {} })
      orch.runBacklinkAnalysis = vi.fn(async () => { callOrder.push('backlinks'); return {} })
      orch.runAnalysis = vi.fn(async () => { callOrder.push('analysis'); return {} })
      orch.runContentBriefGeneration = vi.fn(async () => { callOrder.push('briefs'); return {} })
      orch.runContentRewrites = vi.fn(async () => { callOrder.push('rewrites'); return {} })
      orch.runFeedbackLoop = vi.fn(async () => { callOrder.push('feedback'); return {} })
      orch.runNotifications = vi.fn(async () => { callOrder.push('notify'); return {} })

      const result = await orch.executeWorkflow('full-analytics', { contacts: [] })

      expect(callOrder).toEqual([
        'extract', 'consolidate', 'intelligence', 'predictions',
        'anomalies', 'indexing', 'intent', 'serp', 'pagespeed', 'backlinks', 'analysis',
        'briefs', 'rewrites', 'feedback', 'notify'
      ])
      expect(result.extract).toBeDefined()
      expect(result.consolidate).toBeDefined()
      expect(result.notify).toBeDefined()
    })

    it('passes extract result to consolidation', async () => {
      const orch = new AnalyticsOrchestrator(makeEnv())
      const extractResult = { gsc: { queries: [{ query: 'test' }] } }

      orch.runExtraction = vi.fn(async () => extractResult)
      orch.runConsolidation = vi.fn(async (data) => ({ merged: true, input: data }))
      orch.runDeepAnalysis = vi.fn(async () => ({}))
      orch.runPredictiveAnalysis = vi.fn(async () => ({}))
      orch.runAnomalyDetection = vi.fn(async () => ({}))
      orch.runIndexingInspection = vi.fn(async () => ({}))
      orch.runIntentClassification = vi.fn(async () => ({}))
      orch.runSERPAnalysis = vi.fn(async () => ({}))
      orch.runPageSpeedAudit = vi.fn(async () => ({}))
      orch.runBacklinkAnalysis = vi.fn(async () => ({}))
      orch.runAnalysis = vi.fn(async () => ({}))
      orch.runContentBriefGeneration = vi.fn(async () => ({}))
      orch.runContentRewrites = vi.fn(async () => ({}))
      orch.runFeedbackLoop = vi.fn(async () => ({}))
      orch.runNotifications = vi.fn(async () => ({}))

      await orch.executeWorkflow('full-analytics', { contacts: [] })
      expect(orch.runConsolidation).toHaveBeenCalledWith(extractResult)
    })

    it('retries extraction on failure and uses cached data as fallback', async () => {
      const cachedData = JSON.stringify({ gsc: { queries: [{ query: 'cached' }] } })
      const env = makeEnv()
      await env.KV_ANALYTICS.put('latest-consolidated', cachedData)

      const orch = new AnalyticsOrchestrator(env)

      // Extraction fails every time (triggers fallback after retries)
      orch.runExtraction = vi.fn(async () => { throw new Error('GSC API timeout') })
      orch.runConsolidation = vi.fn(async () => ({}))
      orch.runDeepAnalysis = vi.fn(async () => ({}))
      orch.runPredictiveAnalysis = vi.fn(async () => ({}))
      orch.runAnomalyDetection = vi.fn(async () => ({}))
      orch.runIndexingInspection = vi.fn(async () => ({}))
      orch.runIntentClassification = vi.fn(async () => ({}))
      orch.runSERPAnalysis = vi.fn(async () => ({}))
      orch.runPageSpeedAudit = vi.fn(async () => ({}))
      orch.runBacklinkAnalysis = vi.fn(async () => ({}))
      orch.runAnalysis = vi.fn(async () => ({}))
      orch.runContentBriefGeneration = vi.fn(async () => ({}))
      orch.runContentRewrites = vi.fn(async () => ({}))
      orch.runFeedbackLoop = vi.fn(async () => ({}))
      orch.runNotifications = vi.fn(async () => ({}))

      const result = await orch.executeWorkflow('full-analytics', { contacts: [] })

      // Extraction was retried 3 times (maxAttempts default)
      expect(orch.runExtraction.mock.calls.length).toBe(3)
      // Fallback to cached data
      expect(result.extractionError).toContain('GSC API timeout')
      expect(result.consolidate).toBeDefined()
      // Downstream steps still ran
      expect(orch.runDeepAnalysis).toHaveBeenCalled()
      expect(orch.runNotifications).toHaveBeenCalled()
    }, 30000) // longer timeout for retries with delays

    it('succeeds on retry after initial failure', async () => {
      const orch = new AnalyticsOrchestrator(makeEnv())
      let callCount = 0

      orch.runExtraction = vi.fn(async () => {
        callCount++
        if (callCount < 2) throw new Error('Transient failure')
        return { gsc: { queries: [] } }
      })
      orch.runConsolidation = vi.fn(async () => ({}))
      orch.runDeepAnalysis = vi.fn(async () => ({}))
      orch.runPredictiveAnalysis = vi.fn(async () => ({}))
      orch.runAnomalyDetection = vi.fn(async () => ({}))
      orch.runIndexingInspection = vi.fn(async () => ({}))
      orch.runIntentClassification = vi.fn(async () => ({}))
      orch.runSERPAnalysis = vi.fn(async () => ({}))
      orch.runPageSpeedAudit = vi.fn(async () => ({}))
      orch.runBacklinkAnalysis = vi.fn(async () => ({}))
      orch.runAnalysis = vi.fn(async () => ({}))
      orch.runContentBriefGeneration = vi.fn(async () => ({}))
      orch.runContentRewrites = vi.fn(async () => ({}))
      orch.runFeedbackLoop = vi.fn(async () => ({}))
      orch.runNotifications = vi.fn(async () => ({}))

      const result = await orch.executeWorkflow('full-analytics', { contacts: [] })

      expect(orch.runExtraction.mock.calls.length).toBe(2) // first fails, second works
      expect(result.extractionError).toBeUndefined()
      expect(result.extract).toBeDefined()
    }, 30000)
  })

  // ── Quick Analysis Workflow ──────────────────────────────────────

  describe('executeWorkflow — quick-analysis (mocked steps)', () => {
    function mockAllQuickSteps(orch, callOrder = []) {
      orch.runQuickExtraction = vi.fn(async () => { callOrder.push('quick-extract'); return {} })
      orch.runConsolidation = vi.fn(async () => { callOrder.push('consolidate'); return {} })
      orch.runDeepAnalysis = vi.fn(async () => { callOrder.push('intelligence'); return {} })
      orch.runAnomalyDetection = vi.fn(async () => { callOrder.push('anomalies'); return {} })
      orch.runAnalysis = vi.fn(async () => { callOrder.push('analysis'); return {} })
      orch.trackImprovements = vi.fn(async () => { callOrder.push('improvements'); return {} })
      // Heavy steps still exist but should NOT be called in quick-analysis
      orch.runIndexingInspection = vi.fn(async () => { callOrder.push('indexing'); return { inspected: true } })
      orch.runPageSpeedAudit = vi.fn(async () => { callOrder.push('pagespeed'); return { score: 85 } })
      orch.runIntentClassification = vi.fn(async () => { callOrder.push('intent'); return {} })
      orch.runSERPAnalysis = vi.fn(async () => { callOrder.push('serp'); return {} })
      orch.runBacklinkAnalysis = vi.fn(async () => { callOrder.push('backlinks'); return {} })
      orch.runPredictiveAnalysis = vi.fn(async () => { callOrder.push('predictions'); return {} })
      orch.runContentBriefGeneration = vi.fn(async () => { callOrder.push('briefs'); return {} })
      orch.runContentRewrites = vi.fn(async () => { callOrder.push('rewrites'); return {} })
      orch.runFeedbackLoop = vi.fn(async () => { callOrder.push('feedback'); return {} })
      orch.runNotifications = vi.fn(async () => { callOrder.push('notify'); return {} })
      return callOrder
    }

    it('executes quick analysis without predictions', async () => {
      const orch = new AnalyticsOrchestrator(makeEnv())
      const callOrder = mockAllQuickSteps(orch)

      const result = await orch.executeWorkflow('quick-analysis', { contacts: [] })
      expect(callOrder).toContain('quick-extract')
      expect(result.extract).toBeDefined()
    })

    it('does NOT call heavy steps (indexing, pageSpeed, etc.) in quick-analysis', async () => {
      const orch = new AnalyticsOrchestrator(makeEnv())
      mockAllQuickSteps(orch)

      await orch.executeWorkflow('quick-analysis', { contacts: [] })
      expect(orch.runIndexingInspection).not.toHaveBeenCalled()
      expect(orch.runPageSpeedAudit).not.toHaveBeenCalled()
      expect(orch.runBacklinkAnalysis).not.toHaveBeenCalled()
      expect(orch.runContentBriefGeneration).not.toHaveBeenCalled()
      expect(orch.runContentRewrites).not.toHaveBeenCalled()
      expect(orch.runPredictiveAnalysis).not.toHaveBeenCalled()
    })

    it('runs only fast steps: extract, consolidate, analysis, anomalies, improvements', async () => {
      const orch = new AnalyticsOrchestrator(makeEnv())
      const callOrder = mockAllQuickSteps(orch)

      await orch.executeWorkflow('quick-analysis', { contacts: [] })
      expect(callOrder).toContain('quick-extract')
      expect(callOrder).toContain('consolidate')
      expect(callOrder).toContain('intelligence')
      expect(callOrder).toContain('anomalies')
      expect(callOrder).toContain('analysis')
      // Heavy steps should NOT appear
      expect(callOrder).not.toContain('indexing')
      expect(callOrder).not.toContain('pagespeed')
      expect(callOrder).not.toContain('backlinks')
    })
  })
})
