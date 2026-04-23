/**
 * Tenant Management API
 *
 * CRUD endpoints for managing tenants in SaaS mode.
 * Admin-only — requires Bearer token authentication.
 *
 * Endpoints:
 *   POST   /api/tenants           → Register a new tenant
 *   GET    /api/tenants           → List all tenants
 *   GET    /api/tenants/:id       → Get tenant details
 *   PUT    /api/tenants/:id       → Update tenant config
 *   DELETE /api/tenants/:id       → Deactivate tenant
 *   GET    /api/tenants/:id/usage → Get AI usage for tenant
 *   GET|PUT /api/tenants/:id/billing-reseller → Manage reseller billing posture
 *   GET|PUT /api/tenants/:id/billing-reseller/pricebook → Manage D1-backed reseller price books
 *   GET|POST /api/tenants/:id/billing-reseller/invoice-exports → Record downstream invoice exports
 *   GET   /api/tenants/:id/billing-reseller/invoice-exports/:exportId → Inspect a reseller invoice export record
 *   GET   /api/tenants/:id/billing-reseller/invoice-exports/:exportId/download → Download JSON, CSV, or PDF invoice artifacts
 *   POST   /api/tenants/:id/credentials → Store tenant credentials
 */

import {
  registerTenant,
  unregisterTenant,
  listAllTenants,
  resolveTenantContextForSite,
  getDeployMode,
} from '@internal/cloudflare-wl-platform/tenancy';
import {
  clearConfigCache,
  loadConfig,
  saveConfig,
  listConfigRevisions,
  restoreConfigRevision,
  sanitizeConfigRevisionForDisplay,
} from '@internal/cloudflare-wl-platform/config';
import { TTL } from '../config/ttl.mjs';
import { AUTH_AUDIT_EXPORT_FORMAT, resolveAuthIdentity } from '../config/auth-identity.mjs';
import { AUTH_EVENT_ACTION, assertPermission } from '../config/auth-runtime.mjs';
import {
  applyMobileOnboardingPatch,
  normalizeMobileOnboardingPatch,
  persistMobileOnboardingPatch,
} from '../config/mobile-onboarding.mjs';
import {
  getTenantAuthIdentity,
  getTenantCommunications,
  getTenantDomainControl,
  getTenantIsolation,
  reconcileTenantDomainControl,
  updateTenantAuthIdentity,
  updateTenantCommunications,
  updateTenantDomainControl,
  updateTenantIsolation,
} from './tenant-api-control-plane.mjs';
import {
  createTenantBillingInvoiceExport as _createTenantBillingInvoiceExport,
  downloadTenantBillingInvoiceExport as _downloadTenantBillingInvoiceExport,
  getTenantBillingInvoiceExport as _getTenantBillingInvoiceExport,
  getTenantBillingPriceBook as _getTenantBillingPriceBook,
  getTenantBillingReseller as _getTenantBillingReseller,
  getTenantUsageWithBilling as _getTenantUsage,
  listTenantBillingInvoiceExports as _listTenantBillingInvoiceExports,
  updateTenantBillingPriceBook as _updateTenantBillingPriceBook,
  updateTenantBillingReseller as _updateTenantBillingReseller,
} from './tenant-api-billing-reseller.mjs';
import { exportAuthAuditLog } from './auth-audit-export.mjs';
import { OAuthAuditLogger } from '../oauth/audit-logger.mjs';
import { getSessionUser } from '../workers/session.mjs';
import { isServiceBindingOrAdmin } from '../workers/middleware.mjs';
import { consumeGlobalTenantRateLimit } from './global-tenant-rate-limit.mjs';

const TENANT_ROUTE_PERMISSIONS = Object.freeze({
  TENANT_READ: ['tenant.manage', 'audit.view'],
  TENANT_WRITE: ['tenant.manage'],
  DOMAIN_CONTROL_READ: ['branding.manage', 'tenant.manage', 'audit.view'],
  DOMAIN_CONTROL_WRITE: ['branding.manage'],
  ISOLATION_READ: ['tenant.manage', 'audit.view'],
  ISOLATION_WRITE: ['tenant.manage'],
  AUTH_IDENTITY_READ: ['auth.manage', 'audit.view'],
  AUTH_IDENTITY_WRITE: ['auth.manage'],
  BILLING_RESELLER_READ: ['billing.manage', 'tenant.manage', 'audit.view'],
  BILLING_RESELLER_WRITE: ['billing.manage', 'tenant.manage'],
  COMMUNICATIONS_READ: ['branding.manage', 'auth.manage', 'audit.view'],
  COMMUNICATIONS_WRITE: ['branding.manage'],
  AUTH_EVENTS_EXPORT: ['audit.view', 'tenant.export'],
  CONFIG_HISTORY_READ: ['audit.view', 'tenant.manage'],
  CONFIG_HISTORY_ROLLBACK: ['tenant.manage', 'branding.manage'],
  USAGE_READ: ['reports.view', 'audit.view', 'tenant.manage'],
  CREDENTIALS_WRITE: ['integrations.manage', 'tenant.manage'],
});

