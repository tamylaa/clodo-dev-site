/**
 * Cross-Signal Detector
 *
 * Correlates outputs from multiple detectors to produce composite insights
 * that individual detectors cannot identify in isolation.
 *
 * Current cross-signals:
 *   1. Decay + Cannibalization → "A newer page is stealing your traffic"
 *      When a page is both decaying AND one of its queries is cannibalized,
 *      the root cause is likely internal competition — not external factors.
 *
 * Architecture:
 *   Runs AFTER all primary detectors in the insights engine.
 *   Receives the merged insight list and annotates / inserts composite insights.
 *
 * @module insights/cross-signal-detector
 */

// ── Thresholds ───────────────────────────────────────────────────────────

/** Minimum projected monthly click loss to qualify as cross-signal */
const MIN_MONTHLY_LOSS = 10;

/** Minimum total impressions for the cannibalized query to qualify */
const MIN_CANNIBAL_IMPRESSIONS = 50;

/**
 * Detect cross-signal patterns across existing insights.
 *
 * @param {import('./insights-engine.mjs').InsightResult[]} allInsights - Merged output from primary detectors
 * @param {Object} consolidatedData - Output of consolidateData() (for enrichment)
 * @returns {import('./insights-engine.mjs').InsightResult[]}
 */
export function detectCrossSignals(allInsights, _consolidatedData) {
  if (!Array.isArray(allInsights) || allInsights.length === 0) {
    return [];
  }

  /** @type {import('./insights-engine.mjs').InsightResult[]} */
  const crossInsights = [];

  // ── Build lookup maps from existing insights ───────────────────────
  const decayByPage = new Map();
  const cannibalByPage = new Map();

  for (const insight of allInsights) {
    if (insight.type === 'content-decay' && insight.data?.page) {
      decayByPage.set(_normUrl(insight.data.page), insight);
    }
    if (insight.type === 'cannibalization') {
      // Map each page in the cannibalization insight (winner + losers)
      const pages = [];
      if (insight.data?.winner?.page) {
        pages.push(insight.data.winner.page);
      }
      if (insight.data?.losers) {
        for (const l of insight.data.losers) {
          if (l.page) {
            pages.push(l.page);
          }
        }
      }
      for (const page of pages) {
        const key = _normUrl(page);
        if (!cannibalByPage.has(key)) {
          cannibalByPage.set(key, []);
        }
        cannibalByPage.get(key).push(insight);
      }
    }
  }

  // ── Cross-reference: decay ∩ cannibalization ───────────────────────
  const matchedPages = [];

  for (const [pageKey, decayInsight] of decayByPage) {
    const cannibalInsights = cannibalByPage.get(pageKey);
    if (!cannibalInsights?.length) {
      continue;
    }

    const monthlyLoss = decayInsight.data?.estimatedMonthlyLoss || 0;
    if (monthlyLoss < MIN_MONTHLY_LOSS) {
      continue;
    }

    // Find the strongest cannibalization signal for this page
    const strongest = cannibalInsights.reduce((best, ci) =>
      (ci.data?.totalImpressions || 0) > (best.data?.totalImpressions || 0) ? ci : best
    );

    if ((strongest.data?.totalImpressions || 0) < MIN_CANNIBAL_IMPRESSIONS) {
      continue;
    }

    // Determine if this page is the winner or loser in the cannibalization
    const isWinner =
      strongest.data?.winner?.page && _normUrl(strongest.data.winner.page) === pageKey;

    matchedPages.push({
      page: decayInsight.data.page,
      query: strongest.data?.query || '',
      monthlyLoss,
      clickDecline: decayInsight.data?.clickDecline || 0,
      impressionDecline: decayInsight.data?.impressionDecline || 0,
      cannibalPageCount: strongest.data?.pageCount || 2,
      isWinner,
      competingPage: isWinner
        ? strongest.data?.losers?.[0]?.page || ''
        : strongest.data?.winner?.page || '',
    });
  }

  if (matchedPages.length === 0) {
    return crossInsights.length
      ? crossInsights
      : _detectAdditionalCrossSignals(allInsights, crossInsights);
  }

  // Sort by monthly loss — biggest impact first
  matchedPages.sort((a, b) => b.monthlyLoss - a.monthlyLoss);

  // Generate per-page cross-signal insights (top 5)
  for (const match of matchedPages.slice(0, 5)) {
    const severity =
      match.monthlyLoss >= 100 ? 'critical' : match.monthlyLoss >= 30 ? 'high' : 'medium';

    const competitorContext = match.isWinner
      ? `Another page (${_shortPath(match.competingPage)}) is diluting your ranking authority.`
      : `A competing page (${_shortPath(match.competingPage)}) may be stealing traffic from this page.`;

    crossInsights.push({
      type: 'cross-signal',
      severity,
      title: `${_shortPath(match.page)} — decay + cannibalization detected`,
      description: `This page is losing ~${match.monthlyLoss} clicks/month AND competes for "${_truncate(match.query, 35)}" across ${match.cannibalPageCount} pages. ${competitorContext}`,
      data: {
        page: match.page,
        query: match.query,
        monthlyLoss: match.monthlyLoss,
        clickDecline: match.clickDecline,
        impressionDecline: match.impressionDecline,
        cannibalPageCount: match.cannibalPageCount,
        competingPage: match.competingPage,
        isWinner: match.isWinner,
        signal: 'decay-cannibalization',
      },
      suggestedAction: match.isWinner
        ? `Consolidate: redirect ${_shortPath(match.competingPage)} to ${_shortPath(match.page)} and merge the best content. This resolves both the cannibalization and the traffic decline.`
        : `Consolidate: redirect ${_shortPath(match.page)} to ${_shortPath(match.competingPage)} — the competing page has stronger signals. Merge your best content before redirecting.`,
      projectedImpact: match.monthlyLoss,
      agentAction: `content_refresh_brief:${match.page}`,
    });
  }

  // Add summary insight if multiple pages hit
  if (matchedPages.length >= 2) {
    const totalLoss = matchedPages.reduce((s, m) => s + m.monthlyLoss, 0);
    crossInsights.unshift({
      type: 'cross-signal',
      severity: matchedPages.some((m) => m.monthlyLoss >= 100) ? 'critical' : 'high',
      title: `${matchedPages.length} pages affected by decay + cannibalization`,
      description: `${matchedPages.length} pages are both losing traffic AND competing internally for the same keywords, with a combined estimated loss of ~${totalLoss} clicks/month. Internal competition is likely accelerating the decline.`,
      data: {
        pagesAffected: matchedPages.length,
        totalMonthlyLoss: totalLoss,
        topPages: matchedPages.slice(0, 3).map((m) => ({
          page: m.page,
          query: m.query,
          loss: m.monthlyLoss,
        })),
        signal: 'decay-cannibalization-summary',
      },
      suggestedAction: `Prioritize the highest-traffic pages. For each: consolidate competing pages via 301 redirects, merge the best content, and refresh with updated data.`,
      projectedImpact: totalLoss,
    });
  }

  return _detectAdditionalCrossSignals(allInsights, crossInsights);
}

