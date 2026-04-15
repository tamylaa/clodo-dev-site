/**
 * Recommendation Quality Scorer (Phase 5.2)
 *
 * Tracks the full recommendation lifecycle to compute quality scores:
 * - Action rate: what % of recommendations were acted on?
 * - Success rate: what % of acted-on recs showed positive impact?
 * - Category effectiveness: which recommendation types deliver results?
 * - Priority calibration: are "critical" recs actually more impactful?
 *
 * Builds a "learning memory" that persists across cycles and feeds into
 * the adaptive AI prompting system (Phase 5.3).
 */
import { TTL, TTL_MS } from '../config/ttl.mjs';
import { RECOMMENDATION_STATUS } from '../config/recommendation-lifecycle.mjs';

const ACTIONED_RECOMMENDATION_STATUSES = [
  RECOMMENDATION_STATUS.ACTED,
  RECOMMENDATION_STATUS.COMPLETED,
  RECOMMENDATION_STATUS.VERIFIED,
];
const COMPLETED_RECOMMENDATION_STATUSES = [
  RECOMMENDATION_STATUS.COMPLETED,
  RECOMMENDATION_STATUS.VERIFIED,
];

// ── Public API ──────────────────────────────────────────────────────────

/**
 * Compute quality scores from all historical recommendation batches.
 * Scans KV_HISTORY for recommendation batches and impact-v2 records.
 *
 * @param {Object} env - Worker env with KV_HISTORY binding
 * @param {Object} options - { days: 90 }
 * @returns {Object} Quality scores and learning data
 */
export async function computeQualityScores(env, options = {}) {
  const days = options.days || 90;
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);

  // Load all recommendation batches
  const batches = await loadBatches(env, cutoff);

  // Load all impact records
  const impacts = await loadImpacts(env, cutoff);

  // Compute lifecycle statistics
  const lifecycle = computeLifecycleStats(batches);

  // Compute effectiveness by cross-referencing impacts
  const effectiveness = computeEffectivenessStats(batches, impacts);

  // Compute priority calibration
  const calibration = computePriorityCalibration(batches, impacts);

  // Build learning memory snapshot
  const learningMemory = buildLearningMemory(lifecycle, effectiveness, calibration);

  return {
    computedAt: new Date().toISOString(),
    periodDays: days,
    lifecycle,
    effectiveness,
    calibration,
    learningMemory,
  };
}

/**
 * Store the computed learning memory for use by adaptive prompting.
 *
 * @param {Object} learningMemory - Output of computeQualityScores().learningMemory
 * @param {Object} env - Worker env with KV_ANALYTICS binding
 */
export async function storeLearningMemory(learningMemory, env) {
  try {
    await env.KV_ANALYTICS.put(
      'learning-memory',
      JSON.stringify({
        ...learningMemory,
        storedAt: new Date().toISOString(),
      }),
      { expirationTtl: TTL.ACTIONS } // 30 days — refreshed each cycle
    );
  } catch (err) {
    console.warn('[QualityScorer] Failed to store learning memory:', err.message);
  }
}

/**
 * Load the stored learning memory (used by prompt builder).
 *
 * @param {Object} env
 * @returns {Object|null}
 */
export async function loadLearningMemory(env) {
  try {
    return await env.KV_ANALYTICS.get('learning-memory', 'json');
  } catch {
    return null;
  }
}

// ── Internal: Data loading ──────────────────────────────────────────────

async function loadBatches(env, cutoff) {
  const batches = [];
  try {
    const list = await env.KV_HISTORY.list({ prefix: 'recommendations:', limit: 50 });
    for (const key of list.keys) {
      const batch = await env.KV_HISTORY.get(key.name, 'json');
      if (batch && new Date(batch.createdAt) >= cutoff) {
        batches.push(batch);
      }
    }
  } catch (err) {
    console.warn('[QualityScorer] Failed to load batches:', err.message);
  }
  return batches;
}

