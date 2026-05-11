/**
 * Pulse View Component — Glanceable overview with expandable depth
 * Progressive disclosure: Layer 1 (always visible) + Layer 2 (expandable)
 */

import { esc, rwStr, truncate } from '../utils/escaping.mjs';
import { t } from '../../../i18n/index.mjs';
import { COCKPIT_UX } from '../../../config/cockpit-ux-constants.mjs';
import {
  formatCTR,
  formatHealthExplain,
  formatGreeting,
  formatDynamicGreeting,
  formatJourneyStrength,
  formatJourneyNarrative,
} from '../utils/formatters.mjs';
import {
  getMissedClicks,
  getContentAuditSummary,
  getRankedSummary,
  getJourneyLensData,
} from '../utils/data-helpers.mjs';
import {
  renderKPICard,
  renderUnconvertedRankingsCard,
  renderUntappedPotentialCard,
  renderWeeklyMissionCard,
  renderPriorityCard,
} from '../utils/component-renderers.mjs';
import { computeStreak } from './streak-counter.mjs';
import { renderAlertBanner } from './alert-banner.mjs';
import { renderNarrativeStack } from './narrative-stack.mjs';
import { getNextMilestone, renderSparklineSVG } from '../utils/milestone-tiers.mjs';
import { generateTooltip } from '../utils/contextual-tooltips.mjs';
import { renderFirstVisitBanner, renderGscDelayNote } from './trust-signals.mjs';
import {
  buildAeoDiscoveryChecks,
  buildAeoLocalizedSourceActions,
  buildAeoMentionCitationSummary,
  buildAeoReadinessViewModel,
} from '../utils/aeo-view-model.mjs';

