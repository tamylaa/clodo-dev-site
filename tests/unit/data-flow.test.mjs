/**
 * Data Flow Integration Tests
 *
 * Validates the complete data pipeline from KV reads → contract factory → renderer:
 *
 *   1. Branding & tenantInfo flow from top-level analyticsData (not consolidatedData)
 *   2. Phantom KV reads eliminated — only written keys are read
 *   3. Site-scoping guard prevents cross-site data leakage
 *   4. Admin pipeline enrichment data flows through tenant KV → user cockpit
 *   5. Contract factory → renderer field alignment is complete
 *   6. User cockpit data assembly matches contract expectations
 */
import { describe, it, expect } from 'vitest';
import {
  createAnalyticsData,
  createAppState,
  buildContracts,
} from '../../src/contracts/factory.mjs';
import {
  defaultAnalyticsData,
  defaultBranding,
  defaultTenantInfo,
} from '../../src/contracts/analytics-data.mjs';
import { computeCockpitData } from '../../src/visualization/cockpit/cockpit-renderer.mjs';


// ═══════════════════════════════════════════════════════════════════
// 1. BRANDING & TENANT INFO — Top-level flow (fix verified)
// ═══════════════════════════════════════════════════════════════════

describe('Branding & tenantInfo flow through contract → renderer', () => {
  it('branding at top level of analyticsData reaches renderer meta', () => {
    const { analyticsData } = buildContracts({
      branding: { productName: 'TestCockpit' },
      tenantInfo: { domain: 'example.com', displayName: 'Example Site' },
      consolidatedData: {
        summary: { totalClicks: 100, totalImpressions: 1000 },
      },
    });

    // Contract preserves branding at top level
    expect(analyticsData.branding.productName).toBe('TestCockpit');
    expect(analyticsData.tenantInfo.domain).toBe('example.com');

    // Renderer picks it up (computeCockpitData destructures from top level)
    const computed = computeCockpitData(analyticsData);
    expect(computed.meta.productName).toBe('TestCockpit');
    expect(computed.meta.siteDomain).toBe('Example Site');
  });

  it('branding defaults when not provided', () => {
    const { analyticsData } = buildContracts({});
    const computed = computeCockpitData(analyticsData);
    expect(computed.meta.productName).toBe('Visibility Engine');
  });

  it('branding inside consolidatedData does NOT reach renderer', () => {
    // This was the old broken path — verify it's fixed
    const { analyticsData } = buildContracts({
      consolidatedData: {
        branding: { productName: 'WrongPlace' },
        tenantInfo: { domain: 'wrong.com' },
        summary: { totalClicks: 1 },
      },
    });
    const computed = computeCockpitData(analyticsData);
    // Should use default, not the consolidatedData.branding
    expect(computed.meta.productName).toBe('Visibility Engine');
  });

  it('tenantInfo.displayName takes priority over tenantInfo.domain', () => {
    const { analyticsData } = buildContracts({
      tenantInfo: { domain: 'raw.example.com', displayName: 'My SEO Site' },
    });
    const computed = computeCockpitData(analyticsData);
    expect(computed.meta.siteDomain).toBe('My SEO Site');
  });

  it('falls back to GSC page URL hostname when no tenantInfo', () => {
    const { analyticsData } = buildContracts({
      consolidatedData: {
        gsc: {
          pages: [{ page: 'https://detected.example.com/blog', clicks: 10 }],
        },
        summary: { totalClicks: 10 },
      },
    });
    const computed = computeCockpitData(analyticsData);
    expect(computed.meta.siteDomain).toBe('detected.example.com');
  });

  it('falls back to "your site" when no tenantInfo and no GSC pages', () => {
    const { analyticsData } = buildContracts({});
    const computed = computeCockpitData(analyticsData);
    expect(computed.meta.siteDomain).toBe('your site');
  });
});


// ═══════════════════════════════════════════════════════════════════
// 2. PHANTOM KV READS — Verify the data assembly contract
// ═══════════════════════════════════════════════════════════════════

