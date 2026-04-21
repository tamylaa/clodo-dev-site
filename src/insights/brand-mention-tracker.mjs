/**
 * Brand Mention AI Tracker — Tracks brand-related queries and signals
 * that indicate AI systems are referencing the brand.
 *
 * Detects:
 *   - Brand-name queries in GSC (navigational intent)
 *   - "Brand + review/alternative/vs" queries (AI comparison surfaces)
 *   - Brand entity signals in structured data
 *
 * @module insights/brand-mention-tracker
 */

/**
 * Track brand mention and AI reference signals.
 *
 * @param {object} consolidatedData - Consolidated analytics data.
 * @param {object} [options] - Must include {brandName} or {siteName}.
 * @returns {Array<object>} Array of insight objects.
 */
export function trackBrandMentions(consolidatedData, options = {}) {
  const insights = [];
  const queries = consolidatedData?.gsc?.queries || [];
  const brandName = options?.brandName || options?.siteName || '';

  if (!brandName || brandName.length < 2 || !queries.length) {
    return insights;
  }

  const brandRe = new RegExp(`\\b${escapeRegex(brandName)}\\b`, 'i');

  // Classify brand queries
  const brandQueries = {
    navigational: [],
    comparison: [],
    review: [],
    alternative: [],
    informational: [],
    other: [],
  };

  let totalBrandImpressions = 0;
  let totalBrandClicks = 0;

  for (const q of queries) {
    const query = q.query || q.keys?.[0] || '';
    const impressions = q.impressions || 0;

    if (!brandRe.test(query)) {
      continue;
    }

    totalBrandImpressions += impressions;
    totalBrandClicks += q.clicks || 0;

    const entry = {
      query,
      impressions,
      clicks: q.clicks || 0,
      position: Math.round((q.position || 100) * 10) / 10,
    };

    const lower = query.toLowerCase();
    if (/\b(vs|versus|compare|alternative|competitor)\b/.test(lower)) {
      brandQueries.comparison.push(entry);
    } else if (/\b(review|rating|worth|good|bad)\b/.test(lower)) {
      brandQueries.review.push(entry);
    } else if (/\b(alternative|instead of|replacement|like)\b/.test(lower)) {
      brandQueries.alternative.push(entry);
    } else if (lower.replace(brandRe, '').trim().length < 3) {
      brandQueries.navigational.push(entry);
    } else {
      brandQueries.informational.push(entry);
    }
  }

  const totalBrandQueries = Object.values(brandQueries).flat().length;

  if (totalBrandQueries === 0) {
    return insights;
  }

  // AI comparison surface signals (high value for AO)
  const comparisonCount = brandQueries.comparison.length + brandQueries.alternative.length;

  const severity = comparisonCount >= 10 ? 'high' : comparisonCount >= 3 ? 'medium' : 'low';

  insights.push({
    type: 'brand-mention-ai',
    severity,
    title: `Brand visibility: ${totalBrandQueries} brand queries, ${comparisonCount} in AI comparison surfaces`,
    description:
      `Brand "${brandName}" appears in ${totalBrandQueries} GSC queries with ${totalBrandImpressions.toLocaleString()} impressions. ` +
      `${brandQueries.navigational.length} navigational, ${comparisonCount} comparison/alternative (high AO value), ` +
      `${brandQueries.review.length} review queries.`,
    data: {
      brandName,
      totalBrandQueries,
      totalBrandImpressions,
      totalBrandClicks,
      categories: {
        navigational: brandQueries.navigational.length,
        comparison: brandQueries.comparison.length,
        review: brandQueries.review.length,
        alternative: brandQueries.alternative.length,
        informational: brandQueries.informational.length,
      },
      topComparisons: brandQueries.comparison.slice(0, 5),
      topReviews: brandQueries.review.slice(0, 5),
      topNavigational: brandQueries.navigational.slice(0, 3),
    },
    suggestedAction:
      comparisonCount > 0
        ? `Create comparison pages for ${comparisonCount} "brand vs" queries. Ensure structured data includes brand entity (Organization schema with sameAs).`
        : 'Build brand entity signals: Organization schema, sameAs links, consistent brand mentions across authoritative pages.',
    projectedImpact: totalBrandImpressions,
    agentAction: 'optimize_brand_mentions',
  });

  return insights;
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