async function loadImpacts(env, cutoff) {
  const impacts = [];
  try {
    const list = await env.KV_HISTORY.list({ prefix: 'impact-v2:', limit: 200 });
    for (const key of list.keys) {
      const record = await env.KV_HISTORY.get(key.name, 'json');
      if (record && new Date(record.measuredAt) >= cutoff) {
        impacts.push(record);
      }
    }
  } catch (err) {
    console.warn('[QualityScorer] Failed to load impacts:', err.message);
  }
  return impacts;
}

// ── Internal: Lifecycle stats ───────────────────────────────────────────

function computeLifecycleStats(batches) {
  const allRecs = batches.flatMap((b) => b.recommendations || []);
  const total = allRecs.length;

  if (total === 0) {
    return {
      totalRecommendations: 0,
      viewed: 0,
      viewRate: 0,
      acted: 0,
      actionRate: 0,
      completed: 0,
      completionRate: 0,
      dismissed: 0,
      dismissRate: 0,
      ignored: 0,
      ignoreRate: 0,
      avgTimeToAction: null,
      avgTimeToCompletion: null,
    };
  }

  const viewed = allRecs.filter(
    (r) =>
      r.viewedAt ||
      r.status === RECOMMENDATION_STATUS.VIEWED ||
      ACTIONED_RECOMMENDATION_STATUSES.includes(r.status)
  ).length;
  const acted = allRecs.filter(
    (r) => r.actedAt || ACTIONED_RECOMMENDATION_STATUSES.includes(r.status)
  ).length;
  const completed = allRecs.filter(
    (r) => r.completedAt || COMPLETED_RECOMMENDATION_STATUSES.includes(r.status)
  ).length;
  const dismissed = allRecs.filter((r) => r.status === RECOMMENDATION_STATUS.DISMISSED).length;
  const ignored = total - viewed - dismissed;

  // Average time-to-action (for recs that were acted on)
  const actedRecs = allRecs.filter((r) => r.actedAt && r.generatedAt);
  const timesToAction = actedRecs
    .map((r) => daysBetween(r.generatedAt, r.actedAt))
    .filter((d) => d > 0);

  const completedRecs = allRecs.filter((r) => r.completedAt && r.generatedAt);
  const timesToCompletion = completedRecs
    .map((r) => daysBetween(r.generatedAt, r.completedAt))
    .filter((d) => d > 0);

  return {
    totalRecommendations: total,
    viewed,
    viewRate: pct(viewed, total),
    acted,
    actionRate: pct(acted, total),
    completed,
    completionRate: pct(completed, total),
    dismissed,
    dismissRate: pct(dismissed, total),
    ignored: Math.max(0, ignored),
    ignoreRate: pct(Math.max(0, ignored), total),
    avgTimeToAction: timesToAction.length ? round(mean(timesToAction), 1) : null,
    avgTimeToCompletion: timesToCompletion.length ? round(mean(timesToCompletion), 1) : null,
  };
}

// ── Internal: Effectiveness stats ───────────────────────────────────────

