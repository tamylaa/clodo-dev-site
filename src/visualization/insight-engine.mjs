/**
 * Insight Engine — Computes data-driven insights directly from analytics data.
 * These are always available when data exists — no AI dependency.
 *
 * Extracts page-specific, actionable SEO insights by cross-referencing
 * GSC query data, content audit data, and keyword opportunity maps.
 */

import { escHtml } from './section-renderers.mjs';

// ── Helper utilities for insight computation ─────────────────────────────

/** Estimate clicks from position (average CTR curves) */
function estimateClicksFromPosition(position, impressions) {
  const ctrByPosition = { 1: 0.28, 2: 0.15, 3: 0.11, 4: 0.08, 5: 0.06, 6: 0.05, 7: 0.04, 8: 0.03, 9: 0.03, 10: 0.02, 15: 0.005, 20: 0.002 };
  const pos = Math.round(position);
  const expectedCTR = ctrByPosition[pos] || (pos <= 10 ? 0.02 : 0.003);
  return Math.max(1, Math.round(impressions * expectedCTR));
}

/** Capitalize first letter of each word */
function capitalizeKeyword(kw) {
  return kw.replace(/\b\w/g, c => c.toUpperCase());
}

/**
 * Build lookup maps used across all insight computations.
 * @returns {{ queryToPages, getPageContent, getBestPageForQuery }}
 */
