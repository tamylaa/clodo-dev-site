import { describe, it, expect } from 'vitest'
import { classifyIntent, classifyAllQueries } from '../../src/ai/keyword-intent.mjs'

/**
 * Keyword Intent Classifier — Comprehensive Unit Tests
 *
 * Tests all 4 intent types, confidence scoring, business value mapping,
 * content type recommendation, SERP features, classifyAllQueries,
 * and detectIntentMismatches.
 */

describe('Keyword Intent Classifier', () => {
  // ── classifyIntent — Transactional ───────────────────────────────

  describe('classifyIntent — transactional queries', () => {
    it.each([
      ['buy seo tool online', 'purchase-action'],
      ['pricing for ahrefs', 'price-inquiry'],
      ['discount code semrush', 'deal-seeking'],
      ['seo tool shop', 'shopping-action'],
      ['hire seo consultant', 'service-booking'],
      ['seo software for sale', 'availability-check'],
      ['seo agency near me', 'local-intent']
    ])('classifies "%s" as transactional (signal: %s)', (query, expectedSignal) => {
      const result = classifyIntent(query)
      expect(result.intent).toBe('transactional')
      expect(result.signals.some(s => s.signal === expectedSignal)).toBe(true)
    })

    it('assigns high business value (9) for transactional', () => {
      const result = classifyIntent('buy seo tool')
      expect(result.businessValue).toBe(9)
    })

    it('recommends landing-page content type', () => {
      const result = classifyIntent('purchase seo software')
      expect(result.contentType).toBe('landing-page')
    })

    it('recommends landing-page-local for local-intent', () => {
      const result = classifyIntent('seo agency near me')
      expect(result.contentType).toBe('landing-page-local')
    })

    it('includes shopping-ads in SERP features', () => {
      const result = classifyIntent('buy seo tool online')
      expect(result.serpFeatures).toContain('shopping-ads')
    })
  })

  // ── classifyIntent — Commercial ──────────────────────────────────

  describe('classifyIntent — commercial queries', () => {
    it.each([
      ['best seo tools 2026', 'best-of-list'],
      ['ahrefs review', 'review-seeking'],
      ['semrush vs ahrefs', 'comparison'],
      ['alternatives to moz', 'alternative-seeking'],
      ['recommend me an seo tool', 'recommendation-seeking'],
      ['pros and cons of semrush', 'evaluation'],
      ['is ahrefs worth it', 'trust-evaluation']
    ])('classifies "%s" as commercial (signal: %s)', (query, expectedSignal) => {
      const result = classifyIntent(query)
      expect(result.intent).toBe('commercial')
      expect(result.signals.some(s => s.signal === expectedSignal)).toBe(true)
    })

    it('assigns business value 7 for commercial', () => {
      const result = classifyIntent('best seo tools')
      expect(result.businessValue).toBe(7)
    })

    it('recommends comparison-page for comparison queries', () => {
      const result = classifyIntent('semrush vs ahrefs comparison')
      expect(result.contentType).toBe('comparison-page')
    })

    it('recommends listicle for best-of queries', () => {
      const result = classifyIntent('best seo tools 2026')
      expect(result.contentType).toBe('listicle')
    })
  })

  // ── classifyIntent — Informational ───────────────────────────────

  describe('classifyIntent — informational queries', () => {
    it.each([
      ['how to improve seo', 'question-word'],
      ['seo tutorial for beginners', 'learning-intent'],
      ['seo tips for small business', 'tips-seeking'],
      ['seo strategy template', 'example-seeking'],
      ['what is search engine optimization', 'definition-seeking'],
      ['history of google algorithm', 'background-research'],
      ['seo statistics 2026', 'data-seeking']
    ])('classifies "%s" as informational (signal: %s)', (query, expectedSignal) => {
      const result = classifyIntent(query)
      expect(result.intent).toBe('informational')
      expect(result.signals.some(s => s.signal === expectedSignal)).toBe(true)
    })

    it('assigns business value 4 for informational', () => {
      const result = classifyIntent('how to improve seo rankings')
      expect(result.businessValue).toBe(4)
    })

    it('recommends guide for generic informational', () => {
      const result = classifyIntent('how to do seo')
      expect(result.contentType).toBe('guide')
    })

    it('recommends glossary-entry for definition queries', () => {
      const result = classifyIntent('what is seo')
      expect(result.contentType).toBe('glossary-entry')
    })

    it('recommends listicle for tips queries', () => {
      const result = classifyIntent('seo tips for beginners')
      expect(result.contentType).toBe('listicle')
    })

    it('includes featured-snippet in SERP features', () => {
      const result = classifyIntent('how to improve seo')
      expect(result.serpFeatures).toContain('featured-snippet')
    })
  })

  // ── classifyIntent — Navigational ────────────────────────────────

  describe('classifyIntent — navigational queries', () => {
    it.each([
      ['google search console login', 'site-login'],
      ['moz official site', 'official-site'],
      ['semrush support', 'support-seeking']
    ])('classifies "%s" as navigational (signal: %s)', (query, expectedSignal) => {
      const result = classifyIntent(query)
      expect(result.intent).toBe('navigational')
      expect(result.signals.some(s => s.signal === expectedSignal)).toBe(true)
    })

    it('assigns business value 5 for navigational', () => {
      const result = classifyIntent('google search console login')
      expect(result.businessValue).toBe(5)
    })

    it('recommends brand-page content type', () => {
      const result = classifyIntent('ahrefs login')
      expect(result.contentType).toBe('brand-page')
    })
  })

  // ── classifyIntent — Edge Cases ──────────────────────────────────

  describe('classifyIntent — edge cases', () => {
    it('returns informational fallback for null input', () => {
      const result = classifyIntent(null)
      expect(result.intent).toBe('informational')
      expect(result.confidence).toBe(0.3)
      expect(result.businessValue).toBe(3)
    })

    it('returns informational fallback for empty string', () => {
      const result = classifyIntent('')
      expect(result.intent).toBe('informational')
      expect(result.confidence).toBe(0.3)
    })

    it('returns informational fallback for non-string input', () => {
      const result = classifyIntent(123)
      expect(result.intent).toBe('informational')
      expect(result.confidence).toBe(0.3)
    })

    it('defaults short queries (1-2 words) with no signals to navigational', () => {
      const result = classifyIntent('facebook')
      expect(result.intent).toBe('navigational')
      expect(result.signals.some(s => s.signal === 'short-query')).toBe(true)
    })

    it('defaults long-tail queries (5+ words) with no signals to informational', () => {
      const result = classifyIntent('really long obscure search query test phrase')
      expect(result.intent).toBe('informational')
      expect(result.signals.some(s => s.signal === 'long-tail')).toBe(true)
    })

    it('caps confidence at 0.95', () => {
      const result = classifyIntent('buy purchase order subscribe')
      expect(result.confidence).toBeLessThanOrEqual(0.95)
    })

    it('reduces business value when confidence is low (< 0.5)', () => {
      // Force a low-confidence result — default fallback has confidence 0.4
      const result = classifyIntent('xyzzy')
      if (result.confidence < 0.5) {
        expect(result.businessValue).toBeLessThanOrEqual(5)
      }
    })

    it('question mark adds informational signal', () => {
      const result = classifyIntent('seo?')
      expect(result.signals.some(s => s.signal === 'question-mark')).toBe(true)
    })
  })

  // ── classifyIntent — Confidence Scoring ──────────────────────────

  describe('classifyIntent — confidence scoring', () => {
    it('has higher confidence for single strong signal', () => {
      const result = classifyIntent('buy seo tool')
      expect(result.confidence).toBeGreaterThan(0.5)
    })

    it('has confidence between 0 and 1', () => {
      const queries = ['buy seo', 'best tools', 'how to seo', 'login', 'random words here']
      for (const q of queries) {
        const result = classifyIntent(q)
        expect(result.confidence).toBeGreaterThanOrEqual(0)
        expect(result.confidence).toBeLessThanOrEqual(1)
      }
    })
  })

  // ── classifyAllQueries ───────────────────────────────────────────

  describe('classifyAllQueries', () => {
    it('classifies all queries and returns intentMap + distribution', () => {
      const consolidatedData = {
        gsc: {
          queries: [
            { query: 'buy seo tool', impressions: 100, clicks: 5, position: 8, ctr: 5.0 },
            { query: 'how to improve seo', impressions: 500, clicks: 20, position: 12, ctr: 4.0 },
            { query: 'best seo tools 2026', impressions: 300, clicks: 15, position: 5, ctr: 5.0 },
            { query: 'google login', impressions: 50, clicks: 40, position: 1, ctr: 80.0 }
          ],
          queryPageMap: []
        }
      }
      const result = classifyAllQueries(consolidatedData)
      expect(result.totalClassified).toBe(4)
      expect(result.intentMap).toBeDefined()
      expect(result.distribution.transactional).toBeGreaterThanOrEqual(1)
      expect(result.distribution.informational).toBeGreaterThanOrEqual(1)
      expect(result.distribution.commercial).toBeGreaterThanOrEqual(1)
    })

    it('identifies high-value queries (businessValue >= 7, position > 5)', () => {
      const consolidatedData = {
        gsc: {
          queries: [
            { query: 'buy seo tool online', impressions: 200, clicks: 0, position: 15, ctr: 0 },
            { query: 'how to seo', impressions: 1000, clicks: 100, position: 3, ctr: 10.0 }
          ],
          queryPageMap: []
        }
      }
      const result = classifyAllQueries(consolidatedData)
      // 'buy seo tool online' is transactional (bv=9) at position 15 → high-value underperforming
      expect(result.highValueQueries.length).toBeGreaterThanOrEqual(1)
      expect(result.highValueQueries[0].query).toBe('buy seo tool online')
    })

    it('returns a summary string', () => {
      const consolidatedData = {
        gsc: {
          queries: [
            { query: 'buy tool', impressions: 100, clicks: 5, position: 8 }
          ],
          queryPageMap: []
        }
      }
      const result = classifyAllQueries(consolidatedData)
      expect(result.summary).toContain('classified')
    })

    it('handles empty queries gracefully', () => {
      const result = classifyAllQueries({ gsc: { queries: [], queryPageMap: [] } })
      expect(result.totalClassified).toBe(0)
      expect(result.highValueQueries).toEqual([])
    })

    it('detects intent mismatches when content audit is available', () => {
      const consolidatedData = {
        gsc: {
          queries: [
            { query: 'buy seo tool', impressions: 200, clicks: 2, position: 5, ctr: 1.0 }
          ],
          queryPageMap: [
            { query: 'buy seo tool', page: 'https://example.com/blog', impressions: 200, position: 5 }
          ]
        },
        contentAudit: {
          pages: [
            { url: 'https://example.com/blog', elements: { wordCount: 3000, hasSchema: false, hasCTA: false } }
          ]
        }
      }
      const result = classifyAllQueries(consolidatedData)
      // transactional query on a long-form page without CTA → mismatch
      expect(result.intentMismatches.length).toBeGreaterThanOrEqual(1)
      expect(result.intentMismatches[0].mismatch).toBe('transactional-query-informational-page')
    })

    it('detects commercial-no-schema mismatch', () => {
      const consolidatedData = {
        gsc: {
          queries: [
            { query: 'best seo tools', impressions: 300, clicks: 10, position: 3, ctr: 3.3 }
          ],
          queryPageMap: [
            { query: 'best seo tools', page: 'https://example.com/list', impressions: 300, position: 3 }
          ]
        },
        contentAudit: {
          pages: [
            { url: 'https://example.com/list', elements: { wordCount: 1500, hasSchema: false, hasCTA: true } }
          ]
        }
      }
      const result = classifyAllQueries(consolidatedData)
      const schemaMismatch = result.intentMismatches.find(m => m.mismatch === 'commercial-query-no-review-schema')
      expect(schemaMismatch).toBeDefined()
    })

    it('detects informational-thin-content mismatch', () => {
      const consolidatedData = {
        gsc: {
          queries: [
            { query: 'what is seo optimization', impressions: 500, clicks: 20, position: 8, ctr: 4.0 }
          ],
          queryPageMap: [
            { query: 'what is seo optimization', page: 'https://example.com/short', impressions: 500, position: 8 }
          ]
        },
        contentAudit: {
          pages: [
            { url: 'https://example.com/short', elements: { wordCount: 100, hasSchema: true } }
          ]
        }
      }
      const result = classifyAllQueries(consolidatedData)
      const thinMismatch = result.intentMismatches.find(m => m.mismatch === 'informational-query-thin-content')
      expect(thinMismatch).toBeDefined()
    })
  })
})