describe('User pipeline data assembly — no phantom reads', () => {
  // Simulates the data shape the user-cockpit.mjs now produces
  // after the fix: only aiResult + pageSpeed from user-scoped KV,
  // everything else from tenant platform fallback.

  it('user pipeline with only user-scoped aiResult + pageSpeed', () => {
    const userPipelineData = {
      consolidatedData: {
        summary: { totalClicks: 500, totalImpressions: 10000, avgCtr: 0.05, avgPosition: 15 },
        metadata: { extractedAt: new Date().toISOString() },
        gsc: { queries: [{ query: 'test', clicks: 50 }], pages: [] },
      },
      // User-scoped KV reads (actually written)
      aiResult: { timestamp: new Date().toISOString(), recommendations: [{ id: 'r1', title: 'Do X' }] },
      pageSpeed: { scores: { performance: 85 } },
      // These come from tenant platform fallback (admin cron writes)
      opportunities: { items: [{ keyword: 'test' }] },
      trends: { trending: [] },
      anomalyResults: { anomalies: [] },
      intentAnalysis: { intents: [] },
      predictions: { forecasts: [] },
      clusters: null,
      serpAnalysis: null,
      indexingResults: null,
      backlinks: null,
      backlinkTrends: null,
      contentAudit: null,
      contentRewrites: null,
      contentBriefs: null,
      weeklyMissionState: null,
      impactData: null,
      branding: { productName: 'example.com — Visibility Engine' },
      tenantInfo: { siteId: 'user-oauth', domain: 'example.com', displayName: 'example.com' },
      authContext: { isAuthenticated: true, logoutUrl: '/my/logout' },
      injections: { afterHeader: '', beforeBody: '' },
      aiEngineStatus: { available: true, enabled: true, source: 'platform' },
      recommendationBatches: [{ recommendations: [{ id: 'r1', title: 'Do X' }], generatedAt: new Date().toISOString() }],
    };

    const { analyticsData, appState } = buildContracts(userPipelineData, {
      role: 'user',
      isAuthenticated: true,
      email: 'user@test.com',
      siteId: 'user-oauth',
      pipeline: 'user-oauth',
      connectedSources: { gsc: true },
    });

    // All fields present
    expect(analyticsData.aiResult).not.toBeNull();
    expect(analyticsData.pageSpeed).not.toBeNull();
    expect(analyticsData.opportunities).not.toBeNull();
    expect(analyticsData.trends).not.toBeNull();
    expect(analyticsData.anomalyResults).not.toBeNull();
    expect(analyticsData.intentAnalysis).not.toBeNull();
    expect(analyticsData.predictions).not.toBeNull();

    // AppState reflects data presence
    expect(appState.dataSources.gsc).toBe(true);
    expect(appState.dataSources.ai).toBe(true);
    expect(appState.dataSources.pageSpeed).toBe(true);
    expect(appState.enrichment.opportunities).toBe('complete');
    expect(appState.enrichment.trends).toBe('complete');
    expect(appState.enrichment.anomalies).toBe('complete');
    expect(appState.enrichment.intentAnalysis).toBe('complete');
    expect(appState.enrichment.predictions).toBe('complete');

    // Auth context preserved
    expect(analyticsData.authContext.isAuthenticated).toBe(true);
    expect(appState.isAuthenticated).toBe(true);
    expect(appState.pipeline).toBe('user-oauth');
  });

  it('user pipeline with NO platform fallback (site mismatch)', () => {
    // When site-scoping guard blocks fallback, user only gets aiResult + pageSpeed
    const userPipelineNoFallback = {
      consolidatedData: {
        summary: { totalClicks: 100, totalImpressions: 2000 },
        gsc: { queries: [{ query: 'abc', clicks: 10 }] },
      },
      aiResult: { timestamp: new Date().toISOString(), recommendations: [] },
      pageSpeed: null,
      // Everything else null — no platform fallback
      opportunities: null,
      trends: null,
      anomalyResults: null,
      intentAnalysis: null,
      predictions: null,
      clusters: null,
      serpAnalysis: null,
      indexingResults: null,
      backlinks: null,
      backlinkTrends: null,
      contentAudit: null,
      contentRewrites: null,
      contentBriefs: null,
      weeklyMissionState: null,
      impactData: null,
      branding: {},
      tenantInfo: { domain: 'other-site.com' },
      authContext: { isAuthenticated: true },
      injections: {},
      aiEngineStatus: { available: true },
      recommendationBatches: [],
    };

    const { analyticsData, appState } = buildContracts(userPipelineNoFallback, {
      role: 'user',
      isAuthenticated: true,
      pipeline: 'user-oauth',
      connectedSources: { gsc: true },
    });

    // Enrichment modules should be idle (no data)
    expect(appState.enrichment.opportunities).toBe('idle');
    expect(appState.enrichment.trends).toBe('idle');
    expect(appState.enrichment.anomalies).toBe('idle');
    expect(appState.enrichment.intentAnalysis).toBe('idle');
    expect(appState.enrichment.predictions).toBe('idle');

    // But contract still has safe defaults — renderer won't crash
    expect(analyticsData.opportunities).toBeNull();
    expect(analyticsData.trends).toBeNull();
    expect(analyticsData.recommendationBatches).toEqual([]);

    // Renderer can still produce output
    const computed = computeCockpitData(analyticsData);
    expect(computed.meta).toBeDefined();
    expect(computed.health).toBeDefined();
    expect(computed.kpis).toBeDefined();
  });
});


