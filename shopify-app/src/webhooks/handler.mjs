/**
 * Shopify webhook receiver — HMAC verification and topic dispatch.
 *
 * Webhooks arrive at POST /webhooks/shopify with:
 *   - X-Shopify-Topic: e.g. "products/update"
 *   - X-Shopify-Shop-Domain: e.g. "my-store.myshopify.com"
 *   - X-Shopify-Hmac-Sha256: base64 HMAC of body
 */

import { verifyWebhookHmac } from '../utils/crypto.mjs';
import { jsonResponse, errorResponse } from '../utils/response.mjs';
import { deleteSession, getSession } from '../auth/session.mjs';
import { shopKey } from '../auth/oauth.mjs';
import { KV_TTL, WEBHOOK, WEBHOOK_DEDUP } from '../config/constants.mjs';
import { ShopLifecycle, isUninstallPolicyEnforced } from '../../../src/platform/shop-lifecycle.mjs';

/**
 * Main webhook handler — verifies HMAC, dispatches to topic handler.
 */
export async function handleWebhook(request, env, ctx) {
  if (request.method !== 'POST') {
    return errorResponse('Method not allowed', 405);
  }

  const topic = request.headers.get('X-Shopify-Topic');
  const shop = request.headers.get('X-Shopify-Shop-Domain');
  const hmac = request.headers.get('X-Shopify-Hmac-Sha256');

  if (!topic || !shop || !hmac) {
    return errorResponse('Missing required webhook headers', 400);
  }

  // Verify HMAC
  const rawBody = await request.text();
  const valid = await verifyWebhookHmac(rawBody, hmac, env.SHOPIFY_API_SECRET);
  if (!valid) {
    console.warn(`[webhook] HMAC verification failed for ${topic} from ${shop}`);
    return errorResponse('HMAC verification failed', 401);
  }

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return errorResponse('Invalid JSON body', 400);
  }

  // Dispatch to handler — use waitUntil for async processing
  const handler = TOPIC_HANDLERS[topic];
  if (handler) {
    // Deduplication — Shopify can deliver the same webhook multiple times.
    // Use webhook ID header + topic as key, store with short TTL.
    const webhookId = request.headers.get('X-Shopify-Webhook-Id') || '';
    if (webhookId) {
      const dedupKey = `webhook-dedup:${shop}:${webhookId}`;
      try {
        const seen = await env.KV_SESSIONS.get(dedupKey);
        if (seen) {
          console.log(`[webhook] Duplicate webhook ignored: ${topic} ${webhookId}`);
          return jsonResponse({ received: true, topic, deduplicated: true });
        }

        // Best-effort dedup marker — never fail webhook ACK on KV quota/limits.
        await env.KV_SESSIONS.put(dedupKey, '1', { expirationTtl: WEBHOOK_DEDUP.TTL });
      } catch (err) {
        console.warn(`[webhook] Dedup unavailable for ${topic} ${webhookId}: ${err?.message || 'unknown_error'}`);
      }
    }

    ctx.waitUntil(
      handler(payload, shop, env, topic).catch(err =>
        console.error(`[webhook] Handler error for ${topic}:`, err.message)
      )
    );
  } else {
    console.warn(`[webhook] Unhandled topic: ${topic}`);
  }

  // Shopify expects 200 within 5s — always respond immediately
  return jsonResponse({ received: true, topic });
}

/* ─── Topic handlers ──────────────────────────────────────── */

const TOPIC_HANDLERS = {
  'products/create': handleProductChange,
  'products/update': handleProductChange,
  'products/delete': handleProductChange,
  'collections/update': handleCollectionUpdate,
  'themes/update': handleThemeUpdate,
  'app/uninstalled': handleAppUninstalled,
};

/**
 * Product created, updated, or deleted.
 * Records the change and marks shop data as stale for next dashboard load.
 * For new products, also triggers the product launch agent.
 */
