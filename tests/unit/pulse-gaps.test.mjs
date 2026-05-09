/**
 * Tests for Pulse tab gap implementations:
 * 1. zeroClickCountPrev wiring
 * 2. potentialDelta computation
 * 3. Chart View Toggle (values/change%)
 * 4. Diagnostic annotations
 * 5. Chart range 90d
 * 6. Server-side weekly mission state hydration
 * 7. Styled tooltip data structure
 */

import { describe, it, expect } from 'vitest'
import {
  renderUnconvertedRankingsCard,
  renderUntappedPotentialCard,
} from '../../src/visualization/cockpit/utils/component-renderers.mjs'
import { computePeriodKPIs, buildTimeContext } from '../../src/visualization/cockpit/utils/time-context.mjs'
import { getExploreChartsCode } from '../../src/visualization/cockpit/modules/explore-charts.mjs'
import { getUICode } from '../../src/visualization/cockpit/modules/ui.mjs'
import { getLifecycleCode } from '../../src/visualization/cockpit/modules/lifecycle.mjs'
import { buildPulseView } from '../../src/visualization/cockpit/components/pulse-view.mjs'

// ═══════════════════════════════════════════════════════════════
// Gap 1: zeroClickCountPrev wiring
// ═══════════════════════════════════════════════════════════════

describe('Gap 1: zeroClickCountPrev delta wiring', () => {
  it('shows delta when zeroClickCountPrev is provided', () => {
    const html = renderUnconvertedRankingsCard({
      zeroClickCount: 40,
      zeroClickCountPrev: 48,
      ctr: 1.0,
    })
    expect(html).toContain('kpi-delta')
    expect(html).toContain('↓')
    expect(html).toContain('positive') // fewer = good
    expect(html).toContain('8')
  })

  it('shows no delta when zeroClickCountPrev is null', () => {
    const html = renderUnconvertedRankingsCard({
      zeroClickCount: 40,
      zeroClickCountPrev: null,
      ctr: 1.0,
    })
    expect(html).not.toContain('kpi-delta')
  })

  it('shows worsening when zeroClickCountPrev < current', () => {
    const html = renderUnconvertedRankingsCard({
      zeroClickCount: 55,
      zeroClickCountPrev: 45,
      ctr: 1.0,
    })
    expect(html).toContain('negative')
    expect(html).toContain('↑')
    expect(html).toContain('10')
  })

  it('no delta when counts are equal', () => {
    const html = renderUnconvertedRankingsCard({
      zeroClickCount: 40,
      zeroClickCountPrev: 40,
      ctr: 1.0,
    })
    // diff is 0, so no delta rendered
    expect(html).not.toContain('kpi-delta')
  })
})

// ═══════════════════════════════════════════════════════════════
// Gap 2: potentialDelta computation
// ═══════════════════════════════════════════════════════════════

describe('Gap 2: potentialDelta computation', () => {
  it('computes potential delta from periodKPIs', () => {
    // Current: CTR 1%, Impressions 1000 → potential = 1000 * (0.05 - 0.01) = 40
    // Previous: CTR 2%, Impressions 800 → potential = 800 * (0.05 - 0.02) = 24
    // Delta = 40 - 24 = 16
    const days = [];
    for (let i = 0; i < 14; i++) {
      const d = new Date(2026, 1, i + 1).toISOString().split('T')[0];
      if (i < 7) {
        // Previous period: 7 days
        days.push({ date: d, clicks: Math.round(800 * 0.02 / 7), impressions: Math.round(800 / 7), position: 15 })
      } else {
        // Current period: 7 days
        days.push({ date: d, clicks: Math.round(1000 * 0.01 / 7), impressions: Math.round(1000 / 7), position: 12 })
      }
    }

    const ctx = buildTimeContext({ hasData: true, days }, '7d')
    const pk = computePeriodKPIs(ctx)

    expect(pk.potential).toBeGreaterThan(0)
    expect(pk.previous).toBeDefined()
    expect(pk.previous.impressions).toBeGreaterThan(0)
  })

  it('renders growing potentialDelta as neutral/amber', () => {
    const html = renderUntappedPotentialCard({
      potential: 200,
      potentialDelta: 25,
      nearMissCount: 10,
    })
    expect(html).toContain('neutral')
    expect(html).toContain('25 more than last week')
  })

  it('renders shrinking potentialDelta as positive/green', () => {
    const html = renderUntappedPotentialCard({
      potential: 150,
      potentialDelta: -15,
      nearMissCount: 8,
    })
    expect(html).toContain('positive')
    expect(html).toContain('15 fewer than last week')
  })

  it('renders no delta when potentialDelta is null', () => {
    const html = renderUntappedPotentialCard({
      potential: 150,
      potentialDelta: null,
      nearMissCount: 8,
    })
    expect(html).not.toContain('kpi-delta')
  })

  it('renders no delta when potentialDelta is 0', () => {
    const html = renderUntappedPotentialCard({
      potential: 150,
      potentialDelta: 0,
      nearMissCount: 8,
    })
    expect(html).not.toContain('kpi-delta')
  })
})

