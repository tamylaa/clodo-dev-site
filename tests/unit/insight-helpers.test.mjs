import { describe, it, expect } from 'vitest';
import {
  estimateClicksFromPosition,
  capitalizeKeyword,
  buildLookupMaps,
  getPageGSCData
} from '../../src/visualization/shared/insight-helpers.mjs';

// ── estimateClicksFromPosition ─────────────────────────────────────────

describe('estimateClicksFromPosition', () => {
  it('returns expected clicks for position 1 using 28% CTR', () => {
    expect(estimateClicksFromPosition(1, 1000)).toBe(280);
  });

  it('returns expected clicks for position 5 using 6% CTR', () => {
    expect(estimateClicksFromPosition(5, 500)).toBe(30);
  });

  it('returns expected clicks for position 10 using 2% CTR', () => {
    expect(estimateClicksFromPosition(10, 200)).toBe(4);
  });

  it('uses fallback CTR for positions beyond the lookup table (e.g. 25)', () => {
    // pos > 10 → 0.003
    expect(estimateClicksFromPosition(25, 10000)).toBe(30);
  });

  it('rounds fractional position values', () => {
    // position 1.4 rounds to 1 → 0.28 CTR
    expect(estimateClicksFromPosition(1.4, 100)).toBe(28);
  });

  it('returns at least 1 even for very small impressions', () => {
    expect(estimateClicksFromPosition(10, 1)).toBe(1);
  });

  it('returns at least 1 for zero impressions', () => {
    expect(estimateClicksFromPosition(1, 0)).toBe(1);
  });

  it('uses 2% CTR for positions 6-10 not in the explicit table', () => {
    // position 8 is in table → 0.03
    expect(estimateClicksFromPosition(8, 1000)).toBe(30);
  });
});

// ── capitalizeKeyword ──────────────────────────────────────────────────

describe('capitalizeKeyword', () => {
  it('capitalizes the first letter of each word', () => {
    expect(capitalizeKeyword('hello world')).toBe('Hello World');
  });

  it('handles single word', () => {
    expect(capitalizeKeyword('seo')).toBe('Seo');
  });

  it('handles already capitalized input', () => {
    expect(capitalizeKeyword('Hello')).toBe('Hello');
  });

  it('handles empty string', () => {
    expect(capitalizeKeyword('')).toBe('');
  });

  it('handles hyphenated words', () => {
    // \b\w matches after hyphens too
    expect(capitalizeKeyword('on-page seo')).toBe('On-Page Seo');
  });

  it('handles multiple spaces between words', () => {
    expect(capitalizeKeyword('best  seo  tools')).toBe('Best  Seo  Tools');
  });
});

// ── buildLookupMaps ────────────────────────────────────────────────────

describe('buildLookupMaps', () => {
  const consolidatedData = {
    gsc: {
      queryPageMap: [
        { query: 'seo tools', page: 'https://example.com/tools', clicks: 10, impressions: 500, ctr: 0.02, position: 3 },
        { query: 'seo tools', page: 'https://example.com/blog/seo', clicks: 5, impressions: 200, ctr: 0.025, position: 7 },
        { query: 'web analytics', page: 'https://example.com/tools', clicks: 20, impressions: 1000, ctr: 0.02, position: 2 },
      ]
    }
  };

  const contentInsights = [
    { url: 'https://example.com/tools', title: 'SEO Tools', elements: {} },
    { url: 'https://example.com/blog/seo/', title: 'SEO Blog', elements: {} },
  ];

  it('builds queryToPages map correctly', () => {
    const { queryToPages } = buildLookupMaps(consolidatedData, contentInsights);
    expect(queryToPages['seo tools']).toHaveLength(2);
    expect(queryToPages['web analytics']).toHaveLength(1);
    expect(queryToPages['nonexistent']).toBeUndefined();
  });

  it('getPageContent finds page with exact URL', () => {
    const { getPageContent } = buildLookupMaps(consolidatedData, contentInsights);
    const result = getPageContent('https://example.com/tools');
    expect(result).toBeTruthy();
    expect(result.title).toBe('SEO Tools');
  });

  it('getPageContent handles trailing slash variants', () => {
    const { getPageContent } = buildLookupMaps(consolidatedData, contentInsights);
    // URL stored with trailing slash, queried without
    const result = getPageContent('https://example.com/blog/seo');
    expect(result).toBeTruthy();
    expect(result.title).toBe('SEO Blog');
  });

  it('getPageContent returns null for unknown URL', () => {
    const { getPageContent } = buildLookupMaps(consolidatedData, contentInsights);
    expect(getPageContent('https://unknown.com/page')).toBeNull();
  });

  it('getPageContent returns null for null input', () => {
    const { getPageContent } = buildLookupMaps(consolidatedData, contentInsights);
    expect(getPageContent(null)).toBeNull();
  });

  it('getBestPageForQuery returns page with best position', () => {
    const { getBestPageForQuery } = buildLookupMaps(consolidatedData, contentInsights);
    const best = getBestPageForQuery('seo tools');
    expect(best.page).toBe('https://example.com/tools');
    expect(best.position).toBe(3);
  });

  it('getBestPageForQuery returns null for unknown query', () => {
    const { getBestPageForQuery } = buildLookupMaps(consolidatedData, contentInsights);
    expect(getBestPageForQuery('nonexistent query')).toBeNull();
  });

  it('handles null consolidatedData gracefully', () => {
    const { queryToPages, getPageContent, getBestPageForQuery } = buildLookupMaps(null, null);
    expect(queryToPages).toEqual({});
    expect(getPageContent('any')).toBeNull();
    expect(getBestPageForQuery('any')).toBeNull();
  });

  it('handles empty queryPageMap', () => {
    const { queryToPages } = buildLookupMaps({ gsc: { queryPageMap: [] } }, []);
    expect(queryToPages).toEqual({});
  });

  it('handles non-array contentInsights', () => {
    const { getPageContent } = buildLookupMaps(consolidatedData, 'not-an-array');
    expect(getPageContent('https://example.com/tools')).toBeNull();
  });
});

