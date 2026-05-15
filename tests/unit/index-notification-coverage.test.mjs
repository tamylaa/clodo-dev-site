/**
 * index-notification.mjs — Comprehensive Router Coverage Tests
 *
 * Tests ROUTING behavior, middleware, auth gates, and inline logic.
 * All handler imports are mocked; Hono runs for real.
 *
 * Target: 50%+ branch coverage (from ~15%).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── vi.hoisted helpers (available inside vi.mock factories) ──────────
const { stubResponse } = vi.hoisted(() => ({
  stubResponse: (tag, status = 200) =>
    new Response(JSON.stringify({ handler: tag }), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
}));

// ═══════════════════════════════════════════════════════════════════════
// Mocks — all modules imported by index-notification.mjs
// ═══════════════════════════════════════════════════════════════════════

vi.mock('../../src/workers/middleware.mjs', () => ({
  isServiceBindingOrAdmin: vi.fn(() => false),
  isAuthorizedAPIRequest: vi.fn(() => false),
  withCors: vi.fn((response) => response),
  jsonError: vi.fn((msg, status) =>
    new Response(JSON.stringify({ error: msg }), {
      status: status || 500,
      headers: { 'Content-Type': 'application/json' },
    }),
  ),
  verifyAdminToken: vi.fn(),
  verifyTestKey: vi.fn(),
  verifyInternalSecret: vi.fn(() => false),
  validateRequiredSecrets: vi.fn(() => ({ ok: true, missing: [], warnings: [] })),
  corsHeaders: vi.fn(() => ({})),
  checkRateLimit: vi.fn(async () => ({ limited: false })),
  enforceProductionMutationGuard: vi.fn(() => null),
  buildTenantContextFromConfig: vi.fn((id, config, env) => ({ tenantId: id, config, env })),
}));

vi.mock('../../src/monitoring/error-monitor.mjs', () => ({
  captureError: vi.fn(async () => { }),
  ErrorSeverity: { LOW: 'LOW', MEDIUM: 'MEDIUM', HIGH: 'HIGH', CRITICAL: 'CRITICAL' },
  wrapWithErrorCapture: vi.fn((h) => h),
  getRecentErrors: vi.fn(async () => []),
  clearOldErrorLogs: vi.fn(async () => { }),
  renderErrorPage: vi.fn(() => '<html>Error</html>'),
}));

vi.mock('../../src/render/admin/error-entry.mjs', () => ({
  handleGetErrors: vi.fn(async () => stubResponse('getErrors')),
  handleClearErrors: vi.fn(async () => stubResponse('clearErrors')),
}));

vi.mock('../../src/observability/sli-slo.mjs', () => ({
  sliMiddleware: vi.fn(() => async (_c, next) => { await next(); }),
  getDiagnosticData: vi.fn(() => ({ metrics: {}, windows: [] })),
  sli: { record: vi.fn() },
  SLOS: {},
  checkSLOs: vi.fn(() => []),
  sendAlert: vi.fn(async () => { }),
  scheduledSLOCheck: vi.fn(async () => { }),
}));

vi.mock('../../src/utils/etag.mjs', () => ({
  etagMiddleware: vi.fn(() => async (_c, next) => { await next(); }),
  withETag: vi.fn(async (r) => r),
  fnv1a: vi.fn(() => 'abc123'),
}));

vi.mock('../../src/workers/routes/health-routes.mjs', () => ({
  handleHealthCheck: vi.fn(async () =>
    new Response(JSON.stringify({ status: 'healthy', timestamp: new Date().toISOString() }), {
      headers: { 'Content-Type': 'application/json' },
    }),
  ),
  handleManualTrigger: vi.fn(async () => stubResponse('manualTrigger')),
}));

vi.mock('../../src/workers/routes/cockpit-routes.mjs', () => ({
  handleCockpit: vi.fn(async () => stubResponse('cockpit')),
  handleVisualizationDashboard: vi.fn(async () => stubResponse('visualizationDashboard')),
}));

vi.mock('../../src/api/user-cockpit-handler.mjs', () => ({
  handleUserCockpit: vi.fn(async () => stubResponse('userCockpit')),
  handleRenderDiagnosticsAdmin: vi.fn(async () => stubResponse('renderDiagnosticsAdmin')),
  handleAdminUserCockpitCacheList: vi.fn(async () => stubResponse('adminUserCockpitCacheList')),
  handleAdminUserConsolidatedRead: vi.fn(async () => stubResponse('adminUserConsolidatedRead')),
  handleAdminUserCockpitWarm: vi.fn(async () => stubResponse('adminUserCockpitWarm')),
  handleAgentContext: vi.fn(async () => stubResponse('agentContext')),
  handleSiteHistory: vi.fn(async () => stubResponse('siteHistory')),
}));

vi.mock('../../src/api/cockpit-data-api.mjs', () => ({
  handleCockpitDataAPI: vi.fn(async () => stubResponse('cockpitDataAPI')),
}));

vi.mock('../../src/assets/cockpit-assets.mjs', () => ({
  handleCockpitCSS: vi.fn(async () =>
    new Response('/* css */', { headers: { 'Content-Type': 'text/css' } }),
  ),
  handleCockpitJS: vi.fn(async () =>
    new Response('// js', { headers: { 'Content-Type': 'application/javascript' } }),
  ),
}));

vi.mock('../../src/api/user-settings-handler.mjs', () => ({
  handleUserSettings: vi.fn(async () => stubResponse('userSettings')),
  handleSaveUserSettings: vi.fn(async () => stubResponse('saveUserSettings')),
}));

vi.mock('../../src/render/shared/user-pages.mjs', () => ({
  handleEnterpriseInquiry: vi.fn(async () => stubResponse('enterpriseInquiry')),
}));

vi.mock('../../src/auth/ai-gate.mjs', () => ({
  handleAIRequest: vi.fn(async () => stubResponse('aiRequest')),
}));

vi.mock('../../src/auth/oauth-handler.mjs', () => ({
  handleOAuthRoutes: vi.fn(async () => stubResponse('oauthRoutes')),
}));

vi.mock('../../src/oauth/oauth-integration.mjs', () => ({
  OAuthIntegration: class {
    async getStatus() { return { connected: true, isExpired: false, refreshFailures: 0 }; }
  },
}));

vi.mock('../../src/api/payment-handler.mjs', () => ({
  handleBillingPage: vi.fn(async () => stubResponse('billingPage')),
  handleCheckout: vi.fn(async () => stubResponse('checkout')),
  handlePaymentVerify: vi.fn(async () => stubResponse('paymentVerify')),
  handleCouponValidate: vi.fn(async () => stubResponse('couponValidate')),
  handlePortal: vi.fn(async () => stubResponse('portal')),
  handleStripeWebhook: vi.fn(async () => stubResponse('stripeWebhook')),
  handleRazorpayWebhook: vi.fn(async () => stubResponse('razorpayWebhook')),
  handleBillingStatus: vi.fn(async () => stubResponse('billingStatus')),
  handleTierInfo: vi.fn(async () => stubResponse('tierInfo')),
}));

vi.mock('../../src/workers/routes/api-routes.mjs', () => ({
  handleActionRoutes: vi.fn(async () => stubResponse('actionRoutes')),
  handleFeedbackRoutes: vi.fn(async () => stubResponse('feedbackRoutes')),
  handleAnalyticsAPI: vi.fn(async () => stubResponse('analyticsAPI')),
}));

vi.mock('../../src/workers/routes/admin-routes.mjs', () => ({
  handleDataManagementRoutes: vi.fn(async () => stubResponse('dataManagement')),
  handleTestRoutes: vi.fn(async () => stubResponse('testRoutes')),
  handleLegacyDashboard: vi.fn(async () => stubResponse('legacyDashboard')),
}));

vi.mock('../../src/api/dashboard-actions.mjs', () => ({
  handleDashboardActions: vi.fn(async () => stubResponse('dashboardActions')),
}));

vi.mock('../../src/render/admin/users-entry.mjs', () => ({
  handleAdminUsers: vi.fn(async () => stubResponse('adminUsers')),
}));

vi.mock('../../src/render/admin/enrichment-entry.mjs', () => ({
  handleAdminEnrich: vi.fn(async () => stubResponse('adminEnrich')),
}));

vi.mock('../../src/tenancy/tenant-api.mjs', () => ({
  handleTenantRoutes: vi.fn(async () => stubResponse('tenantRoutes')),
}));

vi.mock('@internal/cloudflare-wl-platform/tenancy', () => ({
  resolveTenantContext: vi.fn(async () => ({
    siteId: 'test-site',
    email: 'test@example.com',
    config: { authIdentity: {} },
    withSiteId: vi.fn((id) => ({
      siteId: id,
      config: { authIdentity: {} },
    })),
  })),
}));

vi.mock('../../src/workers/session.mjs', () => ({
  destroySession: vi.fn(async () => 'session=; Path=/; Max-Age=0'),
  getRememberedEmail: vi.fn(async () => null),
  createSession: vi.fn(async () => ({ cookieHeader: 'session=xyz123; Path=/' })),
  clearRememberCookie: vi.fn(async () => 'remember_email=; Path=/; Max-Age=0'),
  getSessionUser: vi.fn(async () => null),
  userSiteId: vi.fn((e) => e),
  createRememberCookie: vi.fn(async () => 'remember_email=test; Path=/'),
}));

vi.mock('../../src/feedback/journey-tracker.mjs', () => ({
  logJourneyEvent: vi.fn(async () => { }),
  JOURNEY_EVENTS: {
    SESSION_DESTROYED: 'session_destroyed',
    QUICK_LOGIN_FAILED: 'quick_login_failed',
    QUICK_LOGIN: 'quick_login',
    COCKPIT_NAV_CLICKED: 'cockpit_nav_clicked',
    COCKPIT_OVERFLOW_OPENED: 'cockpit_overflow_opened',
    FORGET_ME: 'forget_me',
    FIRST_VISIT: 'first_visit',
    SIGNUP: 'signup',
  },
  getUserJourney: vi.fn(async () => []),
  getRecentJourneyEvents: vi.fn(async () => []),
}));

vi.mock('../../src/config/ttl.mjs', () => ({
  TTL: { CORS_MAX_AGE: 86400 },
  TTL_MS: {},
  TIMEOUTS: { SERVICE_BINDING: 5000 },
  TOKEN_DEFAULTS: {},
}));

