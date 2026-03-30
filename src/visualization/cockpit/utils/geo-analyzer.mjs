/**
 * Geo Analyzer
 *
 * Analyzes geographic opportunity gaps:
 *   - Identifies countries with high impressions but low CTR
 *   - Generates geo-specific recommendations
 *
 * Used by: cockpit-renderer.mjs → renderCockpit()
 */

/**
 * Compute geographic opportunity gaps from geo heatmap data.
 * Identifies countries with significant impressions but below-average CTR.
 *
 * @param {Object} geoData - Formatted geo heatmap data (from data-formatter)
 * @returns {Array} [{ country, clicks, impressions, ctr, position, avgCTR, gapPercent, recommendation }]
 */
export function computeGeoOpportunities(geoData) {
  const rows = geoData?.rows || [];
  if (rows.length < 2) {
    return [];
  }

  // Calculate average CTR across all countries
  const totalImpressions = rows.reduce((s, r) => s + (r.impressions || 0), 0);
  const totalClicks = rows.reduce((s, r) => s + (r.clicks || 0), 0);
  const avgCTR = totalImpressions > 0 ? totalClicks / totalImpressions : 0;

  // Find countries with significant impressions but below-average CTR
  return rows
    .filter((r) => (r.impressions || 0) > 10 && (r.avgCTR || 0) < avgCTR * 0.7)
    .sort((a, b) => (b.impressions || 0) - (a.impressions || 0))
    .slice(0, 5)
    .map((r) => ({
      country: r.country,
      clicks: r.clicks || 0,
      impressions: r.impressions || 0,
      ctr: r.avgCTR || 0,
      position: r.avgPosition || 0,
      avgCTR,
      gapPercent: avgCTR > 0 ? Math.round(((avgCTR - (r.avgCTR || 0)) / avgCTR) * 100) : 0,
      recommendation: generateGeoRecommendation(r, avgCTR),
    }));
}

/**
 * Generate a geo-specific recommendation based on CTR gap.
 *
 * @param {Object} row - Geo data row (country, avgCTR, avgPosition, impressions, clicks)
 * @param {number} avgCTR - Average CTR across all countries
 * @returns {string} Human-readable recommendation text
 */
export function generateGeoRecommendation(row, avgCTR) {
  const ctr = row.avgCTR || 0;
  const pos = row.avgPosition || 0;
  const imp = row.impressions || 0;

  if (ctr === 0 && imp > 50) {
    return (
      'You appear in ' +
      imp +
      " searches but get zero clicks. Your titles/descriptions likely don't resonate in this market. Consider localizing content."
    );
  }
  if (pos > 20) {
    return (
      'Average position ' +
      pos.toFixed(0) +
      ' means most users never see you. Focus on content relevance and authority for this market.'
    );
  }
  if (ctr < avgCTR * 0.5) {
    return 'CTR is less than half your average. Consider translating meta descriptions or adding location-specific content to attract these users.';
  }
  return (
    'CTR is ' +
    Math.round(((avgCTR - ctr) / avgCTR) * 100) +
    '% below your site average. Localized content could capture more of these ' +
    imp +
    ' monthly impressions.'
  );
}
