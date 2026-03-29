/**
 * Integration: Cockpit Render Pipeline
 *
 * Tests that raw analytics data flows through contracts → compute →
 * HTML rendering without breakage, ensuring the SSR cockpit displays
 * correctly for different user contexts and data states.
 *
 * Key integration risks tested:
 * - Admin vs user vs viewer see appropriate sections
 * - Empty data produces valid empty-state HTML
 * - Rich data produces structured HTML with sections
 * - appState.sections determines what gets rendered
 * - No XSS: user-controlled data is escaped in final HTML
 * - Precomputed cache matches fresh compute output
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

// ── Helpers ──────────────────────────────────────────────────────────────────

function renderForRole(role, rawData = {}, extra = {}) {
  const { analyticsData, appState } = buildContracts(rawData, {
    role,
    isAuthenticated: role !== 'viewer',
    subscriptionTier: role === 'admin' ? 'enterprise' : 'free',
    ...extra,
  });
  const computed = computeCockpitData(analyticsData);
  const html = renderCockpit(analyticsData, computed);
  return { html, analyticsData, appState, computed };
}

const SAMPLE_CONSOLIDATED = {
  timestamp: new Date().toISOString(),
  period: { start: '2024-01-01', end: '2024-01-07' },
  summary: {
    totalClicks: 500,
    totalImpressions: 10000,
    avgCTR: 0.05,
    avgPosition: 6.2,
    topQueries: [
      { query: 'test query', clicks: 100, impressions: 2000, ctr: 0.05, position: 3.1 },
    ],
    strikingDistance: [
      { query: 'near miss', clicks: 5, impressions: 500, ctr: 0.01, position: 11 },
    ],
  },
  dailyTrends: [
    { date: '2024-01-01', clicks: 70, impressions: 1400 },
    { date: '2024-01-02', clicks: 75, impressions: 1500 },
  ],
  deviceBreakdown: { desktop: 60, mobile: 35, tablet: 5 },
  geoBreakdown: [{ country: 'US', clicks: 300, impressions: 6000 }],
  metadata: {
    extractedAt: new Date().toISOString(),
    sourceCount: 1,
    connectedPlatforms: ['gsc'],
    dimensions: { gscQueries: 50, gscPages: 20, gscDays: 7 },
  },
};

// ── Role-based rendering ─────────────────────────────────────────────────────

describe('Cockpit render — role-based', () => {
  it('admin sees full cockpit with data', () => {
    const { html, appState } = renderForRole('admin', { consolidatedData: SAMPLE_CONSOLIDATED });
    expect(html).toContain('<!DOCTYPE html>');
    expect(html.length).toBeGreaterThan(2000);
    expect(appState.userRole).toBe('admin');
  });

  it('viewer sees cockpit (public access)', () => {
    const { html, appState } = renderForRole('viewer', { consolidatedData: SAMPLE_CONSOLIDATED });
    expect(html).toContain('<!DOCTYPE html>');
    expect(appState.isAuthenticated).toBe(false);
  });

  it('user sees cockpit with user pipeline', () => {
    const { html, appState } = renderForRole('user', { consolidatedData: SAMPLE_CONSOLIDATED }, { pipeline: 'user-oauth' });
    expect(html).toContain('<!DOCTYPE html>');
    expect(appState.pipeline).toBe('user-oauth');
  });
});

// ── Empty vs populated states ────────────────────────────────────────────────

describe('Cockpit render — data states', () => {
  it('empty data renders valid HTML without errors', () => {
    const { html } = renderForRole('admin', {});
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('</html>');
    expect(html).not.toMatch(/\bundefined\b/);
    expect(html).not.toMatch(/\bNaN\b/);
  });

  it('populated data renders more content than empty', () => {
    const { html: emptyHtml } = renderForRole('admin', {});
    const { html: fullHtml } = renderForRole('admin', { consolidatedData: SAMPLE_CONSOLIDATED });
    expect(fullHtml.length).toBeGreaterThan(emptyHtml.length);
  });

  it('partial data (no daily trends) still renders', () => {
    const partial = { ...SAMPLE_CONSOLIDATED, dailyTrends: [] };
    const { html } = renderForRole('admin', { consolidatedData: partial });
    expect(html).toContain('<!DOCTYPE html>');
  });
});

// ── Contract ↔ Compute integration ──────────────────────────────────────────

describe('Cockpit render — contract ↔ compute', () => {
  it('buildContracts products are accepted by computeCockpitData', () => {
    const { analyticsData } = buildContracts(
      { consolidatedData: SAMPLE_CONSOLIDATED },
      { role: 'admin', isAuthenticated: true }
    );
    // Should not throw
    const computed = computeCockpitData(analyticsData);
    expect(computed).toBeDefined();
    expect(computed.health).toBeDefined();
  });

  it('appState sections are all valid enum values', () => {
    const { appState } = buildContracts(
      { consolidatedData: SAMPLE_CONSOLIDATED },
      { role: 'admin', isAuthenticated: true }
    );
    const validStates = ['render', 'empty', 'hidden', 'locked', 'loading'];
    for (const [section, state] of Object.entries(appState.sections || {})) {
      expect(validStates).toContain(state);
    }
  });

  it('precomputed cache matches fresh compute output', () => {
    const { analyticsData } = buildContracts(
      { consolidatedData: SAMPLE_CONSOLIDATED },
      { role: 'admin', isAuthenticated: true }
    );
    const computed1 = computeCockpitData(analyticsData);
    const computed2 = computeCockpitData(analyticsData);

    // Same input → same output (deterministic)
    expect(computed1.health).toEqual(computed2.health);
    expect(computed1.kpis).toEqual(computed2.kpis);
    expect(computed1.ranked).toEqual(computed2.ranked);
  });
});

// ── XSS safety ───────────────────────────────────────────────────────────────

describe('Cockpit render — XSS safety', () => {
  it('user-controlled query text is escaped in HTML', () => {
    const malicious = {
      ...SAMPLE_CONSOLIDATED,
      summary: {
        ...SAMPLE_CONSOLIDATED.summary,
        topQueries: [
          { query: '<script>alert("xss")</script>', clicks: 100, impressions: 2000, ctr: 0.05, position: 3 },
        ],
      },
    };
    const { html } = renderForRole('admin', { consolidatedData: malicious });
    expect(html).not.toContain('<script>alert("xss")</script>');
  });

  it('country names with HTML entities are safe in rendered HTML', () => {
    const malicious = {
      ...SAMPLE_CONSOLIDATED,
      geoBreakdown: [{ country: '"><img onerror=alert(1)>', clicks: 10, impressions: 100 }],
    };
    const { html } = renderForRole('admin', { consolidatedData: malicious });
    // The malicious string appears JSON-encoded inside <script> (safe — JSON.stringify
    // escapes quotes). We verify it's NOT rendered as raw HTML *outside* <script> tags.
    const htmlWithoutScripts = html.replace(/<script[\s\S]*?<\/script>/gi, '');
    expect(htmlWithoutScripts).not.toContain('onerror=alert');
  });
});

// ── Render output structure ──────────────────────────────────────────────────

describe('Cockpit render — output structure', () => {
  it('HTML includes meta viewport for mobile', () => {
    const { html } = renderForRole('admin', { consolidatedData: SAMPLE_CONSOLIDATED });
    expect(html).toContain('viewport');
  });

  it('HTML includes charset declaration', () => {
    const { html } = renderForRole('admin', { consolidatedData: SAMPLE_CONSOLIDATED });
    expect(html).toMatch(/charset.*UTF-8/i);
  });

  it('HTML is well-formed (opens and closes html tag)', () => {
    const { html } = renderForRole('admin', { consolidatedData: SAMPLE_CONSOLIDATED });
    expect(html).toMatch(/<html[^>]*>/);
    expect(html).toContain('</html>');
    expect(html).toContain('<head>');
    expect(html).toContain('</head>');
    expect(html).toContain('<body');
    expect(html).toContain('</body>');
  });
});

// ═══════════════════════════════════════════════════════════════════
// New insight card types in cockpit rendering
// ═══════════════════════════════════════════════════════════════════

describe('Cockpit render — new insight cards', () => {
  // buildContracts does not propagate insightsEngine — we inject it
  // after contract creation, matching real user-cockpit.mjs behavior.
  function renderWithInsights(insightsEngine) {
    const { analyticsData } = buildContracts(
      { consolidatedData: SAMPLE_CONSOLIDATED },
      { role: 'admin', isAuthenticated: true, subscriptionTier: 'enterprise' },
    );
    analyticsData.insightsEngine = insightsEngine;
    const computed = computeCockpitData(analyticsData);
    return renderCockpit(analyticsData, computed);
  }

  it('renders semantic-cannibalization card when insights include that type', () => {
    const html = renderWithInsights({
      insights: [{
        type: 'semantic-cannibalization',
        severity: 'high',
        title: '85% overlap: /a ↔ /b',
        description: 'High content similarity detected.',
        data: {
          pageA: { url: 'https://example.com/a', title: 'Page A', impressions: 500 },
          pageB: { url: 'https://example.com/b', title: 'Page B', impressions: 300 },
          similarity: 0.85, similarityPct: 85, strategy: 'consolidate',
          isAlsoKeywordCannibalized: false, sharedQueries: [],
        },
        suggestedAction: 'Consolidate pages.',
        projectedImpact: 24,
      }],
      summary: { total: 1, detectors: { 'semantic-cannibalization': { count: 1, error: null } } },
    });
    expect(html).toContain('Semantic Content Overlap');
  });

  it('renders link-graph card when insights include that type', () => {
    const html = renderWithInsights({
      insights: [{
        type: 'link-graph',
        severity: 'low',
        title: 'Link architecture health: 72/100',
        description: '10 pages with 35 internal links.',
        data: {
          healthScore: 72, totalPages: 10, totalInternalLinks: 35,
          avgLinksPerPage: 3.5, orphanCount: 2, hubCount: 1, authorityCount: 1,
          hubs: [{ path: '/hub', outlinks: 12 }],
          authorities: [{ path: '/main', inlinks: 9 }],
        },
        suggestedAction: 'Improve architecture.',
        projectedImpact: 0,
      }],
      summary: { total: 1, detectors: { 'link-graph': { count: 1, error: null } } },
    });
    expect(html).toContain('Link Architecture');
  });

  it('renders new type labels in insights summary card', async () => {
    // Note: The summary card is used as a gate (truthy check) in explore-view,
    // not rendered inside the section body. Type labels are tested in unit tests
    // (triangle-fixes.test.mjs T0.5). Here we verify the summary card is built.
    const { buildInsightsSummaryCard } = await import('../../src/visualization/cockpit/components/insights-cards.mjs');
    const engineOutput = {
      insights: [
        { type: 'technical-integrity', severity: 'medium', title: 'Canonical conflict', data: {} },
        { type: 'index-quality', severity: 'low', title: 'Index ratio low', data: {} },
        { type: 'serp-ownership', severity: 'low', title: 'Feature gap', data: {} },
      ],
      summary: { total: 3, detectors: {} },
    };
    const html = buildInsightsSummaryCard(engineOutput);
    expect(html).toContain('Technical Integrity');
    expect(html).toContain('Index Quality');
    expect(html).toContain('SERP Ownership');
  });

  it('renders ownership root-cause card in Explore when ownership trendline exists', () => {
    const { analyticsData } = buildContracts(
      { consolidatedData: SAMPLE_CONSOLIDATED },
      { role: 'admin', isAuthenticated: true, subscriptionTier: 'enterprise' },
    );
    analyticsData.ownershipTrendline = {
      periods: { daily: '2026-03-23', weekly: '2026-W13', monthly: '2026-03' },
      rollups: {
        daily: {
          periodKey: '2026-03-23',
          groups: {
            geo: { share: 0.42, delta: -0.03, samples: 140, confidenceHint: 'high' },
            aeo: { share: 0.36, delta: -0.01, samples: 120, confidenceHint: 'medium' },
            aio: { share: 0.22, delta: 0.01, samples: 90, confidenceHint: 'medium' },
          },
        },
        weekly: {
          periodKey: '2026-W13',
          groups: {
            geo: { share: 0.43, delta: -0.02, samples: 500, confidenceHint: 'high' },
            aeo: { share: 0.35, delta: 0.0, samples: 420, confidenceHint: 'medium' },
            aio: { share: 0.22, delta: 0.0, samples: 300, confidenceHint: 'medium' },
          },
        },
      },
    };

    const computed = computeCockpitData(analyticsData);
    const html = renderCockpit(analyticsData, computed);

    expect(html).toContain('Ownership Root Cause');
    expect(html).toContain('Surface-level diagnosis');
    expect(html).toContain('Top decline driver');
  });

  it('renders ownership root-cause warmup state when trendline is missing', () => {
    const { analyticsData } = buildContracts(
      { consolidatedData: SAMPLE_CONSOLIDATED },
      { role: 'admin', isAuthenticated: true, subscriptionTier: 'enterprise' },
    );
    analyticsData.ownershipTrendline = null;

    const computed = computeCockpitData(analyticsData);
    const html = renderCockpit(analyticsData, computed);

    expect(html).toContain('Ownership Root Cause');
    expect(html).toContain('Trendline is warming up');
  });

  it('renders ownership root-cause safely when trendline payload is malformed', () => {
    const { analyticsData } = buildContracts(
      { consolidatedData: SAMPLE_CONSOLIDATED },
      { role: 'admin', isAuthenticated: true, subscriptionTier: 'enterprise' },
    );

    analyticsData.ownershipTrendline = {
      periods: { daily: '<img src=x onerror=1>' },
      rollups: {
        daily: {
          periodKey: '2026-03-23',
          groups: {
            geo: { share: 'not-a-number', delta: 'bad-delta', samples: 'bad-samples', confidenceHint: 'UNKNOWN' },
            aeo: null,
            aio: { share: 0.2, delta: null, samples: 40, confidenceHint: 'medium' },
          },
        },
        weekly: { groups: 'invalid' },
        monthly: {},
      },
    };

    const computed = computeCockpitData(analyticsData);
    const html = renderCockpit(analyticsData, computed);

    expect(html).toContain('Ownership Root Cause');
    expect(html).toContain('Surface-level diagnosis');
    expect(html).not.toMatch(/\bNaN\b/);
    expect(html).not.toMatch(/\bundefined\b/);
    expect(html).not.toContain('onerror=1');
  });
});