export function buildPulseView(d) {
  const {
    health,
    kpis,
    ranked,
    quickWins,
    progress,
    meta,
    siteStats,
    keywordTrends,
    verdict,
    findings,
    contentAudit,
    contentRewrites,
    aiEngineStatus,
    aiForecasts,
    impactData,
    kpiTrend,
    geoOpportunities,
    intentAnalysis,
    pageData,
    pageSpeed,
    // New diagnostic engine outputs
    timeContext,
    periodKPIs,
    diagnosis,
    // Site Health composite score
    siteHealth,
    // New Pulse card data
    page1ZeroClickCount = 0,
    page1ZeroClickCountPrev = null,
    nearMissCount = 0,
    potentialDelta = null,
    weeklyAggregates = [],
    siteTier = 'nascent',
    // Anomaly detection
    anomalyResults = null,
    // Weekly mission KV state (cross-device sync)
    weeklyMissionState = null,
    // Session state (returning-user detection)
    sessionState = null,
    // Outbound pipeline stats
    outboundStats = null,
    // Governance decision SLO summary
    governanceSlo = null,
    // Ownership trendline rollups (geo/aeo/aio)
    ownershipTrendline = null,
    // AEO readiness scorecard
    aeoReadiness = null,
    discoverySignals = null,
    mentionCitationTelemetry = null,
  } = d;

  // Top 3 priorities for display
  const top3 = (ranked || []).slice(0, 3);
  const rest = (ranked || []).slice(3);

  // Helper data
  const hour = new Date().getHours();
  const greeting = formatGreeting(hour);
  const dynamicGreeting = formatDynamicGreeting(hour, kpis, ranked || [], periodKPIs, meta);
  const healthExplain = formatHealthExplain(health.score);
  const missedClicks = getMissedClicks(kpis);
  const { contentIssueCount } = getContentAuditSummary(contentAudit);
  const { activeCount, completedCount, readyCount } = getRankedSummary(ranked || []);

  // Use period-scoped KPIs for Pulse display (unified time window)
  // Fall back to cumulative KPIs if period KPIs have no data (e.g. missing queryDateSeries)
  const hasPeriodData = periodKPIs && (periodKPIs.clicks > 0 || periodKPIs.impressions > 0);
  const pk = hasPeriodData ? periodKPIs : kpis;

  // Enrich pk with page-1 keyword counts for cross-metric tooltips
  const enrichedPK = {
    ...pk,
    page1ZeroClickCount,
    page1Keywords:
      page1ZeroClickCount +
      (pk.clicks > 0 ? Math.round((pk.clicks / Math.max(pk.ctr || 1, 0.01)) * 100) : 0),
    nearMissCount,
  };

  // Site profile for contextual tooltips
  const siteProfile = {
    siteTier,
    page1ZeroClickCount,
    page1Keywords: enrichedPK.page1Keywords,
    nearMissCount,
  };

  // ── Build sparklines from weekly aggregates ──────────────────────
  const clicksSparkline = renderSparklineSVG(
    weeklyAggregates.map((w) => w.clicks),
    { color: 'var(--accent)', highlightColor: 'var(--accent)' }
  );
  const impressionsSparkline = renderSparklineSVG(
    weeklyAggregates.map((w) => w.impressions),
    { color: 'var(--accent)', highlightColor: 'var(--accent)' }
  );
  const ctrSparkline = renderSparklineSVG(
    weeklyAggregates.map((w) => w.ctr),
    { color: 'var(--sev-medium)', highlightColor: 'var(--sev-medium)' }
  );
  const positionSparkline = renderSparklineSVG(
    weeklyAggregates.filter((w) => w.position != null).map((w) => w.position),
    { color: 'var(--accent)', highlightColor: 'var(--accent)', lowerBetter: true }
  );
  const potentialSparkline = ''; // Potential is computed, not tracked historically yet

  // ── Compute dynamic milestones per card ──────────────────────────
  const clicksMilestone = getNextMilestone('clicks', pk.clicks, siteTier);
  const impressionsMilestone = getNextMilestone('impressions', pk.impressions, siteTier);
  const ctrMilestone = getNextMilestone('ctr', pk.ctr, siteTier);
  const positionMilestone = getNextMilestone('position', pk.position || 0, siteTier);

  // ── Weekly Mission: select up to 3 weekly-achievable tasks ───────
  const WEEKLY_MAX_HOURS = 4;
  const weeklyMissionTasks = _selectWeeklyTasks(ranked, WEEKLY_MAX_HOURS);
  const weekState = _getWeekState(weeklyMissionState); // from KV (or defaults if unavailable)

  // Phase D1: compute streak once at view-scope so both the narrative
  // stack (always visible) and any future references share one source.
  const streakState = computeStreak(d.streakWeeks || [], {
    freezeUsed: d.streakFreezeUsed || false,
  });

  // Journey Lens data — pre-computed so Layer 2 can render without inline complexity.
  const journeyLensData = getJourneyLensData(intentAnalysis);
  const journeyStrength = formatJourneyStrength(journeyLensData.bottomFunnel, journeyLensData.topFunnel);
  const journeyNarrative = formatJourneyNarrative(journeyStrength);
  const highValueQueries = (ranked || []).filter(
    (r) => r.intent === 'transactional' || r.intent === 'commercial'
  );
  const hasJourneyData = journeyLensData.totalIntentQueries > 0;

  // ── Keyword trend ratio chip for narrative stack ──────────────────
  const keywordTrendChip = (() => {
    const kt = keywordTrends;
    if (!kt || typeof kt.declining !== 'number' || typeof kt.improving !== 'number') return '';
    if (kt.declining === 0 && kt.improving === 0) return '';
    const trendDir = kt.declining > kt.improving ? 'negative' : kt.improving > kt.declining ? 'positive' : 'neutral';
    return `<span class="ns-keyword-trend-chip ns-keyword-trend-chip-${trendDir}">${t('pulse.keywordTrendChip', { declining: kt.declining, improving: kt.improving })}</span>`;
  })();

  // ─ LAYER 1: The 5-Second Scan ─
  const pulseLayer1 = `
  <!-- ─── LAYER 1: The 5-Second Scan ─── -->

  <!-- First-Visit Orientation Banner (dismissable, localStorage-persisted) -->
  ${renderFirstVisitBanner()}

  <!-- Critical Alert Banner (shown only when anomaly detected, dismissable) -->
  ${renderAlertBanner(anomalyResults)}

  <!-- Period Toggle -->
  <div class="period-toggle-bar">
    <div class="period-toggle" id="period-toggle">
      <button class="period-btn active" data-period="7d" data-action="callFn" data-fn="switchPeriod" data-arg1="7d">${t('pulse.periodDays', { count: 7 })}</button>
      <button class="period-btn${(kpiTrend && kpiTrend.days && kpiTrend.days.length >= COCKPIT_UX.minDaysFor28dView) ? '' : ' period-btn-disabled'}" data-period="28d" data-action="callFn" data-fn="switchPeriod" data-arg1="28d"${(kpiTrend && kpiTrend.days && kpiTrend.days.length >= COCKPIT_UX.minDaysFor28dView) ? '' : ' disabled title="28-day view needs enough history"'}>${t('pulse.periodDays', { count: 28 })}</button>
    </div>
    ${_buildPeriodReadinessNote(kpiTrend)}
  </div>

  <!-- Explicit period-vs-period comparison strip (D2 UX recovery) -->
  ${_buildPeriodComparisonStrip(pk, timeContext)}

  <!-- Narrative Stack (D1): consolidated diagnosis + site-health + streak,
       collapsed by default so the Pulse view opens on the KPI strip. -->
  ${renderNarrativeStack({
    diagnosis,
    timeContext,
    meta,
    periodKPIs: pk,
    sessionState,
    siteHealth,
    ranked,
    streakState,
    weekState: {
      completed: weekState.completed || 0,
      total: weeklyMissionTasks.length || 3,
    },
    nextAction: _buildPulseNextAction({ diagnosis, pk, meta, ranked }),
    freshness: _buildPulseFreshness(meta),
    extraPills: keywordTrendChip,
  })}

  <!-- GSC Delay Note (informational, shown when period includes last 2-3 days) -->
  ${renderGscDelayNote({ timeContext, gscEndDate: meta?.gscEndDate })}

  <!-- Stale Data Warning (shown when GSC data is more than 7 days old) -->
  ${meta?.dataLagDays > COCKPIT_UX.staleDataWarningDays
      ? `<div class="stale-data-chip" role="alert" aria-live="polite">
    <span class="sdc-icon">⚠️</span>
    <span class="sdc-text">${t('pulse.staleDataWarning', { days: meta.dataLagDays })}</span>
    <button class="btn-secondary stale-data-action" data-action="triggerRefresh">${t('pulse.staleDataAction')}</button>
  </div>`
      : ''
    }

  <!-- KPI Strip — Organic Search (period-scoped) -->
  <div class="kpi-section">
    <h3 class="kpi-section-heading">${t('pulse.kpiSectionOrganic')} <span class="kpi-section-period">${timeContext?.label || t('pulse.kpiPeriodDefault')}</span></h3>
    <section class="kpi-strip" id="pulse-kpi-strip">
      ${renderKPICard({
      label: t('pulse.kpiClicksFriendly'),
      value: pk.clicks,
      delta: pk.clicksDelta,
      sparklineSVG: clicksSparkline,
      milestoneText: clicksMilestone?.label || null,
      context: generateTooltip('clicks', enrichedPK, siteProfile),
      actionText: t('pulse.seeClickPages'),
      actionFn: 'switchViewWithMetric',
      actionArgs: ['explore', 'traffic-trend', 'clicks'],
    })}
      ${renderKPICard({
      label: t('pulse.kpiImpressionsFriendly'),
      value: pk.impressions?.toLocaleString() || '0',
      delta: pk.impressionsDelta,
      sparklineSVG: impressionsSparkline,
      milestoneText: impressionsMilestone?.label || null,
      context: generateTooltip('impressions', enrichedPK, siteProfile),
      actionText: t('pulse.seeSearches'),
      actionFn: 'switchView',
      actionArgs: ['explore', 'traffic-trend'],
    })}
      ${renderUnconvertedRankingsCard({
      zeroClickCount: page1ZeroClickCount,
      zeroClickCountPrev: page1ZeroClickCountPrev,
      ctr: pk.ctr || 0,
      sparklineSVG: ctrSparkline,
      milestoneText: ctrMilestone?.label || null,
    })}
      ${renderKPICard({
      label: t('pulse.kpiPositionFriendly'),
      value: pk.position ? pk.position.toFixed(1) : '—',
      delta: pk.positionDelta,
      modifier: 'lower-better',
      sparklineSVG: positionSparkline,
      milestoneText: positionMilestone?.label || null,
      context: generateTooltip('position', enrichedPK, siteProfile),
      actionText: t('pulse.seeTopRanked'),
      actionFn: 'switchView',
      actionArgs: ['explore', 'keyword-opportunity'],
    })}
    </section>
    ${pk.potential > 0
      ? renderUntappedPotentialCard({
        potential: pk.potential,
        potentialDelta: potentialDelta,
        nearMissCount: nearMissCount,
        sparklineSVG: potentialSparkline,
      })
      : ''
    }
  </div>

  ${(pk.clicks > 0 || pk.impressions > 0 || siteStats.cfVisitors > 0 || siteStats.totalVisitors > 0)
      ? `
  <!-- KPI Strip — All Traffic Sources -->
  <div class="kpi-section kpi-section-secondary">
    <h3 class="kpi-section-heading">${t('pulse.kpiAllTraffic')}</h3>
    <p class="kpi-section-explainer">How people find and reach your site — from search engines, AI assistants, direct visits, and referrals.</p>
    ${_buildMultiSourceComparison(pk, siteStats)}
    <section class="kpi-strip kpi-strip-compact">
      ${siteStats.cfVisitors > 0 ? renderKPICard('People Who Already Know You', siteStats.cfVisitors.toLocaleString(), null, '', 'People who came directly to your site or via referral links. Good: growing steadily. Moves when: your brand recognition and referral traffic increase.') : ''}
      ${pk.clicks > 0 && siteStats.cfVisitors > 0
        ? `<div class="kpi-card traffic-breakdown-card">
        <span class="kpi-value">${(pk.clicks + siteStats.cfVisitors).toLocaleString()}</span>
        <span class="kpi-label">Total Visitors</span>
        <div class="traffic-breakdown">
          <span class="tb-segment tb-organic" title="From search engines">Search: ${pk.clicks.toLocaleString()}</span>
          <span class="tb-sep">·</span>
          <span class="tb-segment tb-direct" title="Direct &amp; referral">Other: ${siteStats.cfVisitors.toLocaleString()}</span>
        </div>
      </div>`
        : ''
      }
    </section>
    ${_buildTrafficSourcesDetail(siteStats)}
  </div>`
      : ''
    }

  <!-- Mini Trend Chart (always visible in Layer 1) -->
  ${kpiTrend?.hasData && kpiTrend.days.length >= 3
      ? `
  <!-- Mini Trend Chart Skeleton (shown initially, replaced by content) -->
  <div id="mini-trend-skeleton" class="skeleton-container is-block">
    <section class="mini-trend-section">
      <div class="mini-trend-header">
        <span class="mini-trend-title u-opacity-50">Traffic Trend</span>
      </div>
      <div class="skeleton-chart skeleton-chart-compact">
        <div class="skeleton-chart-bars">
          <div class="skeleton-bar"></div>
          <div class="skeleton-bar"></div>
          <div class="skeleton-bar"></div>
          <div class="skeleton-bar"></div>
          <div class="skeleton-bar"></div>
          <div class="skeleton-bar"></div>
          <div class="skeleton-bar"></div>
        </div>
      </div>
      <div class="mini-trend-legend">
        <span class="mtl-item u-opacity-40"><span class="mtl-dot mtl-dot-accent"></span> Clicks</span>
        <span class="mtl-item u-opacity-40"><span class="mtl-dot mtl-dot-medium"></span> Impressions</span>
      </div>
    </section>
  </div>
  
  <!-- Mini Trend Chart Container (hidden initially, shown after loading) -->
  <div id="mini-trend-container" class="is-hidden">
    <section class="mini-trend-section">
      <div class="mini-trend-header">
        <span class="mini-trend-title">Traffic Trend</span>
        <div class="chart-controls">
          <div class="chart-view-toggle" id="chart-view-toggle">
            <button class="view-btn active" data-view="values" data-action="callFn" data-fn="setChartView" data-arg1="values">Values</button>
            <button class="view-btn" data-view="change" data-action="callFn" data-fn="setChartView" data-arg1="change">Change %</button>
          </div>
          <div class="chart-range-selector" id="chart-range-selector">
            <button class="range-btn${kpiTrend.days.length <= 7 ? ' active' : ''}" data-range="7" data-action="callFn" data-fn="setChartRange" data-arg1="7">7d</button>
            <button class="range-btn${kpiTrend.days.length > 7 && kpiTrend.days.length <= 28 ? ' active' : ''}" data-range="28" data-action="callFn" data-fn="setChartRange" data-arg1="28">28d</button>
            <button class="range-btn${kpiTrend.days.length > 28 && kpiTrend.days.length <= 57 ? ' active' : ''}" data-range="57" data-action="callFn" data-fn="setChartRange" data-arg1="57">57d</button>
            <button class="range-btn${kpiTrend.days.length > 57 && kpiTrend.days.length <= 90 ? ' active' : ''}" data-range="90" data-action="callFn" data-fn="setChartRange" data-arg1="90">90d</button>
          </div>
        </div>
      </div>
      <div class="mini-trend-chart" id="mini-trend-chart"></div>
      <div class="chart-tooltip is-hidden" id="chart-tooltip"></div>
      <div class="mini-trend-legend">
        <span class="mtl-item"><span class="mtl-dot mtl-dot-accent"></span> Clicks (left)</span>
        <span class="mtl-item"><span class="mtl-dot mtl-dot-medium"></span> Impressions (right)</span>
        <span class="mtl-item mtl-period" id="chart-day-count">${kpiTrend.days.length} days</span>
      </div>
    </section>
  </div>`
      : ''
    }

  <!-- Weekly Mission -->
  <section class="priorities" id="weekly-mission-section">
    <h2 class="section-heading">
      This Week's Mission
      <span class="help-text">${t('pulse.weeklyMissionHelp')}</span>
    </h2>
    ${ranked.length === 0
      ? d.appState?.dataSources?.gsc && pk.clicks > 0
        ? `<div class="empty-state-card"><span class="empty-icon">🎉</span><p>${t('pulse.noGaps')}</p></div>`
        : pk.impressions > 0
          ? `<div class="empty-state-card"><span class="empty-icon">📊</span><p>${t('pulse.noDataYet')}</p></div>`
          : ''
      : ''
    }
    
    <!-- Priority Cards Skeleton (shown initially, replaced by content) -->
    <div id="priority-card-skeleton" class="skeleton-container is-block">
      <div class="skeleton-card priority-skeleton">
        <div class="skeleton-header">
          <div class="skeleton-avatar"></div>
          <div class="skeleton-title"></div>
        </div>
        <div class="skeleton-content">
          <div class="skeleton-line"></div>
          <div class="skeleton-line short"></div>
        </div>
        <div class="skeleton-actions">
          <div class="skeleton-button"></div>
          <div class="skeleton-button small"></div>
        </div>
      </div>
    </div>
    
    <!-- Weekly Mission Card (hidden initially, shown after loading) -->
    <div id="priority-cards-container" class="is-hidden">
      ${_buildUnscannedPagesNotice(ranked)}
      ${weeklyMissionTasks.length > 0
      ? renderWeeklyMissionCard({
        task: weeklyMissionTasks[weekState.currentIndex] || weeklyMissionTasks[0],
        weekIndex: weekState.currentIndex + 1,
        weekTotal: weeklyMissionTasks.length,
        weekCompleted: weekState.completed,
        weekDone: weekState.completed >= weeklyMissionTasks.length,
        totalImpactLow: weekState.totalImpactLow,
        totalImpactHigh: weekState.totalImpactHigh,
      })
      : ranked.length > 0
        ? renderPriorityCard(ranked[0], 0, true)
        : `<div class="empty-state-card"><span class="empty-icon">🧭</span><p>No mission tasks are available yet. We will suggest your next best action as soon as fresh ranking signals arrive.</p></div>`
    }
    </div>
  </section>

  <!-- Impact Check-ins -->
  ${_buildAiForecastSituation(aiForecasts)}
  ${_buildImpactResultsBanner(sessionState)}
  ${impactData?.checkIns?.length > 0
      ? `
  <section class="impact-checkins">
    <h2 class="section-heading">📊 ${t('pulse.impactCheckIn')}</h2>
    ${impactData.checkIns
        .map(
          (checkIn) => `
      <div class="checkin-card" data-checkin-id="${esc(checkIn.id)}" data-days="${checkIn.daysAfter}">
        <div class="checkin-header">
          <span class="checkin-icon">${checkIn.success ? '✅' : checkIn.daysAfter >= 14 ? '⏳' : '📊'}</span>
          <h3 class="checkin-title">${checkIn.daysAfter} days since "${esc(checkIn.title)}"</h3>
        </div>
        <div class="checkin-body">
          <p class="checkin-message">${esc(checkIn.message)}</p>
          ${checkIn.metrics
              ? `
            <div class="checkin-metrics">
              ${checkIn.metrics
                .map(
                  (metric) => `
                <div class="metric-item">
                  <span class="metric-label">${esc(metric.label)}:</span>
                  <span class="metric-values">
                    <span class="metric-before">${esc(metric.before)}</span>
                    <span class="metric-arrow">→</span>
                    <span class="metric-after ${metric.improved ? 'improved' : 'unchanged'}">${esc(metric.after)}</span>
                    ${metric.change ? `<span class="metric-change">(${esc(metric.change)})</span>` : ''}
                  </span>
                </div>
              `
                )
                .join('')}
            </div>
          `
              : ''
            }
          ${checkIn.recommendation ? `<p class="checkin-recommendation">${esc(checkIn.recommendation)}</p>` : ''}
        </div>
        <div class="checkin-actions">
          <button class="btn btn-secondary" data-action="callFn" data-fn="dismissCheckIn" data-arg1="${esc(checkIn.id)}">${t('pulse.gotIt')}</button>
          ${checkIn.applyToSimilar ? `<button class="btn btn-primary" data-action="callFn" data-fn="applyToSimilar" data-arg1="${esc(checkIn.id)}" data-arg2="${esc(checkIn.recommendation || '')}">${t('pulse.applyToSimilar')}</button>` : ''}
          <button class="btn btn-share-outcome" data-action="callFn" data-fn="shareTask" data-crawl-safe="false" data-arg1="${esc(checkIn.id)}" data-arg2="json" title="${t('share.button.copyOutcomeContext')}" aria-label="${t('share.button.shareResult')}">📤 ${t('share.button.shareResult')}</button>
        </div>
      </div>
    `
        )
        .join('')}
  </section>`
      : ''
    }

  <!-- Progress — Ambient (weekly-scoped, not full backlog) -->
  <section class="progress-ambient">
    <a href="#view-action" class="progress-link" data-action="callFn" data-fn="switchView" data-arg1="action" data-prevent-default="true">
      ${t('pulse.viewOpportunities', { count: ranked.length })}
    </a>
  </section>

  <!-- ─── LAYER 2: Dig Deeper ─── -->
  <div class="pulse-layer2">
    <div class="layer2-divider">
      <span class="layer2-label">${t('pulse.digDeeper')}</span>
    </div>

    <!-- Executive Summary: overall verdict + key findings from insight engine -->
    ${verdict ? buildExecutiveSummary(verdict, findings, meta) : ''}

    ${_buildOwnershipTrendlineSummary(ownershipTrendline)}

    ${_buildAeoReadinessSummary(aeoReadiness, discoverySignals, mentionCitationTelemetry)}

    ${_buildGovernanceSloSummary(governanceSlo)}

    ${_buildOutboundSummary(outboundStats)}

    <!-- Technical Health Triage: HTTP errors + cache hit rate -->
    ${_buildTechHealthCard(siteStats)}

    <!-- Forecast Callout: AI-computed predictions for next 7 days -->
    ${_buildForecastCallout(aiForecasts, meta)}

    <!-- Capability Scores: why this site underperforms across dimensions -->
    ${_buildCapabilityScoresCard(ranked)}

    <!-- Journey Lens: intent distribution (informational → commercial → transactional) -->
    ${hasJourneyData ? buildJourneyLens(journeyLensData, journeyNarrative, highValueQueries) : ''}

  </div><!-- end pulse-layer2 -->
  `;

  return `
<!-- ═══════════════════════════════════════════════════════════════
     PULSE VIEW — Progressive Disclosure
     Layer 1: Glanceable overview (always visible)
     Layer 2: Dig deeper sections (collapsed by default)
     ═══════════════════════════════════════════════════════════════ -->
<main class="view view-pulse" id="view-pulse" role="tabpanel" aria-labelledby="tab-pulse" aria-hidden="true">
  <div class="view-shell">
${pulseLayer1}
  </div>
</main>`;
}

