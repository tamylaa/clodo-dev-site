/**
 * Cockpit Data Helpers — Tests
 *
 * Tests data transformation functions that translate raw analytics
 * into client-consumable shapes.
 *
 * Key risk: getMissedClicks() assumes CTR is in percentage form (5 = 5%).
 * buildClientDataJSON() maps d.ranked without null guard.
 */

import { describe, it, expect } from 'vitest';
import {
  getJourneyLensData,
  getContentAuditSummary,
  getRankedSummary,
  getMissedClicks,
  buildClientDataJSON,
} from '../../src/visualization/cockpit/utils/data-helpers.mjs';

// ── getJourneyLensData ───────────────────────────────────────────────────────

describe('getJourneyLensData', () => {
  it('computes correct counts from flat number distribution', () => {
    const result = getJourneyLensData({
      distribution: { transactional: 10, commercial: 20, informational: 30 },
    });
    expect(result.totalIntentQueries).toBe(60);
    expect(result.transactionalCount).toBe(10);
    expect(result.commercialCount).toBe(20);
    expect(result.informationalCount).toBe(30);
    expect(result.bottomFunnel).toBe(30); // transactional + commercial
    expect(result.topFunnel).toBe(30); // informational
  });

  it('computes correct counts from nested {count} distribution', () => {
    const result = getJourneyLensData({
      distribution: {
        transactional: { count: 5, examples: ['buy', 'purchase'] },
        commercial: { count: 3 },
        informational: { count: 12 },
      },
    });
    expect(result.totalIntentQueries).toBe(20);
    expect(result.transactionalCount).toBe(5);
  });

  it('handles null intentAnalysis', () => {
    const result = getJourneyLensData(null);
    expect(result.totalIntentQueries).toBe(0);
    expect(result.transactionalCount).toBe(0);
    expect(result.bottomFunnel).toBe(0);
    expect(result.topFunnel).toBe(0);
  });

  it('handles undefined intentAnalysis', () => {
    const result = getJourneyLensData(undefined);
    expect(result.totalIntentQueries).toBe(0);
  });

  it('handles empty distribution', () => {
    const result = getJourneyLensData({ distribution: {} });
    expect(result.totalIntentQueries).toBe(0);
  });

  it('handles mixed flat and nested', () => {
    const result = getJourneyLensData({
      distribution: { transactional: 5, commercial: { count: 3 }, informational: { count: 7 } },
    });
    expect(result.totalIntentQueries).toBe(15);
    expect(result.bottomFunnel).toBe(8); // 5 + 3
  });
});

// ── getContentAuditSummary ───────────────────────────────────────────────────

describe('getContentAuditSummary', () => {
  it('counts pages with issues', () => {
    const result = getContentAuditSummary({
      pages: [
        { url: '/a', issues: [{ title: 'Missing title' }] },
        { url: '/b', issues: [] },
        { url: '/c', seoIssues: [{ title: 'Slow' }] },
      ],
    });
    expect(result.contentIssueCount).toBe(2);
  });

  it('returns 0 for null input', () => {
    expect(getContentAuditSummary(null)).toEqual({ contentIssueCount: 0 });
  });

  it('returns 0 for undefined input', () => {
    expect(getContentAuditSummary(undefined)).toEqual({ contentIssueCount: 0 });
  });

  it('returns 0 for empty pages array', () => {
    expect(getContentAuditSummary({ pages: [] })).toEqual({ contentIssueCount: 0 });
  });

  it('handles pages with no issues field', () => {
    const result = getContentAuditSummary({ pages: [{ url: '/test' }] });
    expect(result.contentIssueCount).toBe(0);
  });
});

// ── getRankedSummary ─────────────────────────────────────────────────────────

describe('getRankedSummary', () => {
  it('counts statuses correctly', () => {
    const ranked = [
      { status: 'acted' },
      { status: 'in-progress' },
      { status: 'completed' },
      { status: 'completed' },
      { status: 'generated' },
      { status: 'not-started' },
      {}, // no status
    ];
    const result = getRankedSummary(ranked);
    expect(result.activeCount).toBe(2);
    expect(result.completedCount).toBe(2);
    expect(result.readyCount).toBe(3); // generated, not-started, and undefined
    expect(result.total).toBe(7);
  });

  it('handles empty array', () => {
    const result = getRankedSummary([]);
    expect(result).toEqual({ activeCount: 0, completedCount: 0, readyCount: 0, total: 0 });
  });

  it('handles all same status', () => {
    const ranked = [{ status: 'completed' }, { status: 'completed' }];
    const result = getRankedSummary(ranked);
    expect(result.completedCount).toBe(2);
    expect(result.readyCount).toBe(0);
    expect(result.activeCount).toBe(0);
  });
});

