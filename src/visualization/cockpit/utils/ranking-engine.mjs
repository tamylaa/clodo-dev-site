/**
 * Ranking Engine
 *
 * Priority ranking algorithm:
 *   - Score insights and AI recommendations uniformly
 *   - Weight by impact, severity, effort, and status
 *   - Rank for display in Pulse/Action views
 *
 * Used by: cockpit-renderer.mjs → renderCockpit()
 */

import {
  DEFAULT_OPERATING_MODE,
  MODE_CAPABILITY_KEYS,
  getModeProfile,
  normalizeOperatingMode,
  resolveOperatingModeContext,
} from '../../../config/visibility-modes.mjs';

const EFFORT_RANK = Object.freeze({ low: 1, medium: 2, high: 3 });
const RISK_RANK = Object.freeze({ low: 1, medium: 2, high: 3 });
const DOMAIN_HINTS = Object.freeze({
  technical: /technical|index|crawl|render|core web vitals|cwv|canonical|redirect|sitemap/i,
  semantic: /semantic|entity|intent|schema|cluster|content depth|topic/i,
  answerability: /answer|snippet|ownership|geo|aeo|aio|serp/i,
});

/**
 * Score and rank all insights + AI recommendations into a unified priority list.
 * Uses unified scoring formula: priority_score = (estimated_additional_clicks × 0.4) + (ease_score × 0.35) + (confidence_score × 0.25)
 * Priority labels assigned by score percentiles: Top 10% Critical, Next 20% High, Next 30% Medium, Bottom 40% Low
 *
 * @param {Array} insights - Computed insights from insight engine
 * @param {Array} aiRecs - AI recommendations from LLM
 * @param {Map} recStatusMap - Status lookup (completed, acted, generated, etc.)
 * @returns {Array} Ranked priorities with { rank, type, id, title, why, severity, score, ... }
 */
