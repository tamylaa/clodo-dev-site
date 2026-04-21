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

    it('forwards computed confidence fields from insight builders', () => {
      const insights = [{
        id: 'ins-conf',
        severity: 'high',
        confidence: '75%',
        confidenceScore: 75,
        confidenceLabel: 'Moderate',
        pageDetails: [{ projectedClicks: 20 }]
      }]
      const result = rankPriorities(insights, [], recStatusMap)
      expect(result[0].confidence).toBe('75%')
      expect(result[0].confidenceScore).toBe(75)
      expect(result[0].confidenceLabel).toBe('Moderate')
    })

    it('forwards whatDoneLooksLike from insight builders', () => {
      const insights = [{
        id: 'ins-done',
        severity: 'medium',
        whatDoneLooksLike: '/blog will have valid JSON-LD schema markup',
        pageDetails: []
      }]
      const result = rankPriorities(insights, [], recStatusMap)
      expect(result[0].whatDoneLooksLike).toBe('/blog will have valid JSON-LD schema markup')
    })

    it('forwards projectedOutcome from insight builders', () => {
      const insights = [{
        id: 'ins-outcome',
        severity: 'high',
        projectedOutcome: 'Estimated +30 clicks/month from improved CTR',
        pageDetails: []
      }]
      const result = rankPriorities(insights, [], recStatusMap)
      expect(result[0].projectedOutcome).toBe('Estimated +30 clicks/month from improved CTR')
    })

    it('forwards requiresConfirmation from insight builders', () => {
      const insights = [{
        id: 'ins-confirm',
        severity: 'medium',
        requiresConfirmation: true,
        pageDetails: []
      }]
      const result = rankPriorities(insights, [], recStatusMap)
      expect(result[0].requiresConfirmation).toBe(true)
    })

    it('forwards totalProjectedClicks from insight builders', () => {
      const insights = [{
        id: 'ins-clicks',
        severity: 'high',
        totalProjectedClicks: 85,
        pageDetails: [{ projectedClicks: 40 }, { projectedClicks: 45 }]
      }]
      const result = rankPriorities(insights, [], recStatusMap)
      expect(result[0].totalProjectedClicks).toBe(85)
    })

    it('prefers insight computed effortTime over re-estimated', () => {
      const insights = [{
        id: 'ins-effort',
        severity: 'medium',
        effortTime: '~25 min',
        pageDetails: [{ effortTime: '~12 min' }, { effortTime: '~13 min' }]
      }]
      const result = rankPriorities(insights, [], recStatusMap)
      expect(result[0].effortTime).toBe('~25 min')
    })

    it('falls back to estimateEffortTime when insight has no computed effortTime', () => {
      const insights = [{
        id: 'ins-no-effort',
        severity: 'low',
        pageDetails: []
      }]
      const result = rankPriorities(insights, [], recStatusMap)
      // Should get estimated default, not null
      expect(result[0].effortTime).toBeDefined()
      expect(typeof result[0].effortTime).toBe('string')
    })

    it('uses computed confidenceScore for ranking score calculation', () => {
      // Two insights with same severity/pages but different confidenceScores
      const highConf = {
        id: 'ins-high-conf',
        severity: 'medium',
        confidenceScore: 85,
        pageDetails: [{ projectedClicks: 10 }]
      }
      const lowConf = {
        id: 'ins-low-conf',
        severity: 'medium',
        confidenceScore: 25,
        pageDetails: [{ projectedClicks: 10 }]
      }
      const result = rankPriorities([highConf, lowConf], [], recStatusMap)
      const highConfItem = result.find(r => r.id === 'ins-high-conf')
      const lowConfItem = result.find(r => r.id === 'ins-low-conf')
      expect(highConfItem.score).toBeGreaterThan(lowConfItem.score)
    })

    it('infers AI rec effortTime from complexity when timeToImplement absent', () => {
      const lowRec = { id: 'ai-low', priority: 'medium', complexity: 'low', projectedImpact: { estimatedClickIncrease: 10 } }
      const highRec = { id: 'ai-high', priority: 'medium', complexity: 'high', projectedImpact: { estimatedClickIncrease: 10 } }
      const medRec = { id: 'ai-med', priority: 'medium', projectedImpact: { estimatedClickIncrease: 10 } }
      const result = rankPriorities([], [lowRec, highRec, medRec], recStatusMap)
      expect(result.find(r => r.id === 'ai-low').effortTime).toBe('15-30 min')
      expect(result.find(r => r.id === 'ai-high').effortTime).toBe('1-2 hours')
      expect(result.find(r => r.id === 'ai-med').effortTime).toBe('30-60 min')
    })

    it('uses timeToImplement when provided for AI recs', () => {
      const rec = { id: 'ai-custom', priority: 'medium', complexity: 'high', timeToImplement: '45 min', projectedImpact: { estimatedClickIncrease: 10 } }
      const result = rankPriorities([], [rec], recStatusMap)
      expect(result[0].effortTime).toBe('45 min')
    })

    it('derives fallback actions and outcome from sparse AI recommendation schema', () => {
      const rec = {
        id: 'ai-sparse',
        title: 'Improve low CTR pages',
        priority: 'medium',
        complexity: 'medium',
        explanation: 'Audit low CTR pages. Rewrite title tags to match intent. Add clearer benefit-driven descriptions.',
        projectedOutcome: 'Improve CTR on low-ranking pages',
        projectedImpact: { estimatedClickIncrease: 12 },
      }

      const result = rankPriorities([], [rec], recStatusMap)
      const ranked = result.find((r) => r.id === 'ai-sparse')

      expect(ranked).toBeDefined()
      expect(Array.isArray(ranked.actions)).toBe(true)
      expect(ranked.actions.length).toBeGreaterThan(0)
      expect(ranked.expectedOutcome).toBe('Improve CTR on low-ranking pages')
    })

    it('attaches mode metadata and capability scores to ranked items', () => {
      const rec = {
        id: 'ai-mode-meta',
        title: 'Mode telemetry test',
        priority: 'medium',
        complexity: 'low',
        projectedImpact: { estimatedClickIncrease: 20, confidence: 0.7 }
      }

      const result = rankPriorities([], [rec], new Map(), { totalImpressions: 5000, totalClicks: 250 }, {}, { mode: 'sustenance' })

      expect(result[0].operatingMode).toBe('sustenance')
      expect(result[0].modeWeightedCapabilityScore).toBeTypeOf('number')
      expect(result[0].capabilityScores).toHaveProperty('technicalReliability')
      expect(result[0].capabilityScores).toHaveProperty('semanticClarity')
      expect(result[0].capabilityScores).toHaveProperty('answerability')
      expect(result[0].capabilityScores).toHaveProperty('trustEvidence')
      expect(result[0].capabilityScores).toHaveProperty('opportunityEconomics')
    })

    it('re-ranks equal legacy scores differently across operating modes', () => {
      const techRec = {
        id: 'ai-tech',
        title: 'Fix canonical chains',
        priority: 'medium',
        complexity: 'medium',
        projectedImpact: { estimatedClickIncrease: 40, confidence: 0.7 },
        capabilityScores: {
          technicalReliability: 95,
          semanticClarity: 35,
          answerability: 25,
          trustEvidence: 70,
          opportunityEconomics: 65,
        },
      }
      const answerRec = {
        id: 'ai-answer',
        title: 'Improve answer-surface snippets',
        priority: 'medium',
        complexity: 'medium',
        projectedImpact: { estimatedClickIncrease: 40, confidence: 0.7 },
        capabilityScores: {
          technicalReliability: 25,
          semanticClarity: 70,
          answerability: 95,
          trustEvidence: 70,
          opportunityEconomics: 65,
        },
      }

      const essential = rankPriorities([], [techRec, answerRec], new Map(), { totalImpressions: 5000, totalClicks: 250 }, {}, { mode: 'essential' })
      const growth = rankPriorities([], [techRec, answerRec], new Map(), { totalImpressions: 5000, totalClicks: 250 }, {}, { mode: 'growth' })

      expect(essential[0].id).toBe('ai-tech')
      expect(growth[0].id).toBe('ai-answer')
    })

    it('applies confidence gate penalties in stricter modes', () => {
      const rec = {
        id: 'ai-low-confidence',
        title: 'Low confidence hypothesis',
        priority: 'medium',
        complexity: 'low',
        projectedImpact: { estimatedClickIncrease: 30, confidence: 0.2 },
      }

      const essential = rankPriorities([], [rec], new Map(), { totalImpressions: 5000, totalClicks: 250 }, {}, { mode: 'essential' })
      const growth = rankPriorities([], [rec], new Map(), { totalImpressions: 5000, totalClicks: 250 }, {}, { mode: 'growth' })

      expect(essential[0].modeGate.confidencePass).toBe(false)
      expect(growth[0].modeGate.confidencePass).toBe(true)
      expect(growth[0].score).toBeGreaterThan(essential[0].score)
    })
  })
})