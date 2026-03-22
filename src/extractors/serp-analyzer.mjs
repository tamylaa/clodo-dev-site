/**
 * SERP Competitive Analyzer
 * 
 * Provides "outside-in" competitive intelligence by analyzing what's actually
 * winning in search results for the site's top keywords.
 * 
 * Strategy:
 *   1. If GOOGLE_CSE_API_KEY + GOOGLE_CSE_ID → live SERP data via Google Custom Search API
 *   2. Fallback → heuristic competitive analysis from GSC search appearances + position data
 * 
 * The live SERP mode is budget-conscious:
 *   - Only queries top 5 highest-value keywords (by impressions × business value)
 *   - Free tier: 100 queries/day (Google CSE)
 *   - Caches results in KV for 24 hours to avoid redundant calls
 */
import { TTL } from '../config/ttl.mjs';
import { EXTERNAL_URLS } from '../config/api-constants.mjs';
// ── Public API ──────────────────────────────────────────────────────────

/**
 * Run competitive SERP analysis for the site's top keywords.
 * Returns competitive landscape data enriched with comparisons.
 * 
 * @param {Object} consolidatedData - Full consolidated data
 * @param {Object} intentData - Keyword intent classifications
 * @param {Object} env - Worker env bindings
 * @returns {{ competitors, serpFeatures, contentGaps, competitiveEdges, mode }}
 */
export async function analyzeSERPCompetition(consolidatedData, intentData, env) {
  const siteUrl = env.SITE_URL || '';
  const siteDomain = extractDomain(siteUrl);

  // Determine mode: live API or heuristic
  const hasLiveAPI = Boolean(env.GOOGLE_CSE_API_KEY && env.GOOGLE_CSE_ID);

  let serpResults;
  if (hasLiveAPI) {
    serpResults = await runLiveSERPAnalysis(consolidatedData, intentData, env, siteDomain);
  } else {
    serpResults = buildHeuristicAnalysis(consolidatedData, intentData, siteDomain);
  }

  return {
    ...serpResults,
    mode: hasLiveAPI ? 'live' : 'heuristic',
    analyzedAt: new Date().toISOString()
  };
}

// ── Live SERP Analysis (Google Custom Search API) ───────────────────────