export function rankPriorities(
  insights,
  aiRecs,
  recStatusMap,
  siteMetrics = {},
  outcomeScores = {},
  modeContextInput = null
) {
  const modeContext = _resolveModeContext(modeContextInput);
  const modeProfile = getModeProfile(modeContext.mode);
  const scored = [];

  // Site-level ceiling for impact projections — prevents "+50 clicks" on a 0-click site
  const totalImpressions = siteMetrics.totalImpressions || 0;
  const totalClicks = siteMetrics.totalClicks || 0;
  const impactCeiling = Math.max(10, totalImpressions * 0.3, totalClicks * 3);

  // Score computed insights
  for (const insight of insights) {
    const status = recStatusMap.get(insight.id)?.status || 'generated';
    // Skip completed/dismissed insights (they appear separately in progress UI)
    if (
      status === 'completed' ||
      status === 'verified' ||
      status === 'dismissed' ||
      status === 'expired'
    ) {
      continue;
    }

    // Extract components for unified scoring
    const rawClicks = extractEstimatedClicks(insight);
    const estimatedClicks = Math.min(rawClicks, impactCeiling); // Clamp to plausible ceiling
    const easeScore = calculateEaseScore(insight);
    const confidenceScore = calculateConfidenceScore(insight, status);
    const effort = estimateInsightEffort(insight);
    const capabilityScores = _resolveCapabilityScores(
      insight,
      estimatedClicks,
      easeScore,
      confidenceScore
    );
    const modeWeightedCapabilityScore = _weightedCapabilityScore(capabilityScores, modeProfile);
    const modeGates = _computeModeGates({
      confidenceScore,
      effort,
      reversibility: insight.reversibility,
      modeProfile,
    });
    const legacyScore = estimatedClicks * 0.4 + easeScore * 0.35 + confidenceScore * 0.25;
    const capabilityMultiplier = 0.75 + (modeWeightedCapabilityScore / 100) * 0.5;

    // Outcome-feedback multiplier: categories with a good track record rank higher
    const outcomeMultiplier = _outcomeMultiplier(
      insight.category || insight.insightType,
      outcomeScores
    );

    // Unified priority score formula with mode-aware capability modifier
    const score = legacyScore * capabilityMultiplier * modeGates.multiplier * outcomeMultiplier;

    scored.push({
      type: 'insight',
      id: insight.id,
      title: (insight.title && insight.title.trim()) || `SEO Insight: ${insight.id}`,
      why: insight.why,
      severity: insight.severity, // Will be reassigned based on score percentiles
      score,
      legacyScore,
      estimatedImpact: estimatedClicks,
      effort,
      // Prefer computed effortTime from insight-constants over re-estimated
      effortTime: insight.effortTime || estimateEffortTime(insight),
      pageCount: insight.pageDetails?.length || 0,
      pageDetails: insight.pageDetails || [],
      status,
      actions: insight.actions || [],
      evidence: insight.evidence,
      confidence: insight.confidence || null,
      // Forward computed confidence fields for badge rendering
      confidenceScore: insight.confidenceScore ?? null,
      confidenceLabel: insight.confidenceLabel || null,
      // Forward definition-of-done and outcome preview
      whatDoneLooksLike: insight.whatDoneLooksLike || null,
      projectedOutcome: insight.projectedOutcome || null,
      requiresConfirmation: insight.requiresConfirmation ?? false,
      totalProjectedClicks: insight.totalProjectedClicks ?? 0,
      reversibility: insight.reversibility || null,
      category: insight.category || null,
      capabilityScores,
      modeWeightedCapabilityScore: Math.round(modeWeightedCapabilityScore),
      operatingMode: modeContext.mode,
      modeRationale: modeContext.rationale,
      modeGate: modeGates.gate,
      dataSource: 'computed',
    });
  }

  // Score AI recommendations (defensive check for null/undefined)
  if (Array.isArray(aiRecs)) {
    for (const rec of aiRecs) {
      const status = recStatusMap.get(rec.id)?.status || 'generated';
      // Skip completed/dismissed
      if (
        status === 'completed' ||
        status === 'verified' ||
        status === 'dismissed' ||
        status === 'expired'
      ) {
        continue;
      }

      // Extract components for unified scoring
      const rawClicks = extractEstimatedClicks(rec);
      const estimatedClicks = Math.min(rawClicks, impactCeiling); // Clamp to plausible ceiling
      const easeScore = calculateEaseScore(rec);
      const confidenceScore = calculateConfidenceScore(rec, status);
      const effort = rec.complexity || 'medium';
      const capabilityScores = _resolveCapabilityScores(
        rec,
        estimatedClicks,
        easeScore,
        confidenceScore
      );
      const modeWeightedCapabilityScore = _weightedCapabilityScore(capabilityScores, modeProfile);
      const modeGates = _computeModeGates({
        confidenceScore,
        effort,
        reversibility: rec.reversibility,
        modeProfile,
      });
      const legacyScore = estimatedClicks * 0.4 + easeScore * 0.35 + confidenceScore * 0.25;
      const capabilityMultiplier = 0.75 + (modeWeightedCapabilityScore / 100) * 0.5;

      // Outcome-feedback multiplier
      const outcomeMultiplier = _outcomeMultiplier(rec.category, outcomeScores);

      // Unified priority score formula with mode-aware capability modifier
      const score = legacyScore * capabilityMultiplier * modeGates.multiplier * outcomeMultiplier;

      const derivedActions = _deriveRecommendationActions(rec);
      const affectedPages = Array.isArray(rec.affectedPages)
        ? rec.affectedPages
        : Array.isArray(rec.context?.affectedPages)
          ? rec.context.affectedPages
          : [];
      const fallbackPage = rec.page || rec.url || rec.context?.page || rec.context?.url || null;
      const pageUrls = affectedPages.length > 0 ? affectedPages : fallbackPage ? [fallbackPage] : [];
      const expectedOutcome = _deriveExpectedOutcome(rec);

      scored.push({
        type: 'ai',
        id: rec.id,
        title: (rec.title && rec.title.trim()) || `AI Recommendation: ${rec.id}`,
        why: rec.explanation || rec.rationale,
        severity: rec.priority, // Will be reassigned based on score percentiles
        score,
        legacyScore,
        estimatedImpact: estimatedClicks,
        effort,
        effortTime:
          rec.timeToImplement ||
          (rec.complexity === 'low'
            ? '15-30 min'
            : rec.complexity === 'high'
              ? '1-2 hours'
              : '30-60 min'),
        pageCount: pageUrls.length,
        pageDetails: pageUrls.map((url) => ({
          url,
          path: String(url || '').replace(/^https?:\/\/[^/]+/, '') || '/',
          whatToDo: derivedActions,
          problem: rec.title,
        })),
        status,
        actions: derivedActions,
        evidence:
          rec.evidence ||
          rec.rationaleEvidence ||
          (rec.currentMetrics ? JSON.stringify(rec.currentMetrics) : ''),
        // Preserve AI-specific metadata
        keywordIntent: rec.keywordIntent || null,
        category: rec.category || null,
        businessValueScore: rec.businessValueScore || null,
        expectedOutcome,
        implementationSteps: rec.implementation_steps || null,
        projectedImpact: rec.projectedImpact || null,
        affectedKeywords: rec.affectedKeywords || [],
        confidence: rec.projectedImpact?.confidence
          ? Math.round(rec.projectedImpact.confidence * 100) + '%'
          : null,
        reversibility: rec.reversibility || null,
        capabilityScores,
        modeWeightedCapabilityScore: Math.round(modeWeightedCapabilityScore),
        operatingMode: modeContext.mode,
        modeRationale: modeContext.rationale,
        modeGate: modeGates.gate,
        dataSource: rec.dataSource || 'ai-engine',
      });
    }
  } // End of Array.isArray(aiRecs) check

  // Sort by score descending
  scored.sort((a, b) => b.score - a.score);

  // Assign priority labels based on score percentiles
  assignPriorityLabelsByPercentiles(scored);

  // Assign ranks
  return scored.map((item, i) => ({ ...item, rank: i + 1 }));
}

