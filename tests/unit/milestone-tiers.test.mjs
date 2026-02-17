import { describe, it, expect } from 'vitest'
import {
  SITE_TIERS,
  MILESTONE_TABLE,
  assignTier,
  getNextMilestone,
  computeWeeklyAggregates,
  renderSparklineSVG,
} from '../../src/visualization/cockpit/utils/milestone-tiers.mjs'

// ═══════════════════════════════════════════════════════════════
// assignTier
// ═══════════════════════════════════════════════════════════════

describe('assignTier', () => {
  it('assigns "nascent" for 0 impressions', () => {
    expect(assignTier(0)).toBe('nascent')
  })

  it('assigns "nascent" for 99 impressions (below emerging threshold)', () => {
    expect(assignTier(99)).toBe('nascent')
  })

  it('assigns "emerging" at exactly 100 impressions', () => {
    expect(assignTier(100)).toBe('emerging')
  })

  it('assigns "growing" at 500 impressions', () => {
    expect(assignTier(500)).toBe('growing')
  })

  it('assigns "established" at 2000 impressions', () => {
    expect(assignTier(2000)).toBe('established')
  })

  it('assigns "authority" at 10000 impressions', () => {
    expect(assignTier(10000)).toBe('authority')
  })

  it('assigns "authority" for very large values', () => {
    expect(assignTier(1_000_000)).toBe('authority')
  })

  it('defaults to "nascent" when called with no argument', () => {
    expect(assignTier()).toBe('nascent')
  })

  it('defaults to "nascent" for negative values', () => {
    expect(assignTier(-50)).toBe('nascent')
  })
})

// ═══════════════════════════════════════════════════════════════
// getNextMilestone
// ═══════════════════════════════════════════════════════════════

describe('getNextMilestone', () => {
  describe('normal metrics (higher is better)', () => {
    it('returns the first threshold above current value for clicks', () => {
      const m = getNextMilestone('clicks', 3, 'nascent')
      expect(m).toEqual({ value: 5, label: '5 clicks this week' })
    })

    it('returns the first threshold above current value for impressions', () => {
      const m = getNextMilestone('impressions', 60, 'nascent')
      expect(m).toEqual({ value: 100, label: '100 impressions this week' })
    })

    it('returns null when all milestones are achieved', () => {
      const m = getNextMilestone('clicks', 100, 'nascent')
      expect(m).toBeNull()
    })

    it('returns the exact threshold when value equals a lower threshold', () => {
      // At exactly 5 clicks, next should be 10
      const m = getNextMilestone('clicks', 5, 'nascent')
      expect(m).toEqual({ value: 10, label: '10 clicks this week' })
    })

    it('returns the first threshold for 0 value', () => {
      const m = getNextMilestone('clicks', 0, 'nascent')
      expect(m).toEqual({ value: 1, label: '1 click this week' })
    })
  })

  describe('position (lower is better)', () => {
    it('returns the first threshold below current value', () => {
      const m = getNextMilestone('position', 25, 'nascent')
      expect(m).toEqual({ value: 20, label: 'Average position under 20' })
    })

    it('returns null when position is already at or below all thresholds', () => {
      const m = getNextMilestone('position', 5, 'nascent')
      expect(m).toBeNull()
    })

    it('returns the highest threshold for very high positions', () => {
      const m = getNextMilestone('position', 50, 'nascent')
      expect(m).toEqual({ value: 30, label: 'Average position under 30' })
    })
  })

  describe('edge cases', () => {
    it('returns null for unknown metric', () => {
      expect(getNextMilestone('unknown', 10, 'nascent')).toBeNull()
    })

    it('returns null for unknown tier', () => {
      expect(getNextMilestone('clicks', 10, 'unknown')).toBeNull()
    })

    it('works for CTR metric', () => {
      const m = getNextMilestone('ctr', 0.3, 'nascent')
      expect(m).toEqual({ value: 0.5, label: '0.5% click-through rate' })
    })

    it('works for potential metric', () => {
      const m = getNextMilestone('potential', 3, 'nascent')
      expect(m).toEqual({ value: 5, label: '+5 potential visitors' })
    })
  })
})

// ═══════════════════════════════════════════════════════════════
// computeWeeklyAggregates
// ═══════════════════════════════════════════════════════════════

