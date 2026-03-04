import { describe, it, expect } from 'vitest'
import {
  CTR_BENCHMARKS,
  EFFORT_BASELINES,
  REVERSIBILITY,
  computeConfidence,
  computePageEffort,
  computeInsightEffort,
  buildDoneDescription,
} from '../../src/config/insight-constants.mjs'

// ═══════════════════════════════════════════════════════════════
// Frozen Constants
// ═══════════════════════════════════════════════════════════════

describe('CTR_BENCHMARKS', () => {
  it('is frozen', () => {
    expect(Object.isFrozen(CTR_BENCHMARKS)).toBe(true)
  })

  it('has position 1 at 0.28', () => {
    expect(CTR_BENCHMARKS[1]).toBe(0.28)
  })

  it('has position 10 at 0.02', () => {
    expect(CTR_BENCHMARKS[10]).toBe(0.02)
  })

  it('decreases monotonically from position 1 to 20', () => {
    const keys = Object.keys(CTR_BENCHMARKS).map(Number).sort((a, b) => a - b)
    for (let i = 1; i < keys.length; i++) {
      expect(CTR_BENCHMARKS[keys[i]]).toBeLessThanOrEqual(CTR_BENCHMARKS[keys[i - 1]])
    }
  })

  it('has all expected positions', () => {
    const expected = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 20]
    for (const pos of expected) {
      expect(CTR_BENCHMARKS[pos]).toBeDefined()
      expect(typeof CTR_BENCHMARKS[pos]).toBe('number')
    }
  })
})

describe('EFFORT_BASELINES', () => {
  it('is frozen', () => {
    expect(Object.isFrozen(EFFORT_BASELINES)).toBe(true)
  })

  it('has at least 16 task types', () => {
    expect(Object.keys(EFFORT_BASELINES).length).toBeGreaterThanOrEqual(16)
  })

  it('all values are positive numbers', () => {
    for (const [key, val] of Object.entries(EFFORT_BASELINES)) {
      expect(typeof val).toBe('number')
      expect(val).toBeGreaterThan(0)
    }
  })

  it('has expected task types', () => {
    const expected = [
      'titleRewrite', 'descriptionRewrite', 'schemaAdd', 'imageAltFix',
      'contentWriting', 'internalLink', 'headingFix', 'ogTagAdd', 'ctaAdd',
      'canonicalAdd', 'viewportFix', 'externalLink', 'pageReview',
      'intentRewrite', 'fullOverhaul', 'investigation',
    ]
    for (const key of expected) {
      expect(EFFORT_BASELINES).toHaveProperty(key)
    }
  })

  it('quick fixes are shorter than complex tasks', () => {
    expect(EFFORT_BASELINES.titleRewrite).toBeLessThan(EFFORT_BASELINES.intentRewrite)
    expect(EFFORT_BASELINES.imageAltFix).toBeLessThan(EFFORT_BASELINES.fullOverhaul)
    expect(EFFORT_BASELINES.canonicalAdd).toBeLessThan(EFFORT_BASELINES.investigation)
  })
})

describe('REVERSIBILITY', () => {
  it('is frozen', () => {
    expect(Object.isFrozen(REVERSIBILITY)).toBe(true)
  })

  it('has 7 labels', () => {
    expect(Object.keys(REVERSIBILITY).length).toBe(7)
  })

  it('has all expected context keys', () => {
    const expected = ['snippet', 'schema', 'content', 'linking', 'technical', 'indexing', 'default']
    for (const key of expected) {
      expect(REVERSIBILITY).toHaveProperty(key)
      expect(typeof REVERSIBILITY[key]).toBe('string')
      expect(REVERSIBILITY[key].length).toBeGreaterThan(0)
    }
  })

  it('low-risk labels start with ✓', () => {
    expect(REVERSIBILITY.snippet).toMatch(/^✓/)
    expect(REVERSIBILITY.schema).toMatch(/^✓/)
    expect(REVERSIBILITY.content).toMatch(/^✓/)
    expect(REVERSIBILITY.linking).toMatch(/^✓/)
    expect(REVERSIBILITY.default).toMatch(/^✓/)
  })

  it('higher-risk labels start with ⚠', () => {
    expect(REVERSIBILITY.technical).toMatch(/^⚠/)
    expect(REVERSIBILITY.indexing).toMatch(/^⚠/)
  })
})

