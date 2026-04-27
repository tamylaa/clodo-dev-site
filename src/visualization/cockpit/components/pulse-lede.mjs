/**
 * PulseLede — Unified headline + diagnostic sentence + status badge
 *
 * Receives DiagnosisResult from the Diagnostic Engine and renders:
 *   1. Headline: "[metric] [direction] — [root cause label]"
 *   2. Diagnostic sentence: full plain-English explanation
 *   3. Status badge: severity-driven, always agrees with headline
 *   4. Metadata line: date range, data sources, last refresh
 *
 * These four elements form a single, coherent unit that answers:
 *   "What happened? Why? What should I do?"
 *
 * Used by: pulse-view.mjs
 */

import { esc } from '../utils/escaping.mjs';
import { formatGreeting } from '../utils/formatters.mjs';
import { composeFullNarrative } from './narrative-templates.mjs';
import { renderFreshnessIndicator } from './trust-signals.mjs';

/**
 * Render the PulseLede component.
 *
 * @param {Object} params
 * @param {Object} params.diagnosis - DiagnosisResult from diagnostic-engine.mjs
 * @param {Object} params.timeContext - TimeContext from time-context.mjs
 * @param {Object} params.meta - Metadata (timestamp, sources, etc.)
 * @param {Object} params.periodKPIs - Period-scoped KPI values
 * @param {Object|null} [params.sessionState] - Returning-user session state
 * @param {boolean} [params.isInExpandedBody=false] - When true, render expanded detail view (suppress headline to avoid duplication in narrative stack)
 * @returns {string} HTML string
 */
export function renderPulseLede({ diagnosis, timeContext, meta, periodKPIs, sessionState = null, isInExpandedBody = false }) {
  const hour = new Date().getHours();
  const greeting = formatGreeting(hour);

  // ── Headline ──────────────────────────────────────────────────
  const headlineText = diagnosis?.headlineText || 'No data available yet';

  // ── Diagnostic sentence ───────────────────────────────────────
  const diagnosisText = diagnosis?.diagnosisText || '';

  // ── Status badge ──────────────────────────────────────────────
  // In the expanded body the full diagnosisText is rendered directly below the
  // badge as lede-diagnosis, so the badge-summary (which is just the first
  // clause of that same text) would be an exact prefix duplicate. Suppress it.
  const badge = _renderBadge(diagnosis, isInExpandedBody);

  // ── Secondary signal ("Also notable:") ────────────────────────
  const secondaryHTML = diagnosis?.secondary
    ? `<div class="lede-secondary">Also: ${esc(diagnosis.secondary.diagnosisText)}</div>`
    : '';

  // ── Metadata line ─────────────────────────────────────────────
  const periodLabel = timeContext?.label || meta?.dateRange || '';
  const refreshTime = meta?.timestamp || 'recently';
  const dataSources = _buildSourcePills(meta);

  // ── Narrative context numbers ─────────────────────────────────
  const impressions = periodKPIs?.impressions || 0;
  const clicks = periodKPIs?.clicks || 0;
  const potential = periodKPIs?.potential || 0;

  // ── Week-in-Review narrative paragraph (template-based) ────────
  // When rendering inside the expanded narrative-stack body, the secondaryHTML
  // element immediately above already shows diagnosis.secondary in full. Pass the
  // flag so the generic-fallback template skips its terse restatement of it.
  const narrative = composeFullNarrative({
    pk: periodKPIs || {},
    diagnosis,
    timeContext,
    sessionState,
    hasExplicitSecondary: isInExpandedBody && !!diagnosis?.secondary,
  });

  // ── When rendered in expanded body context (inside narrative-stack detail),
  // suppress the duplicate headline and greeting — they're already visible in the
  // always-visible summary. Instead, focus on rich diagnostic context + numbers.
  if (isInExpandedBody) {
    return `
  <section class="pulse-lede pulse-lede-expanded" data-severity="${diagnosis?.severity || 'on_track'}">
    <div class="lede-expanded-body">
      ${badge}
      <p class="lede-diagnosis lede-diagnosis-expanded">${diagnosisText}</p>
      ${secondaryHTML}
      ${narrative}
      <div class="lede-meta">
        <span class="lede-period" title="All numbers on this page are from this window">${esc(periodLabel)}</span>
        ${dataSources}
        ${renderFreshnessIndicator({ timestamp: meta?.timestamp, dataLagDays: meta?.dataLagDays, sourceCount: meta?.sourceCount, gscMeta: meta?.gscMeta })}
      </div>
    </div>
  </section>`;
  }

  // ── Standard (always-visible summary) view ────────────────────
  return `
  <section class="pulse-lede" data-severity="${diagnosis?.severity || 'on_track'}">
    <div class="lede-greeting">${greeting}.</div>
    <h1 class="lede-headline">${esc(headlineText)}</h1>
    <p class="lede-diagnosis">${diagnosisText}</p>
    ${secondaryHTML}
    ${badge}
    ${narrative}
    <div class="lede-context">
      <span class="lede-numbers">${impressions.toLocaleString()} saw you · ${clicks.toLocaleString()} chose you${potential > 0 ? ` · ${potential.toLocaleString()} untapped` : ''}</span>
    </div>
    <div class="lede-meta">
      <span class="lede-period" title="All numbers on this page are from this window">${esc(periodLabel)}</span>
      ${dataSources}
      ${renderFreshnessIndicator({ timestamp: meta?.timestamp, dataLagDays: meta?.dataLagDays, sourceCount: meta?.sourceCount, gscMeta: meta?.gscMeta })}
    </div>
  </section>`;
}

