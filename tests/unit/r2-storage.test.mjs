import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

describe('R2 Storage Integration', () => {
  let extractData

  const mockR2Bucket = {
    put: vi.fn().mockResolvedValue(undefined),
    get: vi.fn().mockResolvedValue(null),
    list: vi.fn().mockResolvedValue({ objects: [] })
  }

  const mockEnv = {
    KV_ANALYTICS: { get: vi.fn().mockResolvedValue(null), put: vi.fn().mockResolvedValue(undefined) },
    KV_NOTIFICATIONS: { get: vi.fn().mockResolvedValue(null), put: vi.fn().mockResolvedValue(undefined) },
    KV_HISTORY: { get: vi.fn().mockResolvedValue(null), put: vi.fn().mockResolvedValue(undefined) },
    R2_ANALYTICS: mockR2Bucket,
    CLOUDFLARE_API_TOKEN: 'test-token',
    CLOUDFLARE_ACCOUNT_ID: 'test-account',
    CLOUDFLARE_ZONE_ID: 'test-zone',
    GOOGLE_SEARCH_CONSOLE_CLIENT_ID: 'test-client-id',
    GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET: 'test-client-secret',
    GOOGLE_SEARCH_CONSOLE_REFRESH_TOKEN: 'test-refresh-token'
  }

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()

    // Mock all extractors to return test data (avoid real API calls)
    vi.doMock('../../src/extractors/gsc.mjs', () => ({
      extractGoogleSearchConsole: vi.fn().mockResolvedValue({
        date: '2024-12-01',
        queries: [
          { query: 'test seo', impressions: 500, clicks: 25, ctr: 0.05, position: 5.0 },
          { query: 'cloudflare analytics', impressions: 200, clicks: 10, ctr: 0.05, position: 8.0 }
        ],
        pages: [
          { page: '/blog/seo-tips', impressions: 300, clicks: 15, ctr: 0.05 }
        ]
      })
    }))

    vi.doMock('../../src/extractors/bing.mjs', () => ({
      extractBingWebmaster: vi.fn().mockResolvedValue({
        queries: [{ query: 'bing test', impressions: 100, clicks: 5 }],
        pages: [{ url: '/about', impressions: 80, clicks: 4 }],
        traffic: { totalClicks: 5, totalImpressions: 100 }
      })
    }))

    vi.doMock('../../src/extractors/cloudflare.mjs', () => ({
      extractCloudflareAnalytics: vi.fn().mockResolvedValue({
        traffic: { requests: 5000, pageViews: 4000, visitors: 1000, dataTransferred: 500000 },
        dailyTraffic: [
          { date: '2024-12-01', requests: 2500, bytes: 250000 },
          { date: '2024-12-02', requests: 2500, bytes: 250000 }
        ],
        topPages: [{ path: '/', requests: 3000, bytes: 300000 }],
        topCountries: [{ country: 'United States', requests: 2000 }],
        cacheStats: { cachedBytes: 400000, uncachedBytes: 100000, cacheHitRate: 0.8 }
      })
    }))

    const mod = await import('../../src/workers/extract.mjs')
    extractData = mod.extractData
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('should store GSC data to R2 when R2_ANALYTICS is available', async () => {
    await extractData(mockEnv)

    const putCalls = mockR2Bucket.put.mock.calls
    const gscDailyCalls = putCalls.filter(c => c[0].startsWith('gsc/daily/'))
    expect(gscDailyCalls.length).toBe(1)

    const storedData = JSON.parse(gscDailyCalls[0][1])
    expect(storedData.totalClicks).toBe(35) // 25 + 10
    expect(storedData.totalImpressions).toBe(700) // 500 + 200
    expect(storedData.queryCount).toBe(2)
    expect(storedData.pageCount).toBe(1)
  })

  it('should store GSC queries and pages separately in R2', async () => {
    await extractData(mockEnv)

    const putCalls = mockR2Bucket.put.mock.calls
    const queryKeys = putCalls.filter(c => c[0].startsWith('gsc/queries/'))
    const pageKeys = putCalls.filter(c => c[0].startsWith('gsc/pages/'))

    expect(queryKeys.length).toBe(1)
    expect(pageKeys.length).toBe(1)

    const queryData = JSON.parse(queryKeys[0][1])
    expect(queryData.queries.length).toBe(2)

    const pageData = JSON.parse(pageKeys[0][1])
    expect(pageData.pages.length).toBe(1)
  })

  it('should store Cloudflare data to R2', async () => {
    await extractData(mockEnv)

    const putCalls = mockR2Bucket.put.mock.calls
    const cfCalls = putCalls.filter(c => c[0].startsWith('cloudflare/daily/'))
    expect(cfCalls.length).toBe(1)

    const storedData = JSON.parse(cfCalls[0][1])
    expect(storedData.traffic.requests).toBe(5000)
    expect(storedData.dailyTraffic.length).toBe(2)
    expect(storedData.topPages.length).toBe(1)
    expect(storedData.topCountries.length).toBe(1)
  })

  it('should store Bing data to R2', async () => {
    await extractData(mockEnv)

    const putCalls = mockR2Bucket.put.mock.calls
    const bingCalls = putCalls.filter(c => c[0].startsWith('bing/daily/'))
    expect(bingCalls.length).toBe(1)

    const storedData = JSON.parse(bingCalls[0][1])
    expect(storedData.queries.length).toBe(1)
    expect(storedData.pages.length).toBe(1)
  })

  it('should use correct R2 key format (YYYY-MM-DD)', async () => {
    await extractData(mockEnv)

    const putCalls = mockR2Bucket.put.mock.calls
    const datePattern = /\d{4}-\d{2}-\d{2}\.json$/
    putCalls.forEach(call => {
      expect(call[0]).toMatch(datePattern)
    })
  })

  it('should set correct content-type metadata on R2 objects', async () => {
    await extractData(mockEnv)

    const putCalls = mockR2Bucket.put.mock.calls
    putCalls.forEach(call => {
      expect(call[2]?.httpMetadata?.contentType).toBe('application/json')
    })
  })

  it('should not fail extraction when R2 is unavailable', async () => {
    const envWithoutR2 = { ...mockEnv, R2_ANALYTICS: undefined }
    const result = await extractData(envWithoutR2)

    // Extraction should still succeed
    expect(result.gsc).toBeDefined()
    expect(result.bing).toBeDefined()
    expect(result.cloudflare).toBeDefined()
    expect(mockR2Bucket.put).not.toHaveBeenCalled()
  })

  it('should not break extraction when R2 put fails', async () => {
    mockR2Bucket.put.mockRejectedValue(new Error('R2 write failed'))

    const result = await extractData(mockEnv)

    // Extraction results should still be returned
    expect(result.gsc).toBeDefined()
    expect(result.cloudflare).toBeDefined()
  })
})
