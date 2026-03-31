/**
 * Shopify OAuth 2.0 flow — install URL generation, callback handling,
 * code-for-token exchange, and post-install webhook registration.
 */

import { verifyOAuthHmac, generateNonce } from '../utils/crypto.mjs';
import { redirect, errorResponse } from '../utils/response.mjs';
import { createSession, getSession } from './session.mjs';
import { KV_TTL, DEFAULT_API_VERSION } from '../config/constants.mjs';

/**
 * Scopes required for full agent behavior:
 * - read_products + write_products: read catalog + write SEO metafields
 * - read_content: read pages/blog posts
 * - read_themes + write_themes: read theme data + inject schema via Theme App Extension
 * - read_reports: access Shopify Analytics for revenue attribution
 */
const REQUIRED_SCOPES = [
  'read_products',
  'write_products',
  'read_content',
  'read_themes',
  'write_themes',
  'read_reports',
].join(',');

const SHOPIFY_DOMAIN_RE = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i;

/* ─── Install entrypoint ──────────────────────────────────── */

/**
 * GET /auth/shopify?shop=store.myshopify.com
 * Validates shop param, generates nonce, stores it, redirects to Shopify authorize URL.
 */
export async function handleInstall(request, env) {
  const url = new URL(request.url);
  const shop = url.searchParams.get('shop');

  if (!shop || !validateShop(shop)) {
    return errorResponse('Invalid or missing shop parameter', 400);
  }

  const nonce = generateNonce();
  // Store nonce in KV with 10-minute TTL for callback verification
  await env.KV_SESSIONS.put(`nonce:${shop}`, nonce, { expirationTtl: KV_TTL.NONCE });

  const redirectUri = `${env.APP_URL}/auth/shopify/callback`;
  const installUrl =
    `https://${shop}/admin/oauth/authorize` +
    `?client_id=${env.SHOPIFY_API_KEY}` +
    `&scope=${REQUIRED_SCOPES}` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&state=${nonce}`;

  return redirect(installUrl);
}

/* ─── OAuth callback ──────────────────────────────────────── */

/**
 * GET /auth/shopify/callback?code=...&hmac=...&shop=...&state=...
 * Verifies HMAC + nonce, exchanges code for permanent access token,
 * stores session, registers webhooks, redirects to embedded app.
 */
export async function handleCallback(request, env, ctx) {
  const url = new URL(request.url);
  const shop = url.searchParams.get('shop');
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');

  // 1. Validate shop
  if (!shop || !validateShop(shop)) {
    return errorResponse('Invalid shop', 400);
  }

  // 2. Verify HMAC
  const hmacValid = await verifyOAuthHmac(url.search.slice(1), env.SHOPIFY_API_SECRET);
  if (!hmacValid) {
    return errorResponse('HMAC verification failed', 403);
  }

  // 3. Verify nonce (state) matches what we stored
  const storedNonce = await env.KV_SESSIONS.get(`nonce:${shop}`);
  if (!storedNonce || storedNonce !== state) {
    return errorResponse('Invalid state parameter', 403);
  }
  // Clean up nonce
  await env.KV_SESSIONS.delete(`nonce:${shop}`);

  // 4. Exchange code for offline access token
  if (!code) {
    return errorResponse('Missing authorization code', 400);
  }
  const tokenData = await exchangeCodeForToken(shop, code, env);
  if (!tokenData || !tokenData.access_token) {
    return errorResponse('Token exchange failed', 502);
  }

  // 5. Store session
  await createSession(shop, {
    accessToken: tokenData.access_token,
    scope: tokenData.scope,
    installedAt: new Date().toISOString(),
  }, env);

  // 5a. Fetch shop owner email for identity resolution + CRM enrollment.
  //     This is the ONLY moment we have both shop domain AND email —
  //     the event bus uses this to link the identities cross-node.
  let shopOwnerEmail = null;
  let shopName = null;
  try {
    const apiVersion = env.SHOPIFY_API_VERSION || DEFAULT_API_VERSION;
    const shopResp = await fetch(
      `https://${shop}/admin/api/${apiVersion}/shop.json`,
      { headers: { 'X-Shopify-Access-Token': tokenData.access_token } }
    );
    if (shopResp.ok) {
      const shopData = await shopResp.json();
      shopOwnerEmail = shopData?.shop?.email || shopData?.shop?.customer_email || null;
      shopName = shopData?.shop?.name || null;
      // Persist email in KV for downstream handlers (digest, notifications)
      // Encrypt PII before storage
      if (shopOwnerEmail) {
        let safeEmail = shopOwnerEmail;
        try {
          const { encryptPII } = await import('../../src/shared/pii-safe.mjs');
          safeEmail = await encryptPII(shopOwnerEmail, env.ENCRYPTION_KEY);
        } catch (encErr) {
          console.warn('[oauth] PII encryption unavailable — shop-email stored as plaintext. Ensure ENCRYPTION_KEY is set and pii-safe.mjs is accessible from the Shopify worker context.', encErr?.message);
        }
        await env.KV_SHOP_DATA.put(`shop-email:${shop}`, safeEmail, {
          expirationTtl: 365 * 24 * 3600,
        });
      }
    }
  } catch (e) {
    console.warn(`[oauth] Shop info fetch failed for ${shop}:`, e.message);
  }

  // 5b. Emit app_installed event to platform event bus (non-blocking)
  //     Now includes email for identity resolution (shop ↔ email linking)
  try {
    const { emitShopifyEvent, SHOPIFY_EVENTS } = await import('../platform/events.mjs');
    emitShopifyEvent(env, SHOPIFY_EVENTS.APP_INSTALLED, {
      scope: tokenData.scope,
      shopName,
    }, { shop, email: shopOwnerEmail }).catch(() => { }); /* silent: platform event bus */
  } catch { } // non-blocking

  // 6. Register webhooks (best-effort, don't block on failure)
  try {
    await registerWebhooks(shop, tokenData.access_token, env);
  } catch (err) {
    console.error(`[oauth] Webhook registration failed for ${shop}:`, err.message);
  }

  // 7. Auto-trigger first extraction so value appears within 60 seconds
  //    Uses dynamic import to avoid circular dependency (routes imports oauth)
  try {
    const { refreshShopData } = await import('../api/routes.mjs');
    ctx.waitUntil(
      refreshShopData(shop, { accessToken: tokenData.access_token }, env)
        .then(() => console.log(`[oauth] Auto-extraction complete for ${shop}`))
        .catch(err => console.error(`[oauth] Auto-extraction failed for ${shop}:`, err.message))
    );
    console.log(`[oauth] Auto-extraction triggered for ${shop}`);
  } catch (err) {
    console.error(`[oauth] Could not trigger auto-extraction:`, err.message);
  }

  // 8. Redirect to embedded app inside Shopify admin
  const rawHost = url.searchParams.get('host');
  // Validate host is a proper base64-encoded admin URL referencing this shop
  let validHost = '';
  if (rawHost) {
    try {
      const decoded = atob(rawHost);
      if (decoded.includes(shop)) validHost = rawHost;
    } catch { /* invalid base64 */ }
  }
  if (!validHost) validHost = btoa(`${shop}/admin`).replace(/=+$/, '');
  return redirect(
    `https://${shop}/admin/apps/${env.SHOPIFY_API_KEY}?host=${validHost}`
  );
}

