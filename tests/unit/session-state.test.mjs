import { describe, it, expect } from 'vitest'
import { buildSessionState } from '../../src/visualization/cockpit/utils/session-state.mjs'

// ═══════════════════════════════════════════════════════════════════
// FIXTURES
// ═══════════════════════════════════════════════════════════════════

const now = new Date()

function daysAgo(n) {
  return new Date(now.getTime() - n * 24 * 60 * 60 * 1000).toISOString()
}

const basePeriodKPIs = {
  clicks: 150,
  impressions: 5000,
  ctr: 3.0,
  position: 12.5
}

const baseRecommendationBatches = [
  {
    recommendations: [
      { id: 'task-snippet-1', category: 'snippet_optimization' },
      { id: 'task-content-1', category: 'content_optimization' },
      { id: 'task-index-1', category: 'indexing' },
      { id: 'task-technical-1', category: 'technical_seo' },
      { id: 'task-backlink-1', category: 'backlinks' }
    ]
  }
]

// ═══════════════════════════════════════════════════════════════════
// NEW USER (no completions)
// ═══════════════════════════════════════════════════════════════════

describe('buildSessionState — new users', () => {

  it('returns non-returning state when no arguments given', () => {
    const state = buildSessionState()
    expect(state.isReturning).toBe(false)
    expect(state.completedTasks).toEqual([])
    expect(state.observationWindowActive).toBe(false)
    expect(state.totalCompleted).toBe(0)
    expect(state.timeframeLabel).toBe('')
  })

  it('returns non-returning when weeklyMissionState has no completions', () => {
    const state = buildSessionState({
      weeklyMissionState: { completed: [], completionRecords: [] },
      periodKPIs: basePeriodKPIs,
      recommendationBatches: baseRecommendationBatches
    })
    expect(state.isReturning).toBe(false)
    expect(state.totalCompleted).toBe(0)
  })

  it('returns non-returning when weeklyMissionState is null', () => {
    const state = buildSessionState({
      weeklyMissionState: null,
      periodKPIs: basePeriodKPIs
    })
    expect(state.isReturning).toBe(false)
  })
})

// ═══════════════════════════════════════════════════════════════════
// RETURNING USER WITH RECORDS
// ═══════════════════════════════════════════════════════════════════

describe('buildSessionState — returning users with completion records', () => {

  it('marks user as returning when completion records exist', () => {
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['task-snippet-1'],
        completionRecords: [{
          taskId: 'task-snippet-1',
          completedAt: daysAgo(3),
          impactedMetrics: ['ctr'],
          metricValuesAtCompletion: { ctr: 2.5, clicks: 100 },
          estimatedImpact: 'medium'
        }]
      },
      periodKPIs: basePeriodKPIs,
      recommendationBatches: baseRecommendationBatches
    })
    expect(state.isReturning).toBe(true)
    expect(state.totalCompleted).toBe(1)
    expect(state.completedTasks).toHaveLength(1)
  })

  it('computes daysSince from completedAt', () => {
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['task-snippet-1'],
        completionRecords: [{
          taskId: 'task-snippet-1',
          completedAt: daysAgo(5),
          impactedMetrics: ['ctr']
        }]
      },
      periodKPIs: basePeriodKPIs,
      recommendationBatches: baseRecommendationBatches
    })
    expect(state.completedTasks[0].daysSince).toBe(5)
  })

  it('uses correct observation window for snippet_optimization (7 days)', () => {
    // 3 days ago → within 7-day window
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['task-snippet-1'],
        completionRecords: [{
          taskId: 'task-snippet-1',
          completedAt: daysAgo(3),
          impactedMetrics: ['ctr']
        }]
      },
      periodKPIs: basePeriodKPIs,
      recommendationBatches: baseRecommendationBatches
    })
    expect(state.completedTasks[0].isPastWindow).toBe(false)
    expect(state.completedTasks[0].observationWindowDays).toBe(7)
    expect(state.observationWindowActive).toBe(true)
  })

  it('uses correct observation window for content_optimization (14 days)', () => {
    // 10 days ago → within 14-day window
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['task-content-1'],
        completionRecords: [{
          taskId: 'task-content-1',
          completedAt: daysAgo(10),
          impactedMetrics: ['impressions']
        }]
      },
      periodKPIs: basePeriodKPIs,
      recommendationBatches: baseRecommendationBatches
    })
    expect(state.completedTasks[0].isPastWindow).toBe(false)
    expect(state.completedTasks[0].observationWindowDays).toBe(14)
  })

  it('uses correct observation window for indexing (3 days)', () => {
    // 5 days ago → past 3-day window
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['task-index-1'],
        completionRecords: [{
          taskId: 'task-index-1',
          completedAt: daysAgo(5),
          impactedMetrics: ['impressions']
        }]
      },
      periodKPIs: basePeriodKPIs,
      recommendationBatches: baseRecommendationBatches
    })
    expect(state.completedTasks[0].isPastWindow).toBe(true)
    expect(state.completedTasks[0].observationWindowDays).toBe(3)
  })

  it('marks isPastWindow true when daysSince >= windowDays', () => {
    // 7 days ago for snippet_optimization (7d window) → isPastWindow true
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['task-snippet-1'],
        completionRecords: [{
          taskId: 'task-snippet-1',
          completedAt: daysAgo(7),
          impactedMetrics: ['ctr']
        }]
      },
      periodKPIs: basePeriodKPIs,
      recommendationBatches: baseRecommendationBatches
    })
    expect(state.completedTasks[0].isPastWindow).toBe(true)
  })
})

