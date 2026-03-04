import { describe, it, expect } from 'vitest'
import {
  renderKPICard,
  renderUnconvertedRankingsCard,
  renderUntappedPotentialCard,
  renderWeeklyMissionCard,
  renderPriorityCard,
  renderMissionCard,
} from '../../src/visualization/cockpit/utils/component-renderers.mjs'

// ═══════════════════════════════════════════════════════════════
// renderKPICard
// ═══════════════════════════════════════════════════════════════

describe('renderKPICard', () => {
  it('renders basic label and value', () => {
    const html = renderKPICard({ label: 'Clicks', value: '42' })
    expect(html).toContain('Clicks')
    expect(html).toContain('42')
    expect(html).toContain('kpi-card')
  })

  it('renders positive delta with up arrow for normal metrics', () => {
    const html = renderKPICard({ label: 'Clicks', value: '42', delta: 15 })
    expect(html).toContain('↑')
    expect(html).toContain('15%')
    expect(html).toContain('positive')
  })

  it('renders negative delta with down arrow', () => {
    const html = renderKPICard({ label: 'Clicks', value: '42', delta: -12 })
    expect(html).toContain('↓')
    expect(html).toContain('12%')
    expect(html).toContain('negative')
  })

  it('renders neutral arrow for zero delta', () => {
    const html = renderKPICard({ label: 'Clicks', value: '42', delta: 0 })
    expect(html).toContain('→')
    expect(html).toContain('0%')
  })

  it('inverts delta interpretation for lower-better modifier', () => {
    // Position: lower is better, so negative delta = improving = positive
    const html = renderKPICard({ label: 'Position', value: '4.2', delta: -5, modifier: 'lower-better' })
    expect(html).toContain('positive')
    expect(html).toContain('↑')
  })

  it('includes sparklineSVG when provided', () => {
    const svg = '<svg><rect/></svg>'
    const html = renderKPICard({ label: 'Test', value: '10', sparklineSVG: svg })
    expect(html).toContain('<svg><rect/></svg>')
  })

  it('renders milestone text', () => {
    const html = renderKPICard({ label: 'Clicks', value: '42', milestoneText: '50 clicks this week' })
    expect(html).toContain('kpi-milestone')
    expect(html).toContain('Next: 50 clicks this week')
  })

  it('renders context when no milestone', () => {
    const html = renderKPICard({ label: 'Clicks', value: '42', context: 'Good progress' })
    expect(html).toContain('kpi-context')
    expect(html).toContain('Good progress')
  })

  it('shows both context and milestone when both provided', () => {
    const html = renderKPICard({
      label: 'Clicks', value: '42',
      context: 'Good progress',
      milestoneText: '50 clicks',
    })
    expect(html).toContain('kpi-milestone')
    expect(html).toContain('kpi-context')
    expect(html).toContain('Good progress')
    expect(html).toContain('50 clicks')
  })

  it('renders action link with specific text', () => {
    const html = renderKPICard({
      label: 'Clicks', value: '42',
      actionText: 'See pages →',
      actionOnClick: "switchView('explore')",
    })
    expect(html).toContain('kpi-action-link')
    expect(html).toContain('See pages →')
  })

  it('falls back to ◈ explore link when only actionOnClick is provided', () => {
    const html = renderKPICard({
      label: 'Clicks', value: '42',
      actionOnClick: "switchView('explore')",
    })
    expect(html).toContain('kpi-explore-link')
    expect(html).toContain('◈')
  })

  it('applies custom cardClass', () => {
    const html = renderKPICard({ label: 'Test', value: '0', cardClass: 'kpi-card-amber' })
    expect(html).toContain('kpi-card kpi-card-amber')
  })

  it('supports legacy positional arguments', () => {
    const html = renderKPICard('Clicks', '42', 15, null, 'Good')
    expect(html).toContain('Clicks')
    expect(html).toContain('42')
    expect(html).toContain('↑')
  })
})

// ═══════════════════════════════════════════════════════════════
// renderUnconvertedRankingsCard
// ═══════════════════════════════════════════════════════════════

