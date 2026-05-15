// @ts-nocheck — Hono route handler types conflict with our response patterns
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
  validateRequiredSecrets,
  buildTenantContextFromConfig,
  enforceProductionMutationGuard,
} from './middleware.mjs';
import { captureError, ErrorSeverity } from '../monitoring/error-monitor.mjs';
import { handleGetErrors, handleClearErrors } from '../render/admin/error-entry.mjs';

// ── Observability & Performance ───────────────────────────────────────────
import { sliMiddleware } from '../observability/sli-slo.mjs';
import { etagMiddleware } from '../utils/etag.mjs';

// ── Route Handlers ────────────────────────────────────────────────────────
import { handleHealthCheck, handleManualTrigger } from './routes/health-routes.mjs';
import { handleCockpit, handleVisualizationDashboard } from './routes/cockpit-routes.mjs';
import { handleUserCockpit, handleRenderDiagnosticsAdmin, handleAdminUserCockpitCacheList, handleAdminUserConsolidatedRead, handleAdminUserCockpitWarm, handleAgentContext, handleSiteHistory } from '../api/user-cockpit-handler.mjs';
import { handleCockpitDataAPI } from '../api/cockpit-data-api.mjs';
import { handleRecommendationsAPI } from '../api/recommendations-api.mjs';
import {
  handleGetDistributionSurfaces,
  handleUpsertDistributionSurfaces,
} from '../api/distribution-surfaces-api.mjs';
import {
  handleGetScoringAudit,
  handleGetFactorTimeline,
  handleGetFactorDrilldown,
  handleGetMeasurementReadiness,
  handleGetCalibrationHistory,
  handleGetScoreDelta,
  handleGetScoringSummary,
} from '../api/scoring-audit-api.mjs';
import { buildExploreView } from '../visualization/cockpit/components/explore-view.mjs';
import { buildGrowthView } from '../visualization/cockpit/components/growth-view.mjs';
import { handleCockpitCSS, handleCockpitJS } from '../assets/cockpit-assets.mjs';
import { handleUserSettings, handleSaveUserSettings } from '../api/user-settings-handler.mjs';
import {
  handleGetOutboundSummary,
  handleGetOutboundControlUsage,
  handleGetOutboundWeeklyReportPage,
  handleGetOutboundPage,
  handleActivateOutbound,
  handlePauseOutbound,
  handleAcquireFreeData,
  handleOutboundSettings,
  handleApproveProspect,
  handleRejectProspect,
  handleGetProspectDetail,
  handleGetPendingPage,
  handleOverrideDecision,
  handleAddOutboundContext,
  handleMarkOutboundIrrelevant,
  handleEscalateOutboundReview,
  handleEditOutboundDetails,
} from '../api/user-outbound-handler.mjs';
import { handleEnterpriseInquiry } from '../render/shared/user-pages.mjs';
import { handleAIRequest } from '../auth/ai-gate.mjs';
import { handleOAuthRoutes } from '../auth/oauth-handler.mjs';
import { OAuthIntegration } from '../oauth/oauth-integration.mjs';
import { userSiteId } from './session.mjs';
import { handleEnterpriseSsoRoutes } from '../auth/enterprise-sso-handler.mjs';
import {
  handleBillingPage,
  handleCheckout,
  handlePaymentVerify,
  handleCouponValidate,
  handlePortal,
  handleStripeWebhook,
  handleRazorpayWebhook,
  handleBillingStatus,
  handleTierInfo,
} from '../api/payment-handler.mjs';
import { handleActionRoutes, handleFeedbackRoutes, handleAnalyticsAPI } from './routes/api-routes.mjs';
import { handleDataManagementRoutes, handleTestRoutes } from './routes/admin-routes.mjs';
import { handleDashboardActions } from '../api/dashboard-actions.mjs';
import { handleAdminUsers } from '../render/admin/users-entry.mjs';
import { handleAdminEnrich, handleAdminMyDiagnostic } from '../render/admin/enrichment-entry.mjs';
import { handleTenantRoutes } from '../tenancy/tenant-api.mjs';
import { resolveTenantContext } from '@internal/cloudflare-wl-platform/tenancy';
import { buildMobileMetaTags } from '../config/mobile.mjs';
import {
  destroySession,
  getRememberedEmail,
  createSession,
  clearRememberCookie,
  getSessionUser,
} from './session.mjs';
import { logJourneyEvent, JOURNEY_EVENTS } from '../feedback/journey-tracker.mjs';
import { TTL } from '../config/ttl.mjs';
import { handleAffiliateRoutes, affiliateAttributionMiddleware } from './affiliate-handler.mjs';
import { requireTier } from '../auth/tier-gate.mjs';
import { rateLimitMiddleware } from './rate-limiter.mjs';
import { getMessage } from '../config/i18n-messages.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';
import { resolveBrand } from '@internal/cloudflare-wl-platform/brand';
import { requestLogger, toStructuredConsole } from '../platform/logger.mjs';
import {
  SECURITY_HEADERS,
  resolveContentSecurityPolicy,
  resolveEmbedContentSecurityPolicy,
} from '../config/security-headers.mjs';
import { buildAuthSecurityHeaders } from '../config/auth-runtime.mjs';

// ── Share System ──────────────────────────────────────────────────────────
import {
  handleListShares,
  handleCreateShare,
  handleRevokeShare,
  handleTogglePause,
} from '../sharing/share-routes.mjs';
import { handleShareManagementPage } from '../sharing/share-management-page.mjs';
import { handleShareCockpit, handleShareAction } from '../sharing/share-cockpit.mjs';
import { handleShareCTATracking } from '../sharing/share-events.mjs';
import { handleShareEmail } from '../sharing/share-email.mjs';

// ── Webhook Delivery ──────────────────────────────────────────────────────
import {
  handleListWebhooks,
  handleCreateWebhook,
  handleUpdateWebhook,
  handleDeleteWebhook,
  handleInternalWebhookDeliver,
} from './routes/webhook-routes.mjs';

// ── Partner Admin Portal ───────────────────────────────────────────
import {
  handlePartnerPortal,
  handlePartnerListTenants,
  handlePartnerGetTenantDetails,
  handlePartnerUpdateTenantBranding,
  handlePartnerGetTenantUsage,
  handlePartnerSandboxToggle,
  handlePartnerUsageRollup,
  handlePartnerTenantConfigHistory,
  handlePartnerTenantConfigRollback,
  handlePartnerTenantOffboardingExport,
  handlePartnerTenantOffboard,
  handlePartnerIncidentNotification,
  handleSlaStatus,
} from './routes/partner-routes.mjs';
import {
  handlePwaManifest,
  handlePwaRegisterScript,
  handleServiceWorkerScript,
  handleMobileConfig,
  handleMobilePushPublicKey,
  handleMobileWhiteLabelAudit,
  handleDataResidency,
  handleAuditExport,
  handleDpaStatus,
  handleComplianceSummary,
} from './routes/mobile-compliance-routes.mjs';
import { injectMobileHeadElements } from '../visualization/shared/mobile-html-injection.mjs';
import {
  handleApiDocsPage,
  handleEmbeddedIntegrationMarketplacePage,
  handleEmbedConfig,
  handleIntegrationMarketplacePage,
  handleProvisioningGate,
  handleProvisioningCheck,
  handleRateLimitUsageDashboard,
  handleWebhookDeliveryOverview,
  handleWebhookDeliveryTest,
} from './routes/integration-routes.mjs';

// ── Free Audit (public, no-auth) ──────────────────────────────────────────
import { handleAuditPage, handleAuditRequest, handleAuditConfirm } from '../api/marketing/free-audit-handler.mjs';

// ── Agent API (versioned) ─────────────────────────────────────────────────
import { v1Routes } from '../api/v1-routes.mjs';
import { handleOpenAPISpec } from '../api/openapi-spec.mjs';

// ── Scheduled (cron) ──────────────────────────────────────────────────────
import { scheduled } from './scheduled-handler.mjs';
// Re-export named handlers for tests and other modules that import them from
// the worker entrypoint (keeps compatibility with previous monolith exports)
export { scheduled };
export { handleHealthCheck, handleManualTrigger };

// T5-03: RateLimiterDO is now implemented and exported from the durable module.
export { RateLimiterDO } from '../durables/rate-limiter-do.mjs';

// T5-04: CreditLedgerDO is now implemented and exported from the durable module.
export { CreditLedgerDO } from '../durables/credit-ledger-do.mjs';

// T5-05: Temporary placeholder exports remain for upcoming tickets.
export class ShareStateDO { }

// T5-05: Remaining Durable Object exports stay commented until their
// implementation tickets land.
// export { ShareStateDO } from '../durables/share-state-do.mjs';

// ═══════════════════════════════════════════════════════════════════════════
// Hono App
// ═══════════════════════════════════════════════════════════════════════════

const app = new Hono();

// ── Global Middleware ─────────────────────────────────────────────────────

// SLI: Record request latency + status for every request
app.use('*', sliMiddleware());

// ETag: Add content-based conditional requests to HTML pages
app.use('/cockpit', etagMiddleware({ prefix: 'ck' }));
app.use('/', etagMiddleware({ prefix: 'rt' }));

// Security headers + CORS for all responses
app.use('*', async (c, next) => {
  await next();
  c.res.headers.set('X-Content-Type-Options', SECURITY_HEADERS.X_CONTENT_TYPE_OPTIONS);
  c.res.headers.set('X-Frame-Options', SECURITY_HEADERS.X_FRAME_OPTIONS);
  c.res.headers.set('Strict-Transport-Security', SECURITY_HEADERS.STRICT_TRANSPORT_SECURITY);
  c.res.headers.set('Referrer-Policy', SECURITY_HEADERS.REFERRER_POLICY);
  c.res.headers.set('Permissions-Policy', SECURITY_HEADERS.PERMISSIONS_POLICY);
  c.res.headers.set('X-XSS-Protection', SECURITY_HEADERS.X_XSS_PROTECTION); // CSP is preferred; disable deprecated XSS filter
  if (!c.res.headers.has('Content-Security-Policy')) {
    const contentType = c.res.headers.get('Content-Type') || '';
    c.res.headers.set('Content-Security-Policy', resolveContentSecurityPolicy(contentType));
  }
  // CORS: echo allowed origins, reject unknown
  // Use APP_URL (actual browser-facing URL), not SITE_URL (which is a GSC identifier like sc-domain:...)
  const origin = c.req.header('Origin');
  if (origin) {
    const appUrl = c.env?.APP_URL || '';
    const workerUrl = new URL(c.req.url).origin;
    const allowed = new Set([appUrl, workerUrl].filter(Boolean));
    if (allowed.has(origin)) {
      c.res.headers.set('Access-Control-Allow-Origin', origin);
      c.res.headers.set('Access-Control-Allow-Methods', SECURITY_HEADERS.CORS_ALLOW_METHODS);
      c.res.headers.set('Access-Control-Allow-Headers', SECURITY_HEADERS.CORS_ALLOW_HEADERS);
      c.res.headers.set('Access-Control-Allow-Credentials', 'true');
    }
  }
});

// IP-based rate limiting (before tenant resolution to reject early)
app.use('*', rateLimitMiddleware());

// Resolve tenant context for every request & store in c.env
app.use('*', async (c, next) => {
  const log = toStructuredConsole(
    requestLogger(c.req.raw, c.env, { service: SERVICE_NAMES.INDEX_NOTIFICATION })
  );

  // VISUAL TEST MODE — dev only, never active in production.
  // Activated by VISUAL_TEST_MODE="true" in wrangler.toml [env.visual-test] only.
  // SECURITY: This bypass is only active when VISUAL_TEST_MODE is explicitly set to
  // the string "true". Verify this env var is absent from production wrangler config
  // before deployment.
  if (c.env.VISUAL_TEST_MODE === 'true') {
    const testBrandHeader = c.req.header('X-Test-Brand');
    if (testBrandHeader) {
      try {
        const { tenantId, config } = JSON.parse(
          Buffer.from(testBrandHeader, 'base64').toString('utf-8')
        );
        const testContext = buildTenantContextFromConfig(tenantId, config, c.env);
        c.set('tenant', testContext);
        await next();
        return;
      } catch (e) {
        console.error('[visual-test] Invalid X-Test-Brand header:', e.message);
        // Fall through to normal resolution on malformed header
      }
    }
  }

  try {
    const pathname = new URL(c.req.url).pathname;
    const tenant = await resolveTenantContext(c.req.raw, c.env, {
      skipConfig: pathname.startsWith('/api/v1/'),
    });
    c.set('tenant', tenant);
  } catch (err) {
    log.error('[Router] Tenant resolution failed:', err.message);
    // Fall through — routes that need tenant will handle null/undefined
  }
  await next();
});

