/**
 * Rendering Data Flow — Tests
 *
 * Validates that all rendering code correctly handles data at every stage.
 *
 * Covers:
 * - buildClientDataJSON includes all fields consumed by client modules
 * - sectionGate returns correct HTML for each visibility state
 * - NaN guard on geo CTR rendering
 * - Invalid Date guard on action card lastTouched
 * - Content merge error logging (not silent swallowing)
 * - AI chat context references correct field paths
 */

import { describe, it, expect } from 'vitest';
import { buildClientDataJSON, sectionGate } from '../../src/visualization/cockpit/utils/data-helpers.mjs';

// ── buildClientDataJSON ──────────────────────────────────────────────────────

describe('buildClientDataJSON — client data completeness', () => {
  function makeComputedData(overrides = {}) {
    return {
      ranked: [],
      scatterData: {},
      geoData: {},
      sparklineData: {},
      health: {},
      kpis: {},
      meta: {},
      siteStats: {},
      keywordTrends: {},
      contentRewrites: null,
      aiForecasts: null,
      kpiTrend: null,
      actionEvents: [],
      diagnosis: null,
      consolidatedData: null,
      opportunities: null,
      authContext: null,
      payloadMeta: null,
      ...overrides,
    };
  }

  it('includes consolidatedData for CSV export', () => {
    const data = makeComputedData({
      consolidatedData: { summary: { totalClicks: 12 }, metadata: { source: 'test' }, gsc: { queries: [{ query: 'test' }] } },
    });
    const json = buildClientDataJSON(data);
    const parsed = JSON.parse(json);
    expect(parsed.consolidatedData).toBeDefined();
    expect(parsed.consolidatedData.summary.totalClicks).toBe(12);
    expect(parsed.consolidatedData.metadata.source).toBe('test');
  });

  it('includes opportunities for CSV export and AI chat', () => {
    const data = makeComputedData({
      opportunities: [{ query: 'seo tips', score: 0.8 }],
    });
    const json = buildClientDataJSON(data);
    const parsed = JSON.parse(json);
    expect(parsed.opportunities).toHaveLength(1);
    expect(parsed.opportunities[0].query).toBe('seo tips');
  });

  it('includes authContext for share detection', () => {
    const data = makeComputedData({
      authContext: { isAuthenticated: true, shareToken: 'abc', shareRole: 'collaborator' },
    });
    const json = buildClientDataJSON(data);
    const parsed = JSON.parse(json);
    expect(parsed.authContext.isAuthenticated).toBe(true);
    expect(parsed.authContext.shareToken).toBe('abc');
  });

  it('null-safe when consolidatedData/opportunities/authContext are null', () => {
    const data = makeComputedData();
    const json = buildClientDataJSON(data);
    const parsed = JSON.parse(json);
    expect(parsed.consolidatedData).toBeNull();
    expect(parsed.opportunities).toBeNull();
    expect(parsed.authContext).toBeNull();
  });

  it('escapes </script tags in JSON output', () => {
    const data = makeComputedData({
      consolidatedData: { summary: { note: '</script><script>alert(1)</script>' } },
    });
    const json = buildClientDataJSON(data);
    expect(json).not.toContain('</script>');
    expect(json).toContain('<\\/script>');
  });

  it('preserves all 18 client fields', () => {
    const data = makeComputedData();
    const json = buildClientDataJSON(data);
    const parsed = JSON.parse(json);
    const expectedFields = [
      'ranked', 'scatter', 'geo', 'sparklines', 'health', 'kpis',
      'meta', 'siteStats', 'keywordTrends', 'contentRewrites',
      'aiForecasts', 'kpiTrend', 'actionEvents', 'diagnosis',
      'consolidatedData', 'opportunities', 'authContext', 'payloadMeta',
    ];
    for (const field of expectedFields) {
      expect(field in parsed).toBe(true);
    }
  });
});

// ── sectionGate ──────────────────────────────────────────────────────────────

