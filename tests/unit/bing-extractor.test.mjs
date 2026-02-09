import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

describe('Bing Multi-Dimensional Extractor', () => {
  let extractBingWebmaster

  const mockEnv = {
    BING_WEBMASTER_API_KEY: 'test-bing-key',
    SITE_URL: 'https://clodo.dev'
  }

  const mockBingResponses = {
    queries: { value: [
      { Query: 'seo tips', Clicks: 10, Impressions: 200, Ctr: 0.05, AvgImpressionPosition: 5.0 },
      { Query: 'cloudflare', Clicks: 5, Impressions: 100, Ctr: 0.05, AvgImpressionPosition: 8.0 }
    ]},
    pages: { value: [
      { Url: '/blog/seo', Clicks: 8, Impressions: 150, Ctr: 0.053, AvgImpressionPosition: 4.5 }
    ]},
    traffic: { OrganicClicks: 100, ReferralClicks: 20, DirectClicks: 50 },
    dateSeries: { value: [
      { Date: '/Date(1767225600000)/', Clicks: 5, Impressions: 100, Ctr: 0.05, AvgImpressionPosition: 5.0 },
      { Date: '/Date(1767312000000)/', Clicks: 7, Impressions: 120, Ctr: 0.058, AvgImpressionPosition: 4.8 },
      { Date: '/Date(1767398400000)/', Clicks: 6, Impressions: 110, Ctr: 0.055, AvgImpressionPosition: 4.9 }
    ]},
    pageStats: { value: [
      { Url: '/blog/seo', Date: '/Date(1767225600000)/', HttpStatus: 200, InIndex: true }
    ]}
  }

  beforeEach(async () => {
    vi.resetModules()

    global.fetch = vi.fn().mockImplementation(async (url) => {
      if (url.includes('GetUserSites')) {
        return { ok: true, json: async () => ({ d: [{ Url: 'https://clodo.dev', IsVerified: true }] }), text: async () => JSON.stringify({ d: [{ Url: 'https://clodo.dev', IsVerified: true }] }) }
      }
      if (url.includes('GetQueryStats')) {
        return { ok: true, json: async () => ({ d: mockBingResponses.queries.value }), text: async () => JSON.stringify({ d: mockBingResponses.queries.value }) }
      }
      if (url.includes('GetPageStats')) {
        return { ok: true, json: async () => ({ d: mockBingResponses.pages.value }), text: async () => JSON.stringify({ d: mockBingResponses.pages.value }) }
      }
      if (url.includes('GetRankAndTrafficStats')) {
        return { ok: true, json: async () => ({ d: mockBingResponses.dateSeries.value }), text: async () => JSON.stringify({ d: mockBingResponses.dateSeries.value }) }
      }
      if (url.includes('GetCrawlStats')) {
        return { ok: true, json: async () => ({ d: mockBingResponses.pageStats.value }), text: async () => JSON.stringify({ d: mockBingResponses.pageStats.value }) }
      }
      if (url.includes('GetTrafficSummary')) {
        return { ok: true, json: async () => ({ d: mockBingResponses.traffic }), text: async () => JSON.stringify({ d: mockBingResponses.traffic }) }
      }
      return { ok: false, status: 404, text: async () => 'Not found' }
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
    expect(global.fetch).toHaveBeenCalledTimes(6)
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
    expect(result.pageStats[0]).toHaveProperty('date')
    expect(result.pageStats[0]).toHaveProperty('httpStatus')
    expect(result.pageStats[0]).toHaveProperty('inIndex')
  })

  it('should handle partial API failures gracefully', async () => {
    global.fetch = vi.fn().mockImplementation(async (url) => {
      if (url.includes('GetUserSites')) {
        return { ok: true, json: async () => ({ d: [{ Url: 'https://clodo.dev', IsVerified: true }] }) }
      }
      if (url.includes('GetRankAndTrafficStats')) {
        return { ok: false, status: 500, text: async () => 'Internal Server Error' }
      }
      if (url.includes('GetQueryStats')) {
        return { ok: true, json: async () => ({ d: mockBingResponses.queries.value }), text: async () => JSON.stringify({ d: mockBingResponses.queries.value }) }
      }
      if (url.includes('GetPageStats')) {
        return { ok: true, json: async () => ({ d: mockBingResponses.pages.value }), text: async () => JSON.stringify({ d: mockBingResponses.pages.value }) }
      }
      if (url.includes('GetCrawlStats')) {
        return { ok: true, json: async () => ({ d: mockBingResponses.pageStats.value }), text: async () => JSON.stringify({ d: mockBingResponses.pageStats.value }) }
      }
      if (url.includes('GetTrafficSummary')) {
        return { ok: true, json: async () => ({ d: mockBingResponses.traffic }), text: async () => JSON.stringify({ d: mockBingResponses.traffic }) }
      }
      return { ok: false, status: 404, text: async () => 'Not found' }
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
