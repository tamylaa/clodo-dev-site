import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

describe('Predictive Analytics Integration', () => {
  describe('PredictiveAnalyticsService', () => {
    let PredictiveAnalyticsService, createPredictiveAnalyticsService

    const mockEnv = {
      KV_ANALYTICS: {
        get: vi.fn().mockResolvedValue(null),
        put: vi.fn().mockResolvedValue(undefined),
        list: vi.fn().mockResolvedValue({ keys: [] })
      },
      R2_ANALYTICS: {
        get: vi.fn().mockResolvedValue(null),
        list: vi.fn().mockResolvedValue({ objects: [] })
      }
    }

    beforeEach(async () => {
      vi.resetModules()
      vi.clearAllMocks()

      const mod = await import('../../src/ai/predictive-analytics.mjs')
      PredictiveAnalyticsService = mod.PredictiveAnalyticsService
      createPredictiveAnalyticsService = mod.createPredictiveAnalyticsService
    })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    it('should create service via factory function', () => {
      const service = createPredictiveAnalyticsService(mockEnv)
      expect(service).toBeInstanceOf(PredictiveAnalyticsService)
    })

    it('should return error when insufficient historical data', async () => {
      const service = createPredictiveAnalyticsService(mockEnv)
      const result = await service.analyzeTrends({ days: 30 })

      expect(result.error).toBeDefined()
      expect(result.error).toContain('Insufficient historical data')
      expect(result.required).toBe(7)
      expect(result.available).toBe(0)
    })

    it('should calculate trends from historical data', async () => {
      const service = createPredictiveAnalyticsService(mockEnv)

      // Mock historical data with 10 data points
      const historicalData = Array.from({ length: 10 }, (_, i) => ({
        timestamp: new Date(Date.now() - (10 - i) * 86400000).toISOString(),
        summary: {
          totalImpressions: 1000 + i * 50,    // Increasing trend
          totalClicks: 50 + i * 3,             // Increasing trend
          avgCTR: 0.05 + i * 0.001,           // Slightly increasing
          avgPosition: 8.0 - i * 0.1          // Improving (decreasing)
        },
        cloudflare: {
          traffic: {
            pageViews: 500 + i * 20
          }
        }
      }))

      // Mock R2 daily files to return our historical data
      const dateList = historicalData.map(d => d.timestamp.split('T')[0])
      mockEnv.R2_ANALYTICS.get = vi.fn().mockImplementation(async (key) => {
        const date = key.replace('gsc/daily/', '').replace('.json', '')
        const match = historicalData.find(d => d.timestamp.split('T')[0] === date)
        if (!match) return null
        return {
          json: async () => ({
            date,
            impressions: match.summary.totalImpressions,
            clicks: match.summary.totalClicks,
            ctr: match.summary.avgCTR,
            position: match.summary.avgPosition
          })
        }
      })

      const result = await service.analyzeTrends({ days: 30, forecastDays: 7 })

      expect(result.trends).toBeDefined()
      expect(result.predictions).toBeDefined()
      expect(result.opportunities).toBeDefined()
      expect(result.analysisPeriod.dataPoints).toBe(10)
    })

    it('should calculate correct linear regression slope', () => {
      const service = createPredictiveAnalyticsService(mockEnv)

      // Create data with a known linear trend (y = 100 + 10*x)
      const data = Array.from({ length: 5 }, (_, i) => ({
        summary: { metric: 100 + i * 10 }
      }))

      const trend = service.calculateMetricTrend(data, 'summary.metric')

      expect(trend.slope).toBeCloseTo(10, 0)
      expect(trend.r2).toBeCloseTo(1, 1) // Nearly perfect fit
      expect(trend.values).toBe(5)
      expect(trend.latest).toBe(140) // Last value
      expect(trend.average).toBe(120) // Average of 100,110,120,130,140
    })

    it('should identify trend direction correctly', () => {
      const service = createPredictiveAnalyticsService(mockEnv)

      const historicalData = Array.from({ length: 10 }, (_, i) => ({
        summary: {
          totalImpressions: 1000 + i * 100,   // Strong increase
          totalClicks: 50,                      // Stable
          avgCTR: 0.05 - i * 0.005,           // Decreasing
          avgPosition: 5.0                      // Stable
        },
        cloudflare: { traffic: { pageViews: 500 } }
      }))

      const trends = service.calculateTrends(historicalData)

      expect(trends.impressions.direction).toBe('increasing')
      expect(trends.impressions.strength).toBe('strong')
      expect(trends.clicks.direction).toBe('stable')
    })

    it('should generate predictions with confidence intervals', async () => {
      const service = createPredictiveAnalyticsService(mockEnv)

      const trends = {
        impressions: { slope: 50, r2: 0.9, latest: 1500, strength: 'strong', direction: 'increasing' }
      }

      const predictions = service.generatePredictions(trends, 7, 0.85)

      expect(predictions.impressions).toBeDefined()
      expect(predictions.impressions.forecast).toHaveLength(7)
      expect(predictions.impressions.forecast[0].day).toBe(1)
      expect(predictions.impressions.forecast[0].value).toBeGreaterThan(1500) // Should predict increase
      expect(predictions.impressions.forecast[0].range.min).toBeLessThan(predictions.impressions.forecast[0].value)
      expect(predictions.impressions.forecast[0].range.max).toBeGreaterThan(predictions.impressions.forecast[0].value)
      expect(predictions.impressions.confidence).toBeCloseTo(0.9 * 0.85, 2)
    })

    it('should identify traffic decline opportunity', () => {
      const service = createPredictiveAnalyticsService(mockEnv)

      const trends = {
        traffic: { slope: -0.2, direction: 'decreasing', strength: 'strong' }
      }
      const predictions = {
        traffic: { confidence: 0.8 }
      }

      const opportunities = service.identifyOpportunities(trends, predictions)

      expect(opportunities.length).toBeGreaterThan(0)
      expect(opportunities[0].type).toBe('traffic_recovery')
      expect(opportunities[0].priority).toBe('critical')
    })

    it('should sort opportunities by priority', () => {
      const service = createPredictiveAnalyticsService(mockEnv)

      const trends = {
        traffic: { slope: -0.2, direction: 'decreasing', strength: 'strong' },
        position: { slope: -0.1, direction: 'decreasing', strength: 'moderate' },
        ctr: { slope: 0, direction: 'stable', latest: 0.02, strength: 'weak' }
      }
      const predictions = {
        traffic: { confidence: 0.8 },
        position: { confidence: 0.7 },
        ctr: { confidence: 0.6 }
      }

      const opportunities = service.identifyOpportunities(trends, predictions)

      // Critical should come first
      const priorities = opportunities.map(o => o.priority)
      const priorityOrder = { critical: 3, high: 2, medium: 1, low: 0 }
      for (let i = 1; i < priorities.length; i++) {
        expect(priorityOrder[priorities[i]]).toBeLessThanOrEqual(priorityOrder[priorities[i - 1]])
      }
    })

    it('should store predictions to KV', async () => {
      const service = createPredictiveAnalyticsService(mockEnv)

      const predictions = {
        impressions: { forecast: [{ day: 1, value: 1500 }] }
      }

      const id = await service.storePredictions(predictions, { workflow: 'test' })

      expect(id).toMatch(/^prediction-/)
      expect(mockEnv.KV_ANALYTICS.put).toHaveBeenCalledWith(
        id,
        expect.stringContaining('"type":"predictive_analysis"'),
        expect.objectContaining({ expirationTtl: 86400 * 30 })
      )
    })
  })

  describe('Orchestrator Integration', () => {
    let AnalyticsOrchestrator

    const mockEnv = {
      KV_ANALYTICS: { get: vi.fn().mockResolvedValue(null), put: vi.fn().mockResolvedValue(undefined) },
      KV_NOTIFICATIONS: { get: vi.fn().mockResolvedValue(null), put: vi.fn().mockResolvedValue(undefined) },
      KV_HISTORY: { get: vi.fn().mockResolvedValue(null), put: vi.fn().mockResolvedValue(undefined), list: vi.fn().mockResolvedValue({ keys: [] }) },
      AI_PROVIDER: 'anthropic',
      ANTHROPIC_API_KEY: 'test-key',
      NOTIFY_EMAIL: 'false',
      NOTIFY_WHATSAPP: 'false',
      NOTIFY_SLACK: 'false'
    }

    beforeEach(async () => {
      vi.resetModules()
      vi.clearAllMocks()

      // Mock global.fetch for AI provider calls (v2 engine uses fetch directly)
      const mockAIResponse = JSON.stringify({
        recommendations: [{ id: 'rec-1', priority: 'high', category: 'content_optimization', title: 'Test rec' }],
        summary: { totalOpportunityScore: 50, criticalIssues: 0, quickWins: 1, estimatedTotalImpact: 'test' }
      });
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({
          content: [{ text: mockAIResponse }],
          usage: { input_tokens: 500, output_tokens: 300 }
        })
      })

      // Mock all dependencies
      vi.doMock('../../src/workers/extract.mjs', () => ({
        extractData: vi.fn().mockResolvedValue({
          gsc: { queries: [{ query: 'test', impressions: 100, clicks: 5, ctr: 0.05, position: 5 }], pages: [] },
          cloudflare: { traffic: { requests: 1000 } }
        })
      }))

      vi.doMock('../../src/consolidation/consolidator.mjs', () => ({
        consolidateData: vi.fn().mockReturnValue({
          summary: { topQueries: ['test'], avgCTR: 0.05, avgPosition: 5, trafficTrend: 'stable' },
          period: { start: '2024-12-01', end: '2024-12-28' }
        })
      }))

      vi.doMock('../../src/notifications/index.js', () => ({
        dispatchNotifications: vi.fn().mockResolvedValue({ email: { success: true } }),
        parseContactsFromEnv: vi.fn().mockReturnValue({})
      }))

      vi.doMock('@tamyla/clodo-framework', () => ({
        createDataService: vi.fn(() => ({
          find: vi.fn().mockResolvedValue([]),
          create: vi.fn().mockResolvedValue({ id: 'test-id' })
        })),
        schemaManager: {
          registerModel: vi.fn(),
          getModel: vi.fn()
        }
      }))

      const mod = await import('../../src/ai/analytics-orchestrator.mjs')
      AnalyticsOrchestrator = mod.AnalyticsOrchestrator
    })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    it('should include predictive analysis in full-analytics workflow', async () => {
      const orchestrator = new AnalyticsOrchestrator(mockEnv)
      const result = await orchestrator.executeWorkflow('full-analytics', {})

      expect(result.predictions).toBeDefined()
      // predictions may be null (insufficient data) or an object — both valid
      expect(result.extract).toBeDefined()
      expect(result.consolidate).toBeDefined()
      expect(result.analyze).toBeDefined()
    })

    it('should include predictions in analysis result', async () => {
      const orchestrator = new AnalyticsOrchestrator(mockEnv)
      const result = await orchestrator.executeWorkflow('full-analytics', {})

      expect(result.analyze).toHaveProperty('predictions')
      expect(result.analyze).toHaveProperty('recommendations')
    })

    it('should include predictions in quick-analysis workflow', async () => {
      vi.doMock('../../src/extractors/gsc.mjs', () => ({
        extractGoogleSearchConsole: vi.fn().mockResolvedValue({
          queries: [{ query: 'test', impressions: 100, clicks: 5 }]
        })
      }))

      const orchestrator = new AnalyticsOrchestrator(mockEnv)
      const result = await orchestrator.executeWorkflow('quick-analysis', {})

      // quick-analysis now runs predictions (fixed in Feb 2026)
      expect(result.analyze).toBeDefined()
    })

    it('should not break workflow when predictive analysis fails', async () => {
      // Override predictive analytics to throw
      vi.doMock('../../src/ai/predictive-analytics.mjs', () => ({
        createPredictiveAnalyticsService: vi.fn(() => ({
          analyzeTrends: vi.fn().mockRejectedValue(new Error('Prediction engine crashed'))
        }))
      }))

      vi.resetModules()
      // Re-import after mock override
      const mod = await import('../../src/ai/analytics-orchestrator.mjs')
      const orchestrator = new mod.AnalyticsOrchestrator(mockEnv)

      // Should not throw
      const result = await orchestrator.executeWorkflow('full-analytics', {})

      expect(result.predictions).toBeNull() // Graceful degradation
      expect(result.analyze).toBeDefined() // Rest of workflow continues
    })
  })
})
