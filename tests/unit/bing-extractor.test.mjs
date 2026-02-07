import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

describe('Bing Multi-Dimensional Extractor', () => {
  let extractBingWebmaster

  const mockEnv = {
    BING_WEBMASTER_API_KEY: 'test-bing-key',
    SITE_URL: 'https://clodo.dev'
  }

  const mockBingResponses = {
    queries: { value: [
      { query: 'seo tips', clicks: 10, impressions: 200, ctr: 0.05, position: 5.0 },
      { query: 'cloudflare', clicks: 5, impressions: 100, ctr: 0.05, position: 8.0 }
    ]},
    pages: { value: [
      { page: '/blog/seo', clicks: 8, impressions: 150, ctr: 0.053, position: 4.5 }
    ]},
    traffic: { organic: 100, referral: 20, direct: 50 },
    dateSeries: { value: [
      { date: '2026-01-01', clicks: 5, impressions: 100, ctr: 0.05, position: 5.0 },
      { date: '2026-01-02', clicks: 7, impressions: 120, ctr: 0.058, position: 4.8 },
      { date: '2026-01-03', clicks: 6, impressions: 110, ctr: 0.055, position: 4.9 }
    ]},
    pageStats: { value: [
      { url: '/blog/seo', crawledDate: '2026-01-01', httpStatus: 200, inIndex: true, issues: [] }
    ]}
  }

  beforeEach(async () => {
    vi.resetModules()

    global.fetch = vi.fn().mockImplementation(async (url) => {
      if (url.includes('/search-analytics/queries')) {
        return { ok: true, json: async () => mockBingResponses.queries }
      }
      if (url.includes('/search-analytics/pages')) {
        return { ok: true, json: async () => mockBingResponses.pages }
      }
      if (url.includes('/search-analytics/date-series')) {
        return { ok: true, json: async () => mockBingResponses.dateSeries }
      }
      if (url.includes('/page-stats')) {
        return { ok: true, json: async () => mockBingResponses.pageStats }
      }
      if (url.includes('/traffic')) {
        return { ok: true, json: async () => mockBingResponses.traffic }
      }
      return { ok: false, status: 404 }
    })

    const mod = await import('../../src/extractors/bing.mjs')
    extractBingWebmaster = mod.extractBingWebmaster
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('should return null when API key is missing', async () => {
    const result = await extractBingWebmaster({})
    expect(result).toBeNull()
  })

  it('should fetch all 5 data types in parallel', async () => {
    await extractBingWebmaster(mockEnv)
    expect(global.fetch).toHaveBeenCalledTimes(5)
  })

  it('should include queries with position field', async () => {
    const result = await extractBingWebmaster(mockEnv)

    expect(result.queries.length).toBe(2)
    expect(result.queries[0]).toHaveProperty('position')
    expect(result.queries[0].query).toBe('seo tips')
  })

  it('should include date-series data sorted by date', async () => {
    const result = await extractBingWebmaster(mockEnv)

    expect(result.dateSeries).toBeDefined()
    expect(result.dateSeries.length).toBe(3)
    expect(result.dateSeries[0].date).toBe('2026-01-01')
    expect(result.dateSeries[2].date).toBe('2026-01-03')
  })

  it('should include page stats with crawl info', async () => {
    const result = await extractBingWebmaster(mockEnv)

    expect(result.pageStats).toBeDefined()
    expect(result.pageStats.length).toBe(1)
    expect(result.pageStats[0]).toHaveProperty('crawledDate')
    expect(result.pageStats[0]).toHaveProperty('httpStatus')
    expect(result.pageStats[0]).toHaveProperty('inIndex')
  })

  it('should handle partial API failures gracefully', async () => {
    global.fetch = vi.fn().mockImplementation(async (url) => {
      if (url.includes('/date-series')) {
        return { ok: false, status: 500 }
      }
      if (url.includes('/search-analytics/queries')) {
        return { ok: true, json: async () => mockBingResponses.queries }
      }
      if (url.includes('/search-analytics/pages')) {
        return { ok: true, json: async () => mockBingResponses.pages }
      }
      if (url.includes('/page-stats')) {
        return { ok: true, json: async () => mockBingResponses.pageStats }
      }
      if (url.includes('/traffic')) {
        return { ok: true, json: async () => mockBingResponses.traffic }
      }
      return { ok: false, status: 404 }
    })

    const result = await extractBingWebmaster(mockEnv)

    expect(result).not.toBeNull()
    expect(result.queries.length).toBe(2) // Other fetches succeed
    expect(result.dateSeries).toEqual([]) // Failed gracefully
    expect(result.errors.length).toBeGreaterThan(0)
  })

  it('should include traffic breakdown', async () => {
    const result = await extractBingWebmaster(mockEnv)

    expect(result.traffic).toBeDefined()
    expect(result.traffic.organic).toBe(100)
    expect(result.traffic.referral).toBe(20)
    expect(result.traffic.direct).toBe(50)
  })
})
