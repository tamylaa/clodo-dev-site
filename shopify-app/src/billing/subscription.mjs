/**
 * Shopify subscription lifecycle management.
 *
 * Uses Shopify's RecurringApplicationCharge API to create, verify,
 * activate, and cancel subscriptions.
 *
 * Flow:
 *   1. createSubscription() → returns confirmation_url for merchant approval
 *   2. Merchant approves → Shopify redirects to callback
 *   3. activateSubscription() → charge status becomes 'active'
 *   4. verifySubscription() → checks current status on each API request (cached)
 */

import { PLANS, DEFAULT_PLAN, getPlan } from './plans.mjs';
import { shopKey } from '../auth/oauth.mjs';
import { KV_TTL, subscriptionChargeName, DEFAULT_API_VERSION } from '../config/constants.mjs';

const SUBSCRIPTION_PREFIX = 'subscription:';
const SUBSCRIPTION_CACHE_TTL = 3600; // 1 hour cache for subscription status

/**
 * Create a recurring subscription charge via Shopify API.
 *
 * @param {string} shop
 * @param {string} accessToken
 * @param {string} planId - 'starter' | 'growth' | 'pro'
 * @param {{ APP_URL: string, SHOPIFY_API_VERSION: string }} env
 * @returns {{ confirmationUrl: string, chargeId: number } | null}
 */
export async function createSubscription(shop, accessToken, planId, env) {
  const plan = getPlan(planId);
  if (!plan) throw new Error(`Invalid plan: ${planId}`);

  const apiVersion = env.SHOPIFY_API_VERSION || DEFAULT_API_VERSION;
  const returnUrl = `${env.APP_URL}/billing/callback?shop=${encodeURIComponent(shop)}&plan=${planId}`;

  const resp = await fetch(
    `https://${shop}/admin/api/${apiVersion}/recurring_application_charges.json`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Access-Token': accessToken,
      },
      body: JSON.stringify({
        recurring_application_charge: {
          name: subscriptionChargeName(plan),
          price: plan.price,
          trial_days: plan.trialDays,
          return_url: returnUrl,
          test: env.BILLING_TEST_MODE === 'true',
        },
      }),
    }
  );

  if (!resp.ok) {
    const text = await resp.text();
    console.error(`[billing] Create subscription failed (${resp.status}):`, text);
    return null;
  }

  const data = await resp.json();
  const charge = data.recurring_application_charge;

  return {
    confirmationUrl: charge.confirmation_url,
    chargeId: charge.id,
    status: charge.status,
  };
}

/**
 * Activate a subscription after merchant approval.
 * Called from the billing callback route.
 *
 * @param {string} shop
 * @param {string} accessToken
 * @param {number} chargeId
 * @param {string} planId
 * @param {{ SHOPIFY_API_VERSION: string, KV_SHOP_DATA: KVNamespace }} env
 * @returns {{ activated: boolean, subscription: object }}
 */
export async function activateSubscription(shop, accessToken, chargeId, planId, env) {
  const apiVersion = env.SHOPIFY_API_VERSION || DEFAULT_API_VERSION;

  // Verify the charge status — must be 'accepted' before activating
  const verifyResp = await fetch(
    `https://${shop}/admin/api/${apiVersion}/recurring_application_charges/${chargeId}.json`,
    {
      headers: { 'X-Shopify-Access-Token': accessToken },
    }
  );

  if (!verifyResp.ok) {
    console.error(`[billing] Verify charge failed: ${verifyResp.status}`);
    return { activated: false, subscription: null };
  }

  const verifyData = await verifyResp.json();
  const status = verifyData.recurring_application_charge?.status;

  if (status === 'declined') {
    // Merchant declined — store the decline and keep on free/previous plan
    await storeSubscription(shop, {
      planId: DEFAULT_PLAN,
      status: 'declined',
      chargeId,
      declinedAt: new Date().toISOString(),
    }, env);
    return { activated: false, subscription: null };
  }

  if (status !== 'accepted' && status !== 'active') {
    console.warn(`[billing] Unexpected charge status: ${status}`);
    return { activated: false, subscription: null };
  }

  // Activate the charge (for 'accepted' status)
  if (status === 'accepted') {
    const activateResp = await fetch(
      `https://${shop}/admin/api/${apiVersion}/recurring_application_charges/${chargeId}/activate.json`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Shopify-Access-Token': accessToken,
        },
        body: JSON.stringify({
          recurring_application_charge: { id: chargeId },
        }),
      }
    );

    if (!activateResp.ok) {
      console.error(`[billing] Activation failed: ${activateResp.status}`);
      return { activated: false, subscription: null };
    }
  }

  // Store the active subscription
  const plan = getPlan(planId);
  const trialDays = plan?.trialDays || 0;
  const subscription = {
    planId,
    chargeId,
    status: 'active',
    activatedAt: new Date().toISOString(),
    // Trial starts from activation, not from some arbitrary time
    trialEndsAt: trialDays ? calculateTrialEnd(trialDays) : null,
  };

  await storeSubscription(shop, subscription, env);
  return { activated: true, subscription };
}

