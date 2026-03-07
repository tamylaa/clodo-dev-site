/**
 * Shopify Flow Connector — Trigger and action definitions.
 *
 * Enables merchants to create Shopify Flow automations based on SEO events:
 *
 * Triggers (events we send TO Flow):
 *   - seo_score_dropped     — Score dropped below threshold
 *   - seo_score_improved    — Score improved above threshold
 *   - new_product_needs_seo — New product created without SEO data
 *   - weekly_report_ready   — Weekly digest generated
 *
 * Actions (commands Flow sends TO us):
 *   - generate_seo_meta     — Auto-generate SEO meta for a product
 *   - run_extraction        — Trigger data extraction
 *   - send_seo_alert        — Send SEO alert to merchant
 *
 * @module flow/connector
 */

import { shopKey } from '../auth/oauth.mjs';
import { getSession } from '../auth/session.mjs';
import { KV_TTL, DEFAULT_API_VERSION } from '../config/constants.mjs';

/* ─── Flow Triggers ──────────────────────────────────────── */

/**
 * Send a Flow trigger event to Shopify.
 * Uses the Shopify Flow trigger endpoint.
 *
 * @param {string} shop
 * @param {string} triggerId - One of our trigger IDs
 * @param {object} payload - Data to send with the trigger
 * @param {object} env
 */
export async function sendFlowTrigger(shop, triggerId, payload, env) {
  const session = await getSession(shop, env);
  if (!session?.accessToken) {
    console.warn(`[flow] No session for ${shop}, cannot send trigger`);
    return;
  }

  const triggerData = {
    trigger_id: triggerId,
    payload: JSON.stringify(payload),
  };

  // Actually POST to Shopify Flow trigger endpoint
  const apiVersion = env.SHOPIFY_API_VERSION || DEFAULT_API_VERSION;
  try {
    const resp = await fetch(
      `https://${shop}/admin/api/${apiVersion}/graphql.json`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Shopify-Access-Token': session.accessToken,
        },
        body: JSON.stringify({
          query: `mutation flowTriggerReceive($body: String!) {
            flowTriggerReceive(body: $body) {
              userErrors { field message }
            }
          }`,
          variables: {
            body: JSON.stringify({
              trigger_id: triggerId,
              ...payload,
            }),
          },
        }),
      }
    );

    if (!resp.ok) {
      console.warn(`[flow] Flow trigger API failed (${resp.status}) for ${shop}:${triggerId}`);
    } else {
      const result = await resp.json();
      if (result.data?.flowTriggerReceive?.userErrors?.length) {
        console.warn(`[flow] Flow trigger errors for ${shop}:${triggerId}:`,
          result.data.flowTriggerReceive.userErrors);
      }
    }
  } catch (err) {
    console.warn(`[flow] Flow trigger API call failed for ${shop}:${triggerId}:`, err.message);
  }

  // Store trigger event in KV for audit trail
  const auditKey = shopKey(shop, 'flow-triggers');
  const auditRaw = await env.KV_SHOP_DATA.get(auditKey);
  const auditLog = auditRaw ? JSON.parse(auditRaw) : [];
  auditLog.unshift({
    triggerId,
    payload,
    sentAt: new Date().toISOString(),
  });
  if (auditLog.length > 100) auditLog.length = 100;
  await env.KV_SHOP_DATA.put(auditKey, JSON.stringify(auditLog), {
    expirationTtl: KV_TTL.CHANGE_LOG,
  });

  console.log(`[flow] Trigger ${triggerId} sent for ${shop}`);
  return triggerData;
}

/**
 * Check if a score change warrants a Flow trigger.
 */
export async function checkScoreTriggers(shop, previousScore, currentScore, env) {
  const triggers = [];

  // Score dropped significantly (>10 points)
  if (previousScore - currentScore >= 10) {
    triggers.push({
      triggerId: 'seo_score_dropped',
      payload: {
        shop,
        previousScore,
        currentScore,
        drop: previousScore - currentScore,
        timestamp: new Date().toISOString(),
      },
    });
  }

  // Score improved significantly (>10 points)
  if (currentScore - previousScore >= 10) {
    triggers.push({
      triggerId: 'seo_score_improved',
      payload: {
        shop,
        previousScore,
        currentScore,
        improvement: currentScore - previousScore,
        timestamp: new Date().toISOString(),
      },
    });
  }

  // Send all triggers
  for (const trigger of triggers) {
    await sendFlowTrigger(shop, trigger.triggerId, trigger.payload, env);
  }

  return triggers;
}

/**
 * Fire a trigger for new products that need SEO.
 */
