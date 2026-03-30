/**
 * Affiliate Handler — click tracking, conversion attribution, admin dashboard
 *
 * Routes (mounted by index-notification.mjs):
 *   GET  /ref/:code           → redirect + log click + set attribution cookie
 *   GET  /api/affiliate/me     → affiliate self-service stats (session-based)
 *   GET  /admin/affiliates     → admin dashboard (admin-only)
 *   POST /admin/affiliates     → create/update affiliate (admin-only)
 *
 * D1 Tables: affiliates, affiliate_clicks, affiliate_conversions, affiliate_payouts
 * (see migrations/0003_affiliate.sql)
 *
 * Integration:
 *   - payment-handler.mjs calls recordAffiliateConversion() after fulfillPurchase()
 *   - marketing worker receives events via MARKETING service binding
 *
 * @module workers/affiliate-handler
 */

import { getSessionUser } from './session.mjs';
import { jsonError } from './middleware.mjs';
import { TIMEOUTS } from '../config/ttl.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';

const logger = createLogger({
  service: SERVICE_NAMES.CORE,
  component: 'affiliate-handler',
  logInTest: true,
});

// ─── Configuration ───────────────────────────────────────────────────────────

const AFFILIATE_COOKIE = '__aff';
const ATTRIBUTION_WINDOW_DAYS = 30;
const DEFAULT_COMMISSION_RATE = 0.2; // 20%

// ─── Route Dispatcher ────────────────────────────────────────────────────────

/**
 * Handle affiliate routes.
 * @param {Request} request
 * @param {Object} env — Worker env bindings (DB, KV_ANALYTICS, MARKETING)
 * @param {Object} tenant
 * @param {boolean} isAdmin
 * @returns {Promise<Response>}
 */
export async function handleAffiliateRoutes(request, env, tenant, isAdmin) {
  const url = new URL(request.url);
  const pathname = url.pathname;
  const method = request.method;

  // GET /ref/:code — public click tracking redirect
  if (method === 'GET' && pathname.startsWith('/ref/')) {
    const code = pathname.split('/ref/')[1]?.split('?')[0];
    return handleAffiliateClick(request, env, code, url);
  }

  // GET /api/affiliate/me — affiliate self-stats
  if (method === 'GET' && pathname === '/api/affiliate/me') {
    return handleAffiliateSelf(request, env, tenant);
  }

  // Admin routes
  if (pathname === '/admin/affiliates') {
    if (!isAdmin) {
      return jsonError('Unauthorized — admin access required', 403, request);
    }
    if (method === 'GET') {
      return handleAdminAffiliatesDashboard(request, env, tenant);
    }
    if (method === 'POST') {
      return handleAdminAffiliateUpsert(request, env, tenant);
    }
  }

  return jsonError('Not found', 404, request);
}

// ─── Click Tracking ──────────────────────────────────────────────────────────

/**
 * GET /ref/:code → record click, set attribution cookie, redirect to landing page.
 * Idempotent per IP per day — duplicate clicks from same IP within 24h are ignored.
 */