describe('renderUnconvertedRankingsCard', () => {
  it('renders with amber card class', () => {
    const html = renderUnconvertedRankingsCard({ zeroClickCount: 45, ctr: 1.2 })
    expect(html).toContain('kpi-card-amber')
  })

  it('shows zero-click count as primary value', () => {
    const html = renderUnconvertedRankingsCard({ zeroClickCount: 45, ctr: 1.2 })
    expect(html).toContain('>45<')
    expect(html).toContain('Unconverted Rankings')
  })

  it('shows CTR as secondary info', () => {
    const html = renderUnconvertedRankingsCard({ zeroClickCount: 10, ctr: 2.5 })
    expect(html).toContain('Current CTR: 2.5%')
  })

  it('shows improvement delta when count decreases', () => {
    const html = renderUnconvertedRankingsCard({
      zeroClickCount: 40,
      zeroClickCountPrev: 50,
      ctr: 1.2,
    })
    expect(html).toContain('positive')
    expect(html).toContain('↓')
    expect(html).toContain('10')
  })

  it('shows worsening delta when count increases', () => {
    const html = renderUnconvertedRankingsCard({
      zeroClickCount: 55,
      zeroClickCountPrev: 50,
      ctr: 1.2,
    })
    expect(html).toContain('negative')
    expect(html).toContain('↑')
    expect(html).toContain('5')
  })

  it('shows action link with count', () => {
    const html = renderUnconvertedRankingsCard({ zeroClickCount: 30, ctr: 1.0 })
    expect(html).toContain('Fix these 30 rankings')
  })

  it('includes milestone text when provided', () => {
    const html = renderUnconvertedRankingsCard({
      zeroClickCount: 20, ctr: 1.5,
      milestoneText: '2% click-through rate',
    })
    expect(html).toContain('kpi-milestone')
    expect(html).toContain('2% click-through rate')
  })
})

// ═══════════════════════════════════════════════════════════════
// renderUntappedPotentialCard
// ═══════════════════════════════════════════════════════════════

describe('renderUntappedPotentialCard', () => {
  it('renders with untapped card class and hero value', () => {
    const html = renderUntappedPotentialCard({ potential: 150, nearMissCount: 12 })
    expect(html).toContain('kpi-card-untapped')
    expect(html).toContain('kpi-value-hero')
  })

  it('shows potential as +N format', () => {
    const html = renderUntappedPotentialCard({ potential: 150, nearMissCount: 12 })
    expect(html).toContain('+150')
  })

  it('shows human-friendly label', () => {
    const html = renderUntappedPotentialCard({ potential: 150, nearMissCount: 12 })
    expect(html).toContain('People you could be reaching')
  })

  it('shows explanation with near-miss count', () => {
    const html = renderUntappedPotentialCard({ potential: 150, nearMissCount: 12 })
    expect(html).toContain('12 near-miss keywords')
  })

  it('shows growing delta as neutral (amber)', () => {
    const html = renderUntappedPotentialCard({
      potential: 200, potentialDelta: 30, nearMissCount: 15,
    })
    expect(html).toContain('neutral')
    expect(html).toContain('↑')
    expect(html).toContain('30 more than last week')
  })

  it('shows shrinking delta as positive (green)', () => {
    const html = renderUntappedPotentialCard({
      potential: 100, potentialDelta: -20, nearMissCount: 8,
    })
    expect(html).toContain('positive')
    expect(html).toContain('↓')
    expect(html).toContain('20 fewer than last week')
  })

  it('shows action link with keyword count', () => {
    const html = renderUntappedPotentialCard({ potential: 150, nearMissCount: 12 })
    expect(html).toContain('See these 12 keywords')
  })
})

// ═══════════════════════════════════════════════════════════════
// renderWeeklyMissionCard
// ═══════════════════════════════════════════════════════════════

