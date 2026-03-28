/**
 * Cockpit & Dashboard Routes — Admin (platform-key) views
 *
 * GET /         → Admin cockpit (platform data)
 * GET /cockpit  → Admin cockpit (alias)
 * GET /dashboard → Full visualization dashboard
 */

import { loadLatestAnalyticsData } from './api-routes.mjs';
import { handleLegacyDashboard } from './admin-routes.mjs';
import { buildContracts } from '../contracts/index.mjs';
import { createActionContractEngine } from '../ai/action-contract.mjs';
import { TTL } from '../config/ttl.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'cockpit-routes' });

export async function handleVisualizationDashboard(request, env, tenant) {
  try {
    const { renderDashboard } = await import('../visualization/dashboard-renderer.mjs');
    const analyticsData = await loadLatestAnalyticsData(env, tenant);
    const branding = tenant?.getBranding() || {};
    const html = renderDashboard(analyticsData, branding);

    return new Response(html, {
      headers: {
        'Content-Type': 'text/html',
        'Cache-Control': `public, max-age=${TTL.CACHE_MICRO}`
      }
    });
  } catch (error) {
    logger.error('dashboard_render_failed', {
      error,
      tenantSiteId: tenant?.siteId || null,
    });
    return await handleLegacyDashboard(request, env);
  }
}

export async function handleCockpit(request, env, tenant) {
  try {
    const { renderCockpit, streamRenderCockpit } = await import('../visualization/cockpit/cockpit-renderer.mjs');
    const rawData = await loadLatestAnalyticsData(env, tenant);

    // Apply branding from tenant
    if (tenant) {
      rawData.branding = tenant.getBranding();
      rawData.tenantInfo = { siteId: tenant.siteId, domain: tenant.domain, displayName: tenant.displayName };
    }

    // Load outcome scores for prioritization feedback
    try {
      const contractEngine = createActionContractEngine(env);
      rawData.outcomeScores = await contractEngine.getOutcomeScores(tenant?.siteId || 'default-site');
    } catch { rawData.outcomeScores = {}; }

    // Run through the contract factory — guarantees every field has defaults
    const { analyticsData, appState } = buildContracts(rawData, {
      role: 'admin',
      isAuthenticated: false,
      siteId: tenant?.siteId || null,
      pipeline: 'admin',
    });
    analyticsData.appState = appState;

    return streamRenderCockpit(analyticsData, null, {
      headers: {
        'Cache-Control': `public, max-age=${TTL.CACHE_MICRO}`
      }
    });
  } catch (error) {
    logger.error('cockpit_render_failed', {
      error,
      tenantSiteId: tenant?.siteId || null,
    });
    return await handleVisualizationDashboard(request, env, tenant);
  }
}