// ─────────────────────────────────────────────────────────────
// Helper Builder Functions
// ─────────────────────────────────────────────────────────────

function _buildOwnershipTrendlineSummary(ownershipTrendline) {
  const daily = ownershipTrendline?.rollups?.daily;
  const groups = daily?.groups;

  if (!groups) {
    // No data yet — hide entirely rather than showing "not available" to visitors
    return '';
  }

  const order = ['geo', 'aeo', 'aio'];
  const rows = order
    .map((key) => {
      const g = groups[key] || { share: 0, delta: 0, samples: 0, confidenceHint: 'low' };
      const sharePct = Math.round(_finiteNumber(g.share) * 100);
      const deltaPct = Math.round(_finiteNumber(g.delta) * 100);
      const deltaClass = deltaPct > 0 ? 'positive' : deltaPct < 0 ? 'negative' : 'neutral';
      const deltaLabel = deltaPct > 0 ? `+${deltaPct}%` : `${deltaPct}%`;
      const rawConfidence = String(g.confidenceHint || 'low').toLowerCase();
      const confidence =
        rawConfidence === 'high' || rawConfidence === 'medium' || rawConfidence === 'low'
          ? rawConfidence
          : 'low';
      const samples = Math.max(0, Math.round(_finiteNumber(g.samples)));

      return `<div class="ob-stage ownership-stage">
      <span class="ob-label">${key.toUpperCase()}</span>
      <div class="ob-bar-track"><div class="ob-bar-fill" style="width:${Math.max(0, Math.min(100, sharePct))}%"></div></div>
      <span class="ob-count">${sharePct}%</span>
      <span class="kpi-delta ${deltaClass}">${deltaLabel}</span>
      <span class="ip-badge">${samples} samples · ${confidence}</span>
    </div>`;
    })
    .join('');

  const periodKey = daily?.periodKey || ownershipTrendline?.periods?.daily || '';
  const weekly = ownershipTrendline?.rollups?.weekly;
  const monthly = ownershipTrendline?.rollups?.monthly;

  return `<details class="pulse-detail-card">
    <summary class="pdc-summary"><span class="pdc-icon">🏆</span><div class="pdc-info"><span class="pdc-title">Answer Surface Ownership</span><span class="pdc-hook">Daily share by GEO/AEO/AIO · ${esc(periodKey)}</span></div><span class="pdc-chevron">▸</span></summary>
    <div class="pdc-body">
      <div class="ob-funnel">${rows}</div>
      <p class="section-desc">Delta values compare the current period against the prior available baseline. Confidence is sample-based and directional.</p>
      ${weekly?.groups ? `<p class="section-desc">Weekly rollup ready: ${esc(weekly.periodKey || '')}</p>` : ''}
      ${monthly?.groups ? `<p class="section-desc">Monthly rollup ready: ${esc(monthly.periodKey || '')}</p>` : ''}
    </div>
  </details>`;
}

function _buildAeoReadinessSummary(aeoReadiness, discoverySignals, mentionCitationTelemetry) {
  const viewModel = buildAeoReadinessViewModel(aeoReadiness, {
    overallDigits: 0,
    sourceActionLimit: 4,
    riskLimit: 3,
    weakDimensionLimit: 3,
  });
  if (!viewModel) {
    return '';
  }

  const overall = viewModel.overall;
  const overallRaw = viewModel.overallRaw;
  const readiness = viewModel.readiness;
  const risks = viewModel.risks;
  const measurementState = viewModel.availability.measurementState;
  const confidenceCap = viewModel.availability.confidenceCap;
  const sourceActions = buildAeoLocalizedSourceActions(viewModel.sourceActions, t, {
    metricLimit: 2,
    pillarFallbackKey: 'pulse.aeo.sourceActionFallbackPillar',
    metricFallbackKey: 'pulse.aeo.sourceActionFallbackMetric',
  });
  const weakDims = viewModel.weakDimensions;

  const riskRows = risks.length
    ? `<ul class="pdc-list">${risks.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>`
    : `<p class="section-desc">${esc(t('pulse.aeo.noCriticalRisks'))}</p>`;

  const weakRows = weakDims.length
    ? `<div class="ob-funnel">${weakDims
      .map((d) => {
        const pct = Math.round((_finiteNumber(d.score) / 5) * 100);
        return `<div class="ob-stage ownership-stage">
      <span class="ob-label">${esc(d.name)}</span>
      <div class="ob-bar-track"><div class="ob-bar-fill" style="width:${Math.max(
          0,
          Math.min(100, pct)
        )}%"></div></div>
      <span class="ob-count">${_finiteNumber(d.score).toFixed(1)}/5</span>
      <span class="ip-badge">${esc(d.confidence || 'Low')}</span>
    </div>`;
      })
      .join('')}</div>`
    : '';

  const hardGates = viewModel.hardGates || {};
  const gateRows = [
    {
      label: t('pulse.aeo.gateSchemaParity'),
      pass: Boolean(hardGates?.schemaParity?.pass),
      summary: hardGates?.schemaParity?.summary || t('pulse.aeo.notVerifiable'),
    },
    {
      label: t('pulse.aeo.gateFreshnessP90'),
      pass: Boolean(hardGates?.freshnessP90?.pass),
      summary: hardGates?.freshnessP90?.summary || t('pulse.aeo.notVerifiable'),
    },
  ]
    .map(
      (g) => `<div class="ob-stage ownership-stage">
      <span class="ob-label">${esc(g.label)}</span>
      <span class="ob-count">${g.pass ? t('pulse.aeo.gatePass') : t('pulse.aeo.gateFail')}</span>
      <span class="ip-badge">${esc(g.summary)}</span>
    </div>`
    )
    .join('');

  const discoveryChecks = buildAeoDiscoveryChecks(discoverySignals, 'pulse.aeo');
  const discoveryRows = discoveryChecks.length
    ? `<div class="ob-funnel">
      ${discoveryChecks
      .map(
        (check) => `<div class="ob-stage ownership-stage">
          <span class="ob-label">${esc(t(String(check.labelKey)))}</span>
          <span class="ob-count">${check.ok ? t('pulse.aeo.discoveryOnline') : t('pulse.aeo.discoveryMissing')}</span>
        </div>`
      )
      .join('')}
    </div>`
    : '';

  const mentionCitationSummary = buildAeoMentionCitationSummary(mentionCitationTelemetry);
  const mentionCitationRow = mentionCitationSummary.available
    ? `<p class="section-desc">${t('pulse.aeo.mentionCitation', {
      mentionPct: mentionCitationSummary.mentionPct,
      citationPct: mentionCitationSummary.citationPct,
    })}</p>`
    : `<p class="section-desc">${t('pulse.aeo.notVerifiable')}</p>`;

  const sourceActionRows = sourceActions.length
    ? `<div class="ob-funnel">${sourceActions
      .map((action) => {
        return `<div class="ob-stage ownership-stage">
          <span class="ob-label">${esc(action.sourceLabel)}</span>
          <span class="ob-count">${t('pulse.aeo.unlockMetricCount', { count: action.blockedMetricCount })}</span>
          <span class="ip-badge">${esc(action.pillars)}</span>
          <a class="btn-secondary" href="${esc(action.setupUrl)}">${esc(t('pulse.aeo.connectSourceCta'))}</a>
          <span class="section-desc">${esc(action.metrics)}</span>
        </div>`;
      })
      .join('')}</div>`
    : `<p class="section-desc">${t('pulse.aeo.noSourceActions')}</p>`;

  const confidenceRow = `<p class="section-desc">${t('pulse.aeo.confidenceLine', {
    state: t(`pulse.aeo.measurementState.${measurementState}`),
    cap: confidenceCap,
    rawScore: overallRaw,
    score: overall,
  })}</p>`;

  return `<details class="pulse-detail-card">
    <summary class="pdc-summary"><span class="pdc-icon">🧠</span><div class="pdc-info"><span class="pdc-title">${esc(t('pulse.aeo.title'))}</span><span class="pdc-hook">${overall}/100 · ${esc(
    readiness
  )}</span></div><span class="pdc-chevron">▸</span></summary>
    <div class="pdc-body">
      <p class="section-desc">${esc(t('pulse.aeo.summaryBody'))}</p>
      ${confidenceRow}
      ${weakRows}
      <p class="section-desc">${t('pulse.aeo.hardGatesHeading')}</p>
      <div class="ob-funnel">${gateRows}</div>
      <p class="section-desc">${t('pulse.aeo.discoveryHeading')}</p>
      ${discoveryRows}
      ${mentionCitationRow}
      <p class="section-desc">${t('pulse.aeo.whyNotVerifiableHeading')}</p>
      ${sourceActionRows}
      <p class="section-desc">${esc(t('pulse.aeo.topRisksHeading'))}</p>
      ${riskRows}
    </div>
  </details>`;
}

