import { describe, it, expect, vi, beforeEach } from 'vitest'
import { consolidateData } from '../../src/consolidation/consolidator.mjs'

// ─── Rich Extraction Mock Data ──────────────────────────────────────────────

const mockGsc = {
  timestamp: '2026-02-07T00:00:00.000Z',
  date: '2026-02-07',
  period: { startDate: '2026-01-10', endDate: '2026-02-07' },
  queries: [
    { query: 'seo tips', clicks: 30, impressions: 500, ctr: 0.06, position: 4.5 },
    { query: 'cloudflare workers', clicks: 20, impressions: 300, ctr: 0.067, position: 6.2 },
    { query: 'javascript tutorial', clicks: 5, impressions: 800, ctr: 0.006, position: 12.0 }, // high imp, low CTR
    { query: 'web dev tips', clicks: 8, impressions: 200, ctr: 0.04, position: 7.0 }, // striking distance
  ],
  pages: [
    { page: 'https://clodo.dev/blog/seo', clicks: 30, impressions: 500, ctr: 0.06, position: 4.5 },
    { page: 'https://clodo.dev/blog/workers', clicks: 20, impressions: 300, ctr: 0.067, position: 6.2 },
    { page: 'https://clodo.dev/about', clicks: 1, impressions: 200, ctr: 0.005, position: 15.0 }, // low perf
  ],
  queryPageMap: [
    { query: 'seo tips', page: 'https://clodo.dev/blog/seo', clicks: 25, impressions: 400, ctr: 0.063, position: 4.0 },
    { query: 'seo tips', page: 'https://clodo.dev/guides/seo', clicks: 5, impressions: 100, ctr: 0.05, position: 8.0 }, // cannibalization!
    { query: 'cloudflare workers', page: 'https://clodo.dev/blog/workers', clicks: 20, impressions: 300, ctr: 0.067, position: 6.2 },
  ],
  queryCountryMap: [
    { query: 'seo tips', country: 'usa', clicks: 20, impressions: 350, ctr: 0.057, position: 4.5 },
    { query: 'seo tips', country: 'gbr', clicks: 5, impressions: 80, ctr: 0.063, position: 5.0 },
    { query: 'cloudflare workers', country: 'usa', clicks: 15, impressions: 200, ctr: 0.075, position: 6.0 },
    { query: 'cloudflare workers', country: 'ind', clicks: 3, impressions: 60, ctr: 0.05, position: 7.0 },
  ],
  queryDeviceMap: [
    { query: 'seo tips', device: 'DESKTOP', clicks: 20, impressions: 300, ctr: 0.067, position: 4.0 },
    { query: 'seo tips', device: 'MOBILE', clicks: 10, impressions: 200, ctr: 0.05, position: 5.5 },
    { query: 'cloudflare workers', device: 'DESKTOP', clicks: 15, impressions: 200, ctr: 0.075, position: 6.0 },
    { query: 'cloudflare workers', device: 'MOBILE', clicks: 5, impressions: 100, ctr: 0.05, position: 7.0 },
  ],
  queryDateSeries: [
    { query: 'seo tips', date: '2026-02-01', clicks: 3, impressions: 50, ctr: 0.06, position: 4.5 },
    { query: 'seo tips', date: '2026-02-02', clicks: 4, impressions: 55, ctr: 0.073, position: 4.2 },
  ],
  pageCountryMap: [
    { page: 'https://clodo.dev/blog/seo', country: 'usa', clicks: 25, impressions: 350, ctr: 0.071, position: 4.0 },
  ],
  pageDeviceMap: [
    { page: 'https://clodo.dev/blog/seo', device: 'DESKTOP', clicks: 20, impressions: 300, ctr: 0.067, position: 4.0 },
    { page: 'https://clodo.dev/blog/seo', device: 'MOBILE', clicks: 10, impressions: 200, ctr: 0.05, position: 5.5 },
  ],
  pageDateSeries: [
    { page: 'https://clodo.dev/blog/seo', date: '2026-02-01', clicks: 3, impressions: 50, ctr: 0.06, position: 4.5 },
  ],
  searchAppearance: [
    { searchAppearance: 'RICH_RESULT', clicks: 10, impressions: 100, ctr: 0.1, position: 3.0 },
  ],
  dailyTotals: Array.from({ length: 14 }, (_, i) => ({
    date: `2026-01-${String(25 + i).padStart(2, '0')}`,
    clicks: 10 + i * 2,
    impressions: 200 + i * 20,
    ctr: 0.05 + i * 0.002,
    position: 5.0 - i * 0.1
  })),
  errors: []
}

