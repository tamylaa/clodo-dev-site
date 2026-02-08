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

// ── Comprehensive Page Action Builder ─────────────────────────────────────

/**
 * Build a comprehensive whatToDo list for a page using ALL available content audit data.
 * This replaces the narrow title/description-only approach.
 */
function buildPageWhatToDo(pagePath, topKeyword, content, options = {}) {
  const steps = [];
  const actions = content?.specificActions || [];
  const el = content?.elements || {};
  const kwText = topKeyword?.query ? `"${topKeyword.query}"` : 'your target keyword';

  // ── Title ──
  const titleAction = actions.find(a => a.type === 'rewrite_title');
  if (titleAction) {
    steps.push(`Rewrite the <title> tag: ${titleAction.before} → ${titleAction.after}`);
  } else if (!el.title) {
    steps.push(`Add a <title> tag targeting ${kwText} (aim for 50-60 characters)`);
  }

  // ── Meta Description ──
  const descAction = actions.find(a => a.type === 'add_meta_description' || a.type === 'improve_meta_description');
  if (descAction) {
    steps.push(descAction.type === 'add_meta_description'
      ? `Add a meta description (150-160 chars) mentioning ${kwText} with a clear value proposition and call-to-action`
      : `Improve meta description: ${descAction.before?.substring(0, 50)}... → make it more compelling with a CTA`);
  } else if (!el.metaDescription) {
    steps.push(`Add a meta description (150-160 chars) mentioning ${kwText} — Google is auto-generating your snippet`);
  }

  // ── Schema / Rich Snippets ──
  const schemaAction = actions.find(a => a.type === 'add_schema' || a.type === 'add_rich_snippet_schema');
  if (schemaAction) {
    steps.push(`Add structured data: ${schemaAction.after}`);
  } else if (!el.hasSchema) {
    steps.push('Add JSON-LD schema markup (FAQ, Article, or HowTo) to earn rich snippets in search results');
  }

  // ── H1 ──
  const h1Action = actions.find(a => a.type === 'optimize_h1' || a.type === 'add_h1');
  if (h1Action) {
    steps.push(h1Action.type === 'add_h1'
      ? `Add an H1 heading: ${h1Action.after}`
      : `Optimize H1: ${h1Action.before} → ${h1Action.after}`);
  }

  // ── Heading Structure ──
  const headingAction = actions.find(a => a.type === 'add_heading_structure');
  if (headingAction) {
    steps.push('Add 3-5 H2 subheadings to break up content into scannable sections (also helps win featured snippets)');
  }

  // ── Content Depth ──
  const thinAction = actions.find(a => a.type === 'expand_thin_content');
  if (thinAction) {
    steps.push(`Expand thin content (${el.wordCount || 'few'} words) — add FAQs, examples, case studies, or data to reach 800+ words`);
  }

  // ── Images ──
  const imgAltAction = actions.find(a => a.type === 'fix_image_alt_text');
  const addImgAction = actions.find(a => a.type === 'add_images');
  if (imgAltAction) {
    steps.push(`Fix ${el.imagesWithoutAlt} images missing alt text — describe each image and include ${kwText} where natural`);
  }
  if (addImgAction) {
    steps.push('Add 2-4 relevant images (screenshots, diagrams, or infographics) with descriptive alt text');
  }

  // ── Internal Linking ──
  const linkAction = actions.find(a => a.type === 'improve_internal_linking');
  if (linkAction) {
    steps.push(`Add more internal links (currently ${el.internalLinks || 0}) — link to 5-10 related pages on your site`);
  }

  // ── Open Graph / Social ──
  const ogAction = actions.find(a => a.type === 'add_open_graph');
  if (ogAction) {
    steps.push(`Add Open Graph meta tags (${ogAction.before}) for rich social sharing previews on Facebook, LinkedIn, Twitter`);
  }

  // ── CTA ──
  const ctaAction = actions.find(a => a.type === 'add_call_to_action');
  if (ctaAction) {
    steps.push('Add a clear call-to-action above the fold and at the end of content');
  }

  // ── Canonical ──
  const canonicalAction = actions.find(a => a.type === 'add_canonical');
  if (canonicalAction) {
    steps.push('Add a canonical tag to prevent duplicate content issues');
  }

  // ── External Links ──
  const extLinkAction = actions.find(a => a.type === 'add_external_links');
  if (extLinkAction) {
    steps.push('Add 2-3 outbound links to authoritative sources (builds topical trust)');
  }

  // ── Viewport / Mobile ──
  const viewportAction = actions.find(a => a.type === 'add_viewport');
  if (viewportAction) {
    steps.push('CRITICAL: Add viewport meta tag — your page is not mobile-friendly');
  }

  // If content audit wasn't run, add generic but diverse suggestions
  if (steps.length === 0) {
    steps.push(`Open ${pagePath} in your CMS or HTML editor`);
    steps.push(`Rewrite the <title> tag to naturally include ${kwText} (aim for 50-60 characters)`);
    steps.push(`Write a meta description (150-160 chars) with a clear value proposition`);
    steps.push('Add FAQ or HowTo schema markup to earn rich snippets');
    steps.push('Ensure all images have descriptive alt text');
    steps.push('Add 5+ internal links to related content on your site');
  }

  return steps;
}