// Sandbox guard: block production mutations when tenant is marked as sandbox.
app.use('*', async (c, next) => {
  if (isServiceBindingOrAdmin(c.req.raw, c.env)) {
    await next();
    return;
  }

  const blocked = enforceProductionMutationGuard(c.req.raw, c.get('tenant'));
  if (blocked) {
    c.res = blocked;
    return;
  }

  await next();
});

// Inject mobile meta tags (including x-partner-origin) into all HTML responses.
app.use('*', async (c, next) => {
  await next();

  const contentType = String(c.res.headers.get('Content-Type') || '').toLowerCase();
  if (!contentType.includes('text/html')) {
    return;
  }

  const tenant = c.get('tenant');
  const config = tenant?.config || {};
  const mobileTags = buildMobileMetaTags(config);
  const hasPartnerOriginTag = mobileTags.some((tag) => tag?.name === 'x-partner-origin');
  if (!hasPartnerOriginTag) {
    mobileTags.push({
      name: 'x-partner-origin',
      content: new URL(c.req.url).origin,
    });
  }
  const pwaEnabled = Boolean(config?.mobile?.pwaEnabled);

  if ((!mobileTags || mobileTags.length === 0) && !pwaEnabled) {
    return;
  }

  const html = await c.res.text();
  const transformed = injectMobileHeadElements(html, mobileTags, { pwaEnabled });
  const headers = new Headers(c.res.headers);
  headers.delete('Content-Length');
  c.res = new Response(transformed === html ? html : transformed, {
    status: c.res.status,
    statusText: c.res.statusText,
    headers,
  });
});

// Affiliate attribution: detect ?ref=CODE in any URL and set cookie
app.use('*', affiliateAttributionMiddleware);

// Visitor attribution: assign _vid (visitorId) + capture _outbound_ref (or_xxx token)
// This runs after affiliate attribution so both cookie families co-exist.
app.use('*', async (c, next) => {
  await next();
  // Only set cookies on navigational HTML responses (not API/JSON/beacon endpoints)
  const ct = c.res.headers.get('Content-Type') || '';
  if (!ct.includes('text/html')) {
    return;
  }

  // Attribution cookie write is non-critical — never break a rendered HTML response.
  try {
    const { resolveVisitorId, readOutboundRef, buildAttributionCookies } =
      await import('../shared/attribution.mjs');
    const { visitorId, isNew } = resolveVisitorId(c.req.raw);
    const outboundRef = readOutboundRef(c.req.raw);
    const cookies = buildAttributionCookies({ visitorId, isNew, outboundRef });
    for (const cookie of cookies) {
      c.res.headers.append('Set-Cookie', cookie);
    }
  } catch {
    /* attribution cookie is non-critical — never break the response */
  }
});

// Global error boundary — logs to KV + Sentry for critical errors
app.onError(async (err, c) => {
  const locale = c.req.header('accept-language')?.split(',')?.[0]?.trim()?.slice(0, 2) || 'en';
  const requestId = c.req.header('x-request-id') || `req_${Date.now()}`;
  await captureError(err, 'hono-global', {
    env: c.env,
    severity: ErrorSeverity.HIGH,
    requestId,
    metadata: { url: c.req.url, method: c.req.method },
  }).catch(() => { }); /* silent: error capture must never break the HTTP response */
  return c.json({ error: getMessage('INTERNAL_SERVER_ERROR', {}, locale), requestId }, 500);
});

// CORS preflight for all routes
app.options('*', (c) => {
  const origin = c.req.header('Origin');
  const appUrl = c.env?.APP_URL || '';
  const workerOrigin = new URL(c.req.url).origin;
  const allowed = new Set([appUrl, workerOrigin].filter(Boolean));
  const headers = {
    'Access-Control-Allow-Methods': SECURITY_HEADERS.CORS_ALLOW_METHODS,
    'Access-Control-Allow-Headers': SECURITY_HEADERS.CORS_ALLOW_HEADERS,
    'Access-Control-Max-Age': String(TTL.CORS_MAX_AGE),
  };
  if (origin && allowed.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  } else {
    // Don't grant wildcard CORS — deny unknown origins
    headers['Access-Control-Allow-Origin'] = appUrl || workerOrigin;
  }
  return new Response(null, { status: 200, headers });
});

// ═══════════════════════════════════════════════════════════════════════════
// Static Assets (cacheable CSS/JS)
// ═══════════════════════════════════════════════════════════════════════════

app.get('/cockpit.css', (c) => handleCockpitCSS(c.req.raw));
app.get('/cockpit.js', (c) => handleCockpitJS(c.req.raw));

