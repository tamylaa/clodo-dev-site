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
function _summaryNote(diagnosis, timeContext, periodKPIs) {
    if (!diagnosis) {
        return _tr('pulse.narrativeStack.summaryNoteDefault', 'We will surface what to do next as soon as enough signal is available.');
    }

    // Preserve richer human context for the common visibility-vs-clicks gap.
    if (diagnosis.templateId === 'impression-click-gap' && periodKPIs) {
        const impressions = Number(periodKPIs.impressions || 0);
        const clicks = Number(periodKPIs.clicks || 0);
        const ctr = Number(periodKPIs.ctr || 0);
        const label = timeContext?.label || 'this week';
        const fixTime = diagnosis.estimatedFixTime || '20 minutes';
        return `This ${label}, ${clicks.toLocaleString()} people chose your site out of ${impressions.toLocaleString()} search appearances - a ${ctr.toFixed(1)}% click-through rate. The main factor is snippet gap - and it is fixable in about ${fixTime}.`;
    }

    const raw = diagnosis.diagnosisText || diagnosis.narrativeText || '';
    const trimmed = String(raw).trim();
    if (!trimmed) {
        return _tr('pulse.narrativeStack.summaryNoteOnTrack', 'Your visibility trend is being monitored for notable changes.');
    }
    return trimmed.length > 260 ? `${trimmed.slice(0, 257)}...` : trimmed;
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
/**
 * Always-on "next action" pill. Auto-pilot surface so the summary row never
 * looks silent — even when diagnosis is null or metrics are empty we tell
 * the user exactly what one click will do. Accepts a minimal shape
 * `{ label, href, kind }` so callers control copy + routing; falls back to
 * a neutral "Refresh" affordance if nothing is provided.
 */
function _nextActionPill(nextAction) {
    if (!nextAction || !nextAction.label) {
        return '';
    }
    const kind = nextAction.kind || 'default';
    const href = nextAction.href || '#';
    const icon = nextAction.icon || '→';
    return `<a class="ns-next-action ns-next-action-${esc(kind)}" href="${esc(href)}" role="button" data-auto-pilot="next-action"><span class="ns-next-action-icon" aria-hidden="true">${esc(icon)}</span><span class="ns-next-action-label">${esc(nextAction.label)}</span></a>`;
}

/**
 * Freshness chip. Tells the user how old the data is in human terms so they
 * never wonder whether the screen is live. Shows a live dot when a
 * background refresh is in flight (SWR).
 */
function _freshnessChip(freshness) {
    if (!freshness) {
        return '';
    }
    const { ageMinutes = null, refreshing = false, label = null } = freshness;
    let humanAge = label;
    if (!humanAge && ageMinutes != null) {
        if (ageMinutes < 2) {
            humanAge = 'Just now';
        } else if (ageMinutes < 60) {
            humanAge = `Updated ${Math.round(ageMinutes)}m ago`;
        } else if (ageMinutes < 60 * 24) {
            humanAge = `Updated ${Math.round(ageMinutes / 60)}h ago`;
        } else {
            humanAge = `Updated ${Math.round(ageMinutes / (60 * 24))}d ago`;
        }
    }
    if (!humanAge && !refreshing) {
        return '';
    }
    const dot = refreshing
        ? '<span class="ns-fresh-dot ns-fresh-dot-refreshing" aria-hidden="true"></span>'
        : '<span class="ns-fresh-dot" aria-hidden="true"></span>';
    const text = refreshing ? `${humanAge || 'Refreshing'} · live refresh` : humanAge;
    return `<span class="ns-freshness" role="status" aria-live="polite">${dot}<span class="ns-freshness-text">${esc(text)}</span></span>`;
}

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
    nextAction = null,
    freshness = null,
    extraPills = '',
    defaultExpanded = DEFAULT_EXPANDED,
} = {}) {
    const severity = diagnosis?.severity || 'on_track';
    const summary = _summaryLine(diagnosis);
    const summaryNote = _summaryNote(diagnosis, timeContext, periodKPIs);
    const severityPill = _severityPill(diagnosis);
    const healthPill = _healthPill(siteHealth);
    const streakPill = _streakPill(streakState);
    const nextActionPill = _nextActionPill(nextAction);
    const freshnessChip = _freshnessChip(freshness);

    const expanded = defaultExpanded ? 'true' : 'false';
    const bodyHidden = defaultExpanded ? '' : 'hidden';
    const toggleLabel = defaultExpanded
        ? _tr('pulse.narrativeStack.toggleCollapse', 'Hide details')
        : _tr('pulse.narrativeStack.toggleExpand', 'Show details');

    // Reuse existing narrative/siteHealth/streak renderers verbatim so we
    // do not regress their tooltip, drill-down, and freshness behaviors.
    // Pass isInExpandedBody=true to suppress duplicate headline (already shown in summary).
    const ledeHTML = renderPulseLede({
        diagnosis,
        timeContext,
        meta,
        periodKPIs,
        sessionState,
        isInExpandedBody: true,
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
          ${freshnessChip}
          ${nextActionPill}
          ${extraPills}
        </div>
      </div>
      <button
        type="button"
        class="ns-toggle"
        aria-expanded="${expanded}"
        aria-controls="narrative-stack-body"
        aria-label="${esc(toggleLabel)}"
                data-action="callFnWithEl"
                data-fn="toggleNarrativeStack"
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