function _tenantControlPlaneHelpers() {
  return {
    tenantExists: _tenantExists,
    json: _json,
    getTenantRegistryEntry: _getTenantRegistryEntry,
    buildTenantSiteSeed: _buildTenantSiteSeed,
    buildAuditContext: _buildAuditContext,
  };
}

/**
 * Handle tenant management API routes.
 * @param {Request} request
 * @param {Object} env
 * @returns {Promise<Response>}
 */
export async function handleTenantRoutes(request, env) {
  clearConfigCache(env);

  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  try {
    // POST /api/tenants — Register new tenant
    if (method === 'POST' && path === '/api/tenants') {
      const authError = _requirePlatformAdmin(request, env);
      if (authError) {
        return authError;
      }
      return await _registerTenant(request, env);
    }

    // GET /api/tenants — List all tenants
    if (method === 'GET' && path === '/api/tenants') {
      const authError = _requirePlatformAdmin(request, env);
      if (authError) {
        return authError;
      }
      return await _listTenants(env);
    }

    // GET /api/tenants/:id
    const tenantMatch = path.match(/^\/api\/tenants\/([^/]+)$/);
    const tenantSiteId = tenantMatch ? decodeURIComponent(tenantMatch[1]) : '';
    if (tenantMatch && method === 'GET') {
      const authError = await _requireTenantPermission(
        request,
        env,
        tenantSiteId,
        TENANT_ROUTE_PERMISSIONS.TENANT_READ
      );
      if (authError) {
        return authError;
      }
      return await _getTenant(env, tenantSiteId);
    }

    // PUT /api/tenants/:id — Update tenant config
    if (tenantMatch && method === 'PUT') {
      const authError = await _requireTenantPermission(
        request,
        env,
        tenantSiteId,
        TENANT_ROUTE_PERMISSIONS.TENANT_WRITE
      );
      if (authError) {
        return authError;
      }
      const quotaError = await _enforceTenantMutationQuota(
        env,
        tenantSiteId,
        'tenant:update:config'
      );
      if (quotaError) {
        return quotaError;
      }
      return await _updateTenant(request, env, tenantSiteId);
    }

    // DELETE /api/tenants/:id — Deactivate tenant
    if (tenantMatch && method === 'DELETE') {
      const authError = _requirePlatformAdmin(request, env);
      if (authError) {
        return authError;
      }
      const quotaError = await _enforceTenantMutationQuota(
        env,
        tenantSiteId,
        'tenant:offboard:deactivate',
        3
      );
      if (quotaError) {
        return quotaError;
      }
      return await _deleteTenant(env, tenantSiteId);
    }

    // GET/PUT /api/tenants/:id/domain-control — custom hostname + SSL + email-auth state
    const domainControlMatch = path.match(/^\/api\/tenants\/([^/]+)\/domain-control$/);
    if (domainControlMatch && method === 'GET') {
      const siteId = decodeURIComponent(domainControlMatch[1]);
      const authError = await _requireTenantPermission(
        request,
        env,
        siteId,
        TENANT_ROUTE_PERMISSIONS.DOMAIN_CONTROL_READ
      );
      if (authError) {
        return authError;
      }
      return await getTenantDomainControl(
        env,
        siteId,
        url.searchParams,
        _tenantControlPlaneHelpers()
      );
    }
    if (domainControlMatch && method === 'PUT') {
      const siteId = decodeURIComponent(domainControlMatch[1]);
      const authError = await _requireTenantPermission(
        request,
        env,
        siteId,
        TENANT_ROUTE_PERMISSIONS.DOMAIN_CONTROL_WRITE
      );
      if (authError) {
        return authError;
      }
      const quotaError = await _enforceTenantMutationQuota(
        env,
        siteId,
        'tenant:update:domain-control'
      );
      if (quotaError) {
        return quotaError;
      }
      return await updateTenantDomainControl(request, env, siteId, _tenantControlPlaneHelpers());
    }

    const domainControlReconcileMatch = path.match(
      /^\/api\/tenants\/([^/]+)\/domain-control\/reconcile$/
    );
    if (domainControlReconcileMatch && (method === 'GET' || method === 'POST')) {
      const siteId = decodeURIComponent(domainControlReconcileMatch[1]);
      const authError = await _requireTenantPermission(
        request,
        env,
        siteId,
        TENANT_ROUTE_PERMISSIONS.DOMAIN_CONTROL_WRITE
      );
      if (authError) {
        return authError;
      }
      if (method === 'POST') {
        const quotaError = await _enforceTenantMutationQuota(
          env,
          siteId,
          'tenant:reconcile:domain-control',
          2
        );
        if (quotaError) {
          return quotaError;
        }
      }
      return await reconcileTenantDomainControl(
        request,
        env,
        siteId,
        url.searchParams,
        _tenantControlPlaneHelpers()
      );
    }

    // GET/PUT /api/tenants/:id/isolation — hierarchy + privacy policy
    const tenantIsolationMatch = path.match(/^\/api\/tenants\/([^/]+)\/isolation$/);
    if (tenantIsolationMatch && method === 'GET') {
      const siteId = decodeURIComponent(tenantIsolationMatch[1]);
      const authError = await _requireTenantPermission(
        request,
        env,
        siteId,
        TENANT_ROUTE_PERMISSIONS.ISOLATION_READ
      );
      if (authError) {
        return authError;
      }
      return await getTenantIsolation(env, siteId, _tenantControlPlaneHelpers());
    }
    if (tenantIsolationMatch && method === 'PUT') {
      const siteId = decodeURIComponent(tenantIsolationMatch[1]);
      const authError = await _requireTenantPermission(
        request,
        env,
        siteId,
        TENANT_ROUTE_PERMISSIONS.ISOLATION_WRITE
      );
      if (authError) {
        return authError;
      }
      const quotaError = await _enforceTenantMutationQuota(env, siteId, 'tenant:update:isolation');
      if (quotaError) {
        return quotaError;
      }
      return await updateTenantIsolation(request, env, siteId, _tenantControlPlaneHelpers());
    }

    // GET/PUT /api/tenants/:id/auth-identity — SSO + MFA + session + RBAC policy
    const authIdentityMatch = path.match(/^\/api\/tenants\/([^/]+)\/auth-identity$/);
    if (authIdentityMatch && method === 'GET') {
      const siteId = decodeURIComponent(authIdentityMatch[1]);
      const authError = await _requireTenantPermission(
        request,
        env,
        siteId,
        TENANT_ROUTE_PERMISSIONS.AUTH_IDENTITY_READ
      );
      if (authError) {
        return authError;
      }
      return await getTenantAuthIdentity(env, siteId, _tenantControlPlaneHelpers());
    }
    if (authIdentityMatch && method === 'PUT') {
      const siteId = decodeURIComponent(authIdentityMatch[1]);
      const authError = await _requireTenantPermission(
        request,
        env,
        siteId,
        TENANT_ROUTE_PERMISSIONS.AUTH_IDENTITY_WRITE
      );
      if (authError) {
        return authError;
      }
      const quotaError = await _enforceTenantMutationQuota(
        env,
        siteId,
        'tenant:update:auth-identity'
      );
      if (quotaError) {
        return quotaError;
      }
      return await updateTenantAuthIdentity(request, env, siteId, _tenantControlPlaneHelpers());
    }

    // GET/PUT /api/tenants/:id/communications — email + in-app + webhook + push branding
    const communicationsMatch = path.match(/^\/api\/tenants\/([^/]+)\/communications$/);
    if (communicationsMatch && method === 'GET') {
      const siteId = decodeURIComponent(communicationsMatch[1]);
      const authError = await _requireTenantPermission(
        request,
        env,
        siteId,
        TENANT_ROUTE_PERMISSIONS.COMMUNICATIONS_READ
      );
      if (authError) {
        return authError;
      }
      return await getTenantCommunications(env, siteId, _tenantControlPlaneHelpers());
    }
    if (communicationsMatch && method === 'PUT') {
      const siteId = decodeURIComponent(communicationsMatch[1]);
      const authError = await _requireTenantPermission(
        request,
        env,
        siteId,
        TENANT_ROUTE_PERMISSIONS.COMMUNICATIONS_WRITE
      );
      if (authError) {
        return authError;
      }
      const quotaError = await _enforceTenantMutationQuota(
        env,
        siteId,
        'tenant:update:communications'
      );
      if (quotaError) {
        return quotaError;
      }
      return await updateTenantCommunications(request, env, siteId, _tenantControlPlaneHelpers());
    }

    // GET/PUT /api/tenants/:id/billing-reseller — partner billing posture + downstream reporting
    const billingResellerMatch = path.match(/^\/api\/tenants\/([^/]+)\/billing-reseller$/);
    if (billingResellerMatch && method === 'GET') {
      const siteId = decodeURIComponent(billingResellerMatch[1]);
      const authError = await _requireTenantPermission(
        request,
        env,
        siteId,
        TENANT_ROUTE_PERMISSIONS.BILLING_RESELLER_READ
      );
      if (authError) {
        return authError;
      }
      return await _getTenantBillingReseller(env, siteId, _tenantControlPlaneHelpers());
    }
    if (billingResellerMatch && method === 'PUT') {
      const siteId = decodeURIComponent(billingResellerMatch[1]);
      const authError = await _requireTenantPermission(
        request,
        env,
        siteId,
        TENANT_ROUTE_PERMISSIONS.BILLING_RESELLER_WRITE
      );
      if (authError) {
        return authError;
      }
      const quotaError = await _enforceTenantMutationQuota(
        env,
        siteId,
        'tenant:update:billing-reseller'
      );
      if (quotaError) {
        return quotaError;
      }
      return await _updateTenantBillingReseller(request, env, siteId, _tenantControlPlaneHelpers());
    }

    const billingPriceBookMatch = path.match(
      /^\/api\/tenants\/([^/]+)\/billing-reseller\/pricebook$/
    );
    if (billingPriceBookMatch && method === 'GET') {
      const siteId = decodeURIComponent(billingPriceBookMatch[1]);
      const authError = await _requireTenantPermission(
        request,
        env,
        siteId,
        TENANT_ROUTE_PERMISSIONS.BILLING_RESELLER_READ
      );
      if (authError) {
        return authError;
      }
      return await _getTenantBillingPriceBook(env, siteId, _tenantControlPlaneHelpers());
    }
    if (billingPriceBookMatch && method === 'PUT') {
      const siteId = decodeURIComponent(billingPriceBookMatch[1]);
      const authError = await _requireTenantPermission(
        request,
        env,
        siteId,
        TENANT_ROUTE_PERMISSIONS.BILLING_RESELLER_WRITE
      );
      if (authError) {
        return authError;
      }
      const quotaError = await _enforceTenantMutationQuota(
        env,
        siteId,
        'tenant:update:billing-pricebook',
        2
      );
      if (quotaError) {
        return quotaError;
      }
      return await _updateTenantBillingPriceBook(
        request,
        env,
        siteId,
        _tenantControlPlaneHelpers()
      );
    }

    const billingInvoiceExportsMatch = path.match(
      /^\/api\/tenants\/([^/]+)\/billing-reseller\/invoice-exports$/
    );
    if (billingInvoiceExportsMatch && method === 'GET') {
      const siteId = decodeURIComponent(billingInvoiceExportsMatch[1]);
      const authError = await _requireTenantPermission(
        request,
        env,
        siteId,
        TENANT_ROUTE_PERMISSIONS.BILLING_RESELLER_READ
      );
      if (authError) {
        return authError;
      }
      return await _listTenantBillingInvoiceExports(env, siteId, _tenantControlPlaneHelpers());
    }
    if (billingInvoiceExportsMatch && method === 'POST') {
      const siteId = decodeURIComponent(billingInvoiceExportsMatch[1]);
      const authError = await _requireTenantPermission(
        request,
        env,
        siteId,
        TENANT_ROUTE_PERMISSIONS.BILLING_RESELLER_WRITE
      );
      if (authError) {
        return authError;
      }
      const quotaError = await _enforceTenantMutationQuota(
        env,
        siteId,
        'tenant:create:billing-invoice-export',
        2
      );
      if (quotaError) {
        return quotaError;
      }
      return await _createTenantBillingInvoiceExport(
        request,
        env,
        siteId,
        _tenantControlPlaneHelpers()
      );
    }

    const billingInvoiceExportDetailMatch = path.match(
      /^\/api\/tenants\/([^/]+)\/billing-reseller\/invoice-exports\/([^/]+)$/
    );
    if (billingInvoiceExportDetailMatch && method === 'GET') {
      const siteId = decodeURIComponent(billingInvoiceExportDetailMatch[1]);
      const exportId = decodeURIComponent(billingInvoiceExportDetailMatch[2]);
      const authError = await _requireTenantPermission(
        request,
        env,
        siteId,
        TENANT_ROUTE_PERMISSIONS.BILLING_RESELLER_READ
      );
      if (authError) {
        return authError;
      }
      return await _getTenantBillingInvoiceExport(
        env,
        siteId,
        exportId,
        _tenantControlPlaneHelpers()
      );
    }

    const billingInvoiceExportDownloadMatch = path.match(
      /^\/api\/tenants\/([^/]+)\/billing-reseller\/invoice-exports\/([^/]+)\/download$/
    );
    if (billingInvoiceExportDownloadMatch && method === 'GET') {
      const siteId = decodeURIComponent(billingInvoiceExportDownloadMatch[1]);
      const exportId = decodeURIComponent(billingInvoiceExportDownloadMatch[2]);
      const authError = await _requireTenantPermission(
        request,
        env,
        siteId,
        TENANT_ROUTE_PERMISSIONS.BILLING_RESELLER_READ
      );
      if (authError) {
        return authError;
      }
      return await _downloadTenantBillingInvoiceExport(
        env,
        siteId,
        exportId,
        url.searchParams,
        _tenantControlPlaneHelpers()
      );
    }

    // GET /api/tenants/:id/auth-events/export — export auth/OAuth audit logs
    const authEventsExportMatch = path.match(/^\/api\/tenants\/([^/]+)\/auth-events\/export$/);
    if (authEventsExportMatch && method === 'GET') {
      const siteId = decodeURIComponent(authEventsExportMatch[1]);
      const authError = await _requireTenantPermission(
        request,
        env,
        siteId,
        TENANT_ROUTE_PERMISSIONS.AUTH_EVENTS_EXPORT
      );
      if (authError) {
        return authError;
      }
      return await _exportTenantAuthEvents(env, siteId, url.searchParams);
    }

    // GET /api/tenants/:id/config-history — config audit trail
    const configHistoryMatch = path.match(/^\/api\/tenants\/([^/]+)\/config-history$/);
    if (configHistoryMatch && method === 'GET') {
      const siteId = decodeURIComponent(configHistoryMatch[1]);
      const authError = await _requireTenantPermission(
        request,
        env,
        siteId,
        TENANT_ROUTE_PERMISSIONS.CONFIG_HISTORY_READ
      );
      if (authError) {
        return authError;
      }
      return await _getTenantConfigHistory(env, siteId, url.searchParams);
    }

    // POST /api/tenants/:id/config-history/:revisionId/rollback — restore prior config snapshot
    const configRollbackMatch = path.match(
      /^\/api\/tenants\/([^/]+)\/config-history\/([^/]+)\/rollback$/
    );
    if (configRollbackMatch && method === 'POST') {
      const siteId = decodeURIComponent(configRollbackMatch[1]);
      const authError = await _requireTenantPermission(
        request,
        env,
        siteId,
        TENANT_ROUTE_PERMISSIONS.CONFIG_HISTORY_ROLLBACK
      );
      if (authError) {
        return authError;
      }
      const quotaError = await _enforceTenantMutationQuota(
        env,
        siteId,
        'tenant:rollback:config',
        2
      );
      if (quotaError) {
        return quotaError;
      }
      return await _rollbackTenantConfigRevision(
        request,
        env,
        siteId,
        decodeURIComponent(configRollbackMatch[2])
      );
    }

    // GET /api/tenants/:id/usage — AI usage stats
    const usageMatch = path.match(/^\/api\/tenants\/([^/]+)\/usage$/);
    if (usageMatch && method === 'GET') {
      const siteId = decodeURIComponent(usageMatch[1]);
      const authError = await _requireTenantPermission(
        request,
        env,
        siteId,
        TENANT_ROUTE_PERMISSIONS.USAGE_READ
      );
      if (authError) {
        return authError;
      }
      return await _getTenantUsage(env, siteId, _tenantControlPlaneHelpers());
    }

    // POST /api/tenants/:id/credentials — Store encrypted credentials
    const credsMatch = path.match(/^\/api\/tenants\/([^/]+)\/credentials$/);
    if (credsMatch && method === 'POST') {
      const siteId = decodeURIComponent(credsMatch[1]);
      const authError = await _requireTenantPermission(
        request,
        env,
        siteId,
        TENANT_ROUTE_PERMISSIONS.CREDENTIALS_WRITE
      );
      if (authError) {
        return authError;
      }
      const quotaError = await _enforceTenantMutationQuota(
        env,
        siteId,
        'tenant:update:credentials'
      );
      if (quotaError) {
        return quotaError;
      }
      return await _storeTenantCredentials(request, env, siteId);
    }

    // GET /api/tenants/deploy-mode — Return current deployment mode
    if (method === 'GET' && path === '/api/tenants/deploy-mode') {
      return _json({ deployMode: getDeployMode(env) });
    }

    return _json({ error: 'Tenant route not found' }, 404);
  } catch (error) {
    console.error('[TenantAPI] Error:', error);
    return _json({ error: 'Internal server error', message: error.message }, 500);
  }
}

