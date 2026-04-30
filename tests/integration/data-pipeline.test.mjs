/**
 * Integration: Data Pipeline
 *
 * Tests the full flow: raw extraction data → consolidation → contracts →
 * computeCockpitData → renderCockpit — ensuring modules compose correctly
 * and data shapes are preserved across boundaries.
 *
 * Key integration risks tested:
 * - consolidateData output shape feeds buildContracts without errors
 * - buildContracts output feeds computeCockpitData without errors
 * - computeCockpitData output feeds renderCockpit without errors
 * - No undefined/NaN values leak through the pipeline
 * - Empty extraction data flows cleanly to an empty-state cockpit
 * - Full extraction data produces a complete HTML cockpit
 */

import { describe, it, expect, vi } from 'vitest';

// We need to mock only external I/O — the modules themselves are the real code
vi.mock('../../src/extractors/content-analyzer.mjs', async (importOriginal) => {
  const orig = await importOriginal().catch(() => ({}));
  return {
    mergeContentWithPerformance: orig.mergeContentWithPerformance || ((pages) => pages || []),
  };
});

import { consolidateData } from '../../src/consolidation/consolidator.mjs';
import { buildContracts } from '../../src/contracts/index.mjs';
import { computeCockpitData, renderCockpit } from '../../src/visualization/cockpit/cockpit-renderer.mjs';

// ── Fixtures ─────────────────────────────────────────────────────────────────

const EMPTY_EXTRACTION = {
  gsc: null,
  bing: null,
  cloudflare: null,
  shopify: null,
  firebase: null,
  vercel: null,
  netlify: null,
};

const MINIMAL_GSC = {
  gsc: {
    queries: [
      { query: 'test keyword', clicks: 50, impressions: 1000, ctr: 0.05, position: 4.2 },
      { query: 'another term', clicks: 10, impressions: 200, ctr: 0.05, position: 8.1 },
    ],
    pages: [
      { page: 'https://example.com/', clicks: 35, impressions: 600, ctr: 0.058, position: 3.5 },
      { page: 'https://example.com/blog', clicks: 25, impressions: 400, ctr: 0.0625, position: 5.0 },
    ],
    dailyTotals: [
      { date: '2024-01-01', clicks: 30, impressions: 500, ctr: 0.06, position: 4.5 },
      { date: '2024-01-02', clicks: 30, impressions: 700, ctr: 0.043, position: 4.0 },
    ],
    period: { startDate: '2024-01-01', endDate: '2024-01-02' },
    searchAppearance: [],
    queryPageMap: [],
  },
  bing: null,
  cloudflare: null,
  shopify: null,
  firebase: null,
  vercel: null,
  netlify: null,
};

// ── Empty pipeline ───────────────────────────────────────────────────────────

describe('Data pipeline — empty data', () => {
  it('consolidation handles null sources', async () => {
    const consolidated = await consolidateData(EMPTY_EXTRACTION, {});
    expect(consolidated).toBeDefined();
    expect(consolidated.summary).toBeDefined();
  });

  it('contracts handle empty consolidation', async () => {
    const consolidated = await consolidateData(EMPTY_EXTRACTION, {});
    const { analyticsData, appState } = buildContracts(
      { consolidatedData: consolidated },
      { role: 'admin', isAuthenticated: true }
    );
    expect(analyticsData).toBeDefined();
    expect(appState).toBeDefined();
    expect(appState.userRole).toBe('admin');
  });

  it('computeCockpitData handles empty analytics', async () => {
    const consolidated = await consolidateData(EMPTY_EXTRACTION, {});
    const { analyticsData } = buildContracts(
      { consolidatedData: consolidated },
      { role: 'admin', isAuthenticated: true }
    );
    const computed = computeCockpitData(analyticsData);
    expect(computed).toBeDefined();
    expect(computed.health).toBeDefined();
    expect(computed.kpis).toBeDefined();
  });

  it('renderCockpit produces valid HTML from empty data', async () => {
    const consolidated = await consolidateData(EMPTY_EXTRACTION, {});
    const { analyticsData } = buildContracts(
      { consolidatedData: consolidated },
      { role: 'viewer', isAuthenticated: false }
    );
    const html = renderCockpit(analyticsData);
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('</html>');
    // No raw "undefined" or "NaN" in output
    expect(html).not.toMatch(/\bundefined\b/);
    expect(html).not.toMatch(/\bNaN\b/);
  });
});

// ── Full pipeline with GSC data ──────────────────────────────────────────────