vi.mock('../../src/workers/affiliate-handler.mjs', () => ({
  handleAffiliateRoutes: vi.fn(async () => stubResponse('affiliateRoutes')),
  affiliateAttributionMiddleware: vi.fn(async (_c, next) => { await next(); }),
  recordAffiliateConversion: vi.fn(async () => { }),
  _emitMarketingEvent: vi.fn(async () => { }),
}));

vi.mock('../../src/auth/tier-gate.mjs', () => ({
  requireTier: vi.fn(() => async (_c, next) => { await next(); }),
  requireFeature: vi.fn(() => async (_c, next) => { await next(); }),
}));

vi.mock('../../src/workers/rate-limiter.mjs', () => ({
  rateLimitMiddleware: vi.fn(() => async (_c, next) => { await next(); }),
  RATE_LIMIT_TIERS: [],
  matchRateLimitTier: vi.fn(),
  getClientIp: vi.fn(() => '127.0.0.1'),
}));

vi.mock('../../src/sharing/share-routes.mjs', () => ({
  handleListShares: vi.fn(async () => stubResponse('listShares')),
  handleCreateShare: vi.fn(async () => stubResponse('createShare')),
  handleRevokeShare: vi.fn(async () => stubResponse('revokeShare')),
  handleTogglePause: vi.fn(async () => stubResponse('togglePause')),
}));

vi.mock('../../src/sharing/share-management-page.mjs', () => ({
  handleShareManagementPage: vi.fn(async () =>
    new Response('<html>Share Management</html>', {
      headers: { 'Content-Type': 'text/html' },
    }),
  ),
}));

vi.mock('../../src/sharing/share-cockpit.mjs', () => ({
  handleShareCockpit: vi.fn(async () => stubResponse('shareCockpit')),
  handleShareAction: vi.fn(async () => stubResponse('shareAction')),
}));

vi.mock('../../src/sharing/share-events.mjs', () => ({
  handleShareCTATracking: vi.fn(async () => stubResponse('shareCTA')),
}));

vi.mock('../../src/sharing/share-email.mjs', () => ({
  handleShareEmail: vi.fn(async () => stubResponse('shareEmail')),
}));

vi.mock('../../src/api/v1-routes.mjs', async () => {
  const { Hono } = await import('hono');
  const v1 = new Hono();
  v1.get('/ping', (c) => c.json({ v1: true }));
  return { v1Routes: v1 };
});

vi.mock('../../src/api/openapi-spec.mjs', () => ({
  handleOpenAPISpec: vi.fn(() =>
    new Response(JSON.stringify({ openapi: '3.0.0' }), {
      headers: { 'Content-Type': 'application/json' },
    }),
  ),
  OPENAPI_SPEC: {},
}));

vi.mock('../../src/workers/scheduled-handler.mjs', () => ({
  scheduled: vi.fn(async () => { }),
}));

vi.mock('../../src/render/shared/auth-gate-entry.mjs', () => ({
  serveAuthGatePage: vi.fn(async () =>
    new Response('<html>Auth Gate</html>', {
      headers: { 'Content-Type': 'text/html' },
    }),
  ),
}));

// Dynamic-import-only modules
vi.mock('../../src/platform/event-bus.mjs', () => ({
  emitPlatformEvent: vi.fn(async () => ({ eventId: 'evt_1' })),
  getEventJournal: vi.fn(async () => ({ events: [], cursor: null })),
  getLeadProfile: vi.fn(async () => ({ email: 'lead@test.com', events: [] })),
  linkIdentity: vi.fn(async () => { }),
  resolveShopToEmail: vi.fn(async () => 'shop@test.com'),
  resolveEmailToShops: vi.fn(async () => ['my-shop.myshopify.com']),
  getHealthStats: vi.fn(async () => ({ forwarded: 10, failed: 0 })),
}));

vi.mock('../../src/platform/growth-context.mjs', () => ({
  buildAdoptionSummary: vi.fn(async () => ({
    subject: { email: 'email:masked', shop: 'shop:masked' },
    windowDays: 30,
    totalEvents: 3,
  })),
  buildHealthBrief: vi.fn(async () => ({
    segment: 'warm',
    pqlScore: 42,
    lifecycle: { freshnessHours: 5 },
  })),
  buildSegmentExport: vi.fn(async () => ({
    segments: ['warm'],
    count: 1,
    rows: [{ segment: 'warm', email: 'email:masked' }],
  })),
}));

vi.mock('../../src/database/migration-runner.mjs', () => ({
  getMigrationStatus: vi.fn(async () => ({ applied: ['0001'], pending: [] })),
  runMigrations: vi.fn(async () => ({ applied: ['0001'], error: null })),
}));

vi.mock('../../src/render/marketing/affiliate-entry.mjs', () => ({
  renderAffiliateApplicationPage: vi.fn(async () =>
    new Response('<html>Affiliate Apply</html>', { headers: { 'Content-Type': 'text/html' } }),
  ),
  renderAffiliatePortalPage: vi.fn(async () =>
    new Response('<html>Affiliate Portal</html>', { headers: { 'Content-Type': 'text/html' } }),
  ),
}));

vi.mock('../../src/sharing/share-admin.mjs', () => ({
  handleAdminListShares: vi.fn(async () => stubResponse('adminListShares')),
}));

vi.mock('../../src/workers/routes/integration-routes.mjs', () => ({
  handleApiDocsPage: vi.fn(async () => stubResponse('apiDocs')),
  handleEmbeddedIntegrationMarketplacePage: vi.fn(async () => stubResponse('embeddedMarketplace')),
  handleEmbedConfig: vi.fn(async () => stubResponse('embedConfig')),
  handleIntegrationMarketplacePage: vi.fn(async () => stubResponse('marketplacePage')),
  handleProvisioningGate: vi.fn(async () => stubResponse('provisioningGate')),
  handleProvisioningCheck: vi.fn(async () => stubResponse('provisioningCheck')),
  handleRateLimitUsageDashboard: vi.fn(async () => stubResponse('rateLimitUsage')),
  handleWebhookDeliveryOverview: vi.fn(async () => stubResponse('webhookOverview')),
  handleWebhookDeliveryTest: vi.fn(async () => stubResponse('webhookTest')),
}));

vi.mock('../../src/workers/routes/partner-routes.mjs', () => ({
  handlePartnerPortal: vi.fn(async () => stubResponse('partnerPortal')),
  handlePartnerListTenants: vi.fn(async () => stubResponse('partnerListTenants')),
  handlePartnerGetTenantDetails: vi.fn(async () => stubResponse('partnerTenantDetails')),
  handlePartnerUpdateTenantBranding: vi.fn(async () => stubResponse('partnerUpdateBranding')),
  handlePartnerGetTenantUsage: vi.fn(async () => stubResponse('partnerTenantUsage')),
  handlePartnerSandboxToggle: vi.fn(async () => stubResponse('partnerSandboxToggle')),
  handlePartnerUsageRollup: vi.fn(async () => stubResponse('partnerUsageRollup')),
  handlePartnerTenantConfigHistory: vi.fn(async () => stubResponse('partnerConfigHistory')),
  handlePartnerTenantConfigRollback: vi.fn(async () => stubResponse('partnerConfigRollback')),
  handlePartnerTenantOffboardingExport: vi.fn(async () => stubResponse('partnerOffboardingExport')),
  handlePartnerTenantOffboard: vi.fn(async () => stubResponse('partnerOffboard')),
  handlePartnerIncidentNotification: vi.fn(async () => stubResponse('partnerIncident')),
  handleSlaStatus: vi.fn(async () => stubResponse('slaStatus')),
}));

vi.mock('../../src/workers/routes/mobile-compliance-routes.mjs', () => ({
  handlePwaManifest: vi.fn(async () => stubResponse('pwaManifest')),
  handlePwaRegisterScript: vi.fn(async () => stubResponse('pwaRegister')),
  handleServiceWorkerScript: vi.fn(async () => stubResponse('serviceWorker')),
  handleMobileConfig: vi.fn(async () => stubResponse('mobileConfig')),
  handleMobilePushPublicKey: vi.fn(async () => stubResponse('mobilePushKey')),
  handleMobileWhiteLabelAudit: vi.fn(async () => stubResponse('mobileAudit')),
  handleDataResidency: vi.fn(async () => stubResponse('dataResidency')),
  handleAuditExport: vi.fn(async () => stubResponse('auditExport')),
  handleDpaStatus: vi.fn(async () => stubResponse('dpaStatus')),
  handleComplianceSummary: vi.fn(async () => stubResponse('complianceSummary')),
}));

vi.mock('../../src/workers/routes/webhook-routes.mjs', () => ({
  handleListWebhooks: vi.fn(async () => stubResponse('listWebhooks')),
  handleCreateWebhook: vi.fn(async () => stubResponse('createWebhook')),
  handleUpdateWebhook: vi.fn(async () => stubResponse('updateWebhook')),
  handleDeleteWebhook: vi.fn(async () => stubResponse('deleteWebhook')),
  handleInternalWebhookDeliver: vi.fn(async () => stubResponse('internalWebhookDeliver')),
}));

vi.mock('../../src/auth/enterprise-sso-handler.mjs', () => ({
  handleEnterpriseSsoRoutes: vi.fn(async () => stubResponse('enterpriseSso')),
}));

vi.mock('../../src/visualization/shared/mobile-html-injection.mjs', () => ({
  injectMobileHeadElements: vi.fn((html) => html),
}));

vi.mock('../../src/api/marketing/free-audit-handler.mjs', () => ({
  handleAuditPage: vi.fn(async () => stubResponse('auditPage')),
  handleAuditRequest: vi.fn(async () => stubResponse('auditRequest')),
  handleAuditConfirm: vi.fn(async () => stubResponse('auditConfirm')),
}));

vi.mock('../../src/config/mobile.mjs', () => ({
  buildMobileMetaTags: vi.fn(() => []),
}));

vi.mock('../../src/config/i18n-messages.mjs', async () => {
  const actual = await vi.importActual('../../src/config/i18n-messages.mjs');
  return actual;
});

vi.mock('../../src/config/service-names.mjs', () => ({
  SERVICE_NAMES: { INDEX_NOTIFICATION: 'index-notification' },
}));

vi.mock('@internal/cloudflare-wl-platform/brand', () => ({
  resolveBrand: vi.fn(() => ({ productName: 'Visibility Engine', tagline: '', docsUrl: '', helpCenterUrl: '', supportPortalUrl: '', supportEmail: '' })),
}));