describe('renderWeeklyMissionCard', () => {
  const mockTask = {
    id: 'task-1',
    title: 'Optimize title tags for near-miss keywords',
    effortTime: '30 minutes',
    estimatedImpact: 20,
    confidence: 'High',
    why: 'These pages rank 4-10 but titles don\'t match search intent',
    actions: [
      { text: 'Open the page in your CMS' },
      { text: 'Update the title tag' },
      { text: 'Publish the change' },
    ],
    pageDetails: [
      { path: '/blog/seo-tips', url: 'https://example.com/blog/seo-tips' },
    ],
  }

  it('renders task title', () => {
    const html = renderWeeklyMissionCard({ task: mockTask })
    expect(html).toContain('Optimize title tags')
  })

  it('shows weekly progress badge', () => {
    const html = renderWeeklyMissionCard({
      task: mockTask, weekIndex: 2, weekTotal: 3, weekCompleted: 1,
    })
    expect(html).toContain('2 of 3 this week')
  })

  it('renders progress dots', () => {
    const html = renderWeeklyMissionCard({
      task: mockTask, weekIndex: 2, weekTotal: 3, weekCompleted: 1,
    })
    expect(html).toContain('wm-dot-done')
    expect(html).toContain('wm-dot-active')
  })

  it('shows effort time in human format', () => {
    const html = renderWeeklyMissionCard({ task: mockTask })
    expect(html).toContain('About 30 minutes')
  })

  it('shows impact as range (±30%)', () => {
    const html = renderWeeklyMissionCard({ task: mockTask })
    // 20 * 0.7 = 14, 20 * 1.3 = 26
    expect(html).toContain('+14–26 clicks')
  })

  it('shows confidence label', () => {
    const html = renderWeeklyMissionCard({ task: mockTask })
    expect(html).toContain('High confidence')
  })

  it('includes start button with task ID', () => {
    const html = renderWeeklyMissionCard({ task: mockTask })
    expect(html).toContain('expandWeeklyMission')
    expect(html).toContain('task-1')
    expect(html).toContain('Start this task')
  })

  it('includes expansion panel (hidden by default)', () => {
    const html = renderWeeklyMissionCard({ task: mockTask })
    expect(html).toContain('wm-expansion')
    expect(html).toContain('display:none')
  })

  it('renders step list from actions', () => {
    const html = renderWeeklyMissionCard({ task: mockTask })
    expect(html).toContain('wm-step')
    expect(html).toContain('Open the page in your CMS')
    expect(html).toContain('Update the title tag')
    expect(html).toContain('Publish the change')
  })

  it('renders pages affected', () => {
    const html = renderWeeklyMissionCard({ task: mockTask })
    expect(html).toContain('/blog/seo-tips')
    expect(html).toContain('Pages affected')
  })

  it('includes complete button', () => {
    const html = renderWeeklyMissionCard({ task: mockTask })
    expect(html).toContain('completeWeeklyMission')
    expect(html).toContain('Mark complete')
  })

  it('renders week-complete state when weekDone is true', () => {
    const html = renderWeeklyMissionCard({
      task: null, weekDone: true,
      weekCompleted: 3, totalImpactLow: 20, totalImpactHigh: 40,
    })
    expect(html).toContain('weekly-mission-complete')
    expect(html).toContain('Week complete')
    expect(html).toContain('3 tasks completed')
    expect(html).toContain('+20–40 additional clicks')
  })

  it('returns empty string when no task and not weekDone', () => {
    const html = renderWeeklyMissionCard({ task: null })
    expect(html).toBe('')
  })

  it('shows reversibility warning when present', () => {
    const taskWithWarning = {
      ...mockTask,
      reversibility: 'This change takes 2-4 weeks to reflect in search results',
    }
    const html = renderWeeklyMissionCard({ task: taskWithWarning })
    expect(html).toContain('wm-warning')
    expect(html).toContain('2-4 weeks')
  })

  // ── New badge / evidence / diagnosis features ──

  it('renders confidence badge with High level class', () => {
    const task = { ...mockTask, confidenceLabel: 'High', confidence: '85%', confidenceScore: 85 }
    const html = renderWeeklyMissionCard({ task })
    expect(html).toContain('wm-conf-high')
    expect(html).toContain('High confidence')
    expect(html).toContain('🎯')
  })

  it('renders confidence badge with Moderate level class', () => {
    const task = { ...mockTask, confidenceLabel: 'Moderate', confidence: '65%', confidenceScore: 65 }
    const html = renderWeeklyMissionCard({ task })
    expect(html).toContain('wm-conf-mod')
    expect(html).toContain('Moderate confidence')
  })

  it('renders confidence badge with Low level class', () => {
    const task = { ...mockTask, confidenceLabel: 'Low', confidence: '45%', confidenceScore: 45 }
    const html = renderWeeklyMissionCard({ task })
    expect(html).toContain('wm-conf-low')
    expect(html).toContain('Low confidence')
    expect(html).toContain('🔍')
  })

  it('renders confidence badge with Exploratory level class', () => {
    const task = { ...mockTask, confidenceLabel: 'Exploratory', confidence: '30%', confidenceScore: 30 }
    const html = renderWeeklyMissionCard({ task })
    expect(html).toContain('wm-conf-exp')
    expect(html).toContain('Exploratory confidence')
    expect(html).toContain('🔍')
  })

  it('renders evidence block when evidence is present', () => {
    const task = { ...mockTask, evidence: '5 keywords with 0 clicks detected' }
    const html = renderWeeklyMissionCard({ task })
    expect(html).toContain('wm-evidence')
    expect(html).toContain('📊')
    expect(html).toContain('5 keywords with 0 clicks detected')
  })

  it('does not render evidence block when evidence is absent', () => {
    const task = { ...mockTask }
    delete task.evidence
    const html = renderWeeklyMissionCard({ task })
    expect(html).not.toContain('wm-evidence')
  })

  it('renders top page diagnosis when pageDetails[0] has problem', () => {
    const task = {
      ...mockTask,
      pageDetails: [
        { path: '/blog/seo-tips', url: 'https://example.com/blog/seo-tips', problem: 'Title does not match primary keyword intent' },
      ],
    }
    const html = renderWeeklyMissionCard({ task })
    expect(html).toContain('wm-diagnosis')
    expect(html).toContain('🔬')
    expect(html).toContain('Top page diagnosis')
    expect(html).toContain('Title does not match primary keyword intent')
  })

  it('does not render diagnosis when pageDetails[0] has no problem', () => {
    const html = renderWeeklyMissionCard({ task: mockTask })
    expect(html).not.toContain('wm-diagnosis')
  })

  it('renders what-done-looks-like section when present', () => {
    const task = { ...mockTask, whatDoneLooksLike: '/blog/seo-tips will have a compelling title' }
    const html = renderWeeklyMissionCard({ task })
    expect(html).toContain('wm-done-looks-like')
    expect(html).toContain('🏁')
    expect(html).toContain('Done means')
    expect(html).toContain('compelling title')
  })

  it('does not render what-done-looks-like when absent', () => {
    const task = { ...mockTask }
    delete task.whatDoneLooksLike
    const html = renderWeeklyMissionCard({ task })
    expect(html).not.toContain('wm-done-looks-like')
  })
})