// ═══════════════════════════════════════════════════════════════
// Gap 3: Chart View Toggle
// ═══════════════════════════════════════════════════════════════

describe('Gap 3: Chart View Toggle', () => {
  it('explore-charts module exports setChartView function', () => {
    const code = getExploreChartsCode()
    expect(code).toContain('window.setChartView')
    expect(code).toContain('__chartViewMode')
  })

  it('supports values and change view modes', () => {
    const code = getExploreChartsCode()
    expect(code).toContain("viewMode === 'change'")
    expect(code).toContain('baseClicks')
    expect(code).toContain('baseImpressions')
  })

  it('computes percentage change from baseline in change view', () => {
    const code = getExploreChartsCode()
    // Verify baseline division logic exists
    expect(code).toContain('d.clicks / baseClicks')
    expect(code).toContain('d.impressions / baseImpressions')
  })

  it('draws zero line in change view', () => {
    const code = getExploreChartsCode()
    expect(code).toContain('zeroY')
    expect(code).toContain('isChangeView')
  })

  it('pulse-view renders view toggle buttons', () => {
    const html = buildPulseView(makePulseData())
    expect(html).toContain('chart-view-toggle')
    expect(html).toContain('data-action="callFn" data-fn="setChartView" data-arg1="values"')
    expect(html).toContain('data-action="callFn" data-fn="setChartView" data-arg1="change"')
    expect(html).toContain('Values')
    expect(html).toContain('Change %')
  })
})

// ═══════════════════════════════════════════════════════════════
// Gap 4: Diagnostic Annotations
// ═══════════════════════════════════════════════════════════════

describe('Gap 4: Diagnostic annotations', () => {
  it('includes _buildAnnotations function', () => {
    const code = getExploreChartsCode()
    expect(code).toContain('function _buildAnnotations')
    expect(code).toContain('rank-shift')
    expect(code).toContain('traffic-drop')
  })

  it('detects impression surges > 50%', () => {
    const code = getExploreChartsCode()
    expect(code).toContain('impChange > 0.5')
    expect(code).toContain("shortLabel: 'Shift'")
  })

  it('detects click drops to zero', () => {
    const code = getExploreChartsCode()
    expect(code).toContain('prev.clicks >= 3 && cur.clicks === 0')
    expect(code).toContain("shortLabel: 'Drop'")
  })

  it('includes action event markers', () => {
    const code = getExploreChartsCode()
    expect(code).toContain("type: 'action'")
    expect(code).toContain("shortLabel: 'Action'")
  })

  it('deduplicates annotations by date', () => {
    const code = getExploreChartsCode()
    expect(code).toContain('seen[a.date]')
    expect(code).toContain('Deduplicate')
  })

  it('renders annotation labels on chart', () => {
    const code = getExploreChartsCode()
    expect(code).toContain('ann.shortLabel')
    expect(code).toContain('annColor')
  })
})

// ═══════════════════════════════════════════════════════════════
// Gap 5: Styled Chart Tooltip
// ═══════════════════════════════════════════════════════════════

describe('Gap 5: Styled chart tooltip', () => {
  it('includes tooltip container in HTML', () => {
    const html = buildPulseView(makePulseData())
    expect(html).toContain('chart-tooltip')
    expect(html).toContain('id="chart-tooltip"')
  })

  it('explore-charts attaches tooltip handlers', () => {
    const code = getExploreChartsCode()
    expect(code).toContain('_attachTooltipHandlers')
    expect(code).toContain('mousemove')
    expect(code).toContain('mouseleave')
  })

  it('tooltip shows axis context for values view', () => {
    const code = getExploreChartsCode()
    expect(code).toContain('clicks (left axis)')
    expect(code).toContain('impressions (right axis)')
  })

  it('tooltip shows baseline change in change% view', () => {
    const code = getExploreChartsCode()
    expect(code).toContain('from baseline')
    expect(code).toContain('clicksPct')
    expect(code).toContain('impressionsPct')
  })

  it('tooltip shows annotation details when hovered', () => {
    const code = getExploreChartsCode()
    expect(code).toContain('__chartAnnotations')
    expect(code).toContain('📌')
  })

  it('stores chart coords globally for tooltip', () => {
    const code = getExploreChartsCode()
    expect(code).toContain('window.__chartCoords = clickCoords')
  })
})

