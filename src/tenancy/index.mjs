/**
 * Tenancy Module — Public API
 *
 * Re-exports all tenancy primitives for convenient importing.
 */

export {
  TenantContext,
  resolveTenantContext,
  resolveTenantContextForSite,
  listAllTenants,
  registerTenant,
  unregisterTenant,
  getDeployMode,
} from './tenant-context.mjs';

export {
  AIMeter,
  createAIMeter,
} from './ai-meter.mjs';

export {
  handleTenantRoutes,
} from './tenant-api.mjs';
