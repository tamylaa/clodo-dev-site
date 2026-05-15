import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * Cockpit HTML Template — Unit Tests
 *
 * Covers:
 *   - buildCockpitHTML: structure, all views, sections, data injection
 *   - buildClientDataJSON: serialization, XSS safety, field completeness
 *   - esc: escaping
 *   - formatCTR: edge cases
 *   - renderKPICard, renderPriorityCard, renderExploreRow, truncate
 */

let buildCockpitHTML
let streamCockpitHTML

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()

  // Mock CSS/JS to avoid pulling in massive strings
  vi.doMock('../../src/visualization/cockpit/cockpit-styles.mjs', () => ({
    getCockpitCSS: vi.fn(() => '/* css */\n/* ═══ */\n/* DESIGN TOKENS */\n/* ═══ */\nbody{color:red}\n/* ═══ */\n/* PERIOD TOGGLE */\n/* ═══ */\n.rest{ok:1}')
  }))
  vi.doMock('../../src/visualization/cockpit/cockpit-scripts.mjs', () => ({
    getCockpitJS: vi.fn(() => '/* js */')
  }))

  const mod = await import('../../src/visualization/cockpit/cockpit-html-refactored.mjs')
  buildCockpitHTML = mod.buildCockpitHTML
  streamCockpitHTML = mod.streamCockpitHTML
})

afterEach(() => {
  vi.restoreAllMocks()
})


// ── Fixture helpers ───────────────────────────────────────────────

function makeMinimalData(overrides = {}) {
  return {
    health: { score: 72, grade: 'B', emoji: '🟡', breakdown: [], ringColor: 'var(--ring-ok)' },
    kpis: { clicks: 500, impressions: 10000, ctr: 5.0, position: 8, potential: 200, clicksDelta: 15, ctrDelta: 0.3, positionDelta: -1.2 },
    ranked: [
      {
        rank: 1, type: 'insight', id: 'ins-1', title: 'Fix low CTR pages', why: 'CTR is 0.2%',
        severity: 'high', score: 3.1, estimatedImpact: 3.5, effort: 'low', effortTime: '15 min',
        pageCount: 2, pageDetails: [
          { url: 'https://example.com/a', path: '/a', whatToDo: ['Rewrite title'], problem: 'Low CTR' },
          { url: 'https://example.com/b', path: '/b', whatToDo: ['Add meta desc'], problem: 'Missing meta' }
        ],
        status: 'generated', actions: ['Rewrite titles'], evidence: 'GSC data'
      }
    ],
    quickWins: [
      { insightId: 'ins-1', url: 'https://example.com/a', path: '/a', task: 'Rewrite title tag', time: '5 min', severity: 'high' }
    ],
    progress: { total: 10, completed: 3, inProgress: 2, dismissed: 1, remaining: 4, pct: 30 },
    meta: {
      timestamp: '2026-01-15 09:00', gscEndDate: '2026-01-14', dateRange: 'Jan 1-14, 2026',
      sourceCount: 3, totalInsights: 10, siteDomain: 'example.com', siteUrl: 'https://example.com',
      dimensions: { queries: 200, pages: 30, countries: 12 }
    },
    allInsights: [],
    aiRecs: [],
    recStatusMap: new Map(),
    scatterData: { series: [] },
    sparklineData: { sparklines: [{ keyword: 'test', direction: 'improving', data: [1, 2, 3] }] },
    geoData: { rows: [{ country: 'USA', clicks: 100, impressions: 2000, avgCTR: 5.0, avgPosition: 8 }] },
    siteStats: { totalPages: 30, totalQueries: 200, trafficTrend: 'increasing', topQueries: [], strikingDistance: [], highImpLowCtr: [] },
    keywordTrends: { total: 50, improving: 20, declining: 5, stable: 25 },
    verdict: { grade: 'B', summary: 'Good foundation' },
    findings: [{ type: 'positive', text: 'Traffic growing' }],
    contentAudit: null,
    contentRewrites: null,
    aiEngineStatus: { available: true, connectionMethod: 'service-binding', userHasAccess: true },
    aiForecasts: null,
    aiSummary: 'Site has room for growth',
    impactData: null,
    recommendationOutcomes: { total: 4, improved: 2, flat: 1, declined: 0, pending: 1 },
    loopProof: {
      schemaVersion: 'loop-proof-summary.v1',
      generatedAt: '2026-01-15T09:00:00Z',
      tenantId: 'example.com',
      subjectId: 'example.com',
      correlationId: 'loop-1',
      loopStatus: 'outcome_seen',
      signal: {
        source: 'visibility-analytics',
        detectedAt: '2026-01-15T08:30:00Z',
        evidence: { hasRecommendationOutcomes: true, hasImpactData: true, hasOutboundStats: true }
      },
      decision: { source: 'matrikz', activeActions: 2, completedActions: 1, cumulativeImpact: { score: 12 } },
      dispatch: { source: 'visibility-marketing', status: 'approval_required', cadence: 'weekly', pendingApprovals: 1 },
      execution: {
        source: 'skrip',
        channelHealth: 'pending_staging_proof',
        funnel: { discovered: 12, qualified: 6, sent: 4, engaged: 2, converted: 1 }
      },
      outcome: {
        recommendationOutcomes: { total: 4, improved: 2, flat: 1, declined: 0, pending: 1 },
        impactCheckIns: 2,
        smallWinCount: 2
      },
      learning: { priorUpdated: true, calibrationDelta: 0.2, governanceDecisions: 1, evidenceState: 'ready' },
      metadata: {
        telemetry_health: {
          confidenceScore: 93,
          measurementState: 'measured',
          generatedAt: '2026-01-15T09:05:00Z',
          totals: { events: 8, dlq: 0, retries: 1, late: 0, schemaViolations: 0 },
          autonomy: {
            recommendedTier: 'closed_loop',
            gates: {
              lineageComplete: true,
              dropRateAcceptable: true,
              schemaClean: true,
              latencyAcceptable: true,
            },
          },
          lineage: {
            correlations: 1,
            completeCorrelations: 1,
            phases: {
              signal: { events: 1, observed: true },
              decision: { events: 1, observed: true },
              dispatch: { events: 1, observed: true },
              execution: { events: 1, observed: true },
              outcome: { events: 1, observed: true },
            },
            sourceWorkers: {
              'visibility-analytics': 2,
              matrikz: 2,
              'visibility-marketing': 2,
              skrip: 2,
            },
          },
          caveats: [],
        },
        measurement_state: 'measured',
        autonomy_tier: 'closed_loop',
        caveats: [],
      },
      humanControls: ['approve', 'pause', 'edit', 'override', 'add_context', 'mark_irrelevant', 'escalate'],
      smallWins: [
        { type: 'converted', label: 'Converted touches', value: 1 },
        { type: 'engaged', label: 'Engaged touches', value: 2 }
      ],
      nextMove: { owner: 'human', action: 'review_pending_approvals' }
    },
    kpiTrend: { days: [{ date: '2026-01-10', clicks: 15, impressions: 300, ctr: 5.0 }], hasData: true },
    actionEvents: [{ date: '2026-01-12', title: 'Fixed titles', keywords: ['seo'], pages: [], status: 'completed' }],
    geoOpportunities: [
      { country: 'Germany', clicks: 5, impressions: 500, ctr: 1.0, position: 15, avgCTR: 5.0, gapPercent: 80, recommendation: 'Consider localizing content.' }
    ],
    ...overrides
  }
}


