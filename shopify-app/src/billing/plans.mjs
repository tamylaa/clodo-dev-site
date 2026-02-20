/**
 * Billing plan definitions and feature gating.
 *
 * Three tiers:
 *   Starter ($29/mo) — SEO health score, basic opportunities, product scores
 *   Growth  ($79/mo) — + improvement records, pattern detection, AI recommendations
 *   Pro    ($149/mo) — + predictive templates, anomaly alerts, unlimited extractions
 *
 * All plans include a 14-day free trial.
 *
 * IMPORTANT: Only features that are IMPLEMENTED belong here.
 *   Removed: weeklyEmail (not yet built), customScoring (not built),
 *            prioritySupport (not built), advancedExport (not built).
 *   These can be re-added as features are actually implemented.
 */

export const PLANS = {
  starter: {
    id: 'starter',
    name: 'Starter',
    price: 29.0,
    trialDays: 14,
    features: {
      healthScore: true,
      basicOpportunities: true,
      productSeoScores: true,
      changeLog: true,
      // Growth+ only
      improvementRecords: false,
      patternDetection: false,
      aiRecommendations: false,
      // Pro only
      anomalyAlerts: false,
      predictiveTemplates: false,
    },
    limits: {
      productsTracked: 100,
      apiRequestsPerMin: 30,
      extractionsPerDay: 1,
    },
  },

  growth: {
    id: 'growth',
    name: 'Growth',
    price: 79.0,
    trialDays: 14,
    features: {
      healthScore: true,
      basicOpportunities: true,
      productSeoScores: true,
      changeLog: true,
      improvementRecords: true,
      patternDetection: true,
      aiRecommendations: true,
      // Pro only
      anomalyAlerts: false,
      predictiveTemplates: false,
    },
    limits: {
      productsTracked: 1000,
      apiRequestsPerMin: 60,
      extractionsPerDay: 3,
    },
  },

  pro: {
    id: 'pro',
    name: 'Pro',
    price: 149.0,
    trialDays: 14,
    features: {
      healthScore: true,
      basicOpportunities: true,
      productSeoScores: true,
      changeLog: true,
      improvementRecords: true,
      patternDetection: true,
      aiRecommendations: true,
      anomalyAlerts: true,
      predictiveTemplates: true,
    },
    limits: {
      productsTracked: 10000,
      apiRequestsPerMin: 120,
      extractionsPerDay: 10,
    },
  },
};

/** Default plan for new installs (during trial). */
export const DEFAULT_PLAN = 'starter';

/** All valid plan IDs. */
export const PLAN_IDS = Object.keys(PLANS);

/**
 * Get plan definition by ID.
 * @param {string} planId
 * @returns {object|null}
 */
export function getPlan(planId) {
  return PLANS[planId] || null;
}

/**
 * Check if a specific feature is enabled for a plan.
 * @param {string} planId
 * @param {string} featureName
 * @returns {boolean}
 */
export function hasFeature(planId, featureName) {
  const plan = PLANS[planId];
  if (!plan) return false;
  return plan.features[featureName] === true;
}

/**
 * Get the limit value for a plan.
 * @param {string} planId
 * @param {string} limitName
 * @returns {number}
 */
export function getLimit(planId, limitName) {
  const plan = PLANS[planId];
  if (!plan) return 0;
  return plan.limits[limitName] || 0;
}

/**
 * Map feature names to the minimum plan required.
 * Used in UI to show upgrade prompts.
 */
export const FEATURE_MINIMUM_PLAN = {
  healthScore: 'starter',
  basicOpportunities: 'starter',
  productSeoScores: 'starter',
  changeLog: 'starter',
  improvementRecords: 'growth',
  patternDetection: 'growth',
  aiRecommendations: 'growth',
  anomalyAlerts: 'pro',
  predictiveTemplates: 'pro',
};

/**
 * Return upgrade path for a shop that needs a feature.
 */
export function getRequiredPlanForFeature(featureName) {
  return FEATURE_MINIMUM_PLAN[featureName] || 'pro';
}
