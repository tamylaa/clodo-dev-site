import { describe, it, expect } from 'vitest'
import {
  composeBusinessContext,
  composeMetricBusinessContext,
} from '../../src/visualization/cockpit/utils/business-context.mjs'

// ═══════════════════════════════════════════════════════════════════
// FIXTURES
// ═══════════════════════════════════════════════════════════════════

const baseKPIs = {
  clicks: 150,
  impressions: 5000,
  ctr: 3.0,
  position: 12.5,
  potential: 200,
  clicksDelta: -15,
  impressionsDelta: -28,
  positionDelta: -8,
  page1ZeroClickCount: 25,
  page1Keywords: 50,
  nearMissCount: 30,
}

const emptyKPIs = {
  clicks: 0,
  impressions: 0,
  ctr: 0,
  position: 0,
  potential: 0,
}

const lowTrafficKPIs = {
  clicks: 3,
  impressions: 80,
  ctr: 3.75,
  position: 15.2,
  potential: 10,
  clicksDelta: 5,
}

const growthKPIs = {
  clicks: 200,
  impressions: 6000,
  ctr: 3.3,
  position: 11.2,
  potential: 30,
  clicksDelta: 25,
  impressionsDelta: 18,
}

const businessProfile = {
  conversionRate: 0.04,
  revenuePerConversion: 200,
  businessModel: 'saas',
}

// ═══════════════════════════════════════════════════════════════════
// composeBusinessContext — Lightweight (no business profile)
// ═══════════════════════════════════════════════════════════════════

describe('composeBusinessContext — lightweight', () => {
  it('returns empty string when no pk provided', () => {
    expect(composeBusinessContext({})).toBe('')
  })

  it('returns empty string when called with no arguments', () => {
    expect(composeBusinessContext()).toBe('')
  })

  it('returns untapped potential sentence when potential > 50', () => {
    const result = composeBusinessContext({ pk: baseKPIs })
    expect(result).toContain('200')
    expect(result).toContain('more people')
    expect(result).toContain('per month')
  })

  it('calculates monthly gain correctly (potential × 4)', () => {
    const result = composeBusinessContext({ pk: { ...baseKPIs, potential: 100 } })
    expect(result).toContain('400')
  })

  it('returns CTR gap sentence when page1 zero-click is high', () => {
    // Low potential so it falls through to CTR gap check
    const pk = {
      ...baseKPIs,
      potential: 20,
      page1ZeroClickCount: 30,
      page1Keywords: 50, // 60% zero-click > 40% threshold
    }
    const result = composeBusinessContext({ pk })
    expect(result).toContain('zero-click')
    expect(result).toContain('visitors per week')
  })

  it('returns click growth sentence when significant positive delta', () => {
    const pk = {
      ...baseKPIs,
      potential: 20,
      page1ZeroClickCount: 5,
      page1Keywords: 50,
      clicksDelta: 25,
    }
    const result = composeBusinessContext({ pk })
    expect(result).toContain('more people found your site')
  })

  it('returns click decline sentence when significant negative delta', () => {
    const pk = {
      ...baseKPIs,
      potential: 20,
      page1ZeroClickCount: 5,
      page1Keywords: 50,
      clicksDelta: -20,
    }
    const result = composeBusinessContext({ pk })
    expect(result).toContain('fewer people found your site')
  })

  it('returns empty string when no conditions met', () => {
    const pk = {
      clicks: 10,
      impressions: 100,
      ctr: 10,
      position: 5,
      potential: 5,
      clicksDelta: 2,
      page1ZeroClickCount: 2,
      page1Keywords: 50,
    }
    const result = composeBusinessContext({ pk })
    expect(result).toBe('')
  })

  it('returns empty string for empty KPIs', () => {
    const result = composeBusinessContext({ pk: emptyKPIs })
    expect(result).toBe('')
  })
})

// ═══════════════════════════════════════════════════════════════════
// composeBusinessContext — Enhanced (with business profile)
// ═══════════════════════════════════════════════════════════════════

