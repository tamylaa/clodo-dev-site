import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// ─── GSC Mock Response Factory ──────────────────────────────────────────────

function mockGscApiResponse(dimensions, rows) {
  return {
    ok: true,
    json: async () => ({ rows }),
    text: async () => ''
  }
}

function gscRow(keys, clicks, impressions, ctr, position) {
  return { keys, clicks, impressions, ctr, position }
}

// Prebuilt response sets for each dimension combo
const RESPONSES = {
  // query × page
  'query,page': [
    gscRow(['seo tips', 'https://clodo.dev/blog/seo'], 30, 500, 0.06, 4.5),
    gscRow(['cloudflare workers', 'https://clodo.dev/blog/workers'], 20, 300, 0.067, 6.2),
    gscRow(['seo tips', 'https://clodo.dev/guides/seo'], 5, 200, 0.025, 8.0), // cannibalization
  ],
  // query × country
  'query,country': [
    gscRow(['seo tips', 'usa'], 25, 400, 0.063, 4.5),
    gscRow(['seo tips', 'gbr'], 5, 100, 0.05, 5.0),
    gscRow(['cloudflare workers', 'usa'], 18, 250, 0.072, 6.0),
  ],
  // query × device
  'query,device': [
    gscRow(['seo tips', 'DESKTOP'], 20, 300, 0.067, 4.0),
    gscRow(['seo tips', 'MOBILE'], 10, 200, 0.05, 5.5),
    gscRow(['cloudflare workers', 'DESKTOP'], 15, 200, 0.075, 6.0),
    gscRow(['cloudflare workers', 'MOBILE'], 5, 100, 0.05, 7.0),
  ],
  // query × date
  'query,date': [
    gscRow(['seo tips', '2026-01-01'], 3, 50, 0.06, 4.5),
    gscRow(['seo tips', '2026-01-02'], 4, 55, 0.073, 4.2),
    gscRow(['cloudflare workers', '2026-01-01'], 2, 30, 0.067, 6.0),
  ],
  // page × country
  'page,country': [
    gscRow(['https://clodo.dev/blog/seo', 'usa'], 25, 400, 0.063, 4.5),
    gscRow(['https://clodo.dev/blog/seo', 'gbr'], 5, 100, 0.05, 5.0),
  ],
  // page × device
  'page,device': [
    gscRow(['https://clodo.dev/blog/seo', 'DESKTOP'], 20, 300, 0.067, 4.0),
    gscRow(['https://clodo.dev/blog/seo', 'MOBILE'], 10, 200, 0.05, 5.5),
    gscRow(['https://clodo.dev/blog/workers', 'DESKTOP'], 15, 200, 0.075, 6.0),
  ],
  // page × date
  'page,date': [
    gscRow(['https://clodo.dev/blog/seo', '2026-01-01'], 3, 50, 0.06, 4.5),
    gscRow(['https://clodo.dev/blog/seo', '2026-01-02'], 4, 55, 0.073, 4.2),
  ],
  // searchAppearance
  'searchAppearance': [
    gscRow(['RICH_RESULT'], 10, 100, 0.1, 3.0),
    gscRow(['AMP_ARTICLE'], 5, 50, 0.1, 4.0),
  ],
  // date
  'date': [
    gscRow(['2026-01-01'], 10, 200, 0.05, 5.0),
    gscRow(['2026-01-02'], 12, 220, 0.055, 4.8),
    gscRow(['2026-01-03'], 15, 250, 0.06, 4.5),
  ],
}