// ─── Route Handlers ─────────────────────────────────────────────────────────

async function _registerTenant(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return _json({ error: 'Invalid JSON body' }, 400);
  }
  const { siteId, hostname, domain, siteUrl, name, tier } = body;

  if (!siteId || !domain) {
    return _json({ error: 'siteId and domain are required' }, 400);
  }

  // Check if tenant already exists. Allow re-registration when the prior entry
  // has been explicitly deactivated, so lifecycle tests and real operator flows
  // can exercise delete → recreate safely without losing audit/config history.
  const kv = env.KV_CONFIG || env.KV_ANALYTICS;
  const existing = await kv.get(`tenant-registry:${siteId}`);
  let isReactivation = false;
  if (existing) {
    try {
      const existingEntry = JSON.parse(existing);
      if (existingEntry?.active !== false) {
        return _json({ error: `Tenant '${siteId}' already exists` }, 409);
      }
      isReactivation = true;
    } catch {
      return _json({ error: `Tenant '${siteId}' already exists` }, 409);
    }
  }

  // Register or reactivate tenant
  await registerTenant(env, siteId, { hostname, domain, name, tier });

  // Save initial customer config
  const mobilePatch = normalizeMobileOnboardingPatch(body.mobile || {});

  let initialConfig = {
    site: {
      id: siteId,
      domain,
      siteUrl: siteUrl || `sc-domain:${domain}`,
      name: name || domain,
    },
    shopify: {
      planTier: tier || 'growth',
    },
  };
  initialConfig = applyMobileOnboardingPatch(initialConfig, mobilePatch);
  await saveConfig(env, siteId, initialConfig, {
    audit: _buildAuditContext(request, {
      reason: isReactivation ? 'tenant_reactivate' : 'tenant_register',
      scope: 'tenant-bootstrap',
      category: 'provisioning',
    }),
  });

  if (Object.keys(mobilePatch).length > 0) {
    await persistMobileOnboardingPatch(env, siteId, mobilePatch).catch(() => false);
  }

  return _json(
    {
      success: true,
      tenant: { siteId, hostname, domain, name, tier: tier || 'growth' },
      reactivated: isReactivation,
      message: `Tenant '${siteId}' ${isReactivation ? 'reactivated' : 'registered'} successfully`,
    },
    201
  );
}

