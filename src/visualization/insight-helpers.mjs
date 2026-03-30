/**
 * Insight Engine — Helper utilities for insight computation.
 * Shared across all insight builder modules.
 */

// ── Helper utilities for insight computation ─────────────────────────────

/** Estimate clicks from position (average CTR curves) */
export function estimateClicksFromPosition(position, impressions) {
  const ctrByPosition = {
    1: 0.28,
    2: 0.15,
    3: 0.11,
    4: 0.08,
    5: 0.06,
    6: 0.05,
    7: 0.04,
    8: 0.03,
    9: 0.03,
    10: 0.02,
    15: 0.005,
    20: 0.002,
  };
  const pos = Math.round(position);
  const expectedCTR = ctrByPosition[pos] || (pos <= 10 ? 0.02 : 0.003);
  return Math.max(1, Math.round(impressions * expectedCTR));
}

/** Capitalize first letter of each word */
export function capitalizeKeyword(kw) {
  return kw.replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Build lookup maps used across all insight computations.
 * @returns {{ queryToPages, getPageContent, getBestPageForQuery }}
 */
export function buildLookupMaps(consolidatedData, contentInsights) {
  // Query → Pages lookup from raw GSC queryPageMap
  const qpMap = consolidatedData?.gsc?.queryPageMap || [];
  const queryToPages = {};
  for (const row of qpMap) {
    if (!queryToPages[row.query]) {
      queryToPages[row.query] = [];
    }
    queryToPages[row.query].push({
      page: row.page,
      clicks: row.clicks || 0,
      impressions: row.impressions || 0,
      ctr: row.ctr || 0,
      position: row.position || 0,
    });
  }

  // Page URL → content audit data (titles, descriptions, specific actions)
  const pageContentMap = {};
  if (contentInsights && Array.isArray(contentInsights)) {
    for (const ci of contentInsights) {
      if (ci.url) {
        pageContentMap[ci.url] = ci;
        // Also map without trailing slash and by path
        const noSlash = ci.url.endsWith('/') ? ci.url.slice(0, -1) : ci.url + '/';
        pageContentMap[noSlash] = ci;
      }
    }
  }

  /** Look up content audit for a page URL */
  function getPageContent(pageUrl) {
    if (!pageUrl) {
      return null;
    }
    return (
      pageContentMap[pageUrl] ||
      pageContentMap[pageUrl.replace(/\/$/, '')] ||
      pageContentMap[pageUrl + '/'] ||
      null
    );
  }

  /** Get the best page for a query from queryPageMap */
  function getBestPageForQuery(query) {
    const pages = queryToPages[query];
    if (!pages || pages.length === 0) {
      return null;
    }
    return pages.sort((a, b) => a.position - b.position)[0]; // best position first
  }

  return { qpMap, queryToPages, getPageContent, getBestPageForQuery };
}

// ── Page GSC Performance Lookup ────────────────────────────────────────────

/**
 * Look up GSC search performance data for a specific page URL.
 * Returns top keywords, total impressions/clicks, and avg position.
 */
export function getPageGSCData(pageUrl, lookups) {
  const empty = { keywords: [], totalImpressions: 0, totalClicks: 0, avgPosition: 0 };
  if (!pageUrl || !lookups?.qpMap) {
    return empty;
  }

  // Find all query-page rows matching this URL (handle trailing slash variants)
  const normalizedUrl = pageUrl.replace(/\/$/, '');
  const matches = lookups.qpMap.filter((row) => {
    const rowPage = (row.page || '').replace(/\/$/, '');
    return rowPage === normalizedUrl || rowPage === normalizedUrl + '/';
  });

  if (matches.length === 0) {
    return empty;
  }

  // Sort by impressions desc to get top keywords
  const sorted = [...matches].sort((a, b) => (b.impressions || 0) - (a.impressions || 0));
  const totalImpressions = sorted.reduce((s, r) => s + (r.impressions || 0), 0);
  const totalClicks = sorted.reduce((s, r) => s + (r.clicks || 0), 0);
  const avgPosition =
    sorted.length > 0 ? sorted.reduce((s, r) => s + (r.position || 0), 0) / sorted.length : 0;

  return {
    keywords: sorted.slice(0, 5).map((r) => ({
      query: r.query,
      impressions: r.impressions || 0,
      clicks: r.clicks || 0,
      position: r.position || 0,
      ctr: r.ctr || 0,
    })),
    totalImpressions,
    totalClicks,
    avgPosition,
  };
}
