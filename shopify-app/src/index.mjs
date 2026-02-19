/**
 * Shopify SEO App — Cloudflare Worker entry point.
 *
 * Routes:
 *   GET  /health                    → health check
 *   GET  /auth/shopify              → begin OAuth install flow
 *   GET  /auth/shopify/callback     → OAuth callback
 *   POST /webhooks/shopify          → Shopify webhooks (HMAC verified)
 *   POST /gdpr/*                    → Mandatory GDPR endpoints
 *   GET  /                          → Embedded app HTML (via App Bridge)
 *   GET  /shopify/api/*             → API routes (session token auth)
 *   POST /shopify/api/*             → API routes (session token auth)
 *   OPTIONS *                       → CORS preflight
 */

import { handleInstall, handleCallback }  from './auth/oauth.mjs';
import { getSession }                     from './auth/session.mjs';
import { handleWebhook }                  from './webhooks/handler.mjs';
import { handleGdprRequest }              from './gdpr/endpoints.mjs';
import { handleApiRequest }               from './api/routes.mjs';
import { renderAppShell }                 from './frontend/app-shell.mjs';
import { jsonResponse, htmlResponse, redirect, errorResponse, corsPreflightResponse } from './utils/response.mjs';

export default {
  async fetch(request, env, ctx) {
    const url    = new URL(request.url);
    const path   = url.pathname;
    const method = request.method;

    try {
      // ── CORS preflight ──────────────────────
      if (method === 'OPTIONS') {
        return corsPreflightResponse();
      }

      // ── Health check ────────────────────────
      if (path === '/health') {
        return jsonResponse({ status: 'ok', worker: 'shopify-seo-app', ts: Date.now() });
      }

      // ── OAuth flow ──────────────────────────
      if (path === '/auth/shopify') {
        return handleInstall(request, env);
      }
      if (path === '/auth/shopify/callback') {
        return handleCallback(request, env);
      }

      // ── Webhooks ────────────────────────────
      if (path === '/webhooks/shopify' || path.startsWith('/webhooks/shopify/')) {
        return handleWebhook(request, env, ctx);
      }

      // ── GDPR mandatory endpoints ───────────
      if (path.startsWith('/gdpr/')) {
        return handleGdprRequest(request, env);
      }

      // ── Embedded app (HTML shell) ──────────
      if (path === '/' || path === '/shopify/app') {
        return serveApp(url, env);
      }

      // ── API routes ─────────────────────────
      if (path.startsWith('/shopify/api/')) {
        return handleApiRequest(request, env, ctx);
      }

      // ── 404 ────────────────────────────────
      return errorResponse('Not found', 404);

    } catch (err) {
      console.error(`[shopify-app] ${method} ${path} error:`, err.message, err.stack);
      return errorResponse(err.message || 'Internal server error', err.status || 500);
    }
  },
};

/**
 * Serve the embedded app HTML.
 * If the shop doesn't have a session, redirect to OAuth install.
 */
async function serveApp(url, env) {
  const shop = url.searchParams.get('shop');
  if (!shop) {
    return htmlResponse(
      '<html><body><h2>Missing shop parameter</h2>' +
      '<p>This app must be opened from the Shopify admin.</p></body></html>',
      400
    );
  }

  // Check if shop has completed OAuth
  const session = await getSession(shop, env);
  if (!session) {
    return redirect(`/auth/shopify?shop=${encodeURIComponent(shop)}`);
  }

  return htmlResponse(renderAppShell(shop, env));
}
