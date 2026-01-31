/**
 * Type definitions for tasks and configuration
 * @module types/config
 */

/**
 * @typedef {Object} ExtractionTask
 * @property {string} id
 * @property {'gsc' | 'bing' | 'cloudflare' | 'all'} source
 * @property {'pending' | 'running' | 'completed' | 'failed'} status
 * @property {string} startTime
 * @property {string} [endTime]
 * @property {string} [error]
 */

/**
 * @typedef {Object} ExtractionConfig
 * @property {number} intervalMinutes
 * @property {{gsc: boolean, bing: boolean, cloudflare: boolean}} sources
 */

/**
 * @typedef {Object} AIConfig
 * @property {boolean} enabled
 * @property {'anthropic' | 'openai'} provider
 * @property {string} model
 */

/**
 * @typedef {Object} CachingConfig
 * @property {number} ttlSeconds
 * @property {number} maxAgeHours
 */

/**
 * @typedef {Object} RetentionConfig
 * @property {number} daysToKeep
 */

/**
 * @typedef {Object} AnalyticsConfig
 * @property {ExtractionConfig} extraction
 * @property {AIConfig} ai
 * @property {CachingConfig} caching
 * @property {RetentionConfig} retention
 */

export {};
