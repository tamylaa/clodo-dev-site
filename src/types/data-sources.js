/**
 * Type definitions for data source APIs
 * @module types/data-sources
 */

/**
 * @typedef {Object} GoogleSearchConsoleQuery
 * @property {string} query
 * @property {number} clicks
 * @property {number} impressions
 * @property {number} ctr
 * @property {number} position
 */

/**
 * @typedef {Object} GoogleSearchConsolePage
 * @property {string} page
 * @property {number} clicks
 * @property {number} impressions
 * @property {number} ctr
 * @property {number} position
 */

/**
 * @typedef {Object} GoogleSearchConsoleData
 * @property {string} timestamp
 * @property {string} date
 * @property {GoogleSearchConsoleQuery[]} queries
 * @property {GoogleSearchConsolePage[]} pages
 */

/**
 * @typedef {Object} BingQuery
 * @property {string} query
 * @property {number} clicks
 * @property {number} impressions
 * @property {number} ctr
 */

/**
 * @typedef {Object} BingPage
 * @property {string} page
 * @property {number} clicks
 * @property {number} impressions
 * @property {number} ctr
 */

/**
 * @typedef {Object} BingTraffic
 * @property {number} organic
 * @property {number} referral
 * @property {number} direct
 */

/**
 * @typedef {Object} BingWebmasterData
 * @property {string} timestamp
 * @property {string} date
 * @property {BingQuery[]} queries
 * @property {BingPage[]} pages
 * @property {BingTraffic} traffic
 */

/**
 * @typedef {Object} CloudflareTraffic
 * @property {number} pageViews
 * @property {number} visitors
 * @property {number} requests
 * @property {number} dataTransferred
 * @property {number} bounceRate
 * @property {number} avgSessionDuration
 */

/**
 * @typedef {Object} CloudflarePage
 * @property {string} path
 * @property {number} pageViews
 * @property {number} visitors
 * @property {number} bounceRate
 */

/**
 * @typedef {Object} CloudflareCountry
 * @property {string} country
 * @property {number} visitors
 * @property {number} pageViews
 */

/**
 * @typedef {Object} CloudflareReferrer
 * @property {string} referrer
 * @property {number} visitors
 * @property {number} pageViews
 */

/**
 * @typedef {Object} CloudflareContentType
 * @property {string} type
 * @property {number} requests
 * @property {number} bytes
 * @property {string} cacheStatus
 */

/**
 * @typedef {Object} CloudflareCacheStats
 * @property {number} cachedBytes
 * @property {number} uncachedBytes
 * @property {number} cacheHitRate
 */

/**
 * @typedef {Object} CloudflareAnalyticsData
 * @property {string} timestamp
 * @property {{start: string, end: string}} period
 * @property {CloudflareTraffic} traffic
 * @property {CloudflarePage[]} topPages
 * @property {CloudflareCountry[]} topCountries
 * @property {CloudflareReferrer[]} referrers
 * @property {CloudflareContentType[]} contentTypes
 * @property {CloudflareCacheStats} cacheStats
 */

export {};