const mockBing = {
  timestamp: '2026-02-07T00:00:00.000Z',
  date: '2026-02-07',
  queries: [
    { query: 'seo tips', clicks: 5, impressions: 80, ctr: 0.063, position: 6.0 },
    { query: 'bing seo', clicks: 3, impressions: 50, ctr: 0.06, position: 8.0 }
  ],
  pages: [{ page: '/blog/seo', clicks: 5, impressions: 80, ctr: 0.063, position: 6.0 }],
  traffic: { organic: 50, referral: 10, direct: 30 },
  dateSeries: Array.from({ length: 7 }, (_, i) => ({
    date: `2026-02-0${i + 1}`,
    clicks: 3 + i,
    impressions: 40 + i * 5,
    ctr: 0.05 + i * 0.005,
    position: 6.0
  })),
  pageStats: [{ url: '/blog/seo', crawledDate: '2026-02-01', httpStatus: 200, inIndex: true, issues: [] }],
  errors: []
}

const mockCloudflare = {
  timestamp: '2026-02-07T00:00:00.000Z',
  traffic: { requests: 5000, pageViews: 4000, visitors: 1000, dataTransferred: 500000, bounceRate: 0.3 },
  dailyTraffic: Array.from({ length: 7 }, (_, i) => ({
    date: `2026-02-0${i + 1}`,
    requests: 500 + i * 50,
    bytes: 50000 + i * 5000
  })),
  topPages: [{ path: '/', requests: 2000, bytes: 200000 }, { path: '/blog/seo', requests: 800, bytes: 80000 }],
  topCountries: [{ country: 'United States', requests: 2500 }, { country: 'United Kingdom', requests: 500 }],
  cacheStats: { cachedBytes: 400000, uncachedBytes: 100000, cacheHitRate: 0.8 }
}

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('Enriched Consolidation Engine', () => {
  it('should produce a consolidated result with all sections', async () => {
    const result = await consolidateData({ gsc: mockGsc, bing: mockBing, cloudflare: mockCloudflare })

    expect(result).toHaveProperty('summary')
    expect(result).toHaveProperty('deviceBreakdown')
    expect(result).toHaveProperty('geoBreakdown')
    expect(result).toHaveProperty('queryPageMapping')
    expect(result).toHaveProperty('dailyTrends')
    expect(result).toHaveProperty('searchAppearances')
    expect(result).toHaveProperty('metadata')
  })

  describe('Summary', () => {
    it('should merge queries from both GSC and Bing (deduplicated)', async () => {
      const result = await consolidateData({ gsc: mockGsc, bing: mockBing, cloudflare: mockCloudflare })

      expect(result.summary.topQueries).toContain('seo tips')
      expect(result.summary.topQueries).toContain('bing seo')
      // 'seo tips' should appear only once despite being in both sources
      const seoCount = result.summary.topQueries.filter(q => q === 'seo tips').length
      expect(seoCount).toBe(1)
    })

    it('should compute total clicks and impressions across engines', async () => {
      const result = await consolidateData({ gsc: mockGsc, bing: mockBing, cloudflare: mockCloudflare })

      // GSC dailyTotals: sum of 14 days (10 + i*2 for i=0 to 13) = 322 clicks, Bing: 5+3 = 8 clicks → 330 total
      expect(result.summary.totalClicks).toBe(330)
    })

    it('should identify striking distance queries (position 4-15, >50 imp)', async () => {
      const result = await consolidateData({ gsc: mockGsc, bing: mockBing, cloudflare: mockCloudflare })

      expect(result.summary.strikingDistance.length).toBeGreaterThan(0)
      const sd = result.summary.strikingDistance[0]
      expect(sd.position).toBeGreaterThanOrEqual(4)
      expect(sd.position).toBeLessThanOrEqual(15)
    })

    it('should identify high-impression low-CTR queries', async () => {
      const result = await consolidateData({ gsc: mockGsc, bing: mockBing, cloudflare: mockCloudflare })

      expect(result.summary.highImpLowCtr.length).toBeGreaterThan(0)
      const hiLo = result.summary.highImpLowCtr.find(q => q.query === 'javascript tutorial')
      expect(hiLo).toBeDefined()
      expect(hiLo.impressions).toBe(800)
      expect(hiLo.ctr).toBeLessThan(0.03)
    })

    it('should compute traffic trend from daily data', async () => {
      const result = await consolidateData({ gsc: mockGsc, bing: mockBing, cloudflare: mockCloudflare })

      // With 14 days of increasing GSC data, trend should be increasing
      expect(result.summary.trafficTrend).not.toBe('insufficient_data')
      expect(typeof result.summary.trafficTrend).toBe('string')
    })

    it('should include Cloudflare summary metrics', async () => {
      const result = await consolidateData({ gsc: mockGsc, bing: mockBing, cloudflare: mockCloudflare })

      expect(result.summary.cfPageViews).toBe(4000)
      expect(result.summary.cfVisitors).toBe(1000)
      expect(result.summary.cfCacheHitRate).toBe(0.8)
    })
  })

  describe('Device Breakdown', () => {
    it('should break down metrics by device from queryDeviceMap', async () => {
      const result = await consolidateData({ gsc: mockGsc, bing: mockBing, cloudflare: mockCloudflare })

      expect(result.deviceBreakdown).not.toBeNull()
      expect(result.deviceBreakdown.length).toBe(2) // DESKTOP and MOBILE
      
      const desktop = result.deviceBreakdown.find(d => d.device === 'DESKTOP')
      expect(desktop).toBeDefined()
      expect(desktop.clicks).toBe(35) // 20 + 15
      expect(desktop.impressions).toBe(500) // 300 + 200

      const mobile = result.deviceBreakdown.find(d => d.device === 'MOBILE')
      expect(mobile).toBeDefined()
      expect(mobile.clicks).toBe(15) // 10 + 5
    })
  })

  describe('Geo Breakdown', () => {
    it('should aggregate metrics by country', async () => {
      const result = await consolidateData({ gsc: mockGsc, bing: mockBing, cloudflare: mockCloudflare })

      expect(result.geoBreakdown).not.toBeNull()
      expect(result.geoBreakdown.length).toBeGreaterThanOrEqual(3) // usa, gbr, ind
      
      const usa = result.geoBreakdown.find(c => c.country === 'usa')
      expect(usa).toBeDefined()
      expect(usa.clicks).toBe(35) // 20 + 15
    })

    it('should sort by impressions descending', async () => {
      const result = await consolidateData({ gsc: mockGsc, bing: mockBing, cloudflare: mockCloudflare })

      for (let i = 1; i < result.geoBreakdown.length; i++) {
        expect(result.geoBreakdown[i].impressions).toBeLessThanOrEqual(result.geoBreakdown[i - 1].impressions)
      }
    })
  })

  describe('Query → Page Mapping & Cannibalization', () => {
    it('should detect cannibalization (multiple pages for same query)', async () => {
      const result = await consolidateData({ gsc: mockGsc, bing: mockBing, cloudflare: mockCloudflare })

      expect(result.queryPageMapping).not.toBeNull()
      expect(result.queryPageMapping.cannibalization.length).toBeGreaterThan(0)

      const seoCannibal = result.queryPageMapping.cannibalization.find(c => c.query === 'seo tips')
      expect(seoCannibal).toBeDefined()
      expect(seoCannibal.pageCount).toBe(2)
      expect(seoCannibal.pages.length).toBe(2)
    })

    it('should report total pairs and unique queries', async () => {
      const result = await consolidateData({ gsc: mockGsc, bing: mockBing, cloudflare: mockCloudflare })

      expect(result.queryPageMapping.totalPairs).toBe(3)
      expect(result.queryPageMapping.uniqueQueries).toBe(2) // 'seo tips' and 'cloudflare workers'
    })
  })

  describe('Daily Trends (merged sources)', () => {
    it('should merge daily data from GSC, Bing, and Cloudflare', async () => {
      const result = await consolidateData({ gsc: mockGsc, bing: mockBing, cloudflare: mockCloudflare })

      expect(result.dailyTrends.length).toBeGreaterThan(0)
      
      // Find a day that has both GSC and Cloudflare data
      const feb1 = result.dailyTrends.find(d => d.date === '2026-02-01')
      expect(feb1).toBeDefined()
      expect(feb1.bing).toBeDefined()
      expect(feb1.cloudflare).toBeDefined()
    })

    it('should be sorted by date ascending', async () => {
      const result = await consolidateData({ gsc: mockGsc, bing: mockBing, cloudflare: mockCloudflare })

      for (let i = 1; i < result.dailyTrends.length; i++) {
        expect(result.dailyTrends[i].date >= result.dailyTrends[i - 1].date).toBe(true)
      }
    })
  })

  describe('Search Appearances', () => {
    it('should include search appearance data from GSC', async () => {
      const result = await consolidateData({ gsc: mockGsc, bing: mockBing, cloudflare: mockCloudflare })

      expect(result.searchAppearances).toBeDefined()
      expect(result.searchAppearances.length).toBe(1)
      expect(result.searchAppearances[0].searchAppearance).toBe('RICH_RESULT')
    })
  })

  describe('Metadata', () => {
    it('should count data dimensions correctly', async () => {
      const result = await consolidateData({ gsc: mockGsc, bing: mockBing, cloudflare: mockCloudflare })

      expect(result.metadata.sourceCount).toBe(3)
      expect(result.metadata.dimensions.gscQueries).toBe(4)
      expect(result.metadata.dimensions.gscPages).toBe(3)
      expect(result.metadata.dimensions.gscQueryPagePairs).toBe(3)
      expect(result.metadata.dimensions.gscDays).toBe(14)
      expect(result.metadata.dimensions.bingQueries).toBe(2)
      expect(result.metadata.dimensions.bingDays).toBe(7)
      expect(result.metadata.dimensions.cfTopPages).toBe(2)
      expect(result.metadata.dimensions.cfCountries).toBe(2)
    })
  })

  describe('Graceful Degradation', () => {
    it('should handle GSC-only data', async () => {
      const result = await consolidateData({ gsc: mockGsc })

      expect(result.summary.topQueries.length).toBeGreaterThan(0)
      expect(result.deviceBreakdown).not.toBeNull()
      expect(result.metadata.sourceCount).toBe(1)
    })

    it('should handle all sources missing/errored', async () => {
      const result = await consolidateData({ gsc: { error: 'fail' }, bing: null, cloudflare: null })

      expect(result.summary).toBeDefined()
      expect(result.deviceBreakdown).toBeNull()
      expect(result.geoBreakdown).toBeNull()
      expect(result.metadata.sourceCount).toBe(0)
    })

    it('should handle Cloudflare-only data', async () => {
      const result = await consolidateData({ cloudflare: mockCloudflare })

      expect(result.summary.cfPageViews).toBe(4000)
      expect(result.dailyTrends.length).toBeGreaterThan(0)
    })
  })
})