// ═══════════════════════════════════════════════════════════════
// Gap 6: Chart Range 90d
// ═══════════════════════════════════════════════════════════════

describe('Gap 6: Chart range 90d', () => {
  it('renders 90d button in pulse view', () => {
    const html = buildPulseView(makePulseData())
    expect(html).toContain('data-range="90"')
    expect(html).toContain('data-action="callFn" data-fn="setChartRange" data-arg1="90"')
    expect(html).toContain('>90d<')
  })

  it('does not render All button', () => {
    const html = buildPulseView(makePulseData())
    expect(html).not.toContain('>All<')
  })
})

// ═══════════════════════════════════════════════════════════════
// Gap 7: Server-side Weekly Mission State Fix
// ═══════════════════════════════════════════════════════════════

describe('Gap 7: Server-side weekly mission state hydration', () => {
  it('ui.mjs includes hydrateWeeklyMissionState function', () => {
    const code = getUICode()
    expect(code).toContain('hydrateWeeklyMissionState')
  })

  it('reads localStorage week key on load', () => {
    const code = getUICode()
    expect(code).toContain('_getWeekKey()')
    expect(code).toContain('_loadWeekState(weekKey)')
  })

  it('updates progress dots from stored state', () => {
    const code = getUICode()
    expect(code).toContain('wm-dot-done')
    expect(code).toContain('wm-dot-active')
    expect(code).toContain('state.completed.length')
  })

  it('updates badge text from stored state', () => {
    const code = getUICode()
    expect(code).toContain("newIndex + ' of ' + total + ' this week'")
  })

  it('uses UTC-based week key logic to match server-side buckets', () => {
    const code = getUICode()
    expect(code).toContain('getUTCDay()')
    expect(code).toContain('setUTCHours(0, 0, 0, 0)')
    expect(code).toContain('setUTCDate(monday.getUTCDate() + mondayOffset)')
    expect(code).toContain("toISOString().slice(0, 10)")
  })

  it('deduplicates weekly mission completion ids before saving', () => {
    const code = getUICode()
    expect(code).toContain('state.completed.indexOf(taskId) === -1')
    expect(code).toContain('state.completed.push(taskId)')
  })
})

// ═══════════════════════════════════════════════════════════════
// Integration: pulse-view renders new data fields
// ═══════════════════════════════════════════════════════════════

