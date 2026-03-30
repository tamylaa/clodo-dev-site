/**
 * AI View Section Gating — Tests
 *
 * Verifies that premium AI sections respect appState.sections visibility.
 * When appState.sections marks a section as 'locked', the AI view must
 * show an upgrade prompt instead of the full content.
 *
 * Covers:
 * - aiContentRewrites locked → shows upgrade prompt
 * - aiForecasts locked → shows upgrade prompt
 * - aiContentDepth locked → shows upgrade prompt
 * - aiSchemaGenerator locked → shows upgrade prompt
 * - All sections render normally when state is 'render'
 * - Backwards compat: all sections render when appState is null
 */

import { describe, it, expect, vi } from 'vitest';

vi.mock('../../src/extractors/content-analyzer.mjs', async (importOriginal) => {
  const orig = await importOriginal().catch(() => ({}));
  return {
    mergeContentWithPerformance: orig.mergeContentWithPerformance || ((pages) => pages || []),
  };
});

import { buildContracts } from '../../src/contracts/index.mjs';
import { computeCockpitData, renderCockpit } from '../../src/visualization/cockpit/cockpit-renderer.mjs';

const SAMPLE_CONSOLIDATED = {
  timestamp: new Date().toISOString(),
  period: { start: '2024-01-01', end: '2024-01-07' },
  summary: { totalClicks: 100, totalImpressions: 5000, avgCTR: 0.02, avgPosition: 8 },
  metadata: { connectedPlatforms: ['gsc'], dimensions: { gscQueries: 10 } },
};

function renderWithTier(tier, options = {}) {
  const weeklyMissionState = options.firstVisit
    ? null
    : { completed: ['seed-task'] };
  const { analyticsData, appState } = buildContracts(
    { consolidatedData: SAMPLE_CONSOLIDATED, aiEngineStatus: { available: true }, weeklyMissionState },
    { role: 'user', isAuthenticated: true, subscriptionTier: tier }
  );
  // Attach appState to analyticsData so computeCockpitData can pass it through
  analyticsData.appState = appState;
  const html = renderCockpit(analyticsData);
  return { html, appState };
}

describe('AI view — premium section gating', () => {
  it('free tier: aiContentRewrites is locked', () => {
    const { appState } = renderWithTier('free');
    expect(appState.sections.aiContentRewrites).toBe('locked');
  });

  it('free tier: aiForecasts is locked', () => {
    const { appState } = renderWithTier('free');
    expect(appState.sections.aiForecasts).toBe('locked');
  });

  it('free tier: aiContentDepth is locked', () => {
    const { appState } = renderWithTier('free');
    expect(appState.sections.aiContentDepth).toBe('locked');
  });

  it('free tier: aiSchemaGenerator is locked', () => {
    const { appState } = renderWithTier('free');
    expect(appState.sections.aiSchemaGenerator).toBe('locked');
  });

  it('free tier: locked sections show upgrade prompt in HTML', () => {
    const { html } = renderWithTier('free');
    // At least one locked section should render an upgrade prompt
    expect(html).toContain('🔒');
    expect(html).toContain('Upgrade to');
  });

  it('pro tier: premium AI sections are not locked', () => {
    const { appState } = renderWithTier('pro');
    expect(appState.sections.aiContentRewrites).not.toBe('locked');
    expect(appState.sections.aiForecasts).not.toBe('locked');
    expect(appState.sections.aiContentDepth).not.toBe('locked');
    expect(appState.sections.aiSchemaGenerator).not.toBe('locked');
  });

  it('pro tier: HTML does not contain locked prompts for AI sections', () => {
    const { html } = renderWithTier('pro');
    // The only 🔒 should NOT be in AI premium sections
    // We can't assert zero 🔒 (other sections might be locked), but we can check
    // that the upgrade text for AI sections is absent
    expect(html).not.toContain('Content Rewrites requires a Pro plan');
    expect(html).not.toContain('Schema Markup Generator requires a Pro plan');
    expect(html).not.toContain('Content Depth Analysis requires a Pro plan');
    expect(html).not.toContain('AI Forecasting requires a Pro plan');
  });

  it('backwards compat: renders normally when appState not attached', () => {
    const { analyticsData } = buildContracts(
      { consolidatedData: SAMPLE_CONSOLIDATED, aiEngineStatus: { available: true } },
      { role: 'admin', isAuthenticated: true }
    );
    // Don't attach appState → should fall back to rendering everything
    const html = renderCockpit(analyticsData);
    expect(html).toContain('Content Rewrites');
    expect(html).toContain('AI Visitor Forecasts');
  });
});

describe('AI view — admin bypasses premium gating', () => {
  it('admin role: premium sections are not locked regardless of tier', () => {
    const { analyticsData, appState } = buildContracts(
      { consolidatedData: SAMPLE_CONSOLIDATED, aiEngineStatus: { available: true } },
      { role: 'admin', isAuthenticated: true, subscriptionTier: 'free' }
    );
    // Admin bypasses tier gating
    expect(appState.sections.aiContentRewrites).not.toBe('locked');
    expect(appState.sections.aiForecasts).not.toBe('locked');
  });
});