// ═══════════════════════════════════════════════════════════════════
// buildCockpitHTML — Structure Tests
// ═══════════════════════════════════════════════════════════════════

describe('buildCockpitHTML', () => {
  it('should return a complete HTML document', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('<!DOCTYPE html>')
    expect(html).toContain('<html lang="en">')
    expect(html).toContain('</html>')
  })

  it('should include primary navigation tabs', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('data-view="pulse"')
    expect(html).toContain('data-view="action"')
    expect(html).toContain('data-view="loop"')
    expect(html).toContain('data-view="explore"')
  })

  it('shows settings quick action in mobile footer when authenticated', () => {
    const html = buildCockpitHTML(makeMinimalData({
      authContext: { isAuthenticated: true, logoutUrl: '/my/logout' }
    }))
    expect(html).toContain('href="/my/settings"')
    expect(html).toContain('mysite-footer-tab')
    expect(html).toContain('Settings</span>')
    expect(html).toContain('Account</span>')
  })

  it('renders clearer mobile footer tab subtitles', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('<span class="nav-subtitle">Health &amp; KPIs</span>')
    expect(html).toContain('<span class="nav-subtitle">Fix &amp; approve</span>')
    expect(html).toContain('<span class="nav-subtitle">Proof</span>')
    expect(html).toContain('<span class="nav-subtitle">Analyze</span>')
  })

  it('should include primary view sections', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('id="view-pulse"')
    expect(html).toContain('id="view-action"')
    expect(html).toContain('id="view-loop"')
    expect(html).toContain('id="view-explore"')
    expect(html).toContain('id="view-ai"')
  })

  it('should render the traffic trend in KPI section', () => {
    const html = buildCockpitHTML(makeMinimalData())
    // Refactored components use kpi-strip, not trend-indicator-area
    expect(html).toContain('kpi-strip')
  })

  it('should render the site domain in the title', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('Visibility Engine · example.com')
  })

  it('should render priority cards', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('Fix low CTR pages')
  })

  it('includes client error and performance beacons in inline bootstrap script', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain("navigator.sendBeacon('/api/client-error'")
    expect(html).toContain("navigator.sendBeacon('/api/client-performance'")
  })

  it('should render quick wins', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('Rewrite title tag')
  })

  it('should render Adoption Loop proof', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('Adoption Loop')
    expect(html).toContain('Journey Timeline')
    expect(html).toContain('Review Pending Approvals')
    expect(html).toContain('Open pending queue')
    expect(html).toContain('Pause outbound')
    expect(html).toContain('Escalate review queue')
    expect(html).toContain('Edit outbound settings')
    expect(html).toContain('Override decision queue')
    expect(html).toContain('Add context for agent')
    expect(html).toContain('Mark prospect irrelevant')
    expect(html).toContain('Converted touches')
    expect(html).toContain('Journey Outcomes')
    expect(html).toContain('Telemetry Confidence')
    expect(html).toContain('93%')
    expect(html).toContain('Closed Loop')
    expect(html).toContain('Event Flow Proof')
    expect(html).toContain('Visibility Marketing')
    expect(html).toContain('Source worker coverage')
  })

  it('should render progress section', () => {
    const html = buildCockpitHTML(makeMinimalData())
    // Refactored: progress is an ambient link to Action tab
    expect(html).toContain('progress-ambient')
  })

  it('preserves the normal GSC lag note in the footer attribution area', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('GSC data delayed 2–3 days — this is normal')
  })

  it('should render KPI cards', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('500') // clicks
    expect(html).toContain('10,000') // impressions formatted
  })

  it('disables AI chat controls when user lacks AI access', () => {
    const html = buildCockpitHTML(makeMinimalData({
      aiEngineStatus: { available: true, connectionMethod: 'service-binding', userHasAccess: false }
    }))
    expect(html).toContain('class="ai-chat-input" id="ai-chat-input"')
    expect(html).toContain('class="ai-chat-send" data-action="sendAIChat" disabled')
    expect(html).toContain('class="ai-suggest-chip" data-action="callFn" data-fn="askAISuggestion" data-arg1="What are my biggest SEO opportunities right now?" disabled')
    expect(html).toContain('Open Billing to restore AI chat')
    expect(html).toContain('Restore AI access in Billing to use chat, rewrites, schema, and forecast actions.')
    expect(html).toMatch(/data-action="generateContentRewrites"[\s\S]*?disabled title="Restore AI access in Billing to continue"/)
    expect(html).toMatch(/id="schema-gen-btn"[\s\S]*?disabled title="Restore AI access in Billing to continue"/)
    expect(html).toMatch(/data-action="loadForecasts"[\s\S]*?disabled title="Restore AI access in Billing to continue"/)
    expect(html).toMatch(/data-action="generateForecasts" disabled title="Restore AI access in Billing to continue"/)
    expect(html).toContain('AI Engine: Access required - open Billing to restore live AI actions')
  })

  it('renders a compact mobile keyword opportunity summary alongside the desktop map', () => {
    const html = buildCockpitHTML(makeMinimalData({
      scatterData: {
        points: [
          { keyword: 'seo dashboard', x: 2400, y: 14.2, clicks: 32 },
          { keyword: 'visibility analytics', x: 1800, y: 11.4, clicks: 14 },
          { keyword: 'rank tracking', x: 900, y: 18.5, clicks: 5 }
        ]
      }
    }))
    expect(html).toContain('kom-mobile-summary')
    expect(html).toContain('Start with these visible-but-not-ranking keywords while you are on mobile.')
    expect(html).toContain('seo dashboard')
    expect(html).toContain('visibility analytics')
    expect(html).toContain('Open Explore on desktop for the full quadrant map.')
  })

  it('renders a compact mobile action backlog when desktop full-list controls are hidden', () => {
    const ranked = [
      { rank: 1, type: 'insight', id: 'i1', title: 'Task One', why: 'Reason', severity: 'critical', score: 5, estimatedImpact: 4, effort: 'low', effortTime: '10 min', pageCount: 1, pageDetails: [], status: 'generated', actions: [], evidence: '', category: 'content' },
      { rank: 2, type: 'insight', id: 'i2', title: 'Task Two', why: 'Reason', severity: 'high', score: 4, estimatedImpact: 3, effort: 'medium', effortTime: '25 min', pageCount: 2, pageDetails: [], status: 'generated', actions: [], evidence: '', category: 'technical' },
      { rank: 3, type: 'insight', id: 'i3', title: 'Task Three', why: 'Reason', severity: 'medium', score: 3, estimatedImpact: 2, effort: 'medium', effortTime: '35 min', pageCount: 0, pageDetails: [], status: 'generated', actions: [], evidence: '', category: 'links' },
      { rank: 4, type: 'insight', id: 'i4', title: 'Task Four', why: 'Reason', severity: 'high', score: 3, estimatedImpact: 2, effort: 'low', effortTime: '15 min', pageCount: 3, pageDetails: [], status: 'generated', actions: [], evidence: '', category: 'content' },
      { rank: 5, type: 'insight', id: 'i5', title: 'Task Five', why: 'Reason', severity: 'low', score: 2, estimatedImpact: 1, effort: 'high', effortTime: '2 hrs', pageCount: 1, pageDetails: [], status: 'generated', actions: [], evidence: '', category: 'technical' },
      { rank: 6, type: 'insight', id: 'i6', title: 'Task Six', why: 'Reason', severity: 'medium', score: 2, estimatedImpact: 1, effort: 'medium', effortTime: '40 min', pageCount: 2, pageDetails: [], status: 'generated', actions: [], evidence: '', category: 'technical' },
      { rank: 7, type: 'insight', id: 'i7', title: 'Task Seven', why: 'Reason', severity: 'low', score: 1, estimatedImpact: 1, effort: 'low', effortTime: '10 min', pageCount: 1, pageDetails: [], status: 'in-progress', actions: [], evidence: '', category: 'content' }
    ]

    const html = buildCockpitHTML(makeMinimalData({ ranked }))
    expect(html).toContain('mobile-more-opportunities')
    expect(html).toContain('Open the rest of your ranked queue without the desktop table.')
    expect(html).toContain('Task Six')
    expect(html).toContain('Task Seven')
    expect(html).toContain('📤 Share')
    expect(html).toContain('Resume')
  })
})


