/**
 * Action View Component — Mission control + step-by-step guided task flow
 * Default: Daily Mission view showing 3 prioritized tasks
 * Active: Step-by-step page-by-page task guidance
 */

import { esc, truncate } from '../utils/escaping.mjs';
import { getRankedSummary } from '../utils/data-helpers.mjs';
import { renderMissionCard } from '../utils/component-renderers.mjs';
import { t } from '../../../i18n/index.mjs';
import { COCKPIT_CACHE } from '../../../config/cockpit-cache-constants.mjs';
import { COCKPIT_UX } from '../../../config/cockpit-ux-constants.mjs';

function renderContentBriefCard(brief) {
  const keyword = brief.targetKeyword || brief.primaryKeyword;
  const volume = brief.searchVolume || Math.round((brief.currentMetrics?.impressions || 0) * 0.1);
  const trafficCeiling =
    brief.trafficCeiling ||
    calculateTrafficCeiling(
      brief.currentMetrics?.impressions || 0,
      brief.currentMetrics?.position || 10
    );

  const displayTitle = keyword;

  return `
  <details class="content-brief-card">
    <summary class="cbc-summary">
      <div class="cbc-header">
        <span class="cbc-keyword">${esc(displayTitle)}</span>
        <span class="cbc-volume">${volume.toLocaleString()} searches/mo</span>
        <span class="cbc-ceiling">↑${trafficCeiling.position1}-${trafficCeiling.position5} visits/mo potential</span>
      </div>
      <span class="cbc-chevron">▾</span>
    </summary>
    <div class="cbc-body">
      <div class="cbc-section">
        <h4>Target keyword</h4>
        <p>${esc(keyword)}</p>
      </div>

      <div class="cbc-section">
        <h4>Search volume</h4>
        <p>${volume.toLocaleString()} monthly searches</p>
      </div>

      <div class="cbc-section">
        <h4>What's ranking above you</h4>
        <ul>
          ${brief.whatsRankingAboveYou?.map((comp) => `<li>${esc(comp)}</li>`).join('') || '<li>Analysis pending - run SERP analysis to see competitors</li>'}
        </ul>
      </div>

      <div class="cbc-section">
        <h4>Your angle</h4>
        <p>${esc(brief.yourAngle || "Focus on unique value proposition that competitors don't cover")}</p>
      </div>

      <div class="cbc-section">
        <h4>Recommended structure</h4>
        <ol>
          ${brief.recommendedStructure?.map((section) => `<li>${esc(section)}</li>`).join('') || '<li>Structure analysis pending</li>'}
        </ol>
      </div>

      <div class="cbc-section">
        <h4>Entity connections</h4>
        <ul>
          ${brief.entityConnections?.map((entity) => `<li>${esc(entity)}</li>`).join('') || '<li>Entity analysis pending</li>'}
        </ul>
      </div>

      <div class="cbc-section">
        <h4>Internal linking opportunities</h4>
        <ul>
          ${brief.internalLinkingOpportunities?.map((link) => `<li>${esc(link)}</li>`).join('') || '<li>Internal linking analysis pending</li>'}
        </ul>
      </div>

      <div class="cbc-section">
        <h4>Traffic ceiling</h4>
        <div class="traffic-ceiling">
          <div class="tc-item">
            <span class="tc-label">Position 5:</span>
            <span class="tc-value">${trafficCeiling.position5?.toLocaleString() || 'N/A'} visits/mo</span>
          </div>
          <div class="tc-item">
            <span class="tc-label">Position 3:</span>
            <span class="tc-value">${trafficCeiling.position3?.toLocaleString() || 'N/A'} visits/mo</span>
          </div>
          <div class="tc-item">
            <span class="tc-label">Position 1:</span>
            <span class="tc-value">${trafficCeiling.position1?.toLocaleString() || 'N/A'} visits/mo</span>
          </div>
        </div>
      </div>

      <div class="cbc-actions">
        <button class="btn-primary" data-action="callFn" data-fn="startContentBrief" data-arg1="${esc(keyword)}">Create This Content</button>
      </div>
    </div>
  </details>`;
}

import { CTR_BENCHMARKS } from '../../../config/insight-constants.mjs';

/**
 * Keyword opportunities section — surfaces scored keywordOpportunities from the
 * opportunities object.  Shows top COCKPIT_UX.kwOppDisplayLimit items grouped by
 * category with potential click estimate.  Collapsed by default to keep the
 * Action view scannable.
 */