describe('computeWeeklyAggregates', () => {
  // Helper: generate daily data starting from a Monday
  function makeDays(startDate, count, clicksPerDay = 5, impressionsPerDay = 100) {
    const days = []
    const start = new Date(startDate + 'T00:00:00Z')
    for (let i = 0; i < count; i++) {
      const d = new Date(start.getTime() + i * 86400000)
      days.push({
        date: d.toISOString().split('T')[0],
        clicks: clicksPerDay,
        impressions: impressionsPerDay,
        ctr: clicksPerDay / impressionsPerDay,
        position: 12.5,
      })
    }
    return days
  }

  it('returns empty array for null input', () => {
    expect(computeWeeklyAggregates(null)).toEqual([])
  })

  it('returns empty array for no data flag', () => {
    expect(computeWeeklyAggregates({ hasData: false, days: [] })).toEqual([])
  })

  it('returns empty array for empty days', () => {
    expect(computeWeeklyAggregates({ hasData: true, days: [] })).toEqual([])
  })

  it('filters out weeks with fewer than 3 days', () => {
    // 2 days in one week — should be filtered
    const trend = {
      hasData: true,
      days: makeDays('2024-01-01', 2), // Mon + Tue
    }
    expect(computeWeeklyAggregates(trend)).toEqual([])
  })

  it('includes weeks with 3+ days', () => {
    // 5 days in one week
    const trend = {
      hasData: true,
      days: makeDays('2024-01-01', 5, 10, 200), // Mon-Fri
    }
    const weeks = computeWeeklyAggregates(trend)
    expect(weeks).toHaveLength(1)
    expect(weeks[0].clicks).toBe(50) // 5 * 10
    expect(weeks[0].impressions).toBe(1000) // 5 * 200
    expect(weeks[0].ctr).toBeCloseTo(5.0) // 50/1000 * 100
    expect(weeks[0].position).toBeCloseTo(12.5)
  })

  it('groups into multiple weeks correctly', () => {
    // 14 days = 2 full weeks
    const trend = {
      hasData: true,
      days: makeDays('2024-01-01', 14, 5, 50),
    }
    const weeks = computeWeeklyAggregates(trend)
    expect(weeks).toHaveLength(2)
    expect(weeks[0].clicks).toBe(35)  // 7 * 5
    expect(weeks[1].clicks).toBe(35)
  })

  it('limits to maxWeeks', () => {
    // 56 days = 8 weeks, limit to 4
    const trend = {
      hasData: true,
      days: makeDays('2024-01-01', 56, 3, 30),
    }
    const weeks = computeWeeklyAggregates(trend, 4)
    expect(weeks).toHaveLength(4)
    // Should be the most recent 4 weeks
    expect(weeks[3].weekStart).toBe('2024-02-19') // Last Monday
  })

  it('handles position being null', () => {
    const trend = {
      hasData: true,
      days: makeDays('2024-01-01', 7).map(d => ({ ...d, position: undefined })),
    }
    const weeks = computeWeeklyAggregates(trend)
    expect(weeks[0].position).toBeNull()
  })

  it('returns weeks in chronological order', () => {
    const trend = {
      hasData: true,
      days: makeDays('2024-01-01', 28, 5, 100),
    }
    const weeks = computeWeeklyAggregates(trend)
    for (let i = 1; i < weeks.length; i++) {
      expect(weeks[i].weekStart > weeks[i - 1].weekStart).toBe(true)
    }
  })
})

// ═══════════════════════════════════════════════════════════════
// renderSparklineSVG
// ═══════════════════════════════════════════════════════════════

describe('renderSparklineSVG', () => {
  it('returns empty string for null values', () => {
    expect(renderSparklineSVG(null)).toBe('')
  })

  it('returns empty string for fewer than 2 values', () => {
    expect(renderSparklineSVG([10])).toBe('')
  })

  it('returns valid SVG for 2+ values', () => {
    const svg = renderSparklineSVG([10, 20, 30])
    expect(svg).toContain('<svg')
    expect(svg).toContain('</svg>')
    expect(svg).toContain('<rect')
    expect(svg).toContain('aria-hidden="true"')
  })

  it('produces one rect per value', () => {
    const svg = renderSparklineSVG([5, 10, 15, 20])
    const rectCount = (svg.match(/<rect/g) || []).length
    expect(rectCount).toBe(4)
  })

  it('highlights the last bar differently', () => {
    const svg = renderSparklineSVG([5, 10, 15], {
      color: 'blue',
      highlightColor: 'red',
    })
    // The last bar should have opacity="1" and fill="red"
    expect(svg).toContain('fill="red"')
    expect(svg).toContain('fill="blue"')
  })

  it('handles all equal values without NaN', () => {
    const svg = renderSparklineSVG([10, 10, 10])
    expect(svg).not.toContain('NaN')
    expect(svg).toContain('<rect')
  })

  it('respects lowerBetter option', () => {
    // With lowerBetter, smaller values should produce taller bars
    const normalSvg = renderSparklineSVG([10, 5], { lowerBetter: false })
    const invertedSvg = renderSparklineSVG([10, 5], { lowerBetter: true })
    // Both should be valid SVGs but with different bar heights
    expect(normalSvg).toContain('<svg')
    expect(invertedSvg).toContain('<svg')
    expect(normalSvg).not.toBe(invertedSvg)
  })
})

// ═══════════════════════════════════════════════════════════════
// CONFIGURATION INTEGRITY
// ═══════════════════════════════════════════════════════════════

describe('configuration integrity', () => {
  it('SITE_TIERS are sorted by minImpressions ascending', () => {
    for (let i = 1; i < SITE_TIERS.length; i++) {
      expect(SITE_TIERS[i].minImpressions).toBeGreaterThan(SITE_TIERS[i - 1].minImpressions)
    }
  })

  it('every tier has unique IDs', () => {
    const ids = SITE_TIERS.map(t => t.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('MILESTONE_TABLE has entries for all tier IDs for every metric', () => {
    const tierIds = SITE_TIERS.map(t => t.id)
    for (const [metric, tiers] of Object.entries(MILESTONE_TABLE)) {
      for (const tierId of tierIds) {
        expect(tiers[tierId]).toBeDefined()
        expect(tiers[tierId].length).toBeGreaterThan(0)
        // Each entry has value and label
        for (const entry of tiers[tierId]) {
          expect(typeof entry.value).toBe('number')
          expect(typeof entry.label).toBe('string')
        }
      }
    }
  })

  it('normal metric thresholds are sorted ascending', () => {
    const normalMetrics = ['clicks', 'impressions', 'ctr', 'potential']
    for (const metric of normalMetrics) {
      for (const [tier, thresholds] of Object.entries(MILESTONE_TABLE[metric])) {
        for (let i = 1; i < thresholds.length; i++) {
          expect(thresholds[i].value).toBeGreaterThan(thresholds[i - 1].value)
        }
      }
    }
  })

  it('position thresholds are sorted descending (lower is better)', () => {
    for (const [tier, thresholds] of Object.entries(MILESTONE_TABLE.position)) {
      for (let i = 1; i < thresholds.length; i++) {
        expect(thresholds[i].value).toBeLessThan(thresholds[i - 1].value)
      }
    }
  })
})