/**
 * Collect all unique action types across all pages from content audit.
 * Used to build site-wide insight categories.
 */
function collectSiteWideIssues(contentInsights) {
  const issues = {
    noSchema: [], noImages: [], missingAltText: [], thinContent: [],
    lowInternalLinks: [], missingOG: [], noCTA: [], noCanonical: [],
    noViewport: [], noH1: [], noHeadingStructure: [], noExternalLinks: []
  };

  if (!contentInsights || !Array.isArray(contentInsights)) return issues;

  for (const ci of contentInsights) {
    const actions = ci.specificActions || [];
    const el = ci.elements || {};
    const url = ci.url || '';
    const path = url.replace(/^https?:\/\/[^/]+/, '') || '/';

    if (actions.find(a => a.type === 'add_schema' || a.type === 'add_rich_snippet_schema') || !el.hasSchema) {
      issues.noSchema.push({ url, path, el, actions });
    }
    if (actions.find(a => a.type === 'add_images') || el.totalImages === 0) {
      issues.noImages.push({ url, path, el });
    }
    if (actions.find(a => a.type === 'fix_image_alt_text') || el.imagesWithoutAlt > 0) {
      issues.missingAltText.push({ url, path, el, count: el.imagesWithoutAlt || 0 });
    }
    if (actions.find(a => a.type === 'expand_thin_content') || (el.wordCount > 0 && el.wordCount < 300)) {
      issues.thinContent.push({ url, path, el, words: el.wordCount || 0 });
    }
    if (actions.find(a => a.type === 'improve_internal_linking') || el.internalLinks < 3) {
      issues.lowInternalLinks.push({ url, path, el, links: el.internalLinks || 0 });
    }
    if (actions.find(a => a.type === 'add_open_graph')) {
      issues.missingOG.push({ url, path, el });
    }
    if (actions.find(a => a.type === 'add_call_to_action')) {
      issues.noCTA.push({ url, path, el });
    }
    if (actions.find(a => a.type === 'add_canonical') || !el.canonical) {
      issues.noCanonical.push({ url, path, el });
    }
    if (actions.find(a => a.type === 'add_viewport') || !el.hasViewport) {
      issues.noViewport.push({ url, path, el });
    }
    if (el.h1Count === 0) {
      issues.noH1.push({ url, path, el });
    }
    if (actions.find(a => a.type === 'add_heading_structure') || (el.h2Count === 0 && el.wordCount > 200)) {
      issues.noHeadingStructure.push({ url, path, el });
    }
    if (actions.find(a => a.type === 'add_external_links') || (el.externalLinks === 0 && el.wordCount > 300)) {
      issues.noExternalLinks.push({ url, path, el });
    }
  }

  return issues;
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

    const allActions = content?.specificActions || [];
    const titleAction = allActions.find(a => a.type === 'rewrite_title');
    const descAction = allActions.find(a => a.type === 'add_meta_description' || a.type === 'improve_meta_description');
    const schemaAction = allActions.find(a => a.type === 'add_schema' || a.type === 'add_rich_snippet_schema');
    const imgAction = allActions.find(a => a.type === 'fix_image_alt_text' || a.type === 'add_images');

    // Count how many issue categories this page has
    const issueCount = allActions.length;
    const issueTypes = [...new Set(allActions.map(a => {
      if (a.type.includes('title') || a.type.includes('h1')) return 'title/headings';
      if (a.type.includes('description')) return 'meta description';
      if (a.type.includes('schema') || a.type.includes('rich_snippet')) return 'structured data';
      if (a.type.includes('image') || a.type.includes('alt')) return 'images';
      if (a.type.includes('link')) return 'linking';
      if (a.type.includes('content') || a.type.includes('thin')) return 'content depth';
      if (a.type.includes('og') || a.type.includes('open_graph')) return 'social tags';
      return a.type.replace(/_/g, ' ');
    }))];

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
      issueCount,
      issueTypes,
      schemaAction,
      imgAction,
      whatToDo: buildPageWhatToDo(pagePath, topKeyword, content),
      projectedClicks,
      effort: issueCount > 5 ? 'medium' : 'low',
      effortTime: issueCount > 5 ? '30-60 min per page' : '15 min per page'
    };
  });

  // Summarize all issue types across pages
  const allIssueTypes = [...new Set(pageDetails.flatMap(p => p.issueTypes))];
  const issueTypeSummary = allIssueTypes.length > 0
    ? ` Issues found across pages: ${allIssueTypes.join(', ')}.`
    : '';

  return {
    id: 'insight-ctr-crisis',
    severity: 'critical',
    title: 'Fix Your Search Snippets — You\'re Invisible Despite Ranking',
    why: `Google is showing your pages ${totalImpressions.toLocaleString()} times but nobody clicks. This is a multi-factor problem — titles, descriptions, structured data, content quality, and more all affect click-through rate.${issueTypeSummary} Below are your highest-impression pages with zero clicks — fix these first.`,
    actions: pageDetails.length > 0
      ? pageDetails.map(p => `${p.path}: ${p.impressions} impressions, 0 clicks — ${p.issueTypes.length} issue areas: ${p.issueTypes.join(', ')}`)
      : [
          'Audit every page title — make them specific, benefit-oriented, and include your target keyword naturally',
          'Write unique meta descriptions (150-160 chars) for every page with a clear value proposition',
          'Add structured data (FAQ, HowTo, Article schema) to earn rich snippets',
          'Fix missing image alt text and add descriptive visuals',
          'Improve internal linking — each page should link to 5+ related pages',
          'Add Open Graph meta tags for better social sharing previews',
          'Study the top-ranking competitors for your keywords — what do their snippets look like?'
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
      whatToDo: buildPageWhatToDo(pagePath, topKw, content, { includeKeywordCount: kwsSorted.length, keywords: kwsSorted }),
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
    why: `You have <strong>${page1NoClicks.length} keywords</strong> ranking on page 1 across <strong>${pageCount} page${pageCount !== 1 ? 's' : ''}</strong> — all with zero clicks. Below is each page with ALL its ranking keywords and ALL detected issues (titles, descriptions, schema, images, linking, content depth). Estimated <strong>${totalProjectedClicks} clicks/month</strong> achievable.`,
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
    const topKeyword = pageQueries[0];

    const allActions = content?.specificActions || [];
    const titleAction = allActions.find(a => a.type === 'rewrite_title');
    const descAction = allActions.find(a => a.type === 'add_meta_description' || a.type === 'improve_meta_description');
    const issueCount = allActions.length;

    // Identify the primary problem
    const problems = [];
    if (p.metrics.clicks === 0 && p.metrics.impressions > 0) problems.push('zero clicks despite impressions');
    if ((p.metrics.position || 0) > 15) problems.push('poor ranking position');
    if (!content?.elements?.hasSchema) problems.push('no structured data');
    if ((content?.elements?.wordCount || 0) < 300 && content?.elements?.wordCount > 0) problems.push('thin content');
    if ((content?.elements?.imagesWithoutAlt || 0) > 0) problems.push('missing image alt text');
    if ((content?.elements?.internalLinks || 0) < 3) problems.push('insufficient internal links');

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
      suggestedDescription: descAction?.after || null,
      problem: problems.length > 0 ? problems.join(', ') : 'underperforming vs expectations',
      issueCount,
      whatToDo: buildPageWhatToDo(pagePath, topKeyword, content),
      projectedClicks,
      effort: issueCount > 5 ? 'high' : 'medium',
      effortTime: issueCount > 5 ? '1-2 hours' : '30 min – 1 hour'
    };
  });

  return {
    id: 'insight-critical-pages',
    severity: 'high',
    title: `${criticalPages.length} Pages Need Urgent Attention`,
    why: `These pages are underperforming significantly — the issues go beyond just titles and descriptions. Below are the specific pages with ALL their problems identified.`,
    actions: pageDetails.map(p => `${p.path}: ${p.problem} (${p.issueCount} fixes needed)`),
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
    const el = content?.elements || {};

    // Diagnose why top-3 isn't getting clicks
    const diagnosisReasons = [];
    if (!el.hasSchema) diagnosisReasons.push('no rich snippets (competitors likely have FAQ/star ratings)');
    if (!el.metaDescription) diagnosisReasons.push('no meta description (auto-generated snippet)');
    if (el.titleLength < 30 || !el.title) diagnosisReasons.push('weak/missing title');
    if (el.totalImages === 0) diagnosisReasons.push('no images (less engaging)');
    if (el.wordCount < 300 && el.wordCount > 0) diagnosisReasons.push('thin content may not match intent');
    if (diagnosisReasons.length === 0) diagnosisReasons.push('search intent mismatch — your content may not answer what searchers expect');

    return {
      url: pageUrl,
      path: pagePath,
      query: p.query,
      position: p.y,
      impressions: p.x,
      currentTitle: el.title || null,
      currentDescription: el.metaDescription || null,
      projectedClicks,
      problem: `Top-3 but zero clicks: ${diagnosisReasons.join(', ')}`,
      whatToDo: buildPageWhatToDo(pagePath, { query: p.query, impressions: p.x }, content),
      effort: 'medium',
      effortTime: '30-60 min'
    };
  });

  return {
    id: 'insight-intent-mismatch',
    severity: 'medium',
    title: 'Top-3 Rankings Not Converting to Clicks',
    why: `You have ${harvestOpps.length} keywords in the top 3 positions that aren't generating clicks. This is usually caused by multiple factors: weak snippets, missing structured data (FAQ/star ratings), content-intent mismatch, or competitors having richer search features.`,
    actions: pageDetails.map(p =>
      `${p.path} → "${p.query}" at #${p.position.toFixed(0)} — ${p.problem}`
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

    const el = content?.elements || {};

    // Suggest strategies based on position gap
    const strategies = [];
    if (p.y <= 15) {
      strategies.push('Optimize title and description for this keyword');
      if (!el.hasSchema) strategies.push('Add schema markup for rich snippets');
      if (el.wordCount < 500 && el.wordCount > 0) strategies.push('Expand content depth');
      if (el.internalLinks < 5) strategies.push('Add more internal links pointing to this page');
    } else {
      strategies.push('Significant content expansion needed');
      strategies.push('Build 2-3 internal links from high-authority pages');
      if (!el.hasSchema) strategies.push('Add structured data');
      strategies.push('Consider creating supporting content that links to this page');
    }

    return {
      url: pageUrl,
      path: pagePath,
      query: p.query,
      position: p.y,
      impressions: p.x,
      currentTitle: el.title || null,
      currentDescription: el.metaDescription || null,
      projectedClicks: estimateClicksFromPosition(8, p.x),
      positionGap: Math.round(p.y) - 10,
      whatToDo: buildPageWhatToDo(pagePath, { query: p.query, impressions: p.x }, content),
      effort: p.y <= 15 ? 'low' : 'medium',
      effortTime: p.y <= 15 ? '1-2 hours of content work' : '2-5 hours of content + link building'
    };
  });

  return {
    id: 'insight-striking-distance',
    severity: 'medium',
    title: `${strikingDistance.length} Keywords Just Off Page 1 — Push Them Over`,
    why: `These keywords are on page 2 (positions 11-20). Page 1 gets ~90% of all clicks. Moving up requires a combination of on-page optimization, content depth, structured data, and internal linking — not just title changes.`,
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

  // ── Site-Wide Issue Insights (from content audit) ───────────────────
  const siteIssues = collectSiteWideIssues(contentInsights);

  // Insight 7: Schema / Rich Snippet opportunities
  if (siteIssues.noSchema.length > 0) {
    insights.push(buildSchemaOpportunityInsight(siteIssues.noSchema, totalImpressions));
  }

  // Insight 8: Image SEO issues
  const imageIssuePages = [...siteIssues.missingAltText, ...siteIssues.noImages];
  const uniqueImageIssuePages = [...new Map(imageIssuePages.map(p => [p.url, p])).values()];
  if (uniqueImageIssuePages.length > 0) {
    insights.push(buildImageSEOInsight(siteIssues.missingAltText, siteIssues.noImages));
  }

  // Insight 9: Content depth issues
  if (siteIssues.thinContent.length > 0) {
    insights.push(buildContentDepthInsight(siteIssues.thinContent));
  }

  // Insight 10: Internal linking deficiency
  if (siteIssues.lowInternalLinks.length > 0) {
    insights.push(buildInternalLinkingInsight(siteIssues.lowInternalLinks));
  }

  // Insight 11: Technical SEO (viewport, canonical, OG)
  const techIssueCount = siteIssues.noViewport.length + siteIssues.noCanonical.length + siteIssues.missingOG.length;
  if (techIssueCount >= 2) {
    insights.push(buildTechnicalSEOInsight(siteIssues));
  }

  return { verdict, findings, insights };
}