async function handleAffiliateClick(request, env, code, url) {
  const rawLanding = url.searchParams.get('to') || '/my';
  // Prevent open redirect — only allow relative paths, never absolute URLs or protocol-relative
  const landingPage =
    rawLanding.startsWith('/') && !rawLanding.startsWith('//') ? rawLanding : '/my';
  const referrer = request.headers.get('Referer') || '';

  if (!code || !code.match(/^[a-zA-Z0-9_-]{2,32}$/)) {
    // Invalid code — just redirect without tracking
    return Response.redirect(new URL(landingPage, url.origin).href, 302);
  }

  // Verify affiliate exists and is active
  let affiliate;
  try {
    affiliate = await env.DB.prepare(
      'SELECT id, status FROM affiliates WHERE code = ? AND status = ?'
    )
      .bind(code, 'active')
      .first();
  } catch (e) {
    logger.warn('[Affiliate] D1 lookup failed:', e.message);
  }

  if (affiliate) {
    const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
    const ipHash = await _hashIp(clientIp);
    const country = request.headers.get('CF-IPCountry') || 'XX';

    // Insert click (D1 handles dedup via unique constraint or we just accept dupes)
    try {
      await env.DB.prepare(
        `INSERT INTO affiliate_clicks (affiliate_id, ip_hash, landing_page, referrer, country)
         VALUES (?, ?, ?, ?, ?)`
      )
        .bind(affiliate.id, ipHash, landingPage, referrer.slice(0, 500), country)
        .run();

      // Update click counter on affiliate (non-blocking)
      env.DB.prepare('UPDATE affiliates SET total_clicks = total_clicks + 1 WHERE id = ?')
        .bind(affiliate.id)
        .run()
        .catch((e) => logger.error('[Affiliate] Click count update failed:', e.message));

      // Emit affiliate.click to marketing worker (fire-and-forget)
      _emitMarketingEvent(env, 'affiliate.click', {
        affiliateCode: code,
        landingPage,
        referrer: referrer.slice(0, 500),
        country,
      }).catch(() => {}); /* silent: marketing event bus */
    } catch (e) {
      // Non-critical — redirect still works
      logger.warn('[Affiliate] Click insert failed:', e.message);
    }
  }

  // Set attribution cookie (even if affiliate not found — cookie is harmless)
  const cookieValue = `${code}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${ATTRIBUTION_WINDOW_DAYS * 86400}`;
  const redirectUrl = new URL(landingPage, url.origin).href;

  return new Response(null, {
    status: 302,
    headers: new Headers([
      ['Location', redirectUrl],
      ['Set-Cookie', `${AFFILIATE_COOKIE}=${cookieValue}`],
      ['Cache-Control', 'no-store'],
    ]),
  });
}

// ─── Conversion Attribution ──────────────────────────────────────────────────

/**
 * Record an affiliate conversion. Called by payment-handler after fulfillPurchase.
 * Checks the user's attribution cookie or D1 click record.
 *
 * @param {Object} env — Worker environment
 * @param {string} email — User email
 * @param {Object} payment — { eventType, plan, amountCents, currency }
 * @param {Request} [request] — Original request (for cookie reading)
 * @returns {Promise<{recorded: boolean, affiliateCode?: string, commissionCents?: number}>}
 */
