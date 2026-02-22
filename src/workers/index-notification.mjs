/**
 * Main Cloudflare Worker — Hono Router
 *
 * Thin entry point that delegates to focused route modules.
 * Replaces the former 2,300-line monolith with declarative routing.
 *
 * Responsibilities of THIS file:
 *   1. Mount route groups onto the Hono app
 *   2. Apply middleware (CORS, tenant resolution, error boundary)
 *   3. Export scheduled() for cron
 *   4. Nothing else — all logic lives in dedicated modules
 */

import { Hono } from 'hono';

// ── Middleware & Shared Helpers ────────────────────────────────────────────
import {
  isServiceBindingOrAdmin,
  isAuthorizedAPIRequest,
  withCors,
  jsonError,
  verifyAdminToken,
  verifyTestKey,
  corsHeaders,
} from './middleware.mjs';

// ── Route Handlers ────────────────────────────────────────────────────────
import { handleHealthCheck, handleManualTrigger } from './health-routes.mjs';
import { handleCockpit, handleVisualizationDashboard } from './cockpit-routes.mjs';
import { handleUserCockpit } from './user-cockpit.mjs';
import { handleCockpitDataAPI } from './cockpit-data-api.mjs';
import { handleCockpitCSS, handleCockpitJS } from './cockpit-assets.mjs';
import { handleUserSettings, handleSaveUserSettings } from './user-settings.mjs';
import { handleEnterpriseInquiry } from './user-pages.mjs';
import { handleAIRequest } from './ai-gate.mjs';
import { handleOAuthRoutes } from './oauth-handler.mjs';
import {
  handleBillingPage, handleCheckout, handlePaymentVerify,
  handleCouponValidate, handlePortal, handleStripeWebhook,
  handleRazorpayWebhook, handleBillingStatus,
} from './payment-handler.mjs';
import {
  handleActionRoutes, handleFeedbackRoutes,
  handleAnalyticsAPI,
} from './api-routes.mjs';
import { handleDataManagementRoutes, handleTestRoutes } from './admin-routes.mjs';
import { handleDashboardActions } from './dashboard-actions.mjs';
import { handleTenantRoutes } from '../tenancy/tenant-api.mjs';
import { resolveTenantContext } from '../tenancy/tenant-context.mjs';
import { destroySession } from './session.mjs';

// ── Scheduled (cron) ──────────────────────────────────────────────────────
import { scheduled } from './scheduled-handler.mjs';
// Re-export named handlers for tests and other modules that import them from
// the worker entrypoint (keeps compatibility with previous monolith exports)
export { scheduled };
export { handleHealthCheck, handleManualTrigger };


// ═══════════════════════════════════════════════════════════════════════════
// Hono App
// ═══════════════════════════════════════════════════════════════════════════

const app = new Hono();

// ── Global Middleware ─────────────────────────────────────────────────────

// Resolve tenant context for every request & store in c.env
app.use('*', async (c, next) => {
  try {
    const tenant = await resolveTenantContext(c.req.raw, c.env);
    c.set('tenant', tenant);
  } catch (err) {
    console.error('[Router] Tenant resolution failed:', err.message);
    // Fall through — routes that need tenant will handle null/undefined
  }
  await next();
});

// Global error boundary
app.onError((err, c) => {
  console.error('Request error:', err);
  return c.json({ error: 'Internal server error' }, 500);
});

// CORS preflight for all /api/* routes
app.options('/api/*', (c) => {
  return new Response(null, { status: 204, headers: corsHeaders(c.req.raw) });
});


// ═══════════════════════════════════════════════════════════════════════════
// Static Assets (cacheable CSS/JS)
// ═══════════════════════════════════════════════════════════════════════════

app.get('/cockpit.css', (c) => handleCockpitCSS(c.req.raw));
app.get('/cockpit.js', (c) => handleCockpitJS(c.req.raw));


// ═══════════════════════════════════════════════════════════════════════════
// Page Routes (HTML)
// ═══════════════════════════════════════════════════════════════════════════

