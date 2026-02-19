/**
 * Component rendering utilities for card/row elements
 */

import { esc, truncate } from './escaping.mjs';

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
 * @param {string} [opts.actionOnClick] - onclick handler for the action link
 * @param {string} [opts.sparklineSVG] - Pre-rendered sparkline SVG string
 * @param {string} [opts.milestoneText] - Dynamic next milestone text
 * @param {string} [opts.cardClass] - Additional CSS class for the card
 * @returns {string} HTML
 */
export function renderKPICard(opts) {
  // Support legacy positional API: renderKPICard(label, value, delta, modifier, context, sublabel, crossTabLink)
  if (typeof opts === 'string') {
    const [label, value, delta, modifier, context, sublabel, crossTabLink] = arguments;
    return renderKPICard({ label, value, delta, modifier, context, sublabel, actionOnClick: crossTabLink });
  }

  const { label, value, delta, modifier, context, sublabel, actionText, actionOnClick, sparklineSVG, milestoneText, cardClass } = opts;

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
  const actionHTML = actionText && actionOnClick
    ? `<a href="#" class="kpi-action-link" onclick="${actionOnClick}; return false;">${esc(actionText)}</a>`
    : actionOnClick
      ? `<a href="#" class="kpi-explore-link" onclick="${actionOnClick}; return false;" title="View in Explore tab">◈</a>`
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
      <span class="kpi-sublabel" style="color:var(--text-tertiary)">Current CTR: ${ctr.toFixed(1)}%</span>
      ${milestoneHTML}
      <a href="#" class="kpi-action-link" onclick="switchView('explore', 'keyword-opportunity'); return false;">Fix these ${zeroClickCount} rankings →</a>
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
      <a href="#" class="kpi-action-link" onclick="switchView('explore', 'keyword-opportunity'); return false;">See these ${nearMissCount} keywords →</a>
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
    task, weekIndex = 1, weekTotal = 3, weekCompleted = 0,
    weekDone = false, totalImpactLow = 0, totalImpactHigh = 0
  } = opts;

  // Week complete state
  if (weekDone) {
    return `
    <section class="weekly-mission weekly-mission-complete">
      <div class="wm-header">
        <span class="wm-badge wm-badge-complete">Week complete</span>
      </div>
      <div class="wm-body">
        <p class="wm-complete-message">${weekCompleted} tasks completed this week. Estimated impact: +${totalImpactLow}–${totalImpactHigh} additional clicks recovering over the next 2–4 weeks.</p>
        <a href="#" class="wm-action-link" onclick="switchView('action'); return false;">Preview next week's priorities →</a>
      </div>
    </section>`;
  }

  if (!task) return '';

  // Effort in human terms
  const effortTime = _humanizeEffort(task.effortTime);

  // Impact as range (±30%)
  const impactBase = Math.round(task.estimatedImpact || 0);
  const impactLow = Math.max(1, Math.round(impactBase * 0.7));
  const impactHigh = Math.round(impactBase * 1.3);
  const impactStr = impactBase > 0 ? `+${impactLow}–${impactHigh} clicks` : 'Improved visibility';

  // Confidence label
  const confidence = task.confidence || (task.dataSource === 'computed' ? 'High' : 'Moderate');
  const confidenceLabel = typeof confidence === 'string'
    ? confidence.charAt(0).toUpperCase() + confidence.slice(1) + ' confidence'
    : confidence >= 0.7 ? 'High confidence' : confidence >= 0.4 ? 'Moderate confidence' : 'Exploratory';

  // Build step list from task actions
  const steps = (task.actions || []).map((a, i) =>
    `<li class="wm-step" data-step="${i + 1}"><span class="wm-step-num">${i + 1}</span> ${esc(typeof a === 'string' ? a : a.text || a.description || '')}</li>`
  ).join('');

  // Page list
  const pages = (task.pageDetails || []).slice(0, 5).map(p =>
    `<a href="${esc(p.url || p.path || '')}" target="_blank" class="wm-page-link">${esc(p.path || p.url || '')}</a>`
  ).join('');

  // Reversibility warning
  const reversibilityHTML = task.reversibility
    ? `<div class="wm-warning">⚠️ ${esc(task.reversibility)}</div>`
    : '';

  return `
    <section class="weekly-mission" data-task-id="${esc(task.id)}">
      <div class="wm-header">
        <span class="wm-badge">${weekIndex} of ${weekTotal} this week</span>
        <div class="wm-progress-dots">
          ${Array.from({ length: weekTotal }, (_, i) =>
            `<span class="wm-dot ${i < weekCompleted ? 'wm-dot-done' : i === weekCompleted ? 'wm-dot-active' : ''}"></span>`
          ).join('')}
        </div>
      </div>
      <div class="wm-body">
        <h3 class="wm-title">${esc(task.title)}</h3>
        <div class="wm-meta">
          <span class="wm-meta-item" title="Estimated time">⏱ ${effortTime}</span>
          <span class="wm-meta-item" title="Estimated impact">📈 Estimated ${impactStr}</span>
          <span class="wm-meta-item" title="${esc(confidenceLabel)}">${confidence === 'High' || confidence >= 0.7 ? '🎯' : '🔍'} ${confidenceLabel}</span>
        </div>
        <button class="wm-start-btn" onclick="expandWeeklyMission('${esc(task.id)}')" id="wm-start-${esc(task.id)}">Start this task</button>
      </div>
      <!-- Inline expansion (hidden by default, shown on Start click) -->
      <div class="wm-expansion" id="wm-expand-${esc(task.id)}" style="display:none;">
        <div class="wm-expansion-inner">
          <p class="wm-why">${esc(task.why || '')}</p>
          ${pages ? `<div class="wm-pages"><strong>Pages affected:</strong> ${pages}</div>` : ''}
          ${reversibilityHTML}
          ${steps ? `<ol class="wm-steps">${steps}</ol>` : ''}
          <button class="wm-complete-btn" onclick="completeWeeklyMission('${esc(task.id)}')">Mark complete ✓</button>
        </div>
      </div>
    </section>`;
}

