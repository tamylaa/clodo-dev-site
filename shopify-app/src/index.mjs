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

import { handleInstall, handleCallback, shopKey }  from './auth/oauth.mjs';
import { getSession }                     from './auth/session.mjs';
import { handleWebhook }                  from './webhooks/handler.mjs';
import { handleGdprRequest }              from './gdpr/endpoints.mjs';
import { handleApiRequest, refreshShopData } from './api/routes.mjs';
import { renderAppShell }                 from './frontend/app-shell.mjs';
import { renderLandingPage }              from './frontend/landing-page.mjs';
import { OG_IMAGE_SVG }                  from './frontend/og-image.mjs';
import { renderOnboarding }               from './onboarding/wizard.mjs';
import { isOnboardingComplete, getOnboardingState } from './onboarding/flow.mjs';
import { activateSubscription }           from './billing/subscription.mjs';
import { sendAllWeeklyDigests }           from './email/weekly-digest.mjs';
import { jsonResponse, htmlResponse, redirect, errorResponse, corsPreflightResponse } from './utils/response.mjs';
import { APP_NAME, planPricingSummary, TRIAL_DAYS, CRON, POLICY_LAST_UPDATED } from './config/constants.mjs';

export default {
  async fetch(request, env, ctx) {
    const url    = new URL(request.url);
    const path   = url.pathname;
    const method = request.method;

    try {
      // ── CORS preflight ──────────────────────
      if (method === 'OPTIONS') {
        return corsPreflightResponse(request);
      }

      // ── Health check ────────────────────────
      if (path === '/health') {
        return jsonResponse({ status: 'ok', worker: 'shopify-seo-app', ts: Date.now() });
      }
 
      // ── Admin status (admin token required) ──
      if (path === '/admin/status') {
        const authHeader = request.headers.get('Authorization') || '';
        const token = authHeader.replace('Bearer ', '');
        if (!token || token !== env.ADMIN_TOKEN) {
          return errorResponse('Unauthorized', 401);
        }
        return handleAdminStatus(env);
      }

      // ── OAuth flow ──────────────────────────
      if (path === '/auth/shopify') {
        return handleInstall(request, env);
      }
      if (path === '/auth/shopify/callback') {
        return handleCallback(request, env, ctx);
      }

      // ── Webhooks ────────────────────────────
      if (path === '/webhooks/shopify' || path.startsWith('/webhooks/shopify/')) {
        return handleWebhook(request, env, ctx);
      }

      // ── GDPR mandatory endpoints ───────────
      if (path.startsWith('/gdpr/')) {
        return handleGdprRequest(request, env);
      }

      // ── Billing callback (charge approval) ──
      if (path === '/billing/callback') {
        return handleBillingCallback(url, env);
      }

      // ── Public landing page ─────────────────
      if (path === '/landing') {
        return htmlResponse(renderLandingPage(env.APP_URL || url.origin));
      }

      // ── OG image (social sharing preview) ──
      if (path === '/og-image.png') {
        return new Response(OG_IMAGE_SVG, {
          headers: {
            'Content-Type': 'image/svg+xml',
            'Cache-Control': 'public, max-age=86400',
          },
        });
      }

      // ── Public share pages (no auth) ────────
      if (path.startsWith('/share/')) {
        const shareId = path.replace('/share/', '');
        const { handleViewShare } = await import('./sharing/share-links.mjs');
        return handleViewShare(shareId, env);
      }

      // ── Privacy / TOS pages ────────────────
      if (path === '/privacy') {
        return htmlResponse(renderPrivacyPolicy(env));
      }
      if (path === '/terms') {
        return htmlResponse(renderTermsOfService(env));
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

  /**
   * Scheduled cron handler — triggers data extraction for all active shops.
   * Configure in wrangler.toml [triggers] crons.
   *
   * Iterates shops with active sessions / subscriptions, merges with their
   * extraction frequency setting, and runs refreshShopData for eligible shops.
   */
  async scheduled(event, env, ctx) {
    console.log('[cron] Scheduled extraction triggered at', new Date().toISOString());

    try {
      // List all Shopify shop sessions (pattern: shop-session:<shop>)
      const sessionList = await env.KV_SESSIONS.list({ prefix: 'shop-session:' });
      const shops = sessionList.keys
        .map(k => k.name.replace('shop-session:', ''))
        .filter(Boolean);

      console.log(`[cron] Found ${shops.length} shops with active sessions`);

      // Subrequest budget: CF Workers allow 1,000 subrequests per invocation.
      // Each shop refresh makes ~5-10 API calls. Cap at 80 shops per cron tick
      // to stay safely under the limit. Remaining shops process next cron tick.
      const MAX_SHOPS_PER_CRON = 80;
      let extracted = 0;
      let skipped = 0;

      for (const shop of shops) {
        if (extracted >= MAX_SHOPS_PER_CRON) {
          console.log(`[cron] Subrequest budget reached (${MAX_SHOPS_PER_CRON} shops). Remaining shops deferred to next cron.`);
          break;
        }
        try {
          // Load settings to check extraction frequency
          const settingsRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'settings'));
          const settings = settingsRaw ? JSON.parse(settingsRaw) : {};
          const frequency = settings.extractionFrequency || 'daily';

          // Check last extraction time
          const statusRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'extraction-status'));
          const status = statusRaw ? JSON.parse(statusRaw) : null;

          if (status?.status === 'running') {
            skipped++;
            continue;
          }

          // Skip weekly shops if it's not the configured day (default: Sunday cron)
          if (frequency === 'weekly') {
            const day = new Date().getUTCDay();
            if (day !== 0) { // 0 = Sunday
              skipped++;
              continue;
            }
          }

          // Skip if extracted within the minimum interval (23 hours for daily)
          if (status?.completedAt) {
            const elapsed = Date.now() - new Date(status.completedAt).getTime();
            const minInterval = frequency === 'daily' ? CRON.DAILY_MIN_INTERVAL_MS : CRON.WEEKLY_MIN_INTERVAL_MS;
            if (elapsed < minInterval) {
              skipped++;
              continue;
            }
          }

          // Get session for access token
          const session = await getSession(shop, env);
          if (!session?.accessToken) {
            console.warn(`[cron] No valid session for ${shop}, skipping`);
            skipped++;
            continue;
          }

          // Run extraction in background
          ctx.waitUntil(refreshShopData(shop, session, env));
          extracted++;

        } catch (shopErr) {
          console.error(`[cron] Error processing ${shop}:`, shopErr.message);
        }
      }

      console.log(`[cron] Extraction triggered for ${extracted} shops, skipped ${skipped}`);

      // ── Weekly digest (Monday 08:00 UTC cron or any Monday daily run) ──
      const now = new Date();
      if (now.getUTCDay() === 1) {
        console.log('[cron] Monday detected — dispatching weekly digests');
        ctx.waitUntil(
          sendAllWeeklyDigests(env).then(async (digestResult) => {
            try {
              const { emitShopifyEvent, SHOPIFY_EVENTS } = await import('./platform/events.mjs');
              await emitShopifyEvent(env, SHOPIFY_EVENTS.WEEKLY_DIGEST_SENT, {
                count: digestResult?.sent || 0,
              }, { shop: 'system' });
            } catch {} // non-blocking
          })
        );
      }
    } catch (err) {
      console.error('[cron] Scheduled extraction failed:', err.message);
    }
  },
};

