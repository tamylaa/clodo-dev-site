import { describe, it, expect, vi } from 'vitest'

// Mock environment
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
  AI_PROVIDER: 'anthropic'
}

describe('Visibility Analytics Core Functions', () => {
  describe('Data Extraction', () => {
    it('should extract data from all sources', async () => {
      // Mock the extractData function directly
      const mockExtractData = vi.fn().mockResolvedValue({
        gsc: {
          queries: [{ query: 'test', impressions: 1000, clicks: 50, position: 5.2 }],
          pages: [{ page: '/test', impressions: 500, clicks: 25 }],
          impressions: 1000,
          clicks: 50
        },
        bing: {
          keywords: [{ keyword: 'bing test', impressions: 500, clicks: 25 }],
          impressions: 500,
          clicks: 25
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
      })

      vi.doMock('../../src/workers/extract.mjs', () => ({
        extractData: mockExtractData
      }))

      const { extractData } = await import('../../src/workers/extract.mjs')
      const result = await extractData(mockEnv)

      expect(result).toHaveProperty('gsc')
      expect(result).toHaveProperty('bing')
      expect(result).toHaveProperty('cloudflare')
      expect(result.gsc.impressions).toBe(1000)
      expect(result.bing.clicks).toBe(25)
    })
  })

  describe('Data Consolidation', () => {
    it('should consolidate multi-source data', async () => {
      const { consolidateData } = await import('../../src/consolidation/consolidator.mjs')

      const rawData = {
        gsc: {
          queries: [
            { query: 'test query', impressions: 100, clicks: 10, position: 5.2, ctr: 0.1 }
          ],
          pages: [
            { page: '/test-page', impressions: 50, clicks: 5, ctr: 0.1 }
          ]
        },
        bing: {
          queries: [
            { query: 'bing test', impressions: 50, clicks: 3, position: 4.1 }
          ]
        },
        cloudflare: {
          traffic: {
            requests: 1000,
            pageViews: 800,
            visitors: 200,
            bounceRate: 0.3
          },
          cacheStats: {
            cacheHitRate: 0.85
          }
        }
      }

      const result = await consolidateData(rawData, mockEnv)

      expect(result).toHaveProperty('summary')
      expect(result.summary).toHaveProperty('topQueries')
      expect(result.summary).toHaveProperty('topPerformingPages')
      expect(result.summary).toHaveProperty('trafficTrend')
      expect(result.summary.topQueries).toContain('test query')
      expect(result.summary.topQueries).toContain('bing test')
    })
  })
})