/**
 * Auto-pilot: compute a context-aware "next action" for the narrative stack.
 * Ensures the summary row always exposes one clear CTA so lazy/confused
 * users never see an empty screen with nothing to do.
 */
function _buildPulseNextAction({ diagnosis, pk, meta, ranked }) {
  const sev = diagnosis?.severity;
  // Highest priority: severity tells us exactly what the user should look at.
  if (sev === 'needs_attention') {
    return {
      label: 'See what needs attention',
      href: '#narrative-stack-body',
      kind: 'attention',
      icon: '!',
    };
  }
  if (sev === 'watch_this') {
    return {
      label: 'Review watch items',
      href: '#narrative-stack-body',
      kind: 'watch',
      icon: '•',
    };
  }
  // Zero-signal state: data is there but all KPIs are empty.
  const hasSignal =
    (pk && ((pk.clicks || 0) > 0 || (pk.impressions || 0) > 0)) ||
    (Array.isArray(ranked) && ranked.length > 0);
  if (!hasSignal) {
    return {
      label: 'Connect Search Console',
      href: '/my/settings',
      kind: 'connect',
      icon: '+',
    };
  }
  // Stale data fallback: >7d lag → nudge toward refresh.
  if (meta?.dataLagDays > 7) {
    return {
      label: 'Refresh now',
      href: '/my?refresh=1',
      kind: 'refresh',
      icon: '↻',
    };
  }
  // Healthy default: keep the forward motion visible.
  if (Array.isArray(ranked) && ranked.length > 0) {
    return {
      label: 'See top opportunities',
      href: '#ranked-opportunities',
      kind: 'default',
      icon: '→',
    };
  }
  return {
    label: 'Explore growth plan',
    href: '/my?tab=growth',
    kind: 'default',
    icon: '→',
  };
}

/**
 * Auto-pilot: derive a human-readable freshness signal for the narrative
 * stack from the materialized payload meta. Refreshing flag reflects SWR
 * background refresh in flight.
 */
function _buildPulseFreshness(meta) {
  if (!meta) return null;
  let ageMinutes = null;
  if (typeof meta.cacheAgeMs === 'number') {
    ageMinutes = Math.max(0, Math.round(meta.cacheAgeMs / 60000));
  } else if (meta.timestamp) {
    const ts = Date.parse(meta.timestamp);
    if (Number.isFinite(ts)) {
      ageMinutes = Math.max(0, Math.round((Date.now() - ts) / 60000));
    }
  }
  return {
    ageMinutes,
    refreshing: Boolean(meta.refreshing),
  };
}

function _buildPeriodComparisonStrip(periodKPIs, timeContext) {
  if (!periodKPIs || !periodKPIs.previous) {
    return '';
  }

  const previous = periodKPIs.previous;
  const hasBaseline =
    Number.isFinite(previous.clicks) ||
    Number.isFinite(previous.impressions) ||
    Number.isFinite(previous.ctr) ||
    Number.isFinite(previous.position);

  if (!hasBaseline) {
    return '';
  }

  const [currentLabelRaw, previousLabelRaw] = String(timeContext?.label || '').split(' vs ');
  const currentLabel = currentLabelRaw || t('pulse.periodCompareThisPeriod');
  const previousLabel = previousLabelRaw || t('pulse.periodComparePriorPeriod');

  return `<section class="period-compare-strip" role="region" aria-label="This period versus prior period comparison">
    <div class="pcs-header">
      <h3 class="pcs-title">${t('pulse.periodCompareTitle')}</h3>
      <span class="pcs-window">${esc(currentLabel)} vs ${esc(previousLabel)}</span>
    </div>
    <div class="pcs-grid">
      ${_buildPeriodComparisonMetric({
    metric: 'clicks',
    label: 'Clicks',
    current: periodKPIs.clicks,
    previous: previous.clicks,
    delta: periodKPIs.clicksDelta,
  })}
      ${_buildPeriodComparisonMetric({
    metric: 'impressions',
    label: 'Impressions',
    current: periodKPIs.impressions,
    previous: previous.impressions,
    delta: periodKPIs.impressionsDelta,
  })}
      ${_buildPeriodComparisonMetric({
    metric: 'ctr',
    label: 'CTR',
    current: periodKPIs.ctr,
    previous: previous.ctr,
    delta: periodKPIs.ctrDelta,
    formatter: (value) => formatCTR(value),
  })}
      ${_buildPeriodComparisonMetric({
    metric: 'position',
    label: 'Avg Position',
    current: periodKPIs.position,
    previous: previous.position,
    delta: periodKPIs.positionDelta,
    lowerIsBetter: true,
    formatter: (value) => (Number.isFinite(value) ? value.toFixed(1) : '—'),
  })}
    </div>
  </section>`;
}

function _buildPeriodComparisonMetric({
  metric,
  label,
  current,
  previous,
  delta,
  lowerIsBetter = false,
  formatter,
}) {
  const formatValue =
    formatter ||
    ((value) => {
      if (!Number.isFinite(value)) {
        return '—';
      }
      return Math.round(value).toLocaleString();
    });

  const deltaMeta = _formatPeriodDelta(delta, lowerIsBetter);
  return `<article class="pcs-metric" data-metric="${esc(metric)}">
    <span class="pcs-metric-label">${esc(label)}</span>
    <div class="pcs-values" aria-label="${esc(label)} current and prior values">
      <span class="pcs-current">${esc(formatValue(current))}</span>
      <span class="pcs-sep">vs</span>
      <span class="pcs-previous">${esc(formatValue(previous))}</span>
    </div>
    <span class="pcs-delta ${deltaMeta.trend}" data-trend="${deltaMeta.trend}">${esc(deltaMeta.label)}</span>
  </article>`;
}

function _formatPeriodDelta(delta, lowerIsBetter = false) {
  if (!Number.isFinite(delta)) {
    return { trend: 'neutral', label: t('pulse.periodCompareNoBaseline') };
  }
  if (Math.abs(delta) < 0.1) {
    return { trend: 'neutral', label: t('pulse.periodCompareNoChange') };
  }

  const trend = lowerIsBetter
    ? delta < 0
      ? 'positive'
      : 'negative'
    : delta > 0
      ? 'positive'
      : 'negative';
  const arrow = delta > 0 ? '↑' : '↓';
  const rounded = Math.abs(delta) >= 10 ? Math.round(Math.abs(delta)) : Math.abs(delta).toFixed(1);
  const sign = delta > 0 ? '+' : '-';

  return {
    trend,
    label: `${arrow} ${sign}${rounded}% vs prior`,
  };
}

function _buildPeriodReadinessNote(kpiTrend) {
  const availableDays = Array.isArray(kpiTrend?.days) ? kpiTrend.days.length : 0;
  if (availableDays >= COCKPIT_UX.minDaysFor28dView) {
    return '';
  }

  const remaining = COCKPIT_UX.minDaysFor28dView - availableDays;
  return `<p class="period-readiness-note" aria-live="polite">${t('pulse.periodReadiness', { remaining })}</p>`;
}

