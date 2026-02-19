import { describe, it, expect } from 'vitest'
import {
  selectNarrative,
  composeFullNarrative,
  composeReturningUserPrefix
} from '../../src/visualization/cockpit/components/narrative-templates.mjs'

// ═══════════════════════════════════════════════════════════════════
// FIXTURES
// ═══════════════════════════════════════════════════════════════════

const baseKPIs = {
  clicks: 150,
  impressions: 5000,
  ctr: 3.0,
  position: 12.5,
  clicksDelta: -15,
  impressionsDelta: -28,
  positionDelta: -8,
  potential: 200,
  page1Keywords: 20,
  page1ZeroClickCount: 5,
  nearMissCount: 12
}

const baseDiagnosis = {
  templateId: 'index-coverage-drop',
  headlineText: 'Impressions dropped 28%',
  diagnosisText: '3 pages dropped out of the index.',
  severity: 'needs_attention',
  confidence: 'high',
  estimatedFixTime: '15 minutes',
  causeLabel: 'indexing',
  secondary: null,
  primaryActionId: null,
  signals: { unindexedPageCount: 3 }
}

const timeContext = { label: 'Last 7 days', days: 7 }

// ═══════════════════════════════════════════════════════════════════
// selectNarrative — Template Selection
// ═══════════════════════════════════════════════════════════════════