// ═══════════════════════════════════════════════════════════════
// computeConfidence
// ═══════════════════════════════════════════════════════════════

describe('computeConfidence', () => {
  it('returns score, label, and percent', () => {
    const result = computeConfidence()
    expect(result).toHaveProperty('score')
    expect(result).toHaveProperty('label')
    expect(result).toHaveProperty('percent')
    expect(typeof result.score).toBe('number')
    expect(typeof result.label).toBe('string')
    expect(typeof result.percent).toBe('string')
  })

  // Note: impressions defaults to 0 which triggers the <10 penalty (-5),
  // so effective defaults are categoryBase - 5.

  it('returns default base minus impression penalty with no signals', () => {
    const result = computeConfidence()
    // default(50) - impressions<10(-5) = 45
    expect(result.score).toBe(45)
    expect(result.label).toBe('Low')
    expect(result.percent).toBe('45%')
  })

  // ── Category bases (tested with impressions=50 to isolate base) ──

  it('page1-keywords has base 70', () => {
    const result = computeConfidence({ category: 'page1-keywords', impressions: 50 })
    expect(result.score).toBe(70)
  })

  it('schema has base 75', () => {
    const result = computeConfidence({ category: 'schema', impressions: 50 })
    expect(result.score).toBe(75)
  })

  it('anomaly has base 35', () => {
    const result = computeConfidence({ category: 'anomaly', impressions: 50 })
    expect(result.score).toBe(35)
  })

  it('content-gaps has base 40', () => {
    const result = computeConfidence({ category: 'content-gaps', impressions: 50 })
    expect(result.score).toBe(40)
  })

  it('unknown category defaults to 50', () => {
    const result = computeConfidence({ category: 'totally-unknown', impressions: 50 })
    expect(result.score).toBe(50)
  })

  // ── Impression volume modifier ──

  it('adds +10 for impressions >= 1000', () => {
    // Use impressions=50 as the neutral baseline (no modifier)
    const base = computeConfidence({ category: 'default', impressions: 50 }).score
    const boosted = computeConfidence({ category: 'default', impressions: 1500 }).score
    expect(boosted).toBe(base + 10)
  })

  it('adds +5 for impressions >= 100', () => {
    const base = computeConfidence({ category: 'default', impressions: 50 }).score
    const boosted = computeConfidence({ category: 'default', impressions: 200 }).score
    expect(boosted).toBe(base + 5)
  })

  it('subtracts -5 for impressions < 10', () => {
    const base = computeConfidence({ category: 'default', impressions: 50 }).score
    const penalised = computeConfidence({ category: 'default', impressions: 5 }).score
    expect(penalised).toBe(base - 5)
  })

  it('no impression modifier for 10-99 range', () => {
    const base50 = computeConfidence({ category: 'default', impressions: 50 }).score
    const base70 = computeConfidence({ category: 'default', impressions: 70 }).score
    expect(base70).toBe(base50)
  })

  // ── Content audit boost ──

  it('adds +8 for hasContentAudit', () => {
    const base = computeConfidence({ category: 'default', impressions: 50 }).score
    const boosted = computeConfidence({ category: 'default', impressions: 50, hasContentAudit: true }).score
    expect(boosted).toBe(base + 8)
  })

  it('adds up to +5 from scannedPages when no content audit', () => {
    const base = computeConfidence({ category: 'default', impressions: 50 }).score
    // 3 scanned pages × 2 = 6, clamped to 5
    const boosted = computeConfidence({ category: 'default', impressions: 50, scannedPages: 3 }).score
    expect(boosted).toBe(base + 5)
    // 1 scanned page × 2 = 2
    const partial = computeConfidence({ category: 'default', impressions: 50, scannedPages: 1 }).score
    expect(partial).toBe(base + 2)
  })

  it('hasContentAudit overrides scannedPages', () => {
    const withAudit = computeConfidence({ category: 'default', impressions: 50, hasContentAudit: true, scannedPages: 5 }).score
    const withoutAudit = computeConfidence({ category: 'default', impressions: 50, hasContentAudit: false, scannedPages: 5 }).score
    expect(withAudit).toBeGreaterThan(withoutAudit)
  })

  // ── Keyword count boost ──

  it('adds +5 for keywordCount >= 10', () => {
    const base = computeConfidence({ category: 'default', impressions: 50 }).score
    const boosted = computeConfidence({ category: 'default', impressions: 50, keywordCount: 15 }).score
    expect(boosted).toBe(base + 5)
  })

  it('adds +2 for keywordCount 3-9', () => {
    const base = computeConfidence({ category: 'default', impressions: 50 }).score
    const boosted = computeConfidence({ category: 'default', impressions: 50, keywordCount: 5 }).score
    expect(boosted).toBe(base + 2)
  })

  // ── Page count penalty ──

  it('subtracts -5 for pageCount > 10', () => {
    const base = computeConfidence({ category: 'default', impressions: 50 }).score
    const penalised = computeConfidence({ category: 'default', impressions: 50, pageCount: 15 }).score
    expect(penalised).toBe(base - 5)
  })

  it('no penalty for pageCount <= 10', () => {
    const base = computeConfidence({ category: 'default', impressions: 50 }).score
    const same = computeConfidence({ category: 'default', impressions: 50, pageCount: 10 }).score
    expect(same).toBe(base)
  })

  // ── Stale data penalty ──

  it('subtracts -10 for dataAgeDays > 30', () => {
    const base = computeConfidence({ category: 'default', impressions: 50 }).score
    const penalised = computeConfidence({ category: 'default', impressions: 50, dataAgeDays: 45 }).score
    expect(penalised).toBe(base - 10)
  })

  it('subtracts -5 for dataAgeDays 15-30', () => {
    const base = computeConfidence({ category: 'default', impressions: 50 }).score
    const penalised = computeConfidence({ category: 'default', impressions: 50, dataAgeDays: 20 }).score
    expect(penalised).toBe(base - 5)
  })

  it('no staleness penalty for dataAgeDays <= 14', () => {
    const base = computeConfidence({ category: 'default', impressions: 50 }).score
    const same = computeConfidence({ category: 'default', impressions: 50, dataAgeDays: 10 }).score
    expect(same).toBe(base)
  })

  // ── Clamping ──

  it('clamps score to minimum 15', () => {
    // anomaly(35) - impressions<10(-5) - stale>30(-10) - pageCount>10(-5) = 15
    const result = computeConfidence({
      category: 'anomaly',
      impressions: 1,
      dataAgeDays: 60,
      pageCount: 20,
    })
    expect(result.score).toBe(15)
    expect(result.label).toBe('Exploratory')
  })

  it('clamps score to maximum 95', () => {
    // schema(75) + impressions>=1000(+10) + hasContentAudit(+8) + keywordCount>=10(+5) = 98 → 95
    const result = computeConfidence({
      category: 'schema',
      impressions: 5000,
      hasContentAudit: true,
      keywordCount: 20,
    })
    expect(result.score).toBe(95)
    expect(result.label).toBe('High')
  })

  // ── Label mapping ──

  it('labels >= 80 as High', () => {
    // schema(75) + impressions(+10) = 85
    const result = computeConfidence({ category: 'schema', impressions: 2000 })
    expect(result.label).toBe('High')
  })

  it('labels 60-79 as Moderate', () => {
    // page1-keywords(70) = 70
    const result = computeConfidence({ category: 'page1-keywords' })
    expect(result.label).toBe('Moderate')
  })

  it('labels 40-59 as Low', () => {
    // default(50) with neutral impressions
    const result = computeConfidence({ category: 'default', impressions: 50 })
    expect(result.label).toBe('Low')
    expect(result.score).toBe(50)
  })

  it('labels < 40 as Exploratory', () => {
    // anomaly(35) with neutral impressions
    const result = computeConfidence({ category: 'anomaly', impressions: 50 })
    expect(result.label).toBe('Exploratory')
    expect(result.score).toBe(35)
  })

  // ── Percent string format ──

  it('percent matches score', () => {
    for (const cat of ['page1-keywords', 'schema', 'anomaly', 'default']) {
      const r = computeConfidence({ category: cat })
      expect(r.percent).toBe(`${r.score}%`)
    }
  })

  // ── Combined modifiers ──

  it('applies multiple modifiers correctly', () => {
    // default(50) + impressions>=1000(+10) + hasContentAudit(+8) + keywordCount>=10(+5) - pageCount>10(-5) - dataAge>14(-5) = 63
    const result = computeConfidence({
      category: 'default',
      impressions: 2000,
      hasContentAudit: true,
      keywordCount: 15,
      pageCount: 20,
      dataAgeDays: 20,
    })
    expect(result.score).toBe(63)
    expect(result.label).toBe('Moderate')
  })
})