function _resolveModeContext(modeContextInput) {
  const explicitMode = normalizeOperatingMode(
    modeContextInput?.mode || modeContextInput?.operatingMode
  );
  const fallbackMode =
    normalizeOperatingMode(modeContextInput?.fallbackMode) || DEFAULT_OPERATING_MODE;
  const resolved = resolveOperatingModeContext({
    explicitMode,
    appState: modeContextInput?.appState || null,
    fallbackMode,
  });

  return {
    ...resolved,
    source: modeContextInput?.source || resolved.source,
    rationale: modeContextInput?.rationale || resolved.rationale,
  };
}

function _resolveCapabilityScores(item, estimatedClicks, easeScore, confidenceScore) {
  const base = {
    technicalReliability: 35,
    semanticClarity: 35,
    answerability: 35,
    trustEvidence: 35,
    opportunityEconomics: 35,
  };

  const provided = item.capabilityScores;
  if (provided && typeof provided === 'object') {
    for (const key of MODE_CAPABILITY_KEYS) {
      if (typeof provided[key] === 'number') {
        base[key] = _clamp(provided[key], 0, 100);
      }
    }
  }

  const inferred = _inferCapabilityDomain(item);
  if (inferred === 'technical') {
    base.technicalReliability += 35;
    base.trustEvidence += 8;
  } else if (inferred === 'semantic') {
    base.semanticClarity += 35;
    base.answerability += 8;
  } else if (inferred === 'answerability') {
    base.answerability += 35;
    base.semanticClarity += 8;
  }

  // Opportunity economics blends impact size with implementation ease.
  base.opportunityEconomics = _clamp(
    (Math.min(estimatedClicks, 120) / 120) * 70 + easeScore * 3 + confidenceScore * 1.5,
    0,
    100
  );

  // Trust evidence combines computed confidence with concrete evidence presence.
  base.trustEvidence = _clamp(
    base.trustEvidence + confidenceScore * 3 + (item.evidence ? 8 : 0),
    0,
    100
  );

  for (const key of MODE_CAPABILITY_KEYS) {
    base[key] = _clamp(base[key], 0, 100);
  }

  return base;
}