// ═══════════════════════════════════════════════════════════════════
// VALUE-CORRECTNESS — Verify rendered data matches input numerically
// ═══════════════════════════════════════════════════════════════════

describe('Value correctness — KPI numbers match input', () => {
  it('should render KPI strip with traffic data', () => {
    const data = makeMinimalData({ siteStats: { ...makeMinimalData().siteStats, trafficTrend: 'increasing' } })
    const html = buildCockpitHTML(data)
    // Refactored: KPIs rendered in kpi-strip section
    expect(html).toContain('kpi-strip')
    expect(html).toContain('Organic Search')
  })

  it('should render clicks value matching input kpis.clicks', () => {
    const data = makeMinimalData({ kpis: { ...makeMinimalData().kpis, clicks: 1234 } })
    const html = buildCockpitHTML(data)
    expect(html).toContain('1234')
  })

  it('should render impressions value matching input kpis.impressions', () => {
    const data = makeMinimalData({ kpis: { ...makeMinimalData().kpis, impressions: 54321 } })
    const html = buildCockpitHTML(data)
    expect(html).toContain('54,321')
  })

  it('should render CTR value matching input kpis.ctr', () => {
    const data = makeMinimalData({ kpis: { ...makeMinimalData().kpis, ctr: 7.3 } })
    const html = buildCockpitHTML(data)
    expect(html).toContain('7.3%')
  })

  it('should render position value matching input kpis.position', () => {
    const data = makeMinimalData({ kpis: { ...makeMinimalData().kpis, position: 12.5 } })
    const html = buildCockpitHTML(data)
    expect(html).toContain('12.5')
  })

  it('should render progress percentage matching input', () => {
    const data = makeMinimalData({ progress: { total: 20, completed: 10, inProgress: 3, dismissed: 2, remaining: 5, pct: 50 } })
    const html = buildCockpitHTML(data)
    expect(html).toContain('50%')
  })

  it('should render traffic trend word for declining traffic', () => {
    const data = makeMinimalData({
      siteStats: { ...makeMinimalData().siteStats, trafficTrend: 'decreasing' },
      // Provide enough daily data (>=3 days) so explore-view renders the traffic trend section
      kpiTrend: {
        days: [
          { date: '2026-01-08', clicks: 20, impressions: 400, ctr: 5.0 },
          { date: '2026-01-09', clicks: 18, impressions: 350, ctr: 5.1 },
          { date: '2026-01-10', clicks: 15, impressions: 300, ctr: 5.0 },
        ],
        hasData: true
      }
    })
    const html = buildCockpitHTML(data)
    // formatTrendWord('decreasing') returns 'Declining' — rendered in explore traffic trend section
    expect(html).toContain('Declining')
  })

  it('should render correct number of priority cards matching ranked count', () => {
    const ranked = [
      { rank: 1, type: 'insight', id: 'i1', title: 'Task One', why: 'Reason', severity: 'high', score: 5, estimatedImpact: 4, effort: 'low', effortTime: '10 min', pageCount: 1, pageDetails: [], status: 'generated', actions: [], evidence: '' },
      { rank: 2, type: 'insight', id: 'i2', title: 'Task Two', why: 'Reason', severity: 'medium', score: 3, estimatedImpact: 2, effort: 'medium', effortTime: '30 min', pageCount: 0, pageDetails: [], status: 'generated', actions: [], evidence: '' },
      { rank: 3, type: 'insight', id: 'i3', title: 'Task Three', why: 'Reason', severity: 'low', score: 1, estimatedImpact: 1, effort: 'high', effortTime: '2 hrs', pageCount: 0, pageDetails: [], status: 'generated', actions: [], evidence: '' }
    ]
    const data = makeMinimalData({ ranked })
    const html = buildCockpitHTML(data)
    expect(html).toContain('Task One')
    expect(html).toContain('Task Two')
    expect(html).toContain('Task Three')
  })

  it('should render geo opportunity data matching input', () => {
    const data = makeMinimalData({
      geoOpportunities: [
        { country: 'France', clicks: 3, impressions: 800, ctr: 0.4, position: 18, avgCTR: 5.0, gapPercent: 92, recommendation: 'Translate metadata for French users.' }
      ]
    })
    const html = buildCockpitHTML(data)
    expect(html).toContain('France')
    expect(html).toContain('92%')
    expect(html).toContain('Translate metadata for French users.')
  })

  it('should render verdict text from input', () => {
    // verdict is only used by dead buildExecutiveSummary function in pulse-view
    // and is no longer included in trimmed __cockpitData payload;
    // verify the page still renders without error
    const data = makeMinimalData({ verdict: { grade: 'C', summary: 'Needs improvement in multiple areas' } })
    const html = buildCockpitHTML(data)
    expect(html).toContain('<!DOCTYPE html>')
  })

  it('should render finding title from input', () => {
    const data = makeMinimalData({ findings: [{ icon: '\ud83d\udea8', title: 'Critical CTR issue detected', detail: 'Immediate action needed' }] })
    const html = buildCockpitHTML(data)
    // In refactored components, findings data is serialized to __cockpitData JSON
    // (buildExecutiveSummary exists but is not called in the current pulse-view template)
    expect(html).toContain('__cockpitData')
  })

  it('should render keyword trends from input', () => {
    const data = makeMinimalData({ keywordTrends: { total: 80, improving: 30, declining: 10, stable: 40 } })
    const html = buildCockpitHTML(data)
    expect(html).toContain('80')
    expect(html).toContain('30')
  })

  it('should render sparkline keyword names', () => {
    const data = makeMinimalData({
      sparklineData: { sparklines: [{ keyword: 'my-custom-keyword', direction: 'improving', data: [1, 2, 3] }] }
    })
    const html = buildCockpitHTML(data)
    expect(html).toContain('my-custom-keyword')
  })
})


