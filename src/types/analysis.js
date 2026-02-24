/**
 * Type definitions for consolidated data and analysis
 * @module types/analysis
 *
 * NOTE: The canonical shape definitions for ConsolidatedSummary,
 * ConsolidatedMetadata, and ConsolidatedData now live in
 * `src/contracts/analytics-data.mjs`. The typedefs below are kept
 * for backward-compatibility with JSDoc `@param` annotations in
 * notification modules. Prefer importing from `src/contracts/` for
 * new code.
 *
 * @see module:contracts/analytics-data
 */

/**
 * @deprecated Use the canonical definition in src/contracts/analytics-data.mjs
 * @typedef {Object} ConsolidatedSummary
 * @property {string[]} topPerformingPages
 * @property {string[]} lowPerformingPages
 * @property {string[]} topQueries
 * @property {'increasing' | 'decreasing' | 'stable'} trafficTrend
 * @property {number} avgCTR
 * @property {number} avgPosition
 * @property {number} totalClicks
 * @property {number} totalImpressions
 * @property {Array} strikingDistance
 * @property {Array} highImpLowCtr
 * @property {number} cfVisitors
 */

/**
 * @deprecated Use the canonical definition in src/contracts/analytics-data.mjs
 * @typedef {Object} ConsolidatedMetadata
 * @property {string} extractedAt
 * @property {number} dataAgeInHours
 * @property {number} sourceCount
 * @property {{gscQueries: number, gscPages: number}} dimensions
 */

/**
 * @deprecated Use the canonical definition in src/contracts/analytics-data.mjs
 * @typedef {Object} ConsolidatedData
 * @property {string} timestamp
 * @property {{start: string, end: string}} period
 * @property {ConsolidatedSummary} summary
 * @property {import('./data-sources.js').GoogleSearchConsoleData | null} gsc
 * @property {import('./data-sources.js').BingWebmasterData | null} bing
 * @property {import('./data-sources.js').CloudflareAnalyticsData | null} cloudflare
 * @property {ConsolidatedMetadata} metadata
 */

/**
 * @typedef {Object} RecommendationAction
 * @property {string} action
 * @property {string} rationale
 * @property {string} expectedImpact
 * @property {'low' | 'medium' | 'high'} complexity
 */

/**
 * @typedef {Object} RecommendationExample
 * @property {string} title
 * @property {string} description
 * @property {string} implementation
 */

/**
 * @typedef {Object} RecommendationContext
 * @property {string[]} [affectedPages]
 * @property {string[]} [affectedQueries]
 * @property {Record<string, number>} [currentMetrics]
 */

/**
 * @typedef {Object} AIRecommendation
 * @property {'content' | 'seo' | 'technical' | 'visual' | 'performance' | 'ux' | 'messaging'} type
 * @property {'critical' | 'high' | 'medium' | 'low'} priority
 * @property {string} title
 * @property {string} description
 * @property {RecommendationContext} context
 * @property {RecommendationAction[]} recommendations
 * @property {RecommendationExample[]} [examples]
 */

/**
 * @typedef {Object} AIInsights
 * @property {string[]} topOpportunities
 * @property {string[]} riskAreas
 * @property {string[]} successMetrics
 */

/**
 * @typedef {Object} AIAnalysisTokens
 * @property {number} input
 * @property {number} output
 */

/**
 * @typedef {Object} AIAnalysisMetadata
 * @property {number} analysisTimeMs
 * @property {AIAnalysisTokens} [tokensUsed]
 */

/**
 * @typedef {Object} AIAnalysisResult
 * @property {string} timestamp
 * @property {string} version
 * @property {string} model
 * @property {string} consolidatedDataId
 * @property {AIRecommendation[]} recommendations
 * @property {AIInsights} insights
 * @property {AIAnalysisMetadata} metadata
 */

/**
 * @typedef {Object} DashboardData
 * @property {string} timestamp
 * @property {ConsolidatedData} consolidated
 * @property {AIAnalysisResult} analysis
 */

export {};