// ── getMissedClicks ──────────────────────────────────────────────────────────

describe('getMissedClicks', () => {
  it('calculates missed clicks when CTR < 5%', () => {
    // Formula: impressions * (0.05 - ctr/100)
    // 10000 * (0.05 - 3/100) = 10000 * 0.02 = 200
    const result = getMissedClicks({ impressions: 10000, ctr: 3 });
    expect(result).toBe(200);
  });

  it('returns 0 when CTR >= 5%', () => {
    expect(getMissedClicks({ impressions: 10000, ctr: 5 })).toBe(0);
    expect(getMissedClicks({ impressions: 10000, ctr: 10 })).toBe(0);
  });

  it('returns 0 when impressions is 0', () => {
    expect(getMissedClicks({ impressions: 0, ctr: 2 })).toBe(0);
  });

  it('handles CTR of 0', () => {
    // 1000 * (0.05 - 0/100) = 1000 * 0.05 = 50
    expect(getMissedClicks({ impressions: 1000, ctr: 0 })).toBe(50);
  });

  it('returns 0 for negative result (CTR very close to 5)', () => {
    // 100 * (0.05 - 4.99/100) = 100 * 0.0001 = 0.01 → Math.round = 0
    expect(getMissedClicks({ impressions: 100, ctr: 4.99 })).toBe(0);
  });

  it('handles very large impressions', () => {
    const result = getMissedClicks({ impressions: 1000000, ctr: 1 });
    expect(result).toBe(40000); // 1M * (0.05 - 0.01) = 40000
  });

  it('⚠️ documents CTR scale assumption: CTR 0.03 (decimal) vs 3 (percentage)', () => {
    // If CTR is passed as a decimal ratio (0.03 meaning 3%), the formula breaks:
    // 10000 * (0.05 - 0.03/100) = 10000 * 0.0497 = 497 (WAY wrong — should be 200)
    const wrongScale = getMissedClicks({ impressions: 10000, ctr: 0.03 });
    const rightScale = getMissedClicks({ impressions: 10000, ctr: 3 });

    // This test DOCUMENTS the assumption: CTR must be in percentage form (3 = 3%, not 0.03)
    expect(wrongScale).not.toBe(rightScale);
    expect(rightScale).toBe(200); // correct
    expect(wrongScale).toBe(497); // incorrect if decimal ratio is passed
  });
});

// ── buildClientDataJSON ──────────────────────────────────────────────────────