/* ─── Token exchange ──────────────────────────────────────── */

export async function exchangeCodeForToken(shop, code, env) {
  const apiVersion = env.SHOPIFY_API_VERSION || DEFAULT_API_VERSION;
  const resp = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: env.SHOPIFY_API_KEY,
      client_secret: env.SHOPIFY_API_SECRET,
      code,
    }),
  });

  if (!resp.ok) {
    const text = await resp.text();
    console.error(`[oauth] Token exchange error (${resp.status}):`, text);
    return null;
  }

  return resp.json();
}

/* ─── Webhook registration ────────────────────────────────── */

const WEBHOOK_TOPICS = [
  'products/create',
  'products/update',
  'products/delete',
  'collections/update',
  'themes/update',
  'app/uninstalled',
];

export async function registerWebhooks(shop, accessToken, env) {
  const apiVersion = env.SHOPIFY_API_VERSION || DEFAULT_API_VERSION;
  const address = `${env.APP_URL}/webhooks/shopify`;
  const results = [];

  // First, list existing webhooks and delete ones for our address to avoid duplicates on re-install
  try {
    const listResp = await fetch(
      `https://${shop}/admin/api/${apiVersion}/webhooks.json`,
      { headers: { 'X-Shopify-Access-Token': accessToken } }
    );
    if (listResp.ok) {
      const existing = await listResp.json();
      for (const wh of (existing.webhooks || [])) {
        if (wh.address === address) {
          await fetch(
            `https://${shop}/admin/api/${apiVersion}/webhooks/${wh.id}.json`,
            { method: 'DELETE', headers: { 'X-Shopify-Access-Token': accessToken } }
          );
        }
      }
    }
  } catch (err) {
    console.warn(`[oauth] Failed to clean existing webhooks for ${shop}:`, err.message);
  }

  for (const topic of WEBHOOK_TOPICS) {
    const resp = await fetch(
      `https://${shop}/admin/api/${apiVersion}/webhooks.json`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Shopify-Access-Token': accessToken,
        },
        body: JSON.stringify({
          webhook: { topic, address, format: 'json' },
        }),
      }
    );
    results.push({ topic, status: resp.status, ok: resp.ok });
  }

  const failed = results.filter(r => !r.ok);
  if (failed.length > 0) {
    console.warn(`[oauth] ${failed.length}/${results.length} webhook registrations failed:`,
      failed.map(f => `${f.topic}(${f.status})`).join(', '));
  }

  // Store registration status
  await env.KV_SHOP_DATA.put(
    shopKey(shop, 'webhooks-registered'),
    JSON.stringify({ topics: WEBHOOK_TOPICS, registeredAt: new Date().toISOString(), results }),
    { expirationTtl: KV_TTL.PERSISTENT }
  );

  return results;
}

/* ─── Helpers ─────────────────────────────────────────────── */

export function validateShop(shop) {
  return typeof shop === 'string' && SHOPIFY_DOMAIN_RE.test(shop);
}

export function shopKey(shop, key) {
  return `shop:${shop}:${key}`;
}

export { REQUIRED_SCOPES, WEBHOOK_TOPICS };