function _inferCapabilityDomain(item) {
  const text = [
    item?.category,
    item?.insightType,
    item?.title,
    item?.why,
    item?.rationale,
    item?.explanation,
  ]
    .filter(Boolean)
    .join(' ');

  if (!text) {
    return 'mixed';
  }
  if (DOMAIN_HINTS.technical.test(text)) {
    return 'technical';
  }
  if (DOMAIN_HINTS.answerability.test(text)) {
    return 'answerability';
  }
  if (DOMAIN_HINTS.semantic.test(text)) {
    return 'semantic';
  }
  return 'mixed';
}

function _weightedCapabilityScore(capabilityScores, modeProfile) {
  const weights = modeProfile?.modeWeights || {};
  let weighted = 0;
  for (const key of MODE_CAPABILITY_KEYS) {
    weighted += (capabilityScores[key] || 0) * (weights[key] || 0);
  }
  return _clamp(weighted, 0, 100);
}

function _computeModeGates({ confidenceScore, effort, reversibility, modeProfile }) {
  const confidencePct = _clamp(confidenceScore * 10, 0, 100);
  const effortRank = EFFORT_RANK[effort] || EFFORT_RANK.medium;
  const maxEffortRank = EFFORT_RANK[modeProfile.maxEffort] || EFFORT_RANK.high;
  const reversibilityRank = _riskRank(reversibility);
  const maxRiskRank = RISK_RANK[modeProfile.maxReversibilityRisk] || RISK_RANK.high;

  const gate = {
    confidencePass: confidencePct >= modeProfile.minConfidence,
    effortPass: effortRank <= maxEffortRank,
    reversibilityPass: reversibilityRank <= maxRiskRank,
  };

  let multiplier = 1;
  if (!gate.confidencePass) {
    multiplier *= 0.82;
  }
  if (!gate.effortPass) {
    multiplier *= 0.86;
  }
  if (!gate.reversibilityPass) {
    multiplier *= 0.9;
  }

  return { gate, multiplier };
}

function _riskRank(reversibility) {
  const text = String(reversibility || '').toLowerCase();
  if (text.includes('high')) {
    return RISK_RANK.high;
  }
  if (text.includes('medium') || text.includes('moderate')) {
    return RISK_RANK.medium;
  }
  if (text.includes('low')) {
    return RISK_RANK.low;
  }
  return RISK_RANK.medium;
}

function _clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * Estimate impact of an insight in clicks.
 * Tries to extract from page details, otherwise estimates from severity + page count.
 *
 * @param {Object} insight - Insight object
 * @returns {Number} Impact score 0-4
 */
export function estimateInsightImpact(insight) {
  // Try to extract projected clicks from page details
  const totalProjected = (insight.pageDetails || []).reduce(
    (s, pd) => s + (pd.projectedClicks || 0),
    0
  );
  if (totalProjected > 0) {
    return Math.min(4, totalProjected / 100);
  }

  // Estimate from severity + page count
  const s = { critical: 3.5, high: 3, medium: 2, low: 1 }[insight.severity] || 2;
  const pages = insight.pageDetails?.length || 1;
  return Math.min(4, s + (pages > 5 ? 0.5 : 0));
}

/**
 * Estimate effort level (low/medium/high) based on page count.
 *
 * @param {Object} insight - Insight object
 * @returns {String} 'low', 'medium', or 'high'
 */
export function estimateInsightEffort(insight) {
  const details = insight.pageDetails || [];
  if (details.length === 0) {
    return 'low';
  }
  const firstEffort = details[0]?.effort;
  if (firstEffort) {
    return firstEffort;
  }
  if (details.length <= 3) {
    return 'low';
  }
  if (details.length <= 8) {
    return 'medium';
  }
  return 'high';
}