describe('buildClientDataJSON', () => {
  function minimalData() {
    return {
      ranked: [],
      scatterData: null,
      geoData: null,
      sparklineData: null,
      health: { score: 50 },
      kpis: {},
      meta: {},
      payloadMeta: { schemaVersion: 'test-v1' },
    };
  }

  it('produces valid JSON', () => {
    const result = buildClientDataJSON(minimalData());
    expect(() => JSON.parse(result)).not.toThrow();
  });

  it('maps ranked items with all required fields', () => {
    const d = {
      ...minimalData(),
      ranked: [
        {
          id: 'rec-1',
          type: 'seo',
          title: 'Fix titles',
          why: 'Low CTR',
          severity: 'critical',
          rank: 1,
          effort: 'low',
          effortTime: '30min',
          pageCount: 3,
          pageDetails: [{ url: '/a', title: 'Page A' }],
          status: 'generated',
          actions: ['Fix title tag'],
          evidence: 'CTR 1.2%',
          estimatedImpact: 'high',
          // Extra fields that should be included
          keywordIntent: 'transactional',
          category: 'technical',
          businessValueScore: 8,
          // Extra fields NOT in the whitelist should be excluded
          _internal: 'should-not-appear',
          debugInfo: 'should-drop',
        },
      ],
    };

    const parsed = JSON.parse(buildClientDataJSON(d));
    expect(parsed.ranked).toHaveLength(1);
    expect(parsed.ranked[0].id).toBe('rec-1');
    expect(parsed.ranked[0].severity).toBe('critical');
    expect(parsed.ranked[0].keywordIntent).toBe('transactional');
    expect(parsed.ranked[0]).not.toHaveProperty('_internal');
    expect(parsed.ranked[0]).not.toHaveProperty('debugInfo');
  });

  it('escapes closing script tags to prevent XSS', () => {
    const d = {
      ...minimalData(),
      ranked: [
        {
          id: 'xss',
          type: 't',
          title: '</script><script>alert(1)</script>',
          why: '',
          severity: '',
          rank: 1,
          effort: '',
          effortTime: '',
          pageCount: 0,
          pageDetails: [],
          status: '',
          actions: [],
          evidence: '',
          estimatedImpact: '',
        },
      ],
    };

    const json = buildClientDataJSON(d);
    expect(json).not.toContain('</');
    expect(json).toContain('<\\/');
  });

  it('handles ranked null/undefined by degrading to empty array', () => {
    const d = { ...minimalData(), ranked: null };
    const parsed = JSON.parse(buildClientDataJSON(d));
    expect(parsed.ranked).toEqual([]);
    expect(parsed.rankedTotal).toBe(0);
  });

  it('handles ranked items with missing optional fields (defaults)', () => {
    const d = {
      ...minimalData(),
      ranked: [
        {
          id: 'minimal',
          type: 'seo',
          title: 'Test',
          severity: 'low',
          rank: 1,
          // All optional fields missing
        },
      ],
    };

    const parsed = JSON.parse(buildClientDataJSON(d));
    expect(parsed.ranked[0].keywordIntent).toBeNull();
    expect(parsed.ranked[0].affectedKeywords).toEqual([]);
    expect(parsed.ranked[0].totalProjectedClicks).toBe(0);
    expect(parsed.ranked[0].requiresConfirmation).toBe(false);
  });

  it('includes all top-level client-consumed fields', () => {
    const d = {
      ...minimalData(),
      siteStats: { pages: 10 },
      keywordTrends: { trending: ['seo'] },
      contentRewrites: [{ page: '/a', title: 'New' }],
      aiForecasts: { clicks: [100, 200] },
      kpiTrend: { direction: 'up' },
      actionEvents: [{ type: 'click', ts: '2026-01-01' }],
      diagnosis: { issues: ['slow'] },
      payloadMeta: { schemaVersion: '2026-04-xray-v1' },
    };

    const parsed = JSON.parse(buildClientDataJSON(d));
    expect(parsed.siteStats).toEqual({ pages: 10 });
    expect(parsed.keywordTrends).toEqual({ trending: ['seo'] });
    expect(parsed.contentRewrites).toHaveLength(1);
    expect(parsed.aiForecasts.clicks).toEqual([100, 200]);
    expect(parsed.actionEvents).toHaveLength(1);
    expect(parsed.diagnosis.issues).toEqual(['slow']);
    expect(parsed.payloadMeta.schemaVersion).toBe('2026-04-xray-v1');
  });

  it('defaults missing top-level fields to safe values', () => {
    const parsed = JSON.parse(buildClientDataJSON(minimalData()));
    expect(parsed.siteStats).toEqual({});
    expect(parsed.keywordTrends).toEqual({});
    expect(parsed.contentRewrites).toBeNull();
    expect(parsed.aiForecasts).toBeNull();
    expect(parsed.kpiTrend).toBeNull();
    expect(parsed.actionEvents).toEqual([]);
    expect(parsed.diagnosis).toBeNull();
    expect(parsed.payloadMeta.schemaVersion).toBe('test-v1');
  });

  it('emits normalized recommendation entities and refs', () => {
    const d = {
      ...minimalData(),
      ranked: [
        {
          id: 'rec-entity-1',
          type: 'seo',
          title: 'Improve heading hierarchy',
          severity: 'high',
          rank: 1,
          effort: 'low',
          estimatedImpact: 'medium',
          pageCount: 2,
          status: 'generated',
        },
      ],
    };

    const parsed = JSON.parse(buildClientDataJSON(d, { includeAllRecommendations: true }));
    expect(parsed.entities.version).toBe('2026-04-entity-v1');
    expect(parsed.entities.recommendations.order).toEqual(['rec-entity-1']);
    expect(parsed.entities.recommendations.byId['rec-entity-1'].title).toBe(
      'Improve heading hierarchy'
    );
    expect(parsed.refs.ranked).toEqual(['rec-entity-1']);
  });

  it('normalizes opportunities into entity refs when present', () => {
    const d = {
      ...minimalData(),
      opportunities: {
        pages: [
          {
            id: 'opp-1',
            title: 'Optimize product page copy',
            url: '/products/a',
            score: 8,
            status: 'open',
          },
        ],
      },
    };

    const parsed = JSON.parse(buildClientDataJSON(d));
    expect(parsed.entities.opportunities.order).toEqual(['opp-1']);
    expect(parsed.entities.opportunities.byId['opp-1'].url).toBe('/products/a');
    expect(parsed.refs.opportunities).toEqual(['opp-1']);
  });
});
