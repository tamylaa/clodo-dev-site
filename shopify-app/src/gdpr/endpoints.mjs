/**
 * Mandatory Shopify GDPR endpoints.
 * Every Shopify app must implement these regardless of whether it stores customer data.
 *
 * These are webhook-style POST requests verified via HMAC (same as regular webhooks).
 */

import { verifyWebhookHmac } from '../utils/crypto.mjs';
import { jsonResponse, errorResponse } from '../utils/response.mjs';
import { shopKey } from '../auth/oauth.mjs';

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

  // Verify webhook HMAC
  const hmac = request.headers.get('X-Shopify-Hmac-Sha256');
  const rawBody = await request.text();

  if (hmac) {
    const valid = await verifyWebhookHmac(rawBody, hmac, env.SHOPIFY_API_SECRET);
    if (!valid) return errorResponse('HMAC verification failed', 401);
  }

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

  const keysToDelete = [
    'settings',
    'analytics-data',
    'shopify-data',
    'change-log',
    'improvements-index',
    'patterns',
    'data-stale',
    'webhooks-registered',
    'uninstalled',
    'extraction-status',
    // Added: keys created by content-audit, pagespeed, rewrites, schema, GSC, onboarding
    'content-audit',
    'pagespeed-data',
    'content-rewrites',
    'generated-schemas',
    'gsc-tokens',
    'recommendation-log',
    'onboarding',
  ];

  // Delete all shop-scoped KV entries
  const deleteOps = keysToDelete.map(key =>
    env.KV_SHOP_DATA.delete(shopKey(shop, key)).catch(() => {})
  );
  await Promise.all(deleteOps);

  // Delete subscription record
  await env.KV_SHOP_DATA.delete(`subscription:${shop}`).catch(() => {});

  // Delete shop session (should already be gone from uninstall, but ensure)
  await env.KV_SESSIONS.delete(`session:${shop}`).catch(() => {});

  // Delete R2 data for shop
  try {
    const prefix = `shops/${shop}/`;
    const listed = await env.R2_ANALYTICS.list({ prefix, limit: 1000 });
    if (listed.objects?.length) {
      await Promise.all(
        listed.objects.map(obj => env.R2_ANALYTICS.delete(obj.key).catch(() => {}))
      );
    }
  } catch (err) {
    console.error(`[gdpr] R2 cleanup error for ${shop}:`, err.message);
  }

  console.log(`[gdpr] Shop redact complete for ${shop}`);
  return jsonResponse({ received: true, shop, purged: true });
}

export {
  handleCustomerDataRequest,
  handleCustomerRedact,
  handleShopRedact,
};
