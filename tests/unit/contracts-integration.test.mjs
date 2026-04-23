/**
 * Contract Integration Tests
 *
 * Validates the contract layer works correctly across pipeline boundaries:
 *   1. Field alignment — contract output matches renderer expectations
 *   2. Pipeline compatibility — loadLatestAnalyticsData output → createAnalyticsData
 *   3. Admin + User pipeline scenarios — realistic end-to-end data flow
 *   4. Edge cases — empty, partial, malformed data
 *   5. Section derivation — correct visibility for every scenario
 */
import { describe, it, expect } from 'vitest';

import {
  defaultAnalyticsData,
  defaultConsolidatedData,
  defaultSummary,
  defaultMetadata,
  defaultAIEngineStatus,
  defaultBranding,
  defaultTenantInfo,
  defaultInjections,
} from '../../src/contracts/analytics-data.mjs';

import {
  defaultAppState,
  defaultDataSources,
  defaultEnrichment,
  defaultSections,
} from '../../src/contracts/app-state.mjs';

import {
  createAnalyticsData,
  createAppState,
  buildContracts,
} from '../../src/contracts/factory.mjs';


// ═══════════════════════════════════════════════════════════════════
// 1. FIELD ALIGNMENT — Contract matches renderer destructuring
// ═══════════════════════════════════════════════════════════════════

describe('Field alignment — renderer compatibility', () => {
  /**
   * computeCockpitData() destructures these exact fields (cockpit-renderer.mjs L54-76).
   * If a field is missing from the contract, the renderer would get `undefined`
   * and potentially crash on property access.
   */
  const RENDERER_FIELDS = [
    'consolidatedData',
    'opportunities',
    'trends',
    'clusters',
    'aiResult',
    'recommendationBatches',
    'contentAudit',
    'contentRewrites',
    'intentAnalysis',
    'serpAnalysis',
    'indexingResults',
    'anomalyResults',
    'aiEngineStatus',
    'impactData',
    'predictions',
    'pageSpeed',
    'backlinks',
    'contentBriefs',
    'backlinkTrends',
    'weeklyMissionState',
    // branding & tenantInfo are now destructured at the top level (fix: cockpit-renderer reads them
    // from analyticsData, not from consolidatedData.branding / consolidatedData.tenantInfo)
    'branding',
    'tenantInfo',
  ];

  it('defaultAnalyticsData contains every field the renderer destructures', () => {
    const data = defaultAnalyticsData();
    for (const field of RENDERER_FIELDS) {
      expect(data, `missing renderer field: ${field}`).toHaveProperty(field);
      expect(data[field], `${field} should not be undefined`).not.toBeUndefined();
    }
  });

  it('createAnalyticsData(empty) contains every renderer field', () => {
    const data = createAnalyticsData({});
    for (const field of RENDERER_FIELDS) {
      expect(data, `missing renderer field: ${field}`).toHaveProperty(field);
      expect(data[field], `${field} should not be undefined`).not.toBeUndefined();
    }
  });

  it('createAnalyticsData(null) contains every renderer field', () => {
    const data = createAnalyticsData(null);
    for (const field of RENDERER_FIELDS) {
      expect(data, `missing renderer field: ${field}`).toHaveProperty(field);
      expect(data[field], `${field} should not be undefined`).not.toBeUndefined();
    }
  });

  it('buildContracts() analyticsData contains every renderer field', () => {
    const { analyticsData } = buildContracts();
    for (const field of RENDERER_FIELDS) {
      expect(analyticsData, `missing renderer field: ${field}`).toHaveProperty(field);
      expect(analyticsData[field], `${field} should not be undefined`).not.toBeUndefined();
    }
  });

  it('contract includes UI-context fields not destructured by renderer', () => {
    const data = defaultAnalyticsData();
    // These fields are used by cockpit-html-refactored for banners, branding, etc.
    expect(data).toHaveProperty('branding');
    expect(data).toHaveProperty('tenantInfo');
    expect(data).toHaveProperty('authContext');
    expect(data).toHaveProperty('injections');
  });
});


// ═══════════════════════════════════════════════════════════════════
// 2. PIPELINE COMPATIBILITY — Raw loader output feeds factory
// ═══════════════════════════════════════════════════════════════════

