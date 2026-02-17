/**
 * Component rendering utilities for card/row elements
 */

import { esc, truncate } from './escaping.mjs';

export function renderKPICard(label, value, delta, modifier, context, sublabel, crossTabLink) {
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
  const linkHTML = crossTabLink ? `<a href="#" class="kpi-explore-link" onclick="${crossTabLink}" title="View in Explore tab">◈</a>` : '';
  return `
    <div class="kpi-card" ${context ? `title="${esc(context)}"` : ''}>
      <span class="kpi-value">${value} ${linkHTML}</span>
      <span class="kpi-label">${label} ${deltaHTML}</span>
      ${sublabel ? `<span class="kpi-sublabel">${esc(sublabel)}</span>` : ''}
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

  // Add explore link for keyword-related tasks
  const hasKeywordData = p.title && (p.title.toLowerCase().includes('keyword') || p.title.toLowerCase().includes('rank') || p.title.toLowerCase().includes('position'));
  const exploreLink = hasKeywordData ? `<a href="#" class="mc-explore-link" onclick="switchView('explore', 'keyword-opportunity')" title="See keyword data in Explore">See in Explore ◈</a>` : '';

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
        ${p.confidence ? `<div class="mc-detail"><span class="mc-detail-icon">🎯</span><span class="mc-detail-text">${p.confidence} confidence</span></div>` : ''}
        ${p.dataSource === 'computed' ? `<div class="mc-detail"><span class="mc-detail-icon">📊</span><span class="mc-detail-text">Data-driven</span></div>` : p.dataSource === 'ai-engine' ? `<div class="mc-detail"><span class="mc-detail-icon">🤖</span><span class="mc-detail-text">AI analysis</span></div>` : ''}
      </div>
      ${p.reversibility ? `<div class="mc-reversibility" style="font-size:0.75rem;color:var(--text-tertiary);margin-top:4px;">${esc(p.reversibility)}</div>` : ''}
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