function _finiteNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function _buildOutboundSummary(outboundStats) {
  if (!outboundStats) {
    return '';
  }
  const status = String(outboundStats.status || 'inactive').toLowerCase();
  const discoveryMode = String(outboundStats.discovery_mode || 'default');
  const approvalOn = Number(outboundStats.require_approval || 0) === 1;
  const cadence = Number(outboundStats.cadence || 25);
  const prompt = String(outboundStats.pool_prompt || '');
  const pendingApprovals = Number(outboundStats.pending_approvals || 0);
  const poolQualified = Number(outboundStats.pool_qualified || 0);
  const statusLabel =
    status === 'active' ? 'Active' : status === 'paused' ? 'Paused' : 'Not active';
  const statusClass =
    status === 'active' ? 'positive' : status === 'paused' ? 'warning' : 'neutral';
  const f = outboundStats.funnel || {};
  const stages = [
    { label: 'Discovered', count: f.discovered || 0 },
    { label: 'Qualified', count: f.qualified || 0 },
    { label: 'Sent', count: f.sent || 0 },
    { label: 'Engaged', count: f.engaged || 0 },
    { label: 'Converted', count: f.converted || 0 },
  ];
  const bars = stages
    .map((s) => {
      const pct = outboundStats.total > 0 ? Math.round((s.count / outboundStats.total) * 100) : 0;
      return `<div class="ob-stage"><span class="ob-label">${s.label}</span><div class="ob-bar-track"><div class="ob-bar-fill" style="width:${pct}%"></div></div><span class="ob-count">${s.count}</span></div>`;
    })
    .join('');

  const discoveryOptions = [
    { id: 'default', label: 'Platform sources' },
    { id: 'global_pool', label: 'Global pool' },
    { id: 'custom', label: 'Custom feed' },
  ]
    .map(
      (opt) => `<label class="outbound-discovery-opt">
        <input type="radio" name="outbound_discovery_mode" value="${opt.id}" ${discoveryMode === opt.id ? 'checked' : ''}
          data-change-action="callFnWithEl" data-fn="outboundSetDiscoveryModeFromRadio">
        <span>${opt.label}</span>
      </label>`
    )
    .join('');

  const cadenceOptions = [10, 25, 50, 100]
    .map(
      (opt) => `<button type="button" class="outbound-cadence-chip ${cadence === opt ? 'outbound-cadence-chip--active' : ''}"
        data-action="callFnWithEl" data-fn="outboundSetCadenceFromChip" data-arg1="${opt}">${opt}/day</button>`
    )
    .join('');

  const poolSection =
    discoveryMode === 'global_pool'
      ? `<div class="outbound-pool-v2">
          <label class="outbound-field-label" for="outbound-pool-prompt-inline">Pool filter prompt</label>
          <textarea id="outbound-pool-prompt-inline" class="outbound-pool-prompt" maxlength="500" placeholder="B2B SaaS with active product blogs">${esc(prompt)}</textarea>
          <div class="outbound-control-row outbound-control-row-actions">
            <button class="btn-secondary" data-action="callFnWithEl" data-fn="outboundSavePoolPrompt">Save prompt</button>
          </div>
          <div class="outbound-field-label">Cadence</div>
          <div class="outbound-cadence-row">${cadenceOptions}</div>
          <div class="outbound-meta-text">Pool qualified: ${poolQualified} · Pending approvals: ${pendingApprovals}</div>
        </div>`
      : `<div class="outbound-meta-text">Pending approvals: ${pendingApprovals}</div>`;

  const actionButton =
    status === 'active'
      ? '<button class="btn-secondary" data-action="callFn" data-fn="outboundPause">Pause</button>'
      : '<button class="btn-primary" data-action="callFn" data-fn="outboundActivate">Activate</button>';

  return `<details class="pulse-detail-card">
    <summary class="pdc-summary"><span class="pdc-icon">📤</span><div class="pdc-info"><span class="pdc-title">Outbound Pipeline</span><span class="pdc-hook">${outboundStats.total} prospects · ${f.converted || 0} converted</span></div><span class="pdc-chevron">▸</span></summary>
    <div class="pdc-body">
      <div class="outbound-control-row">
        <span class="outbound-status-pill outbound-status-${statusClass}">${statusLabel}</span>
        <div class="outbound-discovery-grid">${discoveryOptions}</div>
      </div>
      <div class="outbound-control-row outbound-control-row-actions">
        ${actionButton}
        <button class="btn-secondary" data-action="callFn" data-fn="openOutboundPending">Pending queue</button>
      </div>
      ${poolSection}
      <label class="outbound-approval-toggle-wrap">
        <input type="checkbox" ${approvalOn ? 'checked' : ''} data-change-action="callFnWithEl" data-fn="outboundSetApprovalFromToggle">
        <span>Require approval before send</span>
      </label>
      <div class="ob-funnel">${bars}</div>
    </div>
  </details>`;
}

function _buildGovernanceSloSummary(governanceSlo) {
  const total = Number(governanceSlo?.total || 0);
  if (!Number.isFinite(total) || total <= 0) {
    return '';
  }

  const passed = Number(governanceSlo?.passed || 0);
  const observed = Number(governanceSlo?.observed_violation || 0);
  const blocked = Number(governanceSlo?.blocked || 0);
  const bypassed = Number(governanceSlo?.bypassed || 0);
  const enforced = passed + blocked;
  const enforcementRate = Math.round((enforced / total) * 100);
  const blockRate = Math.round((blocked / total) * 100);

  const rows = [
    { label: 'Passed', count: passed },
    { label: 'Observed Violation', count: observed },
    { label: 'Blocked', count: blocked },
    { label: 'Bypassed', count: bypassed },
  ]
    .filter((row) => row.count > 0)
    .map((row) => {
      const pct = Math.round((row.count / total) * 100);
      return `<div class="ob-stage"><span class="ob-label">${row.label}</span><div class="ob-bar-track"><div class="ob-bar-fill" style="width:${pct}%"></div></div><span class="ob-count">${row.count}</span></div>`;
    })
    .join('');

  const sources = Object.entries(governanceSlo?.sources || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([source, count]) => `${source}: ${count}`)
    .join(' · ');

  return `<details class="pulse-detail-card">
    <summary class="pdc-summary"><span class="pdc-icon">🛡️</span><div class="pdc-info"><span class="pdc-title">Governance SLO</span><span class="pdc-hook">${enforcementRate}% enforced · ${blockRate}% blocked · ${total} decisions</span></div><span class="pdc-chevron">▸</span></summary>
    <div class="pdc-body">
      <div class="ob-funnel">${rows}</div>
      ${sources ? `<p class="section-desc">Top sources: ${esc(sources)}</p>` : ''}
      <p class="section-desc">Coverage reflects decisions observed in the last 30 days.</p>
    </div>
  </details>`;
}

/**
 * Situation awareness banner — surfaces aiForecasts.situation in Layer 1
 * so the "you're visible but not compelling" diagnosis is always shown.
 */
function _buildAiForecastSituation(aiForecasts) {
  const situation = aiForecasts?.situation;
  if (!situation) return '';
  return `<div class="ai-situation-banner" role="note">
    <span class="ai-situation-icon">💡</span>
    <p class="ai-situation-text">${esc(situation)}</p>
  </div>`;
}

/**
 * Unscanned pages notice — shown in Weekly Mission when top-ranked pages
 * have currentTitle: null, indicating recommendations are estimates.
 */
function _buildUnscannedPagesNotice(ranked) {
  if (!Array.isArray(ranked) || ranked.length === 0) return '';
  const topTask = ranked[0];
  const pages = topTask?.pageDetails || [];
  const unscannedCount = pages.filter((p) => p.currentTitle === null).length;
  if (unscannedCount === 0) return '';
  return `<div class="unscanned-notice" role="alert">
    <span class="unscanned-icon">🔍</span>
    <span class="unscanned-text">${t('pulse.unscannedNotice')}</span>
    <button class="btn-small" data-action="triggerContentCrawl">${t('pulse.unscannedAction')}</button>
  </div>`;
}

/**
 * Technical health triage card — surfaces 404 rate and cache hit rate.
 * Only shown when error rates are significant (4xx > 5% or cache < 20%).
 */
function _buildTechHealthCard(siteStats) {
  const status = siteStats?.cfStatusCodes;
  const cacheHit = siteStats?.cfCacheHitRate;
  const has4xxIssue = status && status.errorRate4xx > 0.05;
  const has5xxIssue = status && status.errorRate5xx > 0.005;
  const hasCacheIssue = typeof cacheHit === 'number' && cacheHit < 0.2;
  if (!has4xxIssue && !has5xxIssue && !hasCacheIssue) return '';

  const errorPct = status ? Math.round(status.errorRate4xx * 100) : 0;
  const cachePct = typeof cacheHit === 'number' ? Math.round(cacheHit * 100) : null;
  const error404 = status?.breakdown?.find?.((b) => b.status === 404)?.count || 0;

  const rows = [];
  if (has4xxIssue) {
    rows.push(`<div class="th-row th-row-warn">
      <span class="th-icon">⚠️</span>
      <span class="th-label">${t('pulse.techHealth.errorRate4xx', { pct: errorPct })}</span>
      ${error404 > 0 ? `<span class="th-detail">${t('pulse.techHealth.error404', { count: error404.toLocaleString() })}</span>` : ''}
    </div>`);
  }
  if (has5xxIssue) {
    const svrPct = Math.round(status.errorRate5xx * 100 * 10) / 10;
    rows.push(`<div class="th-row th-row-error">
      <span class="th-icon">🚨</span>
      <span class="th-label">${t('pulse.techHealth.errorRate5xx', { pct: svrPct })}</span>
    </div>`);
  }
  if (hasCacheIssue) {
    rows.push(`<div class="th-row th-row-warn">
      <span class="th-icon">⚡</span>
      <span class="th-label">${t('pulse.techHealth.cacheHit', { pct: cachePct })}</span>
      <span class="th-detail">${t('pulse.techHealth.cacheLow')}</span>
    </div>`);
  }

  const hook = t('pulse.techHealth.hook', { errorPct, cachePct: cachePct ?? '—' });
  return `<details class="pulse-detail-card">
    <summary class="pdc-summary"><span class="pdc-icon">🔧</span><div class="pdc-info"><span class="pdc-title">${t('pulse.techHealth.heading')}</span><span class="pdc-hook">${esc(hook)}</span></div><span class="pdc-chevron">▸</span></summary>
    <div class="pdc-body">
      <div class="th-rows">${rows.join('')}</div>
      <p class="section-desc">${t('pulse.techHealth.explanation')}</p>
    </div>
  </details>`;
}

/**
 * Forecast callout — surfaces aiForecasts predictions in Layer 2.
 * Filters to high-confidence predictions only (>= 0.35).
 * Fixes stale "Connect more data sources" copy when sources ARE connected.
 */
function _buildForecastCallout(aiForecasts, meta) {
  if (!aiForecasts) return '';
  const predictions = (aiForecasts.predictions || []).filter(
    (p) => p.confidence >= 0.35 && Math.abs(p.changePercent) >= 5
  );
  const situation = aiForecasts.situation;
  const overallOutlook = aiForecasts.overallOutlook;
  // theOneThing guard: suppress "connect more data sources" when data IS connected
  const sourceCount = meta?.sourceCount ?? (meta?.gscConnected ? 1 : 0);
  const rawTheOneThing = aiForecasts.theOneThing || '';
  const isStaleConnectMessage = rawTheOneThing.toLowerCase().includes('connect more data');
  const theOneThing = isStaleConnectMessage && sourceCount > 0 ? null : rawTheOneThing || null;

  if (!predictions.length && !theOneThing && !overallOutlook) return '';

  const predRows = predictions
    .map((p) => {
      const dir = p.changePercent > 0 ? 'up' : 'down';
      const arrow = p.changePercent > 0 ? '↑' : '↓';
      const sign = p.changePercent > 0 ? '+' : '';
      return `<div class="fc-pred fc-pred-${dir}">
        <span class="fc-metric">${esc(p.metric)}</span>
        <span class="fc-change">${arrow} ${sign}${Math.round(p.changePercent)}%${p.displaySuffix || ''}</span>
        <span class="fc-conf">${Math.round(p.confidence * 100)}% confidence</span>
      </div>`;
    })
    .join('');

  const hook = overallOutlook ? truncate(overallOutlook, 80) : (predictions.length > 0 ? `${predictions.length} signal${predictions.length !== 1 ? 's' : ''} computed` : '');

  return `<details class="pulse-detail-card">
    <summary class="pdc-summary"><span class="pdc-icon">📈</span><div class="pdc-info"><span class="pdc-title">${t('pulse.forecast.heading')}</span><span class="pdc-hook">${esc(hook)}</span></div><span class="pdc-chevron">▸</span></summary>
    <div class="pdc-body">
      ${predRows ? `<div class="fc-predictions">${predRows}</div>` : ''}
      ${theOneThing ? `<div class="fc-one-thing"><span class="fc-one-thing-label">${t('pulse.forecast.theOneThing')}: </span>${esc(theOneThing)}</div>` : ''}
    </div>
  </details>`;
}