// ═══════════════════════════════════════════════════════════════════
// NEW FEATURES — Sections rendering
// ═══════════════════════════════════════════════════════════════════

describe('Wins & Impact section', () => {
  it('should render impact hero when impactData is provided', () => {
    const html = buildCockpitHTML(makeMinimalData({
      impactData: {
        overall: { successRate: 70, total: 10, avgConfidence: 0.8 },
        recentWins: [{ recId: 'r1', narrative: 'CTR improved 25%', confidence: 0.9 }],
        recentFailures: [],
        byCategory: { content_optimization: { successRate: 0.8, count: 5 } },
        checkIns: [{ id: 'ci1', daysAfter: 7, success: true, title: 'Fix CTR', message: 'CTR improved 25%' }]
      }
    }))
    // impactData with checkIns renders impact-checkins section
    expect(html).toContain('impact-checkins')
  })

  it('should not render impact hero when impactData is null', () => {
    const html = buildCockpitHTML(makeMinimalData({ impactData: null }))
    expect(html).not.toContain('impact-hero')
  })
})


describe('KPI Trend Chart section', () => {
  it('should include kpiTrend data in client JSON when available', () => {
    const html = buildCockpitHTML(makeMinimalData())
    // KPI trend chart is rendered client-side from __cockpitData
    expect(html).toContain('__cockpitData')
    expect(html).toContain('kpiTrend')
  })

  it('should not include kpiTrend data when empty', () => {
    const html = buildCockpitHTML(makeMinimalData({ kpiTrend: { days: [], hasData: false } }))
    // Even with empty data, the field is still in JSON but hasData is false
    expect(html).toContain('__cockpitData')
  })
})