// ═══════════════════════════════════════════════════════════════
// renderPriorityCard — Confidence Badge
// ═══════════════════════════════════════════════════════════════

describe('renderPriorityCard confidence badge', () => {
  const basePriority = {
    id: 'p-1',
    title: 'Optimize meta descriptions',
    severity: 'high',
    why: 'These pages have outdated descriptions',
    effort: 'low',
    effortTime: '~15 min',
    estimatedImpact: 2,
    pageCount: 4,
  }

  it('renders confidenceLabel with computed percent', () => {
    const html = renderPriorityCard({ ...basePriority, confidenceLabel: 'Moderate', confidence: '65%' }, 0)
    expect(html).toContain('pc-confidence')
    expect(html).toContain('pc-conf-moderate')
    expect(html).toContain('Moderate (65%)')
  })

  it('renders High confidence with green class', () => {
    const html = renderPriorityCard({ ...basePriority, confidenceLabel: 'High', confidence: '85%' }, 0)
    expect(html).toContain('pc-conf-high')
    expect(html).toContain('High (85%)')
  })

  it('renders Low confidence badge', () => {
    const html = renderPriorityCard({ ...basePriority, confidenceLabel: 'Low', confidence: '45%' }, 0)
    expect(html).toContain('pc-conf-low')
    expect(html).toContain('Low (45%)')
  })

  it('renders Exploratory confidence badge', () => {
    const html = renderPriorityCard({ ...basePriority, confidenceLabel: 'Exploratory', confidence: '30%' }, 0)
    expect(html).toContain('pc-conf-exploratory')
    expect(html).toContain('Exploratory (30%)')
  })

  it('falls back to plain confidence when no confidenceLabel', () => {
    const html = renderPriorityCard({ ...basePriority, confidence: '70%' }, 0)
    expect(html).toContain('pc-confidence')
    expect(html).toContain('70% confidence')
    expect(html).not.toContain('pc-conf-')
  })

  it('omits confidence badge when neither field present', () => {
    const html = renderPriorityCard({ ...basePriority }, 0)
    expect(html).not.toContain('pc-confidence')
  })

  it('renders reversibility text in full card', () => {
    const html = renderPriorityCard({
      ...basePriority,
      reversibility: '✓ Easily reversible — you can revert title or description changes anytime',
    }, 0)
    expect(html).toContain('pc-reversibility')
    expect(html).toContain('Easily reversible')
  })

  it('compressed version omits confidence badge', () => {
    const html = renderPriorityCard(
      { ...basePriority, confidenceLabel: 'High', confidence: '85%' },
      0,
      true // compressed
    )
    expect(html).toContain('priority-compressed')
    expect(html).not.toContain('pc-confidence')
  })
})

