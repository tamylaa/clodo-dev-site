/**
 * Tests for the contracts system — AnalyticsData, AppState, and Factory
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
// ANALYTICS DATA DEFAULTS
// ═══════════════════════════════════════════════════════════════════

describe('defaultAnalyticsData', () => {
  it('should return a fully-populated object with no undefined fields', () => {
    const d = defaultAnalyticsData();
    expect(d).toBeDefined();
    expect(d.consolidatedData).toBeDefined();
    expect(d.consolidatedData.summary).toBeDefined();
    expect(d.consolidatedData.metadata).toBeDefined();
    expect(d.consolidatedData.summary.totalClicks).toBe(0);
    expect(d.consolidatedData.summary.totalImpressions).toBe(0);
    expect(d.consolidatedData.summary.trafficTrend).toBe('stable');
    expect(d.consolidatedData.metadata.sourceCount).toBe(0);
    expect(d.consolidatedData.metadata.dimensions.gscQueries).toBe(0);
  });

  it('should have null for analysis modules', () => {
    const d = defaultAnalyticsData();
    expect(d.opportunities).toBeNull();
    expect(d.trends).toBeNull();
    expect(d.clusters).toBeNull();
    expect(d.anomalyResults).toBeNull();
    expect(d.predictions).toBeNull();
    expect(d.aiResult).toBeNull();
  });

  it('should have empty arrays for lists', () => {
    const d = defaultAnalyticsData();
    expect(d.recommendationBatches).toEqual([]);
  });

  it('should have default branding and injections', () => {
    const d = defaultAnalyticsData();
    expect(d.branding.productName).toBe('Visibility Engine');
    expect(d.injections.afterHeader).toBe('');
    expect(d.injections.beforeBody).toBe('');
  });
});


// ═══════════════════════════════════════════════════════════════════
// APP STATE DEFAULTS
// ═══════════════════════════════════════════════════════════════════

describe('defaultAppState', () => {
  it('should return a complete state object', () => {
    const s = defaultAppState();
    expect(s.userRole).toBe('viewer');
    expect(s.isAuthenticated).toBe(false);
    expect(s.subscriptionTier).toBe('free');
    expect(s.isFirstVisit).toBe(true);
    expect(s.pipeline).toBeNull();
  });

  it('should have all data sources off', () => {
    const s = defaultAppState();
    expect(s.dataSources.gsc).toBe(false);
    expect(s.dataSources.bing).toBe(false);
    expect(s.dataSources.ai).toBe(false);
  });

  it('should have all enrichment modules idle', () => {
    const s = defaultAppState();
    expect(s.enrichment.opportunities).toBe('idle');
    expect(s.enrichment.trends).toBe('idle');
    expect(s.enrichment.anomalies).toBe('idle');
  });

  it('should have all sections hidden by default', () => {
    const s = defaultAppState();
    // defaultAppState is the raw default shape (not derived via factory) —
    // all section keys seed to 'hidden' until deriveSections assigns state.
    expect(s.sections.pulseKPIs).toBe('hidden');
    expect(s.sections.exploreIndexing).toBe('hidden');
    expect(s.sections.aiEngine).toBe('hidden');
  });
});


// ═══════════════════════════════════════════════════════════════════
// createAnalyticsData FACTORY
// ═══════════════════════════════════════════════════════════════════

describe('createAnalyticsData', () => {
  it('should return defaults for empty input', () => {
    const d = createAnalyticsData();
    expect(d.consolidatedData.summary.totalClicks).toBe(0);
    expect(d.branding.productName).toBe('Visibility Engine');
    expect(d.recommendationBatches).toEqual([]);
  });

  it('should return defaults for null input', () => {
    const d = createAnalyticsData(null);
    expect(d.consolidatedData).toBeDefined();
    expect(d.consolidatedData.summary.totalClicks).toBe(0);
  });

  it('should merge raw consolidatedData onto defaults', () => {
    const d = createAnalyticsData({
      consolidatedData: {
        summary: { totalClicks: 500, totalImpressions: 8000 },
      },
    });
    expect(d.consolidatedData.summary.totalClicks).toBe(500);
    expect(d.consolidatedData.summary.totalImpressions).toBe(8000);
    // Defaults should still be present
    expect(d.consolidatedData.summary.trafficTrend).toBe('stable');
    expect(d.consolidatedData.summary.topQueries).toEqual([]);
  });

  it('should deep-merge metadata dimensions', () => {
    const d = createAnalyticsData({
      consolidatedData: {
        metadata: { dimensions: { gscQueries: 150 } },
      },
    });
    expect(d.consolidatedData.metadata.dimensions.gscQueries).toBe(150);
    expect(d.consolidatedData.metadata.dimensions.gscPages).toBe(0);
  });

  it('should back-fill extractedAt from cachedAt', () => {
    const d = createAnalyticsData({
      consolidatedData: {
        cachedAt: '2024-01-15T10:00:00.000Z',
      },
    });
    expect(d.consolidatedData.metadata.extractedAt).toBe('2024-01-15T10:00:00.000Z');
  });

  it('should back-fill extractedAt from timestamp', () => {
    const d = createAnalyticsData({
      consolidatedData: {
        timestamp: '2024-06-01T12:00:00.000Z',
      },
    });
    expect(d.consolidatedData.metadata.extractedAt).toBe('2024-06-01T12:00:00.000Z');
  });

  it('should prefer extractedAt over cachedAt', () => {
    const d = createAnalyticsData({
      consolidatedData: {
        metadata: { extractedAt: '2024-01-01T00:00:00Z' },
        cachedAt: '2024-02-01T00:00:00Z',
      },
    });
    expect(d.consolidatedData.metadata.extractedAt).toBe('2024-01-01T00:00:00Z');
  });

  it('should pass through analysis modules', () => {
    const opps = { stats: { totalPotentialClicks: 200 } };
    const d = createAnalyticsData({ opportunities: opps });
    expect(d.opportunities).toBe(opps);
    expect(d.trends).toBeNull();
  });

  it('should merge aiEngineStatus onto defaults', () => {
    const d = createAnalyticsData({
      aiEngineStatus: { available: true, enabled: true },
    });
    expect(d.aiEngineStatus.available).toBe(true);
    expect(d.aiEngineStatus.enabled).toBe(true);
    expect(d.aiEngineStatus.capabilities).toEqual([]);
  });

  it('should merge branding', () => {
    const d = createAnalyticsData({ branding: { productName: 'My Tool' } });
    expect(d.branding.productName).toBe('My Tool');
  });

  it('should handle gscSummary fallback', () => {
    const d = createAnalyticsData({
      consolidatedData: {
        gscSummary: { totalClicks: 100, totalImpressions: 5000 },
      },
    });
    expect(d.consolidatedData.summary.totalClicks).toBe(100);
    expect(d.consolidatedData.summary.totalImpressions).toBe(5000);
  });
});


// ═══════════════════════════════════════════════════════════════════
// createAppState FACTORY
// ═══════════════════════════════════════════════════════════════════

describe('createAppState', () => {
  it('should detect data sources from consolidated data', () => {
    const data = createAnalyticsData({
      consolidatedData: { summary: { totalClicks: 10 } },
    });
    const state = createAppState({ role: 'user', isAuthenticated: true }, data);
    expect(state.dataSources.gsc).toBe(true);
    expect(state.dataSources.bing).toBe(false);
  });

  it('should detect bing data source', () => {
    const data = createAnalyticsData({
      consolidatedData: { bing: { queries: [] } },
    });
    const state = createAppState({}, data);
    expect(state.dataSources.bing).toBe(true);
  });

  it('should detect AI availability from aiResult', () => {
    const data = createAnalyticsData({
      aiResult: { recommendations: [{ id: '1', title: 'test' }] },
    });
    const state = createAppState({}, data);
    expect(state.dataSources.ai).toBe(true);
  });

  it('should set role from context', () => {
    const data = createAnalyticsData();
    const state = createAppState({ role: 'admin' }, data);
    expect(state.userRole).toBe('admin');
    expect(state.pipeline).toBe('admin');
  });

  it('should default to user role when authenticated', () => {
    const data = createAnalyticsData();
    const state = createAppState({ isAuthenticated: true }, data);
    expect(state.userRole).toBe('user');
  });

  it('should derive enrichment status from data', () => {
    const data = createAnalyticsData({
      opportunities: { stats: {} },
      trends: { sparklines: [] },
    });
    const state = createAppState({}, data);
    expect(state.enrichment.opportunities).toBe('complete');
    expect(state.enrichment.trends).toBe('complete');
    expect(state.enrichment.anomalies).toBe('idle');
  });

  it('should show pulse sections when GSC is available', () => {
    const data = createAnalyticsData({
      consolidatedData: {
        summary: { totalClicks: 100, totalImpressions: 5000 },
        gsc: { dailyTotals: Array(14).fill({ date: '2024-01-01', clicks: 10 }) },
      },
    });
    const state = createAppState({}, data);
    expect(state.sections.pulseKPIs).toBe('render');
    expect(state.sections.pulseHealthScore).toBe('render');
    expect(state.sections.pulseTrafficTrend).toBe('render');
  });

  it('should show empty for enrichment sections when GSC is connected but no enrichment', () => {
    const data = createAnalyticsData({
      consolidatedData: { summary: { totalClicks: 50 } },
    });
    const state = createAppState({}, data);
    expect(state.sections.exploreIndexing).toBe('empty');
    expect(state.sections.exploreCompetitorLeaderboard).toBe('empty');
    expect(state.sections.pulseAlertBanner).toBe('empty');
  });

  it('should show render for indexing when data is available', () => {
    const data = createAnalyticsData({
      consolidatedData: { summary: { totalClicks: 50 } },
      indexingResults: { summary: { indexed: 100 } },
    });
    const state = createAppState({}, data);
    expect(state.sections.exploreIndexing).toBe('render');
  });

  it('should detect returning user from weekly mission state', () => {
    const data = createAnalyticsData({
      weeklyMissionState: {
        completed: ['task-1'],
        completionRecords: [{ taskId: 'task-1', completedAt: '2024-01-10T00:00:00Z' }],
      },
    });
    const state = createAppState({}, data);
    expect(state.isReturning).toBe(true);
    expect(state.isFirstVisit).toBe(false);
  });

  it('should allow data source overrides', () => {
    const data = createAnalyticsData();
    const state = createAppState({
      connectedSources: { gsc: true, bing: true },
    }, data);
    expect(state.dataSources.gsc).toBe(true);
    expect(state.dataSources.bing).toBe(true);
  });
});


// ═══════════════════════════════════════════════════════════════════
// buildContracts — ONE-CALL FACTORY
// ═══════════════════════════════════════════════════════════════════

describe('buildContracts', () => {
  it('should return both analyticsData and appState', () => {
    const { analyticsData, appState } = buildContracts();
    expect(analyticsData).toBeDefined();
    expect(appState).toBeDefined();
    expect(analyticsData.consolidatedData.summary.totalClicks).toBe(0);
    expect(appState.userRole).toBe('viewer');
  });

  it('should produce consistent data across both outputs', () => {
    const { analyticsData, appState } = buildContracts(
      { consolidatedData: { summary: { totalClicks: 200 } } },
      { role: 'admin' }
    );
    expect(analyticsData.consolidatedData.summary.totalClicks).toBe(200);
    expect(appState.userRole).toBe('admin');
    expect(appState.dataSources.gsc).toBe(true);
    expect(appState.sections.pulseKPIs).toBe('render');
  });

  it('should handle full user pipeline scenario', () => {
    const { analyticsData, appState } = buildContracts(
      {
        consolidatedData: {
          summary: { totalClicks: 312, totalImpressions: 7501 },
          gsc: {
            queries: [{ query: 'test', clicks: 10, impressions: 100 }],
            dailyTotals: Array(28).fill({ date: '2024-01-01', clicks: 11 }),
          },
        },
        aiResult: {
          timestamp: new Date().toISOString(),
          recommendations: [{ id: '1', title: 'Fix titles' }],
        },
        aiEngineStatus: { available: true, enabled: true },
      },
      {
        role: 'user',
        isAuthenticated: true,
        email: 'test@example.com',
        pipeline: 'user-oauth',
      }
    );

    expect(analyticsData.consolidatedData.summary.totalClicks).toBe(312);
    expect(appState.dataSources.gsc).toBe(true);
    expect(appState.dataSources.ai).toBe(true);
    expect(appState.enrichment.aiRecommendations).toBe('complete');
    expect(appState.sections.pulseKPIs).toBe('render');
    expect(appState.sections.pulseTrafficTrend).toBe('render');
    expect(appState.sections.exploreKeywordTable).toBe('render');
    expect(appState.sections.aiEngine).toBe('render');
    // Enrichment not run yet
    expect(appState.sections.exploreIndexing).toBe('empty');
    expect(appState.sections.exploreCompetitorLeaderboard).toBe('empty');
  });

  it('should never have undefined fields in analyticsData', () => {
    const { analyticsData } = buildContracts();
    // Check every top-level field
    for (const [key, value] of Object.entries(analyticsData)) {
      expect(value, `analyticsData.${key} should not be undefined`).not.toBeUndefined();
    }
    // Check nested consolidatedData
    for (const [key, value] of Object.entries(analyticsData.consolidatedData)) {
      expect(value, `consolidatedData.${key} should not be undefined`).not.toBeUndefined();
    }
    for (const [key, value] of Object.entries(analyticsData.consolidatedData.summary)) {
      expect(value, `summary.${key} should not be undefined`).not.toBeUndefined();
    }
    for (const [key, value] of Object.entries(analyticsData.consolidatedData.metadata)) {
      expect(value, `metadata.${key} should not be undefined`).not.toBeUndefined();
    }
  });

  it('should never have undefined fields in appState', () => {
    const { appState } = buildContracts();
    for (const [key, value] of Object.entries(appState)) {
      expect(value, `appState.${key} should not be undefined`).not.toBeUndefined();
    }
    for (const [key, value] of Object.entries(appState.dataSources)) {
      expect(value, `dataSources.${key} should not be undefined`).not.toBeUndefined();
    }
    for (const [key, value] of Object.entries(appState.enrichment)) {
      expect(value, `enrichment.${key} should not be undefined`).not.toBeUndefined();
    }
    for (const [key, value] of Object.entries(appState.sections)) {
      expect(value, `sections.${key} should not be undefined`).not.toBeUndefined();
    }
  });
});