function buildLookupMaps(consolidatedData, contentInsights) {
  // Query → Pages lookup from raw GSC queryPageMap
  const qpMap = consolidatedData?.gsc?.queryPageMap || [];
  const queryToPages = {};
  for (const row of qpMap) {
    if (!queryToPages[row.query]) queryToPages[row.query] = [];
    queryToPages[row.query].push({
      page: row.page,
      clicks: row.clicks || 0,
      impressions: row.impressions || 0,
      ctr: row.ctr || 0,
      position: row.position || 0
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
    if (!pageUrl) return null;
    return pageContentMap[pageUrl] || pageContentMap[pageUrl.replace(/\/$/, '')] || pageContentMap[pageUrl + '/'] || null;
  }

  /** Get the best page for a query from queryPageMap */
  function getBestPageForQuery(query) {
    const pages = queryToPages[query];
    if (!pages || pages.length === 0) return null;
    return pages.sort((a, b) => a.position - b.position)[0]; // best position first
  }

  return { qpMap, queryToPages, getPageContent, getBestPageForQuery };
}

// ── Executive Summary Verdict Builder ─────────────────────────────────────

function buildVerdict(totalImpressions, totalClicks, avgCTR, avgPosition, page1NoClicks, potentialClicks, kpis) {
  const verdictParts = [];

  // CTR Crisis Detection
  if (totalImpressions > 50 && totalClicks === 0) {
    verdictParts.push(
      `Your site received <span class="metric-highlight">${totalImpressions.toLocaleString()} impressions</span> but <span class="metric-highlight">zero clicks</span>. ` +
      `This means Google is showing your pages in search results, but <strong>nobody is clicking through</strong>. ` +
      `The most likely causes are: uncompelling page titles, missing or weak meta descriptions, or content that doesn't match search intent.`
    );
  } else if (totalImpressions > 0 && avgCTR < 1) {
    verdictParts.push(
      `Your site has a <span class="metric-highlight">${avgCTR.toFixed(1)}% CTR</span> across ${totalImpressions.toLocaleString()} impressions. ` +
      `This is significantly below the typical 2-5% for informational content. <strong>Your titles and meta descriptions need work.</strong>`
    );
  }

  // Position analysis
  if (avgPosition > 0 && avgPosition < 50) {
    const positionTrend = kpis.find(k => k.label === 'Avg Position');
    if (positionTrend?.trend === 'improving') {
      verdictParts.push(
        `Your average position is <span class="metric-positive">${avgPosition.toFixed(1)}</span> and improving — ` +
        `Google is beginning to trust your content. But <strong>visibility without clicks means wasted potential</strong>.`
      );
    }
  }

  // Page-1 keywords with no clicks
  if (page1NoClicks.length > 0) {
    verdictParts.push(
      `You have <strong>${page1NoClicks.length} keywords on page 1</strong> of Google that are generating <strong>zero clicks</strong>. ` +
      `These are your biggest immediate opportunities — small title/description changes could start driving traffic right away.`
    );
  }

  // Potential clicks
  if (potentialClicks > 10) {
    verdictParts.push(
      `Based on your current positions and impressions, there are an estimated <span class="metric-positive">${potentialClicks} potential clicks per month</span> being left on the table.`
    );
  }

  return verdictParts.join('<br><br>');
}

// ── Findings Builder (summary cards) ──────────────────────────────────────

function buildFindings(totalImpressions, totalClicks, avgCTR, page1NoClicks, pages, geoData) {
  const findings = [];

  // Finding: CTR
  if (totalImpressions > 0) {
    if (totalClicks === 0) {
      findings.push({
        icon: '🚨',
        title: 'Zero Click-Through Rate',
        detail: `<strong>${totalImpressions}</strong> impressions → <strong>0</strong> clicks. Your search snippets (titles + descriptions) aren't persuading users to click.`
      });
    } else {
      findings.push({
        icon: '🎯',
        title: `${avgCTR.toFixed(1)}% Click-Through Rate`,
        detail: `${totalClicks} clicks from ${totalImpressions} impressions. ${avgCTR < 2 ? 'Below average — room for improvement.' : 'Decent, but look for optimization opportunities.'}`
      });
    }
  }

  // Finding: Page-1 presence
  if (page1NoClicks.length > 0) {
    const topQueries = page1NoClicks
      .sort((a, b) => b.x - a.x)
      .slice(0, 3)
      .map(p => `"${p.query}"`)
      .join(', ');
    findings.push({
      icon: '🔑',
      title: `${page1NoClicks.length} Page-1 Keywords`,
      detail: `Keywords ranking in positions 1-10 with no clicks. Top: ${topQueries}. <strong>Fix titles/descriptions for these first.</strong>`
    });
  }

  // Finding: Pages needing attention
  const criticalPages = pages.filter(p => p.health?.level === 'critical');
  const warningPages = pages.filter(p => p.health?.level === 'warning');
  if (criticalPages.length > 0 || warningPages.length > 0) {
    findings.push({
      icon: '📄',
      title: `${criticalPages.length} Critical Pages`,
      detail: `${criticalPages.length} pages in critical state, ${warningPages.length} need attention. Focus on pages with the most impressions first.`
    });
  }

  // Finding: Geographic concentration
  const geoRows = geoData?.rows || [];
  if (geoRows.length > 0) {
    const topCountry = geoRows[0];
    const topPct = totalImpressions > 0 ? ((topCountry.impressions / totalImpressions) * 100).toFixed(0) : 0;
    findings.push({
      icon: '🌍',
      title: `${geoRows.length} Countries Reached`,
      detail: `${topPct}% of impressions from ${topCountry.country?.toUpperCase()}. ${topCountry.clicks === 0 ? '<strong>Zero clicks from any country</strong> — this is a global snippet problem, not geo-specific.' : ''}`
    });
  }

  return findings;
}

// ── Individual Insight Builders ───────────────────────────────────────────

function buildCTRCrisisInsight(totalImpressions, consolidatedData, lookups) {
  const { qpMap, getPageContent } = lookups;

  const zeroClickPages = (consolidatedData?.gsc?.pages || [])
    .filter(p => p.impressions > 0 && (p.clicks || 0) === 0)
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 5);

  const pageDetails = zeroClickPages.map(p => {
    const content = getPageContent(p.page);
    const pageQueries = qpMap
      .filter(qp => qp.page === p.page)
      .sort((a, b) => b.impressions - a.impressions)
      .slice(0, 3);
    const topKeyword = pageQueries[0];
    const projectedClicks = estimateClicksFromPosition(p.position || 20, p.impressions);
    const pagePath = p.page.replace(/^https?:\/\/[^/]+/, '') || '/';

    const titleAction = content?.specificActions?.find(a => a.type === 'rewrite_title');
    const descAction = content?.specificActions?.find(a => a.type === 'add_meta_description' || a.type === 'improve_meta_description');

    return {
      url: p.page,
      path: pagePath,
      position: p.position || 0,
      impressions: p.impressions,
      clicks: 0,
      ctr: 0,
      topKeyword: topKeyword?.query || null,
      keywords: pageQueries.map(q => ({ query: q.query, position: q.position, impressions: q.impressions })),
      currentTitle: content?.elements?.title || null,
      suggestedTitle: titleAction?.after || null,
      titleProblem: titleAction?.why || (content?.elements?.title ? null : 'No title tag found'),
      currentDescription: content?.elements?.metaDescription || null,
      suggestedDescription: descAction?.after || null,
      descProblem: descAction?.why || (content?.elements?.metaDescription ? null : 'No meta description — Google auto-generates snippet'),
      projectedClicks,
      effort: 'low',
      effortTime: '15 min per page'
    };
  });

  return {
    id: 'insight-ctr-crisis',
    severity: 'critical',
    title: 'Fix Your Search Snippets — You\'re Invisible Despite Ranking',
    why: `Google is showing your pages ${totalImpressions.toLocaleString()} times but nobody clicks. Your page titles and meta descriptions aren't compelling enough to earn clicks. Below are your highest-impression pages with zero clicks — fix these first.`,
    actions: pageDetails.length > 0
      ? pageDetails.map(p => `${p.path}: ${p.impressions} impressions, 0 clicks — ${p.titleProblem || p.descProblem || 'rewrite title and meta description'}`)
      : [
          'Audit every page title — make them specific, benefit-oriented, and include your target keyword naturally',
          'Write unique meta descriptions (150-160 chars) for every page with a clear value proposition',
          'Add structured data (FAQ schema, How-to schema) to earn rich snippets',
          'Study the top-ranking competitors for your keywords — what do their titles say?'
        ],
    evidence: `${totalImpressions.toLocaleString()} impressions, 0 clicks, 0.0% CTR across all pages and all countries`,
    pageDetails
  };
}

function buildPage1KeywordsInsight(page1NoClicks, lookups) {
  const { getPageContent, getBestPageForQuery } = lookups;

  // Group keywords by the page they rank on
  const pageGroupMap = {};
  for (const p of page1NoClicks) {
    const bestPage = getBestPageForQuery(p.query);
    const pageUrl = bestPage?.page || 'unknown';
    if (!pageGroupMap[pageUrl]) {
      pageGroupMap[pageUrl] = { page: pageUrl, kws: [], totalImp: 0, bestPos: Infinity };
    }
    pageGroupMap[pageUrl].kws.push({ query: p.query, position: p.y, impressions: p.x });
    pageGroupMap[pageUrl].totalImp += p.x;
    pageGroupMap[pageUrl].bestPos = Math.min(pageGroupMap[pageUrl].bestPos, p.y);
  }

  const sortedGroups = Object.values(pageGroupMap).sort((a, b) => b.totalImp - a.totalImp);

  const pageDetails = sortedGroups.map(group => {
    const content = getPageContent(group.page);
    const pagePath = group.page !== 'unknown' ? group.page.replace(/^https?:\/\/[^/]+/, '') || '/' : 'unknown page';
    const kwsSorted = group.kws.sort((a, b) => b.impressions - a.impressions);
    const topKw = kwsSorted[0];
    const projectedClicks = kwsSorted.reduce((sum, k) => sum + estimateClicksFromPosition(k.position, k.impressions), 0);

    const titleAction = content?.specificActions?.find(a => a.type === 'rewrite_title');
    const descAction = content?.specificActions?.find(a => a.type === 'add_meta_description' || a.type === 'improve_meta_description');

    const currentTitle = content?.elements?.title || null;
    const currentDesc = content?.elements?.metaDescription || null;

    // Fallback: keyword-based title/description suggestions when no content audit
    let suggestedTitle = titleAction?.after || null;
    let suggestedDescription = descAction?.after || null;
    if (!suggestedTitle && !currentTitle && topKw) {
      const slug = pagePath === '/' ? 'Home' : pagePath.split('/').filter(Boolean).pop()?.replace(/-/g, ' ') || '';
      suggestedTitle = capitalizeKeyword(topKw.query) + (slug ? ' | ' + capitalizeKeyword(slug) : '') + ' — [Your Brand]';
    }
    if (!suggestedDescription && !currentDesc && topKw) {
      suggestedDescription = `[What you offer about "${topKw.query}"]. [Your unique advantage]. [Call to action].`;
    }

    return {
      url: group.page !== 'unknown' ? group.page : null,
      path: pagePath,
      position: group.bestPos,
      impressions: group.totalImp,
      clicks: 0,
      ctr: 0,
      keywords: kwsSorted,
      currentTitle,
      suggestedTitle,
      titleProblem: titleAction?.why ||
        (!currentTitle
          ? `Page title not scanned yet — click "🔍 Scan My Pages" for your actual title, then we can suggest a rewrite`
          : `Title may not be compelling enough for "${topKw.query}" searchers`),
      currentDescription: currentDesc,
      suggestedDescription,
      descProblem: descAction?.why ||
        (!currentDesc
          ? `Meta description not scanned — click "🔍 Scan My Pages" to check. Add a 150-char description mentioning "${topKw.query}"`
          : null),
      whatToDo: [
        `Open ${pagePath} in your CMS or HTML editor`,
        `Rewrite the <title> tag to naturally include "${topKw.query}" (aim for 50-60 characters)`,
        `Write a meta description (150-160 chars) that mentions the keyword and gives a clear reason to click`,
        kwsSorted.length > 1 ? `This page ranks for ${kwsSorted.length} keywords — cover the main theme they share: ${kwsSorted.slice(0, 3).map(k => '"' + k.query + '"').join(', ')}` : null,
        `Consider adding FAQ schema or How-to schema to earn rich snippets in Google`
      ].filter(Boolean),
      projectedClicks,
      effort: 'low',
      effortTime: '15 min per page'
    };
  });

  const totalProjectedClicks = pageDetails.reduce((s, p) => s + p.projectedClicks, 0);
  const pageCount = sortedGroups.length;

  return {
    id: 'insight-page1-keywords',
    severity: 'high',
    title: `${page1NoClicks.length} Page-1 Keywords on ${pageCount} Page${pageCount !== 1 ? 's' : ''} Getting Zero Clicks`,
    why: `You have <strong>${page1NoClicks.length} keywords</strong> ranking on page 1 across <strong>${pageCount} page${pageCount !== 1 ? 's' : ''}</strong> — all with zero clicks. Below is each page with ALL its ranking keywords grouped together. Fix the title and meta description for each page to start earning clicks. Estimated <strong>${totalProjectedClicks} clicks/month</strong> achievable.`,
    actions: pageDetails.map(p =>
      `${p.path} (${p.keywords.length} keyword${p.keywords.length !== 1 ? 's' : ''}, ${p.impressions} imp) — ${p.currentTitle ? 'rewrite title to be more compelling' : 'add title targeting "' + p.keywords[0].query + '"'}`
    ),
    evidence: `${page1NoClicks.length} page-1 keywords across ${pageCount} pages, ${page1NoClicks.reduce((s, p) => s + p.x, 0)} total impressions, 0 clicks. Estimated ${totalProjectedClicks} clicks/month achievable.`,
    pageDetails,
    totalProjectedClicks
  };
}

function buildCriticalPagesInsight(criticalPages, lookups) {
  const { qpMap, getPageContent } = lookups;

  const pageDetails = criticalPages.slice(0, 5).map(p => {
    const content = getPageContent(p.page);
    const pagePath = p.page.replace(/^https?:\/\/[^/]+/, '') || '/';
    const pageQueries = qpMap
      .filter(qp => qp.page === p.page)
      .sort((a, b) => b.impressions - a.impressions)
      .slice(0, 3);
    const projectedClicks = estimateClicksFromPosition(p.metrics.position || 20, p.metrics.impressions || 0);

    const titleAction = content?.specificActions?.find(a => a.type === 'rewrite_title');

    return {
      url: p.page,
      path: pagePath,
      position: p.metrics.position || 0,
      impressions: p.metrics.impressions || 0,
      clicks: p.metrics.clicks || 0,
      healthLevel: p.health?.level || 'unknown',
      keywords: pageQueries.map(q => ({ query: q.query, position: q.position, impressions: q.impressions })),
      currentTitle: content?.elements?.title || null,
      suggestedTitle: titleAction?.after || null,
      currentDescription: content?.elements?.metaDescription || null,
      problem: p.metrics.clicks === 0 && p.metrics.impressions > 0
        ? 'High impressions but zero clicks — title/description failing to convert'
        : `Position ${(p.metrics.position || 0).toFixed(1)} — content not competitive enough`,
      projectedClicks,
      effort: 'medium',
      effortTime: '30 min – 1 hour'
    };
  });

  return {
    id: 'insight-critical-pages',
    severity: 'high',
    title: `${criticalPages.length} Pages Need Urgent Attention`,
    why: `These pages are underperforming significantly — declining positions, zero CTR, or both. Below are the specific pages with their problems and what to fix.`,
    actions: pageDetails.map(p => `${p.path}: ${p.problem}`),
    evidence: `${criticalPages.length} pages flagged as critical based on position trends, CTR, and impression volume`,
    pageDetails
  };
}

function buildIntentMismatchInsight(harvestOpps, lookups) {
  const { getPageContent, getBestPageForQuery } = lookups;

  const pageDetails = harvestOpps.slice(0, 5).map(p => {
    const bestPage = getBestPageForQuery(p.query);
    const pageUrl = bestPage?.page || null;
    const content = pageUrl ? getPageContent(pageUrl) : null;
    const pagePath = pageUrl ? pageUrl.replace(/^https?:\/\/[^/]+/, '') || '/' : 'unknown';
    const projectedClicks = estimateClicksFromPosition(p.y, p.x);

    return {
      url: pageUrl,
      path: pagePath,
      query: p.query,
      position: p.y,
      impressions: p.x,
      currentTitle: content?.elements?.title || null,
      currentDescription: content?.elements?.metaDescription || null,
      projectedClicks,
      problem: 'Top-3 position but zero clicks — search intent mismatch or competitors have richer snippets',
      effort: 'medium',
      effortTime: '30 min'
    };
  });

  return {
    id: 'insight-intent-mismatch',
    severity: 'medium',
    title: 'Top-3 Rankings Not Converting to Clicks',
    why: `You have ${harvestOpps.length} keywords in the top 3 positions that aren't generating clicks. This usually means your search snippet doesn't match what the searcher is looking for, or competitors have richer snippets (FAQ dropdowns, star ratings, etc).`,
    actions: pageDetails.map(p =>
      `${p.path} → "${p.query}" at #${p.position.toFixed(0)} — ${p.currentTitle ? 'title may not match search intent' : 'check title and snippet'}`
    ),
    evidence: `${harvestOpps.length} top-3 keywords: ${harvestOpps.slice(0, 3).map(p => `"${p.query}"`).join(', ')}`,
    pageDetails
  };
}

function buildStrikingDistanceInsight(strikingDistance, lookups) {
  const { getPageContent, getBestPageForQuery } = lookups;

  const pageDetails = strikingDistance.sort((a, b) => a.y - b.y).slice(0, 5).map(p => {
    const bestPage = getBestPageForQuery(p.query);
    const pageUrl = bestPage?.page || null;
    const content = pageUrl ? getPageContent(pageUrl) : null;
    const pagePath = pageUrl ? pageUrl.replace(/^https?:\/\/[^/]+/, '') || '/' : 'unknown';

    return {
      url: pageUrl,
      path: pagePath,
      query: p.query,
      position: p.y,
      impressions: p.x,
      currentTitle: content?.elements?.title || null,
      projectedClicks: estimateClicksFromPosition(8, p.x), // projected if moved to page 1
      positionGap: Math.round(p.y) - 10, // how many positions away from page 1
      effort: p.y <= 15 ? 'low' : 'medium',
      effortTime: p.y <= 15 ? '1-2 hours of content work' : '2-5 hours of content + link building'
    };
  });

  return {
    id: 'insight-striking-distance',
    severity: 'medium',
    title: `${strikingDistance.length} Keywords Just Off Page 1 — Push Them Over`,
    why: `These keywords are on page 2 (positions 11-20). Page 1 gets ~90% of all clicks. Pushing just one keyword from position 11 to position 10 can increase clicks by 5-10x.`,
    actions: pageDetails.map(p =>
      `"${p.query}" at pos ${p.position.toFixed(1)} → ${p.path}: needs ${p.positionGap} position${p.positionGap === 1 ? '' : 's'} improvement (${p.effortTime})`
    ),
    evidence: `${strikingDistance.length} keywords on page 2, ${strikingDistance.reduce((s, p) => s + p.x, 0)} total impressions. Moving to page 1 could yield ${pageDetails.reduce((s, p) => s + p.projectedClicks, 0)} clicks/month.`,
    pageDetails
  };
}

function buildDecliningKeywordsInsight(decliningKeywords, sparklineData, lookups) {
  const { getPageContent, getBestPageForQuery } = lookups;

  const pageDetails = decliningKeywords.slice(0, 5).map(s => {
    const bestPage = getBestPageForQuery(s.query);
    const pageUrl = bestPage?.page || null;
    const pagePath = pageUrl ? pageUrl.replace(/^https?:\/\/[^/]+/, '') || '/' : 'unknown';
    const content = pageUrl ? getPageContent(pageUrl) : null;

    return {
      url: pageUrl,
      path: pagePath,
      query: s.query,
      position: s.currentPosition || 0,
      direction: s.direction,
      currentTitle: content?.elements?.title || null,
      effort: 'medium',
      effortTime: '1-3 hours of content refresh'
    };
  });

  return {
    id: 'insight-declining-keywords',
    severity: 'medium',
    title: `${decliningKeywords.length} Keywords Are Losing Position`,
    why: `${decliningKeywords.length} keywords show a declining position trend. Without action, you'll lose impressions and any chance of earning clicks.`,
    actions: pageDetails.map(p =>
      `"${p.query}" (pos ${p.position.toFixed(1)}, ${p.direction}) → ${p.path}: refresh content, add new sections`
    ),
    evidence: `${decliningKeywords.length} of ${sparklineData?.sparklines?.length || 0} tracked keywords declining`,
    pageDetails
  };
}

// ── Main Export ───────────────────────────────────────────────────────────

/**
 * Compute data-driven insights directly from the analytics data.
 * These are always available when data exists — no AI dependency.
 */
export function computeDataDrivenInsights(scatterData, pageData, sparklineData, geoData, kpiData, consolidatedData, contentInsights) {
  const insights = [];
  const kpis = kpiData?.kpis || [];

  const totalClicks = kpis.find(k => k.label === 'Total Clicks')?.value || 0;
  const totalImpressions = kpis.find(k => k.label === 'Total Impressions')?.value || 0;
  const avgPosition = kpis.find(k => k.label === 'Avg Position')?.value || 0;
  const avgCTR = kpis.find(k => k.label === 'Avg CTR')?.value || 0;
  const potentialClicks = kpis.find(k => k.label === 'Potential Clicks')?.value || 0;

  const pages = pageData?.pages || [];
  const points = scatterData?.points || [];

  if (!totalImpressions && !points.length) {
    return { verdict: null, findings: [], insights: [] };
  }

  // Build lookup maps
  const lookups = buildLookupMaps(consolidatedData, contentInsights);

  // Page-1 keywords with no clicks (used by multiple sections)
  const page1NoClicks = points.filter(p => p.y <= 10 && p.x >= 5);
  const criticalPages = pages.filter(p => p.health?.level === 'critical');

  // Build verdict and findings
  const verdict = buildVerdict(totalImpressions, totalClicks, avgCTR, avgPosition, page1NoClicks, potentialClicks, kpis);
  const findings = buildFindings(totalImpressions, totalClicks, avgCTR, page1NoClicks, pages, geoData);

  // ── Build Actionable Insights ───────────────────────────────────────

  // Insight 1: CTR Crisis
  if (totalImpressions >= 50 && totalClicks === 0) {
    insights.push(buildCTRCrisisInsight(totalImpressions, consolidatedData, lookups));
  }

  // Insight 2: Page-1 keyword opportunities
  if (page1NoClicks.length > 0) {
    insights.push(buildPage1KeywordsInsight(page1NoClicks, lookups));
  }

  // Insight 3: Critical pages
  if (criticalPages.length > 0) {
    insights.push(buildCriticalPagesInsight(criticalPages, lookups));
  }

  // Insight 4: Content-intent mismatch
  const harvestOpps = points.filter(p => p.quadrant === 'HARVEST' || (p.y <= 3 && p.x >= 10));
  if (harvestOpps.length > 0) {
    insights.push(buildIntentMismatchInsight(harvestOpps, lookups));
  }

  // Insight 5: Striking distance keywords
  const strikingDistance = points.filter(p => p.y > 10 && p.y <= 20 && p.x >= 5);
  if (strikingDistance.length > 0) {
    insights.push(buildStrikingDistanceInsight(strikingDistance, lookups));
  }

  // Insight 6: Declining keywords
  const decliningKeywords = (sparklineData?.sparklines || []).filter(s => s.direction === 'declining' || s.direction === 'slightly_declining');
  if (decliningKeywords.length >= 3) {
    insights.push(buildDecliningKeywordsInsight(decliningKeywords, sparklineData, lookups));
  }

  return { verdict, findings, insights };
}