// ═══════════════════════════════════════════════════════════════
// computePageEffort
// ═══════════════════════════════════════════════════════════════

describe('computePageEffort', () => {
  it('returns minutes and label', () => {
    const result = computePageEffort()
    expect(result).toHaveProperty('minutes')
    expect(result).toHaveProperty('label')
    expect(typeof result.minutes).toBe('number')
    expect(typeof result.label).toBe('string')
  })

  it('returns minimum 5 minutes with no inputs', () => {
    const result = computePageEffort()
    expect(result.minutes).toBe(5)
    expect(result.label).toBe('~5 min')
  })

  // ── issueTypes mapping ──

  it('maps rewrite_title to titleRewrite baseline', () => {
    const result = computePageEffort({ issueTypes: ['rewrite_title'] })
    expect(result.minutes).toBe(EFFORT_BASELINES.titleRewrite)
  })

  it('maps add_schema to schemaAdd baseline', () => {
    const result = computePageEffort({ issueTypes: ['add_schema'] })
    expect(result.minutes).toBe(EFFORT_BASELINES.schemaAdd)
  })

  it('maps add_call_to_action to ctaAdd baseline', () => {
    const result = computePageEffort({ issueTypes: ['add_call_to_action'] })
    expect(result.minutes).toBe(EFFORT_BASELINES.ctaAdd)
  })

  it('sums multiple issue types', () => {
    const result = computePageEffort({
      issueTypes: ['rewrite_title', 'add_meta_description', 'add_schema'],
    })
    expect(result.minutes).toBe(
      EFFORT_BASELINES.titleRewrite + EFFORT_BASELINES.descriptionRewrite + EFFORT_BASELINES.schemaAdd
    )
  })

  it('unknown issue types fall back to pageReview', () => {
    const result = computePageEffort({ issueTypes: ['unknown_issue'] })
    expect(result.minutes).toBe(EFFORT_BASELINES.pageReview)
  })

  // ── Granular counts ──

  it('adds missingAltCount × imageAltFix', () => {
    const result = computePageEffort({ missingAltCount: 5 })
    expect(result.minutes).toBe(5 * EFFORT_BASELINES.imageAltFix)
  })

  it('adds wordGap at contentWriting per 100 words', () => {
    const result = computePageEffort({ wordGap: 350 })
    // ceil(350/100) = 4 × 15 = 60
    expect(result.minutes).toBe(4 * EFFORT_BASELINES.contentWriting)
  })

  it('adds linksToAdd × internalLink', () => {
    const result = computePageEffort({ linksToAdd: 3 })
    expect(result.minutes).toBe(3 * EFFORT_BASELINES.internalLink)
  })

  // ── Fallback from issueCount ──

  it('uses issueCount fallback when no specific types or counts', () => {
    const result = computePageEffort({ issueCount: 4 })
    expect(result.minutes).toBe(4 * EFFORT_BASELINES.pageReview)
  })

  it('does not use issueCount when specific types are given', () => {
    const result = computePageEffort({ issueTypes: ['rewrite_title'], issueCount: 10 })
    expect(result.minutes).toBe(EFFORT_BASELINES.titleRewrite) // not 10 × pageReview
  })

  // ── Minimum enforcement ──

  it('enforces minimum 5 minutes even with zero effort inputs', () => {
    const result = computePageEffort({ issueTypes: [], issueCount: 0 })
    expect(result.minutes).toBe(5)
  })

  // ── Label formatting ──

  it('formats <= 15 min as exact minutes', () => {
    const result = computePageEffort({ issueTypes: ['rewrite_title'] }) // 5 min
    expect(result.label).toMatch(/^~\d+ min$/)
  })

  it('formats 16-60 min rounded to nearest 5', () => {
    // 4 × pageReview(10) = 40 → ~40 min
    const result = computePageEffort({ issueCount: 4 })
    expect(result.label).toBe('~40 min')
  })

  it('formats 61-120 min as hours with decimal', () => {
    // fullOverhaul(60) + intentRewrite(30) = 90 → ~1.5 hrs
    const result = computePageEffort({ issueTypes: ['optimize_h1'], issueCount: 0, wordGap: 400 })
    // headingFix(5) + ceil(400/100)*15 = 5 + 60 = 65
    expect(result.label).toMatch(/^~\d+\.\d+ hrs$/)
  })

  it('formats > 120 min as rounded hours', () => {
    // many issues adding up to > 120
    const result = computePageEffort({
      issueTypes: ['rewrite_title', 'add_meta_description', 'add_schema', 'add_open_graph', 'add_call_to_action'],
      wordGap: 500,
      missingAltCount: 10,
      linksToAdd: 5,
    })
    // 5+5+8+5+10 + ceil(500/100)*15(=75) + 10*2(=20) + 5*3(=15) = 33+75+20+15 = 143
    expect(result.minutes).toBe(143)
    expect(result.label).toMatch(/^~\d+ hrs$/)
  })
})

