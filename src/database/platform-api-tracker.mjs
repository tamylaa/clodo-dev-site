/**
 * Platform API Tracker — Tracks company-paid API calls made on behalf of users.
 *
 * When a user first connects, the platform uses its own API keys (Anthropic,
 * OpenAI, PageSpeed) to generate initial insights — making the cockpit
 * immediately useful. These calls are billed to the company, not the user.
 *
 * This module:
 *   1. Logs every platform API call to D1 for cost visibility
 *   2. Provides a budget gate to prevent runaway costs
 *   3. Reports usage summaries for the admin dashboard
 */

import { QUERIES } from './d1-schema.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'platform-api-tracker' });


// Daily budget caps per user (in USD) — prevents abuse on reconnect spam
const DAILY_BUDGET_PER_USER = 0.50;  // $0.50/user/day for platform calls

/**
 * Log a platform API call to D1.
 *
 * @param {D1Database} db
 * @param {string} userId      — User email
 * @param {string} apiType     — 'ai_enrichment' | 'pagespeed' | 'ai_welcome'
 * @param {string} provider    — 'anthropic' | 'openai' | 'pagespeed' | 'workers-ai'
 * @param {object} [details]
 * @param {number} [details.tokensUsed]       — Token count (for AI calls)
 * @param {number} [details.costEstimateUsd]  — Estimated cost in USD
 * @param {string} [details.context]          — 'first_connect' | 'background_refresh' | etc.
 */
export async function logPlatformApiUsage(db, userId, apiType, provider, details = {}) {
  const id = crypto.randomUUID();
  const now = Date.now();

  try {
    await db.prepare(QUERIES.insertPlatformApiUsage).bind(
      id,
      userId,
      apiType,
      provider,
      details.tokensUsed || 0,
      details.costEstimateUsd || 0,
      details.context || 'unknown',
      now
    ).run();
  } catch (err) {
    logger.warn('[PlatformAPI] Failed to log usage (non-fatal):', err.message);
  }
}

/**
 * Check if a user has exceeded their daily platform API budget.
 * Returns true if the user is within budget (safe to call API).
 *
 * @param {D1Database} db
 * @param {string} userId
 * @returns {Promise<boolean>} — true if within budget
 */
export async function isWithinPlatformBudget(db, userId) {
  try {
    const oneDayAgo = Date.now() - 86400000;
    const result = await db.prepare(`
      SELECT COALESCE(SUM(cost_estimate_usd), 0) as daily_cost
      FROM platform_api_usage
      WHERE user_id = ? AND created_at > ?
    `).bind(userId, oneDayAgo).first();

    return (result?.daily_cost || 0) < DAILY_BUDGET_PER_USER;
  } catch (err) {
    logger.warn('[PlatformAPI] Budget check failed, defaulting to allow:', err.message);
    return true; // fail open — better to overspend slightly than block a new user
  }
}

/**
 * Get platform API usage summary (for admin dashboard).
 *
 * @param {D1Database} db
 * @param {number} [sinceDaysAgo=30]
 * @returns {Promise<Array>}
 */
export async function getPlatformApiSummary(db, sinceDaysAgo = 30) {
  try {
    const since = Date.now() - (sinceDaysAgo * 86400000);
    const { results } = await db.prepare(QUERIES.getPlatformApiUsageSummary).bind(since).all();
    return results || [];
  } catch (err) {
    logger.warn('[PlatformAPI] Summary query failed:', err.message);
    return [];
  }
}