/**
 * Estimate human effort time from page count.
 * Multiplies per-page time by number of pages.
 *
 * @param {Object} insight - Insight object
 * @returns {String} Human-readable time estimate (e.g., "~2 hrs")
 */
export function estimateEffortTime(insight) {
  const details = insight.pageDetails || [];
  if (details.length === 0) {
    return '~15 min';
  }
  const firstTime = details[0]?.effortTime;
  if (!firstTime) {
    return '~15 min per page';
  }
  const perPage = parseInt(firstTime) || 15;
  const totalMin = perPage * details.length;
  if (totalMin <= 60) {
    return `~${totalMin} min`;
  }
  const hours = Math.round((totalMin / 60) * 10) / 10;
  return `~${hours} hrs`;
}

function _deriveRecommendationActions(rec) {
  if (Array.isArray(rec.implementation_steps) && rec.implementation_steps.length > 0) {
    return rec.implementation_steps
      .map((step) => String(step || '').trim())
      .filter(Boolean)
      .slice(0, 6);
  }

  if (Array.isArray(rec.steps) && rec.steps.length > 0) {
    return rec.steps
      .map((step) => String(step || '').trim())
      .filter(Boolean)
      .slice(0, 6);
  }

  if (Array.isArray(rec.recommendations) && rec.recommendations.length > 0) {
    const subActions = rec.recommendations
      .map((item) => {
        if (typeof item === 'string') {
          return item;
        }
        return item?.action || item?.title || '';
      })
      .map((text) => String(text || '').trim())
      .filter(Boolean);
    if (subActions.length > 0) {
      return subActions.slice(0, 6);
    }
  }

  const singles = [rec.specificChange, rec.recommendedAction, rec.suggestedChange]
    .map((text) => String(text || '').trim())
    .filter(Boolean);
  if (singles.length > 0) {
    return singles.slice(0, 6);
  }

  const explanation = String(rec.explanation || rec.rationale || '').trim();
  if (!explanation) {
    return [];
  }

  const parsed = explanation
    .split(/\n+|[.;]\s+/)
    .map((sentence) => sentence.replace(/^[-*\d.)\s]+/, '').trim())
    .filter((sentence) => sentence.length >= 12);

  if (parsed.length > 0) {
    return parsed.slice(0, 3);
  }

  return [explanation.length > 200 ? `${explanation.slice(0, 197)}...` : explanation];
}

function _deriveExpectedOutcome(rec) {
  return (
    rec.expected_outcome ||
    rec.expectedOutcome ||
    rec.projectedOutcome ||
    rec.projectedImpact?.summary ||
    null
  );
}

/**
 * Extract estimated additional clicks from insight or AI recommendation.
 * For AI recs: uses projectedImpact.estimatedClickIncrease
 * For insights: uses projectedClicks from pageDetails or estimates from impact
 *
 * @param {Object} item - Insight or AI recommendation object
 * @returns {Number} Estimated additional clicks
 */
function extractEstimatedClicks(item) {
  // For AI recommendations
  if (item.projectedImpact?.estimatedClickIncrease) {
    return item.projectedImpact.estimatedClickIncrease;
  }

  // For insights, try to extract from page details
  if (item.pageDetails?.length > 0) {
    const totalProjected = item.pageDetails.reduce((sum, pd) => sum + (pd.projectedClicks || 0), 0);
    if (totalProjected > 0) {
      // Boost by severity to maintain ranking expectations
      const severityMultiplier =
        { critical: 2.0, high: 1.5, medium: 1.0, low: 0.5 }[item.severity] || 1.0;
      return totalProjected * severityMultiplier;
    }
  }

  // Fallback: estimate from severity/impact
  const severityMultiplier =
    { critical: 50, high: 30, medium: 15, low: 5 }[item.severity || item.priority] || 10;
  return severityMultiplier;
}

/**
 * Calculate ease score (inverse of effort/time).
 * Higher score = easier to implement.
 * Scale: low effort = 10, medium = 5, high = 1
 *
 * @param {Object} item - Insight or AI recommendation object
 * @returns {Number} Ease score (1-10)
 */
