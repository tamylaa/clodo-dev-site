import { describe, it, expect } from 'vitest'
import {
  renderKPICard,
  renderUnconvertedRankingsCard,
  renderUntappedPotentialCard,
  renderWeeklyMissionCard,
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
})
