/**
 * Component rendering utilities for card/row elements
 */

import { esc, truncate } from './escaping.mjs';
import { t } from '../../../i18n/index.mjs';
import { COCKPIT_UX } from '../../../config/cockpit-ux-constants.mjs';

/**
 * Enhanced KPI Card component with delta arrows, sparklines, milestones, and action links.
 *
 * @param {Object} opts - Card configuration
 * @param {string} opts.label - Card label (plain English)
 * @param {string|number} opts.value - Primary metric value
 * @param {number|null} [opts.delta] - Period-over-period percentage change
 * @param {string} [opts.modifier] - 'lower-better' for position metrics
 * @param {string} [opts.context] - Tooltip/context text
 * @param {string} [opts.sublabel] - Secondary label text
 * @param {string} [opts.actionText] - Specific action link text (e.g. "See which pages earned these clicks →")
 * @param {string} [opts.actionOnClick] - Legacy action expression (parsed when possible)
 * @param {string} [opts.actionFn] - Delegated function name for action links
 * @param {Array<string|number>} [opts.actionArgs] - Delegated function args
 * @param {string} [opts.sparklineSVG] - Pre-rendered sparkline SVG string
 * @param {string} [opts.milestoneText] - Dynamic next milestone text
 * @param {string} [opts.cardClass] - Additional CSS class for the card
 * @returns {string} HTML
 */
export function renderKPICard(opts) {
  // Support legacy positional API: renderKPICard(label, value, delta, modifier, context, sublabel, crossTabLink)
  if (typeof opts === 'string') {
    const [label, value, delta, modifier, context, sublabel, crossTabLink] = arguments;
    return renderKPICard({
      label,
      value,
      delta,
      modifier,
      context,
      sublabel,
      actionOnClick: crossTabLink,
    });
  }

  const {
    label,
    value,
    delta,
    modifier,
    context,
    sublabel,
    actionText,
    actionOnClick,
    actionFn,
    actionArgs,
    sparklineSVG,
    milestoneText,
    cardClass,
  } = opts;

  // Delta with directional arrow
  let deltaHTML = '';
  if (delta != null) {
    const isLowerBetter = modifier === 'lower-better';
    const isPositive = isLowerBetter ? delta < 0 : delta > 0;
    const isNegative = isLowerBetter ? delta > 0 : delta < 0;
    const colorClass = isPositive ? 'positive' : isNegative ? 'negative' : '';
    const arrow = isPositive ? '↑' : isNegative ? '↓' : '→';
    const absVal = Math.abs(typeof delta === 'number' ? delta : 0);
    deltaHTML = `<span class="kpi-delta ${colorClass}">${arrow} ${absVal.toFixed(0)}%</span>`;
  }

  // Sparkline (inline SVG, below delta)
  const sparklineHTML = sparklineSVG || '';

  // Dynamic milestone (shown alongside context, not replacing it)
  const milestoneHTML = milestoneText
    ? `<span class="kpi-milestone">Next: ${esc(milestoneText)}</span>`
    : '';

  // Contextual tooltip — always rendered when available, providing "why this matters"
  const contextHTML = context
    ? `<span class="kpi-context" title="${esc(context)}">${esc(context)}</span>`
    : '';

  // Specific action link
  const showExploreLink = !actionText;
  const parsedLegacyAction = parseLegacyKpiAction(actionOnClick);
  const resolvedActionFn = actionFn || parsedLegacyAction?.fn || '';
  const resolvedActionArgs = Array.isArray(actionArgs)
    ? actionArgs
    : parsedLegacyAction?.args || [];
  const actionArgAttrs = Array.isArray(resolvedActionArgs)
    ? resolvedActionArgs
      .map((arg, index) => ` data-arg${index + 1}="${esc(String(arg ?? ''))}"`)
      .join('')
    : '';
  const actionHTML = resolvedActionFn
    ? actionText
      ? `<a href="#" class="kpi-action-link" data-action="callFn" data-fn="${esc(resolvedActionFn)}"${actionArgAttrs} data-prevent-default="true">${esc(actionText)}</a>`
      : showExploreLink
        ? `<a href="#" class="kpi-explore-link" data-action="callFn" data-fn="${esc(resolvedActionFn)}"${actionArgAttrs} data-prevent-default="true" title="View in Explore tab">◈</a>`
        : ''
    : '';

  return `
    <div class="kpi-card${cardClass ? ' ' + cardClass : ''}">
      <span class="kpi-value">${value}</span>
      ${deltaHTML}
      ${sparklineHTML}
      <span class="kpi-label">${label}</span>
      ${sublabel ? `<span class="kpi-sublabel">${esc(sublabel)}</span>` : ''}
      ${contextHTML}
      ${milestoneHTML}
      ${actionHTML}
    </div>`;
}