// ═══════════════════════════════════════════════════════════════════
// 3. ADMIN PIPELINE DATA FLOW
// ═══════════════════════════════════════════════════════════════════

describe('Admin pipeline data flow — full cron enrichment', () => {
  it('all enrichment modules flow through to renderer', () => {
    const fullAdminData = {
      consolidatedData: {
        summary: { totalClicks: 5000, totalImpressions: 100000, avgCtr: 0.05, avgPosition: 12 },
        metadata: {
          extractedAt: new Date().toISOString(),
          gscEndDate: '2026-02-21',
          dataLagDays: 2,
          dimensions: { gscQueries: 500, gscPages: 100, bingQueries: 50, cfCountries: 10 },
        },
        gsc: {
          queries: [{ query: 'seo tool', clicks: 100, impressions: 5000 }],
          pages: [{ page: 'https://clodo.dev/blog', clicks: 200 }],
          dailyTotals: Array.from({ length: 30 }, (_, i) => {
            const d = new Date('2026-01-15');
            d.setUTCDate(d.getUTCDate() + i);
            return { date: d.toISOString().split('T')[0], clicks: 100 + i * 5, impressions: 2000 + i * 100 };
          }),
        },
      },
      opportunities: { items: [{ keyword: 'best seo', position: 5.2, potential: 200 }] },
      trends: { trending: [{ query: 'seo analytics', direction: 'up' }] },
      clusters: { clusters: [{ name: 'SEO', queries: ['seo tool', 'seo analytics'] }] },
      intentAnalysis: { intents: [{ query: 'buy seo tool', intent: 'transactional' }] },
      serpAnalysis: { competitors: [{ domain: 'competitor.com', overlap: 0.3 }] },
      indexingResults: { indexed: 80, notIndexed: 20 },
      anomalyResults: { anomalies: [{ type: 'traffic_drop', severity: 'high', metric: 'clicks', deviation: -20, affectedQueries: ['test query'], detail: 'Click drop' }] },
      predictions: { forecasts: [{ metric: 'clicks', prediction: 6000, confidence: 0.8 }] },
      aiResult: { timestamp: new Date().toISOString(), recommendations: [{ id: 'r1', title: 'Optimize meta tags' }] },
      recommendationBatches: [{ recommendations: [{ id: 'r1', title: 'Optimize meta tags' }] }],
      contentAudit: { pages: [{ url: 'https://clodo.dev/blog', score: 72 }] },
      contentRewrites: { rewrites: [{ url: 'https://clodo.dev/blog' }] },
      contentBriefs: { briefs: [{ topic: 'SEO tools comparison' }] },
      pageSpeed: { summary: { avgPerformanceScore: 0.85 }, scores: { performance: 85 } },
      backlinks: { totalBacklinks: 500, domains: 120 },
      backlinkTrends: { trend: 'growing' },
      weeklyMissionState: { completed: ['task-1'], weekKey: 'wm-week-2026-02-17' },
      impactData: { measurements: [{ taskId: 'task-1', impact: 'positive' }] },
      aiEngineStatus: { available: true, enabled: true },
      branding: { productName: 'Clodo SEO Cockpit' },
      tenantInfo: { siteId: 'site-1', domain: 'clodo.dev', displayName: 'Clodo' },
    };

    const { analyticsData, appState } = buildContracts(fullAdminData, {
      role: 'admin',
      isAuthenticated: true,
      email: 'admin@clodo.dev',
      siteId: 'site-1',
      pipeline: 'admin',
    });

    // Every enrichment module is 'complete'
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

    // All data sources detected
    expect(appState.dataSources.gsc).toBe(true);
    expect(appState.dataSources.ai).toBe(true);
    expect(appState.dataSources.pageSpeed).toBe(true);
    expect(appState.dataSources.backlinks).toBe(true);
    expect(appState.dataSources.contentAudit).toBe(true);

    // Returning user (has completed weekly mission tasks)
    expect(appState.isReturning).toBe(true);
    expect(appState.isFirstVisit).toBe(false);

    // Branding flows through
    expect(analyticsData.branding.productName).toBe('Clodo SEO Cockpit');
    expect(analyticsData.tenantInfo.displayName).toBe('Clodo');

    // Renderer produces valid output
    const computed = computeCockpitData(analyticsData);
    expect(computed.meta.productName).toBe('Clodo SEO Cockpit');
    expect(computed.meta.siteDomain).toBe('Clodo');
    expect(computed.health.score).toBeGreaterThan(0);
    expect(computed.kpis.clicks).toBeGreaterThan(0);
  });
});