describe('Pipeline compatibility — loadLatestAnalyticsData shape', () => {
  /**
   * Simulates the exact output shape of loadLatestAnalyticsData()
   * from api-routes.mjs (lines 741-830).
   */
  function simulateAdminLoaderOutput() {
    return {
      consolidatedData: {
        summary: {
          totalClicks: 1250,
          totalImpressions: 42000,
          avgCtr: 0.0298,
          avgPosition: 14.2,
          topPerformingPages: ['/blog/seo-guide', '/tools/analyzer'],
          lowPerformingPages: ['/about'],
          topQueries: ['seo tools', 'keyword research'],
          trafficTrend: 'increasing',
        },
        gsc: {
          queries: [{ query: 'seo tools', clicks: 50, impressions: 1200, ctr: 0.042, position: 8.3 }],
          pages: [{ page: '/blog/seo-guide', clicks: 200, impressions: 5000 }],
          dailyTotals: Array(28).fill({ date: '2024-01-01', clicks: 45, impressions: 1500 }),
        },
        metadata: { extractedAt: '2024-06-15T10:00:00Z', sourceCount: 2 },
        cachedAt: '2024-06-15T10:00:00Z',
      },
      opportunities: { stats: { totalPotentialClicks: 450 }, opportunities: [] },
      trends: { sparklines: { 'seo tools': [10, 12, 15] } },
      clusters: null,
      aiResult: {
        timestamp: '2024-06-15T10:00:00Z',
        recommendations: [
          { id: 'rec-1', title: 'Optimize title tags', priority: 'high', category: 'seo' },
        ],
      },
      recommendationBatches: [
        { id: 'batch-1', recommendations: [{ id: 'rec-1', title: 'Optimize title tags' }], status: 'active' },
      ],
      contentAudit: null,
      contentRewrites: null,
      intentAnalysis: { intents: [{ query: 'seo tools', intent: 'informational' }] },
      serpAnalysis: null,
      indexingResults: { summary: { indexed: 45, notIndexed: 3 } },
      anomalyResults: { anomalies: [{ type: 'traffic_drop', severity: 'medium' }] },
      aiEngineStatus: { enabled: true, available: true, connectionMethod: 'service-binding' },
      impactData: { measurements: [], checkIns: [] },
      predictions: null,
      pageSpeed: { summary: { avgPerformanceScore: 0.82 } },
      backlinks: { total: 150, domains: 32 },
      contentBriefs: null,
      // These are set dynamically later in the function
      backlinkTrends: [{ date: '2024-06-01', total: 140 }],
      weeklyMissionState: { completed: ['task-1'], completionRecords: [] },
    };
  }

  it('should accept admin loader output without data loss', () => {
    const loaderOutput = simulateAdminLoaderOutput();
    const data = createAnalyticsData(loaderOutput);

    // Core data preserved
    expect(data.consolidatedData.summary.totalClicks).toBe(1250);
    expect(data.consolidatedData.summary.totalImpressions).toBe(42000);
    expect(data.consolidatedData.summary.trafficTrend).toBe('increasing');
    expect(data.consolidatedData.metadata.extractedAt).toBe('2024-06-15T10:00:00Z');
    expect(data.consolidatedData.metadata.sourceCount).toBe(2);

    // Analysis modules preserved
    expect(data.opportunities.stats.totalPotentialClicks).toBe(450);
    expect(data.trends.sparklines['seo tools']).toEqual([10, 12, 15]);
    expect(data.clusters).toBeNull();

    // AI layer preserved
    expect(data.aiResult.recommendations).toHaveLength(1);
    expect(data.recommendationBatches).toHaveLength(1);
    expect(data.aiEngineStatus.available).toBe(true);

    // Technical modules preserved
    expect(data.pageSpeed.summary.avgPerformanceScore).toBe(0.82);
    expect(data.backlinks.total).toBe(150);
    expect(data.backlinkTrends).toHaveLength(1);

    // User state preserved
    expect(data.weeklyMissionState.completed).toEqual(['task-1']);
    expect(data.impactData.measurements).toEqual([]);
  });

  it('should fill defaults for fields missing from loader output', () => {
    // Simulate a minimal loader output (only consolidatedData populated)
    const minimal = {
      consolidatedData: { summary: { totalClicks: 10 } },
    };
    const data = createAnalyticsData(minimal);

    expect(data.consolidatedData.summary.totalClicks).toBe(10);
    expect(data.consolidatedData.summary.totalImpressions).toBe(0);
    expect(data.consolidatedData.summary.trafficTrend).toBe('stable');
    expect(data.consolidatedData.metadata.sourceCount).toBe(0);
    expect(data.opportunities).toBeNull();
    expect(data.trends).toBeNull();
    expect(data.aiResult).toBeNull();
    expect(data.recommendationBatches).toEqual([]);
    expect(data.branding.productName).toBe('Visibility Engine');
    expect(data.injections.afterHeader).toBe('');
  });

  it('should handle loader output where backlinkTrends/weeklyMission are dynamically set', () => {
    // Simulate the case where the loader doesn't set these in the initial object
    const loaderOutput = {
      consolidatedData: {},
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
      // NOT set: backlinkTrends, weeklyMissionState
    };

    const data = createAnalyticsData(loaderOutput);
    expect(data.backlinkTrends).toBeNull();
    expect(data.weeklyMissionState).toBeNull();
    // Still has all renderer fields
    expect(data).toHaveProperty('backlinkTrends');
    expect(data).toHaveProperty('weeklyMissionState');
  });
});