async function _listTenants(env) {
  const siteIds = await listAllTenants(env);
  const kv = env.KV_CONFIG || env.KV_ANALYTICS;

  const tenants = [];
  for (const siteId of siteIds) {
    try {
      const raw = await kv.get(`tenant-registry:${siteId}`);
      if (raw) {
        tenants.push(JSON.parse(raw));
      } else {
        // Dedicated mode — infer from env
        tenants.push({ siteId, active: true, deployMode: 'dedicated' });
      }
    } catch {
      tenants.push({ siteId, active: true });
    }
  }

  return _json({
    deployMode: getDeployMode(env),
    count: tenants.length,
    tenants,
  });
}

async function _getTenant(env, siteId) {
  const kv = env.KV_CONFIG || env.KV_ANALYTICS;
  const registryRaw = await kv.get(`tenant-registry:${siteId}`);

  let config;
  try {
    config = await loadConfig(env, siteId);
  } catch {
    config = null;
  }

  if (!registryRaw && !config) {
    return _json({ error: `Tenant '${siteId}' not found` }, 404);
  }

  let registry = {};
  if (registryRaw) {
    try {
      registry = JSON.parse(registryRaw);
    } catch {
      registry = { siteId, raw: registryRaw };
    }
  }

  return _json({
    registry,
    config: config || {},
    siteId,
  });
}