// OG Image — server-generated SVG for social previews
app.get('/og-image.png', (c) => {
  const brand = resolveBrand(c.env, c.get('tenant'));
  const name = brand.productName || 'Visibility Engine';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0c0f17"/><stop offset="100%" stop-color="#1a1f2e"/></linearGradient></defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <circle cx="100" cy="100" r="30" fill="${brand.primaryColor || '#3b82f6'}" opacity="0.8"/>
  <text x="145" y="112" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" font-size="28" font-weight="700" fill="#e8ecf4">${name}</text>
  <text x="100" y="240" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" font-size="52" font-weight="700" fill="#e8ecf4">Know what changed.</text>
  <text x="100" y="300" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" font-size="52" font-weight="700" fill="#e8ecf4">Why it matters.</text>
  <text x="100" y="360" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" font-size="52" font-weight="700" fill="#3b82f6">What to do next.</text>
  <text x="100" y="430" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" font-size="22" fill="#94a3b8">Diagnostic cockpit for hands-on tech founders</text>
  <rect x="100" y="480" width="220" height="50" rx="12" fill="#3b82f6"/>
  <text x="210" y="512" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" font-size="18" font-weight="600" fill="#ffffff" text-anchor="middle">Try it free →</text>
  <text x="100" y="590" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" font-size="16" fill="#64748b">30-second setup · No credit card · Real data</text>
</svg>`;
  return new Response(svg, {
    headers: {
      'Content-Type': 'image/svg+xml',
      'Cache-Control': 'public, max-age=86400',
    },
  });
});

// Client-side error beacon endpoint
app.post('/api/client-error', async (c) => {
  const log = toStructuredConsole(
    requestLogger(c.req.raw, c.env, { service: SERVICE_NAMES.INDEX_NOTIFICATION })
  );
  try {
    const body = await c.req.json();
    log.error(
      '[ClientError]',
      JSON.stringify({ msg: body.msg, src: body.src, line: body.line, col: body.col, ts: body.ts })
    );
    // Use KV_CACHE for ephemeral client-error beacons (isolated from analytics data)
    const errorKv = c.env?.KV_CACHE || c.env?.KV_ANALYTICS;
    if (errorKv) {
      const key = `client-error:${Date.now()}`;
      await errorKv.put(key, JSON.stringify(body), { expirationTtl: 86400 * 7 });
    }
  } catch {
    /* swallow */
  }
  return c.json({ ok: true });
});

// Client-side performance beacon endpoint (RUM)
app.post('/api/client-performance', async (c) => {
  const log = toStructuredConsole(
    requestLogger(c.req.raw, c.env, { service: SERVICE_NAMES.INDEX_NOTIFICATION })
  );
  try {
    const body = await c.req.json();
    const payload = {
      route: String(body?.route || '').slice(0, 120),
      navType: String(body?.navType || 'unknown').slice(0, 40),
      ttfbMs: Number.isFinite(Number(body?.ttfbMs)) ? Number(body.ttfbMs) : null,
      fcpMs: Number.isFinite(Number(body?.fcpMs)) ? Number(body.fcpMs) : null,
      lcpMs: Number.isFinite(Number(body?.lcpMs)) ? Number(body.lcpMs) : null,
      ttiApproxMs: Number.isFinite(Number(body?.ttiApproxMs)) ? Number(body.ttiApproxMs) : null,
      ts: Number.isFinite(Number(body?.ts)) ? Number(body.ts) : Date.now(),
    };

    log.log('[ClientPerformance]', JSON.stringify(payload));

    const perfKv = c.env?.KV_CACHE || c.env?.KV_ANALYTICS;
    if (perfKv) {
      const key = `client-performance:${payload.ts}:${Math.random().toString(36).slice(2, 8)}`;
      await perfKv.put(key, JSON.stringify(payload), { expirationTtl: 86400 * 7 });
    }
  } catch {
    /* swallow */
  }

  return c.json({ ok: true });
});

// ═══════════════════════════════════════════════════════════════════════════
// Page Routes (HTML)
// ═══════════════════════════════════════════════════════════════════════════

// Root → public landing page (always, no redirect)
import { serveAuthGatePage } from '../render/shared/auth-gate-entry.mjs';
import {
  handleChangelogPage,
  handleConsentCapture,
  handleConsentPage,
  handleDataPracticesPage,
  handleEvidencePage,
  handleMethodologyPage,
  handleSitemapXml,
  handlePrivacyPage,
  handleStatusJson,
  handleStatusJsonOptions,
  handleStatusPage,
  handleSecurityPage,
  handleSecurityTxt,
  handleTrustPage,
} from '../render/marketing/public-compliance-entry.mjs';

async function renderPublicAuthEntry(c) {
  // Admin override: /?admin or service-binding callers → admin cockpit
  if (new URL(c.req.url).searchParams.has('admin') && isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return handleCockpit(c.req.raw, c.env, c.get('tenant'));
  }
  // Always show public landing page (authenticated users see topbar link to /my)
  const tenant = c.get('tenant');
  const brand = resolveBrand(c.env, tenant);
  const rememberedEmail = await getRememberedEmail(c.req.raw, c.env);
  const sessionUser = await getSessionUser(c.req.raw, c.env);
  const showPartnerAdminPortalLink =
    tenant?.config?.operations?.showPartnerAdminPortalLink === true ||
    tenant?.config?.operations?.partnerAdminPortalEnabled === true ||
    isServiceBindingOrAdmin(c.req.raw, c.env);
  return serveAuthGatePage(c.req.raw, {
    rememberedEmail,
    sessionUser,
    brand,
    authIdentity: tenant?.config?.authIdentity || {},
    env: c.env,
    showPartnerAdminPortalLink,
  });
}

app.get('/', renderPublicAuthEntry);
app.get('/login', renderPublicAuthEntry);

// Public trust and compliance routes
app.get('/trust', (c) => handleTrustPage(c.req.raw, c.env, c.get('tenant')));
app.get('/privacy', (c) => handlePrivacyPage(c.req.raw, c.env, c.get('tenant')));
app.get('/security', (c) => handleSecurityPage(c.req.raw, c.env, c.get('tenant')));
app.get('/data-practices', (c) => handleDataPracticesPage(c.req.raw, c.env, c.get('tenant')));
app.get('/consent', (c) => handleConsentPage(c.req.raw, c.env, c.get('tenant')));
app.get('/status', (c) => handleStatusPage(c.req.raw, c.env, c.get('tenant')));
app.get('/status.json', (c) => handleStatusJson(c.req.raw, c.env, c.get('tenant')));
app.options('/status.json', (c) => handleStatusJsonOptions(c.req.raw, c.env));
app.get('/changelog', (c) => handleChangelogPage(c.req.raw, c.env, c.get('tenant')));
app.get('/methodology', (c) => handleMethodologyPage(c.req.raw, c.env, c.get('tenant')));
app.get('/evidence', (c) => handleEvidencePage(c.req.raw, c.env, c.get('tenant')));
app.get('/.well-known/security.txt', (c) => handleSecurityTxt(c.req.raw, c.env, c.get('tenant')));
app.get('/security.txt', (c) => handleSecurityTxt(c.req.raw, c.env, c.get('tenant')));
app.get('/sitemap.xml', (c) => handleSitemapXml(c.req.raw));
app.get('/api-docs', (c) => handleApiDocsPage(c.req.raw, c.env, c.get('tenant')));
app.get('/integrations', (c) =>
  handleIntegrationMarketplacePage(c.req.raw, c.env, c.get('tenant'))
);
app.get('/embed/integrations', (c) => {
  const response = handleEmbeddedIntegrationMarketplacePage(c.req.raw, c.env, c.get('tenant'));
  const allowedOrigins = c.get('tenant')?.config?.embed?.allowedEmbedOrigins ?? [];
  const embedCsp = resolveEmbedContentSecurityPolicy(allowedOrigins);
  const headers = new Headers(response.headers);
  headers.set('Content-Security-Policy', embedCsp);
  if (allowedOrigins.length > 0) {
    headers.delete('X-Frame-Options');
  }
  return new Response(response.body, { status: response.status, headers });
});
app.get('/.well-known/embed-config', (c) => handleEmbedConfig(c.req.raw, c.env, c.get('tenant')));

// Records user disclosure acceptance before OAuth initiation.
app.post('/api/compliance/consent', async (c) => {
  return handleConsentCapture(c.req.raw, c.env, c.get('tenant'));
});

// Cockpit route contract:
// - Public, ungated demo surface
// - Fixed-domain/platform-context analytics preview
// - Must not depend on per-user session state from /my
// - Keep behavior decoupled from authenticated user cockpit logic
app.get('/cockpit', async (c) => {
  const url = new URL(c.req.url);
  const usePublicSnapshot =
    url.searchParams.get('snapshot') === '1' || url.searchParams.get('snapshot') === 'true';

  // Live data is the default for /cockpit so the demo reflects current site metrics.
  // Snapshot mode remains available as an explicit opt-in fallback via ?snapshot=1.
  return handleCockpit(c.req.raw, c.env, c.get('tenant'), { usePublicSnapshot });
});

// Full visualization dashboard (admin-only). Authenticated non-admin users
// get transparently redirected to /my so stale /dashboard bookmarks never
// dead-end users during the /cockpit sunset window.
app.get('/dashboard', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    try {
      const { getSessionUser } = await import('./session.mjs');
      const sessionUser = await getSessionUser(c.req.raw, c.env);
      if (sessionUser) {
        const url = new URL(c.req.raw.url);
        const qs = url.search ? url.search : '';
        return c.redirect(`/my${qs}`, 302);
      }
    } catch {
      // fall through to 403 below if session lookup fails
    }
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }
  return handleVisualizationDashboard(c.req.raw, c.env, c.get('tenant'));
});

// Dashboard action routes (GET & POST) — requires admin or same-origin
app.all('/dashboard/*', async (c) => {
  if (
    !isServiceBindingOrAdmin(c.req.raw, c.env) &&
    !(await isAuthorizedAPIRequest(c.req.raw, c.env))
  ) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }
  return withCors(
    await handleDashboardActions(c.req.raw, c.env, c.executionCtx, c.get('tenant')),
    c.req.raw
  );
});

// Pricing redirect — pricing details available behind auth at /my/billing
app.get('/pricing', async (c) => {
  return c.redirect('/my/billing');
});

// Free Visibility Diagnostic — public, no login required (top-of-funnel)
app.get('/audit', (c) => {
  // If ?url= is present, run the audit directly (inline audit from landing page)
  const url = new URL(c.req.raw.url).searchParams.get('url');
  if (url) {
    return handleAuditRequest(c.req.raw, c.env);
  }
  return handleAuditPage(c.req.raw, { env: c.env });
});
app.post('/audit', async (c) => handleAuditRequest(c.req.raw, c.env));
app.get('/api/audit', async (c) => handleAuditRequest(c.req.raw, c.env));
app.post('/api/audit/confirm', async (c) => handleAuditConfirm(c.req.raw, c.env));

// Prospect Report — pre-generated audit report for outbound cold emails
// Served as a persistent, cached page (no live re-audit on click)
app.get('/report/:token', async (c) => {
  const token = c.req.param('token');
  const { getProspectReport, renderReportPage, trackReportView } =
    await import('../outbound/prospect-report.mjs');

  const report = await getProspectReport(c.env, token);
  if (!report) {
    // Report expired or invalid — redirect to live audit form
    return c.redirect('/audit');
  }

  // Track the view asynchronously — include attribution signals for PQL scoring
  const { readAttribution } = await import('../shared/attribution.mjs');
  const { logJourneyEvent, insertJourneyEvent, JOURNEY_EVENTS } =
    await import('../feedback/journey-tracker.mjs');
  const attribution = readAttribution(c.req.raw);
  c.executionCtx.waitUntil(
    Promise.all([
      trackReportView(c.env, token, c.req.raw),
      logJourneyEvent(
        c.env,
        report.contactEmail || 'anonymous',
        JOURNEY_EVENTS.OUTBOUND_REPORT_VIEWED,
        {
          token,
          domain: report.domain,
          visitorId: attribution.visitorId,
          utmSource: attribution.utmSource,
          utmContent: attribution.utmContent,
          country: attribution.country,
        }
      ).catch(() => { }),
      insertJourneyEvent(c.env, {
        event: JOURNEY_EVENTS.OUTBOUND_REPORT_VIEWED,
        visitorId: attribution.visitorId || null,
        email: report.contactEmail || null,
        token,
        domain: report.domain || null,
      }).catch(() => { }),
    ])
  );

  const html = renderReportPage(report, c.env);
  return c.html(html);
});

// Report engagement beacon (tracks dwell time from prospect report page)
app.post('/api/report-engagement', async (c) => {
  const log = toStructuredConsole(
    requestLogger(c.req.raw, c.env, { service: SERVICE_NAMES.INDEX_NOTIFICATION })
  );
  try {
    const body = await c.req.json();
    const { token, dwell, domain } = body;
    if (!token || typeof dwell !== 'number' || dwell < 3) {
      return c.json({ ok: true });
    }

    log.info(`[Report] Engagement: token=${token}, dwell=${dwell}s, domain=${domain}`);

    // Store engagement data for PQL scoring
    const engagementKey = `outbound-report-engagement:${token}`;
    const existing = await c.env.KV_ANALYTICS.get(engagementKey, 'json').catch(() => null);
    const data = existing || { visits: 0, totalDwell: 0, maxDwell: 0 };
    data.visits++;
    data.totalDwell += dwell;
    data.maxDwell = Math.max(data.maxDwell, dwell);
    data.lastVisit = new Date().toISOString();
    data.domain = domain;

    await c.env.KV_ANALYTICS.put(engagementKey, JSON.stringify(data), {
      expirationTtl: 90 * 86400,
    });
  } catch {
    /* sendBeacon — always 200 */
  }
  return c.json({ ok: true });
});

// ═══════════════════════════════════════════════════════════════════════════
// User Cockpit Routes (/my/*)
// Route contract:
// - Authenticated, per-user, account-scoped cockpit
// - Supports all connected user accounts/properties
// - Must not inherit demo-route shortcuts from /cockpit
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
  return handleCockpitDataAPI(c.req.raw, c.env, c.get('tenant'), c.executionCtx);
});

app.get('/api/cockpit/:tenant/telemetry-health', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env) && !(await isAuthorizedAPIRequest(c.req.raw, c.env))) {
    return jsonError('Unauthorized — use Bearer token or access from dashboard', 401, c.req.raw);
  }
  const tenantId = String(c.req.param('tenant') || '').trim();
  if (!tenantId) {
    return jsonError('Missing tenant id', 400, c.req.raw);
  }
  const { handleTelemetryHealth } = await import('../platform/telemetry-health.mjs');
  return handleTelemetryHealth(c.req.raw, c.env, tenantId);
});

function extractCockpitViewInner(html, viewId) {
  const escapedViewId = String(viewId || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(
    `<(main|section)\\b[^>]*\\bid=["']${escapedViewId}["'][^>]*>([\\s\\S]*?)<\\/\\1>`,
    'i'
  );
  const match = pattern.exec(html || '');
  return match ? match[2] : null;
}

// Lazy-loaded cockpit view partials — used by feature-flagged P0-1 SSR split.
app.get('/api/my/cockpit-view', async (c) => {
  const view = String(c.req.query('view') || '').trim().toLowerCase();
  if (!['explore', 'growth'].includes(view)) {
    return c.json({ error: 'Unsupported view', supported: ['explore', 'growth'] }, 400);
  }

  const sessionUser = await getSessionUser(c.req.raw, c.env);
  if (!sessionUser) {
    return c.json({ error: 'Not authenticated' }, 401);
  }

  // Reuse the canonical cockpit data API (which already materializes contract + computed fields),
  // then render only the requested view server-side.
  const baseUrl = new URL(c.req.url);
  baseUrl.pathname = '/api/my/cockpit-data';
  baseUrl.searchParams.delete('view');

  const dataRequest = new Request(baseUrl.toString(), {
    method: 'GET',
    headers: c.req.raw.headers,
  });

  const dataResponse = await handleCockpitDataAPI(
    dataRequest,
    c.env,
    c.get('tenant'),
    c.executionCtx
  );

  if (!dataResponse || !dataResponse.ok) {
    return c.json({ error: 'Failed to materialize cockpit view data' }, 502);
  }

  const payload = await dataResponse.json().catch(() => null);
  if (!payload || typeof payload !== 'object') {
    return c.json({ error: 'Invalid cockpit data response' }, 502);
  }

  const viewHtml = view === 'explore' ? buildExploreView(payload) : buildGrowthView(payload);
  const partial = extractCockpitViewInner(viewHtml, `view-${view}`);
  if (!partial) {
    return c.json({ error: 'View content not found' }, 404);
  }

  return new Response(JSON.stringify({ ok: true, view, html: partial }), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store, max-age=0, must-revalidate',
      Pragma: 'no-cache',
    },
  });
});

// Recommendations API — Lazy-load full recommendations list for All tab
app.get('/api/my/recommendations', async (c) => {
  return handleRecommendationsAPI(c.req.raw, c.env, c.get('tenant'));
});

app.get('/api/my/distribution-surfaces', async (c) => {
  return handleGetDistributionSurfaces(c.req.raw, c.env, c.get('tenant'));
});


app.post('/api/my/distribution-surfaces', async (c) => {
  return handleUpsertDistributionSurfaces(c.req.raw, c.env, c.executionCtx, c.get('tenant'));
});

// Scoring Audit API — Audit trails, drill-downs, and scoring analysis
app.get('/api/my/scoring/audit', async (c) => {
  return handleGetScoringAudit(c.req.raw, c.env, c.get('tenant'));
});

app.get('/api/my/scoring/factor-timeline/:factorId', async (c) => {
  c.req.params = { factorId: c.req.param('factorId') };
  return handleGetFactorTimeline(c.req.raw, c.env, c.get('tenant'));
});

app.get('/api/my/scoring/factor-drilldown/:factorId', async (c) => {
  c.req.params = { factorId: c.req.param('factorId') };
  return handleGetFactorDrilldown(c.req.raw, c.env, c.get('tenant'));
});

app.get('/api/my/scoring/measurement-readiness', async (c) => {
  return handleGetMeasurementReadiness(c.req.raw, c.env, c.get('tenant'));
});

app.get('/api/my/scoring/calibration-history', async (c) => {
  return handleGetCalibrationHistory(c.req.raw, c.env, c.get('tenant'));
});

app.get('/api/my/scoring/score-delta', async (c) => {
  return handleGetScoreDelta(c.req.raw, c.env, c.get('tenant'));
});

app.get('/api/my/scoring/summary', async (c) => {
  return handleGetScoringSummary(c.req.raw, c.env, c.get('tenant'));
});

// Agent context — lean distilled summary for AI agent workflows (session or Bearer auth)
app.get('/api/my/agent-context', async (c) => {
  return handleAgentContext(c.req.raw, c.env);
});

// Site history — time-series snapshots for trend analysis and agent knowledge base
app.get('/api/my/site-history', async (c) => {
  return handleSiteHistory(c.req.raw, c.env);
});

// Growth Plan — GET latest plan + history; POST /generate to force-refresh
app.get('/api/my/growth-plan', async (c) => {
  const sessionUser = await getSessionUser(c.req.raw, c.env);
  if (!sessionUser) {
    return c.json({ error: 'Not authenticated' }, 401);
  }
  const { createVisibilityGrowthPlanner } = await import('../ai/visibility-growth-planner.mjs');
  const planner = createVisibilityGrowthPlanner(c.env);
  const scope = `user:${sessionUser.email}`;
  const view = await planner.getGrowthView(scope);
  return c.json({ ok: true, data: view });
});