/**
 * Serve the embedded app HTML.
 * If the shop doesn't have a session, redirect to OAuth install.
 * If onboarding isn't complete, render the onboarding wizard.
 */
async function serveApp(url, env) {
  const shop = url.searchParams.get('shop');
  const host = url.searchParams.get('host');

  if (!shop) {
    // App Bridge v4 embedded apps may load without ?shop= on direct navigation.
    // If host param is available, decode it to get the shop domain.
    if (host) {
      try {
        const decoded = atob(host);
        const match = decoded.match(/([a-zA-Z0-9-]+\.myshopify\.com)/);
        if (match) {
          return redirect(`${url.pathname}?shop=${encodeURIComponent(match[1])}&host=${encodeURIComponent(host)}`);
        }
      } catch { /* invalid base64, fall through */ }
    }
    return htmlResponse(
      '<html><body><h2>Missing shop parameter</h2>' +
      '<p>This app must be opened from the Shopify admin.</p></body></html>',
      400
    );
  }

  // Validate shop domain format
  if (!/^[a-zA-Z0-9][a-zA-Z0-9-]*\.myshopify\.com$/.test(shop)) {
    return errorResponse('Invalid shop domain', 400);
  }

  // Check if shop has completed OAuth
  const session = await getSession(shop, env);
  if (!session) {
    return redirect(`/auth/shopify?shop=${encodeURIComponent(shop)}`);
  }

  // Check if onboarding is complete
  const onboardingDone = await isOnboardingComplete(shop, env);
  if (!onboardingDone) {
    const state = await getOnboardingState(shop, env);
    return htmlResponse(renderOnboarding(shop, state, env));
  }

  return htmlResponse(renderAppShell(shop, env));
}