async function _updateTenant(request, env, siteId) {
  let body;
  try {
    body = await request.json();
  } catch {
    return _json({ error: 'Invalid JSON body' }, 400);
  }

  const exists = await _tenantExists(env, siteId);
  if (!exists) {
    return _json({ error: `Tenant '${siteId}' not found` }, 404);
  }

  // Save updated config (merges with existing)
  const validation = await saveConfig(env, siteId, body, {
    merge: true,
    audit: _buildAuditContext(request, {
      reason: 'tenant_update',
      scope: 'tenant-config',
      category: 'tenant-admin',
    }),
  });

  return _json({
    success: true,
    siteId,
    validation,
    message: `Tenant '${siteId}' config updated`,
  });
}

async function _deleteTenant(env, siteId) {
  await unregisterTenant(env, siteId);

  return _json({
    success: true,
    siteId,
    message: `Tenant '${siteId}' deactivated (data preserved)`,
  });
}

async function _exportTenantAuthEvents(env, siteId, searchParams = new URLSearchParams()) {
  const exists = await _tenantExists(env, siteId);
  if (!exists) {
    return _json({ error: `Tenant '${siteId}' not found` }, 404);
  }

  const format = String(searchParams.get('format') || AUTH_AUDIT_EXPORT_FORMAT.JSONL)
    .toLowerCase()
    .trim();
  const exported = await exportAuthAuditLog(env, siteId, {
    formatPreference: format,
    days: Number(searchParams.get('days')) || 7,
    provider: String(searchParams.get('provider') || '').trim(),
    action: String(searchParams.get('action') || '').trim(),
    errorsOnly: String(searchParams.get('errorsOnly') || '').trim(),
  });

  if (format === AUTH_AUDIT_EXPORT_FORMAT.JSON) {
    return new Response(
      JSON.stringify({
        siteId,
        count: exported.count,
        exportedAt: exported.exportedAt,
        logs: exported.logs,
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Content-Disposition': `attachment; filename="${siteId}-auth-events.json"`,
        },
      }
    );
  }

  if (format === 'cef') {
    return new Response(exported.cef, {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': `attachment; filename="${siteId}-auth-events.cef"`,
      },
    });
  }

  return new Response(exported.jsonl, {
    status: 200,
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Content-Disposition': `attachment; filename="${siteId}-auth-events.jsonl"`,
    },
  });
}