function _buildKeywordOpportunitiesSection(opportunities) {
  const items = opportunities?.keywordOpportunities;
  if (!Array.isArray(items) || items.length === 0) return '';

  const displayItems = items
    .slice(0, COCKPIT_UX.kwOppDisplayLimit * 2)   // over-fetch then filter
    .filter((k) => k.potentialClicks > 0 || k.impressions > 0)
    .slice(0, COCKPIT_UX.kwOppDisplayLimit);
  if (!displayItems.length) return '';

  const totalPotential = displayItems.reduce((s, k) => s + (k.potentialClicks || 0), 0);
  const hook = t('action.kwOpp.hook', { count: displayItems.length, totalClicks: totalPotential });

  const CATEGORY_LABELS = {
    striking_distance: t('action.kwOpp.strikeDistance'),
    page_one_push: t('action.kwOpp.pageOnePush'),
    content_gap: t('action.kwOpp.contentGap'),
  };

  const rows = displayItems.map((k) => {
    const catLabel = CATEGORY_LABELS[k.category] || esc(k.category || '');
    const posLabel = k.position != null ? t('action.kwOpp.position', { n: Math.round(k.position) }) : '';
    const impLabel = k.impressions ? t('action.kwOpp.impressions', { n: k.impressions.toLocaleString() }) : '';
    const clkLabel = k.potentialClicks ? t('action.kwOpp.potentialClicks', { n: k.potentialClicks }) : '';
    return `<tr class="kwo-row">
      <td class="kwo-query">${esc(k.query || k.keyword || '')}</td>
      <td class="kwo-cat"><span class="kwo-cat-pill kwo-cat-${esc(k.category || 'other')}">${catLabel}</span></td>
      <td class="kwo-pos">${posLabel}</td>
      <td class="kwo-imp">${impLabel}</td>
      <td class="kwo-clicks kwo-clicks-highlight">${clkLabel}</td>
    </tr>`;
  }).join('');

  return `
  <div class="mission-section">
    <details class="explore-card kwo-card">
      <summary class="ec-summary">
        <span class="ec-icon">🎯</span>
        <div class="ec-info">
          <span class="ec-title">${t('action.kwOpp.heading')}</span>
          <span class="ec-hook">${esc(hook)}</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body">
        <table class="kwo-table">
          <thead><tr>
            <th>Keyword</th><th>Category</th><th>Position</th><th>Impressions</th><th>Potential</th>
          </tr></thead>
          <tbody>${rows}</tbody>
        </table>
        <div class="ec-so-what">
          <span class="ec-sw-icon">🔗</span>
          <a href="#" class="kwo-explore-link" data-action="callFn" data-fn="switchView" data-arg1="explore" data-arg2="keyword-opportunity" data-prevent-default="true">${t('action.kwOpp.seeAllExplore')}</a>
        </div>
      </div>
    </details>
  </div>`;
}

function calculateTrafficCeiling(impressions, position) {
  const baseCTR =
    position <= 3
      ? CTR_BENCHMARKS[3] || 0.11
      : position <= 5
        ? CTR_BENCHMARKS[5] || 0.06
        : CTR_BENCHMARKS[10] || 0.02;
  const position5CTR = CTR_BENCHMARKS[5] || 0.06;
  const position3CTR = CTR_BENCHMARKS[3] || 0.11;
  const position1CTR = CTR_BENCHMARKS[1] || 0.28;

  return {
    position5: Math.round(impressions * position5CTR),
    position3: Math.round(impressions * position3CTR),
    position1: Math.round(impressions * position1CTR),
  };
}

/**
 * Build the recommendation outcome verification panel (Phase F).
 * Shows acted-on counts, outcome labels, and per-category breakdown.
 */
function _buildOutcomePanel(recommendationOutcomes) {
  if (!recommendationOutcomes || recommendationOutcomes.total === 0) {
    return '';
  }
  const { total, improved, flat, declined, pending, byCategory } = recommendationOutcomes;
  const improvedPct = total > 0 ? Math.round((improved / total) * 100) : 0;
  const categoryRows =
    byCategory && Object.keys(byCategory).length > 0
      ? Object.entries(byCategory)
        .sort((a, b) => b[1].total - a[1].total)
        .slice(0, 5)
        .map(
          ([cat, s]) =>
            `<div class="oc-cat-row"><span class="oc-cat-name">${cat}</span><span class="oc-cat-stats">${s.improved || 0} improved / ${s.total || 0} total</span></div>`
        )
        .join('')
      : '';

  return `<section class="outcome-panel" aria-label="Recommendation outcome verification">
  <h3 class="outcome-panel-title">Recommendation Impact Tracking</h3>
  <div class="outcome-summary-strip">
    <div class="oc-stat"><span class="oc-stat-n">${total}</span><span class="oc-stat-l">acted on</span></div>
    <div class="oc-stat oc-improved"><span class="oc-stat-n">${improved}</span><span class="oc-stat-l">improved (${improvedPct}%)</span></div>
    <div class="oc-stat oc-flat"><span class="oc-stat-n">${flat}</span><span class="oc-stat-l">flat</span></div>
    <div class="oc-stat oc-declined"><span class="oc-stat-n">${declined}</span><span class="oc-stat-l">declined</span></div>
    ${pending > 0 ? `<div class="oc-stat oc-pending"><span class="oc-stat-n">${pending}</span><span class="oc-stat-l">pending</span></div>` : ''}
  </div>
  ${categoryRows ? `<div class="oc-by-category">${categoryRows}</div>` : ''}
</section>`;
}

/**
 * Build impact results section from measured wins/observations and agent ledger.
 * Shows before/after proof cards with visual bar comparisons and a timeline.
 */