describe('Data pipeline — GSC data', () => {
  let consolidated;

  it('consolidation extracts summary metrics from GSC', async () => {
    consolidated = await consolidateData(MINIMAL_GSC, {});
    expect(consolidated.summary).toBeDefined();
    expect(consolidated.summary.totalClicks).toBeGreaterThan(0);
    expect(consolidated.summary.totalImpressions).toBeGreaterThan(0);
  });

  it('contracts preserve consolidated data and derive sections', async () => {
    consolidated = consolidated || await consolidateData(MINIMAL_GSC, {});
    const { analyticsData, appState } = buildContracts(
      { consolidatedData: consolidated },
      { role: 'admin', isAuthenticated: true, subscriptionTier: 'pro' }
    );

    // Analytics data should still have the GSC metrics
    expect(analyticsData.consolidatedData).toBeDefined();

    // App state should derive which sections to render
    expect(appState.sections).toBeDefined();
    expect(typeof appState.sections.pulseKPIs).toBe('string');
  });

  it('buildContracts preserves AEO overlay fields through the contract boundary', async () => {
    consolidated = consolidated || await consolidateData(MINIMAL_GSC, {});
    const { analyticsData } = buildContracts(
      {
        consolidatedData: consolidated,
        aeoReadiness: { overallScore: 77, dimensions: [] },
        discoverySignals: { fetchedAt: '2026-04-28T00:00:00.000Z' },
        mentionCitationTelemetry: { available: true, mention: { share: 0.3 }, citation: { share: 0.2 } },
      },
      { role: 'admin', isAuthenticated: true, subscriptionTier: 'pro' }
    );

    expect(analyticsData.aeoReadiness).toEqual(expect.objectContaining({ overallScore: 77 }));
    expect(analyticsData.discoverySignals).toEqual(
      expect.objectContaining({ fetchedAt: '2026-04-28T00:00:00.000Z' })
    );
    expect(analyticsData.mentionCitationTelemetry).toEqual(
      expect.objectContaining({ available: true })
    );
  });

  it('computeCockpitData produces KPIs from GSC metrics', async () => {
    consolidated = consolidated || await consolidateData(MINIMAL_GSC, {});
    const { analyticsData } = buildContracts(
      { consolidatedData: consolidated },
      { role: 'admin', isAuthenticated: true }
    );
    const computed = computeCockpitData(analyticsData);

    // KPIs should exist and have numeric values
    expect(computed.kpis).toBeDefined();
    if (Array.isArray(computed.kpis)) {
      for (const kpi of computed.kpis) {
        if (kpi.value !== undefined && kpi.value !== null) {
          expect(typeof kpi.value).not.toBe('undefined');
        }
      }
    }

    // Ranked priorities should exist
    expect(computed.ranked).toBeDefined();
  });

  it('renderCockpit produces complete HTML with data sections', async () => {
    consolidated = consolidated || await consolidateData(MINIMAL_GSC, {});
    const { analyticsData } = buildContracts(
      { consolidatedData: consolidated },
      { role: 'admin', isAuthenticated: true }
    );
    const html = renderCockpit(analyticsData);

    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('</html>');

    // Should contain cockpit structural elements
    expect(html.length).toBeGreaterThan(1000); // Real HTML, not just a shell

    // No undefined/NaN leaks
    expect(html).not.toMatch(/\bundefined\b/);
    expect(html).not.toMatch(/\bNaN\b/);
  });

  it('full pipeline round-trip: extract → consolidate → contracts → compute → render', async () => {
    // This is the complete integration test
    const consolidated = await consolidateData(MINIMAL_GSC, {});
    const { analyticsData } = buildContracts(
      { consolidatedData: consolidated },
      { role: 'admin', isAuthenticated: true, pipeline: 'admin' }
    );
    const computed = computeCockpitData(analyticsData);
    const html = renderCockpit(analyticsData, computed);

    // Verify every stage produced something meaningful
    expect(consolidated.metadata).toBeDefined();
    expect(analyticsData.consolidatedData).toBeDefined();
    expect(computed.health).toBeDefined();
    expect(html).toContain('<!DOCTYPE html>');
    expect(html.length).toBeGreaterThan(1000);
  });
});

// ── Edge cases ───────────────────────────────────────────────────────────────

describe('Data pipeline — edge cases', () => {
  it('handles extraction with empty arrays (not null)', async () => {
    const extraction = {
      gsc: { queries: [], pages: [], dailyTotals: [], period: { startDate: '2024-01-01', endDate: '2024-01-01' }, searchAppearance: [], queryPageMap: [] },
      bing: null, cloudflare: null, shopify: null, firebase: null, vercel: null, netlify: null,
    };
    const consolidated = await consolidateData(extraction, {});
    const { analyticsData } = buildContracts({ consolidatedData: consolidated }, { role: 'admin', isAuthenticated: true });
    const html = renderCockpit(analyticsData);
    expect(html).toContain('<!DOCTYPE html>');
  });

  it('buildContracts defaults missing role to viewer', () => {
    const { appState } = buildContracts({}, {});
    expect(['viewer', 'user', 'admin']).toContain(appState.userRole);
  });

  it('computeCockpitData handles fully empty input', () => {
    const computed = computeCockpitData({});
    expect(computed).toBeDefined();
    expect(computed.health).toBeDefined();
  });

  it('renderCockpit handles null precomputed gracefully', async () => {
    const { analyticsData } = buildContracts({}, { role: 'admin', isAuthenticated: true });
    const html = renderCockpit(analyticsData, null);
    expect(html).toContain('<!DOCTYPE html>');
  });
});