// ═══════════════════════════════════════════════════════════════
// renderMissionCard — Evidence & Confidence
// ═══════════════════════════════════════════════════════════════

describe('renderMissionCard badges', () => {
  const baseMission = {
    id: 'm-1',
    title: 'Add schema markup to product pages',
    severity: 'medium',
    why: 'These pages lack structured data',
    effortTime: '~20 min',
    pageCount: 3,
    confidence: '75%',
    whatDoneLooksLike: 'Pages will have valid JSON-LD schema',
    reversibility: '✓ Additive change',
  }

  it('renders confidenceLabel with percent in detail section', () => {
    const html = renderMissionCard({ ...baseMission, confidenceLabel: 'Moderate' }, 0)
    expect(html).toContain('🎯')
    expect(html).toContain('Moderate confidence (75%)')
  })

  it('falls back to plain confidence when no confidenceLabel', () => {
    const html = renderMissionCard({ ...baseMission }, 0)
    expect(html).toContain('mc-detail')
    expect(html).toContain('75% confidence')
  })

  it('renders evidence block', () => {
    const html = renderMissionCard({ ...baseMission, evidence: '3 pages missing JSON-LD markup' }, 0)
    expect(html).toContain('mc-evidence')
    expect(html).toContain('📊')
    expect(html).toContain('3 pages missing JSON-LD markup')
  })

  it('does not render evidence when absent', () => {
    const html = renderMissionCard({ ...baseMission }, 0)
    expect(html).not.toContain('mc-evidence')
  })

  it('renders what-done-looks-like section', () => {
    const html = renderMissionCard({ ...baseMission }, 0)
    expect(html).toContain('mc-done-looks-like')
    expect(html).toContain('🏁')
    expect(html).toContain('valid JSON-LD schema')
  })

  it('renders reversibility section', () => {
    const html = renderMissionCard({ ...baseMission }, 0)
    expect(html).toContain('mc-reversibility')
    expect(html).toContain('Additive change')
  })

  it('renders expandable details section', () => {
    const html = renderMissionCard({ ...baseMission }, 0)
    expect(html).toContain('mc-expand')
    expect(html).toContain('Why this matters')
  })

  it('omits expandable section when no detail fields present', () => {
    const minimal = { id: 'm-2', title: 'Test', severity: 'low', effortTime: '~5 min', pageCount: 1 }
    const html = renderMissionCard(minimal, 0)
    expect(html).not.toContain('mc-expand')
  })
})