// ── Site-Wide Insight Builders ────────────────────────────────────────────

function buildSchemaOpportunityInsight(noSchemaPages, totalImpressions) {
  const pageDetails = noSchemaPages.slice(0, 5).map(p => {
    const el = p.el || {};
    const schemaTypes = [];
    if (el.h2Count >= 3) schemaTypes.push('FAQ');
    if (el.wordCount > 500) schemaTypes.push('Article');
    const slug = (p.path || '').toLowerCase();
    if (slug.includes('how') || slug.includes('guide') || slug.includes('tutorial')) schemaTypes.push('HowTo');
    if (slug.includes('review') || slug.includes('vs') || slug.includes('comparison')) schemaTypes.push('Review');
    if (schemaTypes.length === 0) schemaTypes.push('Article');

    return {
      url: p.url,
      path: p.path,
      problem: `No structured data — missing ${schemaTypes.join(' or ')} schema`,
      whatToDo: [
        `Add ${schemaTypes[0]} JSON-LD schema to ${p.path}`,
        schemaTypes.length > 1 ? `Also consider ${schemaTypes.slice(1).join(', ')} schema` : null,
        'Rich snippets can increase CTR by 20-30% — FAQ dropdowns, star ratings, step-by-step displays',
        'Use Google\'s Rich Results Test (search.google.com/test/rich-results) to validate your markup'
      ].filter(Boolean),
      effort: 'medium',
      effortTime: '20-30 min per page'
    };
  });

  const estimatedExtraClicks = Math.max(1, Math.round(totalImpressions * 0.03));

  return {
    id: 'insight-schema-opportunities',
    severity: 'high',
    title: `${noSchemaPages.length} Pages Missing Rich Snippet Opportunities`,
    why: `None of your ${noSchemaPages.length} crawled pages have structured data markup. Rich snippets (FAQ dropdowns, star ratings, how-to steps) take up 2-3x more visual space in search results and can increase CTR by 20-30%. This is one of the biggest missed opportunities.`,
    actions: pageDetails.map(p => `${p.path}: ${p.problem}`),
    evidence: `${noSchemaPages.length} pages with no JSON-LD schema. Estimated ${estimatedExtraClicks}+ additional clicks/month with rich snippets.`,
    pageDetails
  };
}

