/**
 * Cockpit & Dashboard Routes — Admin (platform-key) views
 *
 * GET /         → Admin cockpit (platform data)
 * GET /cockpit  → Admin cockpit (alias)
 * GET /dashboard → Full visualization dashboard
 */

import { loadLatestAnalyticsData } from './api-routes.mjs';
import { handleLegacyDashboard } from './admin-routes.mjs';

export async function handleVisualizationDashboard(request, env, tenant) {
  try {
    const { renderDashboard } = await import('../visualization/dashboard-renderer.mjs');
    const analyticsData = await loadLatestAnalyticsData(env, tenant);
    const branding = tenant?.getBranding() || {};
    const html = renderDashboard(analyticsData, branding);

    return new Response(html, {
      headers: {
        'Content-Type': 'text/html',
        'Cache-Control': 'public, max-age=60'
      }
    });
  } catch (error) {
    console.error('[Dashboard] Render failed:', error);
    return await handleLegacyDashboard(request, env);
  }
}

export async function handleCockpit(request, env, tenant) {
  try {
    const { renderCockpit } = await import('../visualization/cockpit/cockpit-renderer.mjs');
    const analyticsData = await loadLatestAnalyticsData(env, tenant);
    if (tenant) {
      analyticsData.branding = tenant.getBranding();
      analyticsData.tenantInfo = { siteId: tenant.siteId, domain: tenant.domain, displayName: tenant.displayName };
    }
    const html = renderCockpit(analyticsData);

    return new Response(html, {
      headers: {
        'Content-Type': 'text/html',
        'Cache-Control': 'public, max-age=60'
      }
    });
  } catch (error) {
    console.error('[Cockpit] Render failed:', error);
    return await handleVisualizationDashboard(request, env, tenant);
  }
}