function calculateEaseScore(item) {
  const effort = item.effort || item.complexity || 'medium';
  const effortScores = { low: 10, medium: 5, high: 1 };
  return effortScores[effort] || 5;
}

/**
 * Calculate confidence score based on data quality and status.
 * Higher score = more confident in the recommendation.
 * Prefers computed confidenceScore from insight-constants when available.
 *
 * @param {Object} item - Insight or AI recommendation object
 * @param {String} status - Current status (generated, acted, etc.)
 * @returns {Number} Confidence score (0-10)
 */
function calculateConfidenceScore(item, status) {
  // If computed confidence score exists (from insight-constants.mjs), map it to 0-10 scale
  if (typeof item.confidenceScore === 'number' && item.confidenceScore > 0) {
    let mapped = item.confidenceScore / 10; // 15-95 → 1.5-9.5
    // Apply status multiplier
    const statusMultipliers = { generated: 1.0, acted: 0.8, completed: 0.6 };
    mapped *= statusMultipliers[status] || 1.0;
    return Math.min(10, Math.max(0, mapped));
  }

  let confidence = 5; // Base confidence

  // Status-based confidence
  const statusMultipliers = { generated: 1.0, acted: 0.8, completed: 0.6 };
  confidence *= statusMultipliers[status] || 1.0;

  // AI recommendations with projected impact get higher confidence
  if (item.projectedImpact?.confidence) {
    confidence = Math.max(confidence, item.projectedImpact.confidence * 10);
  }

  // Business value score boosts confidence
  if (item.businessValueScore) {
    confidence += item.businessValueScore * 0.5;
  }

  // Data-driven insights get higher confidence
  if (item.evidence || item.pageDetails?.length > 0) {
    confidence += 2;
  }

  return Math.min(10, Math.max(0, confidence));
}

/**
 * Assign priority labels based on score percentiles.
 * Top 10%: Critical, Next 20%: High, Next 30%: Medium, Bottom 40%: Low
 *
 * @param {Array} scoredItems - Array of scored priority items, sorted by score descending
 */
function assignPriorityLabelsByPercentiles(scoredItems) {
  if (scoredItems.length === 0) {
    return;
  }

  const total = scoredItems.length;
  const criticalCount = Math.ceil(total * 0.1); // Top 10%
  const highCount = Math.ceil(total * 0.2); // Next 20%
  const mediumCount = Math.ceil(total * 0.3); // Next 30%
  // Bottom 40% = low

  for (let i = 0; i < scoredItems.length; i++) {
    let newSeverity;
    if (i < criticalCount) {
      newSeverity = 'critical';
    } else if (i < criticalCount + highCount) {
      newSeverity = 'high';
    } else if (i < criticalCount + highCount + mediumCount) {
      newSeverity = 'medium';
    } else {
      newSeverity = 'low';
    }

    scoredItems[i].severity = newSeverity;
  }
}

/**
 * Compute a score multiplier based on historical outcome data for a category.
 * Categories with positive outcomes get a boost (up to 1.3x).
 * Categories with mostly negative outcomes get a penalty (down to 0.7x).
 * Categories with no data default to 1.0x.
 *
 * @param {string} category - Action category
 * @param {Object} outcomeScores - Map of category → { averageSuccessRate, totalEvaluations }
 * @returns {number} Multiplier (0.7–1.3)
 */
function _outcomeMultiplier(category, outcomeScores) {
  if (!category || !outcomeScores) {
    return 1.0;
  }
  const score = outcomeScores[category];
  if (!score || score.totalEvaluations < 3) {
    return 1.0;
  } // Need ≥3 data points to trust
  // successRate 0→0 (0.7x), 0.5→1.0x, 1.0→1.3x
  return 0.7 + score.averageSuccessRate * 0.6;
}

// Export helper functions for testing
export {
  extractEstimatedClicks,
  calculateEaseScore,
  calculateConfidenceScore,
  assignPriorityLabelsByPercentiles,
  _outcomeMultiplier,
};