async function runLiveSERPAnalysis(consolidatedData, intentData, env, siteDomain) {
  const queries = consolidatedData?.gsc?.queries || [];
  if (queries.length === 0) {
    return buildHeuristicAnalysis(consolidatedData, intentData, siteDomain);
  }

  // Pick top 5 keywords by weighted value (impressions × business value)
  const ranked = queries
    .map(q => ({
      query: q.query,
      impressions: q.impressions || 0,
      position: q.position || 50,
      businessValue: intentData?.intentMap?.[q.query]?.businessValue || 4,
      weight: (q.impressions || 0) * (intentData?.intentMap?.[q.query]?.businessValue || 4)
    }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 5);

  const competitors = {};
  const serpFeatures = [];
  const keywordCompetitors = [];

  for (const kw of ranked) {
    try {
      // Check cache first (24h TTL)
      const cacheKey = `serp-cache:${kw.query}`;
      let cached = null;
      try {
        cached = await env.KV_ANALYTICS?.get(cacheKey, 'json');
      } catch { /* no cache */ }

      let results;
      if (cached && (Date.now() - new Date(cached.fetchedAt).getTime()) < 86400000) {
        results = cached.results;
      } else {
        results = await fetchGoogleCSE(kw.query, env);
        // Cache for 24h
        try {
          await env.KV_ANALYTICS?.put(cacheKey, JSON.stringify({
            results,
            fetchedAt: new Date().toISOString()
          }), { expirationTtl: TTL.R2_CACHE_MAX_AGE });
        } catch { /* non-critical */ }
      }

      if (!results || results.length === 0) {continue;}

      // Analyze competitors for this keyword
      const analysis = analyzeKeywordSERP(kw, results, siteDomain);
      keywordCompetitors.push(analysis);

      // Track competitor domains
      for (const result of results) {
        const domain = extractDomain(result.link);
        if (domain && domain !== siteDomain) {
          if (!competitors[domain]) {
            competitors[domain] = { domain, appearances: 0, avgPosition: 0, positions: [], keywords: [] };
          }
          competitors[domain].appearances++;
          competitors[domain].positions.push(results.indexOf(result) + 1);
          competitors[domain].keywords.push(kw.query);
        }
      }

      // Detect SERP features from result structure
      if (results.some(r => r.pagemap?.cse_thumbnail)) {
        serpFeatures.push({ keyword: kw.query, feature: 'thumbnails', opportunity: 'Add images to improve visual prominence' });
      }
      if (results.some(r => r.snippet?.includes('...'))) {
        serpFeatures.push({ keyword: kw.query, feature: 'rich-snippets', opportunity: 'Add structured data for enhanced snippets' });
      }

    } catch (error) {
      console.warn(`[SERP] Failed to analyze "${kw.query}":`, error.message);
    }
  }

  // Compute competitor stats
  const competitorList = Object.values(competitors)
    .map(c => ({
      ...c,
      avgPosition: c.positions.reduce((s, p) => s + p, 0) / c.positions.length,
      keywords: [...new Set(c.keywords)]
    }))
    .sort((a, b) => b.appearances - a.appearances)
    .slice(0, 10);

  const contentGaps = identifyContentGaps(keywordCompetitors, siteDomain);
  const competitiveEdges = identifyCompetitiveEdges(keywordCompetitors, siteDomain);

  return { competitors: competitorList, serpFeatures, contentGaps, competitiveEdges, keywordCompetitors };
}

/**
 * Fetch Google Custom Search results for a query.
 * Returns top 10 organic results.
 */
async function fetchGoogleCSE(query, env) {
  const url = new URL(EXTERNAL_URLS.GOOGLE_CSE);
  url.searchParams.set('key', env.GOOGLE_CSE_API_KEY);
  url.searchParams.set('cx', env.GOOGLE_CSE_ID);
  url.searchParams.set('q', query);
  url.searchParams.set('num', '10');

  const response = await fetch(url.toString());
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(`Google CSE API error: ${err.error?.message || response.statusText}`);
  }

  const data = await response.json();
  return (data.items || []).map(item => ({
    title: item.title || '',
    link: item.link || '',
    snippet: item.snippet || '',
    displayLink: item.displayLink || '',
    pagemap: item.pagemap || {},
    formattedUrl: item.formattedUrl || ''
  }));
}

/**
 * Analyze SERP results for a single keyword, comparing against our site.
 */
function analyzeKeywordSERP(keyword, results, siteDomain) {
  const ourResult = results.find(r => extractDomain(r.link) === siteDomain);
  const ourPosition = ourResult ? results.indexOf(ourResult) + 1 : null;

  const topCompetitors = results
    .filter(r => extractDomain(r.link) !== siteDomain)
    .slice(0, 3)
    .map((r, i) => ({
      position: results.indexOf(r) + 1,
      domain: extractDomain(r.link),
      title: r.title,
      snippet: r.snippet,
      titleLength: r.title?.length || 0,
      snippetLength: r.snippet?.length || 0
    }));

  // Content pattern analysis — what do winners have in common?
  const winnerTitles = topCompetitors.map(c => c.title.toLowerCase());
  const commonPatterns = detectTitlePatterns(winnerTitles, keyword.query);

  return {
    query: keyword.query,
    impressions: keyword.impressions,
    ourPosition: keyword.position,
    serpPosition: ourPosition,
    topCompetitors,
    commonPatterns,
    ourTitle: ourResult?.title || null,
    ourSnippet: ourResult?.snippet || null,
    gapAnalysis: ourResult ? null : `Not found in top 10 for "${keyword.query}"`
  };
}

// ── Heuristic Analysis (no API key required) ────────────────────────────

/**
 * Build competitive intelligence from existing GSC data without external API calls.
 * Uses search appearances, position distribution, and CTR benchmarks.
 */
