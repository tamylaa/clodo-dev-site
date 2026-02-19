import { describe, it, expect } from 'vitest'
import { generateTooltip } from '../../src/visualization/cockpit/utils/contextual-tooltips.mjs'

// ═══════════════════════════════════════════════════════════════════
// FIXTURES
// ═══════════════════════════════════════════════════════════════════

const healthyPK = {
  clicks: 200,
  impressions: 6000,
  ctr: 3.3,
  position: 8.5,
  clicksDelta: 5,
  impressionsDelta: 3,
  positionDelta: -1,
  page1Keywords: 15,
  page1ZeroClickCount: 3,
  nearMissCount: 10
}

const healthySiteProfile = {
  siteTier: 'growing',
  page1Keywords: 15,
  page1ZeroClickCount: 3,
  nearMissCount: 10
}

// ═══════════════════════════════════════════════════════════════════
// EDGE CASES
// ═══════════════════════════════════════════════════════════════════

describe('generateTooltip — edge cases', () => {

  it('returns empty string when pk is null', () => {
    expect(generateTooltip('clicks', null)).toBe('')
  })

  it('returns empty string for unknown metric', () => {
    expect(generateTooltip('unknown', healthyPK)).toBe('')
  })

  it('returns string for all supported metrics', () => {
    for (const metric of ['clicks', 'impressions', 'position']) {
      const result = generateTooltip(metric, healthyPK, healthySiteProfile)
      expect(typeof result).toBe('string')
      expect(result.length).toBeGreaterThan(0)
    }
  })
})

// ═══════════════════════════════════════════════════════════════════
// CLICKS TOOLTIP
// ═══════════════════════════════════════════════════════════════════

describe('generateTooltip — clicks scenarios', () => {

  it('handles zero clicks with impressions (appearance without engagement)', () => {
    const pk = { ...healthyPK, clicks: 0, impressions: 500 }
    const result = generateTooltip('clicks', pk)
    expect(result).toContain('zero clicks')
    expect(result).toContain('500')
    expect(result).toContain('top 5')
  })

  it('handles zero clicks with zero impressions', () => {
    const pk = { ...healthyPK, clicks: 0, impressions: 0 }
    const result = generateTooltip('clicks', pk)
    expect(result).toContain('No clicks yet')
    expect(result).toContain('indexed')
  })

  it('diagnoses snippet problem when low CTR with strong page-1 presence', () => {
    const pk = {
      ...healthyPK,
      clicks: 30,
      impressions: 5000,
      ctr: 0.6,
      page1Keywords: 25,
      page1ZeroClickCount: 18
    }
    const sp = { page1Keywords: 25, page1ZeroClickCount: 18 }
    const result = generateTooltip('clicks', pk, sp)
    expect(result).toContain('click rate is low')
    expect(result).toContain('page 1')
    expect(result).toContain('18')
    expect(result).toContain('snippets')
  })

  it('diagnoses position problem when low CTR without page-1 presence', () => {
    const pk = {
      ...healthyPK,
      clicks: 30,
      impressions: 5000,
      ctr: 0.6,
      page1Keywords: 3,
      page1ZeroClickCount: 1
    }
    const result = generateTooltip('clicks', pk, { page1Keywords: 3 })
    expect(result).toContain('beyond page 1')
    expect(result).toContain('authority')
  })

  it('celebrates growing clicks with growing impressions', () => {
    const pk = { ...healthyPK, clicksDelta: 25, impressionsDelta: 20 }
    const result = generateTooltip('clicks', pk)
    expect(result).toContain('growing')
    expect(result).toContain('25%')
    expect(result).toContain('Impressions also grew')
  })

  it('explains growing clicks without impression growth', () => {
    const pk = { ...healthyPK, clicksDelta: 20, impressionsDelta: -5 }
    const result = generateTooltip('clicks', pk)
    expect(result).toContain('grew 20%')
    expect(result).toContain('snippets')
  })

  it('cross-references position when clicks drop from ranking decline', () => {
    const pk = { ...healthyPK, clicksDelta: -20, positionDelta: 8 }
    const result = generateTooltip('clicks', pk)
    expect(result).toContain('dropped 20%')
    expect(result).toContain('ranking')
    expect(result).toContain('position worsened')
  })

  it('cross-references impressions when clicks drop from visibility loss', () => {
    const pk = { ...healthyPK, clicksDelta: -20, positionDelta: -1, impressionsDelta: -25 }
    const result = generateTooltip('clicks', pk)
    expect(result).toContain('dropped 20%')
    expect(result).toContain('fewer searches')
    expect(result).toContain('index')
  })

  it('provides generic click drop message when cause is ambiguous', () => {
    const pk = { ...healthyPK, clicksDelta: -15, positionDelta: 2, impressionsDelta: -5 }
    const result = generateTooltip('clicks', pk)
    expect(result).toContain('dropped 15%')
    expect(result).toContain('rankings or CTR')
  })

  it('redirects to impression bottleneck when CTR is healthy', () => {
    const pk = { ...healthyPK, ctr: 4.0, position: 7, clicksDelta: 3 }
    const result = generateTooltip('clicks', pk)
    expect(result).toContain('CTR is doing its job')
    expect(result).toContain('impression volume')
  })

  it('returns default message for unremarkable click data', () => {
    // ctr >= 2 avoids low-CTR branches; clicksDelta between -10 and 10 avoids delta branches
    const pk = { ...healthyPK, ctr: 2.2, position: 15, clicksDelta: 3, page1Keywords: 3 }
    const result = generateTooltip('clicks', pk, { page1Keywords: 3 })
    expect(result).toContain('chose your result')
  })
})

