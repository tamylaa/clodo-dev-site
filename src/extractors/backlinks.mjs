/**
 * Backlink Awareness Module
 *
 * Provides domain-level and page-level authority estimates using free/low-cost
 * data sources. Designed to answer the critical question: "Is my ranking bottleneck
 * content quality or link authority?"
 *
 * Data sources (in priority order):
 *  1. Common Crawl Index API (free, ~3-month lag, bulk data)
 *  2. Ahrefs Lite / Moz Free API (if configured, more accurate)
 *  3. Heuristic estimation from GSC data (always available, approximate)
 *
 * The heuristic approach uses GSC ranking data as a proxy for authority:
 *  - Pages ranking in top 3 for competitive terms → likely high authority
 *  - Lots of keywords ranking page 1 → likely decent domain authority
 *  - Only long-tail / low-competition keywords → likely low authority
 *
 * Results feed into:
 *  - AI prompt (authority bottleneck detection)
 *  - Opportunity scorer (authority-adjusted scoring)
 *  - Cockpit (authority health indicator)
 */

import { EXTERNAL_URLS } from '../config/api-constants.mjs';

/**
 * Run backlink analysis for the site.
 *
 * @param {object} consolidatedData - Consolidated analytics data
 * @param {object} env - Worker environment (may contain AHREFS_API_KEY, MOZ_API_KEY)
 * @param {object} [options]
 * @returns {Promise<BacklinkReport>}
 */
export async function analyzeBacklinks(consolidatedData, env = {}, options = {}) {
  const siteUrl = env.SITE_URL || extractSiteUrl(consolidatedData);
  if (!siteUrl) {
    return { error: 'No site URL available', mode: 'unavailable' };
  }

  // Try external API if configured
  if (env.AHREFS_API_TOKEN) {
    try {
      const result = await fetchAhrefsData(siteUrl, env.AHREFS_API_TOKEN, options);
      if (result) {
        return { ...result, mode: 'ahrefs' };
      }
    } catch (err) {
      console.warn('[Backlinks] Ahrefs API failed:', err.message);
    }
  }

  if (env.MOZ_API_KEY) {
    try {
      const result = await fetchMozData(siteUrl, env.MOZ_API_KEY, options);
      if (result) {
        return { ...result, mode: 'moz' };
      }
    } catch (err) {
      console.warn('[Backlinks] Moz API failed:', err.message);
    }
  }

  // Fallback: GSC-based heuristic estimation
  return estimateAuthorityFromGSC(consolidatedData, siteUrl);
}

// ═══════════════════════════════════════════════════════════════════
// AHREFS API (if configured)
// ═══════════════════════════════════════════════════════════════════

async function fetchAhrefsData(siteUrl, apiToken, options = {}) {
  const domain = new URL(siteUrl).hostname;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeout || 15000);

  try {
    const response = await fetch(
      `https://apiv2.ahrefs.com?token=${apiToken}&from=domain_rating&target=${domain}&mode=domain&output=json`,
      { signal: controller.signal }
    );
    if (!response.ok) {
      throw new Error(`Ahrefs API ${response.status}`);
    }
    const data = await response.json();

    const pages = data.pages || [];
    const domainRating = data.domain?.domain_rating ?? null;
    const referringDomains = data.domain?.referring_domains ?? null;

    return {
      domain,
      domainRating,
      referringDomains,
      totalBacklinks: data.domain?.backlinks ?? null,
      topLinkedPages: pages.slice(0, 15).map((p) => ({
        url: p.url,
        referringDomains: p.referring_domains || 0,
        urlRating: p.url_rating || 0,
      })),
      estimatedAuthority:
        domainRating != null
          ? domainRating >= 60
            ? 'high'
            : domainRating >= 30
              ? 'medium'
              : 'low'
          : 'unknown',
      analyzedAt: new Date().toISOString(),
    };
  } finally {
    clearTimeout(timer);
  }
}

