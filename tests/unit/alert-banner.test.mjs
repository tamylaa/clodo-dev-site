import { describe, it, expect } from 'vitest'
import { renderAlertBanner } from '../../src/visualization/cockpit/components/alert-banner.mjs'

describe('renderAlertBanner', () => {
  // ── Empty / null cases ──────────────────────────────────────────
  it('returns empty string when anomalyResults is null', () => {
    expect(renderAlertBanner(null)).toBe('')
  })

  it('returns empty string when anomalyResults is undefined', () => {
    expect(renderAlertBanner(undefined)).toBe('')
  })

  it('returns empty string when anomalies array is empty', () => {
    expect(renderAlertBanner({ anomalies: [], stats: { total: 0 } })).toBe('')
  })

  it('returns empty string when only info-level anomalies exist', () => {
    const result = renderAlertBanner({
      anomalies: [
        { type: 'new-keyword', severity: 'info', title: 'New keyword' }
      ],
      stats: { total: 1, info: 1 }
    })
    expect(result).toBe('')
  })

  // ── Critical alert rendering ───────────────────────────────────
  it('renders a critical alert banner for position drops', () => {
    const html = renderAlertBanner({
      anomalies: [
        {
          type: 'position-drop',
          severity: 'critical',
          keyword: 'seo tools',
          title: 'Position drop',
          description: 'Keyword dropped 10 positions',
          magnitude: 10
        }
      ],
      stats: { total: 1, critical: 1 }
    })
    expect(html).toContain('alert-banner-critical')
    expect(html).toContain('alert-banner')
    expect(html).toContain('seo tools')
    expect(html).toContain('dropped significantly')
    expect(html).toContain('🚨')
    expect(html).toContain('data-fn="dismissAlert"')
  })

  // ── Warning alert rendering ────────────────────────────────────
  it('renders a warning alert banner for CTR collapse', () => {
    const html = renderAlertBanner({
      anomalies: [
        {
          type: 'ctr-collapse',
          severity: 'warning',
          keyword: 'best practices',
          description: 'CTR dropped 45%'
        }
      ],
      stats: { total: 1, warning: 1 }
    })
    expect(html).toContain('alert-banner-warning')
    expect(html).toContain('⚠️')
    expect(html).toContain('best practices')
  })

  // ── Shows only the most critical ───────────────────────────────
  it('shows only the first anomaly (highest priority)', () => {
    const html = renderAlertBanner({
      anomalies: [
        { type: 'position-drop', severity: 'critical', keyword: 'main keyword' },
        { type: 'ctr-collapse', severity: 'warning', keyword: 'second keyword' }
      ],
      stats: { total: 2, critical: 1, warning: 1 }
    })
    expect(html).toContain('main keyword')
    // Should show "1 more change detected"
    expect(html).toContain('1 more change')
  })

  it('shows plural "changes" for multiple additional anomalies', () => {
    const html = renderAlertBanner({
      anomalies: [
        { type: 'position-drop', severity: 'critical', keyword: 'kw1' },
        { type: 'ctr-collapse', severity: 'warning', keyword: 'kw2' },
        { type: 'position-drop', severity: 'warning', keyword: 'kw3' }
      ],
      stats: { total: 3, critical: 1, warning: 2 }
    })
    expect(html).toContain('2 more changes detected')
  })

  // ── Action links ───────────────────────────────────────────────
  it('includes recovery action link for position drops', () => {
    const html = renderAlertBanner({
      anomalies: [
        { type: 'position-drop', severity: 'critical', keyword: 'test' }
      ],
      stats: { total: 1 }
    })
    expect(html).toContain('View recovery steps')
    expect(html).toContain('data-fn="switchView"')
    expect(html).toContain('data-arg1="action"')
  })

  it('includes explore action link for traffic surges', () => {
    const html = renderAlertBanner({
      anomalies: [
        { type: 'traffic-surge', severity: 'warning', page: '/blog' }
      ],
      stats: { total: 1 }
    })
    expect(html).toContain('See the data')
    expect(html).toContain('data-fn="switchView"')
    expect(html).toContain('data-arg1="explore"')
    expect(html).toContain('data-arg2="traffic-trend"')
  })

  it('includes investigate link for contradictory signals', () => {
    const html = renderAlertBanner({
      anomalies: [
        { type: 'contradictory', severity: 'warning' }
      ],
      stats: { total: 1 }
    })
    expect(html).toContain('Investigate')
  })

  // ── Humanization ───────────────────────────────────────────────
  it('humanizes traffic surge without page', () => {
    const html = renderAlertBanner({
      anomalies: [
        { type: 'traffic-surge', severity: 'warning' }
      ],
      stats: { total: 1 }
    })
    expect(html).toContain('Traffic surge detected')
  })

  it('humanizes new-keyword anomaly', () => {
    const html = renderAlertBanner({
      anomalies: [
        { type: 'new-keyword', severity: 'warning', keyword: 'emerging term' }
      ],
      stats: { total: 1 }
    })
    expect(html).toContain('emerging term')
  })

  it('truncates long keyword names', () => {
    const longKeyword = 'this is a really long keyword that should be truncated'
    const html = renderAlertBanner({
      anomalies: [
        { type: 'position-drop', severity: 'critical', keyword: longKeyword }
      ],
      stats: { total: 1 }
    })
    // Should contain the truncated version (40 char + ellipsis)
    expect(html).toContain('…')
  })

  // ── Accessibility ──────────────────────────────────────────────
  it('has proper ARIA attributes', () => {
    const html = renderAlertBanner({
      anomalies: [
        { type: 'position-drop', severity: 'critical', keyword: 'test' }
      ],
      stats: { total: 1 }
    })
    expect(html).toContain('role="alert"')
    expect(html).toContain('aria-live="assertive"')
    expect(html).toContain('aria-label="Dismiss this alert"')
  })

  // ── Alert ID ───────────────────────────────────────────────────
  it('generates a data-alert-id for dismissal tracking', () => {
    const html = renderAlertBanner({
      anomalies: [
        { type: 'ctr-collapse', severity: 'warning', keyword: 'test kw' }
      ],
      stats: { total: 1 }
    })
    expect(html).toContain('data-alert-id="')
    expect(html).toContain('alert-ctr-collapse-')
  })

  // ── Hidden by default ─────────────────────────────────────────
  it('renders with display:none (client JS will show if not dismissed)', () => {
    const html = renderAlertBanner({
      anomalies: [
        { type: 'position-drop', severity: 'critical', keyword: 'test' }
      ],
      stats: { total: 1 }
    })
    expect(html).toContain('display:none')
  })

  // ── Fallback for unknown type ──────────────────────────────────
  it('handles unknown anomaly types gracefully', () => {
    const html = renderAlertBanner({
      anomalies: [
        { type: 'unknown-type', severity: 'warning', title: 'Something happened', description: 'Details here' }
      ],
      stats: { total: 1 }
    })
    expect(html).toContain('Something happened')
    expect(html).toContain('Details here')
  })
})