/**
 * Capability scores card — translates the computed TR/SC/ANS/TE/OE scores
 * into plain-language weakness labels for the top-ranked insight.
 */
function _buildCapabilityScoresCard(ranked) {
  const top = ranked?.[0];
  const cs = top?.capabilityScores;
  if (!cs) return '';

  const dims = [
    { key: 'technicalReliability', label: t('pulse.capScores.technicalReliability'), score: cs.technicalReliability },
    { key: 'semanticClarity', label: t('pulse.capScores.semanticClarity'), score: cs.semanticClarity },
    { key: 'answerability', label: t('pulse.capScores.answerability'), score: cs.answerability },
    { key: 'trustEvidence', label: t('pulse.capScores.trustEvidence'), score: cs.trustEvidence },
    { key: 'opportunityEconomics', label: t('pulse.capScores.opportunityEconomics'), score: cs.opportunityEconomics },
  ];

  const rows = dims
    .filter((d) => typeof d.score === 'number')
    .map((d) => {
      const pct = Math.min(100, Math.max(0, Math.round(d.score)));
      const level = pct < 40 ? 'low' : pct < 70 ? 'medium' : 'high';
      const levelLabel = t(`pulse.capScores.${level}`);
      return `<div class="cap-row cap-row-${level}">
        <span class="cap-label">${esc(d.label)}</span>
        <div class="cap-bar-track"><div class="cap-bar-fill" style="width:${pct}%"></div></div>
        <span class="cap-score">${pct}</span>
        <span class="cap-level-label">${esc(levelLabel)}</span>
      </div>`;
    })
    .join('');

  if (!rows) return '';

  const weakDims = dims.filter((d) => typeof d.score === 'number' && d.score < 40).map((d) => d.label);
  const hook = weakDims.length > 0 ? `${weakDims.join(', ')} ${weakDims.length === 1 ? 'is' : 'are'} weak` : `Score: ${top.modeWeightedCapabilityScore ?? '—'}/100`;

  return `<details class="pulse-detail-card">
    <summary class="pdc-summary"><span class="pdc-icon">📊</span><div class="pdc-info"><span class="pdc-title">${t('pulse.capScores.heading')}</span><span class="pdc-hook">${esc(hook)}</span></div><span class="pdc-chevron">▸</span></summary>
    <div class="pdc-body">
      <div class="cap-rows">${rows}</div>
    </div>
  </details>`;
}

function buildExecutiveSummary(verdict, findings, meta) {
  const windowLabel = meta?.dateRange || meta?.gscMeta?.dateRange || t('pulse.execSummary.timeWindow');
  return `
  <section class="exec-summary-section">
    <h3 class="subsection-heading">${t('pulse.execSummary.heading')}</h3>
    <p class="exec-time-window">${t('pulse.execSummary.timeWindowLabel', { window: esc(windowLabel) })}</p>
    <div class="exec-verdict">${verdict}</div>
    ${findings?.length
      ? `
    <div class="exec-findings">
      ${findings
        .map(
          (f) => `
        <div class="exec-finding">
          <span class="exec-finding-icon">${f.icon || '\u2022'}</span>
          <div><strong>${esc(f.title || '')}</strong><br><span class="exec-finding-detail">${esc(f.detail || '')}</span></div>
        </div>
      `
        )
        .join('')}
    </div>`
      : ''
    }
  </section>`;
}

function buildJourneyLens(journeyData, journeyNarrative, highValueQueries) {
  const { totalIntentQueries, informationalCount, commercialCount, transactionalCount } =
    journeyData;
  return `
  <section class="journey-lens">
    <h2 class="section-heading">Your User Journey</h2>
    <p class="section-desc">Where in their decision process do people find you? This shapes what content to create next.</p>
    <div class="journey-funnel">
      <div class="jf-stage ${informationalCount > 0 ? 'jf-active' : 'jf-empty'}" style="--stage-pct: ${totalIntentQueries > 0 ? Math.round((informationalCount / totalIntentQueries) * 100) : 0}%">
        <div class="jf-bar"><div class="jf-fill jf-awareness"></div></div>
        <div class="jf-label">
          <strong>Awareness</strong>
          <span class="jf-count">${informationalCount} keyword${informationalCount !== 1 ? 's' : ''}</span>
        </div>
        <span class="jf-desc">People learning, researching, asking questions</span>
      </div>
      <div class="jf-stage ${commercialCount > 0 ? 'jf-active' : 'jf-empty'}" style="--stage-pct: ${totalIntentQueries > 0 ? Math.round((commercialCount / totalIntentQueries) * 100) : 0}%">
        <div class="jf-bar"><div class="jf-fill jf-consideration"></div></div>
        <div class="jf-label">
          <strong>Consideration</strong>
          <span class="jf-count">${commercialCount} keyword${commercialCount !== 1 ? 's' : ''}</span>
        </div>
        <span class="jf-desc">Comparing options, reading reviews, evaluating</span>
      </div>
      <div class="jf-stage ${transactionalCount > 0 ? 'jf-active' : 'jf-empty'}" style="--stage-pct: ${totalIntentQueries > 0 ? Math.round((transactionalCount / totalIntentQueries) * 100) : 0}%">
        <div class="jf-bar"><div class="jf-fill jf-decision"></div></div>
        <div class="jf-label">
          <strong>Decision</strong>
          <span class="jf-count">${transactionalCount} keyword${transactionalCount !== 1 ? 's' : ''}</span>
        </div>
        <span class="jf-desc">Ready to act, buy, sign up, or contact</span>
      </div>
    </div>
    <div class="journey-narrative">
      <span class="jn-icon">🧠</span>
      <p>${journeyNarrative}${highValueQueries.length > 0 ? ' <strong>' + highValueQueries.length + ' high-value keyword' + (highValueQueries.length !== 1 ? 's' : '') + "</strong> where you're underperforming — these are decision-stage searches where you should be winning." : ''}</p>
    </div>
  </section>`;
}

function buildIntentMismatches(mismatches) {
  return `
  <section class="intent-mismatches">
    <h3 class="subsection-heading">⚠️ Journey-Stage Mismatches <span class="count-badge">${mismatches.length}</span></h3>
    <p class="section-desc">Your page answers the wrong question. The user wants one thing, but your page delivers another — that's why they're bouncing.</p>
    <div class="mismatch-list">
      ${mismatches
      .slice(0, 3)
      .map(
        (m) => `
      <div class="mismatch-card">
        <div class="mm-header">
          <span class="mm-query">"${esc(m.query)}"</span>
          <span class="mm-type mm-type-${(m.intent || '').toLowerCase()}">${esc(m.intent || '')}</span>
        </div>
        <div class="mm-explanation">${esc(m.explanation || '')}</div>
        <div class="mm-fix">
          <span class="mm-fix-icon">🛠️</span>
          <span>${esc(m.fix || '')}</span>
        </div>
        ${m.impressions ? `<span class="mm-impact">${m.impressions.toLocaleString()} people search this way</span>` : ''}
      </div>`
      )
      .join('')}
    </div>
    ${mismatches.length > 3 ? `<button class="show-all-btn" data-action="callFn" data-fn="switchView" data-arg1="explore">See all ${mismatches.length} mismatches →</button>` : ''}
  </section>`;
}

function buildQuickWins(quickWins) {
  return `
  <section class="quick-wins">
    <h2 class="section-heading">Quick Wins <span class="badge-time">⚡ under 15 min each</span></h2>
    <p class="section-desc">Small changes that can improve your search presence right away.</p>
    <div class="qw-grid">
      ${quickWins
      .map(
        (qw) => `
        <div class="qw-card" data-severity="${qw.severity}">
          <span class="qw-path">${esc(qw.path)}</span>
          <span class="qw-task">${esc(qw.task)}</span>
          <div class="qw-footer">
            <span class="qw-time">⚡ ${esc(qw.time)}</span>
            <button class="qw-go" data-action="callFn" data-fn="startQuickWin" data-arg1="${esc(qw.insightId)}" data-arg2="${esc(qw.url)}">Do it →</button>
          </div>
        </div>
      `
      )
      .join('')}
    </div>
  </section>`;
}

// ═══════════════════════════════════════════════════════════════
// buildHealthBreakdown, buildTrafficTrend, buildKeywordIntelligence,
// buildTopKeywords, buildStrikingDistance, buildHighImpLowCtr,
// buildSiteOverview — migrated to explore-view.mjs (local) and
// card-library.mjs (shared reusable cards)
// ═══════════════════════════════════════════════════════════════

function buildImpactHero(impactData) {
  if (!impactData) {
    return '';
  }
  if (impactData.recentWins?.length) {
    return `
    <section class="impact-hero">
      <div class="impact-hero-header">
        <span class="impact-hero-icon">🏆</span>
        <span class="impact-hero-title">Your Work Is Paying Off</span>
        <span class="impact-hero-subtitle">${impactData.overall.total} actions measured over ${impactData.overall.total > 3 ? 'the last 90 days' : 'recent weeks'}</span>
      </div>
      <div class="impact-hero-kpis">
        <div class="ih-kpi">
          <span class="ih-kpi-value positive">${impactData.overall.successRate}%</span>
          <span class="ih-kpi-label">Success Rate</span>
        </div>
        <div class="ih-kpi">
          <span class="ih-kpi-value positive">${impactData.overall.successful || 0}</span>
          <span class="ih-kpi-label">Proven Wins</span>
        </div>
        <div class="ih-kpi">
          <span class="ih-kpi-value neutral">${impactData.overall.total}</span>
          <span class="ih-kpi-label">Actions Measured</span>
        </div>
        <div class="ih-kpi">
          <span class="ih-kpi-value neutral">${Math.round((impactData.overall.avgConfidence || 0) * 100)}%</span>
          <span class="ih-kpi-label">Avg Confidence</span>
        </div>
      </div>
      <!-- Additional content trimmed for brevity - see original file for full section -->
    </section>`;
  }
  if (impactData.overall?.total > 0) {
    return `
    <section class="impact-hero impact-hero-accent-border">
      <div class="impact-hero-header">
        <span class="impact-hero-icon">📊</span>
        <span class="impact-hero-title">Impact Measurement Active</span>
      </div>
      <p class="section-desc m-0">
        ${impactData.overall.total} action${impactData.overall.total !== 1 ? 's' : ''} being tracked.
        ${impactData.overall.successRate}% success rate so far.
        Complete more recommendations — the system measures results at 7, 14, and 28 days automatically.
      </p>
    </section>`;
  }
  return '';
}

