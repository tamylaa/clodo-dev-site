import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

describe('Cloudflare Analytics Extractor', () => {
  let extractCloudflareAnalytics

  const mockEnv = {
    CLOUDFLARE_API_TOKEN: 'test-cf-token',
    CLOUDFLARE_ACCOUNT_ID: 'test-account-id',
    CLOUDFLARE_ZONE_ID: 'test-zone-id'
  }

  // Sample GraphQL response for traffic metrics
  const mockTrafficResponse = {
    data: {
      viewer: {
        zones: [{
          httpRequests1dGroups: [
            {
              dimensions: { date: '2024-12-01' },
              sum: { requests: 500, bytes: 50000, cachedBytes: 40000, threats: 2 },
              uniq: { uniques: 300 }
            },
            {
              dimensions: { date: '2024-12-02' },
              sum: { requests: 800, bytes: 80000, cachedBytes: 60000, threats: 0 },
              uniq: { uniques: 500 }
            }
          ]
        }]
      }
    }
  }

  // Sample GraphQL response for top pages
  const mockTopPagesResponse = {
    data: {
      viewer: {
        zones: [{
          httpRequestsAdaptiveGroups: [
            { dimensions: { clientRequestPath: '/blog/seo-tips' }, count: 450 },
            { dimensions: { clientRequestPath: '/about' }, count: 200 },
            { dimensions: { clientRequestPath: '/' }, count: 1200 }
          ]
        }]
      }
    }
  }

  // Sample GraphQL response for top countries
  const mockTopCountriesResponse = {
    data: {
      viewer: {
        zones: [{
          httpRequestsAdaptiveGroups: [
            { dimensions: { clientCountryName: 'United States' }, count: 800 },
            { dimensions: { clientCountryName: 'United Kingdom' }, count: 300 },
            { dimensions: { clientCountryName: 'India' }, count: 250 }
          ]
        }]
      }
    }
  }

  // Sample GraphQL response for cache stats
  const mockCacheStatsResponse = {
    data: {
      viewer: {
        zones: [{
          httpRequests1dGroups: [
            { sum: { cachedBytes: 100000, bytes: 130000 } }
          ]
        }]
      }
    }
  }

  beforeEach(async () => {
    vi.resetModules()
    // Reset fetch mock to return different responses for each GraphQL query
    let callCount = 0
    global.fetch = vi.fn().mockImplementation(async (url, options) => {
      const body = JSON.parse(options.body)
      const query = body.query || ''

      // Determine which query this is based on content
      if (query.includes('httpRequests1dGroups') && query.includes('date_DESC')) {
        return { ok: true, json: async () => mockTrafficResponse }
      }
      if (query.includes('httpRequests1dGroups') && query.includes('date_ASC')) {
        return { ok: true, json: async () => mockTrafficResponse } // daily traffic uses same structure
      }
      if (query.includes('clientRequestPath')) {
        return { ok: true, json: async () => mockTopPagesResponse }
      }
      if (query.includes('clientCountryName')) {
        return { ok: true, json: async () => mockTopCountriesResponse }
      }
      // Cache stats fallback (no special dimension)
      return { ok: true, json: async () => mockCacheStatsResponse }
    })

    const mod = await import('../../src/extractors/cloudflare.mjs')
    extractCloudflareAnalytics = mod.extractCloudflareAnalytics
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('should return null when credentials are missing', async () => {
    const result = await extractCloudflareAnalytics({})
    expect(result).toBeNull()
  })

  it('should return null when only API token is provided', async () => {
    const result = await extractCloudflareAnalytics({ CLOUDFLARE_API_TOKEN: 'token' })
    expect(result).toBeNull()
  })

  it('should call Cloudflare GraphQL API with correct auth header', async () => {
    await extractCloudflareAnalytics(mockEnv)

    const calls = global.fetch.mock.calls
    expect(calls.length).toBeGreaterThanOrEqual(1)
    expect(calls[0][0]).toBe('https://api.cloudflare.com/client/v4/graphql/')
    expect(calls[0][1].headers.Authorization).toBe('Bearer test-cf-token')
    expect(calls[0][1].method).toBe('POST')
  })

  it('should extract traffic metrics with real values', async () => {
    const result = await extractCloudflareAnalytics(mockEnv)

    expect(result).not.toBeNull()
    expect(result.traffic).toBeDefined()
    expect(result.traffic.requests).toBe(1300) // 500 + 800
    expect(result.traffic.dataTransferred).toBe(130000) // 50000 + 80000
    expect(result.traffic.pageViews).toBe(1300)
  })

  it('should extract top pages with paths and request counts', async () => {
    const result = await extractCloudflareAnalytics(mockEnv)

    expect(result.topPages).toBeDefined()
    expect(result.topPages.length).toBeGreaterThan(0)
    expect(result.topPages[0]).toHaveProperty('path')
    expect(result.topPages[0]).toHaveProperty('requests')
    expect(result.topPages[0]).toHaveProperty('bytes')
  })

  it('should extract top countries with country names and counts', async () => {
    const result = await extractCloudflareAnalytics(mockEnv)

    expect(result.topCountries).toBeDefined()
    expect(result.topCountries.length).toBeGreaterThan(0)
    expect(result.topCountries[0]).toHaveProperty('country')
    expect(result.topCountries[0]).toHaveProperty('requests')
  })

  it('should extract cache stats with hit rate calculation', async () => {
    const result = await extractCloudflareAnalytics(mockEnv)

    expect(result.cacheStats).toBeDefined()
    expect(result.cacheStats.cachedBytes).toBeGreaterThan(0)
    expect(result.cacheStats.cacheHitRate).toBeGreaterThan(0)
    expect(result.cacheStats.cacheHitRate).toBeLessThanOrEqual(1)
  })

  it('should include timestamp and period', async () => {
    const result = await extractCloudflareAnalytics(mockEnv)

    expect(result.timestamp).toBeDefined()
    expect(result.period).toBeDefined()
    expect(result.period.start).toBeDefined()
    expect(result.period.end).toBeDefined()
  })

  it('should handle partial API failures gracefully', async () => {
    // Make top pages fail but everything else succeed
    global.fetch = vi.fn().mockImplementation(async (url, options) => {
      const body = JSON.parse(options.body)
      const query = body.query || ''

      if (query.includes('clientRequestPath')) {
        return { ok: false, status: 500, text: async () => 'Internal Server Error' }
      }
      if (query.includes('clientCountryName')) {
        return { ok: true, json: async () => mockTopCountriesResponse }
      }
      if (query.includes('httpRequests1dGroups') && query.includes('date_DESC')) {
        return { ok: true, json: async () => mockTrafficResponse }
      }
      if (query.includes('httpRequests1dGroups') && query.includes('date_ASC')) {
        return { ok: true, json: async () => mockTrafficResponse }
      }
      return { ok: true, json: async () => mockCacheStatsResponse }
    })

    const result = await extractCloudflareAnalytics(mockEnv)

    // Should still return a result with defaults for failed query
    expect(result).not.toBeNull()
    expect(result.topPages).toEqual([]) // Defaults for failed query
    expect(result.traffic.requests).toBe(1300) // Successful queries still work
    expect(result.errors.length).toBeGreaterThan(0)
  })

  it('should include daily traffic time-series data', async () => {
    const result = await extractCloudflareAnalytics(mockEnv)

    expect(result.dailyTraffic).toBeDefined()
    expect(Array.isArray(result.dailyTraffic)).toBe(true)
  })
})
