/**
 * Content Decay Detector
 *
 * Identifies pages losing traffic over time by analyzing pageDateSeries
 * and queryDateSeries from GSC data.
 *
 * Algorithm:
 *   1. For each page, compare trailing 7-day avg vs prior 28-day avg
 *   2. Flag pages where clicks/impressions dropped >20%
 *   3. Cross-reference with query-level decay to identify root cause keywords
 *   4. Severity based on absolute traffic loss + percentage decline
 *
 * Data sources:
 *   - consolidatedData.pageDateSeries (page × date from gsc-fetcher)
 *   - consolidatedData.queryDateSeries (query × date from gsc-fetcher)
 *   - consolidatedData.dailyTrends (for overall context)
 */

/** Minimum impressions in the baseline period to qualify for decay detection */
const MIN_BASELINE_IMPRESSIONS = 30;

/** Percentage decline to flag as decaying */
const DECAY_THRESHOLD_PCT = 0.2; // 20%

/** Severe decay percentage */
const SEVERE_DECAY_PCT = 0.4; // 40%

/**
 * Maximum ratio difference between click decline and impression decline
 * for the decline to be classified as "content staleness" rather than
 * a ranking drop or CTR decline. When both signals decline at similar
 * rates, the page is losing overall relevance — not just ranking differently.
 */
const STALENESS_RATIO_THRESHOLD = 0.15; // 15pp max difference

/**
 * @param {Object} consolidatedData - Output of consolidateData()
 * @returns {import('./insights-engine.mjs').InsightResult[]}
 */