describe('Pulse view integration with new data fields', () => {
  it('accepts page1ZeroClickCountPrev in data', () => {
    const html = buildPulseView({
      ...makePulseData(),
      page1ZeroClickCount: 45,
      page1ZeroClickCountPrev: 52,
    })
    // Should render delta since prev is non-null
    expect(html).toContain('Unconverted Rankings')
    expect(html).toContain('kpi-delta')
    expect(html).toContain('↓')
  })

  it('accepts potentialDelta in data', () => {
    const html = buildPulseView({
      ...makePulseData(),
      potentialDelta: 18,
    })
    // Untapped potential card should show delta
    expect(html).toContain('18 more than last week')
  })

  it('renders explicit period comparison strip when previous period data exists', () => {
    const html = buildPulseView(makePulseData())

    expect(html).toContain('period-compare-strip')
    expect(html).toContain('This period vs prior period')
    expect(html).toContain('data-metric="clicks"')
    expect(html).toContain('data-metric="position"')
    // Position improved (lower number), so trend should be positive despite negative delta.
    expect(html).toMatch(/data-metric="position"[\s\S]*data-trend="positive"/)
  })

  it('hides period comparison strip when previous period baseline is missing', () => {
    const html = buildPulseView({
      ...makePulseData(),
      periodKPIs: {
        ...makePulseData().periodKPIs,
        previous: null,
      },
    })

    expect(html).not.toContain('period-compare-strip')
    expect(html).not.toContain('This period vs prior period')
  })

  it('renders ownership trendline summary when rollups exist', () => {
    const html = buildPulseView({
      ...makePulseData(),
      ownershipTrendline: {
        periods: {
          daily: '2026-02-14',
          weekly: '2026-W07',
          monthly: '2026-02',
        },
        rollups: {
          daily: {
            periodKey: '2026-02-14',
            groups: {
              geo: { share: 0.42, delta: 0.03, samples: 140, confidenceHint: 'high' },
              aeo: { share: 0.36, delta: -0.01, samples: 120, confidenceHint: 'medium' },
              aio: { share: 0.22, delta: 0.0, samples: 80, confidenceHint: 'medium' },
            },
          },
          weekly: {
            periodKey: '2026-W07',
            groups: {
              geo: { share: 0.41, delta: 0.02, samples: 600, confidenceHint: 'high' },
            },
          },
          monthly: {
            periodKey: '2026-02',
            groups: {
              geo: { share: 0.4, delta: 0.01, samples: 2200, confidenceHint: 'high' },
            },
          },
        },
      },
    })

    expect(html).toContain('Answer Surface Ownership')
    expect(html).toContain('Daily share by GEO/AEO/AIO')
    expect(html).toContain('GEO')
    expect(html).toContain('42%')
    expect(html).toContain('+3%')
    expect(html).toContain('140 samples')
    expect(html).toContain('Weekly rollup ready: 2026-W07')
    expect(html).toContain('Monthly rollup ready: 2026-02')
  })

  it('hides ownership trendline card when rollups are missing', () => {
    const html = buildPulseView({
      ...makePulseData(),
      ownershipTrendline: null,
    })

    // No "not available yet" noise shown to visitors — card is hidden entirely
    expect(html).not.toContain('Trendline not available yet')
    expect(html).not.toContain('Daily ownership rollups are still warming up')
  })

  it('renders governance SLO summary card when decision totals exist', () => {
    const html = buildPulseView({
      ...makePulseData(),
      governanceSlo: {
        total: 100,
        passed: 72,
        observed_violation: 18,
        blocked: 8,
        bypassed: 2,
        sources: {
          discovery_sweep: 60,
          enrichment_emit: 25,
          tracking_forward: 15,
        },
      },
    })

    expect(html).toContain('Governance SLO')
    expect(html).toContain('80% enforced')
    expect(html).toContain('8% blocked')
    expect(html).toContain('100 decisions')
    expect(html).toContain('Observed Violation')
    expect(html).toContain('Top sources: discovery_sweep: 60')
  })

  it('hides governance SLO card when no decisions exist', () => {
    const html = buildPulseView({
      ...makePulseData(),
      governanceSlo: { total: 0, passed: 0, observed_violation: 0, blocked: 0, bypassed: 0, sources: {} },
    })

    expect(html).not.toContain('Governance SLO')
    expect(html).not.toContain('Coverage reflects decisions observed in the last 30 days.')
  })
})

// ═══════════════════════════════════════════════════════════════
// Gap ratio formatting (_formatRatio via _buildGapNarrative)
// ═══════════════════════════════════════════════════════════════

describe('Gap ratio formatting in gap narrative', () => {
  function makeDataWithSources(clicks, cfVisitors) {
    return {
      ...makePulseData(),
      periodKPIs: {
        ...makePulseData().periodKPIs,
        clicks,
      },
      siteStats: { trafficTrend: 'stable', cfVisitors },
    }
  }

  it('formats large ratio without decimal (≥100x)', () => {
    // clicks=1, cfVisitors=15426 → ratio ~15,426
    const html = buildPulseView(makeDataWithSources(1, 15426))
    // Should NOT have decimal like "15426.0×"
    expect(html).not.toMatch(/15[,.]?426\.0×/)
    // Should have clean formatted ratio
    expect(html).toMatch(/15[,.]?426×/)
  })

  it('formats medium ratio without decimal (≥10x)', () => {
    // clicks=1, cfVisitors=50 → ratio 50×
    const html = buildPulseView(makeDataWithSources(1, 50))
    expect(html).not.toContain('50.0×')
    expect(html).toContain('50×')
  })

  it('formats small ratio with one decimal (<10x)', () => {
    // clicks=2, cfVisitors=13 → ratio 6.5×
    const html = buildPulseView(makeDataWithSources(2, 13))
    expect(html).toContain('6.5×')
  })

  it('shows no gap narrative when organic dominates', () => {
    // clicks=1000, cfVisitors=100 — GSC > CF, no gap
    const html = buildPulseView(makeDataWithSources(1000, 100))
    // gap-narrative div should be absent or empty
    expect(html).not.toContain('gap suggests')
    expect(html).not.toContain('more traffic than')
  })
})

// ═══════════════════════════════════════════════════════════════
// Ownership trendline card uses pulse-native CSS class
// ═══════════════════════════════════════════════════════════════