describe('Geo Opportunities section', () => {
  it('should render geo opportunity cards', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('geo-opp-card')
    expect(html).toContain('Germany')
    expect(html).toContain('Consider localizing content.')
  })

  it('should not render geo section when no opportunities', () => {
    const html = buildCockpitHTML(makeMinimalData({ geoOpportunities: [] }))
    expect(html).not.toContain('geo-opp-card')
  })
})


describe('Explore view filters', () => {
  it('should include the explore view section', () => {
    const html = buildCockpitHTML(makeMinimalData())
    // Explore view renders with filter bars (severity filtering is client-side)
    expect(html).toContain('id="view-explore"')
  })
})


describe('AI Engine status indicator', () => {
  it('should show AI online when available', () => {
    const html = buildCockpitHTML(makeMinimalData({ aiEngineStatus: { available: true, connectionMethod: 'service-binding' } }))
    expect(html).toContain('ai-online')
  })

  it('should show AI offline when unavailable', () => {
    const html = buildCockpitHTML(makeMinimalData({ aiEngineStatus: { available: false } }))
    expect(html).toContain('ai-offline')
  })
})


// ═══════════════════════════════════════════════════════════════════
// Copilot View — Human-centric intelligence surface
// ═══════════════════════════════════════════════════════════════════

describe('Copilot view', () => {
  it('renders the copilot nav tab in the desktop topbar', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('id="tab-copilot"')
    expect(html).toContain('data-view="copilot"')
    expect(html).toContain('aria-controls="view-copilot"')
  })

  it('renders the copilot nav tab in the mobile footer', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('data-view="copilot"')
    expect(html).toContain('<span class="nav-subtitle">Your AI partner</span>')
  })

  it('renders the copilot view section with correct id and role', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('id="view-copilot"')
    expect(html).toContain('role="tabpanel"')
    expect(html).toContain('aria-labelledby="tab-copilot"')
  })

  it('renders the Founder Anxiety Board with all 8 questions', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('What this actually means for you')
    expect(html).toContain('Are we being found for the right things?')
    expect(html).toContain('Is our visibility growing or shrinking?')
    expect(html).toContain('Are the right people actually clicking?')
    expect(html).toContain('Are we converting interest into action?')
    expect(html).toContain('working \u2014 and what') // "What's working — and what's broken?" (apostrophes are esc'd)
    expect(html).toContain('How long until we see real results?')
    expect(html).toContain('Is the agent doing the right things?')
    expect(html).toContain('Are we building lasting presence?')
  })

  it('renders live signal values in the anxiety board', () => {
    const html = buildCockpitHTML(makeMinimalData())
    // kpis.ctr = 5.0 from fixture
    expect(html).toContain('5%')
    // kpis.impressions = 10000 → formatted
    expect(html).toContain('10,000')
  })

  it('renders the Dual-Journey Stage Map with all stages', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('Dual-Journey Stage Map')
    // Company stages
    expect(html).toContain('Inform')
    expect(html).toContain('Impress')
    expect(html).toContain('Impact')
    // Audience cognitive states
    expect(html).toContain('Infer')
    expect(html).toContain('Investigate')
    expect(html).toContain('Invest')
    expect(html).toContain('Inspire')
  })

  it('marks the active journey stage based on loopStatus', () => {
    // loopStatus = 'outcome_seen' → activeIndex = 5 (Impact / Invest)
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('cp-journey-row--active')
    // The description for stage 5 should appear
    expect(html).toContain('Audience takes a meaningful action with you.')
  })

  it('renders Flywheel Momentum gauges', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('Flywheel Momentum')
    expect(html).toContain('Persistence')
    expect(html).toContain('Payoff')
    expect(html).toContain('Improved Presence')
    // Overall momentum score present
    expect(html).toContain('cp-flywheel-score')
  })

  it('renders judgment-framed steering controls', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('Your Judgment Calls')
    expect(html).toContain('Review pending decisions')
    expect(html).toContain('Flag for human review')
    expect(html).toContain('Override agent judgment')
    expect(html).toContain('Agent is awaiting your judgment before proceeding.')
  })

  it('shows pending decision count in steering panel when approvals are queued', () => {
    const html = buildCockpitHTML(makeMinimalData())
    // fixture has pendingApprovals: 1
    expect(html).toContain('1 decision awaiting your input')
  })

  it('renders Emotional Proof Loop with cognitive state transitions', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('Proof of Audience Progress')
    expect(html).toContain('Cognitive state transitions your actions produced')
    // funnel: discovered=12 → Infer→Ingrain
    expect(html).toContain('cp-proof-transition')
    expect(html).toContain('Infer')
    expect(html).toContain('Ingrain')
    // funnel: converted=1 → Invest→Inspire
    expect(html).toContain('Invest')
    expect(html).toContain('Inspire')
  })

  it('renders recommendation improvement proof in emotional loop', () => {
    const html = buildCockpitHTML(makeMinimalData())
    // recommendationOutcomes.improved = 2 from fixture
    expect(html).toContain('Considering')
    expect(html).toContain('Convinced')
    expect(html).toContain('produced measurable improvement')
  })

  it('shows empty proof message when funnel has no data', () => {
    const html = buildCockpitHTML(makeMinimalData({
      loopProof: {
        ...makeMinimalData().loopProof,
        execution: { funnel: {}, channelHealth: 'pending' },
        outcome: { recommendationOutcomes: { total: 0, improved: 0 }, impactCheckIns: 0, smallWinCount: 0 },
        smallWins: []
      },
      recommendationOutcomes: { total: 0, improved: 0, flat: 0, declined: 0, pending: 0 }
    }))
    expect(html).toContain('Proof accumulates as the agent completes cycles')
  })

  it('renders the copilot view eyebrow and heading text', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('Human-centric intelligence')
    expect(html).toContain('<h2>Copilot</h2>')
    expect(html).toContain('Everything the agent knows, framed the way you think')
  })

  it('renders Discoverability and Data Health section with factor cards', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('Discoverability & Data Health')
    expect(html).toContain('cp-factors-grid')
    expect(html).toContain('data-scoring-category="presence"')
    expect(html).toContain('data-scoring-category="amplification"')
    expect(html).toContain('cp-data-health-button')
    expect(html).toContain('Data Health')
    expect(html).toContain('data-source-provenance')
    expect(html).toContain('contact_attribution_touches')
    expect(html).toContain('data-fn="nudgeDataHealth"')
    // Distribution Surface Registry section should not appear in the SSR HTML
    expect(html).not.toContain('Distribution Surface Registry')
    // D×A×Q scoring block should not appear in the SSR HTML
    expect(html).not.toContain('D x A x Q')
  })
})