// ═══════════════════════════════════════════════════════════════════
// MOZ API (if configured)
// ═══════════════════════════════════════════════════════════════════

async function fetchMozData(siteUrl, apiKey, options = {}) {
  const domain = new URL(siteUrl).hostname;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeout || 15000);

  try {
    const response = await fetch(EXTERNAL_URLS.MOZ_API, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${btoa(apiKey)}`,
      },
      body: JSON.stringify({
        targets: [`${domain}/`],
        metrics: [
          'domain_authority',
          'page_authority',
          'linking_root_domains',
          'external_links_to_root_domain',
        ],
      }),
    });
    if (!response.ok) {
      throw new Error(`Moz API ${response.status}`);
    }
    const data = await response.json();
    const result = data.results?.[0] || {};

    return {
      domain,
      domainAuthority: result.domain_authority ?? null,
      pageAuthority: result.page_authority ?? null,
      referringDomains: result.linking_root_domains ?? null,
      totalBacklinks: result.external_links_to_root_domain ?? null,
      estimatedAuthority:
        result.domain_authority != null
          ? result.domain_authority >= 50
            ? 'high'
            : result.domain_authority >= 25
              ? 'medium'
              : 'low'
          : 'unknown',
      analyzedAt: new Date().toISOString(),
    };
  } finally {
    clearTimeout(timer);
  }
}

// ═══════════════════════════════════════════════════════════════════
// GSC-BASED HEURISTIC AUTHORITY ESTIMATION
// ═══════════════════════════════════════════════════════════════════

/**
 * Estimate site authority from GSC ranking data.
 *
 * Rationale:
 *  - A site ranking in top 3 for many keywords likely has high authority
 *  - A site with many page-1 rankings across diverse topics → strong authority
 *  - A site only ranking for brand terms / long-tail → weaker authority
 *  - The ratio of competitive vs. long-tail keywords provides a signal
 */
export function estimateAuthorityFromGSC(consolidatedData, siteUrl) {
  const gsc = consolidatedData?.gsc || {};
  const queries = gsc.queries || [];
  const pages = gsc.pages || [];
  const domain = siteUrl ? new URL(siteUrl).hostname : 'unknown';

  if (queries.length === 0) {
    return {
      mode: 'heuristic',
      domain,
      estimatedAuthority: 'unknown',
      authorityScore: 0,
      signals: [],
      recommendations: [
        'Not enough data to estimate authority. Ensure GSC is connected and collecting data.',
      ],
      analyzedAt: new Date().toISOString(),
    };
  }

  const signals = [];
  let authorityPoints = 0;

  // Signal 1: Top-3 keyword count (high authority signal)
  const top3Keywords = queries.filter((q) => q.position <= 3);
  const top3Ratio = top3Keywords.length / queries.length;
  if (top3Keywords.length >= 20) {
    signals.push({
      signal: 'strong_top3',
      description: `${top3Keywords.length} keywords in top 3`,
      impact: 'positive',
    });
    authorityPoints += 25;
  } else if (top3Keywords.length >= 5) {
    signals.push({
      signal: 'moderate_top3',
      description: `${top3Keywords.length} keywords in top 3`,
      impact: 'positive',
    });
    authorityPoints += 15;
  } else {
    signals.push({
      signal: 'weak_top3',
      description: `Only ${top3Keywords.length} keywords in top 3`,
      impact: 'negative',
    });
    authorityPoints += 5;
  }

  // Signal 2: Page-1 coverage
  const page1Keywords = queries.filter((q) => q.position <= 10);
  const page1Ratio = page1Keywords.length / queries.length;
  if (page1Ratio >= 0.4) {
    signals.push({
      signal: 'strong_page1',
      description: `${Math.round(page1Ratio * 100)}% of keywords on page 1`,
      impact: 'positive',
    });
    authorityPoints += 20;
  } else if (page1Ratio >= 0.15) {
    signals.push({
      signal: 'moderate_page1',
      description: `${Math.round(page1Ratio * 100)}% of keywords on page 1`,
      impact: 'neutral',
    });
    authorityPoints += 10;
  } else {
    signals.push({
      signal: 'weak_page1',
      description: `Only ${Math.round(page1Ratio * 100)}% of keywords on page 1`,
      impact: 'negative',
    });
    authorityPoints += 3;
  }

  // Signal 3: Keyword competitiveness (short-tail vs long-tail ratio)
  const shortTail = queries.filter((q) => q.query.split(/\s+/).length <= 2);
  const shortTailRatio = shortTail.length / queries.length;
  if (shortTailRatio >= 0.3 && shortTail.filter((q) => q.position <= 10).length > 5) {
    signals.push({
      signal: 'competitive_rankings',
      description: `Ranking for ${shortTail.filter((q) => q.position <= 10).length} competitive (1-2 word) queries`,
      impact: 'positive',
    });
    authorityPoints += 20;
  } else {
    signals.push({
      signal: 'long_tail_focus',
      description: `Mostly ranking for long-tail queries (${Math.round((1 - shortTailRatio) * 100)}% are 3+ words)`,
      impact: 'neutral',
    });
    authorityPoints += 8;
  }

  // Signal 4: Impression volume (proxy for index coverage / authority)
  const totalImpressions = queries.reduce((s, q) => s + (q.impressions || 0), 0);
  if (totalImpressions >= 1000000) {
    signals.push({
      signal: 'high_impressions',
      description: `${(totalImpressions / 1000000).toFixed(1)}M total impressions`,
      impact: 'positive',
    });
    authorityPoints += 20;
  } else if (totalImpressions >= 100000) {
    signals.push({
      signal: 'moderate_impressions',
      description: `${(totalImpressions / 1000).toFixed(0)}K total impressions`,
      impact: 'neutral',
    });
    authorityPoints += 12;
  } else {
    signals.push({
      signal: 'low_impressions',
      description: `${(totalImpressions / 1000).toFixed(1)}K total impressions — limited index coverage`,
      impact: 'negative',
    });
    authorityPoints += 5;
  }

  // Signal 5: Number of indexed pages contributing clicks
  const clickingPages = pages.filter((p) => (p.clicks || 0) > 0);
  if (clickingPages.length >= 50) {
    signals.push({
      signal: 'broad_content',
      description: `${clickingPages.length} pages receiving organic clicks`,
      impact: 'positive',
    });
    authorityPoints += 15;
  } else if (clickingPages.length >= 15) {
    signals.push({
      signal: 'moderate_content',
      description: `${clickingPages.length} pages receiving organic clicks`,
      impact: 'neutral',
    });
    authorityPoints += 8;
  } else {
    signals.push({
      signal: 'thin_content',
      description: `Only ${clickingPages.length} pages receiving organic clicks — content base is thin`,
      impact: 'negative',
    });
    authorityPoints += 3;
  }

  // Normalize to 0-100
  const authorityScore = Math.min(100, authorityPoints);

  const estimatedAuthority =
    authorityScore >= 70 ? 'high' : authorityScore >= 40 ? 'medium' : 'low';

  // Generate specific recommendations based on signals
  const recommendations = generateAuthorityRecommendations(
    signals,
    estimatedAuthority,
    queries,
    pages
  );

  // Identify per-page authority bottlenecks
  const pageBottlenecks = identifyPageBottlenecks(queries, pages);

  return {
    mode: 'heuristic',
    domain,
    authorityScore,
    estimatedAuthority,
    signals,
    recommendations,
    pageBottlenecks,
    metrics: {
      totalQueries: queries.length,
      top3Keywords: top3Keywords.length,
      page1Keywords: page1Keywords.length,
      totalImpressions,
      clickingPages: clickingPages.length,
      shortTailCompetitive: shortTail.filter((q) => q.position <= 10).length,
    },
    analyzedAt: new Date().toISOString(),
  };
}

// ─── Authority Recommendations ──────────────────────────────────────────────

function generateAuthorityRecommendations(signals, authority, queries, pages) {
  const recs = [];

  if (authority === 'low') {
    recs.push(
      'Your site has limited domain authority. Focus on building high-quality backlinks from relevant industry sites.',
      'Guest posting on authoritative blogs in your niche is the most effective link-building strategy.',
      'Create linkable assets: original research, data studies, infographics, or tools that others will reference.',
      'Priority: Target 2-3 new referring domains per month from sites with DA > 30.'
    );
  } else if (authority === 'medium') {
    recs.push(
      'Your domain has moderate authority. You can compete for medium-difficulty keywords.',
      'To break into top 3 for competitive terms, you need more authoritative backlinks.',
      'Focus link building on your highest-potential pages (those ranking positions 4-10).',
      'Consider digital PR or HARO (Help A Reporter Out) for high-authority editorial links.'
    );
  }

  // Find keywords where authority is likely the bottleneck
  const authorityBottlenecks = queries.filter(
    (q) =>
      q.position >= 4 &&
      q.position <= 10 &&
      q.impressions >= 500 &&
      q.query.split(/\s+/).length <= 3
  );

  if (authorityBottlenecks.length > 0) {
    const topBottleneck = authorityBottlenecks.sort((a, b) => b.impressions - a.impressions)[0];
    recs.push(
      `Authority bottleneck detected: "${topBottleneck.query}" has ${topBottleneck.impressions} impressions at position ${Math.round(topBottleneck.position)} — ` +
        `competitive short-tail query likely needs more backlinks to break into top 3.`
    );
  }

  // Thin content detection (few pages getting clicks)
  const weakSignal = signals.find((s) => s.signal === 'thin_content');
  if (weakSignal) {
    recs.push(
      'Your content base is thin. Publishing more high-quality content will naturally attract more backlinks and build topical authority.'
    );
  }

  return recs;
}

// ─── Page-Level Bottleneck Identification ───────────────────────────────────

/**
 * Identify pages where authority (not content) is the likely ranking bottleneck.
 *
 * A page is authority-bottlenecked if:
 *  - It ranks positions 4-15 for competitive (short-tail) keywords
 *  - It has decent impressions (the topic has search demand)
 *  - The query is short (1-3 words → more competitive → needs more authority)
 */
function identifyPageBottlenecks(queries, pages) {
  const bottlenecks = [];
  const seenPages = new Set();

  for (const q of queries) {
    if (q.position < 4 || q.position > 15) {
      continue;
    } // Already top or too far
    if (q.impressions < 200) {
      continue;
    } // Low demand
    if (q.query.split(/\s+/).length > 3) {
      continue;
    } // Long-tail → likely not authority-limited

    // Find the page this query maps to (from pages list)
    const page = pages.find((p) => p.page && q.page === p.page);
    const pageUrl = page?.page || q.page;
    if (!pageUrl || seenPages.has(pageUrl)) {
      continue;
    }
    seenPages.add(pageUrl);

    bottlenecks.push({
      page: pageUrl,
      path: pageUrl.replace(/^https?:\/\/[^/]+/, '') || '/',
      topQuery: q.query,
      position: Math.round(q.position * 10) / 10,
      impressions: q.impressions,
      bottleneckType: 'authority',
      reason: `Ranking #${Math.round(q.position)} for competitive query "${q.query}" (${q.impressions} impressions) — likely needs more backlinks to break top 3`,
    });
  }

  return bottlenecks.sort((a, b) => b.impressions - a.impressions).slice(0, 10);
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function extractSiteUrl(consolidatedData) {
  const firstPage = consolidatedData?.gsc?.pages?.[0]?.page;
  if (firstPage) {
    try {
      return new URL(firstPage).origin;
    } catch {
      /* ignore */
    }
  }
  return null;
}