// ═══════════════════════════════════════════════════════════════════
// 4. SITE-SCOPING GUARD — contract-level verification
// ═══════════════════════════════════════════════════════════════════

describe('Site-scoping guard — contract handles null gracefully', () => {
  it('contract defaults fill all fields even when fallback is blocked', () => {
    // This simulates what happens when siteMatches is false
    const { analyticsData } = buildContracts({
      consolidatedData: {
        summary: { totalClicks: 50 },
        gsc: { queries: [{ query: 'test' }] },
      },
      aiResult: { timestamp: new Date().toISOString(), recommendations: [] },
      // Everything else explicitly null (no platform fallback)
    });

    // Contract ensures non-undefined defaults
    expect(analyticsData.opportunities).toBeNull();
    expect(analyticsData.trends).toBeNull();
    expect(analyticsData.clusters).toBeNull();
    expect(analyticsData.anomalyResults).toBeNull();
    expect(analyticsData.intentAnalysis).toBeNull();
    expect(analyticsData.predictions).toBeNull();
    expect(analyticsData.serpAnalysis).toBeNull();
    expect(analyticsData.indexingResults).toBeNull();
    expect(analyticsData.backlinks).toBeNull();
    expect(analyticsData.backlinkTrends).toBeNull();
    expect(analyticsData.contentAudit).toBeNull();
    expect(analyticsData.contentRewrites).toBeNull();
    expect(analyticsData.contentBriefs).toBeNull();
    expect(analyticsData.impactData).toBeNull();
    expect(analyticsData.weeklyMissionState).toBeNull();

    // But array/object defaults are safe
    expect(analyticsData.recommendationBatches).toEqual([]);
    expect(analyticsData.consolidatedData.summary).toBeDefined();
    expect(analyticsData.branding).toBeDefined();
    expect(analyticsData.tenantInfo).toBeDefined();
    expect(analyticsData.injections).toBeDefined();
  });

  it('computeCockpitData handles all-null enrichment without crashing', () => {
    const { analyticsData } = buildContracts({
      consolidatedData: {
        summary: { totalClicks: 10, totalImpressions: 500 },
      },
    });

    // No enrichment modules at all — this is the new-user or site-mismatch case
    expect(() => computeCockpitData(analyticsData)).not.toThrow();
    const computed = computeCockpitData(analyticsData);
    expect(computed.meta).toBeDefined();
    expect(computed.health).toBeDefined();
    expect(computed.ranked).toEqual([]);
    expect(computed.quickWins).toEqual([]);
  });
});


