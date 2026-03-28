/**
 * Mandatory Shopify GDPR endpoints.
 * Every Shopify app must implement these regardless of whether it stores customer data.
 *
 * These are webhook-style POST requests verified via HMAC (same as regular webhooks).
 */

import { verifyWebhookHmac } from '../utils/crypto.mjs';
import { jsonResponse, errorResponse } from '../utils/response.mjs';
import { shopKey } from '../auth/oauth.mjs';
import { GDPR_SHOP_KEYS } from '../config/constants.mjs';
import { ShopLifecycle, isUninstallPolicyEnforced } from '../../../src/platform/shop-lifecycle.mjs';

/**
 * Route GDPR requests.
 * POST /gdpr/customers/data_request
 * POST /gdpr/customers/redact
 * POST /gdpr/shop/redact
 */
export async function handleGdprRequest(request, env) {
  if (request.method !== 'POST') {
    return errorResponse('Method not allowed', 405);
  }

  const url = new URL(request.url);
  const path = url.pathname;

  // Verify webhook HMAC — REQUIRED for GDPR endpoints
  const hmac = request.headers.get('X-Shopify-Hmac-Sha256');
  const rawBody = await request.text();

  if (!hmac) {
    return errorResponse('Missing HMAC header', 401);
  }

  const valid = await verifyWebhookHmac(rawBody, hmac, env.SHOPIFY_API_SECRET);
  if (!valid) return errorResponse('HMAC verification failed', 401);

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return errorResponse('Invalid JSON', 400);
  }

  const shop = payload.shop_domain || '';

  switch (path) {
    case '/gdpr/customers/data_request':
      return handleCustomerDataRequest(payload, shop, env);

    case '/gdpr/customers/redact':
      return handleCustomerRedact(payload, shop, env);

    case '/gdpr/shop/redact':
      return handleShopRedact(payload, shop, env);

    default:
      return errorResponse('Unknown GDPR endpoint', 404);
  }
}

/**
 * Customer data request — report what data we store about a customer.
 * Our SEO analytics app does NOT store individual customer/buyer data,
 * only shop-level product/content metadata and SEO metrics.
 */
async function handleCustomerDataRequest(payload, shop, env) {
  console.log(`[gdpr] Customer data request from ${shop}, customer: ${payload.customer?.id}`);

  if (isUninstallPolicyEnforced(env) && shop) {
    const lifecycle = new ShopLifecycle(env.DB || null, env.KV_SHOP_DATA, shop, {
      env,
      kvSessions: env.KV_SESSIONS,
      r2Analytics: env.R2_ANALYTICS,
    });
    await lifecycle.onGDPRRequest('customers/data_request', { includeKvValues: true }).catch(() => { });
  }

  // We don't store customer PII — respond with empty
  return jsonResponse({
    received: true,
    message: 'This app does not store individual customer data. Only shop-level SEO analytics are stored.',
    customer_id: payload.customer?.id,
  });
}

/**
 * Customer redact — delete any stored customer data.
 * We don't store customer data so this is a no-op.
 */
async function handleCustomerRedact(payload, shop, env) {
  console.log(`[gdpr] Customer redact from ${shop}, customer: ${payload.customer?.id}`);

  if (isUninstallPolicyEnforced(env) && shop) {
    const lifecycle = new ShopLifecycle(env.DB || null, env.KV_SHOP_DATA, shop, {
      env,
      kvSessions: env.KV_SESSIONS,
      r2Analytics: env.R2_ANALYTICS,
    });
    await lifecycle.onGDPRRequest('customers/redact').catch(() => { });
  }

  return jsonResponse({
    received: true,
    message: 'No customer data to redact — this app only stores shop-level SEO analytics.',
  });
}

/**
 * Shop redact — delete ALL data for a shop.
 * Called 48h after app/uninstalled webhook.
 * This is where we fully purge shop data from KV and R2.
 */
async function handleShopRedact(payload, shop, env) {
  console.log(`[gdpr] Shop redact from ${shop} — purging all data`);

  if (!shop) {
    return errorResponse('Missing shop_domain in payload', 400);
  }

  if (isUninstallPolicyEnforced(env)) {
    const lifecycle = new ShopLifecycle(env.DB || null, env.KV_SHOP_DATA, shop, {
      env,
      kvSessions: env.KV_SESSIONS,
      r2Analytics: env.R2_ANALYTICS,
    });

    await lifecycle.onGDPRRequest('shop/redact', {
      shopKeys: GDPR_SHOP_KEYS,
      includeKvValues: false,
    });

    console.log(`[gdpr] Shop redact complete for ${shop}`);
    return jsonResponse({ received: true, shop, purged: true });
  }

  // Delete all shop-scoped KV entries using the comprehensive constant
  const deleteOps = GDPR_SHOP_KEYS.map(key =>
    env.KV_SHOP_DATA.delete(shopKey(shop, key)).catch(e => console.error('[GDPR] KV key deletion failed:', e.message))
  );
  await Promise.all(deleteOps);

  // Delete subscription record
  await env.KV_SHOP_DATA.delete(`subscription:${shop}`).catch(e => console.error('[GDPR] Subscription deletion failed:', e.message));

  // Delete shop session (should already be gone from uninstall, but ensure)
  await env.KV_SESSIONS.delete(`shop-session:${shop}`).catch(e => console.error('[GDPR] Session deletion failed:', e.message));

  // Delete R2 data for shop (guard against missing binding)
  if (env.R2_ANALYTICS) {
    try {
      const prefix = `shops/${shop}/`;
      const listed = await env.R2_ANALYTICS.list({ prefix, limit: 1000 });
      if (listed.objects?.length) {
        await Promise.all(
          listed.objects.map(obj => env.R2_ANALYTICS.delete(obj.key).catch(e => console.error('[GDPR] R2 object deletion failed:', e.message)))
        );
      }
    } catch (err) {
      console.error(`[gdpr] R2 cleanup error for ${shop}:`, err.message);
    }
  }

  console.log(`[gdpr] Shop redact complete for ${shop}`);
  return jsonResponse({ received: true, shop, purged: true });
}

export {
  handleCustomerDataRequest,
  handleCustomerRedact,
  handleShopRedact,
};