function buildHeuristicAnalysis(consolidatedData, intentData, siteDomain) {
  const queries = consolidatedData?.gsc?.queries || [];
  const searchAppearances = consolidatedData?.searchAppearances || [];
  const qpMap = consolidatedData?.gsc?.queryPageMap || [];

  // ── SERP Feature Opportunities ────────────────────────────────────
  const serpFeatures = [];

  // Analyze search appearances we already have
  if (searchAppearances.length > 0) {
    const featureTypes = {};
    for (const sa of searchAppearances) {
      const type = sa.searchAppearance || sa.type;
      if (!featureTypes[type]) {featureTypes[type] = { type, clicks: 0, impressions: 0, count: 0 };}
      featureTypes[type].clicks += sa.clicks || 0;
      featureTypes[type].impressions += sa.impressions || 0;
      featureTypes[type].count++;
    }

    for (const [type, stats] of Object.entries(featureTypes)) {
      serpFeatures.push({
        keyword: `(site-wide)`,
        feature: type,
        clicks: stats.clicks,
        impressions: stats.impressions,
        opportunity: getSERPFeatureOpportunity(type, stats)
      });
    }
  }

  // Identify where SERP features are likely present but we're not capturing them
  const highImpNoFeatures = queries
    .filter(q => {
      const intent = intentData?.intentMap?.[q.query];
      return q.impressions > 100 && (intent?.intent === 'informational' || intent?.intent === 'commercial');
    })
    .slice(0, 10);

  for (const q of highImpNoFeatures) {
    const intent = intentData?.intentMap?.[q.query];
    if (intent?.serpFeatures?.includes('featured-snippet') && q.position > 1 && q.position <= 10) {
      serpFeatures.push({
        keyword: q.query,
        feature: 'featured-snippet-candidate',
        impressions: q.impressions,
        opportunity: `"${q.query}" at position ${q.position.toFixed(1)} — restructure content with clear question/answer format to target featured snippet`
      });
    }
    if (intent?.serpFeatures?.includes('people-also-ask')) {
      serpFeatures.push({
        keyword: q.query,
        feature: 'people-also-ask-candidate',
        impressions: q.impressions,
        opportunity: `"${q.query}" is informational — add FAQ section with related questions to appear in "People Also Ask"`
      });
    }
  }

  // ── Content Gaps (inferred from position distribution) ────────────
  const contentGaps = [];

  // High impression, low position = content gap (competitors outranking us)
  const highImpLowRank = queries
    .filter(q => q.impressions > 50 && q.position > 15)
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 10);

  for (const q of highImpLowRank) {
    const intent = intentData?.intentMap?.[q.query];
    contentGaps.push({
      query: q.query,
      impressions: q.impressions,
      currentPosition: q.position,
      intent: intent?.intent || 'unknown',
      gap: 'low-ranking-high-demand',
      explanation: `"${q.query}" has ${q.impressions} impressions but ranks at position ${q.position.toFixed(1)} — competitors are winning this keyword`,
      recommendation: intent?.contentType
        ? `Create dedicated ${intent.contentType} content targeting "${q.query}"`
        : `Improve content depth and relevance for "${q.query}"`
    });
  }

  // ── Competitive Edges (where we're doing well) ────────────────────
  const competitiveEdges = [];
  const topPerformers = queries
    .filter(q => q.position <= 3 && q.clicks > 0)
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, 5);

  for (const q of topPerformers) {
    competitiveEdges.push({
      query: q.query,
      position: q.position,
      clicks: q.clicks,
      impressions: q.impressions,
      edge: `Ranking #${Math.round(q.position)} for "${q.query}" — protect and expand this position`
    });
  }

  // ── Cross-platform gaps (GSC vs Bing) ─────────────────────────────
  const bingQueries = consolidatedData?.bing?.queries || [];
  const crossPlatformGaps = identifyCrossPlatformGaps(queries, bingQueries);

  return {
    competitors: [], // No competitor data in heuristic mode
    serpFeatures,
    contentGaps,
    competitiveEdges,
    crossPlatformGaps,
    keywordCompetitors: []
  };
}