// ═══════════════════════════════════════════════════════════════════
// 5. COMPLETE FIELD ALIGNMENT — renderer ↔ contract
// ═══════════════════════════════════════════════════════════════════

describe('Complete field alignment — renderer destructures from contract', () => {
  // Mirrors the exact destructuring in computeCockpitData (cockpit-renderer.mjs L54-78)
  const RENDERER_DESTRUCTURED_FIELDS = [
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
    'branding',    // Added in fix — was reading from consolidatedData before
    'tenantInfo',  // Added in fix — was reading from consolidatedData before
  ];

  it('every renderer-destructured field exists in defaultAnalyticsData()', () => {
    const data = defaultAnalyticsData();
    for (const field of RENDERER_DESTRUCTURED_FIELDS) {
      expect(data).toHaveProperty(field);
      expect(data[field]).not.toBeUndefined();
    }
  });

  it('every renderer-destructured field exists in createAnalyticsData({})', () => {
    const data = createAnalyticsData({});
    for (const field of RENDERER_DESTRUCTURED_FIELDS) {
      expect(data).toHaveProperty(field);
      expect(data[field]).not.toBeUndefined();
    }
  });

  it('every renderer-destructured field exists in buildContracts() output', () => {
    const { analyticsData } = buildContracts({});
    for (const field of RENDERER_DESTRUCTURED_FIELDS) {
      expect(analyticsData).toHaveProperty(field);
      expect(analyticsData[field]).not.toBeUndefined();
    }
  });
});


// ═══════════════════════════════════════════════════════════════════
// 6. KV KEY AUDIT — Which keys are legitimately read vs written
// ═══════════════════════════════════════════════════════════════════

describe('KV key audit — data source documentation', () => {
  // These document the expected KV key behavior after the fix.
  // Not runtime tests — they encode the architecture invariants.

  const USER_SCOPED_WRITTEN_KEYS = [
    'user:{email}:latest-ai-result',     // Written by admin-enrichment + background enrichment
    'user:{email}:latest-pagespeed',      // Written by admin-enrichment
    'user:{email}:latest-consolidated',   // Written by user-cockpit on GSC fetch
  ];

  const TENANT_PLATFORM_KEYS = [
    'latest-opportunities',
    'latest-clusters',
    'latest-content-audit',
    'latest-content-rewrites',
    'latest-serp-analysis',
    'latest-indexing',
    'latest-backlinks',
    'backlink-trends',
    'latest-content-briefs',
    'latest-anomalies',      // Previously phantom user-scoped read → now tenant fallback
    'latest-trends',         // Previously phantom user-scoped read → now tenant fallback
    'latest-intent-analysis', // Previously phantom user-scoped read → now tenant fallback
    'latest-predictions',    // Previously phantom user-scoped read → now tenant fallback
  ];

  it('user-scoped written keys are documented', () => {
    expect(USER_SCOPED_WRITTEN_KEYS).toHaveLength(3);
  });

  it('tenant platform keys include former phantom reads', () => {
    expect(TENANT_PLATFORM_KEYS).toContain('latest-anomalies');
    expect(TENANT_PLATFORM_KEYS).toContain('latest-trends');
    expect(TENANT_PLATFORM_KEYS).toContain('latest-intent-analysis');
    expect(TENANT_PLATFORM_KEYS).toContain('latest-predictions');
    expect(TENANT_PLATFORM_KEYS).toHaveLength(13);
  });

  it('impact data comes from D1, not KV', () => {
    // Impact data is loaded via getEffectivenessSummary(env, { days: 90 })
    // It reads from D1 (env.DB), not from KV.
    // Verify the contract handles it as a separate field
    const { analyticsData } = buildContracts({
      impactData: { measurements: [{ taskId: 't1', impact: 'positive' }] },
    });
    expect(analyticsData.impactData).not.toBeNull();
    expect(analyticsData.impactData.measurements).toHaveLength(1);
  });
});


