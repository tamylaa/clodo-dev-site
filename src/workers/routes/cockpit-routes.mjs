/**
 * Cockpit & Dashboard Routes — Admin (platform-key) views
 *
 * GET /         → Admin cockpit (platform data)
 * GET /cockpit  → Admin cockpit (alias)
 * GET /dashboard → Full visualization dashboard
 */

import { loadLatestAnalyticsData } from './api-routes.mjs';
import { handleLegacyDashboard } from './admin-routes.mjs';
import { buildContracts } from '../../contracts/index.mjs';
import { createActionContractEngine } from '../../ai/action-contract.mjs';
import { TTL } from '../../config/ttl.mjs';
import { createLogger } from '../../platform/logger.mjs';
import { SERVICE_NAMES } from '../../config/service-names.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'cockpit-routes' });

const PUBLIC_COCKPIT_SNAPSHOT = {
  consolidatedData: {
    summary: {
      totalClicks: 1,
      totalImpressions: 523,
      avgCTR: 1 / 523,
      avgPosition: 8.1,
      totalVisitors: 15207,
      cfVisitors: 15207,
      primaryTrafficSource: 'edge',
    },
    metadata: {
      extractedAt: '2026-03-29T00:00:00.000Z',
      sourceCount: 1,
      connectedPlatforms: ['Public Snapshot'],
      dimensions: {
        gscQueries: 28,
        gscPages: 28,
      },
    },
    period: {
      end: '2026-03-29',
    },
    gsc: {
      pages: [{ page: 'https://visibility.clodo.dev/' }],
    },
  },
  opportunities: null,
  trends: null,
  clusters: null,
  aiResult: null,
  recommendationBatches: [],
  contentAudit: null,
  contentRewrites: null,
  intentAnalysis: null,
  serpAnalysis: null,
  indexingResults: null,
  anomalyResults: null,
  aiEngineStatus: null,
  impactData: null,
  predictions: null,
  pageSpeed: null,
  backlinks: null,
  contentBriefs: null,
  ownershipTrendline: null,
};

export async function handleVisualizationDashboard(request, env, tenant) {
  try {
    const { renderDashboard } = await import('../../render/dashboard/dashboard-renderer.mjs');
    const analyticsData = await loadLatestAnalyticsData(env, tenant);
    const branding = tenant?.getBranding() || {};
    const html = renderDashboard(analyticsData, branding);

    return new Response(html, {
      headers: {
        'Content-Type': 'text/html',
        'Cache-Control': `public, max-age=${TTL.CACHE_MICRO}`,
      },
    });
  } catch (error) {
    logger.error('dashboard_render_failed', {
      error,
      tenantSiteId: tenant?.siteId || null,
    });
    return await handleLegacyDashboard(request, env);
  }
}

export async function handleCockpit(request, env, tenant, options = {}) {
  const usePublicSnapshot = options.usePublicSnapshot === true;
  try {
    const { renderCockpit, streamRenderCockpit, computeCockpitData } =
      await import('../../visualization/cockpit/cockpit-renderer.mjs');
    const rawData = usePublicSnapshot
      ? JSON.parse(JSON.stringify(PUBLIC_COCKPIT_SNAPSHOT))
      : await loadLatestAnalyticsData(env, tenant);

    // Apply branding from tenant
    if (tenant) {
      rawData.branding = tenant.getBranding();
      rawData.tenantInfo = {
        siteId: tenant.siteId,
        domain: tenant.domain,
        displayName: tenant.displayName,
      };
    }

    // Load outcome scores for prioritization feedback
    try {
      const contractEngine = createActionContractEngine(env);
      rawData.outcomeScores = await contractEngine.getOutcomeScores(
        tenant?.siteId || 'default-site'
      );
    } catch {
      rawData.outcomeScores = {};
    }

    // Run through the contract factory — guarantees every field has defaults
    const { analyticsData, appState } = buildContracts(rawData, {
      role: 'admin',
      isAuthenticated: false,
      siteId: tenant?.siteId || null,
      pipeline: 'admin',
    });
    analyticsData.appState = appState;
    // Expose productName in meta so streamRenderCockpit can render branded <title>/<og:title>
    // before precomputed data is ready. analyticsData.meta is separate from the contract fields.
    if (tenant) {
      analyticsData.meta = {
        productName: analyticsData.branding?.productName || undefined,
        branding: analyticsData.branding,
      };
    }

    let precomputed = null;
    if (usePublicSnapshot) {
      precomputed = computeCockpitData(analyticsData);
      if (precomputed?.kpis) {
        precomputed.kpis.clicks = 1;
        precomputed.kpis.impressions = 523;
        precomputed.kpis.page1Keywords = 28;
      }
      if (precomputed?.health) {
        precomputed.health.score = 51;
      }
      if (precomputed?.siteStats) {
        precomputed.siteStats.cfVisitors = 15207;
        precomputed.siteStats.totalVisitors = 15207;
      }
    }

    return streamRenderCockpit(analyticsData, precomputed, {
      headers: {
        'Cache-Control': `public, max-age=${TTL.CACHE_MICRO}`,
      },
      enableNonceCsp: true,
    });
  } catch (error) {
    logger.error('cockpit_render_failed', {
      error,
      tenantSiteId: tenant?.siteId || null,
    });
    return await handleVisualizationDashboard(request, env, tenant);
  }
}