function buildContentHealth(contentAudit, contentRewrites, contentIssueCount) {
  if (!contentAudit?.pages?.length && !contentRewrites?.rewrites?.length) {
    return `
    <details class="pulse-reveal">
      <summary class="pulse-reveal-summary">
        <span class="pr-icon">📝</span>
        <span class="pr-title">Content Health</span>
        <span class="pr-hint">No pages scanned yet</span>
        <span class="pr-chevron">▸</span>
      </summary>
      <div class="pulse-reveal-body">
        <section class="content-audit-section">
          <div class="empty-state-card"><p>No pages scanned yet.</p><button class="btn-small" data-action="triggerContentCrawl">Scan My Pages</button></div>
        </section>
      </div>
    </details>`;
  }
  return `
    <details class="pulse-reveal">
      <summary class="pulse-reveal-summary">
        <span class="pr-icon">📝</span>
        <span class="pr-title">Content Health</span>
        <span class="pr-hint">${contentAudit?.pages?.length ? contentAudit.pages.length + ' pages scanned' + (contentIssueCount > 0 ? ' · ' + contentIssueCount + ' with issues' : ' · all clean') : ''}${contentRewrites?.rewrites?.length ? (contentAudit?.pages?.length ? ' · ' : '') + contentRewrites.rewrites.length + ' AI rewrites' : ''}</span>
        <span class="pr-chevron">▸</span>
      </summary>
      <div class="pulse-reveal-body">
        <!-- Trimmed for brevity - full content in original file -->
      </div>
    </details>`;
}

// ─────────────────────────────────────────────────────────────
// Impact Results Banner (proactive narrative from session state)
// ─────────────────────────────────────────────────────────────

/**
 * Surfaces proactive impact narratives for returning users whose
 * completed tasks have passed the observation window and show
 * measurable positive impact. This is the missing "feedback loop"
 * that transforms the tool from a to-do list into a learning system.
 *
 * @param {Object|null} sessionState - From buildSessionState()
 * @returns {string} HTML
 */
function _buildImpactResultsBanner(sessionState) {
  if (!sessionState?.isReturning) {
    return '';
  }

  const tasksWithImpact = (sessionState.completedTasks || []).filter(
    (t) => t.isPastWindow && t.impact && t.impact.direction === 'positive'
  );

  const tasksStillWaiting = (sessionState.completedTasks || []).filter(
    (t) => !t.isPastWindow && t.daysSince != null
  );

  if (tasksWithImpact.length === 0 && tasksStillWaiting.length === 0) {
    return '';
  }

  let html = '<section class="impact-results-banner">';

  // Proactive wins
  if (tasksWithImpact.length > 0) {
    const totalAdditionalVisitors = tasksWithImpact.reduce(
      (sum, t) => sum + (t.impact.additionalVisitors || 0),
      0
    );

    html += `
      <div class="irb-header">
        <span class="irb-icon">🏆</span>
        <h3 class="irb-title">Your Work Is Paying Off</h3>
      </div>
      <div class="irb-wins">`;

    for (const task of tasksWithImpact) {
      const imp = task.impact;
      const metricLabel =
        imp.metric === 'clicks'
          ? 'clicks'
          : imp.metric === 'impressions'
            ? 'impressions'
            : imp.metric === 'ctr'
              ? 'CTR'
              : imp.metric === 'position'
                ? 'ranking'
                : imp.metric;

      const fromStr =
        imp.metric === 'ctr'
          ? imp.fromValue.toFixed(1) + '%'
          : imp.metric === 'position'
            ? '#' + imp.fromValue.toFixed(1)
            : imp.fromValue.toLocaleString();
      const toStr =
        imp.metric === 'ctr'
          ? imp.toValue.toFixed(1) + '%'
          : imp.metric === 'position'
            ? '#' + imp.toValue.toFixed(1)
            : imp.toValue.toLocaleString();

      html += `
        <div class="irb-win-card">
          <span class="irb-win-days">${task.daysSince}d ago</span>
          <span class="irb-win-metric">${metricLabel}: ${fromStr} → <strong class="irb-positive">${toStr}</strong></span>
          ${imp.additionalVisitors > 0 ? `<span class="irb-win-visitors">+${imp.additionalVisitors} additional visitors</span>` : ''}
        </div>`;
    }

    html += '</div>';

    if (totalAdditionalVisitors > 0) {
      html += `<p class="irb-summary">Your optimizations have driven an estimated <strong>+${totalAdditionalVisitors}</strong> additional visitors since you made the changes.</p>`;
    }
  }

  // Tasks still within observation window
  if (tasksStillWaiting.length > 0) {
    const soonest = Math.min(
      ...tasksStillWaiting.map((t) => t.observationWindowDays - t.daysSince)
    );
    html += `
      <div class="irb-waiting">
        <span class="irb-waiting-icon">⏳</span>
        <span class="irb-waiting-text">${tasksStillWaiting.length} completed task${tasksStillWaiting.length !== 1 ? 's' : ''} still within observation window. Earliest results expected in ~${Math.max(1, soonest)} day${soonest !== 1 ? 's' : ''}.</span>
      </div>`;
  }

  html += '</section>';
  return html;
}

// ─────────────────────────────────────────────────────────────
// Weekly Mission Helpers
// ─────────────────────────────────────────────────────────────

/**
 * Select up to 3 tasks from ranked priorities that fit a weekly time budget.
 * Excludes tasks with very long time estimates (multi-week/month scope).
 *
 * @param {Array} ranked - Ranked priority list
 * @param {number} maxHours - Maximum combined hours for the week
 * @returns {Array} Up to 3 tasks
 */
function _selectWeeklyTasks(ranked, maxHours = 4) {
  if (!ranked || ranked.length === 0) {
    return [];
  }

  const candidates = ranked.filter((r) => {
    // Exclude completed/dismissed
    if (
      r.status === 'completed' ||
      r.status === 'verified' ||
      r.status === 'dismissed' ||
      r.status === 'expired'
    ) {
      return false;
    }
    // Exclude tasks with very long effort (multi-week or month)
    const time = String(r.effortTime || '').toLowerCase();
    if (time.includes('month') || time.includes('week') || time.includes('ongoing')) {
      return false;
    }
    return true;
  });

  // Pick top 3 that fit within the weekly budget
  const selected = [];
  let totalMinutes = 0;
  const budgetMinutes = maxHours * 60;

  for (const task of candidates) {
    if (selected.length >= 3) {
      break;
    }
    const minutes = _parseMinutes(task.effortTime);
    if (totalMinutes + minutes <= budgetMinutes) {
      selected.push(task);
      totalMinutes += minutes;
    }
  }

  // If we couldn't fit 3, just take the top ones regardless
  if (selected.length === 0 && candidates.length > 0) {
    return candidates.slice(0, 3);
  }

  return selected;
}

/** Parse effort time string to approximate minutes */
function _parseMinutes(effortTime) {
  if (!effortTime) {
    return 30;
  }
  const str = String(effortTime).toLowerCase();
  const numMatch = str.match(/(\d+)/);
  const num = numMatch ? parseInt(numMatch[1]) : 30;
  if (str.includes('hour')) {
    return num * 60;
  }
  if (str.includes('min')) {
    return num;
  }
  if (str.includes('day')) {
    return num * 480;
  }
  return num;
}

/**
 * Get weekly mission state from KV-backed data or sensible defaults.
 * Server-side uses KV state; client-side JS syncs localStorage ↔ KV.
 * @param {Object|null} kvState - State from KV_HISTORY (via loadLatestAnalyticsData)
 */
function _getWeekState(kvState) {
  if (kvState && typeof kvState === 'object') {
    const completedArr = Array.isArray(kvState.completed) ? kvState.completed : [];
    return {
      currentIndex: completedArr.length,
      completed: completedArr.length,
      completedIds: completedArr,
      totalImpactLow: kvState.totalImpactLow || 0,
      totalImpactHigh: kvState.totalImpactHigh || 0,
    };
  }
  return {
    currentIndex: 0,
    completed: 0,
    completedIds: [],
    totalImpactLow: 0,
    totalImpactHigh: 0,
  };
}

// ─── Enhanced Traffic Sources Detail Panel ──────────────────────────────────

