/**
 * Narrative Templates — Pattern-Based "Week in Review" Paragraphs
 *
 * A prioritised library of narrative templates that produce distinct,
 * data-rich paragraphs for the Pulse tab's Week in Review section.
 * Each template maps to a specific pattern detected in the user's
 * weekly metrics and generates 3–5 sentences of specific, actionable
 * narrative that reads like a human analyst reviewing the data.
 *
 * Architecture:
 *   1. Each template defines a `match(ctx)` predicate.
 *   2. Templates are evaluated in priority order (highest first).
 *   3. The first matching template generates the narrative.
 *   4. If no specific template matches, the generic fallback fires.
 *   5. Returning-user context, when present, is prepended.
 *
 * Adding a template: push one object to NARRATIVE_TEMPLATES with
 * { id, priority, match(ctx), render(ctx) }. No other code changes.
 *
 * Used by: pulse-lede.mjs → _composeNarrative()
 */

import { composeBusinessContext } from '../utils/business-context.mjs';

// ═══════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════

/**
 * @typedef {Object} NarrativeContext
 * @property {Object} pk          - Period-scoped KPIs from time-context
 * @property {Object} diagnosis   - DiagnosisResult from diagnostic engine
 * @property {Object} timeContext - { label, startDate, endDate, days }
 * @property {Object|null} sessionState - Returning-user session state
 *
 * pk fields used:
 *   clicks, impressions, ctr, position, potential
 *   clicksDelta, impressionsDelta, positionDelta, ctrDelta
 *   page1ZeroClickCount, page1Keywords, nearMissCount
 *   topKeywordSlide (from diagnosis signals, if lifted)
 */

// ═══════════════════════════════════════════════════════════════════
// TEMPLATE LIBRARY (ordered by priority DESC)
// ═══════════════════════════════════════════════════════════════════