// ═══════════════════════════════════════════════════════════════
// computeInsightEffort
// ═══════════════════════════════════════════════════════════════

describe('computeInsightEffort', () => {
  it('returns minutes and label', () => {
    const result = computeInsightEffort([])
    expect(result).toHaveProperty('minutes')
    expect(result).toHaveProperty('label')
  })

  it('returns 0 min for empty array', () => {
    const result = computeInsightEffort([])
    expect(result.minutes).toBe(0)
    expect(result.label).toBe('~0 min')
  })

  it('sums the minutes of all page efforts', () => {
    const result = computeInsightEffort([
      { minutes: 10 },
      { minutes: 20 },
      { minutes: 15 },
    ])
    expect(result.minutes).toBe(45)
  })

  it('handles missing minutes gracefully', () => {
    const result = computeInsightEffort([
      { minutes: 10 },
      {},
      { minutes: 5 },
    ])
    expect(result.minutes).toBe(15)
  })

  it('formats total using same rules as computePageEffort', () => {
    // 3 × 10 = 30 → ~30 min (rounded to nearest 5)
    const result = computeInsightEffort([
      { minutes: 10 },
      { minutes: 10 },
      { minutes: 10 },
    ])
    expect(result.label).toBe('~30 min')
  })

  it('formats large totals as hours', () => {
    const result = computeInsightEffort([
      { minutes: 60 },
      { minutes: 45 },
      { minutes: 50 },
    ])
    // 155 > 120 → ~3 hrs
    expect(result.minutes).toBe(155)
    expect(result.label).toMatch(/^~\d+ hrs$/)
  })
})

