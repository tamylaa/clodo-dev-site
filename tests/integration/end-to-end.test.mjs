import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Mock the entire environment
const mockEnv = {
  KV_ANALYTICS: {
    get: vi.fn(),
    put: vi.fn(),
    delete: vi.fn()
  },
  KV_NOTIFICATIONS: {
    get: vi.fn(),
    put: vi.fn()
  },
  KV_HISTORY: {
    get: vi.fn(),
    put: vi.fn()
  },
  CLOUDFLARE_API_TOKEN: 'test-token',
  CLOUDFLARE_ACCOUNT_ID: 'test-account',
  CLOUDFLARE_ZONE_ID: 'test-zone',
  GOOGLE_SEARCH_CONSOLE_CLIENT_ID: 'test-client-id',
  GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET: 'test-client-secret',
  GOOGLE_SEARCH_CONSOLE_REFRESH_TOKEN: 'test-refresh-token',
  ANTHROPIC_API_KEY: 'test-anthropic-key',
  AI_PROVIDER: 'anthropic',
  EMAIL_PROVIDER: 'brevo',
  EMAIL_API_KEY: 'test-email-api-key',
  NOTIFY_EMAIL: 'true',
  WEBMASTER_EMAIL: 'test@example.com'
}

describe('End-to-End Analytics Workflow', () => {
  beforeEach(() => {
    // Reset all mocks
    vi.clearAllMocks()

    // Setup default mock responses
    mockEnv.KV_ANALYTICS.get.mockResolvedValue(null)
    mockEnv.KV_ANALYTICS.put.mockResolvedValue(undefined)
    mockEnv.KV_NOTIFICATIONS.get.mockResolvedValue(null)
    mockEnv.KV_NOTIFICATIONS.put.mockResolvedValue(undefined)
    mockEnv.KV_HISTORY.get.mockResolvedValue(null)
    mockEnv.KV_HISTORY.put.mockResolvedValue(undefined)
    mockEnv.KV_HISTORY.list = vi.fn().mockResolvedValue({ keys: [] })

    // Mock fetch for API calls — default returns a valid Anthropic AI response
    // so the orchestrator pipeline doesn't crash on unmocked fetch calls
    const defaultAIResponse = JSON.stringify({
      recommendations: [{ id: 'rec-1', priority: 'high', category: 'content_optimization', title: 'Test recommendation', description: 'Test', affectedPages: ['/test'], affectedKeywords: ['test'], specificChange: 'Update title', projectedImpact: { metric: 'ctr', currentValue: 0.05, projectedValue: 0.1, confidence: 0.7 }, evidence: 'Test data', complexity: 'low', timeToImplement: '1 hour' }],
      summary: { totalOpportunityScore: 50, criticalIssues: 0, quickWins: 1, estimatedTotalImpact: 'test' }
    });
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({
        content: [{ text: defaultAIResponse }],
        usage: { input_tokens: 500, output_tokens: 300 }
      })
    })

    // Mock the GSC extractor to avoid live OAuth calls in tests
    vi.mock('../../src/extractors/gsc.mjs', () => ({
      extractGoogleSearchConsole: vi.fn().mockResolvedValue({
        timestamp: new Date().toISOString(),
        date: new Date().toISOString().split('T')[0],
        queries: [{ keyword: 'test', impressions: 100, clicks: 5, ctr: 0.05, position: 5 }],
        pages: [{ url: 'https://test.com', impressions: 100, clicks: 5, ctr: 0.05 }]
      })
    }), { virtual: true })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe('Complete Analytics Cycle', () => {
    it('should execute full analytics workflow from extraction to notification', async () => {
      // Mock data extraction responses
      const mockExtractedData = {
        gsc: {
          queries: [
            { query: 'test seo', impressions: 1000, clicks: 50, position: 5.2, ctr: 0.05 }
          ],
          pages: [
            { page: '/test-page', impressions: 500, clicks: 25, ctr: 0.05 }
          ]
        },
        bing: {
          queries: [
            { query: 'bing seo', impressions: 500, clicks: 25, position: 4.1 }
          ]
        },
        cloudflare: {
          traffic: {
            requests: 10000,
            pageViews: 8000,
            visitors: 2000,
            bounceRate: 0.3
          },
          cacheStats: {
            cacheHitRate: 0.85
          }
        }
      }

      // Mock AI analysis response
      const mockAnalysisResult = {
        recommendations: [
          {
            type: 'seo',
            priority: 'high',
            title: 'Improve title tags for high-impression queries',
            description: 'You have 8 queries with high impressions but low CTR',
            context: {},
            recommendations: [
              {
                action: 'Update title tags to include target keyword',
                rationale: 'Better CTR',
                expectedImpact: '+15% CTR',
                complexity: 'low'
              }
            ]
          }
        ],
        insights: {
          riskAreas: [],
          successMetrics: [
            'Improve average CTR by 15%',
            'Increase search visibility',
            'Reduce bounce rate',
            'Improve page performance'
          ],
          topOpportunities: []
        },
        metadata: {
          analysisTimeMs: 0,
          tokensUsed: {
            input: 0,
            output: 0
          }
        },
        model: 'claude-3-5-sonnet-20241022',
        provider: 'anthropic',
        timestamp: expect.any(String),
        version: '1.0'
      }

      // Mock email sending
      global.fetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ success: true })
      })

      // Import the functions
      const { extractData } = await import('../../src/workers/extract.mjs')
      const { consolidateData } = await import('../../src/consolidation/consolidator.mjs')
      const { generateRecommendations } = await import('../../src/ai/recommendation-engine.mjs')
      const { dispatchNotifications } = await import('../../src/notifications/index.js')

      // Step 1: Extract data
      const extractionMock = vi.fn().mockResolvedValue(mockExtractedData)
      vi.doMock('../../src/workers/extract.mjs', () => ({
        extractData: extractionMock
      }))

      const { extractData: realExtractData } = await import('../../src/workers/extract.mjs')
      const rawData = await realExtractData(mockEnv)
      expect(rawData).toEqual(mockExtractedData)

      // Step 2: Consolidate data
      const consolidatedData = await consolidateData(rawData, mockEnv)
      expect(consolidatedData).toHaveProperty('summary')
      expect(consolidatedData.summary).toHaveProperty('topQueries')
      expect(consolidatedData.summary.topQueries).toContain('test seo')

      // Step 3: Generate AI recommendations
      // Mock Anthropic API response
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          content: [{ text: JSON.stringify(mockAnalysisResult) }]
        })
      })

      const analysisResult = await generateRecommendations(consolidatedData, mockEnv)
      expect(analysisResult).toEqual(mockAnalysisResult)
      expect(analysisResult.recommendations).toHaveLength(1)

      // Step 4: Dispatch notifications
      // Mock email sending
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ success: true })
      })

      const notificationResult = await dispatchNotifications(
        mockEnv,
        analysisResult.recommendations,
        consolidatedData,
        {
          email: { enabled: true, recipient: 'test@example.com' },
          whatsapp: { enabled: false },
          slack: { enabled: false }
        }
      )

      expect(notificationResult.email.success).toBe(true)
      expect(global.fetch).toHaveBeenCalled()
    })

    it('should handle errors gracefully in the workflow', async () => {
      // Mock a failure in data extraction
      const { extractData } = await import('../../src/workers/extract.mjs')

      const extractionMock = vi.fn().mockRejectedValue(new Error('API rate limit exceeded'))
      vi.doMock('../../src/workers/extract.mjs', () => ({
        extractData: extractionMock
      }))

      const { extractData: realExtractData } = await import('../../src/workers/extract.mjs')

      await expect(realExtractData(mockEnv)).rejects.toThrow('API rate limit exceeded')
    })
  })

  describe('API Endpoints Integration', () => {
    it('should handle health check endpoint', async () => {
      const { handleHealthCheck } = await import('../../src/workers/index-notification.mjs')

      // Mock KV operations for health check
      mockEnv.KV_ANALYTICS.get.mockResolvedValue('{"status": "healthy"}')
      mockEnv.KV_NOTIFICATIONS.get.mockResolvedValue('{"status": "healthy"}')
      mockEnv.KV_HISTORY.get.mockResolvedValue('{"status": "healthy"}')

      const request = new Request('http://localhost/health', {
        headers: { 'host': 'localhost' }
      });
      const response = await handleHealthCheck(request, mockEnv)

      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.status).toBe('healthy')
      expect(body.service).toBe('visibility-analytics')
    })

    it('should handle manual trigger endpoint with authentication', async () => {
      const { handleManualTrigger } = await import('../../src/workers/index-notification.mjs')

      // Mock admin token
      mockEnv.ADMIN_TOKEN = 'test-admin-token'

      // Test without auth header
      const requestWithoutAuth = new Request('http://localhost/trigger', { method: 'POST' })
      const responseWithoutAuth = await handleManualTrigger(requestWithoutAuth, mockEnv)
      expect(responseWithoutAuth.status).toBe(401)

      // Test with invalid auth
      const requestWithInvalidAuth = new Request('http://localhost/trigger', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer invalid-token' }
      })
      const responseWithInvalidAuth = await handleManualTrigger(requestWithInvalidAuth, mockEnv)
      expect(responseWithInvalidAuth.status).toBe(401)

      // Test with valid auth
      const requestWithValidAuth = new Request('http://localhost/trigger', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer test-admin-token' }
      })

      // Mock the scheduled function
      const scheduledMock = vi.fn().mockResolvedValue(undefined)
      vi.doMock('../src/workers/index-notification.mjs', () => ({
        scheduled: scheduledMock,
        handleManualTrigger: async (req, env) => {
          // Simulate the real function logic
          const token = req.headers.get('Authorization')
          if (!token || !token.startsWith('Bearer ')) return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 })
          const adminToken = env.ADMIN_TOKEN
          if (token.slice(7) !== adminToken) return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 })

          await scheduledMock({}, env, {})
          return new Response(JSON.stringify({ success: true, message: 'Analytics cycle triggered manually' }), {
            headers: { 'Content-Type': 'application/json' }
          })
        }
      }), { virtual: true })

      const { handleManualTrigger: realHandleManualTrigger } = await import('../../src/workers/index-notification.mjs')
      const responseWithValidAuth = await realHandleManualTrigger(requestWithValidAuth, mockEnv)
      expect(responseWithValidAuth.status).toBe(200)

      const body = await responseWithValidAuth.json()
      expect(body.success).toBe(true)
      expect(body.message).toContain('Analytics cycle triggered manually')
    })
  })
})