/**
 * Render the severity badge.
 * Three states, always derived from diagnosis.severity.
 * @param {boolean} [suppressSummary=false] When true, omits the badge-summary
 *   span to avoid repeating text that already appears in the body below.
 */
function _renderBadge(diagnosis, suppressSummary = false) {
  if (!diagnosis) {
    return `<div class="lede-badge lede-badge-on-track"><span class="badge-label">On Track</span>${suppressSummary ? '' : '<span class="badge-summary">Gathering data...</span>'}</div>`;
  }

  const { severity, diagnosisText, confidence } = diagnosis;

  // Extract first clause of diagnosis for the badge summary
  const summary = _extractSummary(diagnosisText);

  if (severity === 'needs_attention') {
    return `
    <div class="lede-badge lede-badge-needs-attention">
      <span class="badge-icon">⚠</span>
      <span class="badge-label">Action Needed</span>
      ${suppressSummary ? '' : `<span class="badge-summary">${esc(summary)}</span>`}
      ${confidence === 'low' ? '<span class="badge-confidence">Lower confidence</span>' : ''}
    </div>`;
  }

  if (severity === 'watch_this') {
    return `
    <div class="lede-badge lede-badge-watch-this">
      <span class="badge-icon">👁</span>
      <span class="badge-label">Watch This</span>
      ${suppressSummary ? '' : `<span class="badge-summary">${esc(summary)}</span>`}
    </div>`;
  }

  // on_track (default)
  return `
  <div class="lede-badge lede-badge-on-track">
    <span class="badge-icon">✓</span>
    <span class="badge-label">On Track</span>
    ${suppressSummary ? '' : `<span class="badge-summary">${esc(summary)}</span>`}
  </div>`;
}

/** Extract the first clause of a diagnosis for the badge summary */
function _extractSummary(text) {
  if (!text) {
    return '';
  }
  // Take up to the first period or em dash, whichever comes first
  const dashIdx = text.indexOf(' — ');
  const periodIdx = text.indexOf('. ');
  let cutoff = text.length;
  if (dashIdx > 0 && dashIdx < cutoff) {
    cutoff = dashIdx;
  }
  if (periodIdx > 0 && periodIdx < cutoff) {
    cutoff = periodIdx;
  }
  const result = text.substring(0, cutoff);
  return result.length > 80 ? result.substring(0, 77) + '...' : result;
}

/** Build data source pills */
function _buildSourcePills(meta) {
  const sources = [];
  if (meta?.dimensions?.queries > 0) {
    sources.push('GSC');
  }
  if (meta?.dimensions?.countries > 0) {
    sources.push('CF');
  }
  // Always show at least one source
  if (sources.length === 0) {
    sources.push('GSC');
  }
  return `<span class="lede-sources">${sources.join(' · ')}</span>`;
}
