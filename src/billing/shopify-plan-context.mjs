/**
 * Shopify Plan Context — Extracts and validates subscription context
 * from inbound service-binding requests originating from the Shopify app.
 *
 * Uses shared contracts for plan IDs, header names, and resource limits
 * to ensure consistency with the Shopify worker.
 *
 * This module provides:
 *   1. extractShopifyPlanContext(request) — parse headers into a context object
 *   2. SHOPIFY_PLAN_LIMITS — re-exported from shared contracts
 *   3. getShopifyPlanLimit(planId, limitName) — get a specific limit value
 *
 * These are ONLY used for service-binding calls from the Shopify app.
 * Direct browser users continue to use the existing tier-gate.mjs system.
 *
 * @module workers/shopify-plan-context
 */

import {
  SHOPIFY_PLAN_ID_SET,
  SHOPIFY_RESOURCE_LIMITS,
  SB_HEADERS,
} from '../../shared/contracts.mjs';

/**
 * Re-export for backward compatibility — consumers importing
 * SHOPIFY_PLAN_LIMITS from this module continue to work.
 */
export const SHOPIFY_PLAN_LIMITS = SHOPIFY_RESOURCE_LIMITS;

/**
 * Extract Shopify plan context from a service-binding request.
 *
 * Returns null if no valid plan context is present (i.e., the request is
 * not from the Shopify app service binding).
 *
 * @param {Request} request
 * @returns {{ planId: string, shop: string|null, limits: object } | null}
 */
export function extractShopifyPlanContext(request) {
  const planId = request.headers.get(SB_HEADERS.SHOP_PLAN);
  if (!planId || !SHOPIFY_PLAN_ID_SET.has(planId)) {
    return null;
  }

  const shop = request.headers.get(SB_HEADERS.SHOP_DOMAIN) || null;
  const limits = SHOPIFY_PLAN_LIMITS[planId] || SHOPIFY_PLAN_LIMITS.starter;

  return { planId, shop, limits };
}

/**
 * Get a specific limit value for a Shopify plan.
 *
 * @param {string} planId - 'starter' | 'growth' | 'pro'
 * @param {string} limitName - key from SHOPIFY_PLAN_LIMITS
 * @returns {number|string}
 */
export function getShopifyPlanLimit(planId, limitName) {
  const limits = SHOPIFY_PLAN_LIMITS[planId] || SHOPIFY_PLAN_LIMITS.starter;
  return limits[limitName];
}