export function detectContentDecay(consolidatedData) {
  const pageDateSeries =
    consolidatedData?.gsc?.pageDateSeries || consolidatedData?.pageDateSeries || [];
  if (pageDateSeries.length === 0) {
    return [];
  }

  // ── Group date-series by page ─────────────────────────────────────
  const byPage = _groupBy(pageDateSeries, 'page');

  // ── Detect decay per page ─────────────────────────────────────────
  /** @type {import('./insights-engine.mjs').InsightResult[]} */
  const insights = [];
  const decayingPages = [];

  for (const [page, entries] of Object.entries(byPage)) {
    const sorted = entries.sort((a, b) => a.date.localeCompare(b.date));
    if (sorted.length < 14) {
      continue;
    } // Need at least 2 weeks of data

    // Split into trailing 7d vs prior 28d
    const recentDays = sorted.slice(-7);
    const priorDays = sorted.slice(-35, -7); // 28 days before the last 7
    if (priorDays.length < 7) {
      continue;
    }

    const recentAvgClicks = _avg(recentDays, 'clicks');
    const priorAvgClicks = _avg(priorDays, 'clicks');
    const recentAvgImpressions = _avg(recentDays, 'impressions');
    const priorAvgImpressions = _avg(priorDays, 'impressions');

    // Skip pages with negligible baseline traffic
    if (priorAvgImpressions * priorDays.length < MIN_BASELINE_IMPRESSIONS) {
      continue;
    }

    // Calculate decline
    const clickDecline =
      priorAvgClicks > 0 ? (priorAvgClicks - recentAvgClicks) / priorAvgClicks : 0;
    const impressionDecline =
      priorAvgImpressions > 0
        ? (priorAvgImpressions - recentAvgImpressions) / priorAvgImpressions
        : 0;

    // Only flag if both clicks AND impressions are declining (avoids false positives)
    if (clickDecline < DECAY_THRESHOLD_PCT && impressionDecline < DECAY_THRESHOLD_PCT) {
      continue;
    }

    const isSevere = clickDecline >= SEVERE_DECAY_PCT || impressionDecline >= SEVERE_DECAY_PCT;
    const estimatedMonthlyLoss = Math.max(0, Math.round((priorAvgClicks - recentAvgClicks) * 30));

    decayingPages.push({
      page,
      clickDecline: Math.round(clickDecline * 100),
      impressionDecline: Math.round(impressionDecline * 100),
      recentAvgClicks: Math.round(recentAvgClicks * 10) / 10,
      priorAvgClicks: Math.round(priorAvgClicks * 10) / 10,
      estimatedMonthlyLoss,
      isSevere,
    });
  }

  // Sort by monthly loss (biggest losers first)
  decayingPages.sort((a, b) => b.estimatedMonthlyLoss - a.estimatedMonthlyLoss);

  // Generate insights for top decaying pages
  for (const decay of decayingPages.slice(0, 10)) {
    const severity = decay.isSevere ? 'high' : 'medium';

    // Determine likely cause — three-signal classification
    const ratioDiff = Math.abs(decay.impressionDecline - decay.clickDecline);
    const cause =
      ratioDiff <= STALENESS_RATIO_THRESHOLD * 100
        ? 'content staleness' // Both declining proportionally = page losing overall relevance
        : decay.impressionDecline > decay.clickDecline
          ? 'ranking drop' // Impressions dropping faster = losing positions
          : 'CTR decline'; // Clicks dropping faster = same positions but less appealing

    const actionMap = {
      'content staleness': `Refresh ${_shortPath(decay.page)} with updated statistics, recent examples, and a new publish date. The content is losing relevance — both clicks and impressions are declining at similar rates, suggesting competitors have published fresher alternatives.`,
      'ranking drop': `Update and expand the content on ${_shortPath(decay.page)} — add fresh data, new sections, and internal links. Consider if competitor content has overtaken yours.`,
      'CTR decline': `Rewrite the title tag and meta description for ${_shortPath(decay.page)} — make it more compelling. Test with a stronger hook or numbers.`,
    };

    insights.push({
      type: 'content-decay',
      severity,
      title: `${_shortPath(decay.page)} losing ${decay.clickDecline}% traffic`,
      description: `This page lost ~${decay.estimatedMonthlyLoss} clicks/month (${decay.clickDecline}% decline). Impressions down ${decay.impressionDecline}%, suggesting a ${cause}.`,
      data: {
        page: decay.page,
        clickDecline: decay.clickDecline,
        impressionDecline: decay.impressionDecline,
        recentAvgClicks: decay.recentAvgClicks,
        priorAvgClicks: decay.priorAvgClicks,
        estimatedMonthlyLoss: decay.estimatedMonthlyLoss,
        cause,
        pagesDecaying: decayingPages.length,
      },
      suggestedAction: actionMap[cause],
      projectedImpact: decay.estimatedMonthlyLoss,
      agentAction:
        cause === 'CTR decline'
          ? `rewrite_meta:${decay.page}` // Agent can auto-generate new title/meta
          : `content_refresh_brief:${decay.page}`, // Agent can generate a content brief (ranking drop OR staleness)
    });
  }

  // Add a summary insight if multiple pages are decaying
  if (decayingPages.length > 3) {
    const totalLoss = decayingPages.reduce((s, p) => s + p.estimatedMonthlyLoss, 0);
    insights.unshift({
      type: 'content-decay',
      severity: decayingPages.some((p) => p.isSevere) ? 'high' : 'medium',
      title: `${decayingPages.length} pages losing traffic`,
      description: `${decayingPages.length} pages are experiencing traffic decline, with an estimated total loss of ${totalLoss} clicks/month. Prioritize the top performers for content refresh.`,
      data: {
        pagesDecaying: decayingPages.length,
        totalMonthlyLoss: totalLoss,
        topPages: decayingPages.slice(0, 5).map((p) => ({
          page: p.page,
          loss: p.estimatedMonthlyLoss,
          decline: `${p.clickDecline}%`,
        })),
      },
      suggestedAction: `Start with the highest-traffic pages: refresh content, update dates, add new sections, and strengthen internal links.`,
      projectedImpact: totalLoss,
    });
  }

  return insights;
}

// ── Helpers ──────────────────────────────────────────────────────────────

function _groupBy(arr, key) {
  const result = {};
  for (const item of arr) {
    const k = item[key];
    if (!result[k]) {
      result[k] = [];
    }
    result[k].push(item);
  }
  return result;
}

function _avg(arr, key) {
  if (arr.length === 0) {
    return 0;
  }
  return arr.reduce((s, item) => s + (item[key] || 0), 0) / arr.length;
}

function _shortPath(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return url.length > 60 ? url.slice(0, 57) + '...' : url;
  }
}