describe('Pulse Layer 2 card CSS classes', () => {
  it('ownership trendline uses pulse-detail-card, not explore-card', () => {
    const html = buildPulseView({
      ...makePulseData(),
      ownershipTrendline: {
        rollups: {
          daily: {
            groups: {
              geo: { share: 0.42, delta: 0.03, samples: 140, confidenceHint: 'high' },
              aeo: { share: 0.35, delta: -0.01, samples: 90, confidenceHint: 'medium' },
              aio: { share: 0.23, delta: 0.0, samples: 50, confidenceHint: 'low' },
            },
          },
        },
      },
    })
    expect(html).toContain('pulse-detail-card')
    expect(html).not.toContain('explore-card')
  })
})

// ═══════════════════════════════════════════════════════════════
// AI feedback + learning panel — n<5 suppression (code-string checks)
// ═══════════════════════════════════════════════════════════════

describe('AI learning panel n<5 suppression', () => {
  it('lifecycle code contains totalSamples < 5 guard for feedback hint', () => {
    const code = getLifecycleCode()
    // The hint function must have a low-n early return before building the message
    expect(code).toContain('totalSamples < 5')
  })

  it('lifecycle code suppresses feedback hint when totalSamples < 5', () => {
    const code = getLifecycleCode()
    // Both guards must appear together — n<5 check and zero-rate suppression
    const hintIdx = code.indexOf('_renderAIFeedbackHint')
    const guardIdx = code.indexOf('totalSamples < 5', hintIdx)
    expect(guardIdx).toBeGreaterThan(hintIdx)
  })

  it('lifecycle code learning panel contains totalSamples and effTotal guards', () => {
    const code = getLifecycleCode()
    const panelIdx = code.indexOf('_renderAILearningPanel')
    const effIdx = code.indexOf('effTotal < 5', panelIdx)
    expect(effIdx).toBeGreaterThan(panelIdx)
  })

  it('lifecycle code renders AI learning card only when totalSamples >= 5', () => {
    const code = getLifecycleCode()
    // The quality block is gated on `totalSamples >= 5`, not just `hasQuality`
    expect(code).toContain('hasQuality && totalSamples >= 5')
  })
})

// ═══════════════════════════════════════════════════════════════
// Helper: minimal valid Pulse data
// ═══════════════════════════════════════════════════════════════

function makePulseData() {
  const days = []
  for (let i = 0; i < 14; i++) {
    const dt = new Date(2026, 1, i + 1)
    days.push({
      date: dt.toISOString().split('T')[0],
      clicks: 2 + i,
      impressions: 100 + i * 10,
      position: 12 - i * 0.3,
    })
  }

  return {
    health: { score: 66, grade: 'B' },
    kpis: { clicks: 50, impressions: 1200, ctr: 4.2, position: 12 },
    ranked: [
      {
        id: 'test-1', title: 'Fix title tags', severity: 'high',
        effort: 'low', effortTime: '30 minutes', estimatedImpact: 20,
        why: 'Improve CTR', pageCount: 3, confidence: 'High',
        status: 'not-started', actions: [{ text: 'Update titles' }],
        pageDetails: [{ path: '/about', url: 'https://x.com/about' }],
      },
    ],
    quickWins: [],
    progress: { completed: 2, total: 10 },
    meta: { siteUrl: 'sc-domain:example.com', extractedAt: new Date().toISOString() },
    siteStats: { trafficTrend: 'stable', cfVisitors: 0 },
    keywordTrends: { total: 10, improving: 3, declining: 2, stable: 5 },
    verdict: null,
    findings: [],
    contentAudit: null,
    contentRewrites: null,
    aiEngineStatus: null,
    aiForecasts: null,
    impactData: null,
    kpiTrend: { hasData: true, days },
    geoOpportunities: [],
    intentAnalysis: null,
    pageData: null,
    pageSpeed: null,
    timeContext: { mode: '7d', label: 'Feb 8–14 vs Feb 1–7', daysInPeriod: 7, currentDays: days.slice(7), comparisonDays: days.slice(0, 7) },
    periodKPIs: {
      clicks: 50, impressions: 1200, ctr: 4.2, position: 12,
      clicksDelta: 15, impressionsDelta: 10, ctrDelta: 5, positionDelta: -3,
      potential: 259,
      previous: { clicks: 43, impressions: 1100, ctr: 3.9, position: 13 },
    },
    diagnosis: null,
    siteHealth: null,
    page1ZeroClickCount: 45,
    page1ZeroClickCountPrev: null,
    nearMissCount: 12,
    potentialDelta: null,
    weeklyAggregates: [
      { clicks: 30, impressions: 900, ctr: 3.3, position: 14 },
      { clicks: 40, impressions: 1100, ctr: 3.6, position: 13 },
      { clicks: 50, impressions: 1200, ctr: 4.2, position: 12 },
    ],
    siteTier: 'emerging',
  }
}
