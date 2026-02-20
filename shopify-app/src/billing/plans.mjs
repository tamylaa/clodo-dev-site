/**
 * Billing plan definitions and feature gating.
 *
 * Three tiers:
 *   Starter ($29/mo) — SEO health score, basic opportunities, product scores, PageSpeed
 *   Growth  ($79/mo) — + improvement records, pattern detection, AI recommendations,
 *                       content audit, AI chat, content rewrites, schema generation
 *   Pro    ($149/mo) — + predictive templates, anomaly alerts, unlimited extractions,
 *                       impact measurement, recommendation lifecycle
 *
 * All plans include a 5-day free trial (no credit card required).
 * 5-day money-back guarantee on all paid subscriptions.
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
    trialDays: 5,
    features: {
      healthScore: true,
      basicOpportunities: true,
      productSeoScores: true,
      changeLog: true,
      pageSpeed: true,                // Tier 1: Core Web Vitals for all plans
      // Growth+ only
      improvementRecords: false,
      patternDetection: false,
      aiRecommendations: false,
      contentAudit: false,
      aiChat: false,
      contentRewrites: false,
      schemaGeneration: false,
      // Pro only
      anomalyAlerts: false,
      predictiveTemplates: false,
      impactMeasurement: false,
      recommendationLifecycle: false,
    },
    limits: {
      productsTracked: 100,
      apiRequestsPerMin: 30,
      extractionsPerDay: 1,
      pageSpeedTestsPerDay: 1,
    },
  },

  growth: {
    id: 'growth',
    name: 'Growth',
    price: 79.0,
    trialDays: 5,
    features: {
      healthScore: true,
      basicOpportunities: true,
      productSeoScores: true,
      changeLog: true,
      pageSpeed: true,
      improvementRecords: true,
      patternDetection: true,
      aiRecommendations: true,
      contentAudit: true,            // Tier 1: Deep page crawling
      aiChat: true,                  // Tier 1: Conversational AI
      contentRewrites: true,         // Tier 2: AI content rewrites
      schemaGeneration: true,        // Tier 2: JSON-LD schema generation
      // Pro only
      anomalyAlerts: false,
      predictiveTemplates: false,
      impactMeasurement: false,
      recommendationLifecycle: false,
    },
    limits: {
      productsTracked: 1000,
      apiRequestsPerMin: 60,
      extractionsPerDay: 3,
      pageSpeedTestsPerDay: 5,
    },
  },

  pro: {
    id: 'pro',
    name: 'Pro',
    price: 149.0,
    trialDays: 5,
    features: {
      healthScore: true,
      basicOpportunities: true,
      productSeoScores: true,
      changeLog: true,
      pageSpeed: true,
      improvementRecords: true,
      patternDetection: true,
      aiRecommendations: true,
      contentAudit: true,
      aiChat: true,
      contentRewrites: true,
      schemaGeneration: true,
      anomalyAlerts: true,
      predictiveTemplates: true,
      impactMeasurement: true,         // Tier 2: Before/after ROI proof
      recommendationLifecycle: true,   // Tier 2: Full task tracking
    },
    limits: {
      productsTracked: 10000,
      apiRequestsPerMin: 120,
      extractionsPerDay: 10,
      pageSpeedTestsPerDay: 20,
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
  pageSpeed: 'starter',
  improvementRecords: 'growth',
  patternDetection: 'growth',
  aiRecommendations: 'growth',
  contentAudit: 'growth',
  aiChat: 'growth',
  contentRewrites: 'growth',
  schemaGeneration: 'growth',
  anomalyAlerts: 'pro',
  predictiveTemplates: 'pro',
  impactMeasurement: 'pro',
  recommendationLifecycle: 'pro',
};

/**
 * Return upgrade path for a shop that needs a feature.
 */
export function getRequiredPlanForFeature(featureName) {
  return FEATURE_MINIMUM_PLAN[featureName] || 'pro';
}
