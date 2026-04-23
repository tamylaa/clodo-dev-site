/**
 * NarrativeStack — Unified "what's happening" card (Phase D1).
 *
 * Consolidates four previously independent narrative surfaces that the
 * Pulse view stacked vertically:
 *   1. PulseLede           — headline + diagnosis + severity badge
 *   2. Site Health         — composite score + subscales
 *   3. Weekly streak       — habit-forming flame counter
 *   4. Weekly mission meta — optional count of tasks queued
 *
 * Before D1 these were rendered as separate sections plus a KPI-strip
 * card, so the top of the cockpit presented four distinct "here's a
 * thing" blocks competing for attention. This component groups them
 * into a single glanceable summary row with a collapsible details body.
 *
 * Contract:
 *   - Always-visible summary: greeting, headline, severity badge,
 *     site-health score pill, streak flame.
 *   - Collapsed-by-default body hosts the existing PulseLede output
 *     (diagnosis text, narrative paragraph, context numbers, meta),
 *     Site Health subscales, and streak progress detail. Components
 *     inside the body keep their existing markup + CSS, so surrounding
 *     behaviour (drill-down handlers, tooltip JS, freshness chip) works
 *     unchanged.
 *
 * i18n:
 *   - All new copy surfaces route through `t()` with centralized keys
 *     under `pulse.narrativeStack.*` so white-label builds can override.
 *
 * Accessibility:
 *   - Collapse toggle is a button with `aria-expanded` + `aria-controls`.
 *   - Body container has `role="region"` + `aria-labelledby` pointing
 *     at the summary headline.
 *
 * @module visualization/cockpit/components/narrative-stack
 */

import { esc } from '../utils/escaping.mjs';
import { t } from '../../../i18n/index.mjs';
import { renderPulseLede } from './pulse-lede.mjs';
import { renderSiteHealthCard } from '../utils/site-health-scorer.mjs';
import { buildStreakCounter } from './streak-counter.mjs';

// Default to expanded so the diagnosis + site health context is immediately
// visible on page load — collapsing hid the most important "what's happening"
// information from users who don't know to click "Show details".
const DEFAULT_EXPANDED = true;

/** Resolve an i18n key, returning the fallback when the key is missing. */
function _tr(key, fallback, params) {
    return t.has(key) ? t(key, params) : fallback;
}

/**
 * Extract a compact one-line summary of the diagnosis for the always-visible row.
 * Falls back to a neutral "gathering data" hint when nothing is available.
 */
function _summaryLine(diagnosis) {
    if (!diagnosis) {
        return _tr('pulse.narrativeStack.summaryGatheringData', 'Gathering data…');
    }
    return diagnosis.headlineText || diagnosis.diagnosisText || _tr('pulse.narrativeStack.summaryOnTrack', 'On track');
}

/**
 * Secondary descriptive note shown in the always-visible summary row.
 * Keeps the Pulse top-line explanatory even when detail body is collapsed.
 */
function _summaryNote(diagnosis) {
    if (!diagnosis) {
        return _tr('pulse.narrativeStack.summaryNoteDefault', 'We will surface what to do next as soon as enough signal is available.');
    }
    const raw = diagnosis.diagnosisText || diagnosis.narrativeText || '';
    const trimmed = String(raw).trim();
    if (!trimmed) {
        return _tr('pulse.narrativeStack.summaryNoteOnTrack', 'Your visibility trend is being monitored for notable changes.');
    }
    return trimmed.length > 180 ? `${trimmed.slice(0, 177)}...` : trimmed;
}

/**
 * Severity → class + label for the pill badge.
 */
function _severityPill(diagnosis) {
    const severity = diagnosis?.severity || 'on_track';
    const fallback =
        severity === 'needs_attention'
            ? 'Action needed'
            : severity === 'watch_this'
                ? 'Watch this'
                : 'On track';
    const label = _tr(`pulse.narrativeStack.severity.${severity}`, fallback);
    return `<span class="ns-severity ns-severity-${esc(severity)}" aria-label="${esc(label)}">${esc(label)}</span>`;
}

/**
 * Compact site-health pill (just score + color) for the summary row.
 * Falls back to empty string when no health data is present so the
 * row doesn't show a placeholder score.
 */
function _healthPill(siteHealth) {
    if (!siteHealth || typeof siteHealth.score !== 'number') {
        return '';
    }
    const { score, color } = siteHealth;
    const colorClass = `ns-health-${esc(color || 'neutral')}`;
    const label = _tr('pulse.narrativeStack.healthPillLabel', 'Site Health');
    return `<span class="ns-health ${colorClass}" role="status" aria-label="${esc(label)}: ${score} of 100"><span class="ns-health-score">${score}</span><span class="ns-health-label">${esc(label)}</span></span>`;
}