app.post('/api/my/growth-plan/generate', async (c) => {
  const sessionUser = await getSessionUser(c.req.raw, c.env);
  if (!sessionUser) {
    return c.json({ error: 'Not authenticated' }, 401);
  }
  const tenant = c.get('tenant');
  const tenantSiteId = tenant?.siteId || null;

  const cacheKey = `user:${sessionUser.email}:latest-consolidated`;
  const cached = await c.env.KV_ANALYTICS.get(cacheKey, 'json').catch(() => null);
  const consolidatedData = cached?.data || cached || null;

  if (!consolidatedData) {
    return c.json(
      { error: 'No analytics data available yet. Load the cockpit dashboard first.' },
      404
    );
  }

  const { createVisibilityGrowthPlanner } = await import('../ai/visibility-growth-planner.mjs');
  const planner = createVisibilityGrowthPlanner(c.env);
  const scope = `user:${sessionUser.email}`;
  const plan = await planner.generateAndSave(scope, consolidatedData, {
    tenantId: tenantSiteId,
    siteId: tenantSiteId,
  });
  return c.json({ ok: true, data: plan });
});

// Cockpit nav telemetry — keepalive beacon from overflow actions
app.post('/api/my/nav-event', async (c) => {
  try {
    const body = await c.req.json().catch(() => null);
    const target = typeof body?.target === 'string' ? body.target.trim().slice(0, 64) : '';
    if (!target) {
      return c.json({ ok: true });
    }

    const source = typeof body?.source === 'string' ? body.source.trim().slice(0, 32) : 'overflow';
    const destination =
      typeof body?.destination === 'string' ? body.destination.trim().slice(0, 160) : '';
    const sessionUser = await getSessionUser(c.req.raw, c.env);
    const rememberedEmail = await getRememberedEmail(c.req.raw, c.env);
    const email = sessionUser?.email || rememberedEmail || 'anonymous';
    const journeyEvent =
      target === 'overflow-menu'
        ? JOURNEY_EVENTS.COCKPIT_OVERFLOW_OPENED
        : JOURNEY_EVENTS.COCKPIT_NAV_CLICKED;
    const detail = [source, target, destination].filter(Boolean).join(' | ').slice(0, 220);

    c.executionCtx.waitUntil(
      logJourneyEvent(c.env, email, journeyEvent, {
        page: '/my',
        detail,
        source,
        target,
        destination,
      })
    );
  } catch {
    /* sendBeacon — always 200 */
  }

  return c.json({ ok: true });
});

// Loop control telemetry — logs human steering interactions in cockpit loop view
app.post('/api/my/loop-control-event', async (c) => {
  try {
    const body = await c.req.json().catch(() => null);
    const controlRaw = typeof body?.control === 'string' ? body.control : '';
    const statusRaw = typeof body?.status === 'string' ? body.status : '';
    const detailRaw = typeof body?.detail === 'string' ? body.detail : '';
    const control = controlRaw.trim().toLowerCase().replace(/[^a-z_]/g, '').slice(0, 40);
    const status = statusRaw.trim().toLowerCase().replace(/[^a-z_]/g, '').slice(0, 24) || 'triggered';
    const detail = detailRaw.trim().slice(0, 220);
    if (!control) {
      return c.json({ ok: true });
    }

    const sessionUser = await getSessionUser(c.req.raw, c.env);
    const rememberedEmail = await getRememberedEmail(c.req.raw, c.env);
    const email = sessionUser?.email || rememberedEmail || 'anonymous';

    c.executionCtx.waitUntil(
      logJourneyEvent(c.env, email, JOURNEY_EVENTS.LOOP_CONTROL_USED, {
        page: '/my#view-loop',
        detail: [control, status, detail].filter(Boolean).join(' | ').slice(0, 220),
        control,
        status,
      })
    );
  } catch {
    /* sendBeacon/fetch keepalive telemetry — always 200 */
  }

  return c.json({ ok: true });
});

// Keyword rank history — position history from D1
app.get('/api/my/keyword-history', async (c) => {
  const { getKeywordHistory: getKwHistory } = await import('../database/rank-tracker.mjs');
  const locale = c.req.header('accept-language')?.split(',')?.[0]?.trim()?.slice(0, 2) || 'en';
  const db = c.env.DB;
  if (!db) {
    return c.json({ ok: false, error: getMessage('NOT_AVAILABLE', {}, locale) }, 503);
  }
  const url = new URL(c.req.url);
  const query = url.searchParams.get('q');
  if (!query) {
    return c.json({ ok: false, error: getMessage('MISSING_QUERY_PARAM', {}, locale) }, 400);
  }
  const siteId = c.get('tenant')?.siteId || c.env.SITE_ID || 'default';
  const limit = Math.min(parseInt(url.searchParams.get('limit') || '90', 10), 365);
  const history = await getKwHistory(db, siteId, query, limit);
  return c.json({ ok: true, data: history });
});

// User settings
app.get('/my/settings', async (c) => {
  return handleUserSettings(c.req.raw, c.env, c.get('tenant'));
});
app.post('/my/settings', async (c) => {
  return handleSaveUserSettings(c.req.raw, c.env, c.get('tenant'), c.executionCtx);
});

// Outbound prospecting
app.get('/my/outbound', async (c) => {
  return handleGetOutboundPage(c.req.raw, c.env, c.get('tenant'));
});
app.get('/my/outbound/summary', async (c) => {
  return handleGetOutboundSummary(c.req.raw, c.env, c.get('tenant'));
});
app.get('/my/outbound/control-usage', async (c) => {
  return handleGetOutboundControlUsage(c.req.raw, c.env, c.get('tenant'));
});
app.get('/my/outbound/reports/weekly', async (c) => {
  return handleGetOutboundWeeklyReportPage(c.req.raw, c.env, c.get('tenant'));
});
app.post('/my/outbound/activate', async (c) => {
  return handleActivateOutbound(c.req.raw, c.env, c.get('tenant'));
});
app.post('/my/outbound/pause', async (c) => {
  return handlePauseOutbound(c.req.raw, c.env, c.get('tenant'));
});
app.post('/my/outbound/acquire-free-data', async (c) => {
  return handleAcquireFreeData(c.req.raw, c.env, c.get('tenant'));
});
app.post('/my/outbound/settings', async (c) => {
  return handleOutboundSettings(c.req.raw, c.env, c.get('tenant'));
});
app.get('/my/outbound/pending', async (c) => {
  return handleGetPendingPage(c.req.raw, c.env, c.get('tenant'));
});
app.post('/my/outbound/approve', async (c) => {
  return handleApproveProspect(c.req.raw, c.env, c.get('tenant'));
});
app.post('/my/outbound/reject', async (c) => {
  return handleRejectProspect(c.req.raw, c.env, c.get('tenant'));
});
app.post('/my/outbound/override', async (c) => {
  return handleOverrideDecision(c.req.raw, c.env, c.get('tenant'));
});
app.post('/my/outbound/context', async (c) => {
  return handleAddOutboundContext(c.req.raw, c.env, c.get('tenant'));
});
app.post('/my/outbound/mark-irrelevant', async (c) => {
  return handleMarkOutboundIrrelevant(c.req.raw, c.env, c.get('tenant'));
});
app.post('/my/outbound/escalate', async (c) => {
  return handleEscalateOutboundReview(c.req.raw, c.env, c.get('tenant'));
});
app.post('/my/outbound/edit-details', async (c) => {
  return handleEditOutboundDetails(c.req.raw, c.env, c.get('tenant'));
});
app.get('/my/outbound/record/:id', async (c) => {
  return handleGetProspectDetail(c.req.raw, c.env, c.get('tenant'), c.req.param('id'));
});

// Logout — destroy session only, keep remember cookie so user sees "Welcome back"
app.get('/my/logout', async (c) => {
  const authIdentity = c.get('tenant')?.config?.authIdentity || {};
  const clearCookie = await destroySession(c.req.raw, c.env, {
    siteId: c.get('tenant')?.siteId,
    authIdentity,
  });
  logJourneyEvent(c.env, 'session', JOURNEY_EVENTS.SESSION_DESTROYED, { page: '/my/logout' }).catch(
    () => { }
  ); /* silent: telemetry */
  const headers = new Headers([
    ['Location', '/my'],
    ['Set-Cookie', clearCookie],
    ['Cache-Control', 'no-store'],
  ]);
  const authSecurityHeaders = buildAuthSecurityHeaders(c.req.raw, authIdentity, {
    cacheControl: 'no-store',
  });
  for (const [key, value] of Object.entries(authSecurityHeaders)) {
    headers.set(key, value);
  }
  return new Response(null, {
    status: 302,
    headers,
  });
});

// Quick-login — re-authenticate via remember cookie without full OAuth
app.post('/my/quick-login', async (c) => {
  const locale = c.req.header('accept-language')?.split(',')?.[0]?.trim()?.slice(0, 2) || 'en';
  const email = await getRememberedEmail(c.req.raw, c.env);
  if (!email) {
    return c.json({ error: getMessage('NO_REMEMBERED_SESSION', {}, locale) }, 401);
  }
  // Verify tokens are healthy (not just present) before granting a session
  const userTenant = c.get('tenant')?.withSiteId(userSiteId(email));
  let tokenHealthy = false;
  if (userTenant) {
    try {
      const oauth = new OAuthIntegration(c.env, userTenant);
      const tokenStatus = await oauth.getStatus('gsc');
      tokenHealthy =
        tokenStatus.connected && !(tokenStatus.isExpired && (tokenStatus.refreshFailures || 0) > 2);
    } catch {
      tokenHealthy = false;
    }
  }
  if (!tokenHealthy) {
    logJourneyEvent(c.env, email, JOURNEY_EVENTS.QUICK_LOGIN_FAILED, {
      detail: 'token_revoked_or_expired',
    }).catch(() => { }); /* silent: telemetry */
    const authIdentity = c.get('tenant')?.config?.authIdentity || {};
    const clearCookieHdr = await clearRememberCookie(c.req.raw, c.env, {
      siteId: c.get('tenant')?.siteId,
      authIdentity,
    });
    const headers = new Headers([
      ['Location', '/my'],
      ['Set-Cookie', clearCookieHdr],
      ['Cache-Control', 'no-store'],
    ]);
    const authSecurityHeaders = buildAuthSecurityHeaders(c.req.raw, authIdentity, {
      cacheControl: 'no-store',
    });
    for (const [key, value] of Object.entries(authSecurityHeaders)) {
      headers.set(key, value);
    }
    return new Response(null, {
      status: 302,
      headers,
    });
  }
  const authIdentity = c.get('tenant')?.config?.authIdentity || {};
  const session = await createSession(c.env, email, c.req.raw, {
    siteId: c.get('tenant')?.siteId,
    authIdentity,
  });
  logJourneyEvent(c.env, email, JOURNEY_EVENTS.QUICK_LOGIN, { page: '/my/quick-login' }).catch(
    () => { }
  ); /* silent: telemetry */
  const headers = new Headers([
    ['Content-Type', 'application/json'],
    ['Set-Cookie', session.cookieHeader],
    ['Cache-Control', 'no-store'],
  ]);
  const authSecurityHeaders = buildAuthSecurityHeaders(c.req.raw, authIdentity, {
    cacheControl: 'no-store',
  });
  for (const [key, value] of Object.entries(authSecurityHeaders)) {
    headers.set(key, value);
  }
  return new Response(JSON.stringify({ success: true }), {
    status: 200,
    headers,
  });
});

// Forget — clear remember cookie entirely (user clicked "Not you?")
app.get('/my/forget', async (c) => {
  const forgotEmail = await getRememberedEmail(c.req.raw, c.env);
  if (forgotEmail) {
    logJourneyEvent(c.env, forgotEmail, JOURNEY_EVENTS.FORGET_ME, { page: '/my/forget' }).catch(
      () => { }
    );
  } /* silent: telemetry */
  const authIdentity = c.get('tenant')?.config?.authIdentity || {};
  const clearCookieHdr = await clearRememberCookie(c.req.raw, c.env, {
    siteId: c.get('tenant')?.siteId,
    authIdentity,
  });
  const headers = new Headers([
    ['Location', '/my'],
    ['Set-Cookie', clearCookieHdr],
    ['Cache-Control', 'no-store'],
  ]);
  const authSecurityHeaders = buildAuthSecurityHeaders(c.req.raw, authIdentity, {
    cacheControl: 'no-store',
  });
  for (const [key, value] of Object.entries(authSecurityHeaders)) {
    headers.set(key, value);
  }
  return new Response(null, {
    status: 302,
    headers,
  });
});