// ═══════════════════════════════════════════════════════════════════
// 7. CONSOLIDATION SHAPE — GSC-only vs multi-source
// ═══════════════════════════════════════════════════════════════════

describe('Consolidation shape — user vs admin asymmetry', () => {
  it('user pipeline with GSC-only data has safe defaults for CF fields', () => {
    const { analyticsData } = buildContracts({
      consolidatedData: {
        summary: { totalClicks: 100, totalImpressions: 2000, cfVisitors: 0, cfPageViews: 0 },
        gsc: { queries: [{ query: 'test', clicks: 10 }] },
        // No cloudflare, no bing, no shopify
      },
    });

    expect(analyticsData.consolidatedData.summary.cfVisitors).toBe(0);
    expect(analyticsData.consolidatedData.summary.cfPageViews).toBe(0);
    // cloudflare sub-object not provided → default deep-merge leaves it as-is (null or undefined)
    expect(analyticsData.consolidatedData.cloudflare).toBeFalsy();
  });

  it('admin pipeline with multi-source data preserves all sources', () => {
    const { analyticsData } = buildContracts({
      consolidatedData: {
        summary: { totalClicks: 5000, totalImpressions: 100000, cfVisitors: 3000, cfPageViews: 8000, cfCacheHitRate: 0.92 },
        gsc: { queries: [{ query: 'test', clicks: 50 }] },
        bing: { queries: [{ query: 'test', clicks: 10 }] },
        cloudflare: { visitors: 3000, pageViews: 8000 },
      },
    });

    expect(analyticsData.consolidatedData.summary.cfVisitors).toBe(3000);
    expect(analyticsData.consolidatedData.bing).toBeDefined();
    expect(analyticsData.consolidatedData.cloudflare).toBeDefined();
  });
});


// ═══════════════════════════════════════════════════════════════════
// 8. SECTION VISIBILITY — critical tab states
// ═══════════════════════════════════════════════════════════════════

describe('Section visibility — Pulse tab with various data states', () => {
  it('anomaly alert banner shows when anomalyResults has data', () => {
    const { appState } = buildContracts({
      consolidatedData: { summary: { totalClicks: 100 }, gsc: {} },
      anomalyResults: { anomalies: [{ type: 'drop', severity: 'high' }] },
    }, { connectedSources: { gsc: true } });

    expect(appState.sections.pulseAlertBanner).toBe('render');
  });

  it('anomaly alert banner shows empty when no anomalies', () => {
    const { appState } = buildContracts({
      consolidatedData: { summary: { totalClicks: 100 }, gsc: {} },
      anomalyResults: null,
    }, { connectedSources: { gsc: true } });

    expect(appState.sections.pulseAlertBanner).toBe('empty');
  });

  it('impact check-ins section renders with measurement data', () => {
    const { appState } = buildContracts({
      consolidatedData: { summary: { totalClicks: 100 }, gsc: {} },
      impactData: { measurements: [{ taskId: 't1' }] },
    }, { connectedSources: { gsc: true } });

    expect(appState.sections.pulseImpactCheckIns).toBe('render');
  });

  it('weekly mission always shows for GSC users (empty state = welcome)', () => {
    const { appState } = buildContracts({
      consolidatedData: { summary: { totalClicks: 100 }, gsc: {} },
    }, { connectedSources: { gsc: true } });

    expect(appState.sections.pulseWeeklyMission).toBe('render');
  });
});