function _buildTrafficSourcesDetail(siteStats) {
  const ts = siteStats.trafficSources;
  const bot = siteStats.cfBotTraffic;
  const refs = siteStats.cfReferrers;
  const status = siteStats.cfStatusCodes;

  // No enhanced data available — return empty
  if (!ts && !bot && !refs) {
    return '';
  }

  let html = `<details class="traffic-sources-detail">
    <summary class="traffic-sources-summary">
      <span class="traffic-sources-toggle-icon">▸</span>
      <span>Traffic breakdown</span>
      ${bot?.botPercentage > 0 ? `<span class="traffic-badge traffic-badge-bot">${bot.botPercentage.toFixed(0)}% bot</span>` : ''}
      ${ts?.aiTraffic?.requests > 0 ? `<span class="traffic-badge traffic-badge-ai">${ts.aiTraffic.requests.toLocaleString()} AI</span>` : ''}
      ${status?.errorRate5xx > 0.01 ? `<span class="traffic-badge traffic-badge-error">${(status.errorRate5xx * 100).toFixed(1)}% 5xx</span>` : ''}
    </summary>
    <div class="traffic-sources-content">`;

  // ── Source bar chart ────────────────────────────────────────────
  if (ts?.hasData) {
    const totalHuman = ts.organic + ts.direct;
    const orgPct = totalHuman > 0 ? (ts.organic / totalHuman) * 100 : 0;
    const dirPct = totalHuman > 0 ? (ts.direct / totalHuman) * 100 : 0;

    html += `<div class="ts-bar-section">
      <div class="ts-bar-header">Human Traffic</div>
      <div class="ts-bar">
        <div class="ts-bar-segment ts-bar-organic" style="width:${orgPct.toFixed(1)}%" title="Organic search: ${ts.organic.toLocaleString()}"></div>
        <div class="ts-bar-segment ts-bar-direct" style="width:${dirPct.toFixed(1)}%" title="Direct + referral: ${ts.direct.toLocaleString()}"></div>
      </div>
      <div class="ts-bar-legend">
        <span class="ts-legend-item"><span class="ts-dot ts-dot-organic"></span> Organic ${ts.organic.toLocaleString()}</span>
        <span class="ts-legend-item"><span class="ts-dot ts-dot-direct"></span> Direct/Referral ${ts.direct.toLocaleString()}</span>
        ${ts.bot > 0 ? `<span class="ts-legend-item"><span class="ts-dot ts-dot-bot"></span> Bot ${ts.bot.toLocaleString()}</span>` : ''}
      </div>
    </div>`;

    // ── Referrer categories ────────────────────────────────────────
    const cats = ts.referrerCategories || {};
    const catEntries = [
      { label: 'Search Engines', value: cats.search || 0, cls: 'ts-cat-search' },
      { label: 'AI Assistants', value: cats.ai || 0, cls: 'ts-cat-ai' },
      { label: 'Social Media', value: cats.social || 0, cls: 'ts-cat-social' },
      { label: 'Dev Platforms', value: cats.dev || 0, cls: 'ts-cat-dev' },
      { label: 'Direct', value: cats.direct || 0, cls: 'ts-cat-direct' },
      { label: 'Other Referrals', value: cats.referral || 0, cls: 'ts-cat-referral' },
    ].filter((c) => c.value > 0);

    if (catEntries.length > 0) {
      html += `<div class="ts-categories">
        <div class="ts-cat-header">Traffic by Source</div>
        <div class="ts-cat-grid">
          ${catEntries
          .map(
            (c) => `<div class="ts-cat-item ${c.cls}">
            <span class="ts-cat-value">${c.value.toLocaleString()}</span>
            <span class="ts-cat-label">${esc(c.label)}</span>
          </div>`
          )
          .join('')}
        </div>
      </div>`;
    }
  }

  // ── AI Crawler Activity ────────────────────────────────────────
  const aiCrawlers = ts?.aiTraffic?.botTypes || [];
  if (aiCrawlers.length > 0) {
    html += `<div class="ts-ai-section">
      <div class="ts-ai-header">🤖 AI Crawler Activity</div>
      <div class="ts-ai-list">
        ${aiCrawlers
        .map(
          (b) => `<div class="ts-ai-item">
          <span class="ts-ai-name">${esc(b.userAgent)}</span>
          <span class="ts-ai-count">${b.requests.toLocaleString()} req</span>
        </div>`
        )
        .join('')}
      </div>
    </div>`;
  }

  // ── Cross-Platform AI Agent Visits (Firebase/Vercel/Netlify) ──
  const fb = siteStats.firebase;
  const vc = siteStats.vercel;
  const nl = siteStats.netlify;
  const crossPlatformAi =
    (fb?.aiAgentReferrals || 0) + (vc?.aiAgentReferrals || 0) + (nl?.aiAgentReferrals || 0);
  if (crossPlatformAi > 0) {
    const sources = [
      ...(fb?.aiAgentSources || []),
      ...(vc?.aiAgentSources || []),
      ...(nl?.aiAgentSources || []),
    ]
      .sort((a, b) => (b.sessions || b.visitors || 0) - (a.sessions || a.visitors || 0))
      .slice(0, 5);

    html += `<div class="ts-ai-section mt-space-md">
      <div class="ts-ai-header">🤖 AI-Agent Visits (Analytics Platforms)</div>
      <div class="ts-ai-note">
        ${crossPlatformAi.toLocaleString()} sessions from ChatGPT, Perplexity, Claude &amp; others — invisible in GSC
      </div>
      ${sources.length > 0
        ? `<div class="ts-ai-list">
        ${sources
          .map(
            (s) => `<div class="ts-ai-item">
          <span class="ts-ai-name">${esc(s.source || s.referrer || 'unknown')}</span>
          <span class="ts-ai-count">${(s.sessions || s.visitors || 0).toLocaleString()}</span>
        </div>`
          )
          .join('')}
      </div>`
        : ''
      }
    </div>`;
  }

  // ── Top Referrers ────────────────────────────────────────────
  if (refs?.length > 0) {
    const topRefs = refs.filter((r) => r.referrer !== '(direct)').slice(0, 8);
    if (topRefs.length > 0) {
      html += `<div class="ts-referrers-section">
        <div class="ts-ref-header">Top Referrers</div>
        <div class="ts-ref-list">
          ${topRefs
          .map((r) => {
            const catIcon =
              r.category === 'ai'
                ? '🤖'
                : r.category === 'social'
                  ? '📱'
                  : r.category === 'search'
                    ? '🔍'
                    : r.category === 'dev'
                      ? '💻'
                      : '🔗';
            return `<div class="ts-ref-item">
              <span class="ts-ref-icon">${catIcon}</span>
              <span class="ts-ref-domain">${esc(r.referrer)}</span>
              <span class="ts-ref-count">${r.requests.toLocaleString()}</span>
            </div>`;
          })
          .join('')}
        </div>
      </div>`;
    }
  }

  // ── Error Rate Alert ───────────────────────────────────────────
  if (status?.errorRate5xx > 0.005 || status?.errorRate4xx > 0.1) {
    html += `<div class="ts-error-section">
      <div class="ts-error-header">⚠ HTTP Error Rates</div>
      <div class="ts-error-stats">
        ${status.errorRate4xx > 0 ? `<span class="ts-error-stat ts-error-4xx">${(status.errorRate4xx * 100).toFixed(1)}% client errors (4xx)</span>` : ''}
        ${status.errorRate5xx > 0 ? `<span class="ts-error-stat ts-error-5xx">${(status.errorRate5xx * 100).toFixed(1)}% server errors (5xx)</span>` : ''}
      </div>
    </div>`;
  }

  html += `</div></details>`;
  return html;
}

// ─── Multi-Source Comparison Card ────────────────────────────────────────────

/**
 * Build a "Source Comparison" panel showing side-by-side data from every
 * connected platform. This is the "unified view" differentiator — no
 * competitor shows GSC + GA4 + CF + Vercel/Netlify in one glance.
 *
 * Rendered with at least a Google Search baseline row.
 */
function _buildMultiSourceComparison(pk, siteStats) {
  const sources = [];

  // GSC (organic search)
  sources.push({
    name: 'Google Search',
    icon: '🔍',
    metric: 'clicks',
    value: pk.clicks || 0,
    label: 'organic clicks',
    secondary: pk.impressions ? `${pk.impressions.toLocaleString()} impressions` : null,
    color: 'var(--accent)',
  });

  // Cloudflare
  if (siteStats.cfVisitors > 0) {
    sources.push({
      name: 'Cloudflare',
      icon: '☁️',
      metric: 'visitors',
      value: siteStats.cfVisitors,
      label: 'edge visitors',
      secondary: siteStats.cfPageViews
        ? `${siteStats.cfPageViews.toLocaleString()} pageviews`
        : null,
      color: '#f48120',
    });
  }

  // Firebase / GA4
  const fb = siteStats.firebase;
  if (fb?.sessions > 0) {
    sources.push({
      name: 'GA4',
      icon: '🔥',
      metric: 'sessions',
      value: fb.sessions,
      label: 'sessions',
      secondary: fb.pageviews ? `${fb.pageviews.toLocaleString()} pageviews` : null,
      color: '#fcca3f',
    });
  }

  // Vercel
  const vc = siteStats.vercel;
  if (vc?.visitors > 0) {
    sources.push({
      name: 'Vercel',
      icon: '▲',
      metric: 'visitors',
      value: vc.visitors,
      label: 'visitors',
      secondary: vc.pageviews ? `${vc.pageviews.toLocaleString()} pageviews` : null,
      color: '#fff',
    });
  }

  // Netlify
  const nl = siteStats.netlify;
  if (nl?.visitors > 0) {
    sources.push({
      name: 'Netlify',
      icon: '◆',
      metric: 'visitors',
      value: nl.visitors,
      label: 'visitors',
      secondary: nl.pageviews ? `${nl.pageviews.toLocaleString()} pageviews` : null,
      color: '#00c7b7',
    });
  }

  // Find the largest value for bar widths
  const maxVal = Math.max(...sources.map((s) => s.value));

  // Compute the gap analysis narrative
  const gapNarrative = _buildGapNarrative(sources, pk, siteStats);

  return `
    <div class="multi-source-compare">
      <div class="msc-header">
        <span class="msc-icon">⚖️</span>
        <span class="msc-title">Source Comparison</span>
        <span class="msc-badge">${sources.length} sources</span>
      </div>
      <div class="msc-bars">
        ${sources
      .map(
        (s) => `
          <div class="msc-row">
            <div class="msc-source">
              <span class="msc-source-icon">${s.icon}</span>
              <span class="msc-source-name">${esc(s.name)}</span>
            </div>
            <div class="msc-bar-wrap">
              <div class="msc-bar" style="width:${maxVal > 0 ? ((s.value / maxVal) * 100).toFixed(1) : 0}%;background:${s.color};"></div>
            </div>
            <div class="msc-values">
              <span class="msc-primary">${s.value.toLocaleString()}</span>
              <span class="msc-label">${esc(s.label)}</span>
            </div>
          </div>
        `
      )
      .join('')}
      </div>
      ${gapNarrative ? `<div class="msc-narrative">${gapNarrative}</div>` : ''}
    </div>`;
}

/**
 * Format a raw multiplier ratio as a clean human-readable string.
 * 15426   → "15,426×"
 * 5.7     → "5.7×"
 * 1.9     → "1.9×"
 */
function _formatRatio(raw) {
  if (raw >= 100) {
    return raw.toLocaleString(undefined, { maximumFractionDigits: 0 }) + '×';
  }
  if (raw >= 10) {
    return raw.toFixed(0) + '×';
  }
  return raw.toFixed(1) + '×';
}

/**
 * Generate a plain-English explanation of the gap between sources.
 * E.g. "GA4 sees 1,200 sessions but GSC only reports 200 clicks — that
 * 6× gap suggests most visitors arrive via direct, referral, or AI channels."
 */
function _buildGapNarrative(sources, pk, siteStats) {
  const gsc = sources.find((s) => s.name === 'Google Search');
  const others = sources.filter((s) => s.name !== 'Google Search');

  if (!gsc || others.length === 0) {
    // No GSC — compare the two largest sources
    if (sources.length >= 2) {
      const sorted = [...sources].sort((a, b) => b.value - a.value);
      if (sorted[0].value > sorted[1].value * 1.5) {
        const rawRatio = sorted[0].value / Math.max(sorted[1].value, 1);
        const ratio = _formatRatio(rawRatio);
        return `${esc(sorted[0].name)} sees <strong>${ratio}</strong> more traffic than ${esc(sorted[1].name)} — the difference reveals visitors that one platform captures but the other misses.`;
      }
    }
    return '';
  }

  // GSC vs highest non-GSC source
  const biggest = others.reduce((best, s) => (s.value > best.value ? s : best), others[0]);
  if (biggest.value <= gsc.value) {
    return '';
  } // organic dominates — no interesting gap

  const rawRatio = biggest.value / Math.max(gsc.value, 1);
  const ratio = _formatRatio(rawRatio);
  const gap = biggest.value - gsc.value;

  return `${esc(biggest.name)} reports <strong>${biggest.value.toLocaleString()} ${esc(biggest.label)}</strong> while Google Search Console shows <strong>${gsc.value.toLocaleString()} clicks</strong> — a <strong>${ratio}</strong> gap. That means <strong>${gap.toLocaleString()}</strong> visitors arrive via direct links, social, AI assistants, or other channels that search doesn't capture.`;
}
