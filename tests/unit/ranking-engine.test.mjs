import { describe, it, expect } from 'vitest'
import {
  rankPriorities,
  extractEstimatedClicks,
  calculateEaseScore,
  calculateConfidenceScore,
  assignPriorityLabelsByPercentiles
} from '../../src/visualization/cockpit/utils/ranking-engine.mjs'

/**
 * Ranking Engine — Unit Tests
 *
 * Tests the unified priority scoring system including:
 * - extractEstimatedClicks: Click estimation logic
 * - calculateEaseScore: Effort-based scoring
 * - calculateConfidenceScore: Data quality scoring
 * - assignPriorityLabelsByPercentiles: Label assignment
 * - rankPriorities: Complete ranking pipeline
 */

describe('Unified Priority Scoring System', () => {

  describe('extractEstimatedClicks', () => {
    it('uses projectedImpact.estimatedClickIncrease for AI recommendations', () => {
      const aiRec = {
        projectedImpact: { estimatedClickIncrease: 75 }
      }
      expect(extractEstimatedClicks(aiRec)).toBe(75)
    })

    it('sums projectedClicks from pageDetails for insights', () => {
      const insight = {
        pageDetails: [
          { projectedClicks: 50 },
          { projectedClicks: 30 }
        ]
      }
      expect(extractEstimatedClicks(insight)).toBe(80)
    })

    it('applies severity multiplier to insight projected clicks', () => {
      const insight = {
        severity: 'high',
        pageDetails: [
          { projectedClicks: 40 }
        ]
      }
      // 40 * 1.5 = 60
      expect(extractEstimatedClicks(insight)).toBe(60)
    })

    it('falls back to severity-based estimation when no projected clicks', () => {
      const insight = {
        severity: 'critical',
        pageDetails: []
      }
      expect(extractEstimatedClicks(insight)).toBe(50)
    })
  })

  describe('calculateEaseScore', () => {
    it('returns 10 for low effort', () => {
      expect(calculateEaseScore({ effort: 'low' })).toBe(10)
    })

    it('returns 5 for medium effort', () => {
      expect(calculateEaseScore({ effort: 'medium' })).toBe(5)
    })

    it('returns 1 for high effort', () => {
      expect(calculateEaseScore({ effort: 'high' })).toBe(1)
    })

    it('uses complexity field for AI recommendations', () => {
      expect(calculateEaseScore({ complexity: 'low' })).toBe(10)
    })

    it('defaults to 5 for unknown effort', () => {
      expect(calculateEaseScore({ effort: 'unknown' })).toBe(5)
    })
  })

  describe('calculateConfidenceScore', () => {
    it('starts with base score of 5', () => {
      expect(calculateConfidenceScore({}, 'generated')).toBe(5)
    })

    it('applies status multipliers', () => {
      expect(calculateConfidenceScore({}, 'acted')).toBe(4) // 5 * 0.8
      expect(calculateConfidenceScore({}, 'completed')).toBe(3) // 5 * 0.6
    })

    it('boosts for projected impact confidence', () => {
      const item = {
        projectedImpact: { confidence: 0.8 }
      }
      expect(calculateConfidenceScore(item, 'generated')).toBe(8) // 0.8 * 10
    })

    it('boosts for business value score', () => {
      const item = { businessValueScore: 8 }
      expect(calculateConfidenceScore(item, 'generated')).toBe(9) // 5 + (8 * 0.5)
    })

    it('boosts for evidence and page details', () => {
      const item = {
        evidence: 'test evidence',
        pageDetails: [{ url: 'test' }]
      }
      expect(calculateConfidenceScore(item, 'generated')).toBe(7) // 5 + 2
    })

    it('caps at maximum of 10', () => {
      const item = {
        projectedImpact: { confidence: 1.0 },
        businessValueScore: 10,
        evidence: 'evidence',
        pageDetails: [{ url: 'test' }]
      }
      expect(calculateConfidenceScore(item, 'generated')).toBe(10)
    })
  })

  describe('assignPriorityLabelsByPercentiles', () => {
    it('assigns critical to top 10%', () => {
      const items = [
        { score: 10, severity: 'unknown' },
        { score: 9, severity: 'unknown' },
        { score: 8, severity: 'unknown' },
        { score: 7, severity: 'unknown' },
        { score: 6, severity: 'unknown' },
        { score: 5, severity: 'unknown' },
        { score: 4, severity: 'unknown' },
        { score: 3, severity: 'unknown' },
        { score: 2, severity: 'unknown' },
        { score: 1, severity: 'unknown' }
      ]

      assignPriorityLabelsByPercentiles(items)

      expect(items[0].severity).toBe('critical') // Top 10% (position 0)
      expect(items[1].severity).toBe('high')     // Next 20% (position 1)
      expect(items[2].severity).toBe('high')     // Next 20% (position 2)
      expect(items[3].severity).toBe('medium')   // Next 30% (position 3)
      expect(items[5].severity).toBe('medium')   // Next 30% (position 5)
      expect(items[6].severity).toBe('low')      // Bottom 40% (position 6)
    })

    it('handles small item counts', () => {
      const items = [
        { score: 3, severity: 'unknown' },
        { score: 2, severity: 'unknown' },
        { score: 1, severity: 'unknown' }
      ]

      assignPriorityLabelsByPercentiles(items)

      // ceil(3 * 0.1) = 1 critical, ceil(3 * 0.2) = 1 high, ceil(3 * 0.3) = 1 medium
      expect(items[0].severity).toBe('critical')
      expect(items[1].severity).toBe('high')
      expect(items[2].severity).toBe('medium')
    })
  })

  describe('rankPriorities (unified scoring)', () => {
    const recStatusMap = new Map()

    it('ranks items by unified scoring formula', () => {
      const insights = [
        {
          id: 'ins-1',
          severity: 'high',
          pageDetails: [{ projectedClicks: 50 }]
        },
        {
          id: 'ins-2',
          severity: 'medium',
          pageDetails: [{ projectedClicks: 20 }]
        }
      ]

      const aiRecs = [
        {
          id: 'ai-1',
          priority: 'high',
          complexity: 'low',
          projectedImpact: { estimatedClickIncrease: 30 }
        }
      ]

      // Pass siteMetrics so impactCeiling doesn't clamp estimated clicks
      const result = rankPriorities(insights, aiRecs, recStatusMap, { totalImpressions: 1000, totalClicks: 100 })

      // impactCeiling = max(10, 1000*0.3, 100*3) = 300 — no clamping
      // ins-1: estimatedClicks=75 (50*1.5 high sev), easeScore=5, confidenceScore=7 (5+2 pageDetails)
      // score = (75*0.4) + (5*0.35) + (7*0.25) = 30 + 1.75 + 1.75 = 33.5
      // ai-1: estimatedClicks=30 (projectedImpact), easeScore=10 (low), confidenceScore=5
      // score = (30*0.4) + (10*0.35) + (5*0.25) = 12 + 3.5 + 1.25 = 16.75
      // ins-2: estimatedClicks=20 (20*1.0 med sev), easeScore=5, confidenceScore=7 (5+2 pageDetails)
      // score = (20*0.4) + (5*0.35) + (7*0.25) = 8 + 1.75 + 1.75 = 11.5

      expect(result[0].id).toBe('ins-1') // Highest score
      expect(result[1].id).toBe('ai-1')  // Medium score
      expect(result[2].id).toBe('ins-2') // Lowest score
    })

    it('assigns percentile-based severity labels', () => {
      const insights = [
        { id: 'ins-1', severity: 'high', pageDetails: [{ projectedClicks: 100 }] },
        { id: 'ins-2', severity: 'medium', pageDetails: [{ projectedClicks: 50 }] },
        { id: 'ins-3', severity: 'low', pageDetails: [{ projectedClicks: 10 }] }
      ]

      const result = rankPriorities(insights, [], recStatusMap)

      // With 3 items: positions 0=critical, 1=high, 2=medium
      expect(result[0].severity).toBe('critical')
      expect(result[1].severity).toBe('high')
      expect(result[2].severity).toBe('medium')
    })

    it('excludes completed and dismissed items', () => {
      const insights = [
        { id: 'ins-1', severity: 'high', pageDetails: [] }
      ]

      recStatusMap.set('ins-1', { status: 'completed' })

      const result = rankPriorities(insights, [], recStatusMap)

      expect(result).toHaveLength(0)
    })
  })
})