// ═══════════════════════════════════════════════════════════════════
// IMPACT DELTA COMPUTATION
// ═══════════════════════════════════════════════════════════════════

describe('buildSessionState — impact delta computation', () => {

  it('computes positive impact for CTR increase past observation window', () => {
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['task-snippet-1'],
        completionRecords: [{
          taskId: 'task-snippet-1',
          completedAt: daysAgo(10),
          impactedMetrics: ['ctr'],
          metricValuesAtCompletion: { ctr: 2.0, clicks: 100, impressions: 4000 }
        }]
      },
      periodKPIs: { ...basePeriodKPIs, ctr: 3.5 },
      recommendationBatches: baseRecommendationBatches
    })
    const impact = state.completedTasks[0].impact
    expect(impact).not.toBeNull()
    expect(impact.metric).toBe('ctr')
    expect(impact.fromValue).toBe(2.0)
    expect(impact.toValue).toBe(3.5)
    expect(impact.direction).toBe('positive')
    expect(impact.delta).toBe(1.5)
  })

  it('computes positive impact for click increase', () => {
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['task-snippet-1'],
        completionRecords: [{
          taskId: 'task-snippet-1',
          completedAt: daysAgo(10),
          impactedMetrics: ['clicks'],
          metricValuesAtCompletion: { clicks: 80 }
        }]
      },
      periodKPIs: { ...basePeriodKPIs, clicks: 150 },
      recommendationBatches: baseRecommendationBatches
    })
    const impact = state.completedTasks[0].impact
    expect(impact).not.toBeNull()
    expect(impact.metric).toBe('clicks')
    expect(impact.additionalVisitors).toBe(70)
  })

  it('computes positive impact for position improvement (lower = better)', () => {
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['task-content-1'],
        completionRecords: [{
          taskId: 'task-content-1',
          completedAt: daysAgo(20),
          impactedMetrics: ['position'],
          metricValuesAtCompletion: { position: 18.0 }
        }]
      },
      periodKPIs: { ...basePeriodKPIs, position: 12.5 },
      recommendationBatches: baseRecommendationBatches
    })
    const impact = state.completedTasks[0].impact
    expect(impact).not.toBeNull()
    expect(impact.metric).toBe('position')
    expect(impact.direction).toBe('positive')
    expect(impact.delta).toBeLessThan(0) // lower position = improvement
  })

  it('returns null impact when metric worsened (not positive)', () => {
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['task-snippet-1'],
        completionRecords: [{
          taskId: 'task-snippet-1',
          completedAt: daysAgo(10),
          impactedMetrics: ['ctr'],
          metricValuesAtCompletion: { ctr: 4.0 }
        }]
      },
      periodKPIs: { ...basePeriodKPIs, ctr: 2.5 },
      recommendationBatches: baseRecommendationBatches
    })
    const impact = state.completedTasks[0].impact
    // CTR dropped from 4.0 to 2.5 → not positive
    expect(impact).toBeNull()
  })

  it('returns null impact when within observation window', () => {
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['task-snippet-1'],
        completionRecords: [{
          taskId: 'task-snippet-1',
          completedAt: daysAgo(2), // Within 7-day snippet window
          impactedMetrics: ['ctr'],
          metricValuesAtCompletion: { ctr: 2.0 }
        }]
      },
      periodKPIs: { ...basePeriodKPIs, ctr: 4.0 },
      recommendationBatches: baseRecommendationBatches
    })
    const impact = state.completedTasks[0].impact
    expect(impact).toBeNull() // Within window, so no impact computed
  })

  it('returns null impact when metricValuesAtCompletion is missing', () => {
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['task-snippet-1'],
        completionRecords: [{
          taskId: 'task-snippet-1',
          completedAt: daysAgo(10),
          impactedMetrics: ['ctr']
          // no metricValuesAtCompletion
        }]
      },
      periodKPIs: basePeriodKPIs,
      recommendationBatches: baseRecommendationBatches
    })
    const impact = state.completedTasks[0].impact
    expect(impact).toBeNull()
  })

  it('selects best impact metric among multiple impacted metrics', () => {
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['task-snippet-1'],
        completionRecords: [{
          taskId: 'task-snippet-1',
          completedAt: daysAgo(10),
          impactedMetrics: ['ctr', 'clicks'],
          metricValuesAtCompletion: { ctr: 2.5, clicks: 80 }
        }]
      },
      periodKPIs: { ...basePeriodKPIs, ctr: 3.0, clicks: 150 },
      recommendationBatches: baseRecommendationBatches
    })
    const impact = state.completedTasks[0].impact
    expect(impact).not.toBeNull()
    // clicks delta = 70, ctr delta = 0.5 → clicks has higher magnitude
    expect(impact.metric).toBe('clicks')
  })
})