function buildImageSEOInsight(missingAltPages, noImagePages) {
  const totalAltIssues = missingAltPages.reduce((s, p) => s + p.count, 0);
  const allPages = [...missingAltPages.map(p => ({ ...p, issue: 'missing-alt' })), ...noImagePages.map(p => ({ ...p, issue: 'no-images' }))];
  const uniquePages = [...new Map(allPages.map(p => [p.url, p])).values()];

  const pageDetails = uniquePages.slice(0, 5).map(p => {
    const el = p.el || {};
    const issues = [];
    if (el.imagesWithoutAlt > 0) issues.push(`${el.imagesWithoutAlt} images missing alt text`);
    if (el.totalImages === 0) issues.push('no images at all');

    return {
      url: p.url,
      path: p.path,
      problem: issues.join(', '),
      whatToDo: [
        el.imagesWithoutAlt > 0 ? `Add descriptive alt text to ${el.imagesWithoutAlt} images — describe what the image shows, include keywords naturally` : null,
        el.totalImages === 0 ? 'Add 2-4 relevant images (screenshots, diagrams, infographics, photos)' : null,
        'Compress images to under 100KB for fast loading (use WebP format)',
        'Add descriptive file names (e.g., "seo-keyword-research-tool.webp" not "IMG_1234.jpg")',
        'Consider adding video content — pages with video have 53x higher chance of ranking on page 1'
      ].filter(Boolean),
      effort: el.totalImages === 0 ? 'medium' : 'low',
      effortTime: el.totalImages === 0 ? '30-60 min' : '10-15 min'
    };
  });

  return {
    id: 'insight-image-seo',
    severity: 'medium',
    title: `Image SEO Issues on ${uniquePages.length} Pages (${totalAltIssues} Missing Alt Text)`,
    why: `Images are a major traffic source — Google Images accounts for 20%+ of all searches. ${totalAltIssues > 0 ? `You have ${totalAltIssues} images missing alt text across ${missingAltPages.length} pages. ` : ''}${noImagePages.length > 0 ? `${noImagePages.length} pages have no images at all — visual content increases engagement by 80%.` : ''}`,
    actions: pageDetails.map(p => `${p.path}: ${p.problem}`),
    evidence: `${totalAltIssues} images missing alt text, ${noImagePages.length} pages with no images`,
    pageDetails
  };
}