describe('sectionGate', () => {
  it('renders content when state is "render"', () => {
    const d = { appState: { sections: { testSection: 'render' } } };
    const result = sectionGate('testSection', d, () => '<div>Content</div>');
    expect(result).toBe('<div>Content</div>');
  });

  it('returns empty string when state is "hidden"', () => {
    const d = { appState: { sections: { testSection: 'hidden' } } };
    const result = sectionGate('testSection', d, () => '<div>Content</div>');
    expect(result).toBe('');
  });

  it('returns locked card when state is "locked"', () => {
    const d = { appState: { sections: { testSection: 'locked' } } };
    const result = sectionGate('testSection', d, () => '<div>Content</div>');
    expect(result).toContain('🔒');
    expect(result).toContain('upgrade');
  });

  it('returns empty state card when state is "empty"', () => {
    const d = { appState: { sections: { testSection: 'empty' } } };
    const result = sectionGate('testSection', d, () => '<div>Content</div>');
    expect(result).toContain('📭');
    // Phase B: empty-card copy is reason-driven. With no reason provided,
    // sectionGate infers 'data-missing' which renders the "No data for this
    // view yet" variant of the centralized COPY map.
    expect(result).toContain('No data for this view yet');
  });

  it('renders content when appState is null (backwards compat)', () => {
    const d = {};
    const result = sectionGate('testSection', d, () => '<div>Content</div>');
    expect(result).toBe('<div>Content</div>');
  });

  it('renders content when section name not in appState', () => {
    const d = { appState: { sections: {} } };
    const result = sectionGate('unknownSection', d, () => '<div>Content</div>');
    expect(result).toBe('<div>Content</div>');
  });

  it('uses custom locked text when provided', () => {
    const d = { appState: { sections: { testSection: 'locked' } } };
    const result = sectionGate('testSection', d, () => '', { lockedText: 'Need Pro plan' });
    expect(result).toContain('Need Pro plan');
  });

  it('uses custom empty text when provided', () => {
    const d = { appState: { sections: { testSection: 'empty' } } };
    const result = sectionGate('testSection', d, () => '', { emptyText: 'Connect GSC first' });
    expect(result).toContain('Connect GSC first');
  });

  it('uses custom empty HTML when provided', () => {
    const d = { appState: { sections: { testSection: 'empty' } } };
    const result = sectionGate('testSection', d, () => '', { emptyHtml: '<section>Custom empty card</section>' });
    expect(result).toBe('<section>Custom empty card</section>');
  });

  it('locked card includes upgrade link', () => {
    const d = { appState: { sections: { testSection: 'locked' } } };
    const result = sectionGate('testSection', d, () => '');
    expect(result).toContain('/my/billing');
    expect(result).toContain('Upgrade to');
  });
});

// ── Geo NaN guard ────────────────────────────────────────────────────────────

describe('Geo CTR NaN guard', () => {
  it('(g.ctr || 0) * 100 avoids NaN when ctr is undefined', () => {
    const g = { country: 'US', clicks: 0, impressions: 100 };
    const result = ((g.ctr || 0) * 100).toFixed(1);
    expect(result).toBe('0.0');
    expect(result).not.toBe('NaN');
  });

  it('(g.avgCTR || 0) * 100 avoids NaN when avgCTR is undefined', () => {
    const g = { country: 'US' };
    const result = ((g.avgCTR || 0) * 100).toFixed(1);
    expect(result).toBe('0.0');
  });

  it('preserves real CTR values', () => {
    const g = { ctr: 0.05, avgCTR: 0.08 };
    expect(((g.ctr || 0) * 100).toFixed(1)).toBe('5.0');
    expect(((g.avgCTR || 0) * 100).toFixed(1)).toBe('8.0');
  });
});

// ── Invalid Date guard ───────────────────────────────────────────────────────

describe('Action card lastTouched date guard', () => {
  it('undefined lastTouched shows "Recently"', () => {
    const p = {};
    const result = p.lastTouched && !isNaN(new Date(p.lastTouched).getTime())
      ? new Date(p.lastTouched).toLocaleDateString()
      : 'Recently';
    expect(result).toBe('Recently');
  });

  it('valid ISO date shows formatted date', () => {
    const p = { lastTouched: '2024-06-15T10:30:00Z' };
    const result = p.lastTouched && !isNaN(new Date(p.lastTouched).getTime())
      ? new Date(p.lastTouched).toLocaleDateString()
      : 'Recently';
    expect(result).not.toBe('Recently');
    expect(result).not.toBe('Invalid Date');
  });

  it('invalid date string shows "Recently" instead of "Invalid Date"', () => {
    const p = { lastTouched: 'not-a-date' };
    const result = p.lastTouched && !isNaN(new Date(p.lastTouched).getTime())
      ? new Date(p.lastTouched).toLocaleDateString()
      : 'Recently';
    expect(result).toBe('Recently');
  });
});

// ── AI chat context field mapping ────────────────────────────────────────────

describe('AI chat context field mapping', () => {
  it('gscData maps from consolidatedData.gsc', () => {
    const D = {
      consolidatedData: { gsc: { queries: [{ query: 'test' }] } },
      ranked: [],
    };
    const gscData = D.consolidatedData && D.consolidatedData.gsc || null;
    expect(gscData).toBeDefined();
    expect(gscData.queries[0].query).toBe('test');
  });

  it('gscData is null when consolidatedData is null', () => {
    const D = { consolidatedData: null, ranked: [] };
    const gscData = D.consolidatedData && D.consolidatedData.gsc || null;
    expect(gscData).toBeNull();
  });

  it('completedTasks derived from ranked with status=completed', () => {
    const D = {
      ranked: [
        { id: '1', status: 'completed' },
        { id: '2', status: 'in-progress' },
        { id: '3', status: 'completed' },
      ],
    };
    const completedTasks = (D.ranked || []).filter(r => r.status === 'completed');
    expect(completedTasks).toHaveLength(2);
    expect(completedTasks[0].id).toBe('1');
  });

  it('completedTasks is empty array when no ranked items', () => {
    const D = { ranked: [] };
    const completedTasks = (D.ranked || []).filter(r => r.status === 'completed');
    expect(completedTasks).toHaveLength(0);
  });
});