// ═══════════════════════════════════════════════════════════════════
// 3. USER PIPELINE SCENARIO
// ═══════════════════════════════════════════════════════════════════

describe('User pipeline — OAuth + GSC fetch scenario', () => {
  /**
   * Simulates the analyticsData object built in user-cockpit.mjs
   * (lines 538-580) before it's passed to buildContracts().
   */
  function simulateUserPipelineInput() {
    return {
      consolidatedData: {
        summary: { totalClicks: 312, totalImpressions: 7501 },
        gsc: {
          queries: [
            { query: 'seo audit', clicks: 45, impressions: 800, ctr: 0.056, position: 6.2 },
            { query: 'keyword tracker', clicks: 30, impressions: 600, ctr: 0.05, position: 9.1 },
          ],
          pages: [{ page: '/tools', clicks: 100, impressions: 2000 }],
          dailyTotals: Array(28).fill({ date: '2024-01-01', clicks: 11, impressions: 268 }),
        },
        metadata: { extractedAt: '2024-06-20T08:00:00Z' },
      },
      opportunities: null,  // Enrichment not run in user pipeline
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
      aiEngineStatus: { available: false, enabled: false },
      impactData: null,
      predictions: null,
      pageSpeed: null,
      backlinks: null,
      backlinkTrends: null,
      contentBriefs: null,
      weeklyMissionState: null,
      branding: { productName: 'example.com — Visibility Engine' },
      tenantInfo: { siteId: 'user-oauth', domain: 'example.com', displayName: 'example.com' },
      authContext: { isAuthenticated: true, logoutUrl: '/my/logout' },
      injections: { afterHeader: '<div class="setup-banner">Welcome!</div>', beforeBody: '' },
    };
  }

  it('should produce full contract output from user pipeline input', () => {
    const raw = simulateUserPipelineInput();
    const { analyticsData, appState } = buildContracts(raw, {
      role: 'user',
      isAuthenticated: true,
      email: 'user@example.com',
      siteId: 'user-oauth',
      pipeline: 'user-oauth',
    });

    // ── Data integrity ─────────────────────────────────────────────
    expect(analyticsData.consolidatedData.summary.totalClicks).toBe(312);
    expect(analyticsData.consolidatedData.summary.totalImpressions).toBe(7501);
    expect(analyticsData.consolidatedData.gsc.queries).toHaveLength(2);
    expect(analyticsData.branding.productName).toBe('example.com — Visibility Engine');
    expect(analyticsData.authContext.isAuthenticated).toBe(true);
    expect(analyticsData.injections.afterHeader).toContain('setup-banner');

    // ── AppState derivation ────────────────────────────────────────
    expect(appState.userRole).toBe('user');
    expect(appState.isAuthenticated).toBe(true);
    expect(appState.userEmail).toBe('user@example.com');
    expect(appState.pipeline).toBe('user-oauth');
    expect(appState.dataSources.gsc).toBe(true);
    expect(appState.dataSources.ai).toBe(false);

    // ── Section visibility (user pipeline: GSC connected, no enrichments) ──
    expect(appState.sections.pulseKPIs).toBe('render');
    expect(appState.sections.pulseHealthScore).toBe('render');
    expect(appState.sections.pulseTrafficTrend).toBe('render');
    expect(appState.sections.pulseWeeklyMission).toBe('render');

    // Enrichment-dependent sections should be 'empty' (GSC connected but no enrichment)
    expect(appState.sections.exploreIndexing).toBe('empty');
    expect(appState.sections.exploreCompetitorLeaderboard).toBe('empty');
    expect(appState.sections.exploreIntentDistribution).toBe('empty');
    expect(appState.sections.exploreKeywordOpportunityMap).toBe('empty');
    expect(appState.sections.pulseAlertBanner).toBe('empty');
  });

  it('should keep users as first-visit without weekly mission state, even with search signals', () => {
    const raw = simulateUserPipelineInput();
    const { appState } = buildContracts(raw, { role: 'user', isAuthenticated: true });
    expect(appState.isFirstVisit).toBe(true);
    expect(appState.isReturning).toBe(false);
  });

  it('should detect returning user with weekly mission completions', () => {
    const raw = simulateUserPipelineInput();
    raw.weeklyMissionState = {
      completed: ['task-check-impressions'],
      completionRecords: [{ taskId: 'task-check-impressions', completedAt: '2024-06-18T12:00:00Z' }],
    };
    const { appState } = buildContracts(raw, { role: 'user', isAuthenticated: true });
    expect(appState.isFirstVisit).toBe(false);
    expect(appState.isReturning).toBe(true);
  });
});