/**
 * Handle billing callback after Shopify charge approval.
 * Shopify redirects here with ?charge_id=...&shop=...
 */
async function handleBillingCallback(url, env) {
  const chargeId = url.searchParams.get('charge_id');
  const shop = url.searchParams.get('shop');
  const planId = url.searchParams.get('plan');

  if (!chargeId || !shop) {
    return errorResponse('Missing charge_id or shop', 400);
  }

  // Get the session for access token
  const session = await getSession(shop, env);
  if (!session) {
    return redirect(`/auth/shopify?shop=${encodeURIComponent(shop)}`);
  }

  try {
    const result = await activateSubscription(
      shop, session.accessToken, parseInt(chargeId, 10) || chargeId, planId || 'starter', env
    );
    if (result?.activated) {
      // Emit plan upgrade event (non-blocking)
      try {
        const { emitShopifyEvent, SHOPIFY_EVENTS } = await import('./platform/events.mjs');
        emitShopifyEvent(env, SHOPIFY_EVENTS.PLAN_UPGRADED, {
          plan: planId || 'starter', shop,
        }, { shop, planId: planId || 'starter' }).catch(() => {}); /* silent: platform event bus */
      } catch {} // non-blocking
      // Redirect back to the app
      return redirect(`/shopify/app?shop=${encodeURIComponent(shop)}`);
    }
    // Charge was declined or in unexpected state
    return redirect(`/shopify/app?shop=${encodeURIComponent(shop)}&billing=declined`);
  } catch (err) {
    console.error(`[billing] Activation failed for ${shop}:`, err.message);
    return redirect(`/shopify/app?shop=${encodeURIComponent(shop)}&billing=error`);
  }
}

/* ─── Static pages ───────────────────────────────────────── */

