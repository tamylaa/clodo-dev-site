/**
 * Shopify App Platform Events — Emits lifecycle events through the
 * ANALYTICS_ENGINE service binding to the unified platform event bus.
 *
 * The Shopify app is a "node" in the platform. It emits events about
 * merchant actions (installs, analysis runs, plan changes, uninstalls)
 * so the analytics engine can:
 *   1. Persist them to the event journal
 *   2. Accumulate PQL scores on lead profiles
 *   3. Forward them to the marketing worker (when built)
 *   4. Cross-reference shop domains with emails via identity resolution
 *
 * All emissions are non-blocking (fire-and-forget).
 *
 * @module platform/events
 */

import {
  SB_HEADERS,
  SHARED_EVENTS,
  internalUrl,
  ANALYTICS_PATHS,
} from '../../../shared/contracts.mjs';

/** Timeout for event emission calls (ms). */
const EVENT_TIMEOUT = 5000;

/**
 * Emit a platform event from the Shopify app node.
 *
 * Routes through the analytics engine's `/platform/events` endpoint
 * via service binding. Falls back to console.log if binding unavailable.
 *
 * @param {object} env — Worker env (needs ANALYTICS_ENGINE)
 * @param {string} eventType — e.g. 'user.app_installed', 'analysis.completed'
 * @param {object} payload — Event-specific data
 * @param {object} identity — { shop, planId, email? }
 * @returns {Promise<void>}
 */
export async function emitShopifyEvent(env, eventType, payload, identity = {}) {
  if (!env.ANALYTICS_ENGINE) {
    console.log(`[ShopifyEvent] No binding: ${eventType}`, JSON.stringify(payload).slice(0, 200));
    return;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), EVENT_TIMEOUT);

  try {
    const resp = await env.ANALYTICS_ENGINE.fetch(
      new Request(internalUrl(ANALYTICS_PATHS.EVENTS), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(env.INTERNAL_SECRET ? { 'X-Internal-Secret': env.INTERNAL_SECRET } : {}),
          [SB_HEADERS.SHOP_PLAN]: identity.planId || '',
          [SB_HEADERS.SHOP_DOMAIN]: identity.shop || '',
          [SB_HEADERS.CF_WORKER]: 'shopify-app',
        },
        body: JSON.stringify({
          event: eventType,
          source: 'shopify-app',
          data: payload,
          identity: {
            shop: identity.shop || null,
            email: identity.email || null,
            planId: identity.planId || null,
          },
        }),
      }),
      { signal: controller.signal }
    );
    clearTimeout(timeoutId);
    if (!resp.ok) {
      console.warn(`[ShopifyEvent] Emission failed: ${resp.status}`);
    }
  } catch (e) {
    clearTimeout(timeoutId);
    console.warn(`[ShopifyEvent] ${eventType} emission error:`, e.message);
  }
}

/**
 * Canonical Shopify app events — re-exported from shared contracts.
 * Kept for backward compatibility with existing imports.
 */
export const SHOPIFY_EVENTS = SHARED_EVENTS;
