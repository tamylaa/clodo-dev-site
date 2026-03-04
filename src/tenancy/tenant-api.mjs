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
 *   POST   /api/tenants/:id/credentials → Store tenant credentials
 */

import {
  registerTenant,
  unregisterTenant,
  listAllTenants,
  resolveTenantContextForSite,
  getDeployMode,
} from './tenant-context.mjs';
import { loadConfig, saveConfig } from '../config/config-loader.mjs';
import { createAIMeter } from './ai-meter.mjs';
import { TTL } from '../config/ttl.mjs';

/**
 * Handle tenant management API routes.
 * @param {Request} request
 * @param {Object} env
 * @returns {Promise<Response>}
 */
export async function handleTenantRoutes(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  try {
    // POST /api/tenants — Register new tenant
    if (method === 'POST' && path === '/api/tenants') {
      return await _registerTenant(request, env);
    }

    // GET /api/tenants — List all tenants
    if (method === 'GET' && path === '/api/tenants') {
      return await _listTenants(env);
    }

    // GET /api/tenants/:id
    const tenantMatch = path.match(/^\/api\/tenants\/([^/]+)$/);
    if (tenantMatch && method === 'GET') {
      return await _getTenant(env, tenantMatch[1]);
    }

    // PUT /api/tenants/:id — Update tenant config
    if (tenantMatch && method === 'PUT') {
      return await _updateTenant(request, env, tenantMatch[1]);
    }

    // DELETE /api/tenants/:id — Deactivate tenant
    if (tenantMatch && method === 'DELETE') {
      return await _deleteTenant(env, tenantMatch[1]);
    }

    // GET /api/tenants/:id/usage — AI usage stats
    const usageMatch = path.match(/^\/api\/tenants\/([^/]+)\/usage$/);
    if (usageMatch && method === 'GET') {
      return await _getTenantUsage(env, usageMatch[1]);
    }

    // POST /api/tenants/:id/credentials — Store encrypted credentials
    const credsMatch = path.match(/^\/api\/tenants\/([^/]+)\/credentials$/);
    if (credsMatch && method === 'POST') {
      return await _storeTenantCredentials(request, env, credsMatch[1]);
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
  try { body = await request.json(); } catch { return _json({ error: 'Invalid JSON body' }, 400); }
  const { siteId, hostname, domain, siteUrl, name, tier } = body;

  if (!siteId || !domain) {
    return _json({ error: 'siteId and domain are required' }, 400);
  }

  // Check if tenant already exists
  const kv = env.KV_CONFIG || env.KV_ANALYTICS;
  const existing = await kv.get(`tenant-registry:${siteId}`);
  if (existing) {
    return _json({ error: `Tenant '${siteId}' already exists` }, 409);
  }

  // Register tenant
  await registerTenant(env, siteId, { hostname, domain, name, tier });

  // Save initial customer config
  const initialConfig = {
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
  await saveConfig(env, siteId, initialConfig);

  return _json({
    success: true,
    tenant: { siteId, hostname, domain, name, tier: tier || 'growth' },
    message: `Tenant '${siteId}' registered successfully`,
  }, 201);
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
    try { registry = JSON.parse(registryRaw); } catch { registry = { siteId, raw: registryRaw }; }
  }

  return _json({
    registry,
    config: config || {},
    siteId,
  });
}

async function _updateTenant(request, env, siteId) {
  let body;
  try { body = await request.json(); } catch { return _json({ error: 'Invalid JSON body' }, 400); }

  // Validate siteId exists
  const kv = env.KV_CONFIG || env.KV_ANALYTICS;
  const existing = await kv.get(`tenant-registry:${siteId}`);
  if (!existing && getDeployMode(env) === 'saas') {
    return _json({ error: `Tenant '${siteId}' not found` }, 404);
  }

  // Save updated config (merges with existing)
  const validation = await saveConfig(env, siteId, body, { merge: true });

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

async function _getTenantUsage(env, siteId) {
  const tenant = await resolveTenantContextForSite(env, siteId);
  const meter = createAIMeter(tenant);
  const summary = await meter.getSummary();

  return _json({
    siteId,
    usage: summary,
  });
}

async function _storeTenantCredentials(request, env, siteId) {
  let body;
  try { body = await request.json(); } catch { return _json({ error: 'Invalid JSON body' }, 400); }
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

function _json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