function parseLegacyKpiAction(actionOnClick) {
  if (typeof actionOnClick !== 'string' || !actionOnClick.trim()) {
    return null;
  }

  const switchViewMatch = actionOnClick.match(/^\s*switchView\('([^']+)'\s*,\s*'([^']+)'\)\s*;?\s*$/);
  if (switchViewMatch) {
    return { fn: 'switchView', args: [switchViewMatch[1], switchViewMatch[2]] };
  }

  const switchViewSingleArgMatch = actionOnClick.match(/^\s*switchView\('([^']+)'\)\s*;?\s*$/);
  if (switchViewSingleArgMatch) {
    return { fn: 'switchView', args: [switchViewSingleArgMatch[1]] };
  }

  const switchViewWithMetricMatch = actionOnClick.match(/^\s*switchViewWithMetric\('([^']+)'\s*,\s*'([^']+)'\s*,\s*'([^']+)'\)\s*;?\s*$/);
  if (switchViewWithMetricMatch) {
    return {
      fn: 'switchViewWithMetric',
      args: [switchViewWithMetricMatch[1], switchViewWithMetricMatch[2], switchViewWithMetricMatch[3]],
    };
  }

  const switchViewWithContextMetricMatch = actionOnClick.match(/^\s*switchViewWithContext\('([^']+)'\s*,\s*'([^']+)'\s*,\s*\{\s*highlightMetric:\s*'([^']+)'\s*\}\s*\)\s*;?\s*$/);
  if (switchViewWithContextMetricMatch) {
    return {
      fn: 'switchViewWithMetric',
      args: [
        switchViewWithContextMetricMatch[1],
        switchViewWithContextMetricMatch[2],
        switchViewWithContextMetricMatch[3],
      ],
    };
  }

  return null;
}

/**
 * Render the CTR card as "Unconverted Rankings" — special variant.
 * Shows zero-click keyword count as primary, CTR as secondary.
 * Amber color treatment (opportunity, not failure).
 *
 * @param {Object} opts
 * @param {number} opts.zeroClickCount - Number of page-1 keywords with 0 clicks
 * @param {number} opts.zeroClickCountPrev - Previous period count (for delta)
 * @param {number} opts.ctr - Current CTR percentage
 * @param {string} [opts.sparklineSVG] - Sparkline for the zero-click count trend
 * @param {string} [opts.milestoneText] - Dynamic milestone
 * @returns {string} HTML
 */
export function renderUnconvertedRankingsCard(opts) {
  const { zeroClickCount = 0, zeroClickCountPrev, ctr = 0, sparklineSVG, milestoneText } = opts;

  // Delta: falling count = improvement (green), rising count = worsening (red)
  let deltaHTML = '';
  if (zeroClickCountPrev != null) {
    const diff = zeroClickCount - zeroClickCountPrev;
    if (diff !== 0) {
      const isImproving = diff < 0; // fewer zero-click keywords = good
      const colorClass = isImproving ? 'positive' : 'negative';
      const arrow = isImproving ? '↓' : '↑';
      deltaHTML = `<span class="kpi-delta ${colorClass}">${arrow} ${Math.abs(diff)}</span>`;
    }
  }

  const sparklineHTML = sparklineSVG || '';
  const milestoneHTML = milestoneText
    ? `<span class="kpi-milestone">Next: ${esc(milestoneText)}</span>`
    : '';

  return `
    <div class="kpi-card kpi-card-amber" title="Rankings that exist but aren't converting to clicks. These are keywords where you appear on page 1 but get zero clicks.">
      <span class="kpi-value">${zeroClickCount}</span>
      ${deltaHTML}
      ${sparklineHTML}
      <span class="kpi-label">Unconverted Rankings</span>
      <span class="kpi-sublabel">Current CTR: ${ctr.toFixed(1)}%</span>
      ${milestoneHTML}
      ${zeroClickCount > 0 ? `<a href="#" class="kpi-action-link" data-action="callFn" data-fn="switchView" data-arg1="explore" data-arg2="keyword-opportunity" data-prevent-default="true">Fix these ${zeroClickCount} rankings →</a>` : ''}
    </div>`;
}

/**
 * Render the Untapped Potential card — elevated emotional anchor.
 * 2-column span, larger type, human language, explanation of computation.
 *
 * @param {Object} opts
 * @param {number} opts.potential - Additional visitors from near-miss optimization
 * @param {number|null} opts.potentialDelta - Change from previous period (absolute number, not %)
 * @param {number} opts.nearMissCount - Count of keywords positioned 4–10 feeding the calculation
 * @param {string} [opts.sparklineSVG] - Sparkline showing potential over time
 * @returns {string} HTML
 */
export function renderUntappedPotentialCard(opts) {
  const { potential = 0, potentialDelta, nearMissCount = 0, sparklineSVG } = opts;

  // Delta as absolute number, not percentage
  let deltaHTML = '';
  if (potentialDelta != null && potentialDelta !== 0) {
    const isGrowing = potentialDelta > 0;
    // Growing potential = more opportunities accumulating (neutral/amber, not red)
    // Shrinking = keywords improving into top 3 (green, positive)
    const arrow = isGrowing ? '↑' : '↓';
    const text = isGrowing
      ? `${arrow} ${potentialDelta} more than last week`
      : `${arrow} ${Math.abs(potentialDelta)} fewer than last week`;
    deltaHTML = `<span class="kpi-delta ${isGrowing ? 'neutral' : 'positive'}" title="This number grows when keywords approach the top 3, and shrinks when you optimize them into top positions.">${text}</span>`;
  }

  const sparklineHTML = sparklineSVG || '';

  return `
    <div class="kpi-card kpi-card-untapped" title="Additional people who would find you if your near-miss keywords reached the top 3">
      <span class="kpi-value kpi-value-hero">+${potential.toLocaleString()}</span>
      ${deltaHTML}
      ${sparklineHTML}
      <span class="kpi-label kpi-label-hero">People you could be reaching</span>
      <span class="kpi-sublabel kpi-explanation">If your ${nearMissCount} near-miss keywords reached the top 3, +${potential.toLocaleString()} more people would find you each week.</span>
      <a href="#" class="kpi-action-link" data-action="callFn" data-fn="switchView" data-arg1="explore" data-arg2="keyword-opportunity" data-prevent-default="true">See these ${nearMissCount} keywords →</a>
    </div>`;
}

/**
 * Render the Weekly Mission Card — replaces "What to Fix Next" on Pulse.
 * Shows one task at a time, scoped to a weekly goal of 3 tasks.
 * Includes inline expansion for full task detail.
 *
 * @param {Object} opts
 * @param {Object} opts.task - Current mission task from ranked priorities
 * @param {number} opts.weekIndex - 1-based index of this task in the week (1 of 3)
 * @param {number} opts.weekTotal - Total tasks for this week (usually 3)
 * @param {number} opts.weekCompleted - Tasks already completed this week
 * @param {boolean} opts.weekDone - True if all weekly tasks are completed
 * @param {number} opts.totalImpactLow - Sum of low estimates for completed tasks
 * @param {number} opts.totalImpactHigh - Sum of high estimates for completed tasks
 * @returns {string} HTML
 */
export function renderWeeklyMissionCard(opts) {
  const {
    task,
    weekIndex = 1,
    weekTotal = 3,
    weekCompleted = 0,
    weekDone = false,
    totalImpactLow = 0,
    totalImpactHigh = 0,
  } = opts;

  // Week complete state
  if (weekDone) {
    return `
    <section class="weekly-mission weekly-mission-complete">
      <div class="wm-header">
        <span class="wm-badge wm-badge-complete">${t('component.weekComplete')}</span>
      </div>
      <div class="wm-body">
        <p class="wm-complete-message">${weekCompleted} tasks completed this week. Estimated impact: +${totalImpactLow}–${totalImpactHigh} additional clicks recovering over the next 2–4 weeks.</p>
        <a href="#" class="wm-action-link" data-action="callFn" data-fn="switchView" data-arg1="action" data-prevent-default="true">Preview next week's priorities →</a>
      </div>
    </section>`;
  }

  if (!task) {
    return '';
  }

  // Effort in human terms
  const effortTime = _humanizeEffort(task.effortTime);

  // Impact as range (±30%)
  const impactBase = Math.round(task.estimatedImpact || 0);
  const impactLow = Math.max(1, Math.round(impactBase * 0.7));
  const impactHigh = Math.round(impactBase * 1.3);
  const impactStr =
    impactBase > 0 ? `+${impactLow}–${impactHigh} clicks` : t('component.improvedVisibility');

  // Confidence label — use computed score when available
  const confidence = task.confidence || (task.dataSource === 'computed' ? 'High' : 'Moderate');
  const confidenceLabel = task.confidenceLabel
    ? task.confidenceLabel + ' ' + t('insight.confidence.high').split(' ')[1]
    : typeof confidence === 'string'
      ? t(`insight.confidence.${confidence.toLowerCase()}`)
      : confidence >= 0.7
        ? t('insight.confidence.high')
        : confidence >= 0.4
          ? t('insight.confidence.moderate')
          : t('insight.confidence.exploratory');

  // Confidence badge class
  const confClass = (task.confidenceLabel || '').toLowerCase();
  const confBadgeClass =
    confClass === 'high'
      ? 'wm-conf-high'
      : confClass === 'moderate'
        ? 'wm-conf-mod'
        : confClass === 'low'
          ? 'wm-conf-low'
          : 'wm-conf-exp';

  // Build step list from task actions
  const steps = (task.actions || [])
    .map(
      (a, i) =>
        `<li class="wm-step" data-step="${i + 1}"><span class="wm-step-num">${i + 1}</span> ${esc(typeof a === 'string' ? a : a.text || a.description || '')}</li>`
    )
    .join('');

  // Page list
  const pages = (task.pageDetails || [])
    .slice(0, 5)
    .map(
      (p) =>
        `<a href="${esc(p.url || p.path || '')}" target="_blank" class="wm-page-link">${esc(p.path || p.url || '')}</a>`
    )
    .join('');

  // Reversibility warning
  const reversibilityHTML = task.reversibility
    ? `<div class="wm-warning">⚠️ ${esc(task.reversibility)}</div>`
    : '';

  return `
    <section class="weekly-mission" data-task-id="${esc(task.id)}">
      <div class="wm-header">
        <span class="wm-badge">${weekIndex} of ${weekTotal} this week</span>
        <div class="wm-progress-dots">
          ${Array.from(
    { length: weekTotal },
    (_, i) =>
      `<span class="wm-dot ${i < weekCompleted ? 'wm-dot-done' : i === weekCompleted ? 'wm-dot-active' : ''}"></span>`
  ).join('')}
        </div>
      </div>
      <div class="wm-body">
        <h3 class="wm-title">${esc(task.title)}</h3>
        ${(() => {
      const topPage = (task.pageDetails || [])[0];
      const topPath = topPage?.path || topPage?.url || '';
      return topPath
        ? `<p class="wm-top-page">${t('pulse.mission.topPageLabel')} <span class="wm-top-page-path">${esc(topPath)}</span></p>`
        : '';
    })()}
        <div class="wm-meta">
          <span class="wm-meta-item" title="Estimated time">⏱ ${effortTime}</span>
          <span class="wm-meta-item" title="Estimated impact">📈 Estimated ${impactStr}</span>
          <span class="wm-meta-item ${confBadgeClass}" title="${esc(confidenceLabel)}${task.confidenceScore ? ' (' + task.confidenceScore + '/100)' : ''}">${confClass === 'high' || confidence === 'High' || confidence >= 0.7 ? '🎯' : '🔍'} ${confidenceLabel}</span>
        </div>
        <button class="wm-start-btn" data-action="callFn" data-fn="expandWeeklyMission" data-arg1="${esc(task.id)}" id="wm-start-${esc(task.id)}">${t('component.startThisTask')}</button>
      </div>
      <!-- Inline expansion (hidden by default, shown on Start click) -->
      <div class="wm-expansion" id="wm-expand-${esc(task.id)}" style="display:none;">
        <div class="wm-expansion-inner">
          <p class="wm-why">${esc(task.why || '')}</p>
          ${task.evidence ? `<div class="wm-evidence"><span class="wm-evidence-icon">📊</span> <span class="wm-evidence-text">${esc(task.evidence)}</span></div>` : ''}
          ${pages ? `<div class="wm-pages"><strong>${t('component.pagesAffected')}</strong> ${pages}</div>` : ''}
          ${(() => {
      const topPage = (task.pageDetails || [])[0];
      if (!topPage?.problem) {
        return '';
      }
      return `<div class="wm-diagnosis"><span class="wm-diagnosis-icon">🔬</span> <strong>${t('component.topPageDiagnosis')}</strong> ${esc(topPage.problem)}</div>`;
    })()}
          ${task.whatDoneLooksLike ? `<div class="wm-done-looks-like"><span class="wm-done-icon">🏁</span> <strong>${t('component.doneMeans')}</strong> ${esc(task.whatDoneLooksLike)}</div>` : ''}
          ${reversibilityHTML}
          ${steps ? `<ol class="wm-steps">${steps}</ol>` : ''}
          <div class="wm-actions">
            <button class="wm-complete-btn" data-action="callFn" data-fn="completeWeeklyMission" data-arg1="${esc(task.id)}">${t('component.markComplete')}</button>
            <div class="wm-secondary-actions">
              <button class="wm-share-btn" data-action="callFn" data-fn="shareTask" data-crawl-safe="false" data-arg1="${esc(task.id)}" data-stop-prop="true" title="${t('share.button.shareTask')}" aria-label="${t('share.button.shareTask')}">📤 ${t('share.button.share')}</button>
            </div>
          </div>
        </div>
      </div>
    </section>`;
}

/** Convert effort strings to human-friendly format */
function _humanizeEffort(effortTime) {
  if (!effortTime) {
    return t('effort.about30min');
  }
  const str = String(effortTime).toLowerCase();
  if (str.includes('15') || str.includes('quick')) {
    return t('effort.about15min');
  }
  if (str.includes('30')) {
    return t('effort.about30min');
  }
  if (str.includes('1') && str.includes('hour')) {
    return t('effort.aboutAnHour');
  }
  if (str.includes('2') && str.includes('hour')) {
    return t('effort.about2Hours');
  }
  if (str.includes('60') || str.includes('1h')) {
    return t('effort.aboutAnHour');
  }
  if (str.includes('day') || str.includes('week') || str.includes('month')) {
    return t('effort.multiSession');
  }
  return t('effort.default', { time: effortTime });
}

export function renderPriorityCard(p, index, compressed = false) {
  const severityClass =
    p.severity === 'critical'
      ? 'sev-critical'
      : p.severity === 'high'
        ? 'sev-high'
        : p.severity === 'medium'
          ? 'sev-medium'
          : 'sev-low';

  // Compressed version for Pulse tab
  if (compressed) {
    const projectedOutcome =
      p.projectedImpact?.projectedValue && p.projectedImpact?.currentValue
        ? `${p.projectedImpact.metric || 'clicks'} from ${p.projectedImpact.currentValue} → ${p.projectedImpact.projectedValue}`
        : p.expectedOutcome
          ? truncate(p.expectedOutcome, 40)
          : 'Improve search performance';

    return `
    <div class="priority-card ${severityClass} priority-compressed" data-action="callFn" data-fn="startPriority" data-arg1="${esc(p.id)}">
      <div class="pc-rank">#${index + 1}</div>
      <div class="pc-outcome">${projectedOutcome}</div>
      <div class="pc-title">${esc(truncate(p.title, 50))}</div>
      <div class="pc-compressed-actions">
        <span class="pc-arrow">${t('component.startNow')}</span>
        <button class="pc-share-mini" data-action="callFn" data-fn="shareTask" data-crawl-safe="false" data-arg1="${esc(p.id)}" data-stop-prop="true" title="${t('share.button.share')}" aria-label="${t('share.button.shareTask')}">📤</button>
      </div>
    </div>`;
  }

  // Full version for Action tab
  const effortIcon = p.effort === 'low' ? '⚡' : p.effort === 'medium' ? '🔧' : '🏗️';
  const impactLabel =
    p.estimatedImpact >= 3
      ? t('component.highImpact')
      : p.estimatedImpact >= 2
        ? t('component.mediumImpact')
        : t('component.lowImpact');
  const intentIcons = {
    transactional: '💰',
    commercial: '🛒',
    informational: 'ℹ️',
    navigational: '🧭',
  };
  const intentLabels = {
    transactional: 'Decision stage',
    commercial: 'Consideration stage',
    informational: 'Awareness stage',
    navigational: 'Brand search',
  };
  const intentBadge = p.keywordIntent
    ? `<span class="pc-badge pc-intent pc-intent-${p.keywordIntent}">${intentIcons[p.keywordIntent] || ''} ${intentLabels[p.keywordIntent] || p.keywordIntent
    }</span>`
    : '';
  const projectedOutcome =
    p.projectedImpact?.projectedValue && p.projectedImpact?.currentValue
      ? `<div class="pc-outcome"><span class="pc-outcome-icon">🎯</span> Expected: ${p.projectedImpact.metric || 'clicks'} from ${p.projectedImpact.currentValue} → ${p.projectedImpact.projectedValue}${p.projectedImpact.confidence
        ? ' (' + Math.round(p.projectedImpact.confidence * 100) + '% confidence)'
        : ''
      }</div>`
      : p.expectedOutcome
        ? `<div class="pc-outcome"><span class="pc-outcome-icon">🎯</span> ${esc(truncate(p.expectedOutcome, 120))}</div>`
        : '';

  return `
    <div class="priority-card ${severityClass}" data-priority-id="${esc(p.id)}" data-severity="${p.severity}">
      <div class="pc-rank">#${index + 1}</div>
      <div class="pc-body">
        <h3 class="pc-title">${esc(p.title)}</h3>
        <p class="pc-why">${esc(truncate(p.why, 160))}</p>
        ${projectedOutcome}
        <div class="pc-meta">
          ${intentBadge}
          <span class="pc-badge pc-impact">${impactLabel}</span>
          <span class="pc-badge pc-effort">${effortIcon} ${esc(p.effortTime)}</span>
          ${p.pageCount > 0 ? `<span class="pc-badge pc-pages">${p.pageCount} page${p.pageCount !== 1 ? 's' : ''}</span>` : ''}
          ${p.businessValueScore >= 7 ? `<span class="pc-badge pc-bv">${t('component.revenueCritical')}</span>` : ''}
          ${p.confidenceLabel ? `<span class="pc-badge pc-confidence pc-conf-${p.confidenceLabel.toLowerCase()}">${p.confidenceLabel} (${p.confidence})</span>` : p.confidence ? `<span class="pc-badge pc-confidence">${p.confidence} confidence</span>` : ''}
          ${p.dataSource === 'computed' ? `<span class="pc-badge pc-source">${t('component.dataDriven')}</span>` : p.dataSource === 'ai-engine' ? `<span class="pc-badge pc-source">${t('component.aiAnalysis')}</span>` : ''}
        </div>
        ${p.reversibility ? `<div class="pc-reversibility">${esc(p.reversibility)}</div>` : ''}
      </div>
      <div class="pc-actions">
        <button class="pc-start" data-action="callFn" data-fn="startPriority" data-arg1="${esc(p.id)}">Start \u2192</button>
        <div class="pc-secondary-actions">
          <button class="pc-share" data-action="callFn" data-fn="shareTask" data-crawl-safe="false" data-arg1="${esc(p.id)}" data-stop-prop="true" title="${t('share.button.shareTask')}" aria-label="${t('share.button.shareTask')}">\ud83d\udcE4</button>
        </div>
      </div>
    </div>`;
}

export function renderMissionCard(p, index, shareMetadata = null) {
  const severityClass =
    p.severity === 'critical'
      ? 'sev-critical'
      : p.severity === 'high'
        ? 'sev-high'
        : p.severity === 'medium'
          ? 'sev-medium'
          : 'sev-low';

  const sevLabel = (p.severity || 'low').charAt(0).toUpperCase() + (p.severity || 'low').slice(1);

  // Add explore link for keyword-related tasks
  const hasKeywordData =
    p.title &&
    (p.title.toLowerCase().includes('keyword') ||
      p.title.toLowerCase().includes('rank') ||
      p.title.toLowerCase().includes('position'));
  const exploreLink = hasKeywordData
    ? `<a href="#" class="mc-explore-link" data-action="callFn" data-fn="switchView" data-arg1="explore" data-arg2="keyword-opportunity" data-prevent-default="true" title="See keyword data in Explore">See in Explore ◈</a>`
    : '';

  // Determine if there's expandable content
  const pageDetails = p.pageDetails || [];
  const hasUnscanned = pageDetails.some((pd) => pd.currentTitle === null);
  const capabilityScores = p.capabilityScores || null;
  const hasExpandable = p.why || p.confidence || p.whatDoneLooksLike || p.reversibility || hasUnscanned || capabilityScores;

  // Show affected page URLs for specificity (up to 5)
  const pagePills =
    pageDetails.length > 0 && pageDetails.length <= 5
      ? pageDetails
        .map((pd) => {
          const label = pd.path || pd.url?.replace(/^https?:\/\/[^/]+/, '') || '';
          const kwCount = pd.keywords?.length || 0;
          const kwLabel = kwCount > 0 ? kwCount + ' kw' : '';
          const impLabel = pd.impressions ? pd.impressions + ' imp' : '';
          const detail = [kwLabel, impLabel].filter(Boolean).join(', ');
          return `<span class="mc-page-pill" title="${esc(pd.url || label)}" data-action="callFn" data-fn="openPageDetail" data-arg1="${esc(pd.url || label)}" data-stop-prop="true">${esc(label)}${detail ? ' <small>(' + detail + ')</small>' : ''}</span>`;
        })
        .join('')
      : '';
  const pagePillsHTML = pagePills
    ? `<div class="mc-affected-pages"><span class="mc-pages-label">Affected pages:</span><div class="mc-pages-list">${pagePills}</div></div>`
    : '';

  // Show projected clicks total if available
  const projectedTotal =
    p.totalProjectedClicks || pageDetails.reduce((s, pd) => s + (pd.projectedClicks || 0), 0);
  const projectedHTML =
    projectedTotal > 0
      ? `<div class="mc-projected"><span class="mc-projected-icon">📈</span> ~${projectedTotal} potential clicks/month <small>(based on industry avg CTR)</small></div>`
      : '';

  return `
    <div class="mission-card ${severityClass}${index === 0 ? ' mission-card-primary' : ''}" data-priority-id="${esc(p.id)}" data-status="${p.status || 'ready'}">
      <div class="mc-header">
        <h4 class="mc-title">${esc(p.title)}</h4>
        <div class="mc-rank">#${index + 1}</div>
      </div>
      <div class="mc-summary-meta">
        <span class="mc-sev-pill mc-sev-${p.severity || 'low'}">${sevLabel}</span>
        <span class="mc-meta-item">⏱️ ${esc(p.effortTime)}</span>
        ${p.pageCount > 0 ? `<span class="mc-meta-item">📄 ${p.pageCount} pages</span>` : ''}
          ${p.dataSource === 'computed' ? `<span class="mc-meta-item">${t('component.dataDriven')}</span>` : p.dataSource === 'ai-engine' ? `<span class="mc-meta-item">${t('component.aiAnalysis')}</span>` : ''}
      </div>
      ${hasExpandable
      ? `
      <details class="mc-expand">
        <summary class="mc-expand-toggle">${t('component.whyMatters')} <span class="mc-expand-chevron">▾</span></summary>
        <div class="mc-expand-body">
          ${p.why ? `<p class="mc-why">${esc(p.why)}</p>` : ''}
          ${p.confidenceLabel ? `<div class="mc-detail"><span class="mc-detail-icon">🎯</span><span class="mc-detail-text">${p.confidenceLabel} confidence (${p.confidence})</span></div>` : p.confidence ? `<div class="mc-detail"><span class="mc-detail-icon">🎯</span><span class="mc-detail-text">${p.confidence} confidence</span></div>` : ''}
          ${p.evidence ? `<div class="mc-evidence"><span class="mc-detail-icon">📊</span><span class="mc-detail-text">${esc(p.evidence)}</span></div>` : ''}
          ${p.whatDoneLooksLike ? `<div class="mc-done-looks-like"><span class="mc-done-icon">🏁</span><span class="mc-done-text">${esc(p.whatDoneLooksLike)}</span></div>` : ''}
          ${p.reversibility ? `<div class="mc-reversibility">${esc(p.reversibility)}</div>` : ''}
          ${hasUnscanned ? `<div class="mc-unscanned-notice"><span class="mc-unscanned-icon">🔍</span><span class="mc-unscanned-text">${t('component.mc.unscannedNotice')}</span></div>` : ''}
          ${(() => {
        if (!capabilityScores) { return ''; }
        const dims = [
          { key: 'technicalReliability', label: t('pulse.capScores.technicalReliability'), score: capabilityScores.technicalReliability },
          { key: 'semanticClarity', label: t('pulse.capScores.semanticClarity'), score: capabilityScores.semanticClarity },
          { key: 'answerability', label: t('pulse.capScores.answerability'), score: capabilityScores.answerability },
          { key: 'trustEvidence', label: t('pulse.capScores.trustEvidence'), score: capabilityScores.trustEvidence },
          { key: 'opportunityEconomics', label: t('pulse.capScores.opportunityEconomics'), score: capabilityScores.opportunityEconomics },
        ].filter((d) => typeof d.score === 'number');
        if (!dims.length) { return ''; }
        const weakDims = dims.filter((d) => d.score < COCKPIT_UX.capScoreWeakThreshold);
        const strongDims = dims.filter((d) => d.score >= COCKPIT_UX.capScoreStrongThreshold);
        let summary;
        if (weakDims.length > 0) {
          summary = t('component.mc.capScores.weakDims', { dims: weakDims.map((d) => d.label).join(', '), count: weakDims.length });
        } else if (strongDims.length === dims.length) {
          summary = t('component.mc.capScores.strong');
        } else {
          summary = t('component.mc.capScores.allModerate');
        }
        const bars = dims.map((d) => {
          const pct = Math.min(100, Math.max(0, Math.round(d.score)));
          const level = pct < COCKPIT_UX.capScoreWeakThreshold ? 'low' : pct < COCKPIT_UX.capScoreStrongThreshold ? 'medium' : 'high';
          return `<div class="mc-cap-row mc-cap-${level}"><span class="mc-cap-label">${esc(d.label)}</span><div class="mc-cap-track"><div class="mc-cap-fill" style="width:${pct}%"></div></div><span class="mc-cap-val">${pct}</span></div>`;
        }).join('');
        return `<div class="mc-cap-scores"><div class="mc-cap-heading">${t('component.mc.capScores.heading')}</div><p class="mc-cap-summary">${esc(summary)}</p><div class="mc-cap-bars">${bars}</div></div>`;
      })()}
        </div>
      </details>`
      : ''
    }
      <div class="mc-actions">
        <button class="mc-start" data-action="callFn" data-fn="startPriority" data-arg1="${esc(p.id)}">Start \u2192</button>
        ${p.agentQueueItem ? `<button class="mc-auto-fix" data-action="callFn" data-fn="agentApprove" data-arg1="${esc(p.agentQueueItem.id)}" data-stop-prop="true" title="AI can auto-fix this — click to approve">\ud83e\udd16 Auto-fix</button>` : ''}
        <div class="mc-secondary-actions">
          <button class="mc-share" data-action="callFn" data-fn="shareTask" data-crawl-safe="false" data-arg1="${esc(p.id)}" data-stop-prop="true" title="${t('share.button.shareTask')}" aria-label="${t('share.button.shareTask')}">\ud83d\udcE4 ${t('share.button.share')}</button>
        </div>
      </div>
    </div>`;
}

/**
 * Render a mini sparkline chart for trends
 */
export function renderSparkline(data, width = 60, height = 20) {
  if (!data || !Array.isArray(data) || data.length < 2) {
    return '<div class="sparkline-placeholder">—</div>';
  }

  const values = data
    .map((d) => (typeof d === 'object' ? d.value : d))
    .filter((v) => typeof v === 'number' && !isNaN(v));
  if (values.length < 2) {
    return '<div class="sparkline-placeholder">—</div>';
  }

  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;

  // Create SVG path
  const points = values.map((value, index) => {
    const x = (index / (values.length - 1)) * width;
    const y = height - ((value - min) / range) * height;
    return `${x},${y}`;
  });

  const path = `M${points.join(' L')}`;
  const color = values[values.length - 1] >= values[0] ? '#10b981' : '#ef4444'; // green if trending up, red if down

  return `
    <svg class="sparkline" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      <path d="${path}" stroke="${color}" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  `;
}