// ═══════════════════════════════════════════════════════════════════
// 4. ADMIN PIPELINE SCENARIO
// ═══════════════════════════════════════════════════════════════════

describe('Admin pipeline — full cron scenario', () => {
  it('should produce correct admin state with full enrichment data', () => {
    const raw = {
      consolidatedData: {
        summary: { totalClicks: 5200, totalImpressions: 180000, avgCtr: 0.029, avgPosition: 12.5 },
        gsc: {
          queries: Array(50).fill({ query: 'test', clicks: 10, impressions: 100, position: 12 }),
          pages: Array(20).fill({ page: '/page', clicks: 50, impressions: 1000 }),
          dailyTotals: Array(28).fill({ date: '2024-01-01', clicks: 186, impressions: 6429 }),
          querySparklines: { 'test': [10, 12, 15] },
        },
        bing: { queries: [{ query: 'test' }] },
        cloudflare: { visitors: 12000 },
        metadata: { extractedAt: '2024-06-20T10:00:00Z', sourceCount: 3 },
      },
      opportunities: { stats: { totalPotentialClicks: 800 }, opportunities: [] },
      trends: { sparklines: {} },
      clusters: { clusters: [{ id: 'c1', keywords: ['seo', 'audit'] }] },
      intentAnalysis: { intents: [{ query: 'seo', intent: 'informational' }] },
      serpAnalysis: { competitors: [{ domain: 'competitor.com' }] },
      indexingResults: { summary: { indexed: 100 } },
      anomalyResults: { anomalies: [{ type: 'drop', severity: 'high' }] },
      predictions: { forecasts: [] },
      aiResult: {
        timestamp: '2024-06-20T10:05:00Z',
        recommendations: [
          { id: 'r1', title: 'Fix meta descriptions', priority: 'high' },
          { id: 'r2', title: 'Add structured data', priority: 'medium' },
        ],
      },
      recommendationBatches: [{ id: 'b1', recommendations: [], status: 'active' }],
      aiEngineStatus: { enabled: true, available: true, connectionMethod: 'service-binding' },
      contentAudit: { pages: [{ url: '/blog', score: 65 }] },
      contentRewrites: { rewrites: [{ url: '/blog', suggested: 'improved title' }] },
      contentBriefs: { briefs: [{ topic: 'seo guide' }] },
      pageSpeed: { summary: { avgPerformanceScore: 0.78 } },
      backlinks: { total: 500, domains: 85 },
      backlinkTrends: [{ date: '2024-06-01', total: 480 }],
      impactData: { measurements: [{ id: 'imp-1', success: true }], checkIns: [] },
      weeklyMissionState: { completed: ['t1', 't2'], completionRecords: [] },
    };

    const { analyticsData, appState } = buildContracts(raw, {
      role: 'admin',
      isAuthenticated: true,
      email: 'admin@example.com',
      siteId: 'main',
    });

    // ── Admin role & sources ───────────────────────────────────────
    expect(appState.userRole).toBe('admin');
    expect(appState.pipeline).toBe('admin');
    expect(appState.dataSources.gsc).toBe(true);
    expect(appState.dataSources.bing).toBe(true);
    expect(appState.dataSources.cloudflare).toBe(true);
    expect(appState.dataSources.ai).toBe(true);
    expect(appState.dataSources.pageSpeed).toBe(true);
    expect(appState.dataSources.backlinks).toBe(true);
    expect(appState.dataSources.contentAudit).toBe(true);

    // ── All enrichments should be 'complete' ──────────────────────
    expect(appState.enrichment.opportunities).toBe('complete');
    expect(appState.enrichment.trends).toBe('complete');
    expect(appState.enrichment.clusters).toBe('complete');
    expect(appState.enrichment.intentAnalysis).toBe('complete');
    expect(appState.enrichment.serpAnalysis).toBe('complete');
    expect(appState.enrichment.indexing).toBe('complete');
    expect(appState.enrichment.anomalies).toBe('complete');
    expect(appState.enrichment.predictions).toBe('complete');
    expect(appState.enrichment.aiRecommendations).toBe('complete');
    expect(appState.enrichment.contentAudit).toBe('complete');
    expect(appState.enrichment.contentRewrites).toBe('complete');
    expect(appState.enrichment.contentBriefs).toBe('complete');
    expect(appState.enrichment.pageSpeed).toBe('complete');
    expect(appState.enrichment.backlinks).toBe('complete');

    // ── All sections should be 'render' ───────────────────────────
    expect(appState.sections.pulseKPIs).toBe('render');
    expect(appState.sections.pulseHealthScore).toBe('render');
    expect(appState.sections.pulseTrafficTrend).toBe('render');
    expect(appState.sections.pulseAlertBanner).toBe('render');
    expect(appState.sections.exploreKeywordTable).toBe('render');
    expect(appState.sections.exploreKeywordOpportunityMap).toBe('render');
    expect(appState.sections.exploreKeywordSparklines).toBe('render');
    expect(appState.sections.exploreIndexing).toBe('render');
    expect(appState.sections.exploreCompetitorLeaderboard).toBe('render');
    expect(appState.sections.exploreIntentDistribution).toBe('render');
    expect(appState.sections.exploreDomainAuthority).toBe('render');
    expect(appState.sections.aiEngine).toBe('render');
    expect(appState.sections.aiContentRewrites).toBe('render');
    expect(appState.sections.aiForecasts).toBe('render');
    expect(appState.sections.aiContentDepth).toBe('render');
    expect(appState.sections.aiSchemaGenerator).toBe('render');
    expect(appState.sections.actionContentToCreate).toBe('render');
    expect(appState.sections.pulseImpactCheckIns).toBe('render');

    // ── Returning user ────────────────────────────────────────────
    expect(appState.isReturning).toBe(true);
    expect(appState.isFirstVisit).toBe(false);
  });
});