function renderPrivacyPolicy(env) {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Privacy Policy — ${APP_NAME}</title>
<style>body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:700px;margin:2rem auto;padding:0 1rem;line-height:1.7;color:#202223}h1{margin-bottom:.5rem}h2{margin-top:2rem;color:#6d7175;font-size:1.1rem}p,ul{margin:.75rem 0}</style>
</head><body>
<h1>Privacy Policy</h1>
<p>Last updated: ${POLICY_LAST_UPDATED}</p>

<h2>What data we collect</h2>
<p>${APP_NAME} accesses the following data from your Shopify store:</p>
<ul>
  <li><strong>Product catalog data</strong> — titles, descriptions, handles, images, and meta fields for SEO analysis.</li>
  <li><strong>Content pages</strong> — page titles, content, and meta tags.</li>
  <li><strong>Theme data</strong> — theme name and asset metadata (no customer-facing content).</li>
</ul>
<p>If you connect Google Search Console, we also access your site's search performance data (clicks, impressions, average position, queries).</p>

<h2>How we use your data</h2>
<p>We use your store data exclusively to generate SEO health scores, identify optimization opportunities, generate AI-powered content improvements, test page performance, generate schema markup, and track the impact of content changes over time. Product and page content may be sent to AI providers (Anthropic, OpenAI) for analysis — this data is processed but not stored by AI providers. We do not sell, share, or use your data for advertising purposes.</p>

<h2>Data storage and retention</h2>
<p>Your data is stored on Cloudflare's global network (Workers KV and R2) and is encrypted at rest. Data is retained for the duration of your subscription plus 30 days after cancellation. You can request immediate deletion at any time.</p>

<h2>Customer data</h2>
<p>We do <strong>not</strong> access, collect, or store any of your customers' personal data. Our app only reads your product catalog and content data for SEO analysis.</p>

<h2>GDPR compliance</h2>
<p>We support all mandatory Shopify GDPR webhooks: customer data requests, customer erasure, and shop data erasure. Since we do not collect customer data, customer-related requests are acknowledged without action.</p>

<h2>Data deletion</h2>
<p>When you uninstall the app, all associated data (analytics, snapshots, settings) is automatically deleted within 48 hours. You can also request manual deletion by contacting us.</p>

<h2>Contact</h2>
<p>For privacy questions, contact us at the email provided in your Shopify partner account.</p>
</body></html>`;
}

function renderTermsOfService(env) {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Terms of Service — ${APP_NAME}</title>
<style>body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:700px;margin:2rem auto;padding:0 1rem;line-height:1.7;color:#202223}h1{margin-bottom:.5rem}h2{margin-top:2rem;color:#6d7175;font-size:1.1rem}p,ul{margin:.75rem 0}</style>
</head><body>
<h1>Terms of Service</h1>
<p>Last updated: ${POLICY_LAST_UPDATED}</p>

<h2>Service description</h2>
<p>${APP_NAME} is a Shopify app that provides comprehensive SEO optimization including: health scoring, deep page crawling audits, AI-powered content rewrites, Core Web Vitals testing, JSON-LD schema generation, conversational AI SEO assistant, recommendation tracking with impact measurement, and Google Search Console integration.</p>

<h2>Subscription and billing</h2>
<p>The app offers three plans: ${planPricingSummary()}. All plans include a ${TRIAL_DAYS}-day free trial. Billing is handled through Shopify's recurring charge system. You can cancel at any time through the Shopify admin.</p>

<h2>Service availability</h2>
<p>We strive for 99.9% uptime but do not guarantee uninterrupted service. We are not liable for SEO outcomes, ranking changes, or business losses resulting from use of the app.</p>

<h2>Data and intellectual property</h2>
<p>You retain all rights to your store data. We retain rights to our analysis algorithms, scoring models, and recommendation engine. Aggregated, anonymized insights may be used to improve our service.</p>

<h2>Acceptable use</h2>
<p>You agree not to reverse-engineer the app, use it to scrape or spam, or violate Shopify's Terms of Service.</p>

<h2>Limitation of liability</h2>
<p>Our total liability is limited to the fees you've paid in the 3 months preceding any claim. We are not liable for indirect, incidental, or consequential damages.</p>

<h2>Termination</h2>
<p>Either party may terminate at any time. Upon termination, your data will be deleted per our Privacy Policy.</p>
</body></html>`;
}

/**
 * Admin status endpoint — operational visibility into the Shopify worker.
 * Shows: active shops, subscription tiers, extraction status, session health.
 */
async function handleAdminStatus(env) {
  const result = {
    worker: 'shopify-seo-app',
    ts: new Date().toISOString(),
    shops: [],
    summary: { total: 0, active: 0, stale: 0, extractionRunning: 0 },
  };

  try {
    // List all shop sessions
    const sessionList = await env.KV_SESSIONS.list({ prefix: 'shop-session:' });
    result.summary.total = sessionList.keys.length;

    for (const key of sessionList.keys) {
      const shop = key.name.replace('shop-session:', '');
      const shopInfo = { shop, hasSession: true };

      // Extraction status
      const statusRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'extraction-status'));
      if (statusRaw) {
        const status = JSON.parse(statusRaw);
        shopInfo.extraction = {
          status: status.status,
          completedAt: status.completedAt || null,
          lastError: status.error || null,
        };
        if (status.status === 'running') result.summary.extractionRunning++;
      }

      // Stale flag
      const stale = await env.KV_SHOP_DATA.get(shopKey(shop, 'data-stale'));
      shopInfo.isStale = stale === 'true';
      if (shopInfo.isStale) result.summary.stale++;

      // Email (if captured during install)
      const email = await env.KV_SHOP_DATA.get(`shop-email:${shop}`);
      shopInfo.ownerEmail = email || null;

      // Uninstalled flag
      const uninstalled = await env.KV_SHOP_DATA.get(shopKey(shop, 'uninstalled'));
      shopInfo.uninstalled = !!uninstalled;

      if (!shopInfo.uninstalled) result.summary.active++;

      result.shops.push(shopInfo);
    }
  } catch (e) {
    result.error = e.message;
  }

  return jsonResponse(result);
}