function buildContentDepthInsight(thinContentPages) {
  const pageDetails = thinContentPages.slice(0, 5).map(p => ({
    url: p.url,
    path: p.path,
    problem: `Only ${p.words} words — thin content rarely ranks`,
    whatToDo: [
      `Expand from ${p.words} words to 800-1500 words minimum`,
      'Add an FAQ section answering 3-5 common questions about the topic',
      'Include examples, case studies, data, or expert quotes',
      'Add comparison tables, step-by-step instructions, or how-to sections',
      'Consider adding original research, statistics, or unique insights',
      'Break up content with H2/H3 subheadings for better readability'
    ],
    effort: 'high',
    effortTime: '1-3 hours'
  }));

  return {
    id: 'insight-content-depth',
    severity: 'high',
    title: `${thinContentPages.length} Pages Have Thin Content (Under 300 Words)`,
    why: `${thinContentPages.length} pages have fewer than 300 words. Google considers thin content as low-value, making it nearly impossible to rank competitively. The average word count of a page-1 result is 1,447 words. These pages need significant content expansion.`,
    actions: pageDetails.map(p => `${p.path}: ${p.words} words — expand to 800+`),
    evidence: `${thinContentPages.length} pages below 300 words. Average page-1 result has 1,447 words.`,
    pageDetails
  };
}