/**
 * Compact streak pill for the summary row. Shows flame + week count when
 * streak is active; hides entirely when user has no streak yet to keep
 * the row from feeling empty on first-visit.
 */
function _streakPill(streakState) {
    if (!streakState || !streakState.current || streakState.current <= 0) {
        return '';
    }
    const weeks = streakState.current;
    const fallback = weeks === 1 ? '1 week streak' : `${weeks} weeks streak`;
    const label = _tr('pulse.narrativeStack.streakPillLabel', fallback, { count: weeks });
    return `<span class="ns-streak" role="status" aria-label="${esc(label)}"><span class="ns-streak-flame" aria-hidden="true">🔥</span><span class="ns-streak-count">${weeks}</span></span>`;
}

/**
 * Render the consolidated narrative-stack card.
 *
 * @param {object} params
 * @param {object|null} params.diagnosis        DiagnosisResult.
 * @param {object|null} params.timeContext      TimeContext.
 * @param {object|null} params.meta             Cockpit metadata.
 * @param {object|null} params.periodKPIs       Period-scoped KPIs.
 * @param {object|null} [params.sessionState]   Returning-user state.
 * @param {object|null} [params.siteHealth]     Composite site-health result.
 * @param {Array}       [params.ranked=[]]      Ranked insight list (for health drill-down).
 * @param {object|null} [params.streakState]    computeStreak() output.
 * @param {object}      [params.weekState={}]   Weekly mission state.
 * @param {boolean}     [params.defaultExpanded] Start expanded.
 * @returns {string} HTML
 */
export function renderNarrativeStack({
    diagnosis,
    timeContext,
    meta,
    periodKPIs,
    sessionState = null,
    siteHealth = null,
    ranked = [],
    streakState = null,
    weekState = {},
    defaultExpanded = DEFAULT_EXPANDED,
} = {}) {
    const severity = diagnosis?.severity || 'on_track';
    const summary = _summaryLine(diagnosis);
    const summaryNote = _summaryNote(diagnosis);
    const severityPill = _severityPill(diagnosis);
    const healthPill = _healthPill(siteHealth);
    const streakPill = _streakPill(streakState);

    const expanded = defaultExpanded ? 'true' : 'false';
    const bodyHidden = defaultExpanded ? '' : 'hidden';
    const toggleLabel = defaultExpanded
        ? _tr('pulse.narrativeStack.toggleCollapse', 'Hide details')
        : _tr('pulse.narrativeStack.toggleExpand', 'Show details');

    // Reuse existing narrative/siteHealth/streak renderers verbatim so we
    // do not regress their tooltip, drill-down, and freshness behaviors.
    const ledeHTML = renderPulseLede({
        diagnosis,
        timeContext,
        meta,
        periodKPIs,
        sessionState,
    });
    const healthCardHTML = siteHealth ? renderSiteHealthCard(siteHealth, ranked) : '';
    const streakHTML = streakState
        ? buildStreakCounter(streakState, {
            completed: weekState.completed || 0,
            total: weekState.total || 3,
        })
        : '';

    return `
  <section class="narrative-stack" data-severity="${esc(severity)}" data-expanded="${expanded}">
    <header class="ns-summary">
      <div class="ns-summary-text">
        <h2 class="ns-headline" id="narrative-stack-headline">${esc(summary)}</h2>
        <p class="ns-subline">${esc(summaryNote)}</p>
        <div class="ns-summary-pills">
          ${severityPill}
          ${healthPill}
          ${streakPill}
        </div>
      </div>
      <button
        type="button"
        class="ns-toggle"
        aria-expanded="${expanded}"
        aria-controls="narrative-stack-body"
        aria-label="${esc(toggleLabel)}"
        onclick="toggleNarrativeStack(this)"
      >
        <span class="ns-toggle-label">${esc(toggleLabel)}</span>
        <span class="ns-toggle-chevron" aria-hidden="true">▾</span>
      </button>
    </header>
    <div
      class="ns-body"
      id="narrative-stack-body"
      role="region"
      aria-labelledby="narrative-stack-headline"
      ${bodyHidden}
    >
      <div class="ns-body-lede">${ledeHTML}</div>
      ${healthCardHTML ? `<div class="ns-body-health">${healthCardHTML}</div>` : ''}
      ${streakHTML ? `<div class="ns-body-streak">${streakHTML}</div>` : ''}
    </div>
  </section>`;
}
