import { describe, it, expect } from 'vitest'
import {
  renderFreshnessIndicator,
  renderGscDelayNote,
  renderFirstVisitBanner
} from '../../src/visualization/cockpit/components/trust-signals.mjs'

// ═══════════════════════════════════════════════════════════════════
// renderFreshnessIndicator
// ═══════════════════════════════════════════════════════════════════

describe('renderFreshnessIndicator', () => {
  it('renders "Updated recently" when no timestamp provided', () => {
    const html = renderFreshnessIndicator({})
    expect(html).toContain('freshness-indicator')
    expect(html).toContain('Updated recently')
  })

  it('renders "Updated recently" when called with no arguments', () => {
    const html = renderFreshnessIndicator()
    expect(html).toContain('Updated recently')
  })

  it('marks as stale when no timestamp (data is unknown age)', () => {
    const html = renderFreshnessIndicator({})
    expect(html).toContain('freshness-stale')
    expect(html).toContain('freshness-warn')
  })

  it('renders relative time for a recent timestamp', () => {
    const fiveMinAgo = new Date(Date.now() - 5 * 60000).toISOString()
    const html = renderFreshnessIndicator({ timestamp: fiveMinAgo })
    expect(html).toContain('5 minutes ago')
    expect(html).not.toContain('freshness-stale')
  })

  it('renders hours for a few-hours-old timestamp', () => {
    const threeHoursAgo = new Date(Date.now() - 3 * 3600000).toISOString()
    const html = renderFreshnessIndicator({ timestamp: threeHoursAgo })
    expect(html).toContain('3 hours ago')
    expect(html).not.toContain('freshness-stale')
  })

  test('renders "1 day ago" for 1-day-old timestamp', () => {
    const oneDayAgo = new Date(Date.now() - 25 * 3600000).toISOString()
    const html = renderFreshnessIndicator({ timestamp: oneDayAgo })
    expect(html).toContain('1 day ago')
  })

  it('renders N days ago for multi-day timestamps', () => {
    const fiveDaysAgo = new Date(Date.now() - 5 * 86400000).toISOString()
    const html = renderFreshnessIndicator({ timestamp: fiveDaysAgo })
    expect(html).toContain('5 days ago')
  })

  it('renders "just now" for very recent timestamp', () => {
    const html = renderFreshnessIndicator({ timestamp: new Date().toISOString() })
    expect(html).toContain('just now')
  })

  it('includes refresh button with delegated triggerManualRefresh action', () => {
    const html = renderFreshnessIndicator({ timestamp: new Date().toISOString() })
    expect(html).toContain('freshness-refresh-btn')
    expect(html).toContain('data-action="triggerManualRefresh"')
  })

  it('shows stale warning when timestamp is >48 hours old', () => {
    const threeDaysAgo = new Date(Date.now() - 72 * 3600000).toISOString()
    const html = renderFreshnessIndicator({ timestamp: threeDaysAgo })
    expect(html).toContain('freshness-stale')
    expect(html).toContain('freshness-warn')
  })

  it('does not show stale warning when timestamp is <48 hours old', () => {
    const oneHourAgo = new Date(Date.now() - 3600000).toISOString()
    const html = renderFreshnessIndicator({ timestamp: oneHourAgo })
    expect(html).not.toContain('freshness-stale')
    expect(html).not.toContain('freshness-warn')
  })

  it('escapes timestamp text to prevent XSS', () => {
    const html = renderFreshnessIndicator({ timestamp: '<script>alert(1)</script>' })
    expect(html).not.toContain('<script>')
  })

  it('includes id attributes for client-side hydration', () => {
    const html = renderFreshnessIndicator({ timestamp: new Date().toISOString() })
    expect(html).toContain('id="freshness-indicator"')
    expect(html).toContain('id="freshness-text"')
    expect(html).toContain('id="freshness-refresh-btn"')
  })

  it('includes aria-label on refresh button for accessibility', () => {
    const html = renderFreshnessIndicator({ timestamp: new Date().toISOString() })
    expect(html).toContain('aria-label="Refresh data"')
  })
})

// ═══════════════════════════════════════════════════════════════════
// renderGscDelayNote
// ═══════════════════════════════════════════════════════════════════