// ═══════════════════════════════════════════════════════════════════
// IMPRESSIONS TOOLTIP
// ═══════════════════════════════════════════════════════════════════

describe('generateTooltip — impressions scenarios', () => {

  it('handles zero impressions', () => {
    const pk = { ...healthyPK, impressions: 0 }
    const result = generateTooltip('impressions', pk)
    expect(result).toContain('No search appearances')
    expect(result).toContain('2–4 weeks')
  })

  it('handles very low impressions', () => {
    const pk = { ...healthyPK, impressions: 50 }
    const result = generateTooltip('impressions', pk)
    expect(result).toContain('50')
    expect(result).toContain('starting point')
  })

  it('diagnoses indexing issue when impressions drop but position holds', () => {
    const pk = { ...healthyPK, impressionsDelta: -25, positionDelta: -2 }
    const result = generateTooltip('impressions', pk)
    expect(result).toContain('dropped 25%')
    expect(result).toContain('rankings stayed stable')
    expect(result).toContain('index')
  })

  it('diagnoses algorithm change when both impressions and position worsen', () => {
    const pk = { ...healthyPK, impressionsDelta: -20, positionDelta: 8 }
    const result = generateTooltip('impressions', pk)
    expect(result).toContain('dropped 20%')
    expect(result).toContain('position also worsened')
    expect(result).toContain('algorithm')
  })

  it('identifies snippet gap when impressions grow but clicks don\'t', () => {
    const pk = { ...healthyPK, impressionsDelta: 25, clicksDelta: 2 }
    const result = generateTooltip('impressions', pk)
    expect(result).toContain('grew 25%')
    expect(result).toContain('clicks didn\'t follow')
    expect(result).toContain('snippet')
  })

  it('identifies new content discovery when impressions grow and position is flat', () => {
    const pk = { ...healthyPK, impressionsDelta: 20, clicksDelta: 15, positionDelta: -1 }
    const result = generateTooltip('impressions', pk)
    expect(result).toContain('grew 20%')
    expect(result).toContain('new content')
  })

  it('acknowledges strong impressions for nascent sites', () => {
    const pk = { ...healthyPK, impressions: 800, impressionsDelta: 5 }
    const result = generateTooltip('impressions', pk, { siteTier: 'nascent' })
    expect(result).toContain('800')
    expect(result).toContain('strong')
  })

  it('returns default message for unremarkable impression data', () => {
    const pk = { ...healthyPK, impressionsDelta: 5, clicksDelta: 5 }
    const result = generateTooltip('impressions', pk, { siteTier: 'growing' })
    expect(result).toContain('saw your site')
  })
})

// ═══════════════════════════════════════════════════════════════════
// POSITION TOOLTIP
// ═══════════════════════════════════════════════════════════════════

describe('generateTooltip — position scenarios', () => {

  it('handles zero/missing position', () => {
    const pk = { ...healthyPK, position: 0 }
    const result = generateTooltip('position', pk)
    expect(result).toContain('Average position will appear')
  })

  it('detects contradiction: position improved but impressions dropped', () => {
    const pk = { ...healthyPK, position: 8, positionDelta: -12, impressionsDelta: -15 }
    const result = generateTooltip('position', pk)
    expect(result).toContain('improved')
    expect(result).toContain('impressions dropped')
    expect(result).toContain('index')
  })

  it('identifies low CTR in top-3 position', () => {
    const pk = { ...healthyPK, position: 2.5, ctr: 1.5 }
    const result = generateTooltip('position', pk)
    expect(result).toContain('top 3')
    expect(result).toContain('CTR')
    expect(result).toContain('1.5%')
    expect(result).toContain('snippets')
  })

  it('confirms healthy top-3 performance', () => {
    const pk = { ...healthyPK, position: 2.0, ctr: 8.0 }
    const result = generateTooltip('position', pk)
    expect(result).toContain('top 3')
    expect(result).toContain('prime real estate')
    expect(result).toContain('snippets are working')
  })

  it('identifies low CTR on page 1 (position 4-10)', () => {
    const pk = { ...healthyPK, position: 7.5, ctr: 1.0 }
    const result = generateTooltip('position', pk)
    expect(result).toContain('page 1')
    expect(result).toContain('1.0%')
    expect(result).toContain('snippet quality')
  })

  it('confirms healthy page-1 with guidance to top 3', () => {
    const pk = { ...healthyPK, position: 6.0, ctr: 3.5 }
    const result = generateTooltip('position', pk)
    expect(result).toContain('page 1')
    expect(result).toContain('top 3')
  })

  it('identifies page-2 position with guidance', () => {
    const pk = { ...healthyPK, position: 15.0 }
    const result = generateTooltip('position', pk)
    expect(result).toContain('page 2')
    expect(result).toContain('page 1')
    expect(result).toContain('1%')
  })

  it('provides authority-aware guidance for nascent sites with deep positions', () => {
    const pk = { ...healthyPK, position: 35.0, ctr: 0.5 }
    const result = generateTooltip('position', pk, { siteTier: 'nascent' })
    expect(result).toContain('authority')
    expect(result).toContain('long-tail')
  })

  it('returns default deep-position message for established sites', () => {
    const pk = { ...healthyPK, position: 30.0, ctr: 0.5 }
    const result = generateTooltip('position', pk, { siteTier: 'established' })
    expect(result).toContain('beyond page 2')
    expect(result).toContain('strongest keywords')
  })
})
