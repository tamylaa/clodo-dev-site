/**
 * Brand Classifier
 *
 * Splits GSC keywords into brand vs non-brand buckets for strategic analysis.
 *
 * Why this matters:
 *   - Brand traffic inflates CTR/position metrics, hiding real SEO performance
 *   - Non-brand traffic is the true measure of organic search growth
 *   - Brand vs non-brand ratio reveals how discoverable the product is
 *   - Acquisition-stage products should aim for growing non-brand share
 *
 * Classification approach:
 *   1. Extract brand signals from the site URL and configuration
 *   2. Fuzzy-match queries against brand tokens (handles misspellings)
 *   3. Produce split metrics for both buckets
 */

/** Levenshtein distance for fuzzy brand matching */
function levenshtein(a, b) {
  const m = a.length,
    n = b.length;
  if (m === 0) {
    return n;
  }
  if (n === 0) {
    return m;
  }
  const d = Array.from({ length: m + 1 }, () => new Array(n + 1));
  for (let i = 0; i <= m; i++) {
    d[i][0] = i;
  }
  for (let j = 0; j <= n; j++) {
    d[0][j] = j;
  }
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      d[i][j] =
        a[i - 1] === b[j - 1]
          ? d[i - 1][j - 1]
          : 1 + Math.min(d[i - 1][j], d[i][j - 1], d[i - 1][j - 1]);
    }
  }
  return d[m][n];
}

/**
 * Extract brand tokens from the site's domain / configuration.
 * @param {Object} [opts]
 * @param {string} [opts.siteUrl]  - e.g. "https://acme-shop.myshopify.com"
 * @param {string} [opts.brandName] - explicit brand name override
 * @returns {string[]} lowercased brand tokens
 */
function extractBrandTokens(opts = {}) {
  const tokens = new Set();

  if (opts.brandName) {
    const parts = opts.brandName
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, '')
      .split(/\s+/);
    parts.forEach((p) => {
      if (p.length > 1) {
        tokens.add(p);
      }
    });
  }

  if (opts.siteUrl) {
    try {
      const host = new URL(opts.siteUrl).hostname;
      // Strip common suffixes
      const core = host
        .replace(/\.(com|org|net|io|co|dev|app|shop|store|myshopify\.com)$/i, '')
        .replace(/^www\./, '');
      // Split on dots and hyphens
      const parts = core.split(/[.\-_]+/).filter((p) => p.length > 1);
      parts.forEach((p) => tokens.add(p.toLowerCase()));
    } catch {
      // invalid URL — skip
    }
  }

  return [...tokens];
}

/**
 * Checks if a query is a brand query.
 * @param {string} query
 * @param {string[]} brandTokens
 * @returns {{ isBrand: boolean, matchedToken?: string }}
 */
function classifyQuery(query, brandTokens) {
  if (!query || !brandTokens?.length) {
    return { isBrand: false };
  }
  const qLower = query.toLowerCase();
  const qWords = qLower.split(/\s+/);

  for (const token of brandTokens) {
    // Exact substring match
    if (qLower.includes(token)) {
      return { isBrand: true, matchedToken: token };
    }
    // Fuzzy match: allow 1 char distance for tokens >= 4 chars
    if (token.length >= 4) {
      for (const word of qWords) {
        if (levenshtein(word, token) <= 1) {
          return { isBrand: true, matchedToken: token };
        }
      }
    }
  }

  return { isBrand: false };
}

/**
 * @param {Object} consolidatedData - Output of consolidateData()
 * @param {Object} [options]
 * @param {string} [options.siteUrl] - Site URL for brand extraction
 * @param {string} [options.brandName] - Explicit brand name
 * @returns {import('./insights-engine.mjs').InsightResult[]}
 */