function _buildImpactSection(impactData, agentLedger, agentCumulativeImpact) {
  const checkIns = impactData?.checkIns || [];
  const ledger = agentLedger || [];
  const hasCheckIns = checkIns.length > 0;
  const hasLedger = ledger.length > 0;

  if (!hasCheckIns && !hasLedger) {
    return '';
  }

  const wins = checkIns.filter((c) => c.verdict === 'positive' || c.success === true);
  const observing = checkIns.filter((c) => c.verdict === 'neutral' || c.verdict === 'pending');

  // Build cumulative summary combining check-ins and agent ledger
  const cumulativeImpact = agentCumulativeImpact || {};
  const totalWins = wins.length + (cumulativeImpact.positiveCount || 0);
  const totalActions = checkIns.length + (cumulativeImpact.totalEntries || 0);
  const totalClicksGained = cumulativeImpact.totalClicksGained || 0;

  const summaryHtml =
    totalActions > 0
      ? `<div class="impact-summary-strip">
    <div class="impact-stat">
      <span class="impact-stat-number">${totalActions}</span>
      <span class="impact-stat-label">actions measured</span>
    </div>
    <div class="impact-stat impact-stat--positive">
      <span class="impact-stat-number">${totalWins}</span>
      <span class="impact-stat-label">confirmed wins</span>
    </div>
    ${totalClicksGained > 0
        ? `<div class="impact-stat impact-stat--clicks">
      <span class="impact-stat-number">+${totalClicksGained}</span>
      <span class="impact-stat-label">clicks/mo gained</span>
    </div>`
        : ''
      }
    ${totalActions > 0
        ? `<div class="impact-stat">
      <span class="impact-stat-number">${Math.round((totalWins / totalActions) * 100)}%</span>
      <span class="impact-stat-label">success rate</span>
    </div>`
        : ''
      }
  </div>`
      : '';

  // Build proof cards with visual before/after bars
  const proofCards = wins
    .slice(0, 5)
    .map((c) => {
      const metrics = (c.metrics || []).slice(0, 3);
      const barsHtml = metrics
        .map((m) => {
          const beforeNum = parseFloat(String(m.before).replace(/[^0-9.-]/g, '')) || 0;
          const afterNum = parseFloat(String(m.after).replace(/[^0-9.-]/g, '')) || 0;
          const maxVal = Math.max(Math.abs(beforeNum), Math.abs(afterNum), 1);
          const beforePct = Math.min(Math.round((Math.abs(beforeNum) / maxVal) * 100), 100);
          const afterPct = Math.min(Math.round((Math.abs(afterNum) / maxVal) * 100), 100);
          const improved = m.improved !== false;
          return `<div class="proof-metric">
            <span class="proof-metric-label">${esc(m.label)}</span>
            <div class="proof-bars">
              <div class="proof-bar-row">
                <span class="proof-bar-label">Before</span>
                <div class="proof-bar-track"><div class="proof-bar proof-bar--before" style="width:${beforePct}%"></div></div>
                <span class="proof-bar-value">${esc(String(m.before))}</span>
              </div>
              <div class="proof-bar-row">
                <span class="proof-bar-label">After</span>
                <div class="proof-bar-track"><div class="proof-bar proof-bar--after${improved ? ' proof-bar--improved' : ''}" style="width:${afterPct}%"></div></div>
                <span class="proof-bar-value">${esc(String(m.after))}${m.change ? ` <small class="${improved ? 'text-success' : 'text-muted'}">(${esc(m.change)})</small>` : ''}</span>
              </div>
            </div>
          </div>`;
        })
        .join('');

      const contractBadge = c.contractOutcome
        ? (() => {
          const cls =
            c.contractOutcome === 'positive'
              ? 'outcome-positive'
              : c.contractOutcome === 'negative'
                ? 'outcome-negative'
                : 'outcome-neutral';
          const label =
            c.contractOutcome === 'positive'
              ? '\u2705 Hypothesis confirmed'
              : c.contractOutcome === 'negative'
                ? '\u274c Hypothesis not met'
                : '\u26a0\ufe0f Partial result';
          const delta =
            c.contractDelta != null
              ? ` (${c.contractDelta > 0 ? '+' : ''}${(c.contractDelta * 100).toFixed(1)}%)`
              : '';
          return `<span class="ir-contract-badge ${esc(cls)}">${label}${delta}</span>`;
        })()
        : '';

      // Timeline: action → measurement window → result
      const daysAfter = c.daysAfter || 7;
      const timelineHtml = `<div class="proof-timeline">
        <span class="proof-timeline-dot proof-timeline-dot--action" title="Action taken"></span>
        <span class="proof-timeline-line"></span>
        <span class="proof-timeline-window">${daysAfter}d</span>
        <span class="proof-timeline-line"></span>
        <span class="proof-timeline-dot proof-timeline-dot--result${c.success ? ' proof-timeline-dot--positive' : ''}" title="Result measured"></span>
      </div>`;

      const applyHint = c.applyToSimilar
        ? `<div class="proof-apply-hint">\ud83d\udca1 This pattern could be applied to similar pages</div>`
        : '';

      return `<div class="proof-card${c.success ? ' proof-card--win' : ''}">
        <div class="proof-card-header">
          <span class="proof-card-icon">${c.success ? '\u2705' : '\u26a0\ufe0f'}</span>
          <span class="proof-card-title">${esc(c.title || 'Impact measured')}</span>
          ${contractBadge}
        </div>
        ${timelineHtml}
        <p class="proof-card-narrative">${esc(c.message || c.narrative || `Measured after ${daysAfter}d`)}</p>
        ${barsHtml ? `<div class="proof-metrics">${barsHtml}</div>` : ''}
        ${c.recommendation ? `<div class="proof-recommendation">${esc(c.recommendation)}</div>` : ''}
        ${applyHint}
      </div>`;
    })
    .join('');

  // Agent ledger wins (not already in check-ins)
  const checkInIds = new Set(checkIns.map((c) => c.id));
  const agentWins = ledger
    .filter((e) => e.outcome?.classification === 'positive' && !checkInIds.has(e.id))
    .slice(0, 3);
  const agentWinCards = agentWins
    .map(
      (entry) => `<div class="proof-card proof-card--agent">
      <div class="proof-card-header">
        <span class="proof-card-icon">\ud83e\udd16</span>
        <span class="proof-card-title">${esc(entry.title || entry.agentAction)}</span>
        <span class="ir-contract-badge outcome-positive">${entry.outcome.actualDelta > 0 ? `+${entry.outcome.actualDelta} clicks/mo` : '\u2705 Positive'}</span>
      </div>
      <p class="proof-card-narrative">${esc(entry.insightType ? entry.insightType.replace(/_/g, ' ') : 'Agent-executed action')}</p>
    </div>`
    )
    .join('');

  const observingNote =
    observing.length > 0
      ? `<p class="ir-observing">\u23f3 ${observing.length} action${observing.length > 1 ? 's' : ''} still in observation window \u2014 results coming soon</p>`
      : '';

  return `<div class="mission-section impact-results-section">
    <h3 class="subsection-heading">\ud83d\udcca Impact Proof</h3>
    ${summaryHtml}
    ${proofCards ? `<div class="proof-cards">${proofCards}</div>` : ''}
    ${agentWinCards ? `<div class="proof-cards proof-cards--agent">${agentWinCards}</div>` : ''}
    ${observingNote}
    ${wins.length === 0 && agentWins.length === 0 && observing.length > 0 ? '<p class="ir-note">Impact measurements are collected at 7, 14, and 28 days after action.</p>' : ''}
  </div>`;
}