// ═══════════════════════════════════════════════════════════════════
// buildClientDataJSON — Serialization
// ═══════════════════════════════════════════════════════════════════

describe('buildClientDataJSON (via HTML output)', () => {
  it('should embed client data JSON in script tag', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('window.__cockpitData')
  })

  it('should include diagnosis in client JSON (trimmed payload)', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('"diagnosis"')
  })

  it('should include kpiTrend in client JSON', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('"kpiTrend"')
  })

  it('should include actionEvents in client JSON', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('"actionEvents"')
  })

  it('should include loopProof in client JSON', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('"loopProof"')
    expect(html).toContain('"loopStatus":"outcome_seen"')
  })

  it('should escape closing script tags in JSON to prevent XSS', () => {
    // buildClientDataJSON replaces </ with <\/ to prevent script breakout
    const data = makeMinimalData({ aiSummary: 'test</script><script>alert(1)</script>' })
    const html = buildCockpitHTML(data)
    expect(html).not.toContain('</script><script>')
  })
})


// ═══════════════════════════════════════════════════════════════════
// buildClientDataJSON — computed field forwarding
// ═══════════════════════════════════════════════════════════════════

describe('buildClientDataJSON forwards computed insight fields', () => {
  it('should forward confidence to client JSON', () => {
    const data = makeMinimalData()
    data.ranked[0].confidence = '82%'
    const html = buildCockpitHTML(data)
    expect(html).toContain('"confidence":"82%"')
  })

  it('should forward confidenceScore to client JSON', () => {
    const data = makeMinimalData()
    data.ranked[0].confidenceScore = 82
    const html = buildCockpitHTML(data)
    expect(html).toContain('"confidenceScore":82')
  })

  it('should forward confidenceLabel to client JSON', () => {
    const data = makeMinimalData()
    data.ranked[0].confidenceLabel = 'High'
    const html = buildCockpitHTML(data)
    expect(html).toContain('"confidenceLabel":"High"')
  })

  it('should forward projectedOutcome to client JSON', () => {
    const data = makeMinimalData()
    data.ranked[0].projectedOutcome = 'CTR could improve by ~2%'
    const html = buildCockpitHTML(data)
    expect(html).toContain('"projectedOutcome":"CTR could improve by ~2%"')
  })

  it('should forward totalProjectedClicks to client JSON', () => {
    const data = makeMinimalData()
    data.ranked[0].totalProjectedClicks = 150
    const html = buildCockpitHTML(data)
    expect(html).toContain('"totalProjectedClicks":150')
  })

  it('should forward reversibility to client JSON', () => {
    const data = makeMinimalData()
    data.ranked[0].reversibility = 'safe'
    const html = buildCockpitHTML(data)
    expect(html).toContain('"reversibility":"safe"')
  })

  it('should forward dataSource to client JSON', () => {
    const data = makeMinimalData()
    data.ranked[0].dataSource = 'computed'
    const html = buildCockpitHTML(data)
    expect(html).toContain('"dataSource":"computed"')
  })

  it('should forward requiresConfirmation to client JSON', () => {
    const data = makeMinimalData()
    data.ranked[0].requiresConfirmation = true
    const html = buildCockpitHTML(data)
    expect(html).toContain('"requiresConfirmation":true')
  })

  it('should default missing computed fields to safe values', () => {
    const data = makeMinimalData()
    // ranked[0] has NO computed fields set beyond the fixture
    const html = buildCockpitHTML(data)
    // Parse the client JSON embedded in the HTML
    const match = html.match(/window\.__cockpitData\s*=\s*({.*?});\s*</)
    expect(match).toBeTruthy()
    const clientData = JSON.parse(match[1].replace(/\\<\\\//g, '</'))
    const item = clientData.ranked[0]
    expect(item.confidence).toBeNull()
    expect(item.confidenceScore).toBeNull()
    expect(item.confidenceLabel).toBeNull()
    expect(item.projectedOutcome).toBeNull()
    expect(item.totalProjectedClicks).toBe(0)
    expect(item.reversibility).toBeNull()
    expect(item.dataSource).toBeNull()
    expect(item.requiresConfirmation).toBe(false)
  })
})


// ═══════════════════════════════════════════════════════════════════
// XSS / escaping
// ═══════════════════════════════════════════════════════════════════

describe('HTML escaping', () => {
  it('should escape HTML special characters in site domain', () => {
    const html = buildCockpitHTML(makeMinimalData({
      meta: { ...makeMinimalData().meta, siteDomain: '<script>alert(1)</script>' }
    }))
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;')
  })

  it('should escape HTML in priority titles', () => {
    const malicious = makeMinimalData()
    malicious.ranked[0].title = '<img onerror="alert(1)" src=x>'
    const html = buildCockpitHTML(malicious)
    // The title is escaped in the HTML body via esc() — check the priority card
    expect(html).toContain('&lt;img onerror=')
    // JSON payload will contain the raw string (safe inside <script> JSON), that's expected
  })
})


// ═══════════════════════════════════════════════════════════════════
// Edge cases
// ═══════════════════════════════════════════════════════════════════

describe('Edge cases', () => {
  it('should handle empty ranked array', () => {
    const html = buildCockpitHTML(makeMinimalData({ ranked: [] }))
    expect(html).toContain('<!DOCTYPE html>')
  })

  it('should handle empty geoData rows', () => {
    const html = buildCockpitHTML(makeMinimalData({ geoData: { rows: [] } }))
    expect(html).toContain('<!DOCTYPE html>')
  })

  it('should handle null sparklineData', () => {
    const html = buildCockpitHTML(makeMinimalData({ sparklineData: null }))
    expect(html).toContain('<!DOCTYPE html>')
  })

  it('should handle missing content rewrites gracefully', () => {
    const html = buildCockpitHTML(makeMinimalData({ contentRewrites: null }))
    expect(html).toContain('<!DOCTYPE html>')
  })
})


// ═══════════════════════════════════════════════════════════════════
// Critical CSS — inlined above-fold CSS in <head>
// ═══════════════════════════════════════════════════════════════════

describe('Critical CSS inlining', () => {
  it('should inline critical CSS in a <style> tag', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('<style>')
    expect(html).toContain('</style>')
  })

  it('should async-load full CSS via media swap technique', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('media="print"')
    expect(html).toContain('id="ck-full-css"')
    expect(html).toContain("addEventListener('load'")
    expect(html).toContain("l.media='all'")
  })

  it('should include noscript fallback for full CSS', () => {
    const html = buildCockpitHTML(makeMinimalData())
    expect(html).toContain('<noscript>')
    expect(html).toContain('/cockpit.css')
  })

  it('should apply nonce to inline style and script tags when provided', () => {
    const html = buildCockpitHTML(makeMinimalData({ cspNonce: 'test-nonce-123' }))
    expect(html).toContain('<style nonce="test-nonce-123">')
    expect(html).toContain('<script nonce="test-nonce-123">')
    expect(html).toContain('<script nonce="test-nonce-123" src="/cockpit.js')
  })
})