describe('GSC Multi-Dimensional Extractor', () => {
  let extractGoogleSearchConsole

  const mockEnv = {
    GOOGLE_SEARCH_CONSOLE_CLIENT_ID: 'test-client-id',
    GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET: 'test-secret',
    GOOGLE_SEARCH_CONSOLE_REFRESH_TOKEN: 'test-refresh',
    SITE_URL: 'https://clodo.dev'
  }

  beforeEach(async () => {
    vi.resetModules()

    // Mock fetch: first call is token exchange, subsequent calls are GSC queries
    let callCount = 0
    global.fetch = vi.fn().mockImplementation(async (url, options) => {
      // Token request
      if (url.includes('oauth2.googleapis.com')) {
        return { ok: true, json: async () => ({ access_token: 'mock-token' }) }
      }

      // GSC API query — figure out which dimensions from request body
      const body = JSON.parse(options.body)
      const dims = body.dimensions.join(',')
      const rows = RESPONSES[dims] || []

      return mockGscApiResponse(body.dimensions, rows)
    })

    const mod = await import('../../src/extractors/gsc.mjs')
    extractGoogleSearchConsole = mod.extractGoogleSearchConsole
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('should return null when credentials are missing', async () => {
    const result = await extractGoogleSearchConsole({})
    expect(result).toBeNull()
  })

  it('should make 11 fetch calls (1 token + 9 GSC queries + 1 image search)', async () => {
    await extractGoogleSearchConsole(mockEnv)
    // 1 token call + 9 dimension queries + 1 image search = 11 total
    expect(global.fetch).toHaveBeenCalledTimes(11)
  })

  it('should include backward-compatible queries and pages arrays', async () => {
    const result = await extractGoogleSearchConsole(mockEnv)

    expect(result.queries).toBeDefined()
    expect(Array.isArray(result.queries)).toBe(true)
    expect(result.queries.length).toBeGreaterThan(0)
    expect(result.queries[0]).toHaveProperty('query')
    expect(result.queries[0]).toHaveProperty('clicks')
    expect(result.queries[0]).toHaveProperty('impressions')
    expect(result.queries[0]).toHaveProperty('ctr')
    expect(result.queries[0]).toHaveProperty('position')

    expect(result.pages).toBeDefined()
    expect(result.pages[0]).toHaveProperty('page')
  })

  it('should include queryPageMap with query-to-page mapping', async () => {
    const result = await extractGoogleSearchConsole(mockEnv)

    expect(result.queryPageMap).toBeDefined()
    expect(result.queryPageMap.length).toBe(3)
    expect(result.queryPageMap[0]).toHaveProperty('query')
    expect(result.queryPageMap[0]).toHaveProperty('page')
    expect(result.queryPageMap[0]).toHaveProperty('clicks')
  })

  it('should include queryCountryMap with geo data', async () => {
    const result = await extractGoogleSearchConsole(mockEnv)

    expect(result.queryCountryMap).toBeDefined()
    expect(result.queryCountryMap.length).toBe(3)
    expect(result.queryCountryMap[0]).toHaveProperty('country')
    expect(result.queryCountryMap[0]).toHaveProperty('query')
  })

  it('should include queryDeviceMap with device breakdown', async () => {
    const result = await extractGoogleSearchConsole(mockEnv)

    expect(result.queryDeviceMap).toBeDefined()
    expect(result.queryDeviceMap.length).toBe(4)
    const devices = [...new Set(result.queryDeviceMap.map(r => r.device))]
    expect(devices).toContain('DESKTOP')
    expect(devices).toContain('MOBILE')
  })

  it('should include dailyTotals sorted by date', async () => {
    const result = await extractGoogleSearchConsole(mockEnv)

    expect(result.dailyTotals).toBeDefined()
    expect(result.dailyTotals.length).toBe(3)
    expect(result.dailyTotals[0].date).toBe('2026-01-01')
    expect(result.dailyTotals[2].date).toBe('2026-01-03')
  })

  it('should include searchAppearance data', async () => {
    const result = await extractGoogleSearchConsole(mockEnv)

    expect(result.searchAppearance).toBeDefined()
    expect(result.searchAppearance.length).toBe(2)
    expect(result.searchAppearance[0].searchAppearance).toBe('RICH_RESULT')
  })

  it('should include queryDateSeries and pageDateSeries', async () => {
    const result = await extractGoogleSearchConsole(mockEnv)

    expect(result.queryDateSeries).toBeDefined()
    expect(result.queryDateSeries[0]).toHaveProperty('query')
    expect(result.queryDateSeries[0]).toHaveProperty('date')

    expect(result.pageDateSeries).toBeDefined()
    expect(result.pageDateSeries[0]).toHaveProperty('page')
    expect(result.pageDateSeries[0]).toHaveProperty('date')
  })

  it('should aggregate queries across devices for backward compatibility', async () => {
    const result = await extractGoogleSearchConsole(mockEnv)

    // 'seo tips' appears on DESKTOP and MOBILE — should be aggregated into one entry
    const seoTips = result.queries.find(q => q.query === 'seo tips')
    expect(seoTips).toBeDefined()
    expect(seoTips.clicks).toBe(30) // 20 + 10
    expect(seoTips.impressions).toBe(500) // 300 + 200
  })

  it('should include period and timestamp metadata', async () => {
    const result = await extractGoogleSearchConsole(mockEnv)

    expect(result.timestamp).toBeDefined()
    expect(result.date).toBeDefined()
    expect(result.period).toBeDefined()
    expect(result.period.startDate).toBeDefined()
    expect(result.period.endDate).toBeDefined()
  })

  it('should handle partial API failures gracefully', async () => {
    let gscCallCount = 0
    const failOnDimension = 'query,device' // deterministic: always fail this dimension
    global.fetch = vi.fn().mockImplementation(async (url, options) => {
      if (url.includes('oauth2.googleapis.com')) {
        return { ok: true, json: async () => ({ access_token: 'mock-token' }) }
      }
      const body = JSON.parse(options.body)
      const dims = body.dimensions.join(',')
      // Always fail this specific dimension (even on retries)
      if (dims === failOnDimension) {
        return { ok: false, status: 500, text: async () => 'Internal Server Error' }
      }
      return mockGscApiResponse(body.dimensions, RESPONSES[dims] || [])
    })

    const result = await extractGoogleSearchConsole(mockEnv)

    // Should still return valid result
    expect(result).not.toBeNull()
    expect(result.errors.length).toBeGreaterThan(0)
    // Other dimensions should still have data
    expect(result.dailyTotals.length).toBe(3)
  })
})