// ═══════════════════════════════════════════════════════════════════
// BARE COMPLETED IDS (legacy format)
// ═══════════════════════════════════════════════════════════════════

describe('buildSessionState — bare completedIds without records', () => {

  it('creates minimal entries for completedIds not in records', () => {
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['task-old-1', 'task-old-2'],
        completionRecords: []
      },
      periodKPIs: basePeriodKPIs,
      recommendationBatches: []
    })
    expect(state.isReturning).toBe(true)
    expect(state.totalCompleted).toBe(2)
    expect(state.completedTasks[0].daysSince).toBeNull()
    expect(state.completedTasks[0].impact).toBeNull()
    expect(state.completedTasks[0].isPastWindow).toBe(false)
  })

  it('does not duplicate when completedId already has a record', () => {
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['task-snippet-1'],
        completionRecords: [{
          taskId: 'task-snippet-1',
          completedAt: daysAgo(3),
          impactedMetrics: ['ctr']
        }]
      },
      periodKPIs: basePeriodKPIs,
      recommendationBatches: baseRecommendationBatches
    })
    expect(state.completedTasks).toHaveLength(1)
  })

  it('merges records and bare IDs correctly', () => {
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['task-snippet-1', 'task-legacy'],
        completionRecords: [{
          taskId: 'task-snippet-1',
          completedAt: daysAgo(5),
          impactedMetrics: ['ctr']
        }]
      },
      periodKPIs: basePeriodKPIs,
      recommendationBatches: baseRecommendationBatches
    })
    expect(state.totalCompleted).toBe(2)
    const ids = state.completedTasks.map(t => t.taskId)
    expect(ids).toContain('task-snippet-1')
    expect(ids).toContain('task-legacy')
  })
})

// ═══════════════════════════════════════════════════════════════════
// TIMEFRAME LABELS
// ═══════════════════════════════════════════════════════════════════

describe('buildSessionState — timeframe labels', () => {

  it('returns "Yesterday" for task completed 1 day ago', () => {
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['t1'],
        completionRecords: [{ taskId: 't1', completedAt: daysAgo(1) }]
      },
      periodKPIs: basePeriodKPIs,
      recommendationBatches: []
    })
    expect(state.timeframeLabel).toBe('Yesterday')
  })

  it('returns "A few days ago" for task completed 3 days ago', () => {
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['t1'],
        completionRecords: [{ taskId: 't1', completedAt: daysAgo(3) }]
      },
      periodKPIs: basePeriodKPIs,
      recommendationBatches: []
    })
    expect(state.timeframeLabel).toBe('A few days ago')
  })

  it('returns "Last week" for task completed 5 days ago', () => {
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['t1'],
        completionRecords: [{ taskId: 't1', completedAt: daysAgo(5) }]
      },
      periodKPIs: basePeriodKPIs,
      recommendationBatches: []
    })
    expect(state.timeframeLabel).toBe('Last week')
  })

  it('returns "Two weeks ago" for task completed 10 days ago', () => {
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['t1'],
        completionRecords: [{ taskId: 't1', completedAt: daysAgo(10) }]
      },
      periodKPIs: basePeriodKPIs,
      recommendationBatches: []
    })
    expect(state.timeframeLabel).toBe('Two weeks ago')
  })

  it('returns "Recently" for task completed 20 days ago', () => {
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['t1'],
        completionRecords: [{ taskId: 't1', completedAt: daysAgo(20) }]
      },
      periodKPIs: basePeriodKPIs,
      recommendationBatches: []
    })
    expect(state.timeframeLabel).toBe('Recently')
  })

  it('returns "Recently" for bare IDs without dates', () => {
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['task-old'],
        completionRecords: []
      },
      periodKPIs: basePeriodKPIs,
      recommendationBatches: []
    })
    expect(state.timeframeLabel).toBe('Recently')
  })

  it('uses most recent task for label when multiple tasks exist', () => {
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['t1', 't2'],
        completionRecords: [
          { taskId: 't1', completedAt: daysAgo(10) },
          { taskId: 't2', completedAt: daysAgo(1) }
        ]
      },
      periodKPIs: basePeriodKPIs,
      recommendationBatches: []
    })
    expect(state.timeframeLabel).toBe('Yesterday')
  })
})