/**
 * Detect additional cross-signal patterns beyond decay+cannibalization.
 */
function _detectAdditionalCrossSignals(allInsights, crossInsights) {
  // ── Quick-win ∩ Cannibalization: fix cannibalization first to unlock the quick win
  const quickWinsByPage = new Map();
  const cannibalByQuery = new Map();
  const thinByPage = new Map();
  const decayByPage2 = new Map();

  for (const insight of allInsights) {
    if (insight.type === 'quick-win' && insight.data?.page) {
      quickWinsByPage.set(_normUrl(insight.data.page), insight);
    }
    if (insight.type === 'cannibalization' && insight.data?.query) {
      cannibalByQuery.set(insight.data.query.toLowerCase(), insight);
    }
    if (insight.type === 'thin-content' && insight.data?.pages) {
      for (const p of insight.data.pages) {
        thinByPage.set(_normUrl(p.url || p.page || ''), insight);
      }
    }
    if (insight.type === 'content-decay' && insight.data?.page) {
      decayByPage2.set(_normUrl(insight.data.page), insight);
    }
  }

  // Quick-win + cannibalization: keyword is both striking distance AND cannibalized
  for (const [_pageKey, qwInsight] of quickWinsByPage) {
    const query = (qwInsight.data?.query || '').toLowerCase();
    const cannibal = cannibalByQuery.get(query);
    if (!cannibal) {
      continue;
    }
    crossInsights.push({
      type: 'cross-signal',
      severity: 'high',
      title: `"${_truncate(query, 35)}" — quick win blocked by cannibalization`,
      description: `This keyword is at striking distance (position ${qwInsight.data?.position?.toFixed(1)}) but ${cannibal.data?.pageCount || 2} pages compete for it. Fix the cannibalization first to unlock the ranking jump.`,
      data: {
        signal: 'quickwin-cannibalization',
        query,
        page: qwInsight.data.page,
        cannibalPageCount: cannibal.data?.pageCount,
      },
      suggestedAction: `Consolidate competing pages for "${_truncate(query, 35)}" to concentrate ranking signals, then the quick win should activate naturally.`,
      projectedImpact: qwInsight.projectedImpact || 0,
    });
    if (crossInsights.length >= 10) {
      break;
    }
  }

  // Thin content + decay: thin pages decaying faster — content depth is the root cause
  for (const [pageKey, _thinInsight] of thinByPage) {
    const decayInsight = decayByPage2.get(pageKey);
    if (!decayInsight) {
      continue;
    }
    crossInsights.push({
      type: 'cross-signal',
      severity: 'high',
      title: `${_shortPath(pageKey)} — thin content accelerating decay`,
      description: `This page has thin content and is losing traffic. The lack of depth makes it vulnerable to competitors with richer content.`,
      data: {
        signal: 'thin-decay',
        page: pageKey,
        monthlyLoss: decayInsight.data?.estimatedMonthlyLoss || 0,
      },
      suggestedAction: `Expand the content depth on this page — add sections, examples, and data to at least 800 words. This addresses both the thin content flag and the traffic decline.`,
      projectedImpact: decayInsight.data?.estimatedMonthlyLoss || 0,
    });
    if (crossInsights.length >= 12) {
      break;
    }
  }

  return crossInsights;
}

// ── Helpers ──────────────────────────────────────────────────────────────

/** Normalise URLs for comparison (lowercase, strip trailing slash) */
function _normUrl(url) {
  try {
    const u = new URL(url);
    return (u.origin + u.pathname).toLowerCase().replace(/\/$/, '');
  } catch {
    return (url || '').toLowerCase().replace(/\/$/, '');
  }
}

function _shortPath(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return url?.length > 60 ? url.slice(0, 57) + '…' : url || '';
  }
}

function _truncate(str, max) {
  if (!str) {
    return '';
  }
  return str.length > max ? str.slice(0, max - 1) + '…' : str;
}