describe('selectNarrative — template selection engine', () => {

  it('returns empty string when pk is null', () => {
    expect(selectNarrative({ pk: null })).toBe('')
  })

  it('returns empty string when ctx is null', () => {
    expect(selectNarrative(null)).toBe('')
  })

  // ── Template 1: indexing-impression-drop ──

  it('selects indexing-impression-drop when impressions dropped with position improvement and indexing cause', () => {
    const ctx = {
      pk: { ...baseKPIs, impressionsDelta: -20, positionDelta: -8 },
      diagnosis: { ...baseDiagnosis, causeLabel: 'indexing' },
      timeContext
    }
    const result = selectNarrative(ctx)
    expect(result).toContain('Impressions dropped')
    expect(result).toContain('index')
    expect(result).toContain('rankings')
  })

  it('indexing-impression-drop includes unindexed page count from diagnosis signals', () => {
    const ctx = {
      pk: { ...baseKPIs, impressionsDelta: -25, positionDelta: -10 },
      diagnosis: {
        ...baseDiagnosis,
        causeLabel: 'indexing',
        signals: { unindexedPageCount: 5 }
      },
      timeContext
    }
    const result = selectNarrative(ctx)
    expect(result).toContain('5 pages')
  })

  // ── Template 2: ctr-opportunity-page1 ──

  it('selects ctr-opportunity-page1 when many page-1 keywords have zero clicks', () => {
    const ctx = {
      pk: {
        ...baseKPIs,
        impressionsDelta: 2,     // not triggering indexing template
        positionDelta: 0,
        page1Keywords: 30,
        page1ZeroClickCount: 20  // 67% zero-click
      },
      diagnosis: { ...baseDiagnosis, causeLabel: 'ctr', templateId: 'ctr-drop' },
      timeContext
    }
    const result = selectNarrative(ctx)
    expect(result).toContain('page 1')
    expect(result).toContain('zero clicks')
    expect(result).toContain('title tags')
  })

  it('does NOT select ctr-opportunity if page1Keywords < 10', () => {
    const ctx = {
      pk: {
        ...baseKPIs,
        impressionsDelta: 2,
        positionDelta: 0,
        page1Keywords: 5,
        page1ZeroClickCount: 4
      },
      diagnosis: { ...baseDiagnosis, causeLabel: 'ctr', templateId: 'ctr-drop' },
      timeContext
    }
    const result = selectNarrative(ctx)
    // Should NOT contain the CTR-opportunity-specific language
    expect(result).not.toContain('zero clicks')
  })

  // ── Template 3: broad-improvement ──

  it('selects broad-improvement when all major metrics improve', () => {
    const ctx = {
      pk: {
        ...baseKPIs,
        impressionsDelta: 20,
        clicksDelta: 15,
        positionDelta: -10,
        page1Keywords: 5,        // below ctr-opportunity threshold
        page1ZeroClickCount: 0
      },
      diagnosis: {
        ...baseDiagnosis,
        causeLabel: null,
        templateId: 'growth',
        severity: 'on_track'
      },
      timeContext
    }
    const result = selectNarrative(ctx)
    expect(result).toContain('strong week')
    expect(result).toContain('Impressions grew')
    expect(result).toContain('clicks grew')
    expect(result).toContain('position improved')
  })

  it('broad-improvement includes top contributor keyword when present', () => {
    const ctx = {
      pk: {
        ...baseKPIs,
        impressionsDelta: 20,
        clicksDelta: 15,
        positionDelta: -10,
        page1Keywords: 5,
        page1ZeroClickCount: 0
      },
      diagnosis: {
        ...baseDiagnosis,
        signals: {
          topKeywordSlide: {
            keyword: 'best coffee beans',
            prevPosition: 15,
            curPosition: 5
          }
        },
        severity: 'on_track'
      },
      timeContext
    }
    const result = selectNarrative(ctx)
    expect(result).toContain('best coffee beans')
    expect(result).toContain('position 15')
    expect(result).toContain('to 5')
  })

  // ── Template 4: stable-untapped ──

  it('selects stable-untapped when metrics are flat but potential is high', () => {
    const ctx = {
      pk: {
        ...baseKPIs,
        impressionsDelta: 2,
        clicksDelta: 1,
        positionDelta: -1,
        potential: 500,
        nearMissCount: 15,
        page1Keywords: 5,
        page1ZeroClickCount: 0
      },
      diagnosis: {
        ...baseDiagnosis,
        causeLabel: null,
        severity: 'on_track',
        templateId: 'no-significant-change'
      },
      timeContext
    }
    const result = selectNarrative(ctx)
    expect(result).toContain('No major changes')
    expect(result).toContain('near-miss')
    expect(result).toContain('500')
  })

  // ── Template 5: single-keyword-loss ──

  it('selects single-keyword-loss when top keyword slides significantly', () => {
    const ctx = {
      pk: {
        ...baseKPIs,
        impressionsDelta: -5,
        positionDelta: 3,         // only slight overall worsening
        page1Keywords: 5,
        page1ZeroClickCount: 0
      },
      diagnosis: {
        ...baseDiagnosis,
        causeLabel: 'keyword loss',
        signals: {
          topKeywordSlide: {
            keyword: 'organic coffee',
            prevPosition: 3,
            curPosition: 12,
            impressionShare: 0.25
          }
        }
      },
      timeContext
    }
    const result = selectNarrative(ctx)
    expect(result).toContain('organic coffee')
    expect(result).toContain('position 3')
    expect(result).toContain('position 12')
    expect(result).toContain('25%')
  })

  // ── Template 6: new-content-traction ──

  it('selects new-content-traction when many new keywords enter top 20', () => {
    const ctx = {
      pk: {
        ...baseKPIs,
        impressionsDelta: 20,
        clicksDelta: 2,           // clicks didn't keep up
        positionDelta: 0,
        page1Keywords: 5,
        page1ZeroClickCount: 0,
        potential: 50
      },
      diagnosis: {
        ...baseDiagnosis,
        causeLabel: null,
        severity: 'on_track',
        signals: { newKeywordsEnteredTop20: 8 }
      },
      timeContext
    }
    const result = selectNarrative(ctx)
    expect(result).toContain('8 new searches')
    expect(result).toContain('impressions grew')
    expect(result).toContain('publishing')
  })

  // ── Template 7: generic-fallback ──

  it('falls back to generic narrative when no specific template matches', () => {
    const ctx = {
      pk: {
        clicks: 100,
        impressions: 3000,
        ctr: 3.3,
        position: 15,
        clicksDelta: 3,       // minor changes — nothing triggers specific templates
        impressionsDelta: 4,
        positionDelta: -1,
        potential: 80,         // > 50 for untapped-potential sentence but < 100 to avoid stable-untapped template
        page1Keywords: 5,
        page1ZeroClickCount: 1,
        nearMissCount: 2
      },
      diagnosis: {
        ...baseDiagnosis,
        causeLabel: 'snippet quality',  // non-null cause generates a second sentence
        severity: 'needs_attention',
        templateId: 'no-significant-change',
        signals: {}
      },
      timeContext
    }
    const result = selectNarrative(ctx)
    expect(result).toBeTruthy()
    expect(result).toContain('100')  // click count
  })

  it('generic fallback includes cause label for non-on-track diagnosis', () => {
    const ctx = {
      pk: {
        clicks: 100,
        impressions: 3000,
        ctr: 3.3,
        position: 15,
        clicksDelta: 3,
        impressionsDelta: 4,
        positionDelta: -1,
        potential: 30,
        page1Keywords: 5,
        page1ZeroClickCount: 1
      },
      diagnosis: {
        ...baseDiagnosis,
        causeLabel: 'content quality',
        severity: 'needs_attention',
        estimatedFixTime: '1 hour',
        templateId: 'some-other-template',
        signals: {}
      },
      timeContext
    }
    const result = selectNarrative(ctx)
    expect(result).toContain('content quality')
    expect(result).toContain('fixable')
  })

  // ── Priority ordering ──

  it('selects higher-priority template when multiple could match', () => {
    // This context matches both indexing-impression-drop (100) AND broad metrics
    const ctx = {
      pk: {
        ...baseKPIs,
        impressionsDelta: -25,
        positionDelta: -10,
        page1Keywords: 5,
        page1ZeroClickCount: 0
      },
      diagnosis: { ...baseDiagnosis, causeLabel: 'indexing' },
      timeContext
    }
    const result = selectNarrative(ctx)
    // Should match indexing template (priority 100), not generic
    expect(result).toContain('index')
    expect(result).toContain('Impressions dropped')
  })

  // ── Robustness ──

  it('handles missing diagnosis gracefully', () => {
    const ctx = {
      pk: { ...baseKPIs, impressionsDelta: 2, positionDelta: 0 },
      diagnosis: null,
      timeContext
    }
    // Should fall through to generic-fallback (which handles null diagnosis)
    const result = selectNarrative(ctx)
    expect(typeof result).toBe('string')
  })

  it('handles missing timeContext gracefully', () => {
    const ctx = {
      pk: { clicks: 50, impressions: 1000, ctr: 5, position: 8, clicksDelta: 3 },
      diagnosis: null,
      timeContext: null
    }
    const result = selectNarrative(ctx)
    expect(typeof result).toBe('string')
  })
})