// ── getPageGSCData ─────────────────────────────────────────────────────

describe('getPageGSCData', () => {
  const lookups = {
    qpMap: [
      { query: 'seo tools', page: 'https://example.com/tools', clicks: 10, impressions: 500, ctr: 0.02, position: 3 },
      { query: 'web analytics', page: 'https://example.com/tools', clicks: 20, impressions: 1000, ctr: 0.02, position: 2 },
      { query: 'keyword research', page: 'https://example.com/tools/', clicks: 5, impressions: 300, ctr: 0.017, position: 5 },
      { query: 'rank tracker', page: 'https://example.com/other', clicks: 15, impressions: 700, ctr: 0.021, position: 4 },
    ]
  };

  it('returns keyword data for a matching page', () => {
    const result = getPageGSCData('https://example.com/tools', lookups);
    expect(result.totalImpressions).toBe(1800); // 500 + 1000 + 300
    expect(result.totalClicks).toBe(35);         // 10 + 20 + 5
    expect(result.keywords).toHaveLength(3);
    // sorted by impressions desc
    expect(result.keywords[0].query).toBe('web analytics');
  });

  it('handles trailing slash variants (query without slash, data has slash)', () => {
    const result = getPageGSCData('https://example.com/tools', lookups);
    // Should match both /tools and /tools/
    expect(result.keywords).toHaveLength(3);
  });

  it('returns empty result for unknown page', () => {
    const result = getPageGSCData('https://example.com/unknown', lookups);
    expect(result.totalImpressions).toBe(0);
    expect(result.totalClicks).toBe(0);
    expect(result.keywords).toEqual([]);
    expect(result.avgPosition).toBe(0);
  });

  it('returns empty result for null pageUrl', () => {
    const result = getPageGSCData(null, lookups);
    expect(result.keywords).toEqual([]);
    expect(result.totalImpressions).toBe(0);
  });

  it('returns empty result for null lookups', () => {
    const result = getPageGSCData('https://example.com/tools', null);
    expect(result.keywords).toEqual([]);
  });

  it('returns empty result when lookups has no qpMap', () => {
    const result = getPageGSCData('https://example.com/tools', {});
    expect(result.keywords).toEqual([]);
  });

  it('limits keywords to top 5', () => {
    const bigLookups = {
      qpMap: Array.from({ length: 10 }, (_, i) => ({
        query: `keyword-${i}`,
        page: 'https://example.com/big',
        clicks: i,
        impressions: (10 - i) * 100,
        ctr: 0.01,
        position: i + 1
      }))
    };
    const result = getPageGSCData('https://example.com/big', bigLookups);
    expect(result.keywords).toHaveLength(5);
  });

  it('computes average position correctly', () => {
    const result = getPageGSCData('https://example.com/tools', lookups);
    // Positions: 3, 2, 5 → avg = 10/3 ≈ 3.33
    expect(result.avgPosition).toBeCloseTo(3.33, 1);
  });
});