async function _getTenantConfigHistory(env, siteId, searchParams = new URLSearchParams()) {
  const exists = await _tenantExists(env, siteId);
  if (!exists) {
    return _json({ error: `Tenant '${siteId}' not found` }, 404);
  }

  const limit = Math.max(1, Math.min(Number(searchParams.get('limit')) || 20, 100));
  const scope = String(searchParams.get('scope') || '').trim();
  let revisions = await listConfigRevisions(env, siteId, {
    limit: scope ? Math.min(limit * 3, 100) : limit,
  });

  if (scope) {
    revisions = revisions
      .filter((entry) => entry?.scope === scope || entry?.category === scope)
      .slice(0, limit);
  }

  const sanitizedRevisions = revisions.map((entry) => sanitizeConfigRevisionForDisplay(entry));

  return _json({
    siteId,
    count: sanitizedRevisions.length,
    revisions: sanitizedRevisions,
  });
}

async function _rollbackTenantConfigRevision(request, env, siteId, revisionId) {
  const exists = await _tenantExists(env, siteId);
  if (!exists) {
    return _json({ error: `Tenant '${siteId}' not found` }, 404);
  }

  let body = {};
  try {
    body = (await request.json()) || {};
  } catch {
    body = {};
  }

  const restoreMode = body?.restoreMode === 'after' ? 'after' : 'before';

  try {
    const result = await restoreConfigRevision(env, siteId, revisionId, {
      restoreMode,
      audit: _buildAuditContext(request, {
        source: 'tenant-api',
        reason: `tenant_config_rollback:${revisionId}`,
        category: 'rollback',
      }),
    });

    return _json({
      success: true,
      siteId,
      restoreMode,
      restoredFromRevisionId: revisionId,
      restoredRevision: sanitizeConfigRevisionForDisplay(result.revision),
      validation: result.validation,
      message: `Tenant '${siteId}' restored to the ${restoreMode} snapshot for revision '${revisionId}'`,
    });
  } catch (error) {
    const message = String(error?.message || 'Failed to restore config revision');
    const status = /not found/i.test(message) ? 404 : 400;
    return _json({ error: message }, status);
  }
}

