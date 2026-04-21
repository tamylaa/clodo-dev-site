/**
 * EMD (Exact Match Domain) Over-Optimization Risk Detector
 *
 * Detects when a site's domain keyword appears in ALL of: title, H1,
 * and meta description simultaneously — a pattern that search engines
 * increasingly penalize as over-optimization.
 *
 * Why this matters:
 *   - Google's EMD update (2012+) devalues sites that rely on exact-match
 *     domains stuffed with the same keyword across every element.
 *   - A page with the domain keyword echoed in title + H1 + meta looks
 *     like it's optimizing FOR the domain name rather than FOR the user.
 *   - This is especially risky for pSEO-style sites with thin content.
 *
 * Classification:
 *   1. Extract "domain keywords" from the hostname (strip TLDs, split on hyphens)
 *   2. For each page, check if the keyword appears in title AND H1 AND meta
 *   3. Flag pages where all three match as over-optimized
 *   4. Flag site-wide if >30% of pages exhibit this pattern
 *
 * Data requirements:
 *   - options.contentAudit (from content-analyzer.mjs)
 *   - options.siteUrl OR consolidatedData.siteUrl
 *
 * @module insights/emd-risk-detector
 */

// ── Thresholds ───────────────────────────────────────────────────────────

/** Minimum pages scanned to produce a meaningful EMD risk assessment */
const MIN_PAGES_SCANNED = 3;

/** Percentage of pages that must exhibit the pattern to flag site-wide risk */
const SITE_WIDE_THRESHOLD_PCT = 0.3; // 30%

/** Minimum domain token length to consider (avoids matching "a", "to", etc.) */
const MIN_TOKEN_LENGTH = 3;

/**
 * Detect EMD over-optimization risk across scanned pages.
 *
 * @param {Object} consolidatedData - Output of consolidateData()
 * @param {Object} [options]
 * @param {Object} [options.contentAudit] - Output of analyzePages() from content-analyzer
 * @param {string} [options.siteUrl] - Explicit site URL
 * @returns {import('./insights-engine.mjs').InsightResult[]}
 */