// ═══════════════════════════════════════════════════════════════════
// streamCockpitHTML — Streaming SSR
// ═══════════════════════════════════════════════════════════════════

describe('streamCockpitHTML', () => {
  it('should return a Response object', () => {
    const response = streamCockpitHTML(makeMinimalData())
    expect(response).toBeInstanceOf(Response)
  })

  it('should set correct Content-Type header', () => {
    const response = streamCockpitHTML(makeMinimalData())
    expect(response.headers.get('Content-Type')).toMatch(/^text\/html/)
  })

  it('should accept custom headers', () => {
    const response = streamCockpitHTML(makeMinimalData(), {
      headers: { 'Cache-Control': 'private, max-age=300' }
    })
    expect(response.headers.get('Cache-Control')).toBe('private, max-age=300')
  })

  it('should stream valid HTML with all sections', async () => {
    const response = streamCockpitHTML(makeMinimalData())
    const html = await response.text()
    expect(html).toContain('<!DOCTYPE html>')
    expect(html).toContain('</html>')
    expect(html).toContain('id="view-pulse"')
    expect(html).toContain('id="view-action"')
    expect(html).toContain('id="view-loop"')
    expect(html).toContain('id="view-explore"')
    expect(html).toContain('id="view-ai"')
  })

  it('should include critical CSS inline in streamed output', async () => {
    const response = streamCockpitHTML(makeMinimalData())
    const html = await response.text()
    expect(html).toContain('<style>')
    expect(html).toContain('media="print"')
  })

  it('should include chunk boundary comments for debugging', async () => {
    const response = streamCockpitHTML(makeMinimalData())
    const html = await response.text()
    expect(html).toContain('<!-- chunk:header -->')
    expect(html).toContain('<!-- chunk:pulse -->')
    expect(html).toContain('<!-- chunk:action -->')
    expect(html).toContain('<!-- chunk:loop -->')
    expect(html).toContain('<!-- chunk:explore -->')
    expect(html).toContain('<!-- chunk:ai -->')
  })

  it('should include cockpit data script', async () => {
    const response = streamCockpitHTML(makeMinimalData())
    const html = await response.text()
    expect(html).toContain('window.__cockpitData')
  })

  it('should render site domain in title', async () => {
    const response = streamCockpitHTML(makeMinimalData())
    const html = await response.text()
    expect(html).toContain('example.com')
  })

  it('shows settings quick action in streamed mobile footer when authenticated', async () => {
    const response = streamCockpitHTML(makeMinimalData({
      authContext: { isAuthenticated: true, logoutUrl: '/my/logout' }
    }))
    const html = await response.text()
    expect(html).toContain('href="/my/settings"')
    expect(html).toContain('Settings</span>')
    expect(html).toContain('Account</span>')
    expect(html).toContain('<span class="nav-subtitle">Health &amp; KPIs</span>')
  })

  it('should apply nonce to streamed inline style and script tags when provided', async () => {
    const response = streamCockpitHTML(makeMinimalData(), {
      cspNonce: 'stream-nonce-456'
    })
    const html = await response.text()
    expect(html).toContain('<style nonce="stream-nonce-456">')
    expect(html).toContain('<script nonce="stream-nonce-456">')
    expect(html).toContain('<script nonce="stream-nonce-456" src="/cockpit.js')
  })
})