async function _storeTenantCredentials(request, env, siteId) {
  let body;
  try {
    body = await request.json();
  } catch {
    return _json({ error: 'Invalid JSON body' }, 400);
  }
  const { source, credentials } = body;

  if (!source || !credentials) {
    return _json({ error: 'source and credentials are required' }, 400);
  }

  const validSources = ['gsc', 'bing', 'pagespeed', 'shopify'];
  if (!validSources.includes(source)) {
    return _json({ error: `Invalid source. Must be one of: ${validSources.join(', ')}` }, 400);
  }

  // Store credentials in tenant-scoped KV
  const tenant = await resolveTenantContextForSite(env, siteId);
  await tenant.kvPut(
    `credentials:${source}`,
    JSON.stringify(credentials),
    { expirationTtl: TTL.COUPON_USAGE } // 1 year
  );

  return _json({
    success: true,
    siteId,
    source,
    message: `Credentials for '${source}' stored for tenant '${siteId}'`,
  });
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function _requirePlatformAdmin(request, env) {
  if (isServiceBindingOrAdmin(request, env)) {
    return null;
  }
  return _json({ error: 'Unauthorized — admin access required' }, 403);
}

function _listInstanceOwnerEmails(env = {}, tenant = null) {
  const owners = new Set();
  const pushEmails = (value) => {
    if (typeof value !== 'string') {
      return;
    }
    value
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter((item) => item.includes('@'))
      .forEach((item) => owners.add(item));
  };

  pushEmails(env.WEBMASTER_EMAIL);
  pushEmails(env.WEBMASTER_EMAILS);
  pushEmails(tenant?.config?.site?.ownerEmail);
  pushEmails(tenant?.config?.notifications?.channels?.email?.recipient);

  return [...owners];
}

function _hasFallbackOwnerAccess(actorEmail, env = {}, tenant = null, ownerEmails = []) {
  if (!actorEmail) {
    return false;
  }

  if (ownerEmails.includes(actorEmail)) {
    return true;
  }

  const deployMode = tenant?.deployMode || getDeployMode(env);
  if (deployMode === 'dedicated' && ownerEmails.length === 0) {
    return true;
  }

  const localPart = actorEmail.split('@')[0];
  return localPart === 'admin' && ownerEmails.length === 0;
}

async function _resolveTenantPermissionContext(request, env, siteId) {
  if (isServiceBindingOrAdmin(request, env)) {
    return {
      allowed: true,
      actor:
        request?.headers?.get('X-Actor-Email') ||
        request?.headers?.get('X-Admin-Actor') ||
        'platform-admin',
      roleId: 'platform_admin',
      roleIds: ['platform_admin'],
      isPlatformAdmin: true,
      permissions: new Set(['*']),
      tenant: siteId ? await resolveTenantContextForSite(env, siteId).catch(() => null) : null,
    };
  }

  const sessionUser = await getSessionUser(request, env).catch(() => null);
  const actorEmail = String(sessionUser?.email || '')
    .trim()
    .toLowerCase();

  if (!actorEmail) {
    return {
      allowed: false,
      status: 401,
      actor: 'anonymous',
      error: 'Unauthorized — authenticated session required',
    };
  }

  const tenant = siteId ? await resolveTenantContextForSite(env, siteId).catch(() => null) : null;
  const ownerEmails = _listInstanceOwnerEmails(env, tenant);
  const authIdentity = resolveAuthIdentity(tenant?.config?.authIdentity || {});
  const ownerRole = authIdentity.roleDefinitions.find((role) => role.id === 'tenant_owner');
  const sessionRoleIds = Array.isArray(sessionUser?.roleIds)
    ? sessionUser.roleIds
        .map((value) =>
          String(value || '')
            .trim()
            .toLowerCase()
        )
        .filter(Boolean)
    : [];

  if (sessionRoleIds.length > 0) {
    const roleMap = new Map(authIdentity.roleDefinitions.map((role) => [role.id, role]));
    const resolvedRoleIds = [];
    const permissions = new Set();

    for (const roleId of sessionRoleIds) {
      const role = roleMap.get(roleId);
      if (!role) {
        continue;
      }
      resolvedRoleIds.push(role.id);
      for (const permission of role.permissions || []) {
        permissions.add(permission);
      }
    }

    if (resolvedRoleIds.length > 0 && permissions.size > 0) {
      return {
        allowed: true,
        actor: actorEmail,
        roleId: resolvedRoleIds[0],
        roleIds: resolvedRoleIds,
        isPlatformAdmin: false,
        permissions,
        tenant,
      };
    }
  }

  if (_hasFallbackOwnerAccess(actorEmail, env, tenant, ownerEmails)) {
    const ownerRoleId = ownerRole?.id || 'tenant_owner';
    return {
      allowed: true,
      actor: actorEmail,
      roleId: ownerRoleId,
      roleIds: [ownerRoleId],
      isPlatformAdmin: false,
      permissions: new Set(ownerRole?.permissions || []),
      tenant,
    };
  }

  return {
    allowed: false,
    status: 403,
    actor: actorEmail,
    error: 'Forbidden — instance owner or admin access required',
    tenant,
  };
}

async function _requireTenantPermission(request, env, siteId, requiredPermissions = []) {
  const access = await _resolveTenantPermissionContext(request, env, siteId);
  if (!access.allowed) {
    await _emitTenantPermissionDeniedAuditEvent(env, siteId, {
      actor: access.actor,
      reason: access.error,
      requiredPermissions,
      statusCode: access.status || 403,
      roleId: access.roleId || 'unauthenticated',
    });

    return _json(
      {
        error: access.error,
        actor: access.actor,
        requiredPermissions,
      },
      access.status || 403
    );
  }

  const permissionAllowed =
    access.isPlatformAdmin ||
    assertPermission({
      requiredPermissions,
      roleIds: access.roleIds || (access.roleId ? [access.roleId] : []),
      authIdentity: access.tenant?.config?.authIdentity || {},
      grantedPermissions: access.permissions,
    });

  if (permissionAllowed) {
    request._tenantAccess = access;
    return null;
  }

  await _emitTenantPermissionDeniedAuditEvent(env, siteId, {
    actor: access.actor,
    reason: 'missing_permission',
    requiredPermissions,
    statusCode: 403,
    roleId: access.roleId || 'unknown',
  });

  return _json(
    {
      error: 'Forbidden — additional tenant permission required',
      actor: access.actor,
      roleId: access.roleId,
      requiredPermissions,
    },
    403
  );
}

async function _emitTenantPermissionDeniedAuditEvent(env, siteId, details = {}) {
  if (!siteId || !env?.KV_ANALYTICS) {
    return;
  }

  try {
    const auditLogger = new OAuthAuditLogger(env, siteId);
    await auditLogger.log({
      action: AUTH_EVENT_ACTION.PERMISSION_DENIED,
      provider: 'tenant-api',
      userId: details.actor || 'unknown',
      statusCode: details.statusCode || 403,
      errorMessage: String(details.reason || 'permission_denied'),
      details: {
        requiredPermissions: Array.isArray(details.requiredPermissions)
          ? details.requiredPermissions
          : [],
        roleId: details.roleId || 'unknown',
      },
      metadata: {
        subsystem: 'tenant-api',
      },
    });
  } catch {
    // Permission audit should not block request handling.
  }
}

async function _enforceTenantMutationQuota(env, siteId, scope, weight = 1) {
  const quota = await consumeGlobalTenantRateLimit(env, {
    siteId,
    scope,
    weight: Number.isFinite(Number(weight)) ? Math.max(1, Math.floor(Number(weight))) : 1,
    limit: Number.isFinite(Number(env?.TENANT_MUTATION_RATE_LIMIT))
      ? Math.max(1, Math.floor(Number(env.TENANT_MUTATION_RATE_LIMIT)))
      : 180,
    windowSeconds: Number.isFinite(Number(env?.TENANT_MUTATION_RATE_WINDOW_SECONDS))
      ? Math.max(1, Math.floor(Number(env.TENANT_MUTATION_RATE_WINDOW_SECONDS)))
      : 60,
  });

  if (quota.allowed) {
    return null;
  }

  return _json(
    {
      error: 'Tenant mutation rate limit exceeded',
      siteId,
      rateLimit: {
        limit: quota.limit,
        remaining: quota.remaining,
        resetAtMs: quota.resetAtMs,
        retryAfterSeconds: quota.retryAfterSeconds,
        source: quota.source,
      },
    },
    429
  );
}

async function _tenantExists(env, siteId) {
  if (getDeployMode(env) !== 'saas') {
    return true;
  }

  const kv = env.KV_CONFIG || env.KV_ANALYTICS;
  const existing = await kv.get(`tenant-registry:${siteId}`);
  return Boolean(existing);
}

async function _getTenantRegistryEntry(env, siteId) {
  const kv = env.KV_CONFIG || env.KV_ANALYTICS;
  const raw = await kv.get(`tenant-registry:${siteId}`);
  if (!raw) {
    return null;
  }

  try {
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
}

function _buildTenantSiteSeed(siteId, registry = null, tenant = null) {
  const domain = registry?.domain || tenant?.config?.site?.domain || tenant?.domain || siteId;
  return {
    id: siteId,
    domain,
    siteUrl:
      tenant?.config?.site?.siteUrl || registry?.siteUrl || (domain ? `sc-domain:${domain}` : ''),
    name: registry?.name || tenant?.config?.site?.name || tenant?.displayName || domain || siteId,
  };
}

function _buildAuditContext(request, defaults = {}) {
  return {
    actor:
      request?.headers?.get('X-Actor-Email') ||
      request?.headers?.get('X-Admin-Actor') ||
      defaults.actor ||
      'tenant-admin-api',
    source: defaults.source || 'tenant-api',
    reason: defaults.reason || '',
    requestId: request?.headers?.get('X-Request-Id') || request?.headers?.get('CF-Ray') || '',
    scope: defaults.scope || 'tenant-config',
    category: defaults.category || 'tenant-admin',
  };
}

function _json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