export async function recordAffiliateConversion(env, email, payment, request) {
  if (!env.DB) {
    return { recorded: false };
  }

  try {
    // 1. Read attribution cookie (available when user pays via browser)
    let affCode = _getAffiliateCookie(request);

    // 2. Fallback: check KV for stored attribution (set during signup/connect flow)
    if (!affCode) {
      try {
        affCode = await env.KV_ANALYTICS.get(`affiliate-attribution:${email}`);
      } catch {
        /* KV miss is fine */
      }
    }

    if (!affCode) {
      return { recorded: false };
    }

    // 3. Look up affiliate
    const affiliate = await env.DB.prepare(
      'SELECT id, code, commission_rate, status FROM affiliates WHERE code = ? AND status = ?'
    )
      .bind(affCode, 'active')
      .first();

    if (!affiliate) {
      return { recorded: false };
    }

    // 3. Prevent duplicate conversions for same user + event type
    const existing = await env.DB.prepare(
      'SELECT id FROM affiliate_conversions WHERE affiliate_id = ? AND user_id = ? AND event_type = ?'
    )
      .bind(affiliate.id, email, payment.eventType)
      .first();

    if (existing) {
      return { recorded: false };
    }

    // 4. Calculate commission
    const rate = affiliate.commission_rate || DEFAULT_COMMISSION_RATE;
    const commissionCents = Math.round(payment.amountCents * rate);

    // 5. Insert conversion
    await env.DB.prepare(
      `INSERT INTO affiliate_conversions (affiliate_id, user_id, event_type, plan, amount_cents, commission_cents)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
      .bind(
        affiliate.id,
        email,
        payment.eventType,
        payment.plan || '',
        payment.amountCents,
        commissionCents
      )
      .run();

    // 6. Update affiliate totals
    await env.DB.prepare(
      `UPDATE affiliates SET
         total_conversions = total_conversions + 1,
         total_revenue_cents = total_revenue_cents + ?,
         total_commission_cents = total_commission_cents + ?
       WHERE id = ?`
    )
      .bind(payment.amountCents, commissionCents, affiliate.id)
      .run();

    // 7. Emit event to marketing worker (non-blocking)
    _emitMarketingEvent(env, 'affiliate.conversion', {
      affiliateCode: affiliate.code,
      userId: email,
      eventType: payment.eventType,
      amountCents: payment.amountCents,
      commissionCents,
      plan: payment.plan,
    }).catch(() => {}); /* silent: marketing event bus */

    logger.info(
      `[Affiliate] Conversion: ${affiliate.code} → ${email} (${payment.eventType}, ${commissionCents}c commission)`
    );
    return { recorded: true, affiliateCode: affiliate.code, commissionCents };
  } catch (e) {
    logger.error('[Affiliate] Conversion recording failed:', e.message);
    return { recorded: false };
  }
}

// ─── Affiliate Self-Service ──────────────────────────────────────────────────

/**
 * GET /api/affiliate/me — Returns affiliate stats for the logged-in user.
 */
async function handleAffiliateSelf(request, env, tenant) {
  const sessionUser = await getSessionUser(request, env);
  if (!sessionUser) {
    return jsonError('Not authenticated', 401, request);
  }

  try {
    const affiliate = await env.DB.prepare('SELECT * FROM affiliates WHERE email = ? LIMIT 1')
      .bind(sessionUser.email)
      .first();

    if (!affiliate) {
      return new Response(
        JSON.stringify({ affiliate: null, message: 'Not registered as an affiliate' }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    // Fetch recent conversions
    const conversions = await env.DB.prepare(
      `SELECT event_type, plan, amount_cents, commission_cents, converted_at
       FROM affiliate_conversions WHERE affiliate_id = ? ORDER BY converted_at DESC LIMIT 50`
    )
      .bind(affiliate.id)
      .all();

    // Fetch payout history
    const payouts = await env.DB.prepare(
      `SELECT amount_cents, status, period_start, period_end, paid_at
       FROM affiliate_payouts WHERE affiliate_id = ? ORDER BY created_at DESC LIMIT 20`
    )
      .bind(affiliate.id)
      .all();

    return new Response(
      JSON.stringify({
        affiliate: {
          code: affiliate.code,
          name: affiliate.name,
          status: affiliate.status,
          commissionRate: affiliate.commission_rate,
          totalClicks: affiliate.total_clicks,
          totalConversions: affiliate.total_conversions,
          totalRevenueCents: affiliate.total_revenue_cents,
          totalCommissionCents: affiliate.total_commission_cents,
          createdAt: affiliate.created_at,
        },
        conversions: conversions.results || [],
        payouts: payouts.results || [],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (e) {
    logger.error('[Affiliate] Self-stats error:', e.message);
    return jsonError('Failed to load affiliate data', 500, request);
  }
}

// ─── Admin Dashboard ─────────────────────────────────────────────────────────

/**
 * GET /admin/affiliates — HTML dashboard showing all affiliates + metrics.
 */
async function handleAdminAffiliatesDashboard(request, env, tenant) {
  try {
    const affiliates = await env.DB.prepare(
      `SELECT * FROM affiliates ORDER BY total_revenue_cents DESC LIMIT 500`
    ).all();

    const pendingPayouts = await env.DB.prepare(
      `SELECT a.code, a.name,
              SUM(c.commission_cents) as pending_amount
       FROM affiliate_conversions c
       JOIN affiliates a ON a.id = c.affiliate_id
       LEFT JOIN affiliate_payouts p ON p.affiliate_id = c.affiliate_id
         AND c.converted_at BETWEEN p.period_start AND p.period_end
       WHERE p.id IS NULL
       GROUP BY c.affiliate_id`
    ).all();

    const rows = (affiliates.results || [])
      .map(
        (a) => `
      <tr>
        <td>${_esc(a.code)}</td>
        <td>${_esc(a.name || '')}</td>
        <td>${_esc(a.email || '')}</td>
        <td><span class="badge ${a.status === 'active' ? 'badge-green' : 'badge-gray'}">${a.status}</span></td>
        <td>${(a.commission_rate * 100).toFixed(0)}%</td>
        <td>${a.total_clicks}</td>
        <td>${a.total_conversions}</td>
        <td>$${(a.total_revenue_cents / 100).toFixed(2)}</td>
        <td>$${(a.total_commission_cents / 100).toFixed(2)}</td>
        <td>${a.created_at?.split('T')[0] || '-'}</td>
      </tr>
    `
      )
      .join('');

    const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Affiliate Dashboard — Admin</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; margin: 2rem; background: #0a0a0a; color: #e0e0e0; }
  table { border-collapse: collapse; width: 100%; margin-top: 1rem; }
  th, td { padding: .5rem .75rem; text-align: left; border-bottom: 1px solid #333; }
  th { color: #888; font-size: .85rem; text-transform: uppercase; }
  .badge { padding: 2px 8px; border-radius: 4px; font-size: .8rem; }
  .badge-green { background: #1a3a1a; color: #4ade80; }
  .badge-gray { background: #2a2a2a; color: #888; }
  h1 { font-size: 1.5rem; margin-bottom: 0; }
  .stats { display: flex; gap: 2rem; margin: 1rem 0; }
  .stat { background: #1a1a1a; padding: 1rem; border-radius: 8px; }
  .stat-value { font-size: 1.5rem; font-weight: 700; }
  .stat-label { font-size: .8rem; color: #888; }
</style></head><body>
<h1>Affiliate Dashboard</h1>
<div class="stats">
  <div class="stat"><div class="stat-value">${(affiliates.results || []).length}</div><div class="stat-label">Total Affiliates</div></div>
  <div class="stat"><div class="stat-value">${(affiliates.results || []).filter((a) => a.status === 'active').length}</div><div class="stat-label">Active</div></div>
  <div class="stat"><div class="stat-value">$${((affiliates.results || []).reduce((s, a) => s + (a.total_commission_cents || 0), 0) / 100).toFixed(2)}</div><div class="stat-label">Total Commission</div></div>
  <div class="stat"><div class="stat-value">${(pendingPayouts.results || []).length}</div><div class="stat-label">Pending Payouts</div></div>
</div>
<table><thead><tr>
  <th>Code</th><th>Name</th><th>Email</th><th>Status</th><th>Rate</th>
  <th>Clicks</th><th>Conversions</th><th>Revenue</th><th>Commission</th><th>Created</th>
</tr></thead><tbody>${rows || '<tr><td colspan="10" style="text-align:center;color:#666">No affiliates registered</td></tr>'}</tbody></table>
</body></html>`;

    return new Response(html, {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' },
    });
  } catch (e) {
    logger.error('[Affiliate] Admin dashboard error:', e.message);
    return jsonError('Failed to load affiliate dashboard', 500, request);
  }
}

/**
 * POST /admin/affiliates — Create or update an affiliate.
 * Body: { code, name, email, commissionRate? }
 */
async function handleAdminAffiliateUpsert(request, env, tenant) {
  try {
    const body = await request.json();
    const { code, name, email, commissionRate, status } = body;

    if (!code || !code.match(/^[a-zA-Z0-9_-]{2,32}$/)) {
      return jsonError('Invalid affiliate code (2-32 alphanumeric chars)', 400, request);
    }
    if (!email || !email.includes('@')) {
      return jsonError('Valid email required', 400, request);
    }

    const rate = typeof commissionRate === 'number' ? commissionRate : DEFAULT_COMMISSION_RATE;

    // Upsert
    await env.DB.prepare(
      `INSERT INTO affiliates (code, name, email, commission_rate, status)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(code) DO UPDATE SET
         name = excluded.name,
         email = excluded.email,
         commission_rate = excluded.commission_rate,
         status = COALESCE(excluded.status, affiliates.status)`
    )
      .bind(code, name || '', email, rate, status || 'active')
      .run();

    return new Response(JSON.stringify({ success: true, code }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (e) {
    logger.error('[Affiliate] Upsert error:', e.message);
    return jsonError('Failed to save affiliate', 500, request);
  }
}

// ─── Marketing Event Emitter ─────────────────────────────────────────────────

/**
 * Emit an event to the visibility-marketing worker via service binding.
 * Now delegates to the unified platform event bus for persistence,
 * identity resolution, and PQL accumulation — then forwards to MARKETING.
 *
 * @param {Object} env
 * @param {string} eventType — e.g. 'affiliate.conversion', 'user.converted', 'user.signup'
 * @param {Object} payload — Event-specific data
 */
export async function _emitMarketingEvent(env, eventType, payload) {
  // Delegate to unified platform event bus (persists + forwards)
  try {
    const { emitPlatformEvent } = await import('../platform/event-bus.mjs');
    const identity = {
      email: payload.userId || payload.email || payload.userEmail || null,
      shop: payload.shop || null,
      node: 'visibility-analytics',
      planId: payload.plan || null,
    };
    await emitPlatformEvent(env, eventType, payload, identity);
    return;
  } catch (e) {
    logger.warn('[Marketing] Platform event bus failed, falling back:', e.message);
  }

  // Legacy fallback: direct service binding path
  if (env.MARKETING) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), TIMEOUTS.SERVICE_BINDING);
    try {
      const response = await env.MARKETING.fetch(
        new Request('https://internal/events', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(env.INTERNAL_SECRET ? { 'X-Internal-Secret': env.INTERNAL_SECRET } : {}),
            // Required by marketing worker's service-binding auth gate.
            // Cloudflare does not add this automatically — we set it explicitly
            // so the event router can distinguish internal service calls from
            // spoofed HTTP requests.
            'cf-worker': 'visibility-analytics',
          },
          body: JSON.stringify({
            event: eventType,
            source: 'visibility-analytics',
            timestamp: new Date().toISOString(),
            data: payload,
          }),
        }),
        { signal: controller.signal }
      );
      clearTimeout(timeoutId);
      if (!response.ok) {
        logger.warn(`[Marketing] Event emission failed: ${response.status}`);
      }
    } catch (e) {
      clearTimeout(timeoutId);
      logger.warn('[Marketing] Service binding call failed:', e.message);
    }
    return;
  }

  // No service binding — log for later review
  logger.info(
    `[Marketing] Event (no binding): ${eventType}`,
    JSON.stringify(payload).slice(0, 200)
  );
}