// ═══════════════════════════════════════════════════════════════════
// 5. EDGE CASES — Malformed, partial, unexpected data
// ═══════════════════════════════════════════════════════════════════

describe('Edge cases — contract resilience', () => {
  it('should handle completely empty object', () => {
    const { analyticsData, appState } = buildContracts({}, {});
    expect(analyticsData.consolidatedData.summary.totalClicks).toBe(0);
    expect(appState.userRole).toBe('viewer');
    // Phase B: no-GSC state now surfaces as 'empty' with a connect CTA,
    // never silently 'hidden'. Only admin-only sections remain hidden.
    expect(appState.sections.pulseKPIs).toBe('empty');
  });

  it('should handle undefined raw data', () => {
    const { analyticsData, appState } = buildContracts(undefined, undefined);
    expect(analyticsData.consolidatedData.summary.totalClicks).toBe(0);
    expect(appState.isAuthenticated).toBe(false);
  });

  it('should handle null nested objects gracefully', () => {
    const data = createAnalyticsData({
      consolidatedData: null,
      aiEngineStatus: null,
      branding: null,
      tenantInfo: null,
      injections: null,
    });
    expect(data.consolidatedData.summary.totalClicks).toBe(0);
    expect(data.aiEngineStatus.enabled).toBe(false);
    expect(data.branding.productName).toBe('Visibility Engine');
    expect(data.tenantInfo.siteId).toBe('');
    expect(data.injections.afterHeader).toBe('');
  });

  it('should handle recommendationBatches as non-array', () => {
    const data = createAnalyticsData({
      recommendationBatches: 'not_an_array',
    });
    expect(Array.isArray(data.recommendationBatches)).toBe(true);
    expect(data.recommendationBatches).toEqual([]);
  });

  it('should handle extra fields gracefully (no crash)', () => {
    const data = createAnalyticsData({
      unknownField: 'should not crash',
      consolidatedData: {
        unknownNested: true,
        summary: { totalClicks: 5 },
      },
    });
    expect(data.consolidatedData.summary.totalClicks).toBe(5);
  });

  it('should handle gscSummary fallback (legacy GSC data format)', () => {
    const data = createAnalyticsData({
      consolidatedData: {
        gscSummary: {
          totalClicks: 300,
          totalImpressions: 10000,
          avgPosition: 15.5,
        },
      },
    });
    expect(data.consolidatedData.summary.totalClicks).toBe(300);
    expect(data.consolidatedData.summary.totalImpressions).toBe(10000);
    expect(data.consolidatedData.summary.avgPosition).toBe(15.5);
    // Other defaults should still be present
    expect(data.consolidatedData.summary.trafficTrend).toBe('stable');
    expect(data.consolidatedData.summary.topQueries).toEqual([]);
  });

  it('should handle empty summary but populated gsc', () => {
    const data = createAnalyticsData({
      consolidatedData: {
        summary: {},
        gsc: { queries: [{ query: 'test', clicks: 5 }] },
      },
    });
    expect(data.consolidatedData.summary.totalClicks).toBe(0);
    expect(data.consolidatedData.gsc.queries).toHaveLength(1);
  });

  it('should handle malformed aiResult', () => {
    const data = createAnalyticsData({
      aiResult: { recommendations: 'not an array' },
    });
    // aiResult is pass-through, not deep-validated
    expect(data.aiResult.recommendations).toBe('not an array');
    // The state derivation detects data source from aiResult presence
    const state = createAppState({}, data);
    // dataSources.ai is true because !!data.aiResult is true
    expect(state.dataSources.ai).toBe(true);
    // String has .length > 0, so enrichment treats it as complete — this is
    // acceptable because garbage-in-garbage-out at the data layer; the renderer
    // handles malformed recs gracefully via optional chaining.
    expect(state.enrichment.aiRecommendations).toBe('complete');
  });

  it('should handle metadata with partial dimensions', () => {
    const data = createAnalyticsData({
      consolidatedData: {
        metadata: { dimensions: { gscQueries: 42 } },
      },
    });
    expect(data.consolidatedData.metadata.dimensions.gscQueries).toBe(42);
    expect(data.consolidatedData.metadata.dimensions.gscPages).toBe(0);
    expect(data.consolidatedData.metadata.dimensions.bingQueries).toBe(0);
  });
});


