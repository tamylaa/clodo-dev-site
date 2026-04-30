/**
 * AEO Constants
 *
 * Centralized thresholds, endpoint paths, and policy gates for
 * answer-engine readiness evaluation and enforcement.
 */

export const AEO_DISCOVERY = Object.freeze({
  requestTimeoutMs: 2500,
  cacheTtlSeconds: 60 * 60,
  endpoints: Object.freeze({
    robots: '/robots.txt',
    sitemap: '/sitemap.xml',
    llms: '/llms.txt',
    llmsFull: '/llms-full.txt',
    llmsIndex: '/llms-index.json',
  }),
});

export const AEO_SCHEMA_PARITY = Object.freeze({
  minQuestionHeadingsForFaqExpectation: 2,
  maxAllowedInvalidSchemaPerPage: 0,
  placeholderPattern: /\[(write|describe|add|insert)/i,
});

export const AEO_FRESHNESS = Object.freeze({
  // Hard gate target: at least p90 of claim-bearing pages should be within this age.
  p90MaxAgeDays: 30,
  warningAgeDays: 14,
  staleAgeDays: 45,
  minPagesForGate: 5,
});

export const AEO_TELEMETRY = Object.freeze({
  citationQuestionPattern: /^(what|how|why|when|where|who|can|does|is|should|will)\b/i,
  mentionBrandTokenMinLength: 3,
});

export const AEO_READINESS = Object.freeze({
  scoreBounds: Object.freeze({
    min: 0,
    max: 5,
  }),
  confidenceCaps: Object.freeze({
    estimatedDimensionMaxScore: 3.5,
    notVerifiableDimensionMaxScore: 2.2,
    estimatedOverallMaxScore: 70,
    notVerifiableOverallMaxScore: 55,
  }),
  readinessThresholds: Object.freeze({
    readyMin: 75,
    partialMin: 45,
  }),
  findingThresholds: Object.freeze({
    includeMaxScore: 3.1,
    highSeverityMaxScore: 1.5,
    mediumSeverityMaxScore: 2.5,
    highImpactMaxScore: 2.5,
    lowEffortMaxScore: 2,
  }),
  criticalGateFindingIds: Object.freeze({
    schemaParity: 'AEO-998',
    freshnessP90: 'AEO-999',
  }),
});