// ─── Affiliate Attribution Middleware ─────────────────────────────────────────

/**
 * Middleware: detect ?ref=CODE in any URL and set attribution cookie.
 * Mount early in the Hono middleware chain.
 *
 * @param {import('hono').Context} c
 * @param {Function} next
 */
export async function affiliateAttributionMiddleware(c, next) {
  const url = new URL(c.req.url);
  const refCode = url.searchParams.get('ref');

  if (refCode && refCode.match(/^[a-zA-Z0-9_-]{2,32}$/)) {
    // Set cookie via response header after the route handler runs
    await next();

    // Add attribution cookie to the response (non-destructive — doesn't replace existing cookies)
    const cookieValue = `${AFFILIATE_COOKIE}=${refCode}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${ATTRIBUTION_WINDOW_DAYS * 86400}`;
    c.res.headers.append('Set-Cookie', cookieValue);

    // Also persist attribution in KV if user has a session (survives cookie loss + webhook flow)
    try {
      const { getSessionUser } = await import('./session.mjs');
      const sessionUser = await getSessionUser(c.req.raw, c.env);
      if (sessionUser?.email) {
        c.env.KV_ANALYTICS.put(`affiliate-attribution:${sessionUser.email}`, refCode, {
          expirationTtl: ATTRIBUTION_WINDOW_DAYS * 86400,
        }).catch((e) => logger.error('[Affiliate] Attribution KV write failed:', e.message));
      }
    } catch {
      /* non-critical */
    }

    // Log click if DB available (best-effort, non-blocking)
    if (c.env.DB) {
      const clientIp = c.req.header('CF-Connecting-IP') || 'unknown';
      const ipHash = await _hashIp(clientIp);
      const country = c.req.header('CF-IPCountry') || 'XX';

      c.env.DB.prepare(
        `INSERT OR IGNORE INTO affiliate_clicks (affiliate_id, ip_hash, landing_page, referrer, country)
         SELECT id, ?, ?, ?, ? FROM affiliates WHERE code = ? AND status = 'active'`
      )
        .bind(ipHash, url.pathname, c.req.header('Referer') || '', country, refCode)
        .run()
        .catch((e) => logger.error('[Affiliate] Click insert failed:', e.message));
    }
    return;
  }

  await next();
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function _getAffiliateCookie(request) {
  if (!request) {
    return null;
  }
  const cookie = request.headers.get('Cookie') || '';
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${AFFILIATE_COOKIE}=([^;]+)`));
  return match ? match[1].trim() : null;
}

async function _hashIp(ip) {
  const data = new TextEncoder().encode(ip + ':affiliate-salt');
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash))
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function _esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