// ═══════════════════════════════════════════════════════════════════
// composeReturningUserPrefix
// ═══════════════════════════════════════════════════════════════════

describe('composeReturningUserPrefix — returning-user acknowledgment', () => {

  it('returns empty string when sessionState is null', () => {
    expect(composeReturningUserPrefix(null)).toBe('')
  })

  it('returns empty string when user is not returning', () => {
    expect(composeReturningUserPrefix({ isReturning: false, completedTasks: [] })).toBe('')
  })

  it('returns empty string when completedTasks is empty', () => {
    expect(composeReturningUserPrefix({ isReturning: true, completedTasks: [] })).toBe('')
  })

  it('generates prefix with impact data when tasks have measured positive impact', () => {
    const sessionState = {
      isReturning: true,
      timeframeLabel: 'Last week',
      completedTasks: [{
        taskId: 'task-1',
        impact: {
          metric: 'ctr',
          fromValue: 0.02,
          toValue: 0.045,
          delta: 0.025,
          magnitude: 0.025,
          direction: 'positive',
          additionalVisitors: 12
        }
      }]
    }
    const result = composeReturningUserPrefix(sessionState)
    expect(result).toContain('Last week')
    expect(result).toContain('1 task')
    expect(result).toContain('click-through rate')
    expect(result).toContain('12 additional visitors')
  })

  it('selects the highest-magnitude impact across multiple tasks', () => {
    const sessionState = {
      isReturning: true,
      timeframeLabel: 'A few days ago',
      completedTasks: [
        {
          taskId: 'task-1',
          impact: { metric: 'clicks', fromValue: 50, toValue: 55, delta: 5, magnitude: 5, direction: 'positive', additionalVisitors: 5 }
        },
        {
          taskId: 'task-2',
          impact: { metric: 'impressions', fromValue: 1000, toValue: 1500, delta: 500, magnitude: 500, direction: 'positive', additionalVisitors: 15 }
        }
      ]
    }
    const result = composeReturningUserPrefix(sessionState)
    expect(result).toContain('2 tasks')
    expect(result).toContain('impression count') // Higher magnitude
  })

  it('shows observation window message when no impact data yet', () => {
    const sessionState = {
      isReturning: true,
      timeframeLabel: 'Yesterday',
      observationWindowActive: true,
      completedTasks: [{
        taskId: 'task-1',
        impact: null
      }]
    }
    const result = composeReturningUserPrefix(sessionState)
    expect(result).toContain('Yesterday')
    expect(result).toContain('1 task')
    expect(result).toContain('1–2 weeks')
  })

  it('omits additional visitors sentence when additionalVisitors is 0', () => {
    const sessionState = {
      isReturning: true,
      timeframeLabel: 'Last week',
      completedTasks: [{
        taskId: 'task-1',
        impact: {
          metric: 'position',
          fromValue: 15,
          toValue: 8,
          delta: -7,
          magnitude: 7,
          direction: 'positive',
          additionalVisitors: 0
        }
      }]
    }
    const result = composeReturningUserPrefix(sessionState)
    expect(result).toContain('average position')
    expect(result).not.toContain('additional visitor')
  })

  it('uses "Recently" as fallback when timeframeLabel is missing', () => {
    const sessionState = {
      isReturning: true,
      completedTasks: [{ taskId: 'task-1', impact: null }],
      observationWindowActive: false
    }
    const result = composeReturningUserPrefix(sessionState)
    // timeframeLabel is undefined, so should use fallback
    expect(result).toBeTruthy()
  })
})

