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
import { renderOnboarding }               from './onboarding/wizard.mjs';
import { isOnboardingComplete, getOnboardingState } from './onboarding/flow.mjs';
import { activateSubscription }           from './billing/subscription.mjs';
import { sendAllWeeklyDigests }           from './email/weekly-digest.mjs';
import { jsonResponse, htmlResponse, redirect, errorResponse, corsPreflightResponse } from './utils/response.mjs';
import { APP_NAME, planPricingSummary, TRIAL_DAYS, CRON } from './config/constants.mjs';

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
      // List all shop sessions (pattern: session:<shop>)
      const sessionList = await env.KV_SESSIONS.list({ prefix: 'session:' });
      const shops = sessionList.keys
        .map(k => k.name.replace('session:', ''))
        .filter(Boolean);

      console.log(`[cron] Found ${shops.length} shops with active sessions`);

      let extracted = 0;
      let skipped = 0;

      for (const shop of shops) {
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
        ctx.waitUntil(sendAllWeeklyDigests(env));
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
      shop, session.accessToken, chargeId, planId || 'starter', env
    );
    if (result?.activated) {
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
<p>Last updated: ${new Date().toISOString().split('T')[0]}</p>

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
<p>Last updated: ${new Date().toISOString().split('T')[0]}</p>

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