// Root → admin cockpit
app.get('/', async (c) => {
  return handleCockpit(c.req.raw, c.env, c.get('tenant'));
});

// Admin cockpit alias
app.get('/cockpit', async (c) => {
  return handleCockpit(c.req.raw, c.env, c.get('tenant'));
});

// Full visualization dashboard
app.get('/dashboard', async (c) => {
  return handleVisualizationDashboard(c.req.raw, c.env, c.get('tenant'));
});

// Dashboard action routes (GET & POST)
app.all('/dashboard/*', async (c) => {
  return withCors(await handleDashboardActions(c.req.raw, c.env, c.executionCtx), c.req.raw);
});


// ═══════════════════════════════════════════════════════════════════════════
// User Cockpit Routes (/my/*)
// ═══════════════════════════════════════════════════════════════════════════

// User cockpit — authenticated user's own GSC data
app.get('/my', async (c) => {
  return handleUserCockpit(c.req.raw, c.env, c.get('tenant'), c.executionCtx);
});
app.get('/my/', async (c) => {
  return handleUserCockpit(c.req.raw, c.env, c.get('tenant'), c.executionCtx);
});

// Cockpit data API — JSON endpoint for client-side hydration
app.get('/api/my/cockpit-data', async (c) => {
  return handleCockpitDataAPI(c.req.raw, c.env, c.get('tenant'));
});

// User settings
app.get('/my/settings', async (c) => {
  return handleUserSettings(c.req.raw, c.env, c.get('tenant'));
});
app.post('/my/settings', async (c) => {
  return handleSaveUserSettings(c.req.raw, c.env, c.get('tenant'));
});

// Logout
app.get('/my/logout', async (c) => {
  const clearCookie = await destroySession(c.req.raw, c.env);
  return new Response(null, {
    status: 302,
    headers: {
      'Location': '/my',
      'Set-Cookie': clearCookie,
      'Cache-Control': 'no-store',
    },
  });
});

// Enterprise inquiry
app.post('/my/enterprise', async (c) => {
  return handleEnterpriseInquiry(c.req.raw, c.env, c.get('tenant'));
});

// Billing pages
app.get('/my/billing', async (c) => {
  return handleBillingPage(c.req.raw, c.env, c.get('tenant'));
});
app.post('/my/billing/checkout', async (c) => {
  return handleCheckout(c.req.raw, c.env, c.get('tenant'));
});
app.post('/my/billing/verify', async (c) => {
  return handlePaymentVerify(c.req.raw, c.env, c.get('tenant'));
});
app.post('/my/billing/coupon', async (c) => {
  return handleCouponValidate(c.req.raw, c.env, c.get('tenant'));
});
app.post('/my/billing/portal', async (c) => {
  return handlePortal(c.req.raw, c.env, c.get('tenant'));
});


// ═══════════════════════════════════════════════════════════════════════════
// Infrastructure Routes
// ═══════════════════════════════════════════════════════════════════════════

app.get('/health', async (c) => {
  return handleHealthCheck(c.req.raw, c.env);
});

app.post('/trigger', async (c) => {
  return handleManualTrigger(c.req.raw, c.env, c.executionCtx);
});


// ═══════════════════════════════════════════════════════════════════════════
// API Routes (/api/*)
// ═══════════════════════════════════════════════════════════════════════════

// OAuth routes (public + admin)
app.all('/api/oauth/*', async (c) => {
  const isAdmin = isServiceBindingOrAdmin(c.req.raw, c.env);
  return withCors(await handleOAuthRoutes(c.req.raw, c.env, c.get('tenant'), isAdmin, c.executionCtx), c.req.raw);
});
app.all('/admin/oauth/*', async (c) => {
  const isAdmin = isServiceBindingOrAdmin(c.req.raw, c.env);
  return withCors(await handleOAuthRoutes(c.req.raw, c.env, c.get('tenant'), isAdmin, c.executionCtx), c.req.raw);
});

// Tenant management (admin only)
app.all('/api/tenants/*', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }
  return withCors(await handleTenantRoutes(c.req.raw, c.env), c.req.raw);
});
app.all('/api/tenants', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }
  return withCors(await handleTenantRoutes(c.req.raw, c.env), c.req.raw);
});