// ── Content Gap & Edge Detection ────────────────────────────────────────

function identifyContentGaps(keywordCompetitors, siteDomain) {
  const gaps = [];

  for (const kc of keywordCompetitors) {
    if (!kc.ourTitle && kc.topCompetitors.length > 0) {
      // We're not in top 10 — study what competitors are doing
      gaps.push({
        query: kc.query,
        impressions: kc.impressions,
        gap: 'not-in-top-10',
        competitorTitles: kc.topCompetitors.map(c => c.title),
        competitorPatterns: kc.commonPatterns,
        recommendation: `Create content targeting "${kc.query}" — competitors use: ${kc.commonPatterns.join(', ')}`
      });
    }

    if (kc.ourPosition && kc.topCompetitors.length > 0) {
      // Compare our title against winners
      const winnerAvgTitleLen = kc.topCompetitors.reduce((s, c) => s + c.titleLength, 0) / kc.topCompetitors.length;
      const ourTitleLen = kc.ourTitle?.length || 0;

      if (ourTitleLen > 0 && Math.abs(ourTitleLen - winnerAvgTitleLen) > 15) {
        gaps.push({
          query: kc.query,
          gap: 'title-length-mismatch',
          ourTitleLen,
          winnerAvgTitleLen: Math.round(winnerAvgTitleLen),
          recommendation: ourTitleLen > winnerAvgTitleLen
            ? `Your title (${ourTitleLen} chars) is longer than winners (avg ${Math.round(winnerAvgTitleLen)} chars) — consider shortening for "${kc.query}"`
            : `Your title (${ourTitleLen} chars) is shorter than winners (avg ${Math.round(winnerAvgTitleLen)} chars) — add more descriptive detail for "${kc.query}"`
        });
      }
    }
  }

  return gaps.slice(0, 15);
}

function identifyCompetitiveEdges(keywordCompetitors, siteDomain) {
  const edges = [];

  for (const kc of keywordCompetitors) {
    if (kc.serpPosition && kc.serpPosition <= 3) {
      edges.push({
        query: kc.query,
        position: kc.serpPosition,
        edge: 'top-3-position',
        recommendation: `Protect position #${kc.serpPosition} for "${kc.query}" — monitor competitors and update content quarterly`
      });
    }
  }

  return edges;
}

// ── Cross-Platform Gap Analysis ─────────────────────────────────────────

/**
 * Compare Google vs Bing performance to find cross-platform opportunities.
 */
function identifyCrossPlatformGaps(gscQueries, bingQueries) {
  if (!bingQueries.length || !gscQueries.length) {return [];}

  const gscMap = {};
  for (const q of gscQueries) {
    gscMap[q.query.toLowerCase()] = q;
  }

  const bingMap = {};
  for (const q of bingQueries) {
    bingMap[(q.query || q.keyword || '').toLowerCase()] = q;
  }

  const gaps = [];

  // Queries that perform well on Bing but not Google (or vice versa)
  for (const [query, bingData] of Object.entries(bingMap)) {
    const gscData = gscMap[query];
    if (gscData) {
      // Both engines have data — compare
      const gscPos = gscData.position || 50;
      const bingPos = bingData.position || 50;
      const diff = Math.abs(gscPos - bingPos);

      if (diff > 10) {
        gaps.push({
          query,
          googlePosition: gscPos,
          bingPosition: bingPos,
          gap: gscPos > bingPos ? 'bing-better' : 'google-better',
          explanation: gscPos > bingPos
            ? `"${query}" ranks #${Math.round(bingPos)} on Bing but #${Math.round(gscPos)} on Google — Google may want different content signals`
            : `"${query}" ranks #${Math.round(gscPos)} on Google but #${Math.round(bingPos)} on Bing — optimize for Bing's ranking factors`,
          impressions: Math.max(gscData.impressions || 0, bingData.impressions || 0)
        });
      }
    } else {
      // Bing-only query — Google opportunity
      if ((bingData.impressions || 0) > 10) {
        gaps.push({
          query,
          googlePosition: null,
          bingPosition: bingData.position,
          gap: 'bing-only',
          explanation: `"${query}" gets ${bingData.impressions} impressions on Bing but is not tracked in Google — potential untapped Google traffic`,
          impressions: bingData.impressions || 0
        });
      }
    }
  }

  return gaps.sort((a, b) => (b.impressions || 0) - (a.impressions || 0)).slice(0, 10);
}