async function handleProductChange(payload, shop, env, topic) {
  // Determine action from the topic itself, not from payload heuristics
  let action;
  if (topic === 'products/delete') {
    action = 'delete';
  } else if (topic === 'products/create') {
    action = 'create';
  } else {
    action = 'update';
  }

  const changeRecord = {
    type: 'product',
    productId: payload.id,
    title: payload.title || '',
    handle: payload.handle || '',
    action,
    receivedAt: new Date().toISOString(),
  };

  // Append to change log (recent 100 changes)
  await appendChangeLog(shop, changeRecord, env);

  // Mark data as stale — next dashboard load will trigger fresh extraction
  await env.KV_SHOP_DATA.put(shopKey(shop, 'data-stale'), 'true', {
    expirationTtl: KV_TTL.DATA_STALE,
  });

  // New product launch agent — auto-optimize SEO for new products
  if (action === 'create' && payload.id) {
    try {
      const { handleNewProductLaunch } = await import('../agents/product-launch.mjs');
      await handleNewProductLaunch(payload, shop, env);
    } catch (err) {
      console.warn(`[webhook] Launch agent error for ${shop}:`, err.message);
    }
  }

  console.log(`[webhook] Product ${action} recorded for ${shop}: ${changeRecord.title}`);
}

/**
 * Collection updated — mark stale for re-extraction.
 */
async function handleCollectionUpdate(payload, shop, env) {
  const changeRecord = {
    type: 'collection',
    collectionId: payload.id,
    title: payload.title || '',
    handle: payload.handle || '',
    receivedAt: new Date().toISOString(),
  };

  await appendChangeLog(shop, changeRecord, env);
  await env.KV_SHOP_DATA.put(shopKey(shop, 'data-stale'), 'true', {
    expirationTtl: KV_TTL.DATA_STALE,
  });
}

/**
 * Theme updated — SEO-relevant (meta tags, structured data may change).
 */
async function handleThemeUpdate(payload, shop, env) {
  const changeRecord = {
    type: 'theme',
    themeId: payload.id,
    role: payload.role || '',
    receivedAt: new Date().toISOString(),
  };

  await appendChangeLog(shop, changeRecord, env);
  if (payload.role === 'main') {
    await env.KV_SHOP_DATA.put(shopKey(shop, 'data-stale'), 'true', {
      expirationTtl: KV_TTL.DATA_STALE,
    });
  }
}

/**
 * App uninstalled — clean up all shop data and session.
 */
async function handleAppUninstalled(payload, shop, env) {
  console.log(`[webhook] App uninstalled by ${shop} — cleaning up`);

  // Emit uninstall event to platform event bus (non-blocking)
  try {
    const { emitShopifyEvent, SHOPIFY_EVENTS } = await import('../platform/events.mjs');
    emitShopifyEvent(env, SHOPIFY_EVENTS.APP_UNINSTALLED, {
      shopId: payload?.id,
      domain: payload?.domain,
    }, { shop }).catch(() => { }); /* silent: platform event bus */
  } catch { } // non-blocking — cleanup must continue

  if (isUninstallPolicyEnforced(env)) {
    const lifecycle = new ShopLifecycle(env.DB || null, env.KV_SHOP_DATA, shop, {
      env,
      kvSessions: env.KV_SESSIONS,
      r2Analytics: env.R2_ANALYTICS,
    });
    await lifecycle.onUninstall('shopify_webhook');
    return;
  }

  // Legacy fallback behavior (FF_UNINSTALL_POLICY_ENFORCE=OFF): marker-only uninstall.
  await deleteSession(shop, env);
  await env.KV_SHOP_DATA.put(
    shopKey(shop, 'uninstalled'),
    JSON.stringify({ at: new Date().toISOString() }),
    { expirationTtl: KV_TTL.GDPR_UNINSTALL }
  );
}

/* ─── Change log helper ───────────────────────────────────── */

const MAX_CHANGE_LOG = WEBHOOK.MAX_CHANGE_LOG;

async function appendChangeLog(shop, record, env) {
  const key = shopKey(shop, 'change-log');
  const raw = await env.KV_SHOP_DATA.get(key);
  const log = raw ? JSON.parse(raw) : [];

  log.unshift(record);
  if (log.length > MAX_CHANGE_LOG) log.length = MAX_CHANGE_LOG;

  await env.KV_SHOP_DATA.put(key, JSON.stringify(log), {
    expirationTtl: KV_TTL.CHANGE_LOG,
  });
}

export {
  handleProductChange,
  handleCollectionUpdate,
  handleThemeUpdate,
  handleAppUninstalled,
  appendChangeLog,
  TOPIC_HANDLERS,
};