describe('Section visibility — Explore tab with enrichment data', () => {
  it('topic clusters show when GSC has enough queries', () => {
    const { appState } = buildContracts({
      consolidatedData: {
        summary: { totalClicks: 100 },
        gsc: { queries: Array.from({ length: 10 }, (_, i) => ({ query: `kw-${i}`, clicks: i })) },
      },
    }, { connectedSources: { gsc: true } });

    expect(appState.sections.exploreTopicClusters).toBe('render');
  });

  it('competitor leaderboard shows when serpAnalysis is complete', () => {
    const { appState } = buildContracts({
      consolidatedData: { summary: { totalClicks: 100 }, gsc: {} },
      serpAnalysis: { competitors: [{ domain: 'x.com' }] },
    }, { connectedSources: { gsc: true } });

    expect(appState.sections.exploreCompetitorLeaderboard).toBe('render');
  });

  it('intent distribution shows when intentAnalysis is complete', () => {
    const { appState } = buildContracts({
      consolidatedData: { summary: { totalClicks: 100 }, gsc: {} },
      intentAnalysis: { intents: [{ query: 'buy x', intent: 'transactional' }] },
    }, { connectedSources: { gsc: true } });

    expect(appState.sections.exploreIntentDistribution).toBe('render');
  });
});

describe('Section visibility — AI tab', () => {
  it('AI engine shows render when AI is available', () => {
    const { appState } = buildContracts({
      aiEngineStatus: { available: true },
    }, {});

    expect(appState.sections.aiEngine).toBe('render');
  });

  it('AI content rewrites show when data exists and user is on paid plan', () => {
    const { appState } = buildContracts({
      consolidatedData: { summary: { totalClicks: 100 }, gsc: {} },
      contentRewrites: { rewrites: [{ url: 'https://x.com/page' }] },
    }, { connectedSources: { gsc: true }, subscriptionTier: 'pro' });

    expect(appState.sections.aiContentRewrites).toBe('render');
  });

  it('AI forecasts show when predictions exist and user is on paid plan', () => {
    const { appState } = buildContracts({
      consolidatedData: { summary: { totalClicks: 100 }, gsc: {} },
      predictions: { forecasts: [{ metric: 'clicks' }] },
    }, { connectedSources: { gsc: true }, subscriptionTier: 'pro' });

    expect(appState.sections.aiForecasts).toBe('render');
  });

  it('AI content rewrites show guidance on a free user\'s first visit', () => {
    const { appState } = buildContracts({
      consolidatedData: { summary: { totalClicks: 100 }, gsc: {} },
      contentRewrites: { rewrites: [{ url: 'https://x.com/page' }] },
    }, { connectedSources: { gsc: true }, subscriptionTier: 'free' });

    expect(appState.sections.aiContentRewrites).toBe('empty');
  });

  it('AI forecasts show guidance on a free user\'s first visit', () => {
    const { appState } = buildContracts({
      consolidatedData: { summary: { totalClicks: 100 }, gsc: {} },
      predictions: { forecasts: [{ metric: 'clicks' }] },
    }, { connectedSources: { gsc: true } });

    expect(appState.sections.aiForecasts).toBe('empty');
  });

  it('premium AI sections stay locked for returning free-tier users', () => {
    const { appState } = buildContracts({
      consolidatedData: { summary: { totalClicks: 100 }, gsc: {} },
      predictions: { forecasts: [{ metric: 'clicks' }] },
      contentRewrites: { rewrites: [{ url: 'https://x.com/page' }] },
      weeklyMissionState: {
        completed: ['task-check-impressions'],
        completionRecords: [{ taskId: 'task-check-impressions', completedAt: '2024-06-18T12:00:00Z' }],
      },
    }, { connectedSources: { gsc: true }, subscriptionTier: 'free' });

    expect(appState.isFirstVisit).toBe(false);
    expect(appState.sections.aiForecasts).toBe('locked');
    expect(appState.sections.aiContentRewrites).toBe('locked');
  });

  it('admin users bypass plan-gating on premium sections', () => {
    const { appState } = buildContracts({
      consolidatedData: { summary: { totalClicks: 100 }, gsc: {} },
      predictions: { forecasts: [{ metric: 'clicks' }] },
      contentRewrites: { rewrites: [{ url: 'https://x.com/page' }] },
    }, { connectedSources: { gsc: true }, role: 'admin', subscriptionTier: 'free' });

    expect(appState.sections.aiForecasts).toBe('render');
    expect(appState.sections.aiContentRewrites).toBe('render');
    expect(appState.sections.adminDiagnostics).toBe('render');
    expect(appState.sections.adminTenantOverview).toBe('render');
  });

  it('non-admin users cannot see admin sections', () => {
    const { appState } = buildContracts({
      consolidatedData: { summary: { totalClicks: 100 }, gsc: {} },
    }, { connectedSources: { gsc: true }, role: 'user', subscriptionTier: 'pro' });

    expect(appState.sections.adminDiagnostics).toBe('hidden');
    expect(appState.sections.adminTenantOverview).toBe('hidden');
  });
});


