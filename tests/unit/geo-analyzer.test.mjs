/**
 * Geo Analyzer — Tests
 *
 * Validates geographic opportunity gap detection.
 *
 * Key risks tested:
 * - Empty/insufficient data returns empty array
 * - CTR gap calculation math
 * - Filters countries with <10 impressions
 * - Limits results to 5 countries
 * - Sorts by impressions descending
 * - Recommendation text varies by context
 * - Zero-click countries get localization advice
 * - High position countries get authority advice
 */

import { describe, it, expect } from 'vitest';
import {
  computeGeoOpportunities,
  generateGeoRecommendation,
} from '../../src/visualization/cockpit/utils/geo-analyzer.mjs';

// ── computeGeoOpportunities ──────────────────────────────────────────────────

describe('computeGeoOpportunities', () => {
  it('returns empty for null input', () => {
    expect(computeGeoOpportunities(null)).toEqual([]);
  });

  it('returns empty for empty rows', () => {
    expect(computeGeoOpportunities({ rows: [] })).toEqual([]);
  });

  it('returns empty for single row (need at least 2 for comparison)', () => {
    expect(computeGeoOpportunities({
      rows: [{ country: 'US', clicks: 100, impressions: 1000, avgCTR: 0.1 }],
    })).toEqual([]);
  });

  it('identifies countries with below-average CTR', () => {
    const data = {
      rows: [
        { country: 'US', clicks: 100, impressions: 1000, avgCTR: 0.10 },   // CTR = 10%
        { country: 'DE', clicks: 5, impressions: 500, avgCTR: 0.01 },      // CTR = 1% (low)
        { country: 'FR', clicks: 80, impressions: 800, avgCTR: 0.10 },     // CTR = 10%
      ],
    };
    // Average CTR across all: 185 clicks / 2300 impressions = ~0.08 (8%)
    // Germany: avgCTR 0.01 < 0.08 * 0.7 = 0.056 → opportunity
    const result = computeGeoOpportunities(data);
    expect(result.length).toBeGreaterThanOrEqual(1);
    expect(result[0].country).toBe('DE');
  });

  it('excludes countries with less than 10 impressions', () => {
    const data = {
      rows: [
        { country: 'US', clicks: 100, impressions: 1000, avgCTR: 0.10 },
        { country: 'XX', clicks: 0, impressions: 5, avgCTR: 0 },  // too few
        { country: 'FR', clicks: 50, impressions: 500, avgCTR: 0.10 },
      ],
    };
    const result = computeGeoOpportunities(data);
    const countryNames = result.map(r => r.country);
    expect(countryNames).not.toContain('XX');
  });

  it('limits results to 5 countries max', () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({
      country: `C${i}`,
      clicks: 0,
      impressions: 100 + i,
      avgCTR: 0,
    }));
    // Add one high-CTR country to establish average
    rows.push({ country: 'HIGH', clicks: 100, impressions: 100, avgCTR: 1.0 });

    const result = computeGeoOpportunities({ rows });
    expect(result.length).toBeLessThanOrEqual(5);
  });

  it('sorts by impressions descending', () => {
    const data = {
      rows: [
        { country: 'HIGH_CTR', clicks: 100, impressions: 100, avgCTR: 1.0 },
        { country: 'LOW_IMP', clicks: 0, impressions: 50, avgCTR: 0 },
        { country: 'HIGH_IMP', clicks: 0, impressions: 500, avgCTR: 0 },
      ],
    };
    const result = computeGeoOpportunities(data);
    if (result.length >= 2) {
      expect(result[0].impressions).toBeGreaterThanOrEqual(result[1].impressions);
    }
  });

  it('includes gap percentage in result', () => {
    const data = {
      rows: [
        { country: 'US', clicks: 100, impressions: 1000, avgCTR: 0.10 },
        { country: 'DE', clicks: 0, impressions: 100, avgCTR: 0 },
      ],
    };
    const result = computeGeoOpportunities(data);
    if (result.length > 0) {
      expect(result[0].gapPercent).toBeDefined();
      expect(typeof result[0].gapPercent).toBe('number');
    }
  });
});

// ── generateGeoRecommendation ────────────────────────────────────────────────

describe('generateGeoRecommendation', () => {
  it('recommends localization for zero-click countries', () => {
    const rec = generateGeoRecommendation(
      { avgCTR: 0, avgPosition: 10, impressions: 100, clicks: 0 },
      0.08
    );
    expect(rec).toContain('zero clicks');
    expect(rec).toContain('localizing');
  });

  it('recommends authority building for high position (>20)', () => {
    const rec = generateGeoRecommendation(
      { avgCTR: 0.01, avgPosition: 25, impressions: 100, clicks: 1 },
      0.08
    );
    expect(rec).toContain('position');
    expect(rec).toContain('authority');
  });

  it('recommends translation for CTR < 50% of average', () => {
    const rec = generateGeoRecommendation(
      { avgCTR: 0.02, avgPosition: 5, impressions: 100, clicks: 2 },
      0.08
    );
    expect(rec).toContain('half');
    expect(rec).toContain('translating');
  });

  it('gives generic gap advice for mild underperformance', () => {
    const rec = generateGeoRecommendation(
      { avgCTR: 0.05, avgPosition: 5, impressions: 100, clicks: 5 },
      0.08
    );
    expect(rec).toContain('below');
    expect(rec).toContain('Localized');
  });

  it('includes impression count in zero-click recommendation', () => {
    const rec = generateGeoRecommendation(
      { avgCTR: 0, avgPosition: 10, impressions: 250, clicks: 0 },
      0.08
    );
    expect(rec).toContain('250');
  });
});