vi.mock('../../src/platform/logger.mjs', () => ({
  createLogger: vi.fn(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() })),
  requestLogger: vi.fn(() => ({})),
  toStructuredConsole: vi.fn(() => ({ info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() })),
}));

vi.mock('../../src/config/security-headers.mjs', async () => {
  const actual = await vi.importActual('../../src/config/security-headers.mjs');
  return actual;
});

vi.mock('../../src/config/auth-runtime.mjs', () => ({
  buildAuthSecurityHeaders: vi.fn(() => ({})),
}));

vi.mock('../../src/tenancy/provisioning-gate.mjs', () => ({
  resolveSupportExperienceLinks: vi.fn(() => ({})),
  buildPartnerOnboardingChecklist: vi.fn(() => ({ items: [], complete: true })),
  evaluateProductionCertificateGate: vi.fn(() => ({ allowed: true })),
  sanitizeIncidentVendorInfrastructure: vi.fn((d) => d),
  PARTNER_DOC_SECTION_KEYS: [],
}));


// ═══════════════════════════════════════════════════════════════════════
// Import module under test (after all mocks are declared)
// ═══════════════════════════════════════════════════════════════════════

import mod, { scheduled as scheduledExport } from '../../src/workers/index-notification.mjs';

// Import mocked modules for per-test overrides
import { isServiceBindingOrAdmin, isAuthorizedAPIRequest } from '../../src/workers/middleware.mjs';
import {
  getRememberedEmail, getSessionUser, destroySession, createSession, clearRememberCookie,
} from '../../src/workers/session.mjs';
import { captureError } from '../../src/monitoring/error-monitor.mjs';
import { logJourneyEvent } from '../../src/feedback/journey-tracker.mjs';
import { serveAuthGatePage } from '../../src/render/shared/auth-gate-entry.mjs';
import { handleCockpit } from '../../src/workers/routes/cockpit-routes.mjs';
import { handleHealthCheck } from '../../src/workers/routes/health-routes.mjs';
import { handleShareEmail } from '../../src/sharing/share-email.mjs';
import { resolveTenantContext } from '@internal/cloudflare-wl-platform/tenancy';
import { emitPlatformEvent } from '../../src/platform/event-bus.mjs';
import { handleAnalyticsAPI } from '../../src/workers/routes/api-routes.mjs';
import { handleDashboardActions } from '../../src/api/dashboard-actions.mjs';
import { handleVisualizationDashboard } from '../../src/workers/routes/cockpit-routes.mjs';
import { getMigrationStatus, runMigrations } from '../../src/database/migration-runner.mjs';
import { getDiagnosticData } from '../../src/observability/sli-slo.mjs';
import { handleGetErrors, handleClearErrors } from '../../src/render/admin/error-entry.mjs';
import { handleAdminUsers } from '../../src/render/admin/users-entry.mjs';
import { handleAdminEnrich } from '../../src/render/admin/enrichment-entry.mjs';
import { handleEnterpriseInquiry } from '../../src/render/shared/user-pages.mjs';
import { handleUserCockpit } from '../../src/api/user-cockpit-handler.mjs';
import { handleCockpitDataAPI } from '../../src/api/cockpit-data-api.mjs';
import { handleUserSettings, handleSaveUserSettings } from '../../src/api/user-settings-handler.mjs';
import { handleBillingPage, handleCheckout, handlePaymentVerify, handleCouponValidate, handlePortal, handleStripeWebhook, handleRazorpayWebhook, handleBillingStatus, handleTierInfo } from '../../src/api/payment-handler.mjs';
import { handleListShares, handleCreateShare, handleRevokeShare, handleTogglePause } from '../../src/sharing/share-routes.mjs';
import { handleShareManagementPage } from '../../src/sharing/share-management-page.mjs';
import { handleShareCockpit, handleShareAction } from '../../src/sharing/share-cockpit.mjs';
import { handleShareCTATracking } from '../../src/sharing/share-events.mjs';
import { handleOAuthRoutes } from '../../src/auth/oauth-handler.mjs';
import { handleTenantRoutes } from '../../src/tenancy/tenant-api.mjs';
import { handleDataManagementRoutes, handleTestRoutes } from '../../src/workers/routes/admin-routes.mjs';
import { handleAIRequest } from '../../src/auth/ai-gate.mjs';
import { handleAffiliateRoutes } from '../../src/workers/affiliate-handler.mjs';
import { handleActionRoutes, handleFeedbackRoutes } from '../../src/workers/routes/api-routes.mjs';
import { handleAdminListShares } from '../../src/sharing/share-admin.mjs';
import { handleOpenAPISpec } from '../../src/api/openapi-spec.mjs';
import { handleManualTrigger } from '../../src/workers/routes/health-routes.mjs';
import { handleCockpitCSS, handleCockpitJS } from '../../src/assets/cockpit-assets.mjs';


// ═══════════════════════════════════════════════════════════════════════
// Test Helpers
// ═══════════════════════════════════════════════════════════════════════

const BASE = 'https://test.workers.dev';
const makeReq = (path, opts = {}) => {
  const init = { method: opts.method || 'GET' };
  if (opts.headers) init.headers = new Headers(opts.headers);
  if (opts.body !== undefined) init.body = opts.body;
  return new Request(`${BASE}${path}`, init);
};

const makeEnv = (overrides = {}) => ({
  KV_ANALYTICS: {
    get: vi.fn(async () => null),
    put: vi.fn(async () => { }),
    list: vi.fn(async () => ({ keys: [] })),
    delete: vi.fn(async () => { }),
  },
  KV_CACHE: {
    get: vi.fn(async () => null),
    put: vi.fn(async () => { }),
  },
  APP_URL: BASE,
  ADMIN_TOKEN: 'test-admin-token',
  SITE_URL: 'https://example.com',
  ...overrides,
});

const fetch = (req, env, ctx) => mod.fetch(req, env, ctx);


// ═══════════════════════════════════════════════════════════════════════
// Tests
// ═══════════════════════════════════════════════════════════════════════

