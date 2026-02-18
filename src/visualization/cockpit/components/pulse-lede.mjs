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

/**
 * Render the PulseLede component.
 *
 * @param {Object} params
 * @param {Object} params.diagnosis - DiagnosisResult from diagnostic-engine.mjs
 * @param {Object} params.timeContext - TimeContext from time-context.mjs
 * @param {Object} params.meta - Metadata (timestamp, sources, etc.)
 * @param {Object} params.periodKPIs - Period-scoped KPI values
 * @returns {string} HTML string
 */
export function renderPulseLede({ diagnosis, timeContext, meta, periodKPIs }) {
  const hour = new Date().getHours();
  const greeting = formatGreeting(hour);

  // ── Headline ──────────────────────────────────────────────────
  const headlineText = diagnosis?.headlineText || 'No data available yet';

  // ── Diagnostic sentence ───────────────────────────────────────
  const diagnosisText = diagnosis?.diagnosisText || '';

  // ── Status badge ──────────────────────────────────────────────
  const badge = _renderBadge(diagnosis);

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

  // ── Week-in-Review narrative paragraph ────────────────────────
  const narrative = _composeNarrative(diagnosis, periodKPIs, timeContext);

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
      <span class="lede-refresh">Updated ${esc(refreshTime)}</span>
    </div>
  </section>`;
}

/**
 * Render the severity badge.
 * Three states, always derived from diagnosis.severity.
 */
function _renderBadge(diagnosis) {
  if (!diagnosis) {
    return `<div class="lede-badge lede-badge-on-track"><span class="badge-label">On Track</span><span class="badge-summary">Gathering data...</span></div>`;
  }

  const { severity, diagnosisText, confidence } = diagnosis;

  // Extract first clause of diagnosis for the badge summary
  const summary = _extractSummary(diagnosisText);

  if (severity === 'needs_attention') {
    return `
    <div class="lede-badge lede-badge-needs-attention">
      <span class="badge-icon">⚠</span>
      <span class="badge-label">Action Needed</span>
      <span class="badge-summary">${esc(summary)}</span>
      ${confidence === 'low' ? '<span class="badge-confidence">Lower confidence</span>' : ''}
    </div>`;
  }

  if (severity === 'watch_this') {
    return `
    <div class="lede-badge lede-badge-watch-this">
      <span class="badge-icon">👁</span>
      <span class="badge-label">Watch This</span>
      <span class="badge-summary">${esc(summary)}</span>
    </div>`;
  }

  // on_track (default)
  return `
  <div class="lede-badge lede-badge-on-track">
    <span class="badge-icon">✓</span>
    <span class="badge-label">On Track</span>
    <span class="badge-summary">${esc(summary)}</span>
  </div>`;
}

/** Extract the first clause of a diagnosis for the badge summary */
function _extractSummary(text) {
  if (!text) return '';
  // Take up to the first period or em dash, whichever comes first
  const dashIdx = text.indexOf(' — ');
  const periodIdx = text.indexOf('. ');
  let cutoff = text.length;
  if (dashIdx > 0 && dashIdx < cutoff) cutoff = dashIdx;
  if (periodIdx > 0 && periodIdx < cutoff) cutoff = periodIdx;
  const result = text.substring(0, cutoff);
  return result.length > 80 ? result.substring(0, 77) + '...' : result;
}

/** Build data source pills */
function _buildSourcePills(meta) {
  const sources = [];
  if (meta?.dimensions?.queries > 0) sources.push('GSC');
  if (meta?.dimensions?.countries > 0) sources.push('CF');
  // Always show at least one source
  if (sources.length === 0) sources.push('GSC');
  return `<span class="lede-sources">${sources.join(' · ')}</span>`;
}

/**
 * Compose a multi-sentence "Week in Review" narrative paragraph.
 *
 * Threads the primary diagnosis, secondary signal, and KPI context
 * into a flowing, human-readable paragraph that answers:
 *   "What happened this week, and what should I focus on?"
 *
 * @param {Object} diagnosis - DiagnosisResult from diagnostic engine
 * @param {Object} periodKPIs - Period-scoped KPI values
 * @param {Object} timeContext - { label, startDate, endDate, days }
 * @returns {string} HTML string (empty if insufficient data)
 */
function _composeNarrative(diagnosis, periodKPIs, timeContext) {
  if (!diagnosis || !periodKPIs) return '';

  const sentences = [];
  const pk = periodKPIs;

  // Sentence 1: Contextual performance summary
  const clicks = pk.clicks || 0;
  const impressions = pk.impressions || 0;
  const ctr = pk.ctr || 0;

  if (impressions > 0 && clicks > 0) {
    const ctrFormatted = ctr.toFixed(1);
    if (pk.clicksDelta != null && Math.abs(pk.clicksDelta) >= 5) {
      const direction = pk.clicksDelta > 0 ? 'up' : 'down';
      const pct = Math.abs(Math.round(pk.clicksDelta));
      sentences.push(
        `This ${timeContext?.label || 'week'}, ${clicks.toLocaleString()} people chose your site from search results (${direction} ${pct}%), with a ${ctrFormatted}% click-through rate across ${impressions.toLocaleString()} appearances.`
      );
    } else {
      sentences.push(
        `This ${timeContext?.label || 'week'}, ${clicks.toLocaleString()} people chose your site out of ${impressions.toLocaleString()} search appearances — a ${ctrFormatted}% click-through rate.`
      );
    }
  }

  // Sentence 2: Root cause thread (from primary diagnosis)
  if (diagnosis.causeLabel && diagnosis.severity !== 'on_track') {
    const cause = diagnosis.causeLabel;
    const fixTime = diagnosis.estimatedFixTime;
    if (fixTime) {
      sentences.push(`The main factor is ${cause} — and it's fixable in about ${fixTime}.`);
    } else {
      sentences.push(`The main factor appears to be ${cause}.`);
    }
  } else if (diagnosis.severity === 'on_track' && diagnosis.templateId !== 'no-significant-change') {
    sentences.push(`Things are moving in the right direction.`);
  }

  // Sentence 3: Secondary signal thread
  if (diagnosis.secondary) {
    const sec = diagnosis.secondary;
    if (sec.causeLabel) {
      sentences.push(`Also worth noting: ${sec.causeLabel} — ${_lowerFirst(sec.diagnosisText?.split('.')[0] || '')}.`);
    }
  }

  // Sentence 4: Untapped potential call-to-action
  const potential = pk.potential || 0;
  if (potential > 50) {
    sentences.push(`There are an estimated ${potential.toLocaleString()} additional visitors within reach from near-miss keywords.`);
  }

  // Only render if we have at least 2 sentences for a real narrative
  if (sentences.length < 2) return '';

  return `
    <div class="lede-narrative">
      <p class="narrative-text">${sentences.join(' ')}</p>
    </div>`;
}

/** Lowercase the first character of a string */
function _lowerFirst(str) {
  if (!str) return '';
  return str.charAt(0).toLowerCase() + str.slice(1);
}