// Enterprise inquiry (requires session + Growth tier)
app.post('/my/enterprise', requireTier('growth'), async (c) => {
  const sessionUser = await getSessionUser(c.req.raw, c.env);
  if (!sessionUser) {
    return jsonError('Not authenticated — session required', 401, c.req.raw);
  }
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
// Share System Routes
// ═══════════════════════════════════════════════════════════════════════════

// Share Management page (HTML) — session-gated
app.get('/my/shares', async (c) => {
  // If JSON requested (API client), return share list data
  const accept = c.req.header('Accept') || '';
  if (accept.includes('application/json')) {
    return handleListShares(c.req.raw, c.env, c.get('tenant'));
  }
  return handleShareManagementPage(c.req.raw, c.env, c.get('tenant'));
});

// Share API — JSON endpoints (session-gated inside handlers, tier-gated)
app.post('/my/shares', requireTier('starter'), async (c) => {
  return handleCreateShare(c.req.raw, c.env, c.get('tenant'), c.executionCtx);
});
app.delete('/my/shares/:token', requireTier('starter'), async (c) => {
  return handleRevokeShare(c.req.raw, c.env, c.get('tenant'), c.executionCtx, c.req.param('token'));
});
app.patch('/my/shares/:token/pause', requireTier('starter'), async (c) => {
  return handleTogglePause(c.req.raw, c.env, c.get('tenant'), c.req.param('token'));
});

// Public share view (no auth — token-based access)
// Applies tenant embed CSP so partners can iframe the share cockpit in their own apps.
app.get('/s/:token', async (c) => {
  const response = await handleShareCockpit(
    c.req.raw,
    c.env,
    c.get('tenant'),
    c.executionCtx,
    c.req.param('token')
  );
  const allowedOrigins = c.get('tenant')?.config?.embed?.allowedEmbedOrigins ?? [];
  const embedCsp = resolveEmbedContentSecurityPolicy(allowedOrigins);
  const headers = new Headers(response.headers);
  headers.set('Content-Security-Policy', embedCsp);
  // When embedding is allowed, X-Frame-Options must be removed so browsers honour CSP instead
  if (allowedOrigins.length > 0) {
    headers.delete('X-Frame-Options');
  }
  return new Response(response.body, { status: response.status, headers });
});

// Collaborator action (mark step done via share token)
app.post('/s/:token/actions/:actionId/done', async (c) => {
  return handleShareAction(
    c.req.raw,
    c.env,
    c.get('tenant'),
    c.executionCtx,
    c.req.param('token'),
    c.req.param('actionId')
  );
});

// Share CTA tracking (anonymous — tracks engagement from share recipients)
app.post('/api/share-cta', async (c) => {
  return handleShareCTATracking(c.req.raw, c.env, c.executionCtx);
});

// Share via email (authenticated — sends share link to recipient, requires Starter+)
app.post('/api/share-email', requireTier('starter'), async (c) => {
  const locale = c.req.header('accept-language')?.split(',')?.[0]?.trim()?.slice(0, 2) || 'en';
  const sessionUser = await getSessionUser(c.req.raw, c.env);
  if (!sessionUser?.email) {
    return c.json({ ok: false, error: getMessage('AUTHENTICATION_REQUIRED', {}, locale) }, 401);
  }
  return handleShareEmail(c.req.raw, c.env, sessionUser.email, c.executionCtx);
});

// ═══════════════════════════════════════════════════════════════════════════
// Webhook Subscription Routes (/my/webhooks — session-gated, Growth tier)
// ═══════════════════════════════════════════════════════════════════════════

app.get('/my/webhooks', requireTier('growth'), async (c) => {
  const sessionUser = await getSessionUser(c.req.raw, c.env);
  if (!sessionUser) {
    return c.json({ ok: false, error: 'Authentication required' }, 401);
  }
  return handleListWebhooks(c.req.raw, c.env, c.get('tenant'));
});

app.post('/my/webhooks', requireTier('growth'), async (c) => {
  const sessionUser = await getSessionUser(c.req.raw, c.env);
  if (!sessionUser) {
    return c.json({ ok: false, error: 'Authentication required' }, 401);
  }
  return handleCreateWebhook(c.req.raw, c.env, c.get('tenant'));
});

app.patch('/my/webhooks/:subId', requireTier('growth'), async (c) => {
  const sessionUser = await getSessionUser(c.req.raw, c.env);
  if (!sessionUser) {
    return c.json({ ok: false, error: 'Authentication required' }, 401);
  }
  return handleUpdateWebhook(c.req.raw, c.env, c.get('tenant'), c.req.param('subId'));
});

app.delete('/my/webhooks/:subId', requireTier('growth'), async (c) => {
  const sessionUser = await getSessionUser(c.req.raw, c.env);
  if (!sessionUser) {
    return c.json({ ok: false, error: 'Authentication required' }, 401);
  }
  return handleDeleteWebhook(c.req.raw, c.env, c.get('tenant'), c.req.param('subId'));
});

// Internal webhook delivery trigger (service-binding or admin token only)
app.post('/api/webhooks/deliver', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return c.json({ ok: false, error: 'Unauthorized' }, 401);
  }
  return handleInternalWebhookDeliver(c.req.raw, c.env, c.executionCtx);
});

// Integration management APIs
app.get('/api/integrations/provisioning-check', async (c) => {
  const hasAccess =
    isServiceBindingOrAdmin(c.req.raw, c.env) || (await isAuthorizedAPIRequest(c.req.raw, c.env));
  if (!hasAccess) {
    return c.json({ ok: false, error: 'Unauthorized' }, 401);
  }
  return handleProvisioningCheck(c.req.raw, c.env, c.get('tenant'));
});

app.get('/api/integrations/provisioning-gate', async (c) => {
  const hasAccess =
    isServiceBindingOrAdmin(c.req.raw, c.env) || (await isAuthorizedAPIRequest(c.req.raw, c.env));
  if (!hasAccess) {
    return c.json({ ok: false, error: 'Unauthorized' }, 401);
  }
  return handleProvisioningGate(c.req.raw, c.env, c.get('tenant'));
});

app.get('/api/integrations/usage-dashboard', async (c) => {
  const hasAccess =
    isServiceBindingOrAdmin(c.req.raw, c.env) || (await isAuthorizedAPIRequest(c.req.raw, c.env));
  if (!hasAccess) {
    return c.json({ ok: false, error: 'Unauthorized' }, 401);
  }
  return handleRateLimitUsageDashboard(c.req.raw, c.env, c.get('tenant'));
});

app.get('/api/integrations/webhooks/delivery', requireTier('growth'), async (c) => {
  return handleWebhookDeliveryOverview(c.req.raw, c.env, c.get('tenant'));
});

app.post('/api/integrations/webhooks/delivery/test', requireTier('growth'), async (c) => {
  return handleWebhookDeliveryTest(c.req.raw, c.env, c.get('tenant'), c.executionCtx);
});

// ═══════════════════════════════════════════════════════════════════════════
// Partner Admin Portal Routes
// ═══════════════════════════════════════════════════════════════════════════

// Partner portal SPA
app.get('/partner/admin', (c) => handlePartnerPortal(c.req.raw, c.env, c.get('tenant')));

// Partner API — list tenants
app.get('/api/partner/tenants', (c) => handlePartnerListTenants(c.req.raw, c.env));

// Partner API — single tenant detail
app.get('/api/partner/tenants/:tenantId', (c) =>
  handlePartnerGetTenantDetails(c.req.raw, c.env, c.req.param('tenantId'))
);

// Partner API — update tenant branding
app.patch('/api/partner/tenants/:tenantId/branding', (c) =>
  handlePartnerUpdateTenantBranding(c.req.raw, c.env, c.req.param('tenantId'), c.executionCtx)
);

// Partner API — per-tenant usage
app.get('/api/partner/tenants/:tenantId/usage', (c) =>
  handlePartnerGetTenantUsage(c.req.raw, c.env, c.req.param('tenantId'))
);

// Partner API — sandbox toggle
app.post('/api/partner/tenants/:tenantId/sandbox', (c) =>
  handlePartnerSandboxToggle(c.req.raw, c.env, c.req.param('tenantId'), c.executionCtx)
);

// Partner API — usage rollup across all tenants
app.get('/api/partner/usage-rollup', (c) => handlePartnerUsageRollup(c.req.raw, c.env));

// Partner API — config revision history
app.get('/api/partner/tenants/:tenantId/config-history', (c) =>
  handlePartnerTenantConfigHistory(c.req.raw, c.env, c.req.param('tenantId'))
);

// Partner API — config rollback
app.post('/api/partner/tenants/:tenantId/config-history/:revisionId/rollback', (c) =>
  handlePartnerTenantConfigRollback(
    c.req.raw,
    c.env,
    c.req.param('tenantId'),
    c.req.param('revisionId'),
    c.executionCtx
  )
);

// Partner API — offboarding export bundle
app.get('/api/partner/tenants/:tenantId/offboarding-export', (c) =>
  handlePartnerTenantOffboardingExport(c.req.raw, c.env, c.req.param('tenantId'))
);

// Partner API — consent-gated offboarding
app.post('/api/partner/tenants/:tenantId/offboard', (c) =>
  handlePartnerTenantOffboard(c.req.raw, c.env, c.req.param('tenantId'), c.executionCtx)
);

// Partner API — incident notification payload redaction preview/delivery
app.post('/api/partner/tenants/:tenantId/incident-notification', (c) =>
  handlePartnerIncidentNotification(c.req.raw, c.env, c.req.param('tenantId'))
);

// SLA status — tenant-scoped, vendor-agnostic
app.get('/api/sla/status', (c) => handleSlaStatus(c.req.raw, c.env, c.get('tenant')));

// ── Mobile & PWA ─────────────────────────────────────────────────────────────
// Public manifest — served to the browser during PWA install; tenant-branded.
app.get('/manifest.webmanifest', (c) => handlePwaManifest(c.req.raw, c.env, c.get('tenant')));
// Public consuming-app service worker and registration helper.
app.get('/sw.js', () => handleServiceWorkerScript());
app.get('/mobile-pwa-register.js', () => handlePwaRegisterScript());
// Admin: mobile config summary for partner portal.
app.get('/api/mobile/config', (c) => handleMobileConfig(c.req.raw, c.env));
app.get('/api/mobile/push/public-key', (c) => handleMobilePushPublicKey(c.req.raw, c.env));
app.get('/api/admin/mobile/audit', (c) => handleMobileWhiteLabelAudit(c.req.raw, c.env));
app.get('/api/admin/render-diagnostics', (c) => handleRenderDiagnosticsAdmin(c.req.raw, c.env));
// A9 admin observability surface — see user-cockpit.mjs handlers for full
// docs. All require role==='admin'. List / read are pure observability;
// warm triggers a real GSC fetch + KV write using the user's own OAuth token.
app.get('/api/admin/users/cockpit-cache', (c) => handleAdminUserCockpitCacheList(c.req.raw, c.env));
app.get('/api/admin/users/:email/consolidated', (c) => handleAdminUserConsolidatedRead(c.req.raw, c.env));
app.post('/api/admin/users/:email/warm', (c) => handleAdminUserCockpitWarm(c.req.raw, c.env, c.get('tenant')));

// ── Compliance & Data Residency ───────────────────────────────────────────────
app.get('/api/compliance/data-residency', (c) => handleDataResidency(c.req.raw, c.env));
app.get('/api/compliance/audit-export', (c) => handleAuditExport(c.req.raw, c.env));
app.get('/api/compliance/dpa-status', (c) => handleDpaStatus(c.req.raw, c.env));
app.get('/api/compliance/summary', (c) => handleComplianceSummary(c.req.raw, c.env));

// ═══════════════════════════════════════════════════════════════════════════
// Infrastructure Routes
// ═══════════════════════════════════════════════════════════════════════════

app.get('/health', async (c) => {
  return handleHealthCheck(c.req.raw, c.env);
});

// SLI/SLO diagnostic endpoint (admin only)
app.get('/api/diagnostics/slo', async (c) => {
  const locale = c.req.header('accept-language')?.split(',')?.[0]?.trim()?.slice(0, 2) || 'en';
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return c.json({ error: getMessage('UNAUTHORIZED', {}, locale) }, 401);
  }
  const { getDiagnosticData } = await import('../observability/sli-slo.mjs');
  return c.json(getDiagnosticData());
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
  return withCors(
    await handleOAuthRoutes(c.req.raw, c.env, c.get('tenant'), isAdmin, c.executionCtx),
    c.req.raw
  );
});
app.all('/admin/oauth/*', async (c) => {
  const isAdmin = isServiceBindingOrAdmin(c.req.raw, c.env);
  return withCors(
    await handleOAuthRoutes(c.req.raw, c.env, c.get('tenant'), isAdmin, c.executionCtx),
    c.req.raw
  );
});