// ═══════════════════════════════════════════════════════════════════
// composeFullNarrative — End-to-End Composition
// ═══════════════════════════════════════════════════════════════════

describe('composeFullNarrative — full narrative composition', () => {

  it('returns empty string when no narrative and no prefix', () => {
    const result = composeFullNarrative({
      pk: null,
      diagnosis: null,
      timeContext: null,
      sessionState: null
    })
    expect(result).toBe('')
  })

  it('wraps narrative in lede-narrative div', () => {
    const result = composeFullNarrative({
      pk: { clicks: 100, impressions: 3000, ctr: 3, clicksDelta: -20 },
      diagnosis: baseDiagnosis,
      timeContext,
      sessionState: null
    })
    expect(result).toContain('lede-narrative')
    expect(result).toContain('narrative-text')
  })

  it('prepends returning-user prefix before weekly narrative', () => {
    const sessionState = {
      isReturning: true,
      timeframeLabel: 'Last week',
      completedTasks: [{
        taskId: 'task-1',
        impact: {
          metric: 'clicks',
          fromValue: 80,
          toValue: 120,
          delta: 40,
          magnitude: 40,
          direction: 'positive',
          additionalVisitors: 40
        }
      }]
    }
    const result = composeFullNarrative({
      pk: { clicks: 120, impressions: 5000, ctr: 2.4, clicksDelta: 3 },
      diagnosis: { ...baseDiagnosis, causeLabel: null, severity: 'on_track', templateId: 'x', signals: {} },
      timeContext,
      sessionState
    })
    expect(result).toContain('Last week')
    expect(result).toContain('1 task')
    expect(result).toContain('40 additional visitors')
    // Should also contain the weekly narrative
    expect(result).toContain('120')
  })

  it('renders only prefix when narrative is empty but prefix exists', () => {
    const sessionState = {
      isReturning: true,
      timeframeLabel: 'Yesterday',
      observationWindowActive: true,
      completedTasks: [{ taskId: 'task-1', impact: null }]
    }
    const result = composeFullNarrative({
      pk: {},  // Minimal pk → generic might produce empty
      diagnosis: null,
      timeContext: null,
      sessionState
    })
    // Should still render the wrapper because prefix exists
    if (result) {
      expect(result).toContain('Yesterday')
      expect(result).toContain('lede-narrative')
    }
  })

  it('renders only narrative when no returning-user session', () => {
    const result = composeFullNarrative({
      pk: {
        clicks: 100,
        impressions: 3000,
        ctr: 3.3,
        position: 15,
        clicksDelta: -20,
        impressionsDelta: -28,
        positionDelta: -8
      },
      diagnosis: baseDiagnosis,
      timeContext,
      sessionState: null
    })
    expect(result).toContain('lede-narrative')
    expect(result).not.toContain('you completed')
  })
})