// ═══════════════════════════════════════════════════════════════════
// 6. SECTION DERIVATION — Comprehensive visibility matrix
// ═══════════════════════════════════════════════════════════════════

describe('Section derivation — visibility matrix', () => {
  it('no data connected → all non-admin sections surface empty (Phase B: no silent hides)', () => {
    const { appState } = buildContracts({}, {});
    const sections = appState.sections;

    // Phase B contract: user-facing panels are 'empty' (not 'hidden') when
    // GSC is missing — the empty-state card renders a connect CTA so the
    // user always has a visible next action.
    expect(sections.pulseKPIs).toBe('empty');
    expect(sections.pulseHealthScore).toBe('empty');
    expect(sections.pulseTrafficTrend).toBe('empty');
    expect(sections.pulseAlertBanner).toBe('empty');
    expect(sections.pulsePriorities).toBe('empty');
    expect(sections.pulseQuickWins).toBe('empty');
    expect(sections.pulseWeeklyMission).toBe('empty');

    expect(sections.exploreStatsBar).toBe('empty');
    expect(sections.exploreTrafficTrend).toBe('empty');
    expect(sections.exploreKeywordTable).toBe('empty');
    expect(sections.exploreKeywordOpportunityMap).toBe('empty');
    expect(sections.exploreKeywordSparklines).toBe('empty');
    expect(sections.exploreTopicClusters).toBe('empty');
    expect(sections.explorePagePerformance).toBe('empty');
    expect(sections.exploreDeviceBreakdown).toBe('empty');
    expect(sections.exploreGeoReach).toBe('empty');
    expect(sections.exploreIndexing).toBe('empty');
    expect(sections.exploreCompetitorLeaderboard).toBe('empty');
    expect(sections.exploreIntentDistribution).toBe('empty');
    expect(sections.exploreDomainAuthority).toBe('empty');
    expect(sections.exploreHealthDiagnostic).toBe('empty');

    expect(sections.actionPriorities).toBe('empty');
    expect(sections.actionQuickWins).toBe('empty');
    expect(sections.actionContentToCreate).toBe('empty');
    expect(sections.actionProgress).toBe('empty');

    // AI sections
    expect(sections.aiEngine).toBe('empty'); // AI always shows empty (discovery)

    // Admin-only sections still hidden for non-admin viewers.
    expect(sections.adminDiagnostics).toBe('hidden');
    expect(sections.adminTenantOverview).toBe('hidden');
  });

  it('GSC connected + no enrichments → sections render or empty', () => {
    const { appState } = buildContracts({
      consolidatedData: {
        summary: { totalClicks: 100, totalImpressions: 5000 },
        gsc: {
          queries: [{ query: 'test', clicks: 10, impressions: 100 }],
          dailyTotals: Array(28).fill({ date: '2024-01-01', clicks: 4, impressions: 179 }),
        },
      },
    }, {});

    const s = appState.sections;

    // GSC-only sections render
    expect(s.pulseKPIs).toBe('render');
    expect(s.pulseHealthScore).toBe('render');
    expect(s.pulseTrafficTrend).toBe('render');
    expect(s.exploreStatsBar).toBe('render');
    expect(s.exploreKeywordTable).toBe('render');

    // Enrichment-dependent sections are empty (GSC connected, awaiting enrichment)
    expect(s.exploreIndexing).toBe('empty');
    expect(s.exploreCompetitorLeaderboard).toBe('empty');
    expect(s.exploreIntentDistribution).toBe('empty');
    expect(s.exploreKeywordOpportunityMap).toBe('empty');
    expect(s.pulseAlertBanner).toBe('empty');
  });

  it('GSC + indexing enrichment → indexing section renders', () => {
    const { appState } = buildContracts({
      consolidatedData: { summary: { totalClicks: 50 } },
      indexingResults: { summary: { indexed: 100 } },
    }, {});

    expect(appState.sections.exploreIndexing).toBe('render');
    expect(appState.sections.exploreCompetitorLeaderboard).toBe('empty');
  });

  it('pageSpeed or GSC connected → pulseSiteHealth renders', () => {
    // Only pageSpeed
    const { appState: s1 } = buildContracts({
      pageSpeed: { summary: { avgPerformanceScore: 0.9 } },
    }, {});
    expect(s1.sections.pulseSiteHealth).toBe('render');

    // Only GSC
    const { appState: s2 } = buildContracts({
      consolidatedData: { summary: { totalClicks: 10 } },
    }, {});
    expect(s2.sections.pulseSiteHealth).toBe('render');

    // Neither
    const { appState: s3 } = buildContracts({}, {});
    expect(s3.sections.pulseSiteHealth).toBe('empty');
  });

  it('anomaly results trigger alert banner', () => {
    const { appState } = buildContracts({
      consolidatedData: { summary: { totalClicks: 50 } },
      anomalyResults: { anomalies: [{ type: 'drop', severity: 'high' }] },
    }, {});
    expect(appState.sections.pulseAlertBanner).toBe('render');
  });

  it('backlinks connected → domain authority renders', () => {
    const { appState } = buildContracts({
      consolidatedData: { summary: { totalClicks: 50 } },
      backlinks: { total: 200, domains: 40 },
    }, {});
    expect(appState.sections.exploreDomainAuthority).toBe('render');
  });
});


