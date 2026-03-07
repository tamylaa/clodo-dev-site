/**
 * Billing middleware — checks subscription status and gates features per plan.
 *
 * Adds `auth.billing` to the request context:
 *   { planId, status, isActive, inTrial, features, limits }
 *
 * Feature gating:
 *   - During trial: full access to selected plan's features
 *   - Active subscription: access to plan's features
 *   - No subscription / expired: Starter features only
 *   - Declined / cancelled: Starter features only
 */

import { getSubscription } from './subscription.mjs';
import { getPlan, hasFeature, getLimit, DEFAULT_PLAN, PLANS } from './plans.mjs';
import { errorResponse, jsonResponse } from '../utils/response.mjs';

/**
 * Enrich auth context with billing info.
 * Call after authentication — reads subscription from KV (cached).
 *
 * @param {{ shop: string, session: object }} auth
 * @param {{ KV_SHOP_DATA: KVNamespace }} env
 * @returns {Promise<{ planId: string, isActive: boolean, inTrial: boolean, features: object, limits: object }>}
 */
export async function loadBillingContext(auth, env) {
  const sub = await getSubscription(auth.shop, env);

  if (!sub || sub.status === 'cancelled' || sub.status === 'declined') {
    // No active subscription — default to starter
    const plan = getPlan(DEFAULT_PLAN);
    return {
      planId: DEFAULT_PLAN,
      status: sub?.status || 'none',
      isActive: false,
      inTrial: false,
      trialEndsAt: null,
      activatedAt: sub?.activatedAt || null,
      features: plan.features,
      limits: plan.limits,
    };
  }

  const inTrial = sub.trialEndsAt ? new Date(sub.trialEndsAt) > new Date() : false;
  const isActive = sub.status === 'active';
  const effectivePlan = getPlan(sub.planId) || getPlan(DEFAULT_PLAN);

  return {
    planId: sub.planId,
    status: sub.status,
    isActive: isActive || inTrial,
    inTrial,
    trialEndsAt: sub.trialEndsAt || null,
    activatedAt: sub.activatedAt || null,
    features: effectivePlan.features,
    limits: effectivePlan.limits,
  };
}

/**
 * Middleware that requires a specific feature to be enabled for the shop's plan.
 * Returns 403 with upgrade prompt if feature is not available.
 *
 * Usage:
 *   const handler = requireFeature('improvementRecords', actualHandler);
 *
 * @param {string} featureName
 * @param {(request, env, ctx, auth) => Promise<Response>} handler
 * @returns {(request, env, ctx, auth) => Promise<Response>}
 */
export function requireFeature(featureName, handler) {
  return async (request, env, ctx, auth) => {
    // Reuse billing context if already loaded by requireAuthWithRateLimit
    const billing = auth.billing || await loadBillingContext(auth, env);
    auth.billing = billing;

    if (!billing.features[featureName]) {
      // Find the minimum plan that has this feature
      const requiredPlan = findMinimumPlan(featureName);
      return jsonResponse({
        error: 'Feature not available on your current plan',
        feature: featureName,
        currentPlan: billing.planId,
        requiredPlan,
        upgradeUrl: `/billing/upgrade?plan=${requiredPlan}`,
      }, 403);
    }

    return handler(request, env, ctx, auth);
  };
}

/**
 * Middleware that loads billing context without enforcing any feature.
 * Adds `auth.billing` for handlers that want to adapt behavior by plan.
 *
 * @param {(request, env, ctx, auth) => Promise<Response>} handler
 * @returns {(request, env, ctx, auth) => Promise<Response>}
 */
export function withBilling(handler) {
  return async (request, env, ctx, auth) => {
    // Reuse billing context if already loaded by requireAuthWithRateLimit
    if (!auth.billing) auth.billing = await loadBillingContext(auth, env);
    return handler(request, env, ctx, auth);
  };
}

/* ─── Helpers ─────────────────────────────────────────────── */

function findMinimumPlan(featureName) {
  for (const id of ['starter', 'growth', 'pro']) {
    if (PLANS[id].features[featureName]) return id;
  }
  return 'pro';
}