// ── Utility Functions ───────────────────────────────────────────────────

function extractDomain(url) {
  if (!url) {return '';}
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url.split('/')[2]?.replace(/^www\./, '') || '';
  }
}

function detectTitlePatterns(titles, query) {
  const patterns = [];
  const queryWords = query.toLowerCase().split(/\s+/);

  // Check for year in titles
  const currentYear = new Date().getFullYear();
  if (titles.some(t => t.includes(String(currentYear)))) {
    patterns.push(`includes-year-${currentYear}`);
  }

  // Check for numbers/lists
  if (titles.some(t => /\d+/.test(t))) {
    patterns.push('includes-numbers');
  }

  // Check for brackets (often indicate comprehensive guides)
  if (titles.some(t => /[\[\(]/.test(t))) {
    patterns.push('uses-brackets');
  }

  // Average title length
  const avgLen = titles.reduce((s, t) => s + t.length, 0) / titles.length;
  if (avgLen > 50) {patterns.push('long-titles');}
  else if (avgLen < 35) {patterns.push('short-titles');}

  // Check if query words appear in titles
  const matchRate = queryWords.filter(w =>
    titles.some(t => t.includes(w))
  ).length / queryWords.length;
  if (matchRate > 0.8) {patterns.push('keyword-rich-titles');}

  return patterns;
}

function getSERPFeatureOpportunity(type, stats) {
  const c = stats.clicks || 0;
  const i = stats.impressions || 0;
  const ctr = i > 0 ? ((c / i) * 100).toFixed(1) : '0.0';
  const typeMap = {
    'RICH_RESULT': `Rich results: ${c} clicks, ${i} impressions (${ctr}% CTR) — expand structured data to pages without schema to multiply this`,
    'AMP_BLUE_LINK': `AMP pages: ${i} impressions, ${c} clicks — ${c === 0 ? 'AMP pages showing but not getting clicks — check titles/descriptions on AMP versions' : 'ensure all key pages have AMP versions'}`,
    'VIDEO': `Video results: ${i} impressions, ${c} clicks — ${c === 0 ? 'videos appearing but not clicked — improve video thumbnails and titles' : 'add VideoObject schema to more pages with embedded videos'}`,
    'REVIEW_SNIPPET': `Review snippets: ${c} clicks from ${i} impressions (${ctr}% CTR) — add Review/AggregateRating schema to all product and service pages that don't have it yet`,
    'FAQ_RICH_RESULT': `FAQ rich results: ${c} clicks, ${i} impressions (${ctr}% CTR) — add FAQPage schema to all informational pages (each FAQ dropdown takes up 2x more SERP space)`,
    'BREADCRUMB': `Breadcrumb rich results: ${i} impressions — helps search appearance but not a direct click driver. Ensure all pages have BreadcrumbList schema for consistent display`,
    'SITELINKS_SEARCHBOX': `Sitelinks searchbox active (${i} impressions) — a strong domain authority signal. Focus on other SERP features for click growth`,
    'MERCHANT_LISTINGS': `Shopping listings: ${c} clicks from ${i} impressions (${ctr}% CTR) — ${c === 0 ? 'listings showing but not converting — optimize product titles, prices, and images in your feed' : 'expand product feed coverage to all products'}`
  };
  return typeMap[type] || `${type}: ${i} impressions, ${c} clicks (${ctr}% CTR) — explore expansion opportunities`;
}