// ═══════════════════════════════════════════════════════════════════
// 7. IMMUTABILITY & INDEPENDENCE
// ═══════════════════════════════════════════════════════════════════

describe('Immutability — factory outputs are independent', () => {
  it('modifying one factory output does not affect another', () => {
    const a = defaultAnalyticsData();
    const b = defaultAnalyticsData();

    a.consolidatedData.summary.totalClicks = 999;
    expect(b.consolidatedData.summary.totalClicks).toBe(0);
  });

  it('modifying createAnalyticsData output does not affect subsequent calls', () => {
    const a = createAnalyticsData({ consolidatedData: { summary: { totalClicks: 10 } } });
    const b = createAnalyticsData({ consolidatedData: { summary: { totalClicks: 20 } } });

    a.consolidatedData.summary.totalClicks = 999;
    expect(b.consolidatedData.summary.totalClicks).toBe(20);
  });

  it('buildContracts calls produce independent outputs', () => {
    const { analyticsData: a1, appState: s1 } = buildContracts({ consolidatedData: { summary: { totalClicks: 100 } } });
    const { analyticsData: a2, appState: s2 } = buildContracts({});

    a1.consolidatedData.summary.totalClicks = 999;
    expect(a2.consolidatedData.summary.totalClicks).toBe(0);
  });
});


// ═══════════════════════════════════════════════════════════════════
// 8. ENRICHMENT STATUS MATRIX
// ═══════════════════════════════════════════════════════════════════