// ═══════════════════════════════════════════════════════════════════
// OBSERVATION WINDOW FLAG
// ═══════════════════════════════════════════════════════════════════

describe('buildSessionState — observation window detection', () => {

  it('sets observationWindowActive true when any task is within window', () => {
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['task-snippet-1', 'task-content-1'],
        completionRecords: [
          { taskId: 'task-snippet-1', completedAt: daysAgo(10), impactedMetrics: ['ctr'] },
          { taskId: 'task-content-1', completedAt: daysAgo(2), impactedMetrics: ['impressions'] }
        ]
      },
      periodKPIs: basePeriodKPIs,
      recommendationBatches: baseRecommendationBatches
    })
    // task-snippet-1: 10 days past 7d window → isPastWindow=true
    // task-content-1: 2 days within 14d window → isPastWindow=false
    expect(state.observationWindowActive).toBe(true)
  })

  it('sets observationWindowActive false when all tasks past window', () => {
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['task-snippet-1', 'task-index-1'],
        completionRecords: [
          { taskId: 'task-snippet-1', completedAt: daysAgo(10), impactedMetrics: ['ctr'] },
          { taskId: 'task-index-1', completedAt: daysAgo(5), impactedMetrics: ['impressions'] }
        ]
      },
      periodKPIs: basePeriodKPIs,
      recommendationBatches: baseRecommendationBatches
    })
    // task-snippet-1: 10d > 7d window → past
    // task-index-1: 5d > 3d window → past
    expect(state.observationWindowActive).toBe(false)
  })
})

// ═══════════════════════════════════════════════════════════════════
// CATEGORY INFERENCE
// ═══════════════════════════════════════════════════════════════════

describe('buildSessionState — category inference from batches', () => {

  it('uses default window when task is not in any batch', () => {
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['unknown-task'],
        completionRecords: [{
          taskId: 'unknown-task',
          completedAt: daysAgo(5),
          impactedMetrics: ['clicks']
        }]
      },
      periodKPIs: basePeriodKPIs,
      recommendationBatches: baseRecommendationBatches
    })
    // Default window = 7 days; 5 days ago → within window
    expect(state.completedTasks[0].observationWindowDays).toBe(7)
    expect(state.completedTasks[0].isPastWindow).toBe(false)
  })

  it('uses backlinks window (14 days) for backlinks task', () => {
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['task-backlink-1'],
        completionRecords: [{
          taskId: 'task-backlink-1',
          completedAt: daysAgo(10),
          impactedMetrics: ['position']
        }]
      },
      periodKPIs: basePeriodKPIs,
      recommendationBatches: baseRecommendationBatches
    })
    expect(state.completedTasks[0].observationWindowDays).toBe(14)
    expect(state.completedTasks[0].isPastWindow).toBe(false) // 10 < 14
  })

  it('uses technical_seo window (3 days) for technical tasks', () => {
    const state = buildSessionState({
      weeklyMissionState: {
        completed: ['task-technical-1'],
        completionRecords: [{
          taskId: 'task-technical-1',
          completedAt: daysAgo(4),
          impactedMetrics: ['impressions']
        }]
      },
      periodKPIs: basePeriodKPIs,
      recommendationBatches: baseRecommendationBatches
    })
    expect(state.completedTasks[0].observationWindowDays).toBe(3)
    expect(state.completedTasks[0].isPastWindow).toBe(true) // 4 > 3
  })
})
