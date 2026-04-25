/**
 * Tier-Gate Middleware — General feature gating by subscription tier.
 *
 * Unlike ai-gate.mjs which only guards /api/ai/* routes and manages credits,
 * this middleware gates arbitrary features based on the user's current tier.
 *
 * Usage in routes:
 *   import { requireTier, requireFeature } from './tier-gate.mjs';
 *
 *   // Require at least Growth tier
 *   app.get('/api/my/export', requireTier('growth'), handler);
 *
 *   // Require a specific feature
 *   app.post('/api/my/team/invite', requireFeature('team'), handler);
 *
 * @module workers/tier-gate
 */

import { TIERS } from '../billing/pricing-engine.mjs';
import { checkSubscriptionStatus } from '../api/payment-handler.mjs';
import { getSessionUser } from '../workers/session.mjs';
import { apiPaymentRequired, apiForbidden } from '../utils/api-envelope.mjs';
import { extractShopifyPlanContext } from '../billing/shopify-plan-context.mjs';
import { isServiceBindingOrAdmin } from '../workers/middleware.mjs';

// ── Tier hierarchy (higher index = more powerful) ──────────────────────
const TIER_ORDER = ['free', 'starter', 'growth', 'pro'];

/**
 * Get the numeric rank of a tier (0=free, 3=pro).
 * @param {string} tier
 * @returns {number}
 */
function tierRank(tier) {
  const idx = TIER_ORDER.indexOf(tier);
  return idx >= 0 ? idx : 0;
}

/**
 * Check if a tier has access to a specific feature.
 * Uses the features array from TIERS[tier].limits.features.
 * 'all' means every feature is unlocked.
 *
 * @param {string} tier
 * @param {string} feature
 * @returns {boolean}
 */
function tierHasFeature(tier, feature) {
  const def = TIERS[tier];
  if (!def) {
    return false;
  }
  const features = def.limits?.features;
  if (features === 'all') {
    return true;
  }
  if (Array.isArray(features)) {
    return features.includes(feature);
  }
  return false;
}

/**
 * Check if a tier meets or exceeds a minimum required tier.
 * @param {string} userTier
 * @param {string} requiredTier
 * @returns {boolean}
 */
function meetsMinimumTier(userTier, requiredTier) {
  return tierRank(userTier) >= tierRank(requiredTier);
}

/**
 * Hono middleware factory: requires the user's subscription tier to be
 * at or above the specified minimum tier.
 *
 * Returns 401 if not authenticated, 402 if tier is too low.
 *
 * @param {string} minimumTier - e.g. 'starter', 'growth', 'pro'
 * @returns {Function} Hono middleware
 */
export function requireTier(minimumTier) {
  return async (c, next) => {
    // Shopify service-binding calls carry their own plan context
    if (isServiceBindingOrAdmin(c.req.raw, c.env)) {
      const planCtx = extractShopifyPlanContext(c.req.raw);
      if (planCtx) {
        const userTier = planCtx.planId;
        if (!meetsMinimumTier(userTier, minimumTier)) {
          const requiredName = TIERS[minimumTier]?.name || minimumTier;
          return apiPaymentRequired(
            `This feature requires a ${requiredName} plan or higher.`,
            '/my/billing',
            c.req.raw
          );
        }
        c.set('userTier', userTier);
        c.set('shopifyPlanContext', planCtx);
        await next();
        return;
      }
      // Admin / internal call without Shopify headers — let through as 'pro'
      c.set('userTier', 'pro');
      await next();
      return;
    }

    const sessionUser = await getSessionUser(c.req.raw, c.env);
    if (!sessionUser?.email) {
      return apiForbidden('Authentication required', c.req.raw);
    }

    const subStatus = await checkSubscriptionStatus(c.env, sessionUser.email);
    const userTier = resolveEffectiveTier(subStatus);

    if (!meetsMinimumTier(userTier, minimumTier)) {
      const requiredName = TIERS[minimumTier]?.name || minimumTier;
      return apiPaymentRequired(
        `This feature requires a ${requiredName} plan or higher.`,
        '/my/billing',
        c.req.raw
      );
    }

    // Attach tier info to context for downstream handlers
    c.set('userTier', userTier);
    c.set('subStatus', subStatus);
    await next();
  };
}

/**
 * Hono middleware factory: requires the user's tier to include a specific
 * feature in its limits.features list.
 *
 * @param {string} feature - e.g. 'team', 'api', 'export', 'ai'
 * @returns {Function} Hono middleware
 */
export function requireFeature(feature) {
  return async (c, next) => {
    // Shopify service-binding calls carry their own plan context
    if (isServiceBindingOrAdmin(c.req.raw, c.env)) {
      const planCtx = extractShopifyPlanContext(c.req.raw);
      if (planCtx) {
        const userTier = planCtx.planId;
        if (!tierHasFeature(userTier, feature)) {
          const minTier = TIER_ORDER.find((t) => tierHasFeature(t, feature));
          const minTierName = minTier ? TIERS[minTier]?.name || minTier : 'a higher';
          return apiPaymentRequired(
            `The "${feature}" feature requires a ${minTierName} plan or higher.`,
            '/my/billing',
            c.req.raw
          );
        }
        c.set('userTier', userTier);
        c.set('shopifyPlanContext', planCtx);
        await next();
        return;
      }
      // Admin / internal call without Shopify headers — let through
      c.set('userTier', 'pro');
      await next();
      return;
    }

    const sessionUser = await getSessionUser(c.req.raw, c.env);
    if (!sessionUser?.email) {
      return apiForbidden('Authentication required', c.req.raw);
    }

    const subStatus = await checkSubscriptionStatus(c.env, sessionUser.email);
    const userTier = resolveEffectiveTier(subStatus);

    if (!tierHasFeature(userTier, feature)) {
      // Find the minimum tier that has this feature
      const minTier = TIER_ORDER.find((t) => tierHasFeature(t, feature));
      const minTierName = minTier ? TIERS[minTier]?.name || minTier : 'a higher';
      return apiPaymentRequired(
        `The "${feature}" feature requires a ${minTierName} plan or higher.`,
        '/my/billing',
        c.req.raw
      );
    }

    c.set('userTier', userTier);
    c.set('subStatus', subStatus);
    await next();
  };
}

/**
 * Resolve the user's effective tier from subscription status.
 * Trial users get Growth-level access. Expired/no-sub users get 'free'.
 *
 * @param {object} subStatus - from checkSubscriptionStatus()
 * @returns {string} effective tier name
 */
function resolveEffectiveTier(subStatus) {
  if (!subStatus?.active) {
    return 'free';
  }

  const plan = subStatus.plan;

  // Trial users get Growth-level access
  if (plan === 'trial') {
    return 'growth';
  }

  // Legacy 'base' plan maps to 'starter'
  if (plan === 'base') {
    return 'starter';
  }

  // Direct tier match
  if (TIERS[plan]) {
    return plan;
  }

  // Fallback for unknown plans — treat as free
  return 'free';
}

// ── Exports for testing ───────────────────────────────────────────────
export { tierRank, tierHasFeature, meetsMinimumTier, resolveEffectiveTier, TIER_ORDER };