function computeEffectivenessStats(batches, impacts) {
  const allRecs = batches.flatMap((b) => b.recommendations || []);

  // Build impact lookup by recommendationId
  const impactMap = new Map();
  for (const imp of impacts) {
    const existing = impactMap.get(imp.recommendationId) || [];
    existing.push(imp);
    impactMap.set(imp.recommendationId, existing);
  }

  // Group recs by category
  const categories = {};
  for (const rec of allRecs) {
    const cat = rec.category || 'general';
    if (!categories[cat]) {
      categories[cat] = {
        total: 0,
        acted: 0,
        completed: 0,
        measured: 0,
        successful: 0,
        actionRate: 0,
        successRate: 0,
        avgPositionGain: 0,
        avgClicksGain: 0,
        _posGains: [],
        _clicksGains: [],
      };
    }
    const c = categories[cat];
    c.total++;
    if (rec.actedAt || ACTIONED_RECOMMENDATION_STATUSES.includes(rec.status)) {
      c.acted++;
    }
    if (rec.completedAt || COMPLETED_RECOMMENDATION_STATUSES.includes(rec.status)) {
      c.completed++;
    }

    // Check for impact measurements
    const recImpacts = impactMap.get(rec.id) || [];
    if (recImpacts.length > 0) {
      c.measured++;
      // Use the longest-timeframe measurement (most reliable)
      const bestImpact = recImpacts.reduce((a, b) => (a.daysAfter > b.daysAfter ? a : b));
      if (bestImpact.success) {
        c.successful++;
      }
      if (bestImpact.summary?.avgPositionDelta != null) {
        c._posGains.push(bestImpact.summary.avgPositionDelta);
      }
      if (bestImpact.summary?.totalClicksDelta != null) {
        c._clicksGains.push(bestImpact.summary.totalClicksDelta);
      }
    }
  }

  // Compute rates and averages
  for (const cat of Object.keys(categories)) {
    const c = categories[cat];
    c.actionRate = pct(c.acted, c.total);
    c.successRate = c.measured > 0 ? round((c.successful / c.measured) * 100, 1) : 0;
    c.avgPositionGain = round(mean(c._posGains), 2);
    c.avgClicksGain = round(mean(c._clicksGains), 1);
    delete c._posGains;
    delete c._clicksGains;
  }

  return categories;
}

// ── Internal: Priority calibration ──────────────────────────────────────

function computePriorityCalibration(batches, impacts) {
  const allRecs = batches.flatMap((b) => b.recommendations || []);
  const impactMap = new Map();
  for (const imp of impacts) {
    const existing = impactMap.get(imp.recommendationId) || [];
    existing.push(imp);
    impactMap.set(imp.recommendationId, existing);
  }

  const priorities = {};
  for (const pri of ['critical', 'high', 'medium', 'low']) {
    const recs = allRecs.filter((r) => r.priority === pri);
    const measuredRecs = recs.filter((r) => impactMap.has(r.id));
    const successfulRecs = measuredRecs.filter((r) => {
      const imps = impactMap.get(r.id) || [];
      return imps.some((i) => i.success);
    });

    priorities[pri] = {
      total: recs.length,
      acted: recs.filter((r) => r.actedAt || ACTIONED_RECOMMENDATION_STATUSES.includes(r.status))
        .length,
      measured: measuredRecs.length,
      successful: successfulRecs.length,
      actionRate: pct(
        recs.filter((r) => r.actedAt || ACTIONED_RECOMMENDATION_STATUSES.includes(r.status))
          .length,
        recs.length
      ),
      successRate:
        measuredRecs.length > 0 ? round((successfulRecs.length / measuredRecs.length) * 100, 1) : 0,
      // Is the priority label calibrated? (critical should have highest success rate)
      calibrated: null, // Set after all priorities computed
    };
  }

  // Determine calibration (are higher priorities actually more successful?)
  const orderedPriorities = ['critical', 'high', 'medium', 'low'];
  for (let i = 0; i < orderedPriorities.length; i++) {
    const current = priorities[orderedPriorities[i]];
    if (current.measured === 0) {
      current.calibrated = 'insufficient_data';
      continue;
    }
    if (i === 0) {
      current.calibrated = current.successRate >= 50 ? 'well_calibrated' : 'over_prioritized';
    } else {
      const higher = priorities[orderedPriorities[i - 1]];
      if (higher.measured === 0) {
        current.calibrated = 'insufficient_data';
      } else if (current.successRate > higher.successRate + 10) {
        current.calibrated = 'under_prioritized'; // This priority outperforms the one above
      } else {
        current.calibrated = 'well_calibrated';
      }
    }
  }

  return priorities;
}