function buildInternalLinkingInsight(lowLinkPages) {
  const pageDetails = lowLinkPages.slice(0, 5).map(p => ({
    url: p.url,
    path: p.path,
    problem: `Only ${p.links} internal link${p.links !== 1 ? 's' : ''} — isolated page`,
    whatToDo: [
      `Add 5-10 contextual internal links to related pages on your site`,
      'Link from your highest-traffic pages to pages that need a ranking boost',
      'Use descriptive anchor text (not "click here") — include target keywords naturally',
      'Create a "Related Articles" or "Further Reading" section at the end of each page',
      'Ensure your navigation and footer include links to important pages',
      'Consider creating hub/pillar pages that link to all related content'
    ],
    effort: 'low',
    effortTime: '15-20 min'
  }));

  return {
    id: 'insight-internal-linking',
    severity: 'medium',
    title: `${lowLinkPages.length} Pages Have Weak Internal Linking`,
    why: `${lowLinkPages.length} pages have fewer than 3 internal links. Internal links help Google discover your content, distribute link equity (ranking power), and keep users engaged. Poor internal linking is one of the most common and easiest-to-fix SEO issues.`,
    actions: pageDetails.map(p => `${p.path}: ${p.problem}`),
    evidence: `${lowLinkPages.length} pages with fewer than 3 internal links`,
    pageDetails
  };
}