// Enterprise SSO routes (OIDC / SAML app-layer execution)
app.all('/api/auth/sso/*', async (c) => {
  return withCors(
    await handleEnterpriseSsoRoutes(c.req.raw, c.env, c.get('tenant'), c.executionCtx),
    c.req.raw
  );
});

// Tenant management (admin only)
app.all('/api/tenants/*', async (c) => {
  const hasTenantRouteAccess =
    isServiceBindingOrAdmin(c.req.raw, c.env) || (await isAuthorizedAPIRequest(c.req.raw, c.env));
  if (!hasTenantRouteAccess) {
    return jsonError('Unauthorized — admin or authenticated owner access required', 403, c.req.raw);
  }
  return withCors(await handleTenantRoutes(c.req.raw, c.env), c.req.raw);
});
app.all('/api/tenants', async (c) => {
  const hasTenantRouteAccess =
    isServiceBindingOrAdmin(c.req.raw, c.env) || (await isAuthorizedAPIRequest(c.req.raw, c.env));
  if (!hasTenantRouteAccess) {
    return jsonError('Unauthorized — admin or authenticated owner access required', 403, c.req.raw);
  }
  return withCors(await handleTenantRoutes(c.req.raw, c.env), c.req.raw);
});

// Billing status API
app.get('/api/billing/status', async (c) => {
  return withCors(await handleBillingStatus(c.req.raw, c.env, c.get('tenant')), c.req.raw);
});

// Tier & pricing info API (public — no auth needed)
app.get('/api/billing/tiers', async (c) => {
  return withCors(await handleTierInfo(c.req.raw, c.env, c.get('tenant')), c.req.raw);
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
    return jsonError(
      'Unauthorized — this endpoint is for internal service use only',
      403,
      c.req.raw
    );
  }
  return withCors(await handleAnalyticsAPI(c.req.raw, c.env, c.get('tenant')), c.req.raw);
});
app.all('/api/analytics/templates', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError(
      'Unauthorized — this endpoint is for internal service use only',
      403,
      c.req.raw
    );
  }
  return withCors(await handleAnalyticsAPI(c.req.raw, c.env, c.get('tenant')), c.req.raw);
});
app.all('/api/analytics/*', async (c) => {
  if (!(await isAuthorizedAPIRequest(c.req.raw, c.env))) {
    return jsonError('Unauthorized — use Bearer token or access from dashboard', 401, c.req.raw);
  }
  return withCors(await handleAnalyticsAPI(c.req.raw, c.env, c.get('tenant')), c.req.raw);
});
app.all('/api/analytics-consolidated', async (c) => {
  if (!(await isAuthorizedAPIRequest(c.req.raw, c.env))) {
    return jsonError('Unauthorized — use Bearer token or access from dashboard', 401, c.req.raw);
  }
  return withCors(await handleAnalyticsAPI(c.req.raw, c.env, c.get('tenant')), c.req.raw);
});
app.all('/api/analytics-consolidated/*', async (c) => {
  if (!(await isAuthorizedAPIRequest(c.req.raw, c.env))) {
    return jsonError('Unauthorized — use Bearer token or access from dashboard', 401, c.req.raw);
  }
  return withCors(await handleAnalyticsAPI(c.req.raw, c.env, c.get('tenant')), c.req.raw);
});
app.all('/api/recommendations', async (c) => {
  if (!(await isAuthorizedAPIRequest(c.req.raw, c.env))) {
    return jsonError('Unauthorized — use Bearer token or access from dashboard', 401, c.req.raw);
  }
  return withCors(await handleAnalyticsAPI(c.req.raw, c.env, c.get('tenant')), c.req.raw);
});
app.all('/api/metrics', async (c) => {
  if (!(await isAuthorizedAPIRequest(c.req.raw, c.env))) {
    return jsonError('Unauthorized — use Bearer token or access from dashboard', 401, c.req.raw);
  }
  return withCors(await handleAnalyticsAPI(c.req.raw, c.env, c.get('tenant')), c.req.raw);
});
app.all('/api/insights', async (c) => {
  if (!(await isAuthorizedAPIRequest(c.req.raw, c.env))) {
    return jsonError('Unauthorized — use Bearer token or access from dashboard', 401, c.req.raw);
  }
  return withCors(await handleAnalyticsAPI(c.req.raw, c.env, c.get('tenant')), c.req.raw);
});

// AI Engine routes — full credit gate + rate limiting handled by ai-gate.mjs
app.all('/api/ai/*', async (c) => {
  return handleAIRequest(c.req.raw, c.env, c.get('tenant'));
});

// Action tracking routes — auth required
app.all('/api/actions/*', async (c) => {
  if (
    !isServiceBindingOrAdmin(c.req.raw, c.env) &&
    !(await isAuthorizedAPIRequest(c.req.raw, c.env))
  ) {
    return jsonError('Unauthorized — use Bearer token or access from dashboard', 401, c.req.raw);
  }
  return withCors(await handleActionRoutes(c.req.raw, c.env, c.get('tenant')), c.req.raw);
});

// Feedback routes — auth required
app.all('/api/feedback/*', async (c) => {
  if (!(await isAuthorizedAPIRequest(c.req.raw, c.env))) {
    return jsonError('Unauthorized — use Bearer token or access from dashboard', 401, c.req.raw);
  }
  return withCors(await handleFeedbackRoutes(c.req.raw, c.env, c.get('tenant')), c.req.raw);
});

// Data management & admin routes
// Explicit compatibility alias for legacy callers/tests that hit this
// concrete endpoint directly.
app.all('/api/data-export', async (c) => {
  return handleDataManagementRoutes(c.req.raw, c.env, verifyAdminToken, c.get('tenant'));
});

app.all('/api/data-*', async (c) => {
  return handleDataManagementRoutes(c.req.raw, c.env, verifyAdminToken, c.get('tenant'));
});

// ── Platform Event Bus endpoint (/platform/events) ──────────────────────
// Receives events from Shopify app (and future nodes) via service binding.
app.post('/platform/events', async (c) => {
  const log = toStructuredConsole(
    requestLogger(c.req.raw, c.env, { service: SERVICE_NAMES.INDEX_NOTIFICATION })
  );
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — service binding or admin required', 403, c.req.raw);
  }
  try {
    const body = await c.req.json();
    const { validateIncomingPlatformEvent } = await import('../platform/event-contracts.mjs');
    const validation = validateIncomingPlatformEvent(body, { enforceCoreEvent: true });
    if (!validation.ok) {
      return c.json(
        {
          ok: false,
          code: 'EVENT_CONTRACT_VALIDATION_FAILED',
          errors: validation.errors,
          warnings: validation.warnings,
        },
        400
      );
    }

    const { emitPlatformEvent } = await import('../platform/event-bus.mjs');
    const normalized = validation.normalized;
    const identity = {
      ...(normalized.identity || {}),
      tenantId: normalized.coreEvent?.tenant_id || c.get('tenant')?.siteId,
    };
    const result = await emitPlatformEvent(c.env, normalized.event, normalized.data || {}, identity, {
      schemaVersion: normalized.schemaVersion,
      schema_version: normalized.schema_version,
      eventId: normalized.eventId,
      correlationId: normalized.correlationId,
      sourceWorker: normalized.sourceWorker,
      channel: normalized.channel,
      sourceEventId: normalized.sourceEventId,
      occurredAt: normalized.occurredAt,
      enforceCoreEvent: true,
    });
    if (result?.error) {
      return c.json({ ok: false, code: result.error, errors: result.validationErrors || [] }, 400);
    }
    return c.json({ ok: true, warnings: validation.warnings, ...result });
  } catch (e) {
    log.error('[Platform Events] Error:', e.message);
    return c.json({ ok: false, error: e.message }, 500);
  }
});

// ── Platform Event Contracts (/platform/events/catalog) ─────────────────
// Admin/internal-only: machine-readable contract snapshot for integration tests.
app.get('/platform/events/catalog', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — service binding or admin required', 403, c.req.raw);
  }
  const { EVENT_SCHEMA, getEventContractSnapshot } = await import('../platform/event-contracts.mjs');
  return c.json({
    ok: true,
    schema: EVENT_SCHEMA,
    count: getEventContractSnapshot().length,
    events: getEventContractSnapshot(),
  });
});

// ── Platform Event Journal (/platform/events/journal) ────────────────────
// Admin/internal-only: read the event stream for debugging or consumption.
app.get('/platform/events/journal', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — service binding or admin required', 403, c.req.raw);
  }
  const { getEventJournal } = await import('../platform/event-bus.mjs');
  const url = new URL(c.req.url);
  const result = await getEventJournal(c.env, {
    limit: parseInt(url.searchParams.get('limit') || '50'),
    afterId: url.searchParams.get('afterId') || undefined,
    source: url.searchParams.get('source') || undefined,
    plgStage: url.searchParams.get('plgStage') || undefined,
  });
  return c.json({ ok: true, ...result });
});

// ── Lead Profile (/platform/lead) ────────────────────────────────────────
app.get('/platform/lead', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — service binding or admin required', 403, c.req.raw);
  }
  const { getLeadProfile } = await import('../platform/event-bus.mjs');
  const url = new URL(c.req.url);
  const identity = {
    email: url.searchParams.get('email') || undefined,
    shop: url.searchParams.get('shop') || undefined,
  };
  const profile = await getLeadProfile(c.env, identity, c.get('tenant')?.siteId);
  return c.json({ ok: true, profile });
});

// ── Identity Resolution (/platform/identity) ────────────────────────────
app.post('/platform/identity/link', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — service binding or admin required', 403, c.req.raw);
  }
  const body = await c.req.json();
  const { linkIdentity } = await import('../platform/event-bus.mjs');
  await linkIdentity(
    c.env,
    body.email,
    body.shop,
    body.source || 'manual',
    c.get('tenant')?.siteId
  );
  return c.json({ ok: true });
});

app.get('/platform/identity/resolve', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — service binding or admin required', 403, c.req.raw);
  }
  const { resolveShopToEmail, resolveEmailToShops } = await import('../platform/event-bus.mjs');
  const url = new URL(c.req.url);
  const shop = url.searchParams.get('shop');
  const email = url.searchParams.get('email');
  const tenantId = c.get('tenant')?.siteId;
  const result = {};
  if (shop) {
    result.email = await resolveShopToEmail(c.env, shop, tenantId);
  }
  if (email) {
    result.shops = await resolveEmailToShops(c.env, email, tenantId);
  }
  return c.json({ ok: true, ...result });
});

// ── Platform Health (/platform/health) ───────────────────────────────────
// Admin-only: event bus forwarding success rates, persistence stats, identity links.
app.get('/platform/health', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }
  const { getHealthStats } = await import('../platform/event-bus.mjs');
  const stats = await getHealthStats(c.env);
  return c.json({ ok: true, eventBus: stats });
});

// ── Platform DLQ (/platform/dlq) ─────────────────────────────────────────
// Admin-only: list and replay failed marketing event forwarding.
app.get('/platform/dlq', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }
  const listed = await c.env.KV_ANALYTICS.list({ prefix: 'dlq:marketing:', limit: 100 });
  const items = [];
  for (const key of listed.keys) {
    const raw = await c.env.KV_ANALYTICS.get(key.name);
    if (raw) {
      items.push({ key: key.name, event: JSON.parse(raw) });
    }
  }
  const { listTelemetryDlqEvents } = await import('../platform/telemetry-store.mjs');
  const telemetryItems = await listTelemetryDlqEvents(c.env, {
    tenantId: new URL(c.req.url).searchParams.get('tenant') || undefined,
    limit: 100,
  });
  return c.json({ ok: true, count: items.length + telemetryItems.length, items, telemetryItems });
});

function getReplayDedupKey(raw) {
  if (typeof raw !== 'string' || !raw) {
    return '';
  }

  try {
    const envelope = JSON.parse(raw);
    const platformEventId =
      typeof envelope?.data?._platformEventId === 'string' ? envelope.data._platformEventId.trim() : '';
    if (platformEventId) {
      return `platform:${platformEventId}`;
    }

    const sourceEventId =
      typeof envelope?.data?._sourceEventId === 'string' ? envelope.data._sourceEventId.trim() : '';
    if (sourceEventId) {
      return `source:${sourceEventId}`;
    }
  } catch {
    // Fall back to the raw envelope when the payload is not valid JSON.
  }

  return `raw:${raw}`;
}

