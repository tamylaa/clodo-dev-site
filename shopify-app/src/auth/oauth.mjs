/**
 * Shopify OAuth 2.0 flow — install URL generation, callback handling,
 * code-for-token exchange, and post-install webhook registration.
 */

import { verifyOAuthHmac, generateNonce } from '../utils/crypto.mjs';
import { redirect, errorResponse } from '../utils/response.mjs';
import { createSession, getSession } from './session.mjs';
import { KV_TTL } from '../config/constants.mjs';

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
  const host = url.searchParams.get('host') || btoa(`${shop}/admin`).replace(/=+$/, '');
  return redirect(
    `https://${shop}/admin/apps/${env.SHOPIFY_API_KEY}?host=${host}`
  );
}

/* ─── Token exchange ──────────────────────────────────────── */

export async function exchangeCodeForToken(shop, code, env) {
  const apiVersion = env.SHOPIFY_API_VERSION || '2024-01';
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
  const apiVersion = env.SHOPIFY_API_VERSION || '2024-01';
  const address = `${env.APP_URL}/webhooks/shopify`;
  const results = [];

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
