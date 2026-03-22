/**
 * Session State Builder — Returning-User Detection & Impact Attribution
 *
 * Constructs a sessionState object that answers three questions:
 *   1. Is this a returning user who completed tasks recently?
 *   2. Has enough time passed since their last completion to expect
 *      measurable impact? (observation windows per task type)
 *   3. What is the delta between metric values at completion time
 *      and the current values?
 *
 * This state is passed to every component on the Pulse tab that
 * varies content between first-time and returning users:
 *   - Narrative paragraph (returning-user acknowledgment prefix)
 *   - Weekly Mission card (continuation awareness)
 *   - Tooltips (can reference past actions)
 *
 * Pure function — no side effects, no KV reads. All data is
 * pre-loaded by loadLatestAnalyticsData() and passed in.
 *
 * Used by: cockpit-renderer.mjs → renderCockpit()
 */

import { TTL_MS } from '../../../config/ttl.mjs';

// ═══════════════════════════════════════════════════════════════════
// OBSERVATION WINDOWS (days until impact can be expected)
// ═══════════════════════════════════════════════════════════════════

const OBSERVATION_WINDOWS = {
  snippet_optimization: 7,
  meta_description: 7,
  title_tag: 7,
  content_optimization: 14,
  content_creation: 14,
  technical_seo: 3,
  indexing: 3,
  internal_linking: 7,
  backlinks: 14,
  default: 7
};

// ═══════════════════════════════════════════════════════════════════
// PUBLIC API
// ═══════════════════════════════════════════════════════════════════

/**
 * Build the session state object from available server-side data.
 *
 * @param {Object} params
 * @param {Object|null} params.weeklyMissionState - From KV (weekly-mission:{weekKey})
 * @param {Object|null} params.impactData - From getEffectivenessSummary()
 * @param {Object|null} params.periodKPIs - Current period metrics
 * @param {Array} params.recommendationBatches - All recommendation batches
 * @returns {Object} sessionState
 */
export function buildSessionState({
  weeklyMissionState = null,
  impactData = null,
  periodKPIs = null,
  recommendationBatches = []
} = {}) {
  const now = new Date();
  const records = weeklyMissionState?.completionRecords || [];
  const completedIds = weeklyMissionState?.completed || [];

  // No completed tasks → new user
  if (completedIds.length === 0 && records.length === 0) {
    return {
      isReturning: false,
      completedTasks: [],
      observationWindowActive: false,
      timeframeLabel: '',
      totalCompleted: 0
    };
  }

  // Build enriched task list from completion records
  const completedTasks = records.map(rec => {
    const completedAt = rec.completedAt ? new Date(rec.completedAt) : null;
    const daysSince = completedAt
      ? Math.floor((now - completedAt) / TTL_MS.ONE_DAY)
      : null;

    // Determine observation window for this task type
    const category = _inferCategory(rec.taskId, recommendationBatches);
    const windowDays = OBSERVATION_WINDOWS[category] || OBSERVATION_WINDOWS.default;
    const isPastWindow = daysSince != null && daysSince >= windowDays;

    // Compute impact delta if we have both snapshot and current values
    const impact = isPastWindow
      ? _computeImpactDelta(rec, periodKPIs)
      : null;

    return {
      taskId: rec.taskId,
      completedAt: rec.completedAt,
      daysSince,
      impactedMetrics: rec.impactedMetrics || [],
      estimatedImpact: rec.estimatedImpact || '',
      observationWindowDays: windowDays,
      isPastWindow,
      impact
    };
  });

  // For bare completedIds without records (older format), create minimal entries
  const recordIds = new Set(records.map(r => r.taskId));
  for (const id of completedIds) {
    if (!recordIds.has(id)) {
      completedTasks.push({
        taskId: id,
        completedAt: null,
        daysSince: null,
        impactedMetrics: [],
        estimatedImpact: '',
        observationWindowDays: OBSERVATION_WINDOWS.default,
        isPastWindow: false,
        impact: null
      });
    }
  }

  // Determine timeframe label
  const timeframeLabel = _computeTimeframeLabel(completedTasks);

  // Check if any task is still within its observation window
  const observationWindowActive = completedTasks.some(t => !t.isPastWindow);

  return {
    isReturning: completedTasks.length > 0,
    completedTasks,
    observationWindowActive,
    timeframeLabel,
    totalCompleted: completedTasks.length
  };
}

// ═══════════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════════

/**
 * Infer the task category from its ID by looking it up in
 * recommendation batches.
 */
function _inferCategory(taskId, batches) {
  for (const batch of batches) {
    for (const rec of (batch.recommendations || [])) {
      if (rec.id === taskId) {return rec.category || 'default';}
    }
  }
  return 'default';
}

/**
 * Compute the impact delta between metric values at completion
 * and current period values.
 *
 * Only reports impact if the change direction matches the expected
 * impact direction (e.g., CTR going UP for snippet tasks).
 */
function _computeImpactDelta(record, periodKPIs) {
  if (!record.metricValuesAtCompletion || !periodKPIs) {return null;}
  if (!record.impactedMetrics?.length) {return null;}

  const snapshot = record.metricValuesAtCompletion;
  const current = periodKPIs;

  // Find the most impactful metric change
  let bestImpact = null;

  for (const metric of record.impactedMetrics) {
    const fromVal = snapshot[metric];
    const toVal = current[metric];
    if (fromVal == null || toVal == null) {continue;}

    const delta = toVal - fromVal;
    const isPositive = metric === 'position'
      ? delta < 0  // Lower position = better
      : delta > 0; // Higher clicks/impressions/CTR = better

    if (!isPositive) {continue;} // Only report positive impact

    const magnitude = Math.abs(delta);
    if (!bestImpact || magnitude > bestImpact.magnitude) {
      bestImpact = {
        metric,
        fromValue: fromVal,
        toValue: toVal,
        delta,
        magnitude,
        direction: 'positive',
        // Estimate additional visitors for click/impression changes
        additionalVisitors: metric === 'clicks'
          ? Math.round(delta)
          : metric === 'impressions'
            ? Math.round(delta * (current.ctr || 1) / 100)
            : 0
      };
    }
  }

  return bestImpact;
}

/**
 * Compute a human-friendly timeframe label like "Last week" or
 * "Over the past 3 days".
 */
function _computeTimeframeLabel(tasks) {
  const withDates = tasks.filter(t => t.daysSince != null);
  if (withDates.length === 0) {return 'Recently';}

  const mostRecent = Math.min(...withDates.map(t => t.daysSince));

  if (mostRecent <= 1) {return 'Yesterday';}
  if (mostRecent <= 3) {return 'A few days ago';}
  if (mostRecent <= 7) {return 'Last week';}
  if (mostRecent <= 14) {return 'Two weeks ago';}
  return 'Recently';
}