app.post('/platform/dlq/replay', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }
  const body = await c.req.json().catch(() => ({}));
  const limit = Math.max(1, Math.min(Number(body.limit || 50), 200));
  const dryRun = body.dryRun === true;
  if (!dryRun && !c.env.MARKETING) {
    return c.json({ ok: false, error: 'MARKETING binding is required for replay' }, 503);
  }
  const listed = await c.env.KV_ANALYTICS.list({ prefix: 'dlq:marketing:', limit });
  let replayed = 0,
    failed = 0,
    scanned = 0,
    deduped = 0;
  const startedAt = new Date().toISOString();
  const keys = (listed.keys || []).slice().sort((a, b) => a.name.localeCompare(b.name));
  const seenReplayKeys = new Set();

  const { replayTelemetryDlqEvents } = await import('../platform/telemetry-store.mjs');
  const telemetryReplay = dryRun
    ? await replayTelemetryDlqEvents(c.env, { limit, dryRun: true })
    : await replayTelemetryDlqEvents(c.env, { limit, dryRun: false });

  for (const key of keys) {
    scanned++;
    const raw = await c.env.KV_ANALYTICS.get(key.name);
    if (!raw) {
      continue;
    }

    // Deterministic in-run dedupe: prefer stable platform/source event IDs,
    // then fall back to the raw envelope when no identity is available.
    const replayDedupKey = getReplayDedupKey(raw);
    if (seenReplayKeys.has(replayDedupKey)) {
      deduped++;
      await c.env.KV_ANALYTICS.delete(key.name).catch(() => { });
      continue;
    }
    seenReplayKeys.add(replayDedupKey);

    if (dryRun) {
      continue;
    }
    try {
      const resp = await c.env.MARKETING.fetch(
        new Request('https://internal/events', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(c.env.INTERNAL_SECRET ? { 'X-Internal-Secret': c.env.INTERNAL_SECRET } : {}),
            'cf-worker': 'visibility-analytics',
          },
          body: raw,
        })
      );
      if (resp.ok) {
        await c.env.KV_ANALYTICS.delete(key.name);
        replayed++;
      } else {
        failed++;
      }
    } catch {
      failed++;
    }
  }

  // Persist replay audit summary for deterministic runbook traceability.
  const audit = {
    startedAt,
    completedAt: new Date().toISOString(),
    dryRun,
    requestedLimit: limit,
    scanned,
    deduped,
    replayed,
    failed,
    telemetryReplay,
    remainingEstimate: Math.max(0, (keys || []).length - replayed),
  };
  try {
    await c.env.KV_ANALYTICS.put(`dlq:replay:audit:${Date.now()}`, JSON.stringify(audit), {
      expirationTtl: 30 * 24 * 3600,
    });
  } catch {
    /* non-critical */
  }

  return c.json({ ok: true, ...audit });
});

// ── Growth Context APIs (/platform/context/*) ───────────────────────────
// Admin/internal-only deterministic payloads for message-safe downstream usage.
app.get('/platform/context/adoption-summary', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — service binding or admin required', 403, c.req.raw);
  }
  const url = new URL(c.req.url);
  const { buildAdoptionSummary } = await import('../platform/growth-context.mjs');
  const summary = await buildAdoptionSummary(c.env, {
    email: url.searchParams.get('email') || undefined,
    shop: url.searchParams.get('shop') || undefined,
    tenantId: c.get('tenant')?.siteId,
    windowDays: Number(url.searchParams.get('windowDays') || 30),
  });
  return c.json({ ok: true, summary });
});

app.get('/platform/context/health-brief', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — service binding or admin required', 403, c.req.raw);
  }
  const url = new URL(c.req.url);
  const { buildHealthBrief } = await import('../platform/growth-context.mjs');
  const brief = await buildHealthBrief(c.env, {
    email: url.searchParams.get('email') || undefined,
    shop: url.searchParams.get('shop') || undefined,
    tenantId: c.get('tenant')?.siteId,
    windowDays: Number(url.searchParams.get('windowDays') || 30),
  });
  return c.json({ ok: true, brief });
});

app.get('/platform/context/segment-export', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — service binding or admin required', 403, c.req.raw);
  }
  const url = new URL(c.req.url);
  const segments = (url.searchParams.get('segments') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const { buildSegmentExport } = await import('../platform/growth-context.mjs');
  const exportData = await buildSegmentExport(c.env, {
    tenantId: c.get('tenant')?.siteId,
    segments,
    limit: Number(url.searchParams.get('limit') || 200),
  });
  return c.json({ ok: true, export: exportData });
});

// Health status endpoint
app.get('/api/health', async (c) => {
  return handleDataManagementRoutes(c.req.raw, c.env, verifyAdminToken, c.get('tenant'));
});

// ── Admin Insights Proxy (/admin/insights) ───────────────────────────────
// Returns cached insights engine output for admin visibility into latest analysis.
// Uses tenant-scoped KV reads to prevent cross-tenant data leakage.
app.get('/admin/insights', async (c) => {
  const locale = c.req.header('accept-language')?.split(',')?.[0]?.trim()?.slice(0, 2) || 'en';
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }
  try {
    const tenant = c.get('tenant');
    const kvGet = tenant?.kvGet ? (k, t) => tenant.kvGet(k, t) : null;

    if (!kvGet && !c.env?.KV_ANALYTICS) {
      return c.json({ ok: false, error: getMessage('KV_NOT_BOUND', {}, locale) }, 503);
    }

    // Require tenant context — fail closed rather than falling back to unscoped read
    if (!kvGet) {
      return c.json(
        {
          ok: false,
          error: 'Tenant context required — cannot serve unscoped insights',
        },
        400
      );
    }

    const data = await kvGet('latest-insights-engine', 'json');
    if (!data) {
      return c.json({
        ok: true,
        insights: null,
        message: getMessage('NO_INSIGHTS_GENERATED_YET', {}, locale),
      });
    }
    return c.json({
      ok: true,
      tenantId: tenant.siteId || null,
      summary: data.summary || null,
      insightCount: data.insights?.length || 0,
      topInsights: (data.insights || []).slice(0, 10),
      generatedAt: data.generatedAt || null,
    });
  } catch (e) {
    return c.json({ ok: false, error: e.message }, 500);
  }
});

// ── Error Dashboard (/admin/errors) ──────────────────────────────────────
app.get('/admin/errors', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }
  return handleGetErrors(c);
});
app.post('/admin/errors/clear', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }
  return handleClearErrors(c);
});

// ── User Journey Dashboard (/admin/users) ────────────────────────────────
app.get('/admin/users', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }
  return handleAdminUsers(c);
});

// ── Admin Enrichment Trigger (/admin/enrich) ─────────────────────────────
app.post('/admin/enrich', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }
  return handleAdminEnrich(c);
});

// ── Admin Cockpit Diagnostic (/admin/my-diagnostic) ─────────────────────
app.post('/admin/my-diagnostic', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }
  return handleAdminMyDiagnostic(c);
});

// ── Admin AI Probe (/admin/ai-probe) — diagnose ai-engine chat endpoint ──
app.get('/admin/ai-probe', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }
  const env = c.env;
  const token = env.AI_ENGINE_TOKEN;
  const baseUrl = env.AI_ENGINE_URL || 'https://ai-engine.wetechfounders.workers.dev';
  const payload = JSON.stringify({
    message: 'Say hello in one sentence.',
    analyticsContext: { role: 'seo-analyst' },
    history: [],
  });
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(env.INTERNAL_SECRET ? { 'X-Internal-Secret': env.INTERNAL_SECRET } : {}),
  };

  const results = {};

  // Probe via service binding if available
  if (env.AI_ENGINE) {
    try {
      const sbResp = await env.AI_ENGINE.fetch(
        new Request(`https://ai-engine/ai/chat`, { method: 'POST', headers, body: payload })
      );
      const sbBody = await sbResp.text();
      results.serviceBinding = { status: sbResp.status, body: sbBody.slice(0, 1000) };
    } catch (err) {
      results.serviceBinding = { error: err.message };
    }
  } else {
    results.serviceBinding = { skipped: 'env.AI_ENGINE not available' };
  }

  // Probe via HTTP fallback
  try {
    const httpResp = await fetch(`${baseUrl}/ai/chat`, { method: 'POST', headers, body: payload });
    const httpBody = await httpResp.text();
    results.http = { status: httpResp.status, body: httpBody.slice(0, 1000) };
  } catch (err) {
    results.http = { error: err.message };
  }

  // Also probe /ai/capabilities for comparison
  try {
    const capResp = await (env.AI_ENGINE
      ? env.AI_ENGINE.fetch(new Request('https://ai-engine/ai/capabilities', { headers }))
      : fetch(`${baseUrl}/ai/capabilities`, { headers }));
    results.capabilities = { status: capResp.status };
  } catch (err) {
    results.capabilities = { error: err.message };
  }

  return c.json({
    binding: env.AI_ENGINE ? 'connected' : 'not-available',
    tokenSet: Boolean(token),
    internalSecretSet: Boolean(env.INTERNAL_SECRET),
    ...results,
  });
});

// ── Admin Insights Engine Trigger (/admin/run-insights) ──────────────────
app.post('/admin/run-insights', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }
  const tenant = c.get('tenant');
  const env = c.env;
  try {
    let consolidatedData;
    if (tenant?.kvGet) {
      consolidatedData = await tenant.kvGet('latest-consolidated', 'json');
    }
    if (!consolidatedData || Object.keys(consolidatedData).length === 0) {
      // Fallback: try unscoped read (dedicated mode or legacy data)
      consolidatedData = await env.KV_ANALYTICS.get('latest-consolidated', 'json');
    }
    if (!consolidatedData || Object.keys(consolidatedData).length === 0) {
      return c.json({ error: 'No consolidated data available — run extraction first' }, 404);
    }
    const { runInsightsEngine } = await import('../insights/insights-engine.mjs');
    const { createAiEngineClient } = await import('../ai/ai-engine-client.mjs');
    const { loadOwnershipRollupsFromR2 } = await import('../insights/answer-surface-trendline.mjs');
    const contentAudit = tenant?.kvGet ? await tenant.kvGet('latest-content-audit', 'json') : null;
    const indexingResults = tenant?.kvGet ? await tenant.kvGet('latest-indexing', 'json') : null;
    const pageSpeed = tenant?.kvGet ? await tenant.kvGet('latest-pagespeed', 'json') : null;
    const ownershipTrendline =
      env.R2_ANALYTICS && tenant?.siteId
        ? await loadOwnershipRollupsFromR2(env.R2_ANALYTICS, {
          tenantId: tenant.siteId,
          siteId: tenant.siteId,
        })
        : null;
    const aiEngine = createAiEngineClient(env);
    const siteUrl = tenant?.getSiteUrl?.() || env.SITE_URL || '';
    const start = Date.now();
    const result = await runInsightsEngine(consolidatedData, {
      siteUrl,
      contentAudit: contentAudit || undefined,
      indexingResults: indexingResults || undefined,
      pageSpeed: pageSpeed || undefined,
      productName: tenant?.brand?.productName || undefined,
      aiEngine: aiEngine?.enabled ? aiEngine : undefined,
      ownershipTrendline: ownershipTrendline || undefined,
      r2Analytics: env.R2_ANALYTICS || undefined,
      tenantId: tenant?.siteId || undefined,
      siteId: tenant?.siteId || undefined,
    });
    const { TTL } = await import('../config/ttl.mjs');
    if (tenant?.kvPut) {
      await tenant.kvPut('latest-insights-engine', JSON.stringify(result), {
        expirationTtl: TTL.CONSOLIDATED_DATA,
      });
    }
    return c.json({
      success: true,
      insightsCount: result.insights?.length || 0,
      durationMs: Date.now() - start,
      categories: (result.insights || []).reduce((acc, i) => {
        acc[i.category] = (acc[i.category] || 0) + 1;
        return acc;
      }, {}),
      severities: (result.insights || []).reduce((acc, i) => {
        acc[i.severity] = (acc[i.severity] || 0) + 1;
        return acc;
      }, {}),
    });
  } catch (err) {
    return c.json({ error: err.message }, 500);
  }
});

// ── Affiliate Pages (HTML) ───────────────────────────────────────────────
app.get('/affiliate', async (c) => {
  const { renderAffiliateApplicationPage } = await import('../render/marketing/affiliate-entry.mjs');
  return renderAffiliateApplicationPage(c.req.raw, c.env);
});
app.get('/affiliate/portal', async (c) => {
  const { renderAffiliatePortalPage } = await import('../render/marketing/affiliate-entry.mjs');
  return renderAffiliatePortalPage(c.req.raw, c.env);
});