describe('composeBusinessContext — enhanced', () => {
  it('returns potential-based lead/revenue sentence when potential > 50', () => {
    const result = composeBusinessContext({
      pk: baseKPIs,
      businessProfile,
    })
    expect(result).toContain('lead')
    expect(result).toContain('/month')
    expect(result).toContain('$')
  })

  it('uses correct conversion noun for ecommerce', () => {
    const result = composeBusinessContext({
      pk: baseKPIs,
      businessProfile: { ...businessProfile, businessModel: 'ecommerce' },
    })
    expect(result).toContain('sale')
  })

  it('returns traffic-based sentence when potential is low but clicks are decent', () => {
    const result = composeBusinessContext({
      pk: { ...baseKPIs, potential: 20 },
      businessProfile,
    })
    // Should use clicks to estimate leads
    expect(result).toContain('lead')
  })

  it('computes leads correctly with 4% conversion rate', () => {
    // 150 clicks × 0.04 = 6 leads
    const result = composeBusinessContext({
      pk: { ...baseKPIs, potential: 20 },
      businessProfile,
    })
    expect(result).toContain('6')
  })

  it('frames path-to-first-lead for very low traffic with conversion rate', () => {
    // clicks <= 5, so the enhanced path falls through to empty
    // Need clicks > 5 but rounds to 0 leads for the path-to-first-lead branch
    const result = composeBusinessContext({
      pk: { clicks: 10, impressions: 200, potential: 5, ctr: 5 },
      businessProfile: { conversionRate: 0.02, businessModel: 'saas' },
    })
    // 1/0.02 = 50 clicks needed; at 10 clicks, "40 more to go"
    expect(result).toContain('50')
    expect(result).toContain('more to go')
  })

  it('ignores business profile with zero conversion rate', () => {
    const result = composeBusinessContext({
      pk: baseKPIs,
      businessProfile: { conversionRate: 0 },
    })
    // Should fall through to lightweight
    expect(result).toContain('more people')
    expect(result).not.toContain('lead')
  })
})

// ═══════════════════════════════════════════════════════════════════
// composeMetricBusinessContext
// ═══════════════════════════════════════════════════════════════════

describe('composeMetricBusinessContext', () => {
  it('returns empty for null pk', () => {
    expect(composeMetricBusinessContext('clicks', null)).toBe('')
  })

  describe('clicks metric', () => {
    it('returns visitor framing without business profile', () => {
      const result = composeMetricBusinessContext('clicks', baseKPIs)
      expect(result).toContain('150')
      expect(result).toContain('chose your site')
    })

    it('returns lead estimate with business profile', () => {
      const result = composeMetricBusinessContext('clicks', baseKPIs, businessProfile)
      expect(result).toContain('lead')
      expect(result).toContain('4.0%')
    })

    it('returns empty for zero clicks', () => {
      expect(composeMetricBusinessContext('clicks', { clicks: 0 })).toBe('')
    })

    it('includes revenue when profile has revenuePerConversion', () => {
      const result = composeMetricBusinessContext('clicks', baseKPIs, businessProfile)
      expect(result).toContain('$')
    })
  })

  describe('impressions metric', () => {
    it('translates impressions to expected clicks via CTR', () => {
      const result = composeMetricBusinessContext('impressions', baseKPIs)
      expect(result).toContain('3.0%')
      expect(result).toContain('visitor')
    })

    it('returns empty for zero impressions', () => {
      expect(composeMetricBusinessContext('impressions', { impressions: 0 })).toBe('')
    })

    it('returns empty for zero CTR', () => {
      expect(composeMetricBusinessContext('impressions', { impressions: 1000, ctr: 0 })).toBe('')
    })
  })

  describe('potential metric', () => {
    it('returns visitor framing without profile', () => {
      const result = composeMetricBusinessContext('potential', baseKPIs)
      expect(result).toContain('200')
      expect(result).toContain('discover your site')
    })

    it('returns lead/revenue framing with profile', () => {
      const result = composeMetricBusinessContext('potential', baseKPIs, businessProfile)
      expect(result).toContain('lead')
      expect(result).toContain('/month')
    })

    it('returns empty for zero potential', () => {
      expect(composeMetricBusinessContext('potential', { potential: 0 })).toBe('')
    })
  })

  describe('position metric', () => {
    it('returns empty — position has no direct business translation', () => {
      expect(composeMetricBusinessContext('position', baseKPIs)).toBe('')
    })
  })

  describe('unknown metric', () => {
    it('returns empty for unknown metric', () => {
      expect(composeMetricBusinessContext('bogus', baseKPIs)).toBe('')
    })
  })
})

// ═══════════════════════════════════════════════════════════════════
// Integration: composeFullNarrative includes business context
// ═══════════════════════════════════════════════════════════════════

describe('narrative-templates integration', () => {
  it('composeFullNarrative appends business context when available', async () => {
    const { composeFullNarrative } = await import(
      '../../src/visualization/cockpit/components/narrative-templates.mjs'
    )
    const ctx = {
      pk: baseKPIs,
      diagnosis: {
        headlineText: 'Clicks dropping',
        diagnosisText: 'Click-through rate decline',
        severity: 'needs_attention',
        confidence: 'high',
        primaryMetric: 'clicks',
        direction: 'declining',
      },
      timeContext: { label: 'Last 7 days', days: 7 },
    }
    const html = composeFullNarrative(ctx)
    // Should contain some narrative text
    expect(html).toContain('lede-narrative')
    // The business context sentence should be appended (potential > 50)
    expect(html).toContain('more people')
  })
})