export function classifyBrandKeywords(consolidatedData, options = {}) {
  /** @type {import('./insights-engine.mjs').InsightResult[]} */
  const insights = [];

  const queries = consolidatedData?.queries || [];
  if (queries.length === 0) {
    return insights;
  }

  // Extract brand tokens
  const siteUrl = options.siteUrl || consolidatedData?.siteUrl || '';
  const brandTokens = extractBrandTokens({ siteUrl, brandName: options.brandName });

  if (brandTokens.length === 0) {
    // Can't classify without brand tokens
    return insights;
  }

  // Classify each query
  const brand = { queries: [], clicks: 0, impressions: 0, ctrSum: 0, posSum: 0 };
  const nonBrand = { queries: [], clicks: 0, impressions: 0, ctrSum: 0, posSum: 0 };

  for (const q of queries) {
    const { isBrand } = classifyQuery(q.query, brandTokens);
    const bucket = isBrand ? brand : nonBrand;
    bucket.queries.push(q);
    bucket.clicks += q.clicks || 0;
    bucket.impressions += q.impressions || 0;
    bucket.ctrSum += (q.ctr || 0) * (q.impressions || 0); // weighted CTR
    bucket.posSum += (q.position || 0) * (q.impressions || 0); // weighted position
  }

  const brandCtr = brand.impressions > 0 ? brand.ctrSum / brand.impressions : 0;
  const nonBrandCtr = nonBrand.impressions > 0 ? nonBrand.ctrSum / nonBrand.impressions : 0;
  const brandPos = brand.impressions > 0 ? brand.posSum / brand.impressions : 0;
  const nonBrandPos = nonBrand.impressions > 0 ? nonBrand.posSum / nonBrand.impressions : 0;
  const totalClicks = brand.clicks + nonBrand.clicks;
  const nonBrandShare = totalClicks > 0 ? nonBrand.clicks / totalClicks : 0;

  // ── Insight: Brand vs Non-Brand Split ────────────────────────────
  insights.push({
    type: 'brand-analysis',
    severity: nonBrandShare < 0.4 ? 'high' : nonBrandShare < 0.6 ? 'medium' : 'info',
    title: `Brand/Non-Brand Split: ${Math.round((1 - nonBrandShare) * 100)}% / ${Math.round(nonBrandShare * 100)}%`,
    description:
      nonBrandShare < 0.4
        ? `Only ${Math.round(nonBrandShare * 100)}% of your clicks come from non-brand queries. Your organic discovery is low — focus content strategy on non-brand keyword targets.`
        : nonBrandShare >= 0.7
          ? `${Math.round(nonBrandShare * 100)}% of clicks are non-brand — your content strategy drives strong organic discovery.`
          : `Balanced brand/non-brand mix. Continue building non-brand content to increase organic discovery.`,
    data: {
      brand: {
        queryCount: brand.queries.length,
        clicks: brand.clicks,
        impressions: brand.impressions,
        avgCtr: Number((brandCtr * 100).toFixed(2)),
        avgPosition: Number(brandPos.toFixed(1)),
        topQueries: brand.queries
          .sort((a, b) => b.clicks - a.clicks)
          .slice(0, 5)
          .map((q) => ({ query: q.query, clicks: q.clicks, impressions: q.impressions })),
      },
      nonBrand: {
        queryCount: nonBrand.queries.length,
        clicks: nonBrand.clicks,
        impressions: nonBrand.impressions,
        avgCtr: Number((nonBrandCtr * 100).toFixed(2)),
        avgPosition: Number(nonBrandPos.toFixed(1)),
        topQueries: nonBrand.queries
          .sort((a, b) => b.clicks - a.clicks)
          .slice(0, 10)
          .map((q) => ({ query: q.query, clicks: q.clicks, impressions: q.impressions })),
      },
      nonBrandShare: Number((nonBrandShare * 100).toFixed(1)),
      brandTokens,
    },
    suggestedAction:
      nonBrandShare < 0.4
        ? "Create content targeting non-brand informational and transactional keywords. Prioritize topics where competitors rank but you don't."
        : 'Monitor the brand/non-brand ratio monthly. Aim for a healthy 30-40% brand / 60-70% non-brand split.',
    projectedImpact: 0, // informational
  });

  // ── Insight: Non-Brand opportunities (high impression, low CTR) ──
  const nonBrandOpportunities = nonBrand.queries
    .filter((q) => q.impressions > 50 && (q.ctr || 0) < 0.03 && (q.position || 100) <= 15)
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 10);

  if (nonBrandOpportunities.length > 0) {
    const totalOppImpressions = nonBrandOpportunities.reduce((s, q) => s + q.impressions, 0);
    // If they could reach expected CTR, how many more clicks?
    const projectedGain = Math.round(totalOppImpressions * 0.05); // conservative 5% CTR target

    insights.push({
      type: 'brand-analysis',
      severity: projectedGain > 50 ? 'high' : 'medium',
      title: `${nonBrandOpportunities.length} non-brand keywords with untapped CTR`,
      description: `These non-brand keywords have ${totalOppImpressions.toLocaleString()} impressions but low CTR. Improving title/description could add ~${projectedGain} monthly clicks.`,
      data: {
        opportunities: nonBrandOpportunities.map((q) => ({
          query: q.query,
          position: Number((q.position || 0).toFixed(1)),
          impressions: q.impressions,
          clicks: q.clicks,
          ctr: Number(((q.ctr || 0) * 100).toFixed(2)),
        })),
      },
      suggestedAction:
        'Rewrite meta titles and descriptions for these non-brand keywords to improve CTR.',
      projectedImpact: projectedGain,
      agentAction: 'optimize_non_brand_meta',
    });
  }

  return insights;
}

// Export for testing
export { extractBrandTokens, classifyQuery, levenshtein };
