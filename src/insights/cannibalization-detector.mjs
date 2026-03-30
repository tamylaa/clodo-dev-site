/**
 * Cannibalization Detector
 *
 * Identifies keywords where multiple pages from the same domain compete
 * against each other in search results, diluting ranking potential.
 *
 * Data source: consolidatedData.queryPageMapping.cannibalization[]
 * (already computed by consolidator.mjs — but never surfaced until now)
 *
 * Severity rules:
 *   critical — high-impression keyword (>500/mo) with 3+ competing pages
 *   high     — high-impression keyword with 2 competing pages
 *   medium   — moderate-impression keyword (100-500) with 2+ pages
 *   low      — low-impression keyword with 2+ pages
 *
 * Suggested actions include which page to consolidate content to (highest CTR)
 * and whether to add canonical tags or 301 redirects.
 */

/**
 * @param {Object} consolidatedData - Output of consolidateData()
 * @returns {import('./insights-engine.mjs').InsightResult[]}
 */
export function detectCannibalization(consolidatedData) {
  const qpm = consolidatedData?.queryPageMapping;
  if (!qpm?.cannibalization?.length) {
    return [];
  }

  /** @type {import('./insights-engine.mjs').InsightResult[]} */
  const insights = [];

  for (const item of qpm.cannibalization) {
    const { query, pages } = item;
    if (!pages || pages.length < 2) {
      continue;
    }

    const pageCount = item.pageCount || pages.length;
    const totalImpressions =
      item.totalImpressions || pages.reduce((s, p) => s + (p.impressions || 0), 0);

    // Determine severity based on impressions + page count
    let severity = 'low';
    if (totalImpressions > 500 && pageCount >= 3) {
      severity = 'critical';
    } else if (totalImpressions > 500) {
      severity = 'high';
    } else if (totalImpressions > 100) {
      severity = 'medium';
    }

    // Find the "winner" using composite score: clicks (40%) + CTR (30%) + position (30%)
    // This prevents a low-traffic page with artificially high CTR from "winning"
    const maxClicks = Math.max(...pages.map((p) => p.clicks || 0), 1);
    const maxCtr = Math.max(...pages.map((p) => p.ctr || 0), 0.001);
    const scored = pages.map((p) => {
      const clickScore = (p.clicks || 0) / maxClicks;
      const ctrScore = (p.ctr || 0) / maxCtr;
      const posScore = p.position > 0 ? Math.max(0, 1 - (p.position - 1) / 20) : 0;
      return { ...p, _winnerScore: clickScore * 0.4 + ctrScore * 0.3 + posScore * 0.3 };
    });
    scored.sort((a, b) => b._winnerScore - a._winnerScore);
    const winner = scored[0];
    const losers = scored.slice(1);

    // Estimate click gain: if all impressions went to the winner's CTR
    const currentClicks = pages.reduce((s, p) => s + (p.clicks || 0), 0);
    const potentialClicks = Math.round(totalImpressions * (winner.ctr || 0));
    const projectedGain = Math.max(0, potentialClicks - currentClicks);

    // Determine fix strategy
    const strategy = losers.every((l) => l.clicks === 0)
      ? 'canonical' // Losers get zero clicks → just add canonical to winner
      : pageCount >= 3
        ? 'consolidate' // 3+ pages → merge content into winner
        : 'differentiate'; // 2 pages with clicks → differentiate intent/content

    const strategyText = {
      canonical: `Add canonical tag pointing to ${_shortPath(winner.page)}`,
      consolidate: `Merge content from ${pageCount - 1} competing pages into ${_shortPath(winner.page)}, then 301 redirect`,
      differentiate: `Differentiate search intent — one page for informational, one for transactional`,
    };

    insights.push({
      type: 'cannibalization',
      severity,
      title: `"${_truncate(query, 40)}" ranks on ${pageCount} pages`,
      description: `The keyword "${query}" has ${pageCount} pages competing in search results with ${(totalImpressions || 0).toLocaleString()} total impressions. This splits your ranking signal and hurts all pages.`,
      data: {
        query,
        pageCount,
        totalImpressions,
        currentClicks,
        potentialClicks,
        projectedGain,
        winner: {
          page: winner.page,
          position: winner.position,
          ctr: winner.ctr,
          clicks: winner.clicks,
        },
        losers: losers.map((l) => ({
          page: l.page,
          position: l.position,
          ctr: l.ctr,
          clicks: l.clicks,
        })),
        strategy,
      },
      suggestedAction: strategyText[strategy],
      projectedImpact: projectedGain,
      agentAction: strategy === 'canonical' ? `add_canonical:${winner.page}` : null, // Only canonical can be auto-applied safely
    });
  }

  return insights;
}

function _truncate(str, max) {
  return str.length > max ? str.slice(0, max - 1) + '…' : str;
}

function _shortPath(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return url.slice(0, 60);
  }
}