/**
 * Get the current subscription for a shop.
 * Returns cached version if available and fresh.
 *
 * @param {string} shop
 * @param {{ KV_SHOP_DATA: KVNamespace }} env
 * @returns {Promise<{ planId: string, status: string, chargeId: number, trialEndsAt: string } | null>}
 */
export async function getSubscription(shop, env) {
  const raw = await env.KV_SHOP_DATA.get(`${SUBSCRIPTION_PREFIX}${shop}`);
  if (!raw) return null;

  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Verify subscription with Shopify API (live check, not cached).
 * Updates cached subscription status if changed.
 *
 * @param {string} shop
 * @param {string} accessToken
 * @param {{ KV_SHOP_DATA: KVNamespace, SHOPIFY_API_VERSION: string }} env
 * @returns {Promise<{ planId: string, status: string, isActive: boolean, inTrial: boolean }>}
 */
export async function verifySubscription(shop, accessToken, env) {
  const cached = await getSubscription(shop, env);
  if (!cached || !cached.chargeId) {
    return { planId: DEFAULT_PLAN, status: 'none', isActive: false, inTrial: false };
  }

  const apiVersion = env.SHOPIFY_API_VERSION || DEFAULT_API_VERSION;
  const resp = await fetch(
    `https://${shop}/admin/api/${apiVersion}/recurring_application_charges/${cached.chargeId}.json`,
    {
      headers: { 'X-Shopify-Access-Token': accessToken },
    }
  );

  if (!resp.ok) {
    // API failure — trust cached value
    console.warn(`[billing] Verify API call failed: ${resp.status}, using cached`);
    return {
      planId: cached.planId,
      status: cached.status,
      isActive: cached.status === 'active',
      inTrial: isInTrial(cached),
    };
  }

  const data = await resp.json();
  const charge = data.recurring_application_charge;
  const liveStatus = charge?.status;

  // Update cache if status changed
  if (liveStatus && liveStatus !== cached.status) {
    cached.status = liveStatus;
    cached.updatedAt = new Date().toISOString();
    await storeSubscription(shop, cached, env);
  }

  return {
    planId: cached.planId,
    status: liveStatus || cached.status,
    isActive: liveStatus === 'active',
    inTrial: isInTrial(cached),
  };
}

/**
 * Cancel/clean up subscription on app uninstall.
 */
export async function cancelSubscription(shop, env) {
  const sub = await getSubscription(shop, env);
  if (sub) {
    sub.status = 'cancelled';
    sub.cancelledAt = new Date().toISOString();
    await storeSubscription(shop, sub, env);
  }
}

/* ─── Storage helpers ─────────────────────────────────────── */

async function storeSubscription(shop, subscription, env) {
  await env.KV_SHOP_DATA.put(
    `${SUBSCRIPTION_PREFIX}${shop}`,
    JSON.stringify(subscription),
    { expirationTtl: KV_TTL.PERSISTENT } // 1 year TTL
  );
}

/* ─── Utility helpers ─────────────────────────────────────── */

function calculateTrialEnd(trialDays) {
  if (!trialDays) return null;
  const end = new Date();
  end.setDate(end.getDate() + trialDays);
  return end.toISOString();
}

function isInTrial(subscription) {
  if (!subscription?.trialEndsAt) return false;
  return new Date(subscription.trialEndsAt) > new Date();
}

export { storeSubscription, isInTrial };
