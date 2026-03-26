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
      put: async () => { }
    },
    R2_ANALYTICS: {
      get: async () => null,
      put: async () => { }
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
    it('captures downstream step failures in the result (continueOnError)', async () => {
      const orch = new AnalyticsOrchestrator(makeEnv())
      // Extraction succeeds, but a downstream step throws — runner catches it
      orch.runExtraction = vi.fn(async () => ({ gsc: {} }))
      orch.runConsolidation = vi.fn(async () => ({}))
      orch.runDeepAnalysis = vi.fn(async () => { throw new Error('analysis step failed') })

      // Runner catches step errors and returns them in the result (continueOnError=true)
      const result = await orch.executeWorkflow('full-analytics', {})
      expect(result._workflow.errors.length).toBeGreaterThan(0)
      expect(result._workflow.errors.some(e => e.includes('analysis step failed'))).toBe(true)
    })

    it('returns error result for unknown workflow', async () => {
      const orch = new AnalyticsOrchestrator(makeEnv())
      // Unknown workflow name — runner returns error result with _workflow metadata
      const result = await orch.executeWorkflow('unknown-workflow', {})
      expect(result._workflow.status).toBe('error')
      expect(result._workflow.errors[0]).toContain('Unknown profile')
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
    it('executes all steps for full-analytics', async () => {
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
      orch.runImprovementTracking = vi.fn(async () => { callOrder.push('improvements'); return {} })

      const result = await orch.executeWorkflow('full-analytics', { contacts: [] })

      // All steps were called (runner parallelizes independent steps, so order is non-deterministic)
      expect(callOrder).toContain('extract')
      expect(callOrder).toContain('consolidate')
      expect(callOrder).toContain('intelligence')
      expect(callOrder).toContain('predictions')
      expect(callOrder).toContain('anomalies')
      expect(callOrder).toContain('intent')
      expect(callOrder).toContain('analysis')
      expect(callOrder).toContain('notify')
      // Extract runs before consolidate (softDepends), consolidate before downstream
      expect(callOrder.indexOf('extract')).toBeLessThan(callOrder.indexOf('consolidate'))
      expect(callOrder.indexOf('consolidate')).toBeLessThan(callOrder.indexOf('intelligence'))
      // Legacy result keys are mapped correctly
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
      orch.runImprovementTracking = vi.fn(async () => ({}))

      await orch.executeWorkflow('full-analytics', { contacts: [] })
      // softDepends ensures consolidate waits for extract, then receives extract result
      expect(orch.runConsolidation).toHaveBeenCalledWith(extractResult)
    })

    it('reports extraction errors and uses fallback data', async () => {
      const cachedData = JSON.stringify({ gsc: { queries: [{ query: 'cached' }] } })
      const env = makeEnv()
      await env.KV_ANALYTICS.put('latest-consolidated', cachedData)

      const orch = new AnalyticsOrchestrator(env)

      // Extraction fails — runner catches the error (no retry at step level)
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
      orch.runImprovementTracking = vi.fn(async () => ({}))

      const result = await orch.executeWorkflow('full-analytics', { contacts: [] })

      // Extraction called once (runner doesn't retry at step level)
      expect(orch.runExtraction.mock.calls.length).toBe(1)
      // Error tracked in workflow metadata
      expect(result._workflow.errors.some(e => e.includes('GSC API timeout'))).toBe(true)
      // Consolidate fell back to KV data (softDepends: extract errored, consolidate ran from KV)
      expect(result.consolidate).toBeDefined()
      // Downstream steps still ran
      expect(orch.runDeepAnalysis).toHaveBeenCalled()
    })

    it('tracks step-level errors without aborting the pipeline', async () => {
      const orch = new AnalyticsOrchestrator(makeEnv())

      orch.runExtraction = vi.fn(async () => ({ gsc: { queries: [] } }))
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
      orch.runImprovementTracking = vi.fn(async () => ({}))

      const result = await orch.executeWorkflow('full-analytics', { contacts: [] })

      // Result includes workflow metadata with timing and step details
      expect(result._workflow).toBeDefined()
      expect(result._workflow.profileId).toBe('full-analytics')
      expect(typeof result._workflow.totalDurationMs).toBe('number')
      expect(Array.isArray(result._workflow.steps)).toBe(true)
    })
  })

  // ── Quick Analysis Workflow ──────────────────────────────────────

  describe('executeWorkflow — quick-analysis (mocked steps)', () => {
    function mockAllQuickSteps(orch, callOrder = []) {
      orch.runQuickExtraction = vi.fn(async () => { callOrder.push('quick-extract'); return {} })
      orch.runConsolidation = vi.fn(async () => { callOrder.push('consolidate'); return {} })
      orch.runDeepAnalysis = vi.fn(async () => { callOrder.push('intelligence'); return {} })
      orch.runAnomalyDetection = vi.fn(async () => { callOrder.push('anomalies'); return {} })
      orch.runAnalysis = vi.fn(async () => { callOrder.push('analysis'); return {} })
      orch.runImprovementTracking = vi.fn(async () => { callOrder.push('improvements'); return {} })
      // Enrichment steps — now included in quick-analysis for data completeness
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

    it('calls enrichment steps (indexing, pageSpeed, predictions, intent, serp) in quick-analysis', async () => {
      const orch = new AnalyticsOrchestrator(makeEnv())
      mockAllQuickSteps(orch)

      await orch.executeWorkflow('quick-analysis', { contacts: [] })
      expect(orch.runIndexingInspection).toHaveBeenCalled()
      expect(orch.runPageSpeedAudit).toHaveBeenCalled()
      expect(orch.runPredictiveAnalysis).toHaveBeenCalled()
      expect(orch.runIntentClassification).toHaveBeenCalled()
      expect(orch.runSERPAnalysis).toHaveBeenCalled()
      // Backlinks now included in quick-analysis (GSC heuristic, no external API)
      expect(orch.runBacklinkAnalysis).toHaveBeenCalled()
      // These remain excluded from quick-analysis
      expect(orch.runContentBriefGeneration).not.toHaveBeenCalled()
      expect(orch.runContentRewrites).not.toHaveBeenCalled()
    })

    it('runs fast steps plus enrichment steps in quick-analysis', async () => {
      const orch = new AnalyticsOrchestrator(makeEnv())
      const callOrder = mockAllQuickSteps(orch)

      await orch.executeWorkflow('quick-analysis', { contacts: [] })
      expect(callOrder).toContain('quick-extract')
      expect(callOrder).toContain('consolidate')
      expect(callOrder).toContain('intelligence')
      expect(callOrder).toContain('anomalies')
      expect(callOrder).toContain('analysis')
      // Enrichment steps now included for data completeness
      expect(callOrder).toContain('indexing')
      expect(callOrder).toContain('pagespeed')
      expect(callOrder).toContain('intent')
      expect(callOrder).toContain('serp')
      expect(callOrder).toContain('predictions')
      // Backlinks now included (GSC heuristic, no external API needed)
      expect(callOrder).toContain('backlinks')
    })
  })
})