function renderMobileMoreOpportunities(remaining) {
  if (!remaining.length) {
    return '';
  }

  return `<div class="mission-section mobile-more-opportunities">
    <details class="mobile-more-opportunities-details">
      <summary class="mobile-more-opportunities-summary">
        <div class="mobile-more-opportunities-heading">
          <span class="mobile-more-opportunities-title">${t('action.moreOpportunities', { count: remaining.length })}</span>
          <span class="mobile-more-opportunities-subtitle">Open the rest of your ranked queue without the desktop table.</span>
        </div>
        <span class="mobile-more-opportunities-chevron" aria-hidden="true">▾</span>
      </summary>
      <div class="mobile-more-opportunities-list">
        ${remaining
      .map((task, index) => {
        const displayTitle =
          task.title && task.title.trim() ? task.title : `Task #${index + 4}`;
        const severity = task.severity || 'low';
        const severityLabel = severity.charAt(0).toUpperCase() + severity.slice(1);
        const pageLabel =
          task.pageCount > 0
            ? `${task.pageCount} page${task.pageCount !== 1 ? 's' : ''}`
            : 'Site-wide';
        const effortLabel = task.effortTime || 'Task';
        const categoryLabel = (task.category || 'general').replace(/_/g, ' ');
        const isActed = task.status === 'acted' || task.status === 'in-progress';

        return `<article class="mobile-more-opportunity-card" data-severity="${esc(severity)}">
          <div class="mobile-more-opportunity-top">
            <span class="mobile-more-opportunity-rank">#${index + 4}</span>
            <span class="mobile-more-opportunity-severity mobile-more-opportunity-severity-${esc(severity)}">${esc(severityLabel)}</span>
          </div>
          <div class="mobile-more-opportunity-title">${esc(displayTitle)}</div>
          <div class="mobile-more-opportunity-meta">
            <span>${esc(effortLabel)}</span>
            <span>${esc(pageLabel)}</span>
            <span>${esc(categoryLabel)}</span>
          </div>
          <div class="mobile-more-opportunity-actions">
            <button class="mobile-more-opportunity-share" data-action="callFn" data-fn="shareTask" data-crawl-safe="false" data-arg1="${esc(task.id)}" data-stop-prop="true" title="${t('share.button.share')}" aria-label="${t('share.button.shareTask')}">📤 Share</button>
            <button class="mobile-more-opportunity-start" data-action="callFn" data-fn="startPriority" data-arg1="${esc(task.id)}">${isActed ? t('action.resume') : t('action.start')}</button>
          </div>
        </article>`;
      })
      .join('')}
      </div>
    </details>
  </div>`;
}

function _renderPipelineChecklist(appState) {
  const ds = appState?.dataSources || {};
  const en = appState?.enrichment || {};

  // Pipeline steps the user can understand — map to data/enrichment status
  const steps = [
    { label: 'Search data connected', done: Boolean(ds.gsc), action: null, icon: '🔍' },
    {
      label: 'Opportunity analysis',
      done: en.opportunities === 'complete',
      actionFn: 'triggerRefresh',
      actionLabel: 'Refresh data',
      icon: '🎯',
    },
    {
      label: 'Content scan',
      done: en.contentAudit === 'complete',
      actionFn: 'triggerContentCrawl',
      actionLabel: 'Scan pages',
      icon: '📝',
    },
    {
      label: 'AI recommendations',
      done: en.aiRecommendations === 'complete',
      actionFn: 'triggerRefresh',
      actionLabel: 'Refresh data',
      icon: '🤖',
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  const nextStep = steps.find((s) => !s.done);
  const pct = Math.round((completedCount / steps.length) * 100);

  const stepRows = steps
    .map(
      (s) =>
        `<div class="pipeline-step ${s.done ? 'pipeline-step-done' : ''}">
      <span class="pipeline-step-icon">${s.done ? '✅' : '○'}</span>
      <span class="pipeline-step-label">${s.icon} ${esc(s.label)}</span>
    </div>`
    )
    .join('');

  const nextHint = nextStep
    ? nextStep.actionFn
      ? `<div class="pipeline-next-hint"><button class="pipeline-next-btn" data-action="callFn" data-fn="${esc(nextStep.actionFn)}">Next: ${esc(nextStep.actionLabel)} →</button></div>`
      : `<p class="pipeline-next-hint">Next: <strong>${esc(nextStep.label)}</strong> — connect this source in Settings</p>`
    : '';

  return `<div class="pipeline-checklist">
    <div class="pipeline-progress-track"><div class="pipeline-progress-fill" style="width:${pct}%"></div></div>
    <div class="pipeline-steps">${stepRows}</div>
    ${nextHint}
  </div>`;
}

function renderFirstRunPrimaryAction(topPriority, appState, analyticsData = {}) {
  if (!topPriority) {
    const summary = analyticsData?.consolidatedData?.summary || {};
    const hasSearchSignals =
      Number(summary.totalImpressions || 0) > 0 || Number(summary.totalClicks || 0) > 0;
    const hasGsc = Boolean(appState?.dataSources?.gsc);

    if (hasGsc && hasSearchSignals) {
      return `<div class="mission-section">
      <div class="empty-state-card">
        <span class="empty-icon">🧭</span>
        <h3>No prioritized tasks yet</h3>
        <p>Search data is connected, but we do not have enough structured opportunity output yet. You are not blocked.</p>
        <p class="section-desc"><strong>Recommended next step:</strong> refresh once, then run a content scan to generate more actionable tasks.</p>
        <div class="action-first-run-actions">
          <button class="btn-primary" data-action="triggerRefresh" data-crawl-safe="false">Refresh data</button>
          <button class="btn-secondary" data-action="triggerContentCrawl" data-crawl-safe="false">Scan pages</button>
        </div>
      </div>
    </div>`;
    }

    const pipelineHtml = _renderPipelineChecklist(appState);
    return `<div class="mission-section">
      <div class="empty-state-card">
        <span class="empty-icon">🪄</span>
        <h3>${t('action.awaitingTasksTitle')}</h3>
        <p>Tasks are generated from your data. Complete the steps below and your first priority will appear here.</p>
        ${pipelineHtml}
      </div>
    </div>`;
  }

  const displayTitle =
    topPriority.title && topPriority.title.trim()
      ? topPriority.title
      : t('action.startHereFallbackTitle');
  const pageLabel =
    topPriority.pageCount > 0
      ? `${topPriority.pageCount} page${topPriority.pageCount !== 1 ? 's' : ''}`
      : t('action.startHereFallbackScope');
  const effortLabel = topPriority.effortTime || t('action.startHereFallbackEffort');
  const reason = truncate(
    topPriority.why || topPriority.description || t('action.startHereFallbackReason'),
    180
  );

  return `<div class="mission-section">
    <div class="empty-state-card">
      <span class="empty-icon">🧭</span>
      <h3>${t('action.startHereTitle')}</h3>
      <p>${t('action.startHereDesc')}</p>
      <p class="section-desc"><strong>${esc(displayTitle)}</strong> · ${esc(effortLabel)} · ${esc(pageLabel)}</p>
      <p class="section-desc">${esc(reason)}</p>
      <div class="action-first-run-actions">
        <button class="btn-primary" data-action="callFn" data-fn="startPriority" data-arg1="${esc(topPriority.id)}">${t('action.startHereButton')}</button>
        <button class="btn-secondary" data-action="callFn" data-fn="switchView" data-arg1="explore" data-arg2="keyword-opportunity">${t('action.startHereSecondary')}</button>
      </div>
    </div>
  </div>`;
}

function renderNoMissionState() {
  return `<div class="mission-section">
    <div class="empty-state-card">
      <span class="empty-icon">✅</span>
      <h3>${t('action.noTasksTitle')}</h3>
      <p>${t('action.noTasksDesc')}</p>
      <button class="btn-primary" data-action="triggerRefresh" data-crawl-safe="false">${t('action.noTasksRefresh')}</button>
    </div>
  </div>`;
}

/**
 * Slim data-lag warning strip — shown when GSC data is stale.
 */
function _buildActionDataLagStrip(meta) {
  const days = meta?.dataLagDays;
  if (!days || days <= COCKPIT_UX.staleDataWarningDays) {
    return '';
  }
  return `<div class="action-context-strip action-context-strip--lag" role="status">
    <span class="acs-text">${t('action.dataLag.strip', { days })}</span>
    <button class="acs-link" data-action="triggerRefresh" data-crawl-safe="false">${t('action.dataLag.refresh')}</button>
  </div>`;
}

/**
 * One-line diagnosis context strip — surfaces the "why" behind task ranking.
 */
function _buildActionDiagContextStrip(diagnosis, ranked) {
  const headline = diagnosis?.headlineText;
  if (!headline || !ranked?.length) {
    return '';
  }
  return `<div class="action-context-strip action-context-strip--diag" role="note">
    <span class="acs-label">${t('action.diagContext.label')}</span>
    <span class="acs-text">${esc(truncate(headline, 120))}</span>
  </div>`;
}

/**
 * Indexing gap precondition notice — warns when a significant fraction of pages aren't indexed.
 * Threshold: only show when unindexed pages exceed (1 - indexingCoverageWarningThreshold).
 */
function _buildActionIndexingGapNotice(indexingResults) {
  const summary = indexingResults?.summary || indexingResults;
  const indexed = summary?.indexed;
  const notIndexed = summary?.notIndexed;
  if (!indexed || !notIndexed) {
    return '';
  }
  const total = indexed + notIndexed;
  const coverage = indexed / total;
  if (coverage >= COCKPIT_UX.indexingCoverageWarningThreshold) {
    return '';
  }
  return `<div class="action-context-strip action-context-strip--indexing" role="note">
    <span class="acs-text">${t('action.indexingGap.notice', { unindexed: notIndexed, total })}</span>
    <a class="acs-link" data-tab-target="explore">${t('action.indexingGap.fix')}</a>
  </div>`;
}

export function buildActionView(d) {
  const { ranked = [], impactData, progress, quickWins, opportunities, shareMetadata } = d;
  const meta = d.meta || null;
  const diagnosis = d.diagnosis || null;
  const indexingResults = d.indexingResults || null;
  const agentQueue = d.agentQueue || [];
  const agentIndex = new Map(
    agentQueue.filter((q) => q.status === 'pending_approval').map((q) => [q.id, q])
  );
  const top5 = ranked.slice(0, COCKPIT_CACHE.TOP_PRIORITIES_COUNT).map((p) => {
    const queueItem = agentIndex.get(p.id);
    return queueItem ? { ...p, agentQueueItem: queueItem } : p;
  });
  const shownCount = top5.length;
  const totalCount = ranked.length;
  const hiddenCount = Math.max(totalCount - shownCount, 0);
  const { activeCount, completedCount, readyCount } = getRankedSummary(ranked);
  const isFirstVisit = Boolean(d.appState?.isFirstVisit);
  const hasRankedTasks = top5.length > 0;
  const top5MostlyInFlight =
    top5.length > 0 && top5.every((p) => p.status === 'acted' || p.status === 'in-progress');
  const defaultMissionTab = top5MostlyInFlight && hiddenCount > 0 ? 'all' : 'top5';

  // Check if there are any in-progress tasks
  const inProgressTasks = ranked.filter((p) => p.status === 'acted' || p.status === 'in-progress');

  const dataLagStrip = _buildActionDataLagStrip(meta);
  const diagContextStrip = _buildActionDiagContextStrip(diagnosis, ranked);
  const indexingGapNotice = _buildActionIndexingGapNotice(indexingResults);

  return `<!-- ═══════════════════════════════════════════════════════════════
     ACTION VIEW — Daily Mission Control
     Flow: Orient → Decide → Act → Track
     1. Header + Context Strips (where am I? why these tasks?)
     2. AI Feedback Hint (what's working?)
     3. In Progress (resume first)
     4. Mission Tabs: Top 5 Priorities | All Recommendations (lazy loaded)
     5. Quick Wins (low-effort, high-reward)
     6. Content to Create (separate workflow)
     7. AI Learning detail (full panel, async)
     ═══════════════════════════════════════════════════════════════ -->
<main class="view view-action" id="view-action" role="tabpanel" aria-labelledby="tab-action" aria-hidden="true">
  <div class="view-shell">
  <div class="action-empty" id="action-empty">
    <div class="action-dashboard">

      <!-- ─── 1. HEADER + CONTEXT STRIPS ─── -->
      <div class="mission-header">
        <h2>${t('action.actionCenter')}</h2>
        <p class="section-desc">${t('action.actionCenterDesc')}</p>
        <div class="agent-brief-strip">
          <button class="btn-agent-brief" data-action="callFn" data-fn="copyAgentContext" data-arg1="${esc(JSON.stringify({ category: 'briefing', title: 'Full site briefing', allItems: true }))}" aria-label="Copy full site briefing for AI agent">
            <span class="abi-icon">&lt;&gt;</span>
            <span class="abi-label">Brief my agent</span>
            <span class="abi-hint">Copy all priorities to clipboard</span>
          </button>
        </div>
      </div>
      ${diagContextStrip}
      ${dataLagStrip}
      ${indexingGapNotice}

      ${isFirstVisit ? renderFirstRunPrimaryAction(top5[0] || null, d.appState, d) : ''}

      ${ranked.length > 0
      ? `
      <div class="progress-strip">
        <div class="ps-bar-track" role="progressbar" aria-valuenow="${completedCount}" aria-valuemin="0" aria-valuemax="${ranked.length}" aria-label="Task completion progress">
          <div class="ps-bar-fill" style="width: ${ranked.length > 0 ? Math.round((completedCount / ranked.length) * 100) : 0}%"></div>
        </div>
        <div class="ps-stats">
          <span class="ps-stat">${completedCount} <span class="ps-label">done</span></span>
          <span class="ps-divider">·</span>
          <span class="ps-stat">${activeCount} <span class="ps-label">in progress</span></span>
          <span class="ps-divider">·</span>
          <span class="ps-stat">${readyCount} <span class="ps-label">ready</span></span>
          <span class="ps-divider">·</span>
          <span class="ps-stat ps-stat-highlight">${ranked.filter((p) => p.severity === 'critical' || p.severity === 'high').length} <span class="ps-label">high priority</span></span>
        </div>
      </div>`
      : ''
    }

      <!-- ─── 2. AI FEEDBACK HINT (1-liner if data exists) ─── -->
      <div class="ai-feedback-hint is-hidden" id="ai-feedback-hint"></div>

      <!-- ─── 3. IN PROGRESS (resume first — reduces decision paralysis) ─── -->
      ${inProgressTasks.length > 0
      ? `
      <div class="mission-section">
        <h3 class="subsection-heading">${t('action.inProgress')}</h3>
        <div class="mission-list">
          ${inProgressTasks
        .map((p) => {
          const dueAt = p.contractDueAt ? new Date(p.contractDueAt) : null;
          const daysLeft = dueAt ? Math.ceil((dueAt - Date.now()) / 86400000) : null;
          const hypothesisBadge = p.contractHypothesis
            ? `<span class="mi-hypothesis">🎯 ${esc(p.contractHypothesis)}${daysLeft !== null ? ` <span class="mi-due">(${daysLeft > 0 ? daysLeft + 'd left' : 'due now'})</span>` : ''}</span>`
            : '';
          return `
          <div class="mission-item mission-active">
            <div class="mi-status-dot mi-dot-active"></div>
            <div class="mi-body">
              <span class="mi-title">${esc(p.title)}</span>
              <span class="mi-meta">Last touched: ${p.lastTouched && !isNaN(new Date(p.lastTouched).getTime()) ? new Date(p.lastTouched).toLocaleDateString() : 'Recently'} · ${p.pageCount > 0 ? p.pageCount + ' pages' : ''}</span>
              ${hypothesisBadge}
            </div>
            <div class="mi-actions">
              <button class="mi-share" data-action="callFn" data-fn="shareTask" data-crawl-safe="false" data-arg1="${esc(p.id)}" data-stop-prop="true" title="${t('share.button.share')}" aria-label="${t('share.button.shareTask')}">📤</button>
              <button class="mi-resume" data-action="callFn" data-fn="startPriority" data-arg1="${esc(p.id)}">${t('action.resume')}</button>
            </div>
          </div>`;
        })
        .join('')}
        </div>
      </div>`
      : ''
    }

      <!-- ─── 3b. IMPACT RESULTS (measured wins from completed actions) ─── -->
      ${_buildImpactSection(impactData, d.agentLedger, d.agentCumulativeImpact)}

      <!-- ─── 3c. OUTCOME VERIFICATION PANEL (Phase F verification loop) ─── -->
      ${_buildOutcomePanel(d.recommendationOutcomes)}

      <!-- ─── 4. MISSION TABS: TOP 5 PRIORITIES | ALL RECOMMENDATIONS ─── -->
      ${hasRankedTasks
      ? `<div class="mission-section">
        ${defaultMissionTab === 'all' ? `<p class="section-desc">${t('action.missionTabAutoSwitch')}</p>` : ''}
        <div class="mission-tabs" role="tablist" aria-label="Recommendation views">
          <button class="mission-tab${defaultMissionTab === 'top5' ? ' active' : ''}" data-tab="top5" data-action="callFn" data-fn="switchMissionTab" data-arg1="top5" role="tab" aria-selected="${defaultMissionTab === 'top5' ? 'true' : 'false'}" aria-controls="mission-tab-top5">
            <span class="mission-tab-icon">🎯</span>
            <span class="mission-tab-label">${t('action.topPriorities')}</span>
            <span class="mission-tab-count">${shownCount}</span>
          </button>
          <button class="mission-tab${defaultMissionTab === 'all' ? ' active' : ''}" data-tab="all" data-action="callFn" data-fn="switchMissionTab" data-arg1="all" role="tab" aria-selected="${defaultMissionTab === 'all' ? 'true' : 'false'}" aria-controls="mission-tab-all">
            <span class="mission-tab-icon">📋</span>
            <span class="mission-tab-label">${t('action.allRecommendations')}</span>
            <span class="mission-tab-count">${totalCount}</span>
            ${hiddenCount > 0 ? `<span class="mission-tab-badge">+${hiddenCount}</span>` : ''}
          </button>
        </div>

        <!-- Top 5 Tab Content -->
        <div class="mission-tab-content${defaultMissionTab === 'top5' ? ' active' : ' is-hidden'}" data-tab-content="top5" id="mission-tab-top5" role="tabpanel" aria-labelledby="tab-top5" aria-hidden="${defaultMissionTab === 'top5' ? 'false' : 'true'}">
          <p class="section-desc">${t('action.topPrioritiesDesc')}</p>
          <div class="mission-cards">
            ${top5.map((p, i) => renderMissionCard(p, i, shareMetadata)).join('')}
          </div>
        </div>

        <!-- All Recommendations Tab Content (lazy loaded) -->
        <div class="mission-tab-content${defaultMissionTab === 'all' ? ' active' : ' is-hidden'}" data-tab-content="all" id="mission-tab-all" role="tabpanel" aria-labelledby="tab-all" aria-hidden="${defaultMissionTab === 'all' ? 'false' : 'true'}">
          <div id="all-recommendations-loader" class="skeleton-grid${defaultMissionTab === 'all' ? '' : ' is-hidden'}">
            <div class="skeleton-card"></div>
            <div class="skeleton-card"></div>
            <div class="skeleton-card"></div>
          </div>
          <div id="all-recommendations-content"></div>
        </div>
      </div>`
      : !isFirstVisit
        ? renderNoMissionState()
        : ''
    }

      <!-- ─── 4b. MOBILE VIEW: More Opportunities (collapsed by default) ─── -->
      ${hasRankedTasks && totalCount > COCKPIT_CACHE.TOP_PRIORITIES_COUNT
      ? renderMobileMoreOpportunities(ranked.slice(COCKPIT_CACHE.TOP_PRIORITIES_COUNT))
      : ''
    }

      <!-- ─── 5. QUICK WINS — grouped by page ─── -->
      ${(() => {
      if (!quickWins?.length) {
        return '';
      }
      const byPage = {};
      for (const qw of quickWins.slice(0, 6)) {
        const key = qw.path || '/';
        if (!byPage[key]) {
          byPage[key] = { path: key, url: qw.url, wins: [] };
        }
        byPage[key].wins.push(qw);
      }
      const groups = Object.values(byPage);
      return `
      <div class="mission-section">
        <h3 class="subsection-heading">${t('action.quickWins')}</h3>
        <p class="section-desc">${t('action.quickWinsSubtitle')}</p>
        <div class="quick-wins-container">
          ${groups
          .map(
            (g) => `
            <div class="qw-page-group">
              <div class="qw-page-header">
                <span class="qw-path">${esc(g.path)}</span>
                ${g.wins.length > 1 ? `<span class="qw-count">${g.wins.length} wins</span>` : ''}
              </div>
              ${g.wins
                .map(
                  (qw) => `
              <div class="qw-task-row" data-severity="${qw.severity}">
                <span class="qw-task">${esc(qw.task)}</span>
                <div class="qw-task-actions">
                  <span class="qw-time">⚡ ${esc(qw.time)}</span>
                  <button class="qw-agent-copy qw-agent-copy--primary" data-action="callFn" data-fn="copyAgentContext" data-arg1="${esc(JSON.stringify({ category: 'quick-win', title: qw.task, affectedPages: [qw.url], priority: 'high', description: qw.task }))}" data-stop-prop="true" title="Copy agent context" aria-label="Copy agent context for AI assistant">&lt;&gt; Agent</button>
                  <button class="qw-go" data-action="callFn" data-fn="startQuickWin" data-arg1="${esc(qw.insightId)}" data-arg2="${esc(qw.url)}">Do it →</button>
                  <button class="qw-share" data-action="callFn" data-fn="shareTask" data-crawl-safe="false" data-arg1="${esc(qw.insightId)}" data-stop-prop="true" title="${t('share.button.share')}" aria-label="${t('share.button.shareTask')}">📤</button>
                </div>
              </div>`
                )
                .join('')}
            </div>
          `
          )
          .join('')}
        </div>
      </div>`;
    })()}

      <!-- ─── 5. CONTENT TO CREATE (separate workflow — new content, not fixes) ─── -->
      ${_buildKeywordOpportunitiesSection(opportunities)}

      ${d.contentBriefs?.briefs?.length > 0
      ? `
      <div class="mission-section">
        <h3 class="subsection-heading">📝 Content to Create</h3>
        <p class="section-desc">Ready-to-write article blueprints for topics your audience searches but you haven't covered yet.</p>
        <div id="content-briefs-placeholder" class="lazy-load-placeholder">
          <div class="skeleton-table">
            <div class="skeleton-table-header">
              <div class="skeleton-text"></div>
            </div>
            <div class="skeleton-table-row">
              <div class="skeleton wide"></div>
              <div class="skeleton narrow"></div>
            </div>
            <div class="skeleton-table-row">
              <div class="skeleton wide"></div>
              <div class="skeleton narrow"></div>
            </div>
          </div>
        </div>
        <div id="content-briefs-content" class="is-hidden">
          <div class="content-briefs-container">
            ${d.contentBriefs.briefs
        .slice(0, 8)
        .map((brief) => renderContentBriefCard(brief))
        .join('')}
          </div>
        </div>
      </div>`
      : ''
    }

      <!-- ─── 6. AI LEARNING & EFFECTIVENESS (async, full panel) ─── -->
      <div class="mission-section ai-learning-section is-hidden" id="ai-learning-section">
        <div id="ai-learning-content"></div>
      </div>

    </div>
  </div>

  <!-- Filled dynamically when user clicks Start -->
  <div class="action-flow is-hidden" id="action-flow">
    <div class="action-header">
      <button class="back-link" data-action="exitActionView">${t('action.back')}</button>
      <div class="action-title-area">
        <h2 id="action-title">Action details</h2>
        <span class="action-meta" id="action-meta"></span>
      </div>
      <div class="action-header-actions">
        <button class="action-share-btn" data-action="shareCurrentPriority" data-crawl-safe="false" title="${t('share.button.shareTask')}" aria-label="${t('share.button.shareTask')}">📤</button>
      </div>
    </div>
    
    <!-- Projected Outcome - Show BEFORE instructions -->
    <div class="action-outcome-preview is-hidden" id="action-outcome-preview">
      <div class="outcome-card">
        <div class="outcome-header">
          <span class="outcome-icon">🎯</span>
          <h3>${t('action.whatYoullAchieve')}</h3>
        </div>
        <div class="outcome-content" id="outcome-content"></div>
      </div>
    </div>

    <!-- Action Contract — Hypothesis + Validation Window -->
    <div class="action-contract-form" id="action-contract-form">
      <div class="acf-header">
        <span class="acf-icon">📋</span>
        <h3>Define your hypothesis <span class="acf-optional">(optional)</span></h3>
      </div>
      <p class="acf-desc">Set a measurable goal so you can auto-track whether this action worked.</p>
      <div class="acf-fields">
        <div class="acf-field acf-field-full">
          <label class="acf-label" for="contract-hypothesis">If I do this, then…</label>
          <input type="text" id="contract-hypothesis" class="acf-input"
            placeholder="e.g. CTR on /pricing should improve by 1pp within 14 days"
            maxlength="200" />
        </div>
        <div class="acf-field">
          <label class="acf-label" for="contract-kpi">Measure</label>
          <select id="contract-kpi" class="acf-select">
            <option value="ctr">CTR</option>
            <option value="clicks">Clicks</option>
            <option value="impressions">Impressions</option>
            <option value="position">Position</option>
          </select>
        </div>
        <div class="acf-field">
          <label class="acf-label" for="contract-target">Target change</label>
          <input type="number" id="contract-target" class="acf-input acf-input-narrow"
            placeholder="e.g. 0.01" step="0.001" min="0" />
        </div>
        <div class="acf-field">
          <label class="acf-label" for="contract-window">Validate after</label>
          <select id="contract-window" class="acf-select">
            <option value="7">7 days</option>
            <option value="14" selected>14 days</option>
            <option value="28">28 days</option>
          </select>
        </div>
      </div>
      <p class="acf-note is-hidden" id="acf-saved-note">✓ Hypothesis saved — we'll auto-measure and notify you.</p>
    </div>
    
    <div class="action-progress-bar" role="progressbar" aria-valuenow="0" aria-valuemin="0" aria-valuemax="100" aria-label="Page completion progress">
      <div class="action-progress-fill" id="action-progress-fill"></div>
    </div>
    <div class="action-context" id="action-context"></div>
    <div class="action-page-card" id="action-page-card">
      <!-- Rendered dynamically per page -->
    </div>
    <div class="action-nav">
      <button class="btn-secondary" id="action-skip" data-action="callFnWithEl" data-fn="actionSkipPage">${t('action.skipPage')}</button>
      <button class="btn-small" id="action-note" data-action="callFnWithEl" data-fn="addProgressNote">${t('action.addNote')}</button>
      <button class="btn-small action-nav-share" data-action="shareCurrentPriorityJson" title="${t('share.button.copyContextJSON')}" aria-label="${t('share.button.copyContextJSON')}">{ } ${t('share.button.contextLabel')}</button>
      <button class="btn-primary" id="action-done" data-action="callFnWithEl" data-fn="actionDonePage">${t('action.doneNextPage')}</button>
    </div>
  </div>
  </div>
</main>`;
}