// Billing status API
app.get('/api/billing/status', async (c) => {
  return withCors(await handleBillingStatus(c.req.raw, c.env, c.get('tenant')), c.req.raw);
});

// Payment webhooks (no auth — verified by signature)
app.post('/api/webhooks/stripe', async (c) => {
  return handleStripeWebhook(c.req.raw, c.env);
});
app.post('/api/webhooks/razorpay', async (c) => {
  return handleRazorpayWebhook(c.req.raw, c.env);
});
app.post('/webhook/razorpay', async (c) => {
  return handleRazorpayWebhook(c.req.raw, c.env);
});

// Analytics API — with inline service-binding auth for sensitive endpoints
app.all('/api/analytics/analyze', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — this endpoint is for internal service use only', 403, c.req.raw);
  }
  return withCors(await handleAnalyticsAPI(c.req.raw, c.env, c.get('tenant')), c.req.raw);
});
app.all('/api/analytics/templates', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — this endpoint is for internal service use only', 403, c.req.raw);
  }
  return withCors(await handleAnalyticsAPI(c.req.raw, c.env, c.get('tenant')), c.req.raw);
});
app.all('/api/analytics/*', async (c) => {
  return withCors(await handleAnalyticsAPI(c.req.raw, c.env, c.get('tenant')), c.req.raw);
});
app.all('/api/analytics-consolidated', async (c) => {
  return withCors(await handleAnalyticsAPI(c.req.raw, c.env, c.get('tenant')), c.req.raw);
});
app.all('/api/recommendations', async (c) => {
  return withCors(await handleAnalyticsAPI(c.req.raw, c.env, c.get('tenant')), c.req.raw);
});
app.all('/api/metrics', async (c) => {
  return withCors(await handleAnalyticsAPI(c.req.raw, c.env, c.get('tenant')), c.req.raw);
});
app.all('/api/insights', async (c) => {
  return withCors(await handleAnalyticsAPI(c.req.raw, c.env, c.get('tenant')), c.req.raw);
});

// AI Engine routes — full credit gate + rate limiting handled by ai-gate.mjs
app.all('/api/ai/*', async (c) => {
  return handleAIRequest(c.req.raw, c.env, c.get('tenant'));
});

// Action tracking routes — auth required for POST
app.all('/api/actions/*', async (c) => {
  if (c.req.method === 'POST' && !isServiceBindingOrAdmin(c.req.raw, c.env) && !isAuthorizedAPIRequest(c.req.raw, c.env)) {
    return jsonError('Unauthorized — use Bearer token or access from dashboard', 401, c.req.raw);
  }
  return withCors(await handleActionRoutes(c.req.raw, c.env, c.get('tenant')), c.req.raw);
});

// Feedback routes — no auth needed
app.all('/api/feedback/*', async (c) => {
  return withCors(await handleFeedbackRoutes(c.req.raw, c.env, c.get('tenant')), c.req.raw);
});

// Data management & admin routes
app.all('/api/data-*', async (c) => {
  return handleDataManagementRoutes(c.req.raw, c.env, verifyAdminToken, c.get('tenant'));
});
app.all('/admin/*', async (c) => {
  // Skip if already handled by /admin/oauth/*
  const pathname = new URL(c.req.url).pathname;
  if (pathname.startsWith('/admin/oauth/')) return; // handled above
  return handleDataManagementRoutes(c.req.raw, c.env, verifyAdminToken, c.get('tenant'));
});

// Test-only routes
app.all('/__test/*', async (c) => {
  return handleTestRoutes(c.req.raw, c.env, verifyTestKey);
});

// Default JSON 404 to preserve previous behavior expected by integration tests
app.notFound((c) => c.json({ error: 'Not found' }, 404));


// ═══════════════════════════════════════════════════════════════════════════
// Default Export — Cloudflare Worker interface
// ═══════════════════════════════════════════════════════════════════════════

export default {
  fetch: (request, env, ctx) => app.fetch(request, env, ctx),
  scheduled,
};