// ═══════════════════════════════════════════════════════════════
// buildDoneDescription
// ═══════════════════════════════════════════════════════════════

describe('buildDoneDescription', () => {
  it('returns a string', () => {
    expect(typeof buildDoneDescription()).toBe('string')
  })

  it('uses "this page" as fallback when no path', () => {
    const result = buildDoneDescription({})
    expect(result).toContain('this page')
  })

  it('interpolates the path', () => {
    const result = buildDoneDescription({ path: '/blog/seo-tips', category: 'schema' })
    expect(result).toContain('/blog/seo-tips')
  })

  // ── Category-specific outputs ──

  it('page1-keywords mentions title and description', () => {
    const result = buildDoneDescription({
      path: '/p1',
      topKeyword: 'seo tools',
      projectedClicks: 50,
      category: 'page1-keywords',
    })
    expect(result).toContain('title and description')
    expect(result).toContain('seo tools')
    expect(result).toContain('50')
    expect(result).toContain('Verify in GSC')
  })

  it('ctr-crisis uses same template as page1-keywords', () => {
    const result = buildDoneDescription({ path: '/p1', category: 'ctr-crisis' })
    expect(result).toContain('title and description')
  })

  it('schema mentions JSON-LD', () => {
    const result = buildDoneDescription({ path: '/product', category: 'schema' })
    expect(result).toContain('JSON-LD')
    expect(result).toContain('rich snippets')
  })

  it('content-depth mentions comprehensive content', () => {
    const result = buildDoneDescription({
      path: '/blog/guide',
      topKeyword: 'react hooks',
      projectedClicks: 30,
      category: 'content-depth',
    })
    expect(result).toContain('comprehensive content')
    expect(result).toContain('react hooks')
    expect(result).toContain('30')
  })

  it('internal-linking mentions link equity', () => {
    const result = buildDoneDescription({ path: '/about', category: 'internal-linking' })
    expect(result).toContain('internal link equity')
  })

  it('striking-distance mentions page 1 and position', () => {
    const result = buildDoneDescription({
      path: '/services',
      topKeyword: 'web design',
      currentPosition: 12.5,
      category: 'striking-distance',
    })
    expect(result).toContain('page 1')
    expect(result).toContain('12.5')
    expect(result).toContain('web design')
  })

  it('technical mentions URL Inspection', () => {
    const result = buildDoneDescription({ path: '/p', category: 'technical' })
    expect(result).toContain('technical SEO')
    expect(result).toContain('URL Inspection')
  })

  it('indexing mentions re-indexing timeline', () => {
    const result = buildDoneDescription({ path: '/p', category: 'indexing' })
    expect(result).toContain('indexing')
    expect(result).toContain('1–2 weeks')
  })

  it('default category returns generic optimization text', () => {
    const result = buildDoneDescription({ path: '/unknown', category: 'made-up' })
    expect(result).toContain('optimised')
    expect(result).toContain('GSC')
  })

  it('omits keyword phrase when topKeyword is missing', () => {
    const result = buildDoneDescription({ path: '/p', category: 'page1-keywords' })
    expect(result).not.toContain('for "')
  })

  it('omits click phrase when projectedClicks is 0', () => {
    const result = buildDoneDescription({ path: '/p', projectedClicks: 0, category: 'content-depth' })
    expect(result).not.toContain('additional clicks')
  })

  it('omits click phrase when projectedClicks is undefined', () => {
    const result = buildDoneDescription({ path: '/p', category: 'content-depth' })
    expect(result).not.toContain('additional clicks')
  })
})
