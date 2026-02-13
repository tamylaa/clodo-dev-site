/**
 * Component rendering utilities for card/row elements
 */

import { esc, truncate } from './escaping.mjs';

export function renderKPICard(label, value, delta, modifier, context) {
  const deltaHTML =
    delta != null
      ? `<span class="kpi-delta ${
          modifier === 'lower-better'
            ? delta < 0
              ? 'positive'
              : delta > 0
              ? 'negative'
              : ''
            : delta > 0
            ? 'positive'
            : delta < 0
            ? 'negative'
            : ''
        }">${delta > 0 ? '+' : ''}${typeof delta === 'number' ? delta.toFixed(1) : delta}%</span>`
      : '';
  return `
    <div class="kpi-card" ${context ? `title="${esc(context)}"` : ''}>
      <span class="kpi-value">${value}</span>
      <span class="kpi-label">${label} ${deltaHTML}</span>
      ${context ? `<span class="kpi-context">${esc(context)}</span>` : ''}
    </div>`;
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
    return `
    <div class="priority-card ${severityClass} priority-compressed" onclick="switchView('action')" style="cursor: pointer;">
      <div class="pc-rank">#${index + 1}</div>
      <div class="pc-title">${esc(truncate(p.title, 60))}</div>
      <div class="pc-arrow">→</div>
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
        </div>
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

  return `
    <div class="mission-card ${severityClass}" data-priority-id="${esc(p.id)}">
      <div class="mc-header">
        <h4 class="mc-title">${esc(p.title)}</h4>
        <div class="mc-rank">#${index + 1}</div>
      </div>
      <p class="mc-why">${esc(truncate(p.why, 120))}</p>
      <div class="mc-details">
        <div class="mc-detail">
          <span class="mc-detail-icon">📄</span>
          <span class="mc-detail-text">${p.pageCount || 0} pages affected</span>
        </div>
        <div class="mc-detail">
          <span class="mc-detail-icon">⏱️</span>
          <span class="mc-detail-text">${esc(p.effortTime)}</span>
        </div>
        <div class="mc-detail mc-outcome">
          <span class="mc-detail-icon">📈</span>
          <span class="mc-detail-text">Est. +${Math.round(p.estimatedImpact || 0)} clicks if fixed</span>
        </div>
      </div>
      <button class="mc-start" onclick="startPriority('${esc(p.id)}')">Start →</button>
    </div>`;
}