function buildTechnicalSEOInsight(siteIssues) {
  const techIssues = [];
  if (siteIssues.noViewport.length > 0) {
    techIssues.push({ type: 'Mobile', severity: 'critical', count: siteIssues.noViewport.length, desc: 'pages not mobile-friendly (missing viewport meta tag)' });
  }
  if (siteIssues.noCanonical.length > 0) {
    techIssues.push({ type: 'Canonical', severity: 'medium', count: siteIssues.noCanonical.length, desc: 'pages without canonical tags (duplicate content risk)' });
  }
  if (siteIssues.missingOG.length > 0) {
    techIssues.push({ type: 'Social', severity: 'low', count: siteIssues.missingOG.length, desc: 'pages missing Open Graph tags (poor social sharing)' });
  }
  if (siteIssues.noH1.length > 0) {
    techIssues.push({ type: 'H1', severity: 'high', count: siteIssues.noH1.length, desc: 'pages without H1 heading' });
  }
  if (siteIssues.noCTA.length > 0) {
    techIssues.push({ type: 'CTA', severity: 'medium', count: siteIssues.noCTA.length, desc: 'pages without a clear call-to-action' });
  }

  const pageDetails = techIssues.map(issue => ({
    path: `${issue.count} pages`,
    problem: `${issue.type}: ${issue.desc}`,
    whatToDo: issue.type === 'Mobile'
      ? ['Add <meta name="viewport" content="width=device-width, initial-scale=1"> to all pages', 'Test with Google Mobile-Friendly Test', 'This is CRITICAL — Google uses mobile-first indexing']
      : issue.type === 'Canonical'
        ? ['Add <link rel="canonical"> to prevent duplicate content issues', 'Point to the preferred URL version (www vs non-www, https vs http)']
        : issue.type === 'Social'
          ? ['Add og:title, og:description, and og:image tags', 'Create a compelling sharing image (1200x630px)', 'Test with Facebook Sharing Debugger and Twitter Card Validator']
          : issue.type === 'H1'
            ? ['Add exactly one H1 heading per page', 'Make the H1 descriptive and include your primary keyword']
            : ['Add a clear CTA above the fold', 'Add a secondary CTA at the end of content', 'Use action-oriented language: "Get Started", "Learn More", "Download Free"'],
    effort: issue.severity === 'critical' ? 'low' : 'low',
    effortTime: '5-10 min per page'
  }));

  const totalIssueCount = techIssues.reduce((s, i) => s + i.count, 0);

  return {
    id: 'insight-technical-seo',
    severity: techIssues.some(i => i.severity === 'critical') ? 'high' : 'medium',
    title: `${totalIssueCount} Technical SEO Issues Across ${techIssues.length} Categories`,
    why: `Your site has ${totalIssueCount} technical SEO issues that can be fixed quickly: ${techIssues.map(i => `${i.count} ${i.desc}`).join('; ')}. These are foundational issues — fixing them improves your overall site quality signals.`,
    actions: techIssues.map(i => `${i.type}: ${i.count} ${i.desc}`),
    evidence: `${totalIssueCount} issues across ${techIssues.length} categories: ${techIssues.map(i => i.type).join(', ')}`,
    pageDetails
  };
}