describe('index-notification router', () => {
  let env, ctx;

  beforeEach(() => {
    vi.clearAllMocks();
    env = makeEnv();
    ctx = { waitUntil: vi.fn() };

    // Reset per-test overridable mocks to safe defaults
    isServiceBindingOrAdmin.mockReturnValue(false);
    isAuthorizedAPIRequest.mockReturnValue(false);
    getRememberedEmail.mockResolvedValue(null);
    getSessionUser.mockResolvedValue(null);
    destroySession.mockResolvedValue('session=; Path=/; Max-Age=0');
    createSession.mockResolvedValue({ cookieHeader: 'session=xyz123; Path=/' });
    clearRememberCookie.mockReturnValue('remember_email=; Path=/; Max-Age=0');
  });

  // ─── Module Exports ──────────────────────────────────────────────

  describe('module exports', () => {
    it('exports fetch handler', () => {
      expect(typeof mod.fetch).toBe('function');
    });

    it('exports scheduled handler', () => {
      expect(typeof mod.scheduled).toBe('function');
      expect(typeof scheduledExport).toBe('function');
    });
  });

  // ─── Security Headers ────────────────────────────────────────────

  describe('security headers', () => {
    it('sets X-Content-Type-Options: nosniff', async () => {
      const resp = await fetch(makeReq('/health'), env, ctx);
      expect(resp.headers.get('X-Content-Type-Options')).toBe('nosniff');
    });

    it('sets X-Frame-Options: DENY', async () => {
      const resp = await fetch(makeReq('/health'), env, ctx);
      expect(resp.headers.get('X-Frame-Options')).toBe('DENY');
    });

    it('uses HTML CSP on auth entry pages that require inline compatibility', async () => {
      const resp = await fetch(makeReq('/'), env, ctx);
      const csp = resp.headers.get('Content-Security-Policy') || '';
      expect(csp).toContain("script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com");
      expect(csp).toContain('connect-src');
      expect(csp).toContain('https://static.cloudflareinsights.com');
      expect(csp).toContain("object-src 'none'");
      expect(csp).not.toContain("'unsafe-eval'");
    });

    it('uses strict non-HTML CSP for JSON responses', async () => {
      const resp = await fetch(makeReq('/health'), env, ctx);
      const csp = resp.headers.get('Content-Security-Policy') || '';
      expect(csp).toContain("default-src 'none'");
      expect(csp).toContain("object-src 'none'");
      expect(csp).not.toContain("'unsafe-inline'");
    });
  });

  // ─── CORS Middleware ────────────────────────────────────────────

  describe('CORS middleware', () => {
    it('echoes Access-Control-Allow-Origin for matching APP_URL origin', async () => {
      const resp = await fetch(
        makeReq('/health', { headers: { Origin: BASE } }),
        env,
        ctx,
      );
      expect(resp.headers.get('Access-Control-Allow-Origin')).toBe(BASE);
    });

    it('echoes CORS for worker-origin match', async () => {
      const resp = await fetch(
        makeReq('/health', { headers: { Origin: BASE } }),
        makeEnv({ APP_URL: '' }), // no APP_URL, but origin matches worker URL
        ctx,
      );
      expect(resp.headers.get('Access-Control-Allow-Origin')).toBe(BASE);
    });

    it('does NOT echo unknown origin', async () => {
      const resp = await fetch(
        makeReq('/health', { headers: { Origin: 'https://evil.com' } }),
        env,
        ctx,
      );
      expect(resp.headers.get('Access-Control-Allow-Origin')).not.toBe('https://evil.com');
    });

    it('sets CORS credential + method headers for allowed origin', async () => {
      const resp = await fetch(
        makeReq('/health', { headers: { Origin: BASE } }),
        env,
        ctx,
      );
      expect(resp.headers.get('Access-Control-Allow-Credentials')).toBe('true');
      expect(resp.headers.get('Access-Control-Allow-Methods')).toContain('GET');
    });

    it('does not set CORS headers when no Origin header is present', async () => {
      const resp = await fetch(makeReq('/health'), env, ctx);
      // No Origin → no CORS headers added by middleware
      expect(resp.headers.get('Access-Control-Allow-Credentials')).toBeNull();
    });
  });

  // ─── OPTIONS preflight ─────────────────────────────────────────

  describe('OPTIONS preflight', () => {
    it('returns 200 with CORS headers for known origin', async () => {
      const resp = await fetch(
        makeReq('/anything', { method: 'OPTIONS', headers: { Origin: BASE } }),
        env,
        ctx,
      );
      expect(resp.status).toBe(200);
      expect(resp.headers.get('Access-Control-Allow-Origin')).toBe(BASE);
      expect(resp.headers.get('Access-Control-Allow-Methods')).toContain('GET');
      expect(resp.headers.get('Access-Control-Max-Age')).toBe('86400');
    });

    it('falls back to APP_URL for unknown origin', async () => {
      const resp = await fetch(
        makeReq('/anything', { method: 'OPTIONS', headers: { Origin: 'https://unknown.com' } }),
        env,
        ctx,
      );
      expect(resp.status).toBe(200);
      expect(resp.headers.get('Access-Control-Allow-Origin')).toBe(BASE);
    });

    it('falls back to worker origin when no APP_URL', async () => {
      const resp = await fetch(
        makeReq('/anything', { method: 'OPTIONS' }),
        makeEnv({ APP_URL: '' }),
        ctx,
      );
      expect(resp.status).toBe(200);
      // Falls back to worker origin since APP_URL is empty
      expect(resp.headers.get('Access-Control-Allow-Origin')).toBeTruthy();
    });
  });

  // ─── Root Route (/) ────────────────────────────────────────────

  describe('GET /', () => {
    it('serves auth gate page for normal visitor', async () => {
      const resp = await fetch(makeReq('/'), env, ctx);
      expect(serveAuthGatePage).toHaveBeenCalled();
      const text = await resp.text();
      expect(text).toContain('Auth Gate');
    });

    it('serves admin cockpit when ?admin and isAdmin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      const resp = await fetch(makeReq('/?admin'), env, ctx);
      expect(handleCockpit).toHaveBeenCalled();
      const body = await resp.json();
      expect(body.handler).toBe('cockpit');
    });

    it('serves auth gate when ?admin but NOT admin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(false);
      const resp = await fetch(makeReq('/?admin'), env, ctx);
      // Not admin → falls through to auth gate
      expect(serveAuthGatePage).toHaveBeenCalled();
    });

    it('passes rememberedEmail and sessionUser to auth gate', async () => {
      getRememberedEmail.mockResolvedValue('user@test.com');
      getSessionUser.mockResolvedValue({ email: 'user@test.com' });
      await fetch(makeReq('/'), env, ctx);
      expect(serveAuthGatePage).toHaveBeenCalledWith(
        expect.any(Request),
        expect.objectContaining({
          rememberedEmail: 'user@test.com',
          sessionUser: { email: 'user@test.com' },
        }),
      );
    });
  });

  describe('GET /login', () => {
    it('serves auth gate entry page', async () => {
      const resp = await fetch(makeReq('/login'), env, ctx);
      expect(serveAuthGatePage).toHaveBeenCalled();
      const text = await resp.text();
      expect(text).toContain('Auth Gate');
    });
  });

  // ─── /cockpit ──────────────────────────────────────────────────

  describe('GET /cockpit', () => {
    it('uses live data by default for /cockpit requests', async () => {
      const resp = await fetch(makeReq('/cockpit'), env, ctx);
      expect(handleCockpit).toHaveBeenCalledWith(
        expect.any(Request),
        env,
        expect.anything(),
        { usePublicSnapshot: false }
      );
      const body = await resp.json();
      expect(body.handler).toBe('cockpit');
    });

    it('uses snapshot mode when ?snapshot=1 is set', async () => {
      await fetch(makeReq('/cockpit?snapshot=1'), env, ctx);
      expect(handleCockpit).toHaveBeenCalledWith(
        expect.any(Request),
        env,
        expect.anything(),
        { usePublicSnapshot: true }
      );
    });
  });

  // ─── /dashboard ────────────────────────────────────────────────

  describe('GET /dashboard', () => {
    it('returns 403 for non-admin', async () => {
      const resp = await fetch(makeReq('/dashboard'), env, ctx);
      expect(resp.status).toBe(403);
    });

    it('delegates to handleVisualizationDashboard for admin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      const resp = await fetch(makeReq('/dashboard'), env, ctx);
      expect(handleVisualizationDashboard).toHaveBeenCalled();
      const body = await resp.json();
      expect(body.handler).toBe('visualizationDashboard');
    });
  });

  // ─── /dashboard/* ──────────────────────────────────────────────

  describe('/dashboard/*', () => {
    it('returns 403 when neither admin nor authorized API', async () => {
      const resp = await fetch(makeReq('/dashboard/some-action'), env, ctx);
      expect(resp.status).toBe(403);
    });

    it('delegates to handleDashboardActions for admin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      const resp = await fetch(makeReq('/dashboard/some-action'), env, ctx);
      expect(handleDashboardActions).toHaveBeenCalled();
    });

    it('delegates to handleDashboardActions for authorized API', async () => {
      isAuthorizedAPIRequest.mockReturnValue(true);
      const resp = await fetch(makeReq('/dashboard/some-action'), env, ctx);
      expect(handleDashboardActions).toHaveBeenCalled();
    });
  });

  // ─── /pricing redirect ─────────────────────────────────────────

  describe('GET /pricing', () => {
    it('redirects to /my/billing', async () => {
      const resp = await fetch(makeReq('/pricing'), env, ctx);
      expect(resp.status).toBe(302);
      expect(resp.headers.get('Location')).toBe('/my/billing');
    });
  });

  // ─── Static Assets ─────────────────────────────────────────────

  describe('static assets', () => {
    it('GET /cockpit.css delegates to handleCockpitCSS', async () => {
      const resp = await fetch(makeReq('/cockpit.css'), env, ctx);
      expect(handleCockpitCSS).toHaveBeenCalled();
      const text = await resp.text();
      expect(text).toContain('css');
    });

    it('GET /cockpit.js delegates to handleCockpitJS', async () => {
      const resp = await fetch(makeReq('/cockpit.js'), env, ctx);
      expect(handleCockpitJS).toHaveBeenCalled();
    });
  });

  // ─── OG Image ──────────────────────────────────────────────────

  describe('GET /og-image.png', () => {
    it('returns SVG with correct content type', async () => {
      const resp = await fetch(makeReq('/og-image.png'), env, ctx);
      expect(resp.status).toBe(200);
      expect(resp.headers.get('Content-Type')).toBe('image/svg+xml');
      expect(resp.headers.get('Cache-Control')).toContain('max-age=86400');
      const text = await resp.text();
      expect(text).toContain('<svg');
      expect(text).toContain('Visibility Engine');
    });
  });

  // ─── Client Error Beacon ───────────────────────────────────────

  describe('POST /api/client-error', () => {
    it('stores error and returns ok on valid JSON', async () => {
      const payload = { msg: 'err', src: 'app.js', line: 42, col: 1, ts: Date.now() };
      const resp = await fetch(
        makeReq('/api/client-error', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
        env,
        ctx,
      );
      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.ok).toBe(true);
      // Should store in KV_CACHE
      expect(env.KV_CACHE.put).toHaveBeenCalled();
    });

    it('swallows JSON parse errors and still returns ok', async () => {
      const resp = await fetch(
        makeReq('/api/client-error', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: 'not-valid-json!!!',
        }),
        env,
        ctx,
      );
      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.ok).toBe(true);
    });

    it('works when no KV bindings are available', async () => {
      const envNoKV = makeEnv({ KV_CACHE: undefined, KV_ANALYTICS: undefined });
      // Remove KV to test the `errorKv` fallback
      delete envNoKV.KV_CACHE;
      delete envNoKV.KV_ANALYTICS;
      const resp = await fetch(
        makeReq('/api/client-error', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ msg: 'test' }),
        }),
        envNoKV,
        ctx,
      );
      expect(resp.status).toBe(200);
    });
  });

  // ─── User Cockpit (/my) ────────────────────────────────────────

  describe('/my routes', () => {
    it('GET /my delegates to handleUserCockpit', async () => {
      const resp = await fetch(makeReq('/my'), env, ctx);
      expect(handleUserCockpit).toHaveBeenCalled();
    });

    it('GET /my/ (trailing slash) delegates to handleUserCockpit', async () => {
      const resp = await fetch(makeReq('/my/'), env, ctx);
      expect(handleUserCockpit).toHaveBeenCalled();
    });

    it('GET /api/my/cockpit-data delegates to handleCockpitDataAPI', async () => {
      const resp = await fetch(makeReq('/api/my/cockpit-data'), env, ctx);
      expect(handleCockpitDataAPI).toHaveBeenCalled();
    });

    it('POST /api/my/nav-event logs cockpit nav clicks for the session user', async () => {
      getSessionUser.mockResolvedValue({ email: 'nav@test.com' });

      const resp = await fetch(makeReq('/api/my/nav-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: 'billing', source: 'overflow', destination: '/my/billing' }),
      }), env, ctx);

      expect(resp.status).toBe(200);
      expect(logJourneyEvent).toHaveBeenCalledWith(
        env,
        'nav@test.com',
        'cockpit_nav_clicked',
        expect.objectContaining({
          page: '/my',
          target: 'billing',
          source: 'overflow',
          destination: '/my/billing',
        }),
      );
      expect(ctx.waitUntil).toHaveBeenCalled();
    });

    it('POST /api/my/nav-event records overflow openings separately', async () => {
      const resp = await fetch(makeReq('/api/my/nav-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: 'overflow-menu', source: 'overflow', destination: 'opened' }),
      }), env, ctx);

      expect(resp.status).toBe(200);
      expect(logJourneyEvent).toHaveBeenCalledWith(
        env,
        'anonymous',
        'cockpit_overflow_opened',
        expect.objectContaining({
          target: 'overflow-menu',
          destination: 'opened',
        }),
      );
    });
  });

  // ─── User Settings ────────────────────────────────────────────

  describe('user settings', () => {
    it('GET /my/settings delegates to handleUserSettings', async () => {
      await fetch(makeReq('/my/settings'), env, ctx);
      expect(handleUserSettings).toHaveBeenCalled();
    });

    it('POST /my/settings delegates to handleSaveUserSettings', async () => {
      await fetch(makeReq('/my/settings', { method: 'POST' }), env, ctx);
      expect(handleSaveUserSettings).toHaveBeenCalled();
    });
  });

  // ─── Logout ────────────────────────────────────────────────────

  describe('GET /my/logout', () => {
    it('destroys session and redirects to /my', async () => {
      const resp = await fetch(makeReq('/my/logout'), env, ctx);
      expect(destroySession).toHaveBeenCalled();
      expect(resp.status).toBe(302);
      expect(resp.headers.get('Location')).toBe('/my');
      expect(resp.headers.get('Set-Cookie')).toContain('session=');
      expect(resp.headers.get('Cache-Control')).toBe('no-store');
    });

    it('logs SESSION_DESTROYED journey event', async () => {
      await fetch(makeReq('/my/logout'), env, ctx);
      // logJourneyEvent is fire-and-forget (catch(() => {})), but it's still called
      expect(logJourneyEvent).toHaveBeenCalledWith(
        env,
        'session',
        'session_destroyed',
        expect.objectContaining({ page: '/my/logout' }),
      );
    });
  });

  // ─── Quick Login ───────────────────────────────────────────────

  describe('POST /my/quick-login', () => {
    it('returns 401 when no remembered email', async () => {
      getRememberedEmail.mockResolvedValue(null);
      const resp = await fetch(makeReq('/my/quick-login', { method: 'POST' }), env, ctx);
      expect(resp.status).toBe(401);
      const body = await resp.json();
      expect(body.error).toBe('No remembered session');
    });

    it('redirects 302 when tokens unhealthy', async () => {
      getRememberedEmail.mockResolvedValue('user@test.com');
      const { OAuthIntegration } = await import('../../src/oauth/oauth-integration.mjs');
      // Override getStatus on any instance created inside this test
      vi.spyOn(OAuthIntegration.prototype, 'getStatus').mockResolvedValueOnce({ connected: false });
      const resp = await fetch(makeReq('/my/quick-login', { method: 'POST' }), env, ctx);
      expect(resp.status).toBe(302);
      expect(resp.headers.get('Location')).toBe('/my');
      expect(resp.headers.get('Set-Cookie')).toContain('remember_email=');
    });

    it('logs QUICK_LOGIN_FAILED when tokens unhealthy', async () => {
      getRememberedEmail.mockResolvedValue('user@test.com');
      const { OAuthIntegration } = await import('../../src/oauth/oauth-integration.mjs');
      vi.spyOn(OAuthIntegration.prototype, 'getStatus').mockResolvedValueOnce({ connected: true, isExpired: true, refreshFailures: 5 });
      await fetch(makeReq('/my/quick-login', { method: 'POST' }), env, ctx);
      expect(logJourneyEvent).toHaveBeenCalledWith(
        env,
        'user@test.com',
        'quick_login_failed',
        expect.objectContaining({ detail: 'token_revoked_or_expired' }),
      );
    });

    it('creates session and returns 200 when tokens healthy', async () => {
      getRememberedEmail.mockResolvedValue('user@test.com');
      // Default mock returns connected:true already; no override needed
      const resp = await fetch(makeReq('/my/quick-login', { method: 'POST' }), env, ctx);
      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.success).toBe(true);
      expect(resp.headers.get('Set-Cookie')).toContain('session=');
      expect(createSession).toHaveBeenCalledWith(
        env,
        'user@test.com',
        expect.any(Request),
        expect.objectContaining({ siteId: 'test-site' }),
      );
    });

    it('logs QUICK_LOGIN event on success', async () => {
      getRememberedEmail.mockResolvedValue('user@test.com');
      // Default mock returns connected:true already; no override needed
      await fetch(makeReq('/my/quick-login', { method: 'POST' }), env, ctx);
      expect(logJourneyEvent).toHaveBeenCalledWith(
        env,
        'user@test.com',
        'quick_login',
        expect.objectContaining({ page: '/my/quick-login' }),
      );
    });
  });

  // ─── Forget ────────────────────────────────────────────────────

  describe('GET /my/forget', () => {
    it('clears remember cookie and redirects to /my', async () => {
      const resp = await fetch(makeReq('/my/forget'), env, ctx);
      expect(resp.status).toBe(302);
      expect(resp.headers.get('Location')).toBe('/my');
      expect(resp.headers.get('Set-Cookie')).toContain('remember_email=');
      expect(clearRememberCookie).toHaveBeenCalled();
    });

    it('logs FORGET_ME when a remembered email exists', async () => {
      getRememberedEmail.mockResolvedValue('user@test.com');
      await fetch(makeReq('/my/forget'), env, ctx);
      expect(logJourneyEvent).toHaveBeenCalledWith(
        env,
        'user@test.com',
        'forget_me',
        expect.objectContaining({ page: '/my/forget' }),
      );
    });

    it('does not log journey event when no remembered email', async () => {
      getRememberedEmail.mockResolvedValue(null);
      await fetch(makeReq('/my/forget'), env, ctx);
      expect(logJourneyEvent).not.toHaveBeenCalled();
    });
  });

  // ─── Enterprise ────────────────────────────────────────────────

  describe('POST /my/enterprise', () => {
    it('returns 401 when no session', async () => {
      getSessionUser.mockResolvedValue(null);
      const resp = await fetch(makeReq('/my/enterprise', { method: 'POST' }), env, ctx);
      expect(resp.status).toBe(401);
    });

    it('delegates to handleEnterpriseInquiry when session exists', async () => {
      getSessionUser.mockResolvedValue({ email: 'user@test.com' });
      const resp = await fetch(makeReq('/my/enterprise', { method: 'POST' }), env, ctx);
      expect(handleEnterpriseInquiry).toHaveBeenCalled();
    });
  });

  // ─── Billing Routes ───────────────────────────────────────────

  describe('billing routes', () => {
    it('GET /my/billing delegates to handleBillingPage', async () => {
      await fetch(makeReq('/my/billing'), env, ctx);
      expect(handleBillingPage).toHaveBeenCalled();
    });

    it('POST /my/billing/checkout delegates to handleCheckout', async () => {
      await fetch(makeReq('/my/billing/checkout', { method: 'POST' }), env, ctx);
      expect(handleCheckout).toHaveBeenCalled();
    });

    it('POST /my/billing/verify delegates to handlePaymentVerify', async () => {
      await fetch(makeReq('/my/billing/verify', { method: 'POST' }), env, ctx);
      expect(handlePaymentVerify).toHaveBeenCalled();
    });

    it('POST /my/billing/coupon delegates to handleCouponValidate', async () => {
      await fetch(makeReq('/my/billing/coupon', { method: 'POST' }), env, ctx);
      expect(handleCouponValidate).toHaveBeenCalled();
    });

    it('POST /my/billing/portal delegates to handlePortal', async () => {
      await fetch(makeReq('/my/billing/portal', { method: 'POST' }), env, ctx);
      expect(handlePortal).toHaveBeenCalled();
    });
  });

  // ─── Share Routes ─────────────────────────────────────────────

  describe('share routes', () => {
    it('GET /my/shares with Accept: application/json → handleListShares', async () => {
      await fetch(
        makeReq('/my/shares', { headers: { Accept: 'application/json' } }),
        env,
        ctx,
      );
      expect(handleListShares).toHaveBeenCalled();
    });

    it('GET /my/shares without JSON Accept → handleShareManagementPage', async () => {
      await fetch(makeReq('/my/shares'), env, ctx);
      expect(handleShareManagementPage).toHaveBeenCalled();
    });

    it('POST /my/shares delegates to handleCreateShare', async () => {
      await fetch(makeReq('/my/shares', { method: 'POST' }), env, ctx);
      expect(handleCreateShare).toHaveBeenCalled();
    });

    it('DELETE /my/shares/:token delegates to handleRevokeShare', async () => {
      await fetch(makeReq('/my/shares/abc123', { method: 'DELETE' }), env, ctx);
      expect(handleRevokeShare).toHaveBeenCalled();
    });

    it('PATCH /my/shares/:token/pause delegates to handleTogglePause', async () => {
      await fetch(makeReq('/my/shares/abc123/pause', { method: 'PATCH' }), env, ctx);
      expect(handleTogglePause).toHaveBeenCalled();
    });

    it('GET /s/:token delegates to handleShareCockpit', async () => {
      await fetch(makeReq('/s/share-token-xyz'), env, ctx);
      expect(handleShareCockpit).toHaveBeenCalled();
    });

    it('POST /s/:token/actions/:actionId/done delegates to handleShareAction', async () => {
      await fetch(
        makeReq('/s/share-token/actions/action-1/done', { method: 'POST' }),
        env,
        ctx,
      );
      expect(handleShareAction).toHaveBeenCalled();
    });

    it('POST /api/share-cta delegates to handleShareCTATracking', async () => {
      await fetch(makeReq('/api/share-cta', { method: 'POST' }), env, ctx);
      expect(handleShareCTATracking).toHaveBeenCalled();
    });
  });

  // ─── Share Email ──────────────────────────────────────────────

  describe('POST /api/share-email', () => {
    it('returns 401 when no session', async () => {
      getSessionUser.mockResolvedValue(null);
      const resp = await fetch(makeReq('/api/share-email', { method: 'POST' }), env, ctx);
      expect(resp.status).toBe(401);
      const body = await resp.json();
      expect(body.error).toBe('Authentication required');
    });

    it('delegates to handleShareEmail when session valid', async () => {
      getSessionUser.mockResolvedValue({ email: 'sender@test.com' });
      await fetch(makeReq('/api/share-email', { method: 'POST' }), env, ctx);
      expect(handleShareEmail).toHaveBeenCalled();
    });
  });

  // ─── Health Routes ────────────────────────────────────────────

  describe('health routes', () => {
    it('GET /health delegates to handleHealthCheck', async () => {
      const resp = await fetch(makeReq('/health'), env, ctx);
      expect(handleHealthCheck).toHaveBeenCalled();
      expect(resp.status).toBe(200);
    });

    it('POST /trigger delegates to handleManualTrigger', async () => {
      await fetch(makeReq('/trigger', { method: 'POST' }), env, ctx);
      expect(handleManualTrigger).toHaveBeenCalled();
    });

    it('GET /api/health delegates to handleDataManagementRoutes', async () => {
      await fetch(makeReq('/api/health'), env, ctx);
      expect(handleDataManagementRoutes).toHaveBeenCalled();
    });
  });

  // ─── SLO Diagnostics ──────────────────────────────────────────

  describe('GET /api/diagnostics/slo', () => {
    it('returns 401 for non-admin', async () => {
      const resp = await fetch(makeReq('/api/diagnostics/slo'), env, ctx);
      expect(resp.status).toBe(401);
    });

    it('returns diagnostic data for admin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      const resp = await fetch(makeReq('/api/diagnostics/slo'), env, ctx);
      expect(resp.status).toBe(200);
      expect(getDiagnosticData).toHaveBeenCalled();
    });
  });

  // ─── OAuth Routes ─────────────────────────────────────────────

  describe('OAuth routes', () => {
    it('/api/oauth/* delegates to handleOAuthRoutes', async () => {
      await fetch(makeReq('/api/oauth/callback'), env, ctx);
      expect(handleOAuthRoutes).toHaveBeenCalled();
    });

    it('/admin/oauth/* delegates to handleOAuthRoutes', async () => {
      await fetch(makeReq('/admin/oauth/callback'), env, ctx);
      expect(handleOAuthRoutes).toHaveBeenCalled();
    });
  });

  // ─── Tenant Management ────────────────────────────────────────

  describe('tenant management (/api/tenants)', () => {
    it('returns 403 for non-admin', async () => {
      const resp = await fetch(makeReq('/api/tenants'), env, ctx);
      expect(resp.status).toBe(403);
    });

    it('delegates to handleTenantRoutes for admin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      await fetch(makeReq('/api/tenants'), env, ctx);
      expect(handleTenantRoutes).toHaveBeenCalled();
    });

    it('/api/tenants/* returns 403 for non-admin', async () => {
      const resp = await fetch(makeReq('/api/tenants/tenant-1'), env, ctx);
      expect(resp.status).toBe(403);
    });

    it('/api/tenants/* delegates for admin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      await fetch(makeReq('/api/tenants/tenant-1'), env, ctx);
      expect(handleTenantRoutes).toHaveBeenCalled();
    });
  });

  // ─── Billing API ──────────────────────────────────────────────

  describe('billing API', () => {
    it('GET /api/billing/status delegates to handleBillingStatus', async () => {
      await fetch(makeReq('/api/billing/status'), env, ctx);
      expect(handleBillingStatus).toHaveBeenCalled();
    });

    it('GET /api/billing/tiers delegates to handleTierInfo', async () => {
      await fetch(makeReq('/api/billing/tiers'), env, ctx);
      expect(handleTierInfo).toHaveBeenCalled();
    });
  });

  // ─── Payment Webhooks ─────────────────────────────────────────

  describe('payment webhooks', () => {
    it('POST /api/webhooks/stripe delegates to handleStripeWebhook', async () => {
      await fetch(makeReq('/api/webhooks/stripe', { method: 'POST' }), env, ctx);
      expect(handleStripeWebhook).toHaveBeenCalled();
    });

    it('POST /api/webhooks/razorpay delegates to handleRazorpayWebhook', async () => {
      await fetch(makeReq('/api/webhooks/razorpay', { method: 'POST' }), env, ctx);
      expect(handleRazorpayWebhook).toHaveBeenCalled();
    });

    it('POST /webhook/razorpay (legacy path) delegates to handleRazorpayWebhook', async () => {
      await fetch(makeReq('/webhook/razorpay', { method: 'POST' }), env, ctx);
      expect(handleRazorpayWebhook).toHaveBeenCalled();
    });
  });

  // ─── Analytics API Auth Gates ─────────────────────────────────

  describe('analytics API', () => {
    it('/api/analytics/analyze returns 403 for non-admin', async () => {
      const resp = await fetch(makeReq('/api/analytics/analyze'), env, ctx);
      expect(resp.status).toBe(403);
    });

    it('/api/analytics/analyze delegates for admin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      await fetch(makeReq('/api/analytics/analyze'), env, ctx);
      expect(handleAnalyticsAPI).toHaveBeenCalled();
    });

    it('/api/analytics/templates returns 403 for non-admin', async () => {
      const resp = await fetch(makeReq('/api/analytics/templates'), env, ctx);
      expect(resp.status).toBe(403);
    });

    it('/api/analytics/* returns 401 for unauthorized API', async () => {
      const resp = await fetch(makeReq('/api/analytics/summary'), env, ctx);
      expect(resp.status).toBe(401);
    });

    it('/api/analytics/* delegates for authorized API', async () => {
      isAuthorizedAPIRequest.mockReturnValue(true);
      await fetch(makeReq('/api/analytics/summary'), env, ctx);
      expect(handleAnalyticsAPI).toHaveBeenCalled();
    });

    it('/api/analytics-consolidated returns 401 when unauthorized', async () => {
      const resp = await fetch(makeReq('/api/analytics-consolidated'), env, ctx);
      expect(resp.status).toBe(401);
    });

    it('/api/analytics-consolidated delegates when authorized', async () => {
      isAuthorizedAPIRequest.mockReturnValue(true);
      await fetch(makeReq('/api/analytics-consolidated'), env, ctx);
      expect(handleAnalyticsAPI).toHaveBeenCalled();
    });

    it('/api/recommendations returns 401 when unauthorized', async () => {
      const resp = await fetch(makeReq('/api/recommendations'), env, ctx);
      expect(resp.status).toBe(401);
    });

    it('/api/metrics returns 401 when unauthorized', async () => {
      const resp = await fetch(makeReq('/api/metrics'), env, ctx);
      expect(resp.status).toBe(401);
    });

    it('/api/insights returns 401 when unauthorized', async () => {
      const resp = await fetch(makeReq('/api/insights'), env, ctx);
      expect(resp.status).toBe(401);
    });

    it('/api/insights delegates when authorized', async () => {
      isAuthorizedAPIRequest.mockReturnValue(true);
      await fetch(makeReq('/api/insights'), env, ctx);
      expect(handleAnalyticsAPI).toHaveBeenCalled();
    });
  });

  // ─── AI Routes ────────────────────────────────────────────────

  describe('AI routes', () => {
    it('/api/ai/* delegates to handleAIRequest', async () => {
      await fetch(makeReq('/api/ai/analyze'), env, ctx);
      expect(handleAIRequest).toHaveBeenCalled();
    });
  });

  // ─── Action Routes ────────────────────────────────────────────

  describe('action routes (/api/actions/*)', () => {
    it('returns 401 when neither admin nor authorized', async () => {
      const resp = await fetch(makeReq('/api/actions/mark-done'), env, ctx);
      expect(resp.status).toBe(401);
    });

    it('delegates for admin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      await fetch(makeReq('/api/actions/mark-done'), env, ctx);
      expect(handleActionRoutes).toHaveBeenCalled();
    });

    it('delegates for authorized API', async () => {
      isAuthorizedAPIRequest.mockReturnValue(true);
      await fetch(makeReq('/api/actions/mark-done'), env, ctx);
      expect(handleActionRoutes).toHaveBeenCalled();
    });
  });

  // ─── Feedback Routes ──────────────────────────────────────────

  describe('feedback routes (/api/feedback/*)', () => {
    it('returns 401 when unauthorized', async () => {
      const resp = await fetch(makeReq('/api/feedback/submit'), env, ctx);
      expect(resp.status).toBe(401);
    });

    it('delegates when authorized', async () => {
      isAuthorizedAPIRequest.mockReturnValue(true);
      await fetch(makeReq('/api/feedback/submit'), env, ctx);
      expect(handleFeedbackRoutes).toHaveBeenCalled();
    });
  });

  // ─── Data Management ──────────────────────────────────────────

  describe('data management (/api/data-*)', () => {
    it('delegates to handleDataManagementRoutes', async () => {
      await fetch(makeReq('/api/data-export'), env, ctx);
      expect(handleDataManagementRoutes).toHaveBeenCalled();
    });
  });

  // ─── Platform Events ──────────────────────────────────────────

  describe('POST /platform/events', () => {
    it('returns 403 for non-admin', async () => {
      const resp = await fetch(
        makeReq('/platform/events', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ event: 'test', data: {} }),
        }),
        env,
        ctx,
      );
      expect(resp.status).toBe(403);
    });

    it('emits event and returns success for admin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      const timestamp = '2026-05-14T08:00:00.000Z';
      const resp = await fetch(
        makeReq('/platform/events', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            event: 'user.signup',
            event_id: '11111111-1111-4111-8111-111111111111',
            correlation_id: '22222222-2222-4222-8222-222222222222',
            tenant_id: 'tenant-a',
            source_worker: 'visibility-analytics',
            timestamp,
            ingestion_timestamp: timestamp,
            schema_version: 'v1',
            channel: 'web',
            data: { email: 'a@b.com' },
            identity: { email: 'a@b.com' },
          }),
        }),
        env,
        ctx,
      );
      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.ok).toBe(true);
      expect(emitPlatformEvent).toHaveBeenCalledWith(
        env,
        'user.signup',
        { email: 'a@b.com' },
        expect.objectContaining({ email: 'a@b.com' }),
        expect.objectContaining({ schemaVersion: 1 }),
      );
    });

    it('returns 400 when contract validation fails', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      const resp = await fetch(
        makeReq('/platform/events', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ event: 'unknown.event', data: {} }),
        }),
        env,
        ctx,
      );
      expect(resp.status).toBe(400);
      const body = await resp.json();
      expect(body.ok).toBe(false);
      expect(body.code).toBe('EVENT_CONTRACT_VALIDATION_FAILED');
    });

    it('returns 500 when emitPlatformEvent throws', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      emitPlatformEvent.mockRejectedValueOnce(new Error('bus error'));
      const timestamp = '2026-05-14T08:00:00.000Z';
      const resp = await fetch(
        makeReq('/platform/events', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            event: 'user.signup',
            event_id: '33333333-3333-4333-8333-333333333333',
            correlation_id: '44444444-4444-4444-8444-444444444444',
            tenant_id: 'tenant-a',
            source_worker: 'visibility-analytics',
            timestamp,
            ingestion_timestamp: timestamp,
            schema_version: 'v1',
            channel: 'web',
            data: {},
          }),
        }),
        env,
        ctx,
      );
      expect(resp.status).toBe(500);
      const body = await resp.json();
      expect(body.ok).toBe(false);
      expect(body.error).toBe('bus error');
    });
  });

  // ─── Platform Event Journal ────────────────────────────────────

  describe('GET /platform/events/journal', () => {
    it('returns 403 for non-admin', async () => {
      const resp = await fetch(makeReq('/platform/events/journal'), env, ctx);
      expect(resp.status).toBe(403);
    });

    it('returns journal data for admin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      const resp = await fetch(
        makeReq('/platform/events/journal?limit=10&source=shopify'),
        env,
        ctx,
      );
      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.ok).toBe(true);
    });
  });

  describe('GET /platform/events/catalog', () => {
    it('returns 403 for non-admin', async () => {
      const resp = await fetch(makeReq('/platform/events/catalog'), env, ctx);
      expect(resp.status).toBe(403);
    });

    it('returns catalog snapshot for admin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      const resp = await fetch(makeReq('/platform/events/catalog'), env, ctx);
      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.ok).toBe(true);
      expect(body.count).toBeGreaterThan(0);
      expect(Array.isArray(body.events)).toBe(true);
    });
  });

  // ─── Platform Lead ────────────────────────────────────────────

  describe('GET /platform/lead', () => {
    it('returns 403 for non-admin', async () => {
      const resp = await fetch(makeReq('/platform/lead?email=a@b.com'), env, ctx);
      expect(resp.status).toBe(403);
    });

    it('returns lead profile for admin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      const resp = await fetch(makeReq('/platform/lead?email=a@b.com'), env, ctx);
      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.ok).toBe(true);
      expect(body.profile).toBeDefined();
    });
  });

  // ─── Platform Identity ────────────────────────────────────────

  describe('platform identity', () => {
    it('POST /platform/identity/link returns 403 for non-admin', async () => {
      const resp = await fetch(
        makeReq('/platform/identity/link', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'a@b.com', shop: 'my.shop' }),
        }),
        env,
        ctx,
      );
      expect(resp.status).toBe(403);
    });

    it('POST /platform/identity/link succeeds for admin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      const resp = await fetch(
        makeReq('/platform/identity/link', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'a@b.com', shop: 'my.shop', source: 'test' }),
        }),
        env,
        ctx,
      );
      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.ok).toBe(true);
    });

    it('GET /platform/identity/resolve returns 403 for non-admin', async () => {
      const resp = await fetch(makeReq('/platform/identity/resolve?shop=my.shop'), env, ctx);
      expect(resp.status).toBe(403);
    });

    it('GET /platform/identity/resolve resolves shop and email for admin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      const resp = await fetch(
        makeReq('/platform/identity/resolve?shop=my.shop&email=a@b.com'),
        env,
        ctx,
      );
      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.ok).toBe(true);
      expect(body.email).toBeDefined();
      expect(body.shops).toBeDefined();
    });
  });

  // ─── Platform Health ───────────────────────────────────────────

  describe('GET /platform/health', () => {
    it('returns 403 for non-admin', async () => {
      const resp = await fetch(makeReq('/platform/health'), env, ctx);
      expect(resp.status).toBe(403);
    });

    it('returns health stats for admin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      const resp = await fetch(makeReq('/platform/health'), env, ctx);
      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.ok).toBe(true);
      expect(body.eventBus).toBeDefined();
    });
  });

  // ─── Platform DLQ ─────────────────────────────────────────────

  describe('platform DLQ', () => {
    it('GET /platform/dlq returns 403 for non-admin', async () => {
      const resp = await fetch(makeReq('/platform/dlq'), env, ctx);
      expect(resp.status).toBe(403);
    });

    it('GET /platform/dlq lists items for admin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      env.KV_ANALYTICS.list.mockResolvedValue({
        keys: [{ name: 'dlq:marketing:evt1' }],
      });
      env.KV_ANALYTICS.get.mockResolvedValue(
        JSON.stringify({ event: 'test', data: {} }),
      );
      const resp = await fetch(makeReq('/platform/dlq'), env, ctx);
      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.ok).toBe(true);
      expect(body.count).toBe(1);
      expect(body.items).toHaveLength(1);
    });

    it('GET /platform/dlq returns empty when no DLQ items', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      env.KV_ANALYTICS.list.mockResolvedValue({ keys: [] });
      const resp = await fetch(makeReq('/platform/dlq'), env, ctx);
      const body = await resp.json();
      expect(body.count).toBe(0);
      expect(body.items).toHaveLength(0);
    });

    it('POST /platform/dlq/replay returns 403 for non-admin', async () => {
      const resp = await fetch(makeReq('/platform/dlq/replay', { method: 'POST' }), env, ctx);
      expect(resp.status).toBe(403);
    });

    it('POST /platform/dlq/replay replays successfully', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      env.KV_ANALYTICS.list.mockResolvedValue({
        keys: [{ name: 'dlq:marketing:evt1' }],
      });
      env.KV_ANALYTICS.get.mockResolvedValue(
        JSON.stringify({ event: 'test', data: {} }),
      );
      const envWithMarketing = {
        ...env,
        MARKETING: {
          fetch: vi.fn(async () => new Response('ok', { status: 200 })),
        },
      };
      const resp = await fetch(makeReq('/platform/dlq/replay', { method: 'POST' }), envWithMarketing, ctx);
      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.ok).toBe(true);
      expect(body.replayed).toBe(1);
      expect(body.failed).toBe(0);
    });

    it('POST /platform/dlq/replay supports dry-run with bounded limit', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      env.KV_ANALYTICS.list.mockResolvedValue({
        keys: [{ name: 'dlq:marketing:evt2' }, { name: 'dlq:marketing:evt1' }],
      });
      env.KV_ANALYTICS.get.mockImplementation(async (key) => {
        if (key === 'dlq:marketing:evt2') {
          return JSON.stringify({ event: 'test', data: { id: '2' } });
        }
        return JSON.stringify({ event: 'test', data: { id: '1' } });
      });
      env.KV_ANALYTICS.put.mockResolvedValue(undefined);

      const resp = await fetch(
        makeReq('/platform/dlq/replay', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dryRun: true, limit: 500 }),
        }),
        env,
        ctx,
      );

      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.ok).toBe(true);
      expect(body.dryRun).toBe(true);
      expect(body.requestedLimit).toBe(200);
      expect(body.scanned).toBe(2);
      expect(body.deduped).toBe(0);
      expect(env.KV_ANALYTICS.list).toHaveBeenLastCalledWith({
        prefix: 'dlq:marketing:',
        limit: 200,
      });
    });

    it('POST /platform/dlq/replay dedupes duplicate envelopes by stable platform event id', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      env.KV_ANALYTICS.list.mockResolvedValue({
        keys: [{ name: 'dlq:marketing:evt2' }, { name: 'dlq:marketing:evt1' }],
      });

      env.KV_ANALYTICS.get.mockImplementation(async (key) => {
        if (key === 'dlq:marketing:evt2') {
          return JSON.stringify({
            event: 'user.signup',
            timestamp: '2026-05-04T00:00:02.000Z',
            data: { _platformEventId: 'src-123', email: 'b@example.com' },
          });
        }

        return JSON.stringify({
          event: 'user.signup',
          timestamp: '2026-05-04T00:00:01.000Z',
          data: { _platformEventId: 'src-123', email: 'a@example.com' },
        });
      });

      const envWithMarketing = {
        ...env,
        MARKETING: {
          fetch: vi.fn(async () => new Response('ok', { status: 200 })),
        },
      };

      const resp = await fetch(
        makeReq('/platform/dlq/replay', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dryRun: false, limit: 10 }),
        }),
        envWithMarketing,
        ctx,
      );

      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.ok).toBe(true);
      expect(body.replayed).toBe(1);
      expect(body.deduped).toBe(1);
      expect(envWithMarketing.MARKETING.fetch).toHaveBeenCalledTimes(1);
      expect(env.KV_ANALYTICS.delete).toHaveBeenCalledWith('dlq:marketing:evt2');
    });

    it('POST /platform/dlq/replay falls back to raw-envelope dedupe when no event id is present', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      env.KV_ANALYTICS.list.mockResolvedValue({
        keys: [{ name: 'dlq:marketing:evt2' }, { name: 'dlq:marketing:evt1' }],
      });

      const sameEnvelope = JSON.stringify({ event: 'user.signup', data: { email: 'same@example.com' } });
      env.KV_ANALYTICS.get.mockResolvedValue(sameEnvelope);

      const envWithMarketing = {
        ...env,
        MARKETING: {
          fetch: vi.fn(async () => new Response('ok', { status: 200 })),
        },
      };

      const resp = await fetch(
        makeReq('/platform/dlq/replay', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dryRun: false, limit: 10 }),
        }),
        envWithMarketing,
        ctx,
      );

      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.ok).toBe(true);
      expect(body.replayed).toBe(1);
      expect(body.deduped).toBe(1);
      expect(envWithMarketing.MARKETING.fetch).toHaveBeenCalledTimes(1);
    });

    it('POST /platform/dlq/replay counts failures', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      env.KV_ANALYTICS.list.mockResolvedValue({
        keys: [{ name: 'dlq:marketing:evt1' }],
      });
      env.KV_ANALYTICS.get.mockResolvedValue(
        JSON.stringify({ event: 'test' }),
      );
      const envWithMarketing = {
        ...env,
        MARKETING: {
          fetch: vi.fn(async () => new Response('fail', { status: 500 })),
        },
      };
      const resp = await fetch(makeReq('/platform/dlq/replay', { method: 'POST' }), envWithMarketing, ctx);
      const body = await resp.json();
      expect(body.ok).toBe(true);
      expect(body.failed).toBe(1);
      expect(body.replayed).toBe(0);
    });

    it('POST /platform/dlq/replay handles fetch exceptions as failures', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      env.KV_ANALYTICS.list.mockResolvedValue({
        keys: [{ name: 'dlq:marketing:evt1' }],
      });
      env.KV_ANALYTICS.get.mockResolvedValue(
        JSON.stringify({ event: 'test' }),
      );
      const envWithMarketing = {
        ...env,
        MARKETING: {
          fetch: vi.fn(async () => { throw new Error('network'); }),
        },
      };
      const resp = await fetch(makeReq('/platform/dlq/replay', { method: 'POST' }), envWithMarketing, ctx);
      const body = await resp.json();
      expect(body.failed).toBe(1);
    });

    it('POST /platform/dlq/replay returns 503 when MARKETING is missing and not dry-run', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      const resp = await fetch(
        makeReq('/platform/dlq/replay', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dryRun: false }),
        }),
        env,
        ctx,
      );
      expect(resp.status).toBe(503);
    });
  });

  describe('platform context endpoints', () => {
    it('GET /platform/context/adoption-summary returns 403 for non-admin', async () => {
      const resp = await fetch(makeReq('/platform/context/adoption-summary?email=a@b.com'), env, ctx);
      expect(resp.status).toBe(403);
    });

    it('GET /platform/context/adoption-summary returns data for admin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      const resp = await fetch(makeReq('/platform/context/adoption-summary?email=a@b.com'), env, ctx);
      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.ok).toBe(true);
      expect(body.summary).toBeDefined();
    });

    it('GET /platform/context/health-brief returns data for admin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      const resp = await fetch(makeReq('/platform/context/health-brief?email=a@b.com'), env, ctx);
      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.ok).toBe(true);
      expect(body.brief).toBeDefined();
    });

    it('GET /platform/context/segment-export returns data for admin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      const resp = await fetch(
        makeReq('/platform/context/segment-export?segments=warm,pql&limit=20'),
        env,
        ctx,
      );
      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.ok).toBe(true);
      expect(body.export).toBeDefined();
    });
  });

  // ─── Admin Error Dashboard ────────────────────────────────────

  describe('admin error dashboard', () => {
    it('GET /admin/errors returns 403 for non-admin', async () => {
      const resp = await fetch(makeReq('/admin/errors'), env, ctx);
      expect(resp.status).toBe(403);
    });

    it('GET /admin/errors delegates for admin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      await fetch(makeReq('/admin/errors'), env, ctx);
      expect(handleGetErrors).toHaveBeenCalled();
    });

    it('POST /admin/errors/clear returns 403 for non-admin', async () => {
      const resp = await fetch(makeReq('/admin/errors/clear', { method: 'POST' }), env, ctx);
      expect(resp.status).toBe(403);
    });

    it('POST /admin/errors/clear delegates for admin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      await fetch(makeReq('/admin/errors/clear', { method: 'POST' }), env, ctx);
      expect(handleClearErrors).toHaveBeenCalled();
    });
  });

  // ─── Admin Users Dashboard ────────────────────────────────────

  describe('GET /admin/users', () => {
    it('returns 403 for non-admin', async () => {
      const resp = await fetch(makeReq('/admin/users'), env, ctx);
      expect(resp.status).toBe(403);
    });

    it('delegates for admin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      await fetch(makeReq('/admin/users'), env, ctx);
      expect(handleAdminUsers).toHaveBeenCalled();
    });
  });

  // ─── Admin Enrich ─────────────────────────────────────────────

  describe('POST /admin/enrich', () => {
    it('returns 403 for non-admin', async () => {
      const resp = await fetch(makeReq('/admin/enrich', { method: 'POST' }), env, ctx);
      expect(resp.status).toBe(403);
    });

    it('delegates for admin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      await fetch(makeReq('/admin/enrich', { method: 'POST' }), env, ctx);
      expect(handleAdminEnrich).toHaveBeenCalled();
    });
  });

  // ─── Affiliate Pages ──────────────────────────────────────────

  describe('affiliate pages', () => {
    it('GET /affiliate renders application page', async () => {
      const resp = await fetch(makeReq('/affiliate'), env, ctx);
      expect(resp.status).toBe(200);
      const text = await resp.text();
      expect(text).toContain('Affiliate');
    });

    it('GET /affiliate/portal renders portal page', async () => {
      const resp = await fetch(makeReq('/affiliate/portal'), env, ctx);
      expect(resp.status).toBe(200);
    });
  });

  // ─── Affiliate Routes ─────────────────────────────────────────

  describe('affiliate routes', () => {
    it('GET /ref/:code delegates to handleAffiliateRoutes', async () => {
      await fetch(makeReq('/ref/PARTNER1'), env, ctx);
      expect(handleAffiliateRoutes).toHaveBeenCalled();
    });

    it('GET /api/affiliate/me delegates to handleAffiliateRoutes', async () => {
      await fetch(makeReq('/api/affiliate/me'), env, ctx);
      expect(handleAffiliateRoutes).toHaveBeenCalled();
    });

    it('GET /admin/affiliates passes isAdmin flag', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      await fetch(makeReq('/admin/affiliates'), env, ctx);
      expect(handleAffiliateRoutes).toHaveBeenCalledWith(
        expect.any(Request),
        env,
        expect.anything(), // tenant
        true, // isAdmin
      );
    });

    it('POST /admin/affiliates passes isAdmin flag', async () => {
      isServiceBindingOrAdmin.mockReturnValue(false);
      await fetch(makeReq('/admin/affiliates', { method: 'POST' }), env, ctx);
      expect(handleAffiliateRoutes).toHaveBeenCalledWith(
        expect.any(Request),
        env,
        expect.anything(),
        false,
      );
    });
  });

  // ─── Admin Index ──────────────────────────────────────────────

  describe('GET /admin', () => {
    it('returns 403 for non-admin', async () => {
      const resp = await fetch(makeReq('/admin'), env, ctx);
      expect(resp.status).toBe(403);
    });

    it('delegates to handleLegacyDashboard for admin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      const resp = await fetch(makeReq('/admin'), env, ctx);
      const body = await resp.json();
      expect(body.handler).toBe('legacyDashboard');
    });
  });

  // ─── Admin Migrations ─────────────────────────────────────────

  describe('admin migrations', () => {
    it('GET /admin/migrations returns 403 for non-admin', async () => {
      const resp = await fetch(makeReq('/admin/migrations'), env, ctx);
      expect(resp.status).toBe(403);
    });

    it('GET /admin/migrations returns 503 when no DB bound', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      // env has no DB by default
      const resp = await fetch(makeReq('/admin/migrations'), env, ctx);
      expect(resp.status).toBe(503);
      const body = await resp.json();
      expect(body.error).toContain('D1 not bound');
    });

    it('GET /admin/migrations returns migration status when DB bound', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      const envWithDB = makeEnv({ DB: {} });
      const resp = await fetch(makeReq('/admin/migrations'), envWithDB, ctx);
      expect(resp.status).toBe(200);
      expect(getMigrationStatus).toHaveBeenCalled();
    });

    it('POST /admin/migrations/run returns 403 for non-admin', async () => {
      const resp = await fetch(makeReq('/admin/migrations/run', { method: 'POST' }), env, ctx);
      expect(resp.status).toBe(403);
    });

    it('POST /admin/migrations/run returns 503 when no DB', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      const resp = await fetch(makeReq('/admin/migrations/run', { method: 'POST' }), env, ctx);
      expect(resp.status).toBe(503);
    });

    it('POST /admin/migrations/run runs migrations when DB bound', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      const envWithDB = makeEnv({ DB: {} });
      const resp = await fetch(makeReq('/admin/migrations/run', { method: 'POST' }), envWithDB, ctx);
      expect(resp.status).toBe(200);
      expect(runMigrations).toHaveBeenCalled();
    });

    it('POST /admin/migrations/run returns 500 when migration errors', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      runMigrations.mockResolvedValueOnce({ applied: [], error: 'syntax error' });
      const envWithDB = makeEnv({ DB: {} });
      const resp = await fetch(makeReq('/admin/migrations/run', { method: 'POST' }), envWithDB, ctx);
      expect(resp.status).toBe(500);
    });
  });

  // ─── Admin Shares ─────────────────────────────────────────────

  describe('GET /admin/shares', () => {
    it('returns 403 for non-admin', async () => {
      const resp = await fetch(makeReq('/admin/shares'), env, ctx);
      expect(resp.status).toBe(403);
    });

    it('delegates to handleAdminListShares for admin', async () => {
      isServiceBindingOrAdmin.mockReturnValue(true);
      await fetch(makeReq('/admin/shares'), env, ctx);
      expect(handleAdminListShares).toHaveBeenCalled();
    });
  });

  // ─── Test Routes ──────────────────────────────────────────────

  describe('/__test/*', () => {
    it('delegates to handleTestRoutes', async () => {
      await fetch(makeReq('/__test/probe'), env, ctx);
      expect(handleTestRoutes).toHaveBeenCalled();
    });
  });

  // ─── OpenAPI Spec ─────────────────────────────────────────────

  describe('GET /api/openapi.json', () => {
    it('delegates to handleOpenAPISpec', async () => {
      const resp = await fetch(makeReq('/api/openapi.json'), env, ctx);
      expect(handleOpenAPISpec).toHaveBeenCalled();
      const body = await resp.json();
      expect(body.openapi).toBe('3.0.0');
    });
  });

  // ─── Agent API v1 ─────────────────────────────────────────────

  describe('API v1 routes', () => {
    it('/api/v1/ping returns v1 response from sub-router', async () => {
      const resp = await fetch(makeReq('/api/v1/ping'), env, ctx);
      expect(resp.status).toBe(200);
      const body = await resp.json();
      expect(body.v1).toBe(true);
    });
  });

  // ─── Not Found ────────────────────────────────────────────────

  describe('404 not found', () => {
    it('returns 404 JSON for unknown routes', async () => {
      const resp = await fetch(makeReq('/nonexistent-page'), env, ctx);
      expect(resp.status).toBe(404);
      const body = await resp.json();
      expect(body.error).toBe('Not found');
    });
  });

  // ─── Global Error Boundary ────────────────────────────────────

  describe('global error boundary', () => {
    it('catches handler errors and returns 500 with requestId', async () => {
      handleHealthCheck.mockRejectedValueOnce(new Error('handler boom'));
      const resp = await fetch(
        makeReq('/health', { headers: { 'x-request-id': 'req_test123' } }),
        env,
        ctx,
      );
      expect(resp.status).toBe(500);
      const body = await resp.json();
      expect(body.error).toBe('Internal server error');
      expect(body.requestId).toBe('req_test123');
    });

    it('generates requestId when x-request-id header is missing', async () => {
      handleHealthCheck.mockRejectedValueOnce(new Error('crash'));
      const resp = await fetch(makeReq('/health'), env, ctx);
      expect(resp.status).toBe(500);
      const body = await resp.json();
      expect(body.requestId).toMatch(/^req_\d+$/);
    });

    it('calls captureError on handler failure', async () => {
      const err = new Error('kaboom');
      handleHealthCheck.mockRejectedValueOnce(err);
      await fetch(makeReq('/health'), env, ctx);
      expect(captureError).toHaveBeenCalledWith(
        err,
        'hono-global',
        expect.objectContaining({
          env,
          severity: 'HIGH',
        }),
      );
    });

    it('still returns 500 even if captureError itself throws', async () => {
      handleHealthCheck.mockRejectedValueOnce(new Error('boom'));
      captureError.mockRejectedValueOnce(new Error('capture failed'));
      const resp = await fetch(makeReq('/health'), env, ctx);
      expect(resp.status).toBe(500);
    });
  });

  // ─── Tenant Resolution ────────────────────────────────────────

  describe('tenant resolution middleware', () => {
    it('continues even if tenant resolution fails', async () => {
      resolveTenantContext.mockRejectedValueOnce(new Error('no tenant'));
      const resp = await fetch(makeReq('/health'), env, ctx);
      // Should still respond normally — tenant failure is non-fatal
      expect(resp.status).toBe(200);
    });
  });
});