describe('Enrichment status detection', () => {
  it('all idle when no data', () => {
    const { appState } = buildContracts({}, {});
    const e = appState.enrichment;
    expect(e.opportunities).toBe('idle');
    expect(e.trends).toBe('idle');
    expect(e.clusters).toBe('idle');
    expect(e.intentAnalysis).toBe('idle');
    expect(e.serpAnalysis).toBe('idle');
    expect(e.indexing).toBe('idle');
    expect(e.anomalies).toBe('idle');
    expect(e.predictions).toBe('idle');
    expect(e.aiRecommendations).toBe('idle');
    expect(e.contentAudit).toBe('idle');
    expect(e.contentRewrites).toBe('idle');
    expect(e.contentBriefs).toBe('idle');
    expect(e.pageSpeed).toBe('idle');
    expect(e.backlinks).toBe('idle');
  });

  it('modules with any data are complete', () => {
    const { appState } = buildContracts({
      opportunities: { stats: {} },
      trends: {},
      clusters: {},
      intentAnalysis: {},
      serpAnalysis: {},
      indexingResults: {},
      anomalyResults: {},
      predictions: {},
      pageSpeed: {},
      backlinks: {},
    }, {});

    expect(appState.enrichment.opportunities).toBe('complete');
    expect(appState.enrichment.trends).toBe('complete');
    expect(appState.enrichment.clusters).toBe('complete');
    expect(appState.enrichment.intentAnalysis).toBe('complete');
    expect(appState.enrichment.serpAnalysis).toBe('complete');
    expect(appState.enrichment.indexing).toBe('complete');
    expect(appState.enrichment.anomalies).toBe('complete');
    expect(appState.enrichment.predictions).toBe('complete');
    expect(appState.enrichment.pageSpeed).toBe('complete');
    expect(appState.enrichment.backlinks).toBe('complete');
  });

  it('AI recommendations require non-empty array', () => {
    const { appState: s1 } = buildContracts({ aiResult: { recommendations: [] } }, {});
    expect(s1.enrichment.aiRecommendations).toBe('idle');

    const { appState: s2 } = buildContracts({ aiResult: { recommendations: [{ id: '1' }] } }, {});
    expect(s2.enrichment.aiRecommendations).toBe('complete');
  });

  it('content audit requires pages array', () => {
    const { appState: s1 } = buildContracts({ contentAudit: {} }, {});
    expect(s1.enrichment.contentAudit).toBe('idle');

    const { appState: s2 } = buildContracts({ contentAudit: { pages: [{ url: '/a' }] } }, {});
    expect(s2.enrichment.contentAudit).toBe('complete');
  });

  it('content rewrites require rewrites array', () => {
    const { appState: s1 } = buildContracts({ contentRewrites: {} }, {});
    expect(s1.enrichment.contentRewrites).toBe('idle');

    const { appState: s2 } = buildContracts({ contentRewrites: { rewrites: [{ url: '/a' }] } }, {});
    expect(s2.enrichment.contentRewrites).toBe('complete');
  });

  it('content briefs require briefs array', () => {
    const { appState: s1 } = buildContracts({ contentBriefs: {} }, {});
    expect(s1.enrichment.contentBriefs).toBe('idle');

    const { appState: s2 } = buildContracts({ contentBriefs: { briefs: [{ topic: 'test' }] } }, {});
    expect(s2.enrichment.contentBriefs).toBe('complete');
  });
});


// ═══════════════════════════════════════════════════════════════════
// 9. DATA SOURCE DETECTION
// ═══════════════════════════════════════════════════════════════════

describe('Data source detection accuracy', () => {
  it('detects GSC from totalClicks > 0', () => {
    const { appState } = buildContracts({
      consolidatedData: { summary: { totalClicks: 1 } },
    }, {});
    expect(appState.dataSources.gsc).toBe(true);
  });

  it('detects GSC from totalImpressions > 0', () => {
    const { appState } = buildContracts({
      consolidatedData: { summary: { totalImpressions: 1 } },
    }, {});
    expect(appState.dataSources.gsc).toBe(true);
  });

  it('detects GSC from gsc object presence', () => {
    const { appState } = buildContracts({
      consolidatedData: { gsc: { queries: [] } },
    }, {});
    expect(appState.dataSources.gsc).toBe(true);
  });

  it('detects Bing', () => {
    const { appState } = buildContracts({
      consolidatedData: { bing: { queries: [] } },
    }, {});
    expect(appState.dataSources.bing).toBe(true);
  });

  it('detects Cloudflare', () => {
    const { appState } = buildContracts({
      consolidatedData: { cloudflare: { visitors: 100 } },
    }, {});
    expect(appState.dataSources.cloudflare).toBe(true);
  });

  it('detects Shopify', () => {
    const { appState } = buildContracts({
      consolidatedData: { shopify: { products: [] } },
    }, {});
    expect(appState.dataSources.shopify).toBe(true);
  });

  it('detects AI from aiEngineStatus.available', () => {
    const { appState } = buildContracts({
      aiEngineStatus: { available: true },
    }, {});
    expect(appState.dataSources.ai).toBe(true);
  });

  it('detects AI from aiResult presence', () => {
    const { appState } = buildContracts({
      aiResult: { recommendations: [] },
    }, {});
    expect(appState.dataSources.ai).toBe(true);
  });

  it('overrides from connectedSources take precedence', () => {
    const { appState } = buildContracts({}, {
      connectedSources: { gsc: true, bing: true, cloudflare: true },
    });
    expect(appState.dataSources.gsc).toBe(true);
    expect(appState.dataSources.bing).toBe(true);
    expect(appState.dataSources.cloudflare).toBe(true);
  });
});