describe('renderGscDelayNote', () => {
  it('returns empty string when no timeContext', () => {
    expect(renderGscDelayNote({})).toBe('')
  })

  it('returns empty string when called with no arguments', () => {
    expect(renderGscDelayNote()).toBe('')
  })

  it('returns empty string when timeContext has no days', () => {
    expect(renderGscDelayNote({ timeContext: {} })).toBe('')
  })

  it('returns empty string when period ends well outside GSC delay zone', () => {
    const fiveDaysAgo = new Date()
    fiveDaysAgo.setDate(fiveDaysAgo.getDate() - 5)
    const tenDaysAgo = new Date()
    tenDaysAgo.setDate(tenDaysAgo.getDate() - 10)

    const html = renderGscDelayNote({
      timeContext: {
        days: 7,
        endDate: fiveDaysAgo.toISOString().split('T')[0],
        startDate: tenDaysAgo.toISOString().split('T')[0]
      }
    })
    expect(html).toBe('')
  })

  it('renders delay note when period includes recent dates', () => {
    const today = new Date()
    const weekAgo = new Date()
    weekAgo.setDate(weekAgo.getDate() - 7)

    const html = renderGscDelayNote({
      timeContext: {
        days: 7,
        endDate: today.toISOString().split('T')[0],
        startDate: weekAgo.toISOString().split('T')[0]
      }
    })
    expect(html).toContain('gsc-delay-note')
    expect(html).toContain('processing')
  })

  it('renders delay note when period ends yesterday', () => {
    const yesterday = new Date()
    yesterday.setDate(yesterday.getDate() - 1)
    const weekAgo = new Date()
    weekAgo.setDate(weekAgo.getDate() - 8)

    const html = renderGscDelayNote({
      timeContext: {
        days: 7,
        endDate: yesterday.toISOString().split('T')[0],
        startDate: weekAgo.toISOString().split('T')[0]
      }
    })
    expect(html).toContain('gsc-delay-note')
  })

  it('includes gscEndDate in message when provided', () => {
    const today = new Date()
    const weekAgo = new Date()
    weekAgo.setDate(weekAgo.getDate() - 7)
    const threeDaysAgo = new Date()
    threeDaysAgo.setDate(threeDaysAgo.getDate() - 3)

    const html = renderGscDelayNote({
      timeContext: {
        days: 7,
        endDate: today.toISOString().split('T')[0],
        startDate: weekAgo.toISOString().split('T')[0]
      },
      gscEndDate: threeDaysAgo.toISOString().split('T')[0]
    })
    expect(html).toContain('gsc-delay-note')
    expect(html).toContain('GSC data through')
  })

  it('uses fallback message when no gscEndDate provided', () => {
    const today = new Date()
    const weekAgo = new Date()
    weekAgo.setDate(weekAgo.getDate() - 7)

    const html = renderGscDelayNote({
      timeContext: {
        days: 7,
        endDate: today.toISOString().split('T')[0],
        startDate: weekAgo.toISOString().split('T')[0]
      }
    })
    expect(html).toContain('GSC data for')
    expect(html).toContain('may be incomplete')
  })

  it('includes clock icon SVG', () => {
    const today = new Date()
    const weekAgo = new Date()
    weekAgo.setDate(weekAgo.getDate() - 7)

    const html = renderGscDelayNote({
      timeContext: {
        days: 7,
        endDate: today.toISOString().split('T')[0],
        startDate: weekAgo.toISOString().split('T')[0]
      }
    })
    expect(html).toContain('gsc-delay-icon')
    expect(html).toContain('<svg')
  })
})

// ═══════════════════════════════════════════════════════════════════
// renderFirstVisitBanner
// ═══════════════════════════════════════════════════════════════════

describe('renderFirstVisitBanner', () => {
  it('renders a banner with correct id and class', () => {
    const html = renderFirstVisitBanner()
    expect(html).toContain('class="first-visit-banner"')
    expect(html).toContain('id="first-visit-banner"')
  })

  it('contains a dismiss button with delegated action handler', () => {
    const html = renderFirstVisitBanner()
    expect(html).toContain('data-action="dismissFirstVisitBanner"')
    expect(html).toContain('Got it')
    expect(html).toContain('first-visit-dismiss')
  })

  it('contains orientation text', () => {
    const html = renderFirstVisitBanner()
    expect(html).toContain('first-visit-text')
    expect(html).toContain('New here?')
    expect(html).toContain('runs automatically')
  })

  it('starts with display:none for progressive enhancement', () => {
    const html = renderFirstVisitBanner()
    expect(html).toContain('display:none')
  })

  it('includes aria-label for accessibility', () => {
    const html = renderFirstVisitBanner()
    expect(html).toContain('aria-label="Dismiss introduction"')
  })
})