// ── Internal: Learning memory ───────────────────────────────────────────

/**
 * Build a compact learning memory object suitable for injection into AI prompts.
 * This is the core of the feedback loop — what the AI "learns" from outcomes.
 */
function buildLearningMemory(lifecycle, effectiveness, calibration) {
  // Top performing categories (sorted by success rate, min 2 measurements)
  const rankedCategories = Object.entries(effectiveness)
    .filter(([_, stats]) => stats.measured >= 2)
    .sort((a, b) => b[1].successRate - a[1].successRate)
    .map(([cat, stats]) => ({
      category: cat,
      successRate: stats.successRate,
      actionRate: stats.actionRate,
      avgPositionGain: stats.avgPositionGain,
      avgClicksGain: stats.avgClicksGain,
      sampleSize: stats.measured,
    }));

  // Priority insights
  const priorityInsights = Object.entries(calibration)
    .filter(([_, stats]) => stats.measured > 0)
    .map(([pri, stats]) => ({
      priority: pri,
      successRate: stats.successRate,
      calibration: stats.calibrated,
    }));

  // Actionability signal
  const actionabilityScore =
    lifecycle.totalRecommendations > 0 ? round(lifecycle.actionRate, 1) : null;

  return {
    version: '1.0',
    periodDays: 90,
    totalRecommendationsAnalyzed: lifecycle.totalRecommendations,
    actionabilityScore,
    overallSuccessRate:
      lifecycle.completed > 0
        ? round(
            (Object.values(effectiveness).reduce((s, c) => s + c.successful, 0) /
              Math.max(
                1,
                Object.values(effectiveness).reduce((s, c) => s + c.measured, 0)
              )) *
              100,
            1
          )
        : null,
    rankedCategories,
    priorityInsights,
    topInsight: generateTopInsight(rankedCategories, lifecycle, calibration),
    generatedAt: new Date().toISOString(),
  };
}

function generateTopInsight(rankedCategories, lifecycle, calibration) {
  if (!rankedCategories.length) {
    return 'Insufficient historical data — continue tracking recommendations to build learning memory.';
  }

  const best = rankedCategories[0];
  const worst = rankedCategories[rankedCategories.length - 1];

  const parts = [];
  parts.push(
    `"${formatCategoryName(best.category)}" recommendations have a ${best.successRate}% success rate (n=${best.sampleSize}).`
  );

  if (rankedCategories.length > 1 && worst.successRate < best.successRate - 20) {
    parts.push(
      `"${formatCategoryName(worst.category)}" underperforms at ${worst.successRate}% (n=${worst.sampleSize}).`
    );
  }

  if (lifecycle.actionRate < 30) {
    parts.push(
      'Overall action rate is low — consider reducing recommendation volume or increasing specificity.'
    );
  }

  // Check calibration
  const overPrioritized = Object.entries(calibration)
    .filter(([_, s]) => s.calibrated === 'over_prioritized')
    .map(([p]) => p);
  if (overPrioritized.length) {
    parts.push(
      `Priority level "${overPrioritized[0]}" may be over-prioritized — success rate below 50%.`
    );
  }

  return parts.join(' ');
}

function formatCategoryName(cat) {
  return (cat || 'general').replace(/_/g, ' ');
}

// ── Utilities ───────────────────────────────────────────────────────────

function mean(arr) {
  if (!arr.length) {
    return 0;
  }
  return arr.reduce((s, v) => s + v, 0) / arr.length;
}

function round(v, decimals) {
  if (v == null || isNaN(v)) {
    return 0;
  }
  const factor = 10 ** decimals;
  return Math.round(v * factor) / factor;
}

function pct(numerator, denominator) {
  if (!denominator) {
    return 0;
  }
  return round((numerator / denominator) * 100, 1);
}

function daysBetween(isoA, isoB) {
  return (new Date(isoB) - new Date(isoA)) / TTL_MS.ONE_DAY;
}