const NARRATIVE_TEMPLATES = [
  // ── Template 1: Indexing-driven impression drop with rank improvement ──
  {
    id: 'indexing-impression-drop',
    priority: 100,
    match(ctx) {
      const { pk, diagnosis } = ctx;
      return (
        pk.impressionsDelta != null &&
        pk.impressionsDelta < -15 &&
        pk.positionDelta != null &&
        pk.positionDelta < -5 &&
        (diagnosis?.templateId === 'index-coverage-drop' || diagnosis?.causeLabel === 'indexing')
      );
    },
    render(ctx) {
      const { pk, diagnosis } = ctx;
      const impDrop = Math.abs(Math.round(pk.impressionsDelta));
      const posImprove = Math.abs(Math.round(pk.positionDelta));
      const unindexed = diagnosis?.signals?.unindexedPageCount || 'several';
      return (
        `Impressions dropped ${impDrop}% this week, but that's not because your rankings weakened — they actually improved by ${posImprove}%. ` +
        `The drop happened because ${unindexed} page${unindexed !== 1 ? 's' : ''} left Google's index, making you invisible for those searches temporarily. ` +
        `Your rankings are intact. Fixing the indexing issue is your top priority and should recover most of the lost impressions within 3–5 days.`
      );
    },
  },

  // ── Template 2: CTR opportunity on page-1 rankings ──
  {
    id: 'ctr-opportunity-page1',
    priority: 90,
    match(ctx) {
      const { pk } = ctx;
      const page1Keywords = pk.page1Keywords || 0;
      const zeroClick = pk.page1ZeroClickCount || 0;
      return page1Keywords >= 10 && zeroClick >= 10 && zeroClick / page1Keywords > 0.5;
    },
    render(ctx) {
      const { pk } = ctx;
      const page1 = pk.page1Keywords || 0;
      const zeroPct = Math.round(((pk.page1ZeroClickCount || 0) / page1) * 100);
      return (
        `You're ranking on page 1 for ${page1} searches this week, but ${zeroPct}% of them earn zero clicks. ` +
        `Searchers see your result, evaluate it against competitors, and choose someone else. ` +
        `The good news: your rankings are strong. The fix: rewriting your title tags and meta descriptions ` +
        `to better match what searchers expect will immediately lift your click-through rate without needing to improve rankings further.`
      );
    },
  },

  // ── Template 3: Broad metric improvement ──
  {
    id: 'broad-improvement',
    priority: 80,
    match(ctx) {
      const { pk } = ctx;
      return (
        pk.impressionsDelta != null &&
        pk.impressionsDelta > 10 &&
        pk.clicksDelta != null &&
        pk.clicksDelta > 5 &&
        pk.positionDelta != null &&
        pk.positionDelta < -5
      );
    },
    render(ctx) {
      const { pk, diagnosis } = ctx;
      const impUp = Math.round(pk.impressionsDelta);
      const clickUp = Math.round(pk.clicksDelta);
      const posImprove = Math.abs(Math.round(pk.positionDelta));
      // Try to name the top contributor from diagnosis signals
      const topContributor = diagnosis?.signals?.topKeywordSlide?.keyword;
      let driverSentence = '';
      if (topContributor) {
        const kw = diagnosis.signals.topKeywordSlide;
        driverSentence = `The most significant driver was "${topContributor}", which moved from position ${Math.round(kw.prevPosition)} to ${Math.round(kw.curPosition)}. `;
      }
      const topAction = diagnosis?.primaryActionId
        ? 'your next priority action'
        : 'your highest-priority task';
      return (
        `This was a strong week across the board. Impressions grew ${impUp}%, clicks grew ${clickUp}%, ` +
        `and your average position improved ${posImprove}%. ` +
        driverSentence +
        `Keep doing what you're doing — the momentum is in your favor. Your next lever is ${topAction}.`
      );
    },
  },

  // ── Template 4: Stable week with untapped potential ──
  {
    id: 'stable-untapped',
    priority: 50,
    match(ctx) {
      const { pk } = ctx;
      return (
        (pk.impressionsDelta == null || Math.abs(pk.impressionsDelta) < 5) &&
        (pk.positionDelta == null || Math.abs(pk.positionDelta) < 5) &&
        (pk.potential || 0) > 100
      );
    },
    render(ctx) {
      const { pk } = ctx;
      const nearMiss = pk.nearMissCount || 0;
      const potential = pk.potential || 0;
      return (
        `No major changes this week — impressions, clicks, and rankings held steady. ` +
        `Your biggest opportunity right now is ${nearMiss} near-miss keyword${nearMiss !== 1 ? 's' : ''} that rank just outside the top 3. ` +
        `Small improvements to these pages would add an estimated ${potential.toLocaleString()} visitors per week. ` +
        `These are the highest-leverage targets because you're already close — a few targeted edits could push them over.`
      );
    },
  },

  // ── Template 5: Single-keyword rank loss ──
  {
    id: 'single-keyword-loss',
    priority: 85,
    match(ctx) {
      const { diagnosis } = ctx;
      const kw = diagnosis?.signals?.topKeywordSlide;
      return kw != null && kw.curPosition - kw.prevPosition > 5 && (kw.impressionShare || 0) > 0.1;
    },
    render(ctx) {
      const { diagnosis } = ctx;
      const kw = diagnosis.signals.topKeywordSlide;
      const sharePct = Math.round((kw.impressionShare || 0) * 100);
      const prevPos = Math.round(kw.prevPosition);
      const curPos = Math.round(kw.curPosition);
      return (
        `Your most-seen search, "${kw.keyword}", dropped from position ${prevPos} to position ${curPos} this week. ` +
        `This keyword accounts for ${sharePct}% of your total impressions, so the rank loss had outsized impact on your overall numbers. ` +
        `This type of sudden drop often indicates a Google algorithm update or a competitor publishing stronger content on the same topic. ` +
        `Review your content on the affected page to see if it needs strengthening.`
      );
    },
  },

  // ── Template 6: New content gaining traction ──
  {
    id: 'new-content-traction',
    priority: 70,
    match(ctx) {
      const { pk, diagnosis } = ctx;
      const newKw = diagnosis?.signals?.newKeywordsEnteredTop20 || 0;
      return newKw >= 5 && pk.impressionsDelta != null && pk.impressionsDelta > 10;
    },
    render(ctx) {
      const { pk, diagnosis } = ctx;
      const newKw = diagnosis.signals.newKeywordsEnteredTop20;
      const impGrowth = Math.round(pk.impressionsDelta);
      return (
        `${newKw} new searches started finding your content this week, and impressions grew ${impGrowth}%. ` +
        `This suggests recent publishing is paying off — Google is discovering and ranking your new pages. ` +
        `The next step is converting these impressions into clicks by making sure your titles and descriptions are compelling. ` +
        `Right now, most of the new visibility isn't translating to traffic yet.`
      );
    },
  },

  // ── Template 7 (fallback): Generic compositional narrative ──
  {
    id: 'generic-fallback',
    priority: 0,
    match() {
      return true;
    },
    render(ctx) {
      const { pk, diagnosis, timeContext } = ctx;
      const sentences = [];
      const clicks = pk.clicks || 0;
      const impressions = pk.impressions || 0;
      const ctr = pk.ctr || 0;
      const label = timeContext?.label || 'week';

      // Performance summary
      if (impressions > 0 && clicks > 0) {
        if (pk.clicksDelta != null && Math.abs(pk.clicksDelta) >= 5) {
          const dir = pk.clicksDelta > 0 ? 'up' : 'down';
          sentences.push(
            `This ${label}, ${clicks.toLocaleString()} people chose your site from search results (${dir} ${Math.abs(Math.round(pk.clicksDelta))}%), with a ${ctr.toFixed(1)}% click-through rate across ${impressions.toLocaleString()} appearances.`
          );
        } else {
          sentences.push(
            `This ${label}, ${clicks.toLocaleString()} people chose your site out of ${impressions.toLocaleString()} search appearances — a ${ctr.toFixed(1)}% click-through rate.`
          );
        }
      }

      // Root cause
      if (diagnosis?.causeLabel && diagnosis.severity !== 'on_track') {
        const cause = diagnosis.causeLabel;
        const fixTime = diagnosis.estimatedFixTime;
        sentences.push(
          fixTime
            ? `The main factor is ${cause} — and it's fixable in about ${fixTime}.`
            : `The main factor appears to be ${cause}.`
        );
      } else if (
        diagnosis?.severity === 'on_track' &&
        diagnosis?.templateId !== 'no-significant-change'
      ) {
        sentences.push('Things are moving in the right direction.');
      }

      // Secondary signal — skip when the caller already renders diagnosis.secondary
      // explicitly (e.g. pulse-lede expanded body shows secondaryHTML above the narrative).
      if (!ctx.hasExplicitSecondary && diagnosis?.secondary?.causeLabel) {
        const sec = diagnosis.secondary;
        const firstClause = sec.diagnosisText?.split('.')[0] || '';
        sentences.push(`Also worth noting: ${sec.causeLabel} — ${_lowerFirst(firstClause)}.`);
      }

      // Untapped potential
      if ((pk.potential || 0) > 50) {
        sentences.push(
          `There are an estimated ${pk.potential.toLocaleString()} additional visitors within reach from near-miss keywords.`
        );
      }

      return sentences.length >= 2 ? sentences.join(' ') : '';
    },
  },
];