export async function triggerNewProductNeedsSeo(shop, product, env) {
  const hasSeoTitle = (product.metafields_global_title_tag || '').length >= 20;
  const hasSeoDesc = (product.metafields_global_description_tag || '').length >= 50;

  if (!hasSeoTitle || !hasSeoDesc) {
    await sendFlowTrigger(shop, 'new_product_needs_seo', {
      shop,
      productId: product.id,
      title: product.title,
      handle: product.handle,
      missingSeoTitle: !hasSeoTitle,
      missingSeoDescription: !hasSeoDesc,
      timestamp: new Date().toISOString(),
    }, env);
  }
}

/* ─── Flow Actions ────────────────────────────────────────── */

/**
 * Handle an incoming Flow action request.
 * POST /shopify/api/flow/action
 *
 * @param {string} shop
 * @param {object} body - { actionId, payload }
 * @param {object} env
 * @returns {Promise<Response>}
 */
export async function handleFlowAction(shop, body, env) {
  const { actionId, payload } = body || {};

  if (!actionId) {
    return new Response(JSON.stringify({ error: 'actionId is required' }), {
      status: 400, headers: { 'Content-Type': 'application/json' },
    });
  }

  const handler = FLOW_ACTION_HANDLERS[actionId];
  if (!handler) {
    return new Response(JSON.stringify({ error: `Unknown action: ${actionId}` }), {
      status: 400, headers: { 'Content-Type': 'application/json' },
    });
  }

  const result = await handler(shop, payload, env);
  return new Response(JSON.stringify({ success: true, result }), {
    headers: { 'Content-Type': 'application/json' },
  });
}

const FLOW_ACTION_HANDLERS = {
  generate_seo_meta: handleGenerateSeoMeta,
  run_extraction: handleRunExtraction,
  send_seo_alert: handleSendSeoAlert,
};

async function handleGenerateSeoMeta(shop, payload, env) {
  const { productId } = payload || {};

  // Queue the product for SEO meta generation
  const queueKey = shopKey(shop, 'seo-gen-queue');
  const raw = await env.KV_SHOP_DATA.get(queueKey);
  const queue = raw ? JSON.parse(raw) : [];

  queue.push({
    productId,
    requestedAt: new Date().toISOString(),
    source: 'flow',
  });

  await env.KV_SHOP_DATA.put(queueKey, JSON.stringify(queue), {
    expirationTtl: KV_TTL.EXTRACTION_COMPLETE,
  });

  return { queued: true, productId };
}

async function handleRunExtraction(shop, _payload, env) {
  // Mark extraction as requested — cron will pick it up
  await env.KV_SHOP_DATA.put(
    shopKey(shop, 'extraction-requested'),
    JSON.stringify({ requestedAt: new Date().toISOString(), source: 'flow' }),
    { expirationTtl: KV_TTL.EXTRACTION_COMPLETE }
  );

  return { queued: true };
}

async function handleSendSeoAlert(shop, payload, env) {
  const { message, severity = 'info' } = payload || {};

  // Store alert for display in dashboard
  const alertsKey = shopKey(shop, 'seo-alerts');
  const raw = await env.KV_SHOP_DATA.get(alertsKey);
  const alerts = raw ? JSON.parse(raw) : [];

  alerts.unshift({
    message,
    severity,
    source: 'flow',
    createdAt: new Date().toISOString(),
    read: false,
  });

  if (alerts.length > 50) alerts.length = 50;

  await env.KV_SHOP_DATA.put(alertsKey, JSON.stringify(alerts), {
    expirationTtl: KV_TTL.PERSISTENT,
  });

  return { sent: true };
}

/**
 * Get Flow trigger history for a shop.
 * GET /shopify/api/flow/triggers
 */
export async function handleGetFlowTriggers(shop, env) {
  const auditKey = shopKey(shop, 'flow-triggers');
  const raw = await env.KV_SHOP_DATA.get(auditKey);
  const triggers = raw ? JSON.parse(raw) : [];
  return new Response(JSON.stringify({ triggers }), {
    headers: { 'Content-Type': 'application/json' },
  });
}

/**
 * Get active SEO alerts for a shop.
 * GET /shopify/api/alerts
 */
export async function handleGetAlerts(shop, env) {
  const alertsKey = shopKey(shop, 'seo-alerts');
  const raw = await env.KV_SHOP_DATA.get(alertsKey);
  const alerts = raw ? JSON.parse(raw) : [];
  return new Response(JSON.stringify({ alerts }), {
    headers: { 'Content-Type': 'application/json' },
  });
}