/** Convert effort strings to human-friendly format */
function _humanizeEffort(effortTime) {
  if (!effortTime) return 'About 30 minutes';
  const str = String(effortTime).toLowerCase();
  if (str.includes('15') || str.includes('quick')) return 'About 15 minutes';
  if (str.includes('30')) return 'About 30 minutes';
  if (str.includes('1') && str.includes('hour')) return 'About an hour';
  if (str.includes('2') && str.includes('hour')) return 'About 2 hours';
  if (str.includes('60') || str.includes('1h')) return 'About an hour';
  if (str.includes('day') || str.includes('week') || str.includes('month')) return 'Multi-session task';
  return `About ${effortTime}`;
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
    <div class="priority-card ${severityClass} priority-compressed" onclick="startPriority('${esc(p.id)}')" style="cursor: pointer;">
      <div class="pc-rank">#${index + 1}</div>
      <div class="pc-outcome">${projectedOutcome}</div>
      <div class="pc-title">${esc(truncate(p.title, 50))}</div>
      <div class="pc-arrow">Start this now →</div>
    </div>`;
  }

  // Full version for Action tab
  const effortIcon = p.effort === 'low' ? '⚡' : p.effort === 'medium' ? '🔧' : '🏗️';
  const impactLabel =
    p.estimatedImpact >= 3
      ? 'High impact'
      : p.estimatedImpact >= 2
      ? 'Medium impact'
      : 'Low impact';
  const intentIcons = { transactional: '💰', commercial: '🛒', informational: 'ℹ️', navigational: '🧭' };
  const intentLabels = {
    transactional: 'Decision stage',
    commercial: 'Consideration stage',
    informational: 'Awareness stage',
    navigational: 'Brand search',
  };
  const intentBadge = p.keywordIntent
    ? `<span class="pc-badge pc-intent pc-intent-${p.keywordIntent}">${intentIcons[p.keywordIntent] || ''} ${
        intentLabels[p.keywordIntent] || p.keywordIntent
      }</span>`
    : '';
  const projectedOutcome =
    p.projectedImpact?.projectedValue && p.projectedImpact?.currentValue
      ? `<div class="pc-outcome"><span class="pc-outcome-icon">🎯</span> Expected: ${p.projectedImpact.metric || 'clicks'} from ${p.projectedImpact.currentValue} → ${p.projectedImpact.projectedValue}${
          p.projectedImpact.confidence ? ' (' + Math.round(p.projectedImpact.confidence * 100) + '% confidence)' : ''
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
          ${p.businessValueScore >= 7 ? '<span class="pc-badge pc-bv">💎 Revenue-critical</span>' : ''}
          ${p.confidence ? `<span class="pc-badge pc-confidence">${p.confidence} confidence</span>` : ''}
          ${p.dataSource === 'computed' ? '<span class="pc-badge pc-source">📊 Data-driven</span>' : p.dataSource === 'ai-engine' ? '<span class="pc-badge pc-source">🤖 AI analysis</span>' : ''}
        </div>
        ${p.reversibility ? `<div class="pc-reversibility">${esc(p.reversibility)}</div>` : ''}
      </div>
      <button class="pc-start" onclick="startPriority('${esc(p.id)}')">Start →</button>
    </div>`;
}

export function renderExploreRow(p, index) {
  const severityDot =
    p.severity === 'critical'
      ? '🔴'
      : p.severity === 'high'
      ? '🟠'
      : p.severity === 'medium'
      ? '🟡'
      : '🟢';
  const statusLabel =
    p.status === 'completed'
      ? '\u2705'
      : p.status === 'acted'
      ? '\ud83d\udfe6'
      : p.status === 'dismissed'
      ? '\u274c'
      : '';
  return `
    <div class="explore-row" data-severity="${p.severity}" data-status="${p.status || 'not-started'}" data-id="${esc(p.id)}">
      <span class="er-dot">${severityDot}</span>
      <span class="er-title">${esc(p.title)}</span>
      <span class="er-status">${statusLabel}</span>
      <span class="er-pages">${p.pageCount > 0 ? p.pageCount + ' pages' : ''}</span>
      <span class="er-effort">${esc(p.effortTime)}</span>
      <button class="er-start" onclick="startPriority('${esc(p.id)}')">Start →</button>
    </div>`;
}

export function renderMissionCard(p, index) {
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
  const hasKeywordData = p.title && (p.title.toLowerCase().includes('keyword') || p.title.toLowerCase().includes('rank') || p.title.toLowerCase().includes('position'));
  const exploreLink = hasKeywordData ? `<a href="#" class="mc-explore-link" onclick="switchView('explore', 'keyword-opportunity')" title="See keyword data in Explore">See in Explore ◈</a>` : '';

  // Determine if there's expandable content
  const hasExpandable = p.why || p.confidence || p.whatDoneLooksLike || p.reversibility;

  return `
    <div class="mission-card ${severityClass}" data-priority-id="${esc(p.id)}" data-status="${p.status || 'ready'}">
      <div class="mc-header">
        <h4 class="mc-title">${esc(p.title)}</h4>
        <div class="mc-rank">#${index + 1}</div>
      </div>
      <div class="mc-summary-meta">
        <span class="mc-sev-pill mc-sev-${p.severity || 'low'}">${sevLabel}</span>
        <span class="mc-meta-item">⏱️ ${esc(p.effortTime)}</span>
        ${p.pageCount > 0 ? `<span class="mc-meta-item">📄 ${p.pageCount} pages</span>` : ''}
        ${p.dataSource === 'computed' ? '<span class="mc-meta-item">📊 Data-driven</span>' : p.dataSource === 'ai-engine' ? '<span class="mc-meta-item">🤖 AI analysis</span>' : ''}
      </div>
      ${hasExpandable ? `
      <details class="mc-expand">
        <summary class="mc-expand-toggle">Why this matters <span class="mc-expand-chevron">▾</span></summary>
        <div class="mc-expand-body">
          ${p.why ? `<p class="mc-why">${esc(p.why)}</p>` : ''}
          ${p.confidence ? `<div class="mc-detail"><span class="mc-detail-icon">🎯</span><span class="mc-detail-text">${p.confidence} confidence</span></div>` : ''}
          ${p.whatDoneLooksLike ? `<div class="mc-done-looks-like"><span class="mc-done-icon">🏁</span><span class="mc-done-text">${esc(p.whatDoneLooksLike)}</span></div>` : ''}
          ${p.reversibility ? `<div class="mc-reversibility">${esc(p.reversibility)}</div>` : ''}
        </div>
      </details>` : ''}
      ${exploreLink}
      <button class="mc-start" onclick="startPriority('${esc(p.id)}')">Start →</button>
    </div>`;
}

/**
 * Render a mini sparkline chart for trends
 */
export function renderSparkline(data, width = 60, height = 20) {
  if (!data || !Array.isArray(data) || data.length < 2) {
    return '<div class="sparkline-placeholder">—</div>';
  }

  const values = data.map(d => typeof d === 'object' ? d.value : d).filter(v => typeof v === 'number' && !isNaN(v));
  if (values.length < 2) return '<div class="sparkline-placeholder">—</div>';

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