// ═══════════════════════════════════════════════════════════════════
// RETURNING-USER ACKNOWLEDGMENT
// ═══════════════════════════════════════════════════════════════════

/**
 * Generate the returning-user acknowledgment prefix.
 *
 * This runs BEFORE the weekly narrative and answers:
 *   "You did work last time — here's what happened."
 *
 * @param {Object|null} sessionState
 * @returns {string} 1–2 sentences or empty string
 */
export function composeReturningUserPrefix(sessionState) {
  if (!sessionState?.isReturning || !sessionState.completedTasks?.length) {
    return '';
  }

  const tasks = sessionState.completedTasks;
  const count = tasks.length;
  const timeframeLabel = sessionState.timeframeLabel || 'recently';

  // Check for measured impact
  const withImpact = tasks.filter((t) => t.impact && t.impact.direction === 'positive');

  if (withImpact.length > 0) {
    // At least one task has measured positive impact
    const best = withImpact.reduce((a, b) =>
      (b.impact.magnitude || 0) > (a.impact.magnitude || 0) ? b : a
    );

    const metricLabel = _metricLabel(best.impact.metric);
    const fromVal = _formatMetricValue(best.impact.metric, best.impact.fromValue);
    const toVal = _formatMetricValue(best.impact.metric, best.impact.toValue);
    const extraVisitors = best.impact.additionalVisitors || 0;

    let impactSentence = `Your ${metricLabel} on those pages improved from ${fromVal} to ${toVal}.`;
    if (extraVisitors > 0) {
      impactSentence += ` That's ${extraVisitors} additional visitor${extraVisitors !== 1 ? 's' : ''} this week.`;
    }

    return `${timeframeLabel} you completed ${count} task${count !== 1 ? 's' : ''}. Here's what changed: ${impactSentence}`;
  }

  // Tasks completed but within observation window (no measurable impact yet)
  const observationNote = sessionState.observationWindowActive
    ? 'These changes can take 1–2 weeks to show in your metrics.'
    : '';

  return `${timeframeLabel} you completed ${count} task${count !== 1 ? 's' : ''}. ${observationNote}`.trim();
}

