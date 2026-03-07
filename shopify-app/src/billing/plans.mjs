/**
 * Billing plan definitions and feature gating.
 *
 * Three tiers:
 *   Starter  ($9/mo) — SEO health score, basic opportunities, product scores, PageSpeed,
 *                       weekly email digest, share links
 *   Growth  ($24/mo) — + improvement records, pattern detection, AI recommendations,
 *                       content audit, AI chat, content rewrites, schema generation,
 *                       insight cards, AI visibility report
 *   Pro     ($49/mo) — + predictive templates, anomaly alerts, unlimited extractions,
 *                       impact measurement, recommendation lifecycle, metafield writes,
 *                       flow connector, theme extension, MCP server
 *
 * All plans include a 9-day free trial (no credit card required).
 * 9-day money-back guarantee on all paid subscriptions.
 */

export const PLANS = {
  starter: {
    id: 'starter',
    name: 'Starter',
    price: 9.0,
    trialDays: 9,
    features: {
      healthScore: true,
      basicOpportunities: true,
      productSeoScores: true,
      changeLog: true,
      pageSpeed: true,
      weeklyEmail: true,              // Weekly SEO digest
      shareLinks: true,               // PLG share links
      // Growth+ only
      improvementRecords: false,
      patternDetection: false,
      brokenLinkDetection: false,
      aiRecommendations: false,
      contentAudit: false,
      aiChat: false,
      contentRewrites: false,
      schemaGeneration: false,
      insightCards: false,
      aiVisibilityReport: false,
      // Pro only
      anomalyAlerts: false,
      predictiveTemplates: false,
      impactMeasurement: false,
      recommendationLifecycle: false,
      metafieldWrites: false,
      flowConnector: false,
      themeExtension: false,
      mcpServer: false,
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
    price: 24.0,
    trialDays: 9,
    features: {
      healthScore: true,
      basicOpportunities: true,
      productSeoScores: true,
      changeLog: true,
      pageSpeed: true,
      weeklyEmail: true,
      shareLinks: true,
      improvementRecords: true,
      patternDetection: true,
      brokenLinkDetection: true,
      aiRecommendations: true,
      contentAudit: true,
      aiChat: true,
      contentRewrites: true,
      schemaGeneration: true,
      insightCards: true,              // Branded insight card generation
      aiVisibilityReport: true,        // Store vs AI visibility audit
      // Pro only
      anomalyAlerts: false,
      predictiveTemplates: false,
      impactMeasurement: false,
      recommendationLifecycle: false,
      metafieldWrites: false,
      flowConnector: false,
      themeExtension: false,
      mcpServer: false,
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
    price: 49.0,
    trialDays: 9,
    features: {
      healthScore: true,
      basicOpportunities: true,
      productSeoScores: true,
      changeLog: true,
      pageSpeed: true,
      weeklyEmail: true,
      shareLinks: true,
      improvementRecords: true,
      patternDetection: true,
      brokenLinkDetection: true,
      aiRecommendations: true,
      contentAudit: true,
      aiChat: true,
      contentRewrites: true,
      schemaGeneration: true,
      insightCards: true,
      aiVisibilityReport: true,
      anomalyAlerts: true,
      predictiveTemplates: true,
      impactMeasurement: true,
      recommendationLifecycle: true,
      metafieldWrites: true,           // Write SEO meta to Shopify metafields
      flowConnector: true,             // Shopify Flow automation triggers
      themeExtension: true,            // Theme App Extension for JSON-LD
      mcpServer: true,                 // MCP protocol for AI tool integration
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
  weeklyEmail: 'starter',
  shareLinks: 'starter',
  improvementRecords: 'growth',
  patternDetection: 'growth',
  brokenLinkDetection: 'growth',
  aiRecommendations: 'growth',
  contentAudit: 'growth',
  aiChat: 'growth',
  contentRewrites: 'growth',
  schemaGeneration: 'growth',
  insightCards: 'growth',
  aiVisibilityReport: 'growth',
  anomalyAlerts: 'pro',
  predictiveTemplates: 'pro',
  impactMeasurement: 'pro',
  recommendationLifecycle: 'pro',
  metafieldWrites: 'pro',
  flowConnector: 'pro',
  themeExtension: 'pro',
  mcpServer: 'pro',
};

/**
 * Return upgrade path for a shop that needs a feature.
 */
export function getRequiredPlanForFeature(featureName) {
  return FEATURE_MINIMUM_PLAN[featureName] || 'pro';
}
