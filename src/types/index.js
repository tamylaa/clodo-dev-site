/**
 * Centralized type definitions for Visibility Analytics system
 * 
 * This module re-exports all type definitions organized into logical groups:
 * - Data sources (GSC, Bing, Cloudflare)
 * - Analysis and consolidated data
 * - Configuration and tasks
 * 
 * @module types
 */

export * from './data-sources.js';
export * from './analysis.js';
export * from './config.js';

/**
 * Complete type definition reference for external imports:
 * 
 * Data Sources:
 * - GoogleSearchConsoleData
 * - BingWebmasterData
 * - CloudflareAnalyticsData
 * 
 * Analysis:
 * - ConsolidatedData
 * - AIRecommendation
 * - AIAnalysisResult
 * - DashboardData
 * 
 * Configuration:
 * - AnalyticsConfig
 * - ExtractionTask
 */