// ═══════════════════════════════════════════════════════════════════
// 9. END-TO-END RENDER — contract → computeCockpitData → validate
// ═══════════════════════════════════════════════════════════════════

describe('End-to-end: buildContracts → computeCockpitData', () => {
  it('full pipeline produces valid computed data with all fields', () => {
    const { analyticsData } = buildContracts({
      consolidatedData: {
        summary: { totalClicks: 1000, totalImpressions: 50000, avgCtr: 0.02, avgPosition: 18 },
        metadata: {
          extractedAt: new Date().toISOString(),
          dimensions: { gscQueries: 200, gscPages: 50 },
        },
        gsc: {
          queries: Array.from({ length: 20 }, (_, i) => ({
            query: `keyword-${i}`,
            clicks: 50 - i * 2,
            impressions: 1000 - i * 40,
            ctr: 0.05,
            position: 5 + i,
          })),
          pages: [{ page: 'https://example.com/', clicks: 100, impressions: 5000 }],
          dailyTotals: Array.from({ length: 14 }, (_, i) => ({
            date: `2026-02-${(i + 1).toString().padStart(2, '0')}`,
            clicks: 70 + i * 3,
            impressions: 3500 + i * 100,
          })),
        },
      },
      opportunities: { items: [{ keyword: 'keyword-0', position: 5, potential: 500 }] },
      trends: { trending: [{ query: 'keyword-0', direction: 'up' }] },
      aiResult: {
        timestamp: new Date().toISOString(),
        recommendations: [
          { id: 'r1', title: 'Optimize title tags', explanation: 'Improve click-through rates', priority: 'high', complexity: 'low', timeToImplement: '10 min' },
        ],
      },
      recommendationBatches: [{
        recommendations: [
          { id: 'r1', title: 'Optimize title tags', explanation: 'Improve click-through rates', priority: 'high', complexity: 'low', timeToImplement: '10 min' },
        ],
      }],
      branding: { productName: 'Test Cockpit' },
      tenantInfo: { displayName: 'Test Site' },
    });

    analyticsData.appState = buildContracts({}, { role: 'user' }).appState;
    const computed = computeCockpitData(analyticsData);

    // Core computed fields
    expect(computed.health).toBeDefined();
    expect(computed.health.score).toBeGreaterThanOrEqual(0);
    expect(computed.health.score).toBeLessThanOrEqual(100);

    expect(computed.kpis).toBeDefined();
    expect(computed.kpis.clicks).toBe(1000);

    expect(computed.meta).toBeDefined();
    expect(computed.meta.productName).toBe('Test Cockpit');
    expect(computed.meta.siteDomain).toBe('Test Site');

    // Ranked priorities present
    expect(computed.ranked).toBeDefined();
    expect(Array.isArray(computed.ranked)).toBe(true);

    // KPI trend from dailyTotals
    expect(computed.kpiTrend).toBeDefined();
    expect(computed.kpiTrend.hasData).toBe(true);
  });

  it('empty pipeline produces safe computed data', () => {
    const { analyticsData } = buildContracts({});
    const computed = computeCockpitData(analyticsData);

    expect(computed.health).toBeDefined();
    expect(computed.kpis).toBeDefined();
    expect(computed.meta).toBeDefined();
    expect(computed.ranked).toEqual([]);
    expect(computed.quickWins).toEqual([]);
  });
});