export function detectEmdRisk(consolidatedData, options = {}) {
  const siteUrl = options.siteUrl || consolidatedData?.siteUrl || '';
  const contentAudit = options.contentAudit;

  if (!siteUrl || !contentAudit?.pages?.length) {
    return [];
  }

  // ── 1. Extract domain keywords ────────────────────────────────────
  const domainTokens = _extractDomainTokens(siteUrl);
  if (domainTokens.length === 0) {
    return [];
  }

  // ── 2. Scan pages for over-optimization pattern ───────────────────
  const scannedPages = contentAudit.pages.filter((p) => p.elements && !p.error);
  const eligiblePages = scannedPages.filter(_isConfidenceEligible);
  if (eligiblePages.length < MIN_PAGES_SCANNED) {
    return [];
  }
  const lowConfidenceExcludedCount = Math.max(0, scannedPages.length - eligiblePages.length);

  const flaggedPages = [];

  for (const page of eligiblePages) {
    const el = page.elements;
    const titleLower = (el.title || '').toLowerCase();
    const h1Lower = (el.h1s || []).map((h) => h.toLowerCase()).join(' ');
    const metaLower = (el.metaDescription || '').toLowerCase();

    // Check if ANY domain token appears in ALL three elements
    for (const token of domainTokens) {
      const inTitle = titleLower.includes(token);
      const inH1 = h1Lower.includes(token);
      const inMeta = metaLower.includes(token);

      if (inTitle && inH1 && inMeta) {
        flaggedPages.push({
          url: page.url,
          token,
          title: el.title || '',
          h1: el.h1s?.[0] || '',
          wordCount: el.wordCount || 0,
        });
        break; // One matching token per page is sufficient
      }
    }
  }

  if (flaggedPages.length === 0) {
    return [];
  }

  // ── 3. Generate insights ──────────────────────────────────────────
  /** @type {import('./insights-engine.mjs').InsightResult[]} */
  const insights = [];
  const overOptPct = Math.round((flaggedPages.length / eligiblePages.length) * 100);
  const isSiteWide = flaggedPages.length / eligiblePages.length >= SITE_WIDE_THRESHOLD_PCT;

  // Site-wide EMD risk insight
  if (isSiteWide) {
    insights.push({
      type: 'emd-risk',
      severity: overOptPct >= 60 ? 'high' : 'medium',
      title: `${overOptPct}% of pages show EMD over-optimization pattern`,
      description: `${flaggedPages.length} of ${eligiblePages.length} confidence-eligible pages repeat domain keywords ("${domainTokens.slice(0, 2).join('", "')}") in the title, H1, AND meta description simultaneously. This saturation pattern can trigger Google's EMD algorithm to devalue your rankings.`,
      data: {
        flaggedCount: flaggedPages.length,
        scannedCount: eligiblePages.length,
        overOptPct,
        lowConfidenceExcludedCount,
        confidencePolicy: 'high-medium-only',
        domainTokens: domainTokens.slice(0, 3),
        topPages: flaggedPages.slice(0, 5).map((p) => ({
          url: p.url,
          token: p.token,
          wordCount: p.wordCount,
        })),
      },
      suggestedAction: `Diversify your on-page optimization: use synonyms and related terms in H1s and meta descriptions instead of repeating "${domainTokens[0]}" verbatim. Focus titles on user intent, not keyword repetition.`,
      projectedImpact: Math.round(flaggedPages.length * 5), // Conservative: 5 clicks/page improvement
      agentAction: 'rewrite_meta:emd_diversification',
    });
  }

  // Individual page alerts (top 3, only if not already covered by site-wide)
  const pagesToAlert = isSiteWide ? flaggedPages.slice(0, 3) : flaggedPages.slice(0, 5);
  for (const page of pagesToAlert) {
    const thinWarning =
      page.wordCount > 0 && page.wordCount < 300
        ? ' This page also has thin content, compounding the risk.'
        : '';

    insights.push({
      type: 'emd-risk',
      severity: page.wordCount > 0 && page.wordCount < 300 ? 'high' : 'medium',
      title: `${_shortPath(page.url)} — keyword "${page.token}" saturated across title, H1, meta`,
      description: `The domain keyword "${page.token}" appears in the title, H1, and meta description of this page.${thinWarning} Search engines may interpret this as manipulation rather than relevance.`,
      data: {
        url: page.url,
        token: page.token,
        title: page.title,
        h1: page.h1,
        wordCount: page.wordCount,
        isThin: page.wordCount > 0 && page.wordCount < 300,
      },
      suggestedAction: `Rewrite the H1 to use a natural variation (e.g., a user-focused question). Use the exact keyword in the title if it helps CTR, but vary the meta description to describe benefits, not just repeat keywords.`,
      projectedImpact: 5,
      agentAction: `rewrite_meta:${page.url}`,
    });
  }

  return insights;
}

// ── Helpers ──────────────────────────────────────────────────────────────

/**
 * Extract meaningful keywords from a domain name.
 * "best-running-shoes.com" → ["best", "running", "shoes"]
 * "acme-shop.myshopify.com" → ["acme", "shop"]
 *
 * @param {string} siteUrl
 * @returns {string[]}
 */
function _extractDomainTokens(siteUrl) {
  try {
    const host = new URL(siteUrl).hostname;
    // Strip common TLD patterns and www
    const core = host
      .replace(/\.(com|org|net|io|co|dev|app|shop|store|xyz|info|biz)$/i, '')
      .replace(/\.myshopify$/i, '')
      .replace(/^www\./, '');
    // Split on dots, hyphens, underscores
    return core
      .split(/[.\-_]+/)
      .map((t) => t.toLowerCase())
      .filter((t) => t.length >= MIN_TOKEN_LENGTH);
  } catch {
    return [];
  }
}

/** Common stop words that shouldn't count as domain keywords */
const _STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'are',
  'but',
  'not',
  'you',
  'all',
  'can',
  'had',
  'her',
  'was',
  'one',
  'our',
  'out',
  'has',
  'get',
  'best',
  'top',
  'new',
  'www',
  'com',
]);

function _shortPath(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return url?.length > 60 ? url.slice(0, 57) + '…' : url || '';
  }
}

function _isConfidenceEligible(page) {
  const confidence = page?.extractionConfidence || page?.elements?.extractionConfidence;
  return !confidence || confidence === 'high' || confidence === 'medium';
}

// Export helpers for testing
export { _extractDomainTokens };
