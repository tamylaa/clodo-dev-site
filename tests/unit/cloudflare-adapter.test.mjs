import { describe, it, expect, vi, beforeEach } from 'vitest'
import { CloudflareAnalyticsAdapter, _testing } from '../../src/platforms/adapters/cloudflare-analytics.mjs'

const { _statusCategory, _classifyBot, _classifyReferrer, _classifyContentType, _isStaticAssetPath, _inferContentTypeFromPath } = _testing

describe('CloudflareAnalyticsAdapter', () => {
  // ─── Static metadata ─────────────────────────────────────────────────────

  describe('static metadata', () => {
    it('has correct id and display name', () => {
      expect(CloudflareAnalyticsAdapter.id).toBe('cloudflare')
      expect(CloudflareAnalyticsAdapter.displayName).toContain('Cloudflare')
    })

    it('requires apiToken and zoneId', () => {
      expect(CloudflareAnalyticsAdapter.requiredCredentials).toContain('apiToken')
      expect(CloudflareAnalyticsAdapter.requiredCredentials).toContain('zoneId')
    })

    it('has capabilities', () => {
      expect(CloudflareAnalyticsAdapter.capabilities.length).toBeGreaterThan(0)
    })
  })

  // ─── checkCredentials ─────────────────────────────────────────────────────

  describe('checkCredentials', () => {
    it('ready when apiToken and zoneId provided', () => {
      const adapter = new CloudflareAnalyticsAdapter()
      const r = adapter.checkCredentials({ apiToken: 'tok', zoneId: 'zone' })
      expect(r.ready).toBe(true)
      expect(r.missing).toEqual([])
    })

    it('reports missing apiToken', () => {
      const adapter = new CloudflareAnalyticsAdapter()
      const r = adapter.checkCredentials({ zoneId: 'zone' })
      expect(r.ready).toBe(false)
      expect(r.missing).toContain('apiToken')
    })

    it('reports missing zoneId', () => {
      const adapter = new CloudflareAnalyticsAdapter()
      const r = adapter.checkCredentials({ apiToken: 'tok' })
      expect(r.ready).toBe(false)
      expect(r.missing).toContain('zoneId')
    })
  })

  // ─── _buildSummary ────────────────────────────────────────────────────────

  describe('_buildSummary', () => {
    it('extracts summary from full data', () => {
      const adapter = new CloudflareAnalyticsAdapter()
      const data = {
        traffic: { visitors: 5000, requests: 12000 },
        botTraffic: { botPercentage: 15.5 },
        statusCodes: { errorRate4xx: 0.01, errorRate5xx: 0.02 },
        cacheStats: { cacheHitRate: 0.85 },
        referrers: [
          { referrer: 'google.com', requests: 300 },
          { referrer: 'twitter.com', requests: 100 },
        ],
      }
      const summary = adapter._buildSummary(data)
      expect(summary.visitors).toBe(5000)
      expect(summary.requests).toBe(12000)
      expect(summary.botPercentage).toBe(15.5)
      expect(summary.errorRate).toBe(0.03)
      expect(summary.cacheHitRate).toBe(0.85)
      expect(summary.topReferrer).toBe('google.com')
    })

    it('handles minimal data gracefully', () => {
      const adapter = new CloudflareAnalyticsAdapter()
      const summary = adapter._buildSummary({})
      expect(summary.visitors).toBe(0)
      expect(summary.topReferrer).toBeNull()
    })
  })

  // ─── Classification Helpers ───────────────────────────────────────────────

  describe('_statusCategory', () => {
    it('classifies 1xx as info', () => {
      expect(_statusCategory(100)).toBe('info')
      expect(_statusCategory(101)).toBe('info')
    })

    it('classifies 2xx as success', () => {
      expect(_statusCategory(200)).toBe('success')
      expect(_statusCategory(204)).toBe('success')
    })

    it('classifies 3xx as redirect', () => {
      expect(_statusCategory(301)).toBe('redirect')
      expect(_statusCategory(304)).toBe('redirect')
    })

    it('classifies 4xx as client_error', () => {
      expect(_statusCategory(400)).toBe('client_error')
      expect(_statusCategory(404)).toBe('client_error')
      expect(_statusCategory(429)).toBe('client_error')
    })

    it('classifies 5xx as server_error', () => {
      expect(_statusCategory(500)).toBe('server_error')
      expect(_statusCategory(502)).toBe('server_error')
      expect(_statusCategory(503)).toBe('server_error')
    })
  })

  describe('_classifyBot', () => {
    it('recognizes GPTBot', () => {
      const result = _classifyBot('Mozilla/5.0 (compatible; GPTBot/1.0; +https://openai.com/gptbot)')
      expect(result).toContain('OpenAI')
    })

    it('recognizes ClaudeBot', () => {
      const result = _classifyBot('ClaudeBot/1.0')
      expect(result).toContain('Anthropic')
    })

    it('recognizes Googlebot', () => {
      const result = _classifyBot('Googlebot/2.1 (+http://www.google.com/bot.html)')
      expect(result).toContain('Googlebot')
    })

    it('recognizes Bingbot', () => {
      const result = _classifyBot('Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)')
      expect(result).toContain('Bingbot')
    })

    it('recognizes PerplexityBot', () => {
      const result = _classifyBot('PerplexityBot/1.0')
      expect(result).toContain('Perplexity')
    })

    it('returns Generic Crawler for unrecognized crawlers', () => {
      const result = _classifyBot('SomeRandomCrawler/1.0')
      expect(result).toBe('Generic Crawler')
    })

    it('returns Unknown Bot when no patterns match', () => {
      const result = _classifyBot('SomeRandomAgent/1.0')
      expect(result).toBe('Unknown Bot')
    })
  })

  describe('_classifyReferrer', () => {
    it('classifies Google as search', () => {
      expect(_classifyReferrer('google.com')).toBe('search')
    })

    it('classifies Bing as search', () => {
      expect(_classifyReferrer('bing.com')).toBe('search')
    })

    it('classifies DuckDuckGo as search', () => {
      expect(_classifyReferrer('duckduckgo.com')).toBe('search')
    })

    it('classifies ChatGPT as AI', () => {
      expect(_classifyReferrer('chat.openai.com')).toBe('ai')
    })

    it('classifies Perplexity as AI', () => {
      expect(_classifyReferrer('perplexity.ai')).toBe('ai')
    })

    it('classifies Twitter/X as social', () => {
      expect(_classifyReferrer('twitter.com')).toBe('social')
      expect(_classifyReferrer('x.com')).toBe('social')
    })

    it('classifies t.co as referral (short URL domain)', () => {
      // t.co is a short link domain, not matched by twitter. pattern
      expect(_classifyReferrer('t.co')).toBe('referral')
    })

    it('classifies GitHub as dev', () => {
      expect(_classifyReferrer('github.com')).toBe('dev')
    })

    it('classifies empty/direct as direct', () => {
      expect(_classifyReferrer('')).toBe('direct')
      expect(_classifyReferrer('(direct)')).toBe('direct')
    })

    it('classifies unknown referrers as referral', () => {
      expect(_classifyReferrer('some-random-site.com')).toBe('referral')
    })
  })

  describe('_classifyContentType', () => {
    // CF GraphQL returns edgeResponseContentTypeName which is the simplified name
    it('classifies html as page', () => {
      expect(_classifyContentType('html')).toBe('page')
    })

    it('classifies json/xml as api', () => {
      expect(_classifyContentType('json')).toBe('api')
      expect(_classifyContentType('xml')).toBe('api')
    })

    it('classifies javascript as script', () => {
      expect(_classifyContentType('javascript')).toBe('script')
      expect(_classifyContentType('js')).toBe('script')
    })

    it('classifies css as style', () => {
      expect(_classifyContentType('css')).toBe('style')
    })

    it('classifies images', () => {
      expect(_classifyContentType('png')).toBe('image')
      expect(_classifyContentType('jpeg')).toBe('image')
      expect(_classifyContentType('webp')).toBe('image')
      expect(_classifyContentType('svg')).toBe('image')
    })

    it('classifies fonts', () => {
      expect(_classifyContentType('woff2')).toBe('font')
      expect(_classifyContentType('woff')).toBe('font')
    })

    it('classifies MIME-type strings as other (CF uses simplified names)', () => {
      // Full MIME types are not what CF returns, so they classify as 'other'
      expect(_classifyContentType('text/html')).toBe('other')
      expect(_classifyContentType('application/json')).toBe('other')
    })

    it('returns unknown for empty input', () => {
      expect(_classifyContentType('')).toBe('unknown')
    })
  })

  // ─── _isStaticAssetPath ───────────────────────────────────────────────────

  describe('_isStaticAssetPath', () => {
    it('identifies JS files as static assets', () => {
      expect(_isStaticAssetPath('/assets/app.js')).toBe(true)
      expect(_isStaticAssetPath('/bundle.mjs')).toBe(true)
    })

    it('identifies CSS files as static assets', () => {
      expect(_isStaticAssetPath('/styles/main.css')).toBe(true)
    })

    it('identifies images as static assets', () => {
      expect(_isStaticAssetPath('/images/logo.png')).toBe(true)
      expect(_isStaticAssetPath('/photo.jpg')).toBe(true)
      expect(_isStaticAssetPath('/icon.svg')).toBe(true)
      expect(_isStaticAssetPath('/banner.webp')).toBe(true)
    })

    it('identifies fonts as static assets', () => {
      expect(_isStaticAssetPath('/fonts/inter.woff2')).toBe(true)
      expect(_isStaticAssetPath('/font.ttf')).toBe(true)
    })

    it('treats extensionless paths as pages (not static)', () => {
      expect(_isStaticAssetPath('/about')).toBe(false)
      expect(_isStaticAssetPath('/blog/my-post')).toBe(false)
      expect(_isStaticAssetPath('/')).toBe(false)
    })

    it('strips query strings before checking extension', () => {
      expect(_isStaticAssetPath('/app.js?v=123')).toBe(true)
      expect(_isStaticAssetPath('/page?format=json')).toBe(false)
    })

    it('returns false for empty/null input', () => {
      expect(_isStaticAssetPath('')).toBe(false)
      expect(_isStaticAssetPath(null)).toBe(false)
    })
  })

  // ─── _inferContentTypeFromPath ─────────────────────────────────────────────

  describe('_inferContentTypeFromPath', () => {
    it('infers html for extensionless paths', () => {
      expect(_inferContentTypeFromPath('/about')).toBe('html')
      expect(_inferContentTypeFromPath('/')).toBe('html')
      expect(_inferContentTypeFromPath('/blog/post')).toBe('html')
    })

    it('infers html for .html extension', () => {
      expect(_inferContentTypeFromPath('/index.html')).toBe('html')
      expect(_inferContentTypeFromPath('/page.htm')).toBe('html')
    })

    it('infers javascript for JS extensions', () => {
      expect(_inferContentTypeFromPath('/app.js')).toBe('javascript')
      expect(_inferContentTypeFromPath('/module.mjs')).toBe('javascript')
    })

    it('infers css for .css extension', () => {
      expect(_inferContentTypeFromPath('/styles.css')).toBe('css')
    })

    it('infers image types', () => {
      expect(_inferContentTypeFromPath('/logo.png')).toBe('png')
      expect(_inferContentTypeFromPath('/photo.jpg')).toBe('jpg')
      expect(_inferContentTypeFromPath('/icon.svg')).toBe('svg')
    })

    it('infers font types', () => {
      expect(_inferContentTypeFromPath('/font.woff2')).toBe('woff2')
    })

    it('infers json and xml', () => {
      expect(_inferContentTypeFromPath('/api/data.json')).toBe('json')
      expect(_inferContentTypeFromPath('/sitemap.xml')).toBe('xml')
    })

    it('returns other for unknown extensions', () => {
      expect(_inferContentTypeFromPath('/file.xyz')).toBe('other')
    })

    it('returns html for null/empty input', () => {
      expect(_inferContentTypeFromPath('')).toBe('html')
      expect(_inferContentTypeFromPath(null)).toBe('html')
    })
  })
})