// ── Affiliate Routes ─────────────────────────────────────────────────────
// Public: /ref/:code (click tracking redirect)
app.get('/ref/:code', async (c) => {
  return handleAffiliateRoutes(c.req.raw, c.env, c.get('tenant'), false);
});
// Self-service: /api/affiliate/me (session-based)
app.get('/api/affiliate/me', async (c) => {
  return handleAffiliateRoutes(c.req.raw, c.env, c.get('tenant'), false);
});
// Admin: /admin/affiliates (admin-only)
app.get('/admin/affiliates', async (c) => {
  const isAdmin = isServiceBindingOrAdmin(c.req.raw, c.env);
  return handleAffiliateRoutes(c.req.raw, c.env, c.get('tenant'), isAdmin);
});
app.post('/admin/affiliates', async (c) => {
  const isAdmin = isServiceBindingOrAdmin(c.req.raw, c.env);
  return handleAffiliateRoutes(c.req.raw, c.env, c.get('tenant'), isAdmin);
});

// ── Admin index (/admin) — redirect to legacy dashboard (admin-only) ────
app.get('/admin', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }
  const { handleLegacyDashboard } = await import('./routes/admin-routes.mjs');
  return handleLegacyDashboard(c.req.raw, c.env);
});

// ── Admin Migrations (D1 schema management) ─────────────────────────────
app.get('/admin/migrations', async (c) => {
  const locale = c.req.header('accept-language')?.split(',')?.[0]?.trim()?.slice(0, 2) || 'en';
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }
  if (!c.env.DB) {
    return c.json({ error: getMessage('D1_NOT_BOUND', {}, locale) }, 503);
  }
  const { getMigrationStatus } = await import('../database/migration-runner.mjs');
  const status = await getMigrationStatus(c.env.DB);
  return c.json(status);
});
app.post('/admin/migrations/run', async (c) => {
  const locale = c.req.header('accept-language')?.split(',')?.[0]?.trim()?.slice(0, 2) || 'en';
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }
  if (!c.env.DB) {
    return c.json({ error: getMessage('D1_NOT_BOUND', {}, locale) }, 503);
  }
  const { runMigrations } = await import('../database/migration-runner.mjs');
  const result = await runMigrations(c.env.DB);
  return c.json(result, result.error ? 500 : 200);
});

// ── Admin Share List (/admin/shares) — cross-user share visibility ────
app.get('/admin/shares', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }
  const { handleAdminListShares } = await import('../sharing/share-admin.mjs');
  return handleAdminListShares(c.req.raw, c.env, c.get('tenant'));
});

// ── Admin Outbound Pipeline — delegated to focused module ──
app.get('/admin/outbound', async (c) => {
  const { handleAdminOutbound } = await import('../render/admin/outbound-entry.mjs');
  return handleAdminOutbound(c);
});
app.post('/admin/outbound/discover', async (c) => {
  const { handleAdminOutboundDiscover } = await import('../render/admin/outbound-entry.mjs');
  return handleAdminOutboundDiscover(c);
});
app.post('/admin/outbound/enrich', async (c) => {
  const { handleAdminOutboundEnrich } = await import('../render/admin/outbound-entry.mjs');
  return handleAdminOutboundEnrich(c);
});
app.post('/admin/outbound/emit', async (c) => {
  const { handleAdminOutboundEmit } = await import('../render/admin/outbound-entry.mjs');
  return handleAdminOutboundEmit(c);
});
app.get('/admin/outbound/high-intent', async (c) => {
  const { handleAdminOutboundHighIntent } = await import('../render/admin/outbound-entry.mjs');
  return handleAdminOutboundHighIntent(c);
});
app.get('/admin/outbound/metrics', async (c) => {
  const { handleAdminOutboundMetrics } = await import('../render/admin/outbound-entry.mjs');
  return handleAdminOutboundMetrics(c);
});
app.get('/admin/outbound/variants', async (c) => {
  const { handleAdminOutboundVariants } = await import('../render/admin/outbound-entry.mjs');
  return handleAdminOutboundVariants(c);
});
app.get('/admin/outbound/prospect/:id', async (c) => {
  const { handleAdminOutboundProspectDetail } = await import('../render/admin/outbound-entry.mjs');
  return handleAdminOutboundProspectDetail(c);
});
app.post('/admin/outbound/prospect/:id/enqueue', async (c) => {
  const { handleAdminOutboundProspectEnqueue } = await import('../render/admin/outbound-entry.mjs');
  return handleAdminOutboundProspectEnqueue(c);
});

// ── Admin Pricing Controls — context-aware pricing policy/rules ──
app.get('/admin/pricing', async (c) => {
  const { handleAdminPricing } = await import('../render/admin/pricing-entry.mjs');
  return handleAdminPricing(c);
});
app.get('/admin/pricing/config', async (c) => {
  const { handleAdminPricingConfig } = await import('../render/admin/pricing-entry.mjs');
  return handleAdminPricingConfig(c);
});
app.post('/admin/pricing/config', async (c) => {
  const { handleAdminPricingSave } = await import('../render/admin/pricing-entry.mjs');
  return handleAdminPricingSave(c);
});
app.post('/admin/pricing/reset', async (c) => {
  const { handleAdminPricingReset } = await import('../render/admin/pricing-entry.mjs');
  return handleAdminPricingReset(c);
});

// Admin outbound delivery health — aggregates tracking events for admin view
app.get('/admin/outbound/health', async (c) => {
  const { isServiceBindingOrAdmin, jsonError } = await import('./middleware.mjs');
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized', 403, c.req.raw);
  }

  const url = new URL(c.req.url);
  const days = parseInt(url.searchParams.get('days') || '7', 10);
  const eventTypes = [
    'outbound.email_sent',
    'outbound.email_opened',
    'outbound.email_clicked',
    'outbound.email_bounced',
    'outbound.email_complained',
    'outbound.unsubscribed',
  ];

  const dailyStats = [];
  const totals = {};
  eventTypes.forEach((t) => {
    totals[t] = 0;
  });

  for (let i = 0; i < days; i++) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const dateKey = d.toISOString().slice(0, 10);
    const dayCounts = {};

    for (const evType of eventTypes) {
      const logKey = `outbound-tracking:${dateKey}:${evType}`;
      const data = await c.env.KV_ANALYTICS?.get(logKey, 'json').catch(() => null);
      const count = Array.isArray(data) ? data.length : 0;
      dayCounts[evType] = count;
      totals[evType] += count;
    }

    dailyStats.push({ date: dateKey, ...dayCounts });
  }

  // Engagement & report view stats
  const reportKeys = await c.env.KV_ANALYTICS?.list({
    prefix: 'outbound-report-engagement:',
    limit: 100,
  }).catch(() => ({ keys: [] }));
  const totalReportViews = reportKeys?.keys?.length ?? 0;

  return c.json({
    period: `${days} days`,
    totals,
    dailyStats,
    reportEngagement: { uniqueReports: totalReportViews },
    rates: {
      openRate:
        totals['outbound.email_sent'] > 0
          ? ((totals['outbound.email_opened'] / totals['outbound.email_sent']) * 100).toFixed(2) +
          '%'
          : '0.00%',
      clickRate:
        totals['outbound.email_opened'] > 0
          ? ((totals['outbound.email_clicked'] / totals['outbound.email_opened']) * 100).toFixed(
            2
          ) + '%'
          : '0.00%',
      bounceRate:
        totals['outbound.email_sent'] > 0
          ? ((totals['outbound.email_bounced'] / totals['outbound.email_sent']) * 100).toFixed(2) +
          '%'
          : '0.00%',
      unsubscribeRate:
        totals['outbound.email_sent'] > 0
          ? ((totals['outbound.unsubscribed'] / totals['outbound.email_sent']) * 100).toFixed(2) +
          '%'
          : '0.00%',
      complaintRate:
        totals['outbound.email_sent'] > 0
          ? ((totals['outbound.email_complained'] / totals['outbound.email_sent']) * 100).toFixed(
            2
          ) + '%'
          : '0.00%',
    },
  });
});
// NOTE: Send, preview, unsubscribe, and tracking routes belong in marketing worker
// per OUTBOUND_SYSTEM_ARCHITECTURE.md — marketing owns all outreach delivery.

// Outbound tracking — receives reverse events from marketing worker via service binding
app.post('/api/events', async (c) => {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — service binding or admin required', 403, c.req.raw);
  }
  const { handleOutboundTrackingEvent } = await import('../outbound/outbound-tracking.mjs');
  return handleOutboundTrackingEvent(c.req.raw, c.env);
});

app.all('/admin/*', async (c) => {
  // Skip if already handled by specific admin routes
  const pathname = new URL(c.req.url).pathname;
  if (
    pathname.startsWith('/admin/oauth/') ||
    pathname.startsWith('/admin/errors') ||
    pathname.startsWith('/admin/users') ||
    pathname === '/admin/enrich' ||
    pathname === '/admin/ai-probe' ||
    pathname === '/admin/run-insights' ||
    pathname === '/admin/affiliates' ||
    pathname.startsWith('/admin/migrations') ||
    pathname === '/admin/shares' ||
    pathname === '/admin/insights' ||
    pathname.startsWith('/admin/pricing') ||
    pathname.startsWith('/admin/outbound')
  ) {
    return;
  }
  return handleDataManagementRoutes(c.req.raw, c.env, verifyAdminToken, c.get('tenant'));
});

// ═══════════════════════════════════════════════════════════════════════════
// Agent API v1 — Versioned, envelope-wrapped responses
// ═══════════════════════════════════════════════════════════════════════════

app.get('/api/openapi.json', (c) => handleOpenAPISpec(c.req.raw, c.get('tenant')));
// v1Routes enforce API-key auth (agentAuthMiddleware) + requireFeature('api') tier gate
app.route('/api/v1', v1Routes);

// Agent queue, orchestrator, and MCP routes
import { agentRoutes } from '../api/agent-routes.mjs';
app.route('/api/agent', agentRoutes);

// Test-only routes
app.all('/__test/*', async (c) => {
  return handleTestRoutes(c.req.raw, c.env, verifyTestKey);
});

// ═══════════════════════════════════════════════════════════════════════════
// Visual Test Dev Routes — only registered when VISUAL_TEST_MODE === "true"
// SECURITY: These routes must never be reachable in production.
// They are registered lazily so they do not exist in normal runtime.
// ═══════════════════════════════════════════════════════════════════════════

// Keep route declarations static; gate behavior at runtime by env flag.
// Registering routes after the matcher is built throws in Hono.
app.get('/dev/email-preview', async (c) => {
  if (c.env.VISUAL_TEST_MODE !== 'true') {
    return c.json({ error: 'Not found' }, 404);
  }
  const { handleEmailPreviewIndex } = await import('../notifications/dev-email-preview.mjs');
  return handleEmailPreviewIndex(c);
});

app.get('/dev/email-preview/:template', async (c) => {
  if (c.env.VISUAL_TEST_MODE !== 'true') {
    return c.json({ error: 'Not found' }, 404);
  }
  const { handleEmailPreview } = await import('../notifications/dev-email-preview.mjs');
  return handleEmailPreview(c);
});

// Default JSON 404 to preserve previous behavior expected by integration tests
app.notFound((c) => {
  const locale = c.req.header('accept-language')?.split(',')?.[0]?.trim()?.slice(0, 2) || 'en';
  return c.json({ error: getMessage('NOT_FOUND', {}, locale) }, 404);
});

// ═══════════════════════════════════════════════════════════════════════════
// Default Export — Cloudflare Worker interface
// ═══════════════════════════════════════════════════════════════════════════

let _secretsValidated = false;

export default {
  fetch: (request, env, ctx) => {
    if (!_secretsValidated) {
      const result = validateRequiredSecrets(env);
      _secretsValidated = true;
      if (!result.ok) {
        const locale =
          request.headers.get('accept-language')?.split(',')?.[0]?.trim()?.slice(0, 2) || 'en';
        return new Response(
          JSON.stringify({
            error: getMessage('SERVER_MISCONFIGURATION', {}, locale),
            missing: result.missing,
          }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }
    return app.fetch(request, env, ctx);
  },
  scheduled,
  async queue(batch, env) {
    const { ingestQueuedTelemetryMessage } = await import('../platform/telemetry-store.mjs');
    for (const message of batch.messages || []) {
      const result = await ingestQueuedTelemetryMessage(env, message);
      if (result.ok) {
        message.ack?.();
      } else {
        message.retry?.();
      }
    }
  },
};