// ═══════════════════════════════════════════════════════════════════
// PUBLIC API
// ═══════════════════════════════════════════════════════════════════

/**
 * Select and render the best-fit narrative for the current data.
 *
 * @param {NarrativeContext} ctx
 * @returns {string} Plain text narrative (no HTML wrapper)
 */
export function selectNarrative(ctx) {
  if (!ctx?.pk) {
    return '';
  }

  // Evaluate templates in priority order
  const sorted = [...NARRATIVE_TEMPLATES].sort((a, b) => b.priority - a.priority);
  for (const template of sorted) {
    try {
      if (template.match(ctx)) {
        return template.render(ctx);
      }
    } catch {
      // Skip broken templates gracefully
      continue;
    }
  }
  return '';
}

/**
 * Full narrative composition: returning-user prefix + template narrative.
 *
 * @param {NarrativeContext} ctx
 * @returns {string} HTML string (empty if insufficient data)
 */
export function composeFullNarrative(ctx) {
  const prefix = composeReturningUserPrefix(ctx.sessionState);
  const narrative = selectNarrative(ctx);

  if (!narrative && !prefix) {
    return '';
  }

  // Append lightweight business-context sentence when data supports it
  const businessLine = composeBusinessContext({ pk: ctx.pk, diagnosis: ctx.diagnosis });
  const combined = [prefix, narrative, businessLine].filter(Boolean).join(' ');

  return `
    <div class="lede-narrative">
      <p class="narrative-text">${combined}</p>
    </div>`;
}

// ═══════════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════════

function _lowerFirst(str) {
  if (!str) {
    return '';
  }
  return str.charAt(0).toLowerCase() + str.slice(1);
}

function _metricLabel(metric) {
  const labels = {
    clicks: 'click count',
    impressions: 'impression count',
    ctr: 'click-through rate',
    position: 'average position',
  };
  return labels[metric] || metric;
}

function _formatMetricValue(metric, value) {
  if (value == null) {
    return '—';
  }
  if (metric === 'ctr') {
    return `${(value * 100).toFixed(1)}%`;
  }
  if (metric === 'position') {
    return value.toFixed(1);
  }
  return Math.round(value).toLocaleString();
}
