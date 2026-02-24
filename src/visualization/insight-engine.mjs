/**
 * Insight Engine — Computes data-driven insights directly from analytics data.
 * These are always available when data exists — no AI dependency.
 *
 * Extracts page-specific, actionable SEO insights by cross-referencing
 * GSC query data, content audit data, and keyword opportunity maps.
 */

import { escHtml } from './section-renderers.mjs';
import { inferSchemaTypes, generateSchemaMarkup, detectPlatform, getCMSInstructions } from '../analysis/schema-generator.mjs';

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

// ── Page GSC Performance Lookup ────────────────────────────────────────────

/**
 * Look up GSC search performance data for a specific page URL.
 * Returns top keywords, total impressions/clicks, and avg position.
 */
function getPageGSCData(pageUrl, lookups) {
  const empty = { keywords: [], totalImpressions: 0, totalClicks: 0, avgPosition: 0 };
  if (!pageUrl || !lookups?.qpMap) return empty;

  // Find all query-page rows matching this URL (handle trailing slash variants)
  const normalizedUrl = pageUrl.replace(/\/$/, '');
  const matches = lookups.qpMap.filter(row => {
    const rowPage = (row.page || '').replace(/\/$/, '');
    return rowPage === normalizedUrl || rowPage === normalizedUrl + '/';
  });

  if (matches.length === 0) return empty;

  // Sort by impressions desc to get top keywords
  const sorted = [...matches].sort((a, b) => (b.impressions || 0) - (a.impressions || 0));
  const totalImpressions = sorted.reduce((s, r) => s + (r.impressions || 0), 0);
  const totalClicks = sorted.reduce((s, r) => s + (r.clicks || 0), 0);
  const avgPosition = sorted.length > 0
    ? sorted.reduce((s, r) => s + (r.position || 0), 0) / sorted.length
    : 0;

  return {
    keywords: sorted.slice(0, 5).map(r => ({
      query: r.query,
      impressions: r.impressions || 0,
      clicks: r.clicks || 0,
      position: r.position || 0,
      ctr: r.ctr || 0
    })),
    totalImpressions,
    totalClicks,
    avgPosition
  };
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

  // If content audit wasn't run, add specific audit-prompting suggestions
  if (steps.length === 0) {
    steps.push(`Open ${pagePath} and click "🔍 Scan My Pages" to get page-specific recommendations`);
    steps.push(`Meanwhile — rewrite the <title> tag to naturally include ${kwText} (50-60 chars, front-load the keyword)`);
    steps.push(`Write a meta description (150-160 chars): start with what the page offers, include ${kwText}, end with a CTA`);
    steps.push('Add FAQ or HowTo JSON-LD schema to the <head> for rich-snippet eligibility');
    steps.push('Audit all images — each needs descriptive alt text that includes relevant keywords');
    steps.push('Add 5+ internal links from your other pages pointing to this page with keyword-rich anchor text');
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
      effortTime: issueCount > 5 ? '30-60 min per page' : '15 min per page',
      projectedOutcome: `estimated +${projectedClicks} clicks/month from this page`,
      confidence: '75%',
      whatDoneLooksLike: 'When finished, this page will appear more compelling in search results and attract more clicks.',
      reversibility: '✓ Easily reversible — you can undo title/description changes anytime',
      requiresConfirmation: false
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
    title: 'You appear in search but no one clicks — fix what they see first',
    why: `Google shows your pages ${totalImpressions.toLocaleString()} times but nobody clicks. People see your titles and descriptions but aren't compelled to visit — this costs you thousands of potential customers every month.${issueTypeSummary} These are your highest-traffic pages that need immediate attention.`,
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
    projectedOutcome: `estimated +${Math.round(totalImpressions * 0.05)} clicks/month`,
    confidence: '75%',
    whatDoneLooksLike: 'When finished, your search snippets will be more compelling and click-worthy, typically within 1-2 days.',
    reversibility: '✓ Easily reversible — you can undo title/description changes anytime',
    requiresConfirmation: false,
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
      suggestedTitle = capitalizeKeyword(topKw.query) + (slug ? ' — ' + capitalizeKeyword(slug) : '') + ' Guide ' + new Date().getFullYear();
    }
    if (!suggestedDescription && !currentDesc && topKw) {
      const kwCap = capitalizeKeyword(topKw.query);
      suggestedDescription = `Learn everything about ${topKw.query}. Step-by-step guide with practical examples and proven strategies. Updated ${new Date().getFullYear()}.`;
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
      effortTime: '15 min per page',
      projectedOutcome: `estimated +${projectedClicks} clicks/month from this page`,
      confidence: '80%',
      whatDoneLooksLike: 'When finished, this page will appear more compelling in search results and attract clicks from these high-value keywords.',
      reversibility: '✓ Easily reversible — you can undo title/description changes anytime',
      requiresConfirmation: false
    };
  });

  const totalProjectedClicks = pageDetails.reduce((s, p) => s + p.projectedClicks, 0);
  const pageCount = sortedGroups.length;

  return {
    id: 'insight-page1-keywords',
    severity: 'high',
    title: `You're on page 1 for ${page1NoClicks.length} searches — but no one is clicking. Fix the headline.`,
    why: `You rank in the top 10 results for ${page1NoClicks.length} searches across ${pageCount} page${pageCount !== 1 ? 's' : ''} — but people scroll past you. Your titles and descriptions aren't compelling enough to win the click. Fix these and you'll capture the traffic you deserve.`,
    actions: pageDetails.map(p =>
      `${p.path} (${p.keywords.length} keyword${p.keywords.length !== 1 ? 's' : ''}, ${p.impressions} imp) — ${p.currentTitle ? 'rewrite title to be more compelling' : 'add title targeting "' + p.keywords[0].query + '"'}`
    ),
    evidence: `${page1NoClicks.length} page-1 keywords across ${pageCount} pages, ${page1NoClicks.reduce((s, p) => s + p.x, 0)} total impressions, 0 clicks. Estimated ${totalProjectedClicks} clicks/month achievable.`,
    projectedOutcome: `estimated +${totalProjectedClicks} clicks/month`,
    confidence: '80%',
    whatDoneLooksLike: 'When finished, these pages will appear more compelling in search results and capture clicks from high-value page-1 positions.',
    reversibility: '✓ Easily reversible — you can undo title/description changes anytime',
    requiresConfirmation: false,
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
      effortTime: issueCount > 5 ? '1-2 hours' : '30 min – 1 hour',
      projectedOutcome: `estimated +${Math.round(projectedClicks * 0.3)} clicks/month`,
      confidence: '70%',
      whatDoneLooksLike: 'When finished, this page will have comprehensive fixes across content, technical, and SEO issues, typically improving position and click-through rates within 1-2 weeks.',
      reversibility: '✓ Easily reversible — you can undo any changes to titles, descriptions, or content anytime',
      requiresConfirmation: false
    };
  });

  return {
    id: 'insight-critical-pages',
    severity: 'high',
    title: `${criticalPages.length} pages underperforming across multiple signals — these need a full review`,
    why: `These pages have multiple issues beyond just titles and descriptions — content quality, technical problems, and user experience all need attention. Each page below has been flagged for comprehensive review and fixes.`,
    actions: pageDetails.map(p => `${p.path}: ${p.problem} (${p.issueCount} fixes needed)`),
    evidence: `${criticalPages.length} pages flagged as critical based on position trends, CTR, and impression volume`,
    pageDetails,
    projectedOutcome: `estimated +${pageDetails.reduce((sum, p) => sum + Math.round(p.projectedClicks * 0.3), 0)} clicks/month`,
    confidence: '70%',
    whatDoneLooksLike: 'When finished, these critical pages will have comprehensive fixes across content, technical, and SEO issues, typically improving position and click-through rates within 1-2 weeks.',
    reversibility: '✓ Easily reversible — you can undo any changes to titles, descriptions, or content anytime',
    requiresConfirmation: false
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

    // Build specific whatToDo based on actual diagnosis reasons
    const whatToDo = [`"${p.query}" at pos ${p.y.toFixed(1)} on ${pagePath} — top-3 but 0 clicks`];
    if (!el.metaDescription) {
      whatToDo.push(`No meta description — Google is auto-generating your snippet. Add: <meta name="description" content="Discover ${p.query} with practical examples and step-by-step guidance. Updated ${new Date().getFullYear()}.">`); 
    } else if (el.metaDescription.length < 100) {
      whatToDo.push(`Meta description is only ${el.metaDescription.length} chars ("${el.metaDescription.substring(0, 60)}...") — expand to 150-160 chars with a compelling hook`);
    }
    if (!el.title || el.titleLength < 30) {
      whatToDo.push(`Title ${el.title ? `"${el.title}" is too short (${el.titleLength} chars)` : 'is missing'} — write a 50-60 char title with "${p.query}" + a benefit or number`);
    } else {
      whatToDo.push(`Title "${el.title}" may not stand out next to competitors — add a differentiator: year, number, or unique angle`);
    }
    if (!el.hasSchema) {
      whatToDo.push(`No structured data — add FAQ schema to earn dropdowns in search results (these steal clicks from competitors)`);
    }
    if (el.totalImages === 0) whatToDo.push('No images on this page — add 2-3 visuals (competitors with thumbnails get more attention in search)');
    if (el.wordCount > 0 && el.wordCount < 300) whatToDo.push(`Only ${el.wordCount} words — searchers for "${p.query}" likely need more depth. Expand to 800+ words.`);
    whatToDo.push(`Search "${p.query}" in incognito — study the top 3 results' titles and descriptions. What makes them click-worthy that yours isn't?`);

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
      whatToDo,
      effort: 'medium',
      effortTime: '30-60 min',
      projectedOutcome: `estimated +${Math.round(projectedClicks * 0.4)} clicks/month`,
      confidence: '75%',
      whatDoneLooksLike: 'When finished, your search snippets will be more compelling and click-worthy, typically within 1-2 days.',
      reversibility: '✓ Easily reversible — you can undo title/description changes anytime',
      requiresConfirmation: false
    };
  });

  return {
    id: 'insight-intent-mismatch',
    severity: 'medium',
    title: 'You rank in the top 3 but still get no clicks — the snippet needs work',
    why: `You appear in the top 3 results for ${harvestOpps.length} searches but people aren't clicking. Your search snippets (titles, descriptions, and features) aren't compelling enough compared to competitors. Small improvements here can capture significant traffic.`,
    actions: pageDetails.map(p =>
      `${p.path} → "${p.query}" at #${p.position.toFixed(0)} — ${p.problem}`
    ),
    evidence: `${harvestOpps.length} top-3 keywords: ${harvestOpps.slice(0, 3).map(p => `"${p.query}"`).join(', ')}`,
    pageDetails,
    projectedOutcome: `estimated +${pageDetails.reduce((sum, p) => sum + Math.round(p.projectedClicks * 0.4), 0)} clicks/month`,
    confidence: '75%',
    whatDoneLooksLike: 'When finished, your search snippets will be more compelling and click-worthy, typically within 1-2 days.',
    reversibility: '✓ Easily reversible — you can undo title/description changes anytime',
    requiresConfirmation: false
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
    const gsc = getPageGSCData(pageUrl, lookups);
    const gap = Math.round(p.y) - 10;

    // Build position-aware, keyword-specific whatToDo
    const whatToDo = [];
    whatToDo.push(`"${p.query}" ranks at pos ${p.y.toFixed(1)} — needs to move ${gap} position${gap === 1 ? '' : 's'} to reach page 1`);

    // Title optimization with the specific keyword
    if (el.title) {
      const titleHasKw = el.title.toLowerCase().includes(p.query.toLowerCase());
      if (!titleHasKw) {
        whatToDo.push(`Title "${el.title}" doesn't mention "${p.query}" — rewrite to include it in the first 60 chars`);
      } else {
        whatToDo.push(`Title already includes "${p.query}" — make it more click-worthy: add a number, year, or benefit (e.g., "${capitalizeKeyword(p.query)}: ${new Date().getFullYear()} Guide with ${Math.floor(Math.random()*5)+5} Examples")`);
      }
    } else {
      whatToDo.push(`No title tag found — add: <title>${capitalizeKeyword(p.query)} — Practical Guide | YourSite</title>`);
    }

    // Meta description
    if (!el.metaDescription) {
      whatToDo.push(`No meta description — add 150-char description mentioning "${p.query}" with a clear benefit`);
    }

    // Content depth — specific for striking distance
    if (el.wordCount > 0 && el.wordCount < 800) {
      whatToDo.push(`Only ${el.wordCount} words — page-1 avg is 1,447. Add 2-3 H2 sections: "${capitalizeKeyword(p.query)} Best Practices", "${capitalizeKeyword(p.query)} Examples", "FAQ"`);
    } else if (el.wordCount >= 800) {
      whatToDo.push(`Content depth OK (${el.wordCount} words) — focus on freshness: update stats, add ${new Date().getFullYear()} examples`);
    }

    // Schema
    if (!el.hasSchema) {
      whatToDo.push(`No structured data — add FAQ schema about "${p.query}" to earn rich snippets and push past competitors`);
    }

    // Internal linking — specific
    if ((el.internalLinks || 0) < 5) {
      whatToDo.push(`Only ${el.internalLinks || 0} internal links — add links to this page from your homepage, navigation, or related content pages`);
    }

    // External authority
    if ((el.externalLinks || 0) === 0 && el.wordCount > 300) {
      whatToDo.push('Add 2-3 outbound links to authoritative sources — builds topical trust and signals expertise to Google');
    }

    return {
      url: pageUrl,
      path: pagePath,
      query: p.query,
      position: p.y,
      impressions: p.x,
      keywords: gsc.keywords,
      currentTitle: el.title || null,
      currentDescription: el.metaDescription || null,
      projectedClicks: estimateClicksFromPosition(8, p.x),
      positionGap: gap,
      problem: `"${p.query}" at pos ${p.y.toFixed(1)} — ${gap} positions from page 1`,
      whatToDo,
      effort: p.y <= 15 ? 'low' : 'medium',
      effortTime: p.y <= 15 ? '1-2 hours of content work' : '2-5 hours of content + link building',
      projectedOutcome: `estimated +${Math.round(estimateClicksFromPosition(8, p.x) * 0.6)} clicks/month`,
      confidence: '65%',
      whatDoneLooksLike: 'When finished, this page will rank on page 1 for this keyword, capturing the 90% of clicks that page 1 gets.',
      reversibility: '✓ Easily reversible — you can undo content changes anytime',
      requiresConfirmation: false
    };
  });

  return {
    id: 'insight-striking-distance',
    severity: 'medium',
    title: `${strikingDistance.length} searches where you rank 11th–20th — a small push gets you to the clicks`,
    why: `You appear on page 2 for ${strikingDistance.length} searches where competitors dominate page 1. Page 1 gets 90% of all clicks — these opportunities are close enough to capture with focused improvements to content, titles, and linking.`,
    actions: pageDetails.map(p =>
      `"${p.query}" at pos ${p.position.toFixed(1)} → ${p.path}: needs ${p.positionGap} position${p.positionGap === 1 ? '' : 's'} improvement (${p.effortTime})`
    ),
    evidence: `${strikingDistance.length} keywords on page 2, ${strikingDistance.reduce((s, p) => s + p.x, 0)} total impressions. Moving to page 1 could yield ${pageDetails.reduce((s, p) => s + p.projectedClicks, 0)} clicks/month.`,
    pageDetails,
    projectedOutcome: `estimated +${pageDetails.reduce((sum, p) => sum + Math.round(estimateClicksFromPosition(8, p.impressions) * 0.6), 0)} clicks/month`,
    confidence: '65%',
    whatDoneLooksLike: 'When finished, these pages will rank on page 1 for their target keywords, capturing the 90% of clicks that page 1 gets.',
    reversibility: '✓ Easily reversible — you can undo content changes anytime',
    requiresConfirmation: false
  };
}

function buildDecliningKeywordsInsight(decliningKeywords, sparklineData, lookups) {
  const { getPageContent, getBestPageForQuery } = lookups;

  const pageDetails = decliningKeywords.slice(0, 5).map(s => {
    const bestPage = getBestPageForQuery(s.query);
    const pageUrl = bestPage?.page || null;
    const pagePath = pageUrl ? pageUrl.replace(/^https?:\/\/[^/]+/, '') || '/' : 'unknown';
    const content = pageUrl ? getPageContent(pageUrl) : null;
    const el = content?.elements || {};
    const gsc = getPageGSCData(pageUrl, lookups);

    // Build specific refresh guidance per keyword
    const whatToDo = [];
    const posNow = s.currentPosition || 0;
    const dir = s.direction || 'declining';
    const severity = dir === 'declining' ? 'rapidly dropping' : 'slowly slipping';
    whatToDo.push(`"${s.query}" is ${severity} (now pos ${posNow.toFixed(1)}) on ${pagePath} — content may be going stale`);

    // Title refresh if it exists
    if (el.title) {
      const hasKw = el.title.toLowerCase().includes(s.query.toLowerCase());
      if (!hasKw) whatToDo.push(`Title "${el.title}" doesn't contain "${s.query}" — rewrite to include it naturally`);
      else whatToDo.push(`Title includes the keyword but may be outdated — update the date/year and make it more compelling than competitor titles`);
    }

    // Content freshness
    if (el.wordCount) {
      if (el.wordCount < 500) whatToDo.push(`Only ${el.wordCount} words — competitors probably have 1000+. Add 2-3 new H2 sections with updated info, examples, or data`);
      else whatToDo.push(`Content is ${el.wordCount} words — add a new section addressing recent developments or FAQ about "${s.query}"`);
    }

    // Specific H2 suggestions based on keyword
    const kw = s.query;
    whatToDo.push(`Add new H2 sections: "${capitalizeKeyword(kw)} in ${new Date().getFullYear()}", "Common ${capitalizeKeyword(kw)} Mistakes", "${capitalizeKeyword(kw)} FAQ"`);

    // Schema check
    if (!el.hasSchema) whatToDo.push(`No structured data — add FAQ schema with 3-5 questions about "${kw}" to win rich snippets`);

    // Internal linking boost
    if ((el.internalLinks || 0) < 5) whatToDo.push(`Only ${el.internalLinks || 0} internal links — add 3-5 more from your other pages to boost this page's authority`);

    // Competitor hint
    whatToDo.push(`Search Google for "${kw}" — study what the top 3 results cover that you don't, then add that content`);

    return {
      url: pageUrl,
      path: pagePath,
      query: s.query,
      position: posNow,
      impressions: gsc.totalImpressions,
      clicks: gsc.totalClicks,
      direction: s.direction,
      keywords: gsc.keywords,
      problem: `"${s.query}" — position ${severity} (pos ${posNow.toFixed(1)})`,
      currentTitle: el.title || null,
      whatToDo,
      effort: dir === 'declining' ? 'high' : 'medium',
      effortTime: dir === 'declining' ? '2-4 hours content refresh' : '1-2 hours content update',
      projectedOutcome: `estimated +${Math.round(gsc.totalClicks * 0.5)} clicks/month`,
      confidence: '60%',
      whatDoneLooksLike: 'When finished, this page will have fresh, updated content that stops the position decline and potentially recovers lost rankings.',
      reversibility: '✓ Easily reversible — you can undo content changes anytime',
      requiresConfirmation: false
    };
  });

  return {
    id: 'insight-declining-keywords',
    severity: 'medium',
    title: `${decliningKeywords.length} searches where you used to show up higher — stop the slide before it worsens`,
    why: `You used to rank better for ${decliningKeywords.length} searches but are now losing ground. Without fresh content and updates, you'll keep dropping — and competitors will capture the traffic you're losing.`,
    actions: pageDetails.map(p =>
      `"${p.query}" (pos ${p.position.toFixed(1)}, ${p.direction}) → ${p.path}: ${p.whatToDo[0]}`
    ),
    evidence: `${decliningKeywords.length} of ${sparklineData?.sparklines?.length || 0} tracked keywords declining`,
    pageDetails,
    projectedOutcome: `estimated +${pageDetails.reduce((sum, p) => sum + Math.round(p.clicks * 0.5), 0)} clicks/month`,
    confidence: '60%',
    whatDoneLooksLike: 'When finished, these pages will have fresh, updated content that stops the position decline and potentially recovers lost rankings.',
    reversibility: '✓ Easily reversible — you can undo content changes anytime',
    requiresConfirmation: false
  };
}

// ── Main Export ───────────────────────────────────────────────────────────

/**
 * Compute data-driven insights directly from the analytics data.
 * These are always available when data exists — no AI dependency.
 */
export function computeDataDrivenInsights(scatterData, pageData, sparklineData, geoData, kpiData, consolidatedData, contentInsights, extras = {}) {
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
    insights.push(buildSchemaOpportunityInsight(siteIssues.noSchema, totalImpressions, lookups));
  }

  // Insight 8: Image SEO issues
  const imageIssuePages = [...siteIssues.missingAltText, ...siteIssues.noImages];
  const uniqueImageIssuePages = [...new Map(imageIssuePages.map(p => [p.url, p])).values()];
  if (uniqueImageIssuePages.length > 0) {
    insights.push(buildImageSEOInsight(siteIssues.missingAltText, siteIssues.noImages, lookups));
  }

  // Insight 9: Content depth issues
  if (siteIssues.thinContent.length > 0) {
    insights.push(buildContentDepthInsight(siteIssues.thinContent, lookups));
  }

  // Insight 10: Internal linking deficiency
  if (siteIssues.lowInternalLinks.length > 0) {
    insights.push(buildInternalLinkingInsight(siteIssues.lowInternalLinks, lookups));
  }

  // Insight 11: Technical SEO (viewport, canonical, OG)
  const techIssueCount = siteIssues.noViewport.length + siteIssues.noCanonical.length + siteIssues.missingOG.length;
  if (techIssueCount >= 2) {
    insights.push(buildTechnicalSEOInsight(siteIssues, lookups));
  }

  // ── Phase 17: Competitive & Intelligence Insights ───────────────────

  // Insight 12: Keyword Intent Mismatches
  const intentData = extras.intentAnalysis;
  if (intentData?.intentMismatches?.length > 0) {
    insights.push(buildIntentMismatchCompetitiveInsight(intentData));
  }

  // Insight 13: SERP Feature Opportunities
  const serpData = extras.serpAnalysis;
  if (serpData?.serpFeatures?.length > 0) {
    insights.push(buildSERPFeatureInsight(serpData, contentInsights, lookups));
  }

  // Insight 14: Content Gaps (competitive)
  if (serpData?.contentGaps?.length > 0) {
    insights.push(buildContentGapInsight(serpData));
  }

  // Insight 15: Cross-Platform Gaps (Google vs Bing)
  if (serpData?.crossPlatformGaps?.length > 0) {
    insights.push(buildCrossPlatformInsight(serpData));
  }

  // Insight 16: Indexing Issues
  const indexingData = extras.indexingResults;
  if (indexingData?.summary?.notIndexed > 0) {
    insights.push(buildIndexingInsight(indexingData));
  }

  // Insight 17: Anomaly Alerts
  const anomalyData = extras.anomalyResults;
  if (anomalyData?.anomalies?.length > 0) {
    insights.push(buildAnomalyInsight(anomalyData));
  }

  return { verdict, findings, insights };
}

// ── Site-Wide Insight Builders ────────────────────────────────────────────

function buildSchemaOpportunityInsight(noSchemaPages, totalImpressions, lookups) {
  // Detect platform from first page (assume same CMS across site)
  const firstEl = noSchemaPages[0]?.el || {};
  const platform = detectPlatform(firstEl);
  const platformLabel = platform === 'custom' ? '' : ` (${platform.charAt(0).toUpperCase() + platform.slice(1)} detected)`;

  const pageDetails = noSchemaPages.slice(0, 5).map(p => {
    const el = p.el || {};
    const gsc = getPageGSCData(p.url, lookups);

    // Use the schema generator for proper type inference
    const { primary: primaryType, secondary: secondaryTypes } = inferSchemaTypes(el, p.path, gsc.keywords);
    const allTypes = [primaryType, ...secondaryTypes.filter(t => t !== 'BreadcrumbList')];

    // Build real, copy-pasteable JSON-LD from actual page data
    const pageData = {
      url: p.url,
      path: p.path,
      title: el.title || '',
      description: el.metaDescription || '',
      h2s: el.h2s || [],
      wordCount: el.wordCount || 0,
      keywords: gsc.keywords,
      bodyPreview: el.bodyTextPreview || ''
    };

    const primaryMarkup = generateSchemaMarkup(primaryType, pageData);

    // Build breadcrumb schema too (separate, always useful)
    const breadcrumbMarkup = generateSchemaMarkup('BreadcrumbList', pageData);

    // CMS-specific paste instructions
    const cmsSteps = getCMSInstructions(platform, primaryType);

    return {
      url: p.url,
      path: p.path,
      problem: `No structured data — missing ${allTypes.join(' + ')} schema`,
      platform,
      expectedSchemaTypes: [primaryType, 'BreadcrumbList'],
      keywords: gsc.keywords,
      position: gsc.avgPosition,
      impressions: gsc.totalImpressions,
      clicks: gsc.totalClicks,
      whatToDo: [
        `Add ${primaryType} JSON-LD schema to the <head> of ${p.path}${platformLabel}`,
        `Copy this ready-to-use ${primaryType} schema — generated from your actual page content:`,
        primaryMarkup,
        `Also add BreadcrumbList schema for cleaner search result URLs:`,
        breadcrumbMarkup,
        ...cmsSteps.map(step => `📋 ${step}`),
        secondaryTypes.filter(t => t !== 'BreadcrumbList').length > 0
          ? `Consider also adding ${secondaryTypes.filter(t => t !== 'BreadcrumbList').join(', ')} schema for additional rich snippets`
          : null,
        gsc.keywords.length
          ? `Target keywords for this page: ${gsc.keywords.map(k => `"${k.query}" (pos ${k.position.toFixed(1)}, ${k.impressions} imp)`).join(', ')}`
          : null
      ].filter(Boolean),
      effort: 'low',
      effortTime: '5-10 min per page',
      projectedOutcome: `estimated +${Math.round(gsc.totalClicks * 0.5)} clicks/month`,
      confidence: '80%',
      whatDoneLooksLike: 'When finished, this page will display rich snippets in search results (FAQ dropdowns, how-to steps, breadcrumbs) that attract 2-3x more clicks.',
      reversibility: '✓ Easily reversible — you can remove schema anytime',
      requiresConfirmation: false
    };
  });

  const estimatedExtraClicks = Math.max(1, Math.round(totalImpressions * 0.03));

  return {
    id: 'insight-schema-opportunities',
    severity: 'high',
    title: `${noSchemaPages.length} Pages Could Show Rich Previews in Search — But Don't`,
    why: `Search results with rich snippets (star ratings, FAQ dropdowns, how-to steps) get 2-3x more clicks because they stand out visually. Your ${noSchemaPages.length} pages have no structured data, so they appear as plain text links while competitors show eye-catching previews. This is like showing up to a party in sweatpants while everyone else is dressed up.`,
    actions: pageDetails.map(p => `${p.path}: ${p.problem}`),
    evidence: `${noSchemaPages.length} pages with no JSON-LD schema. Estimated ${estimatedExtraClicks}+ additional clicks/month with rich snippets.`,
    pageDetails,
    projectedOutcome: `estimated +${Math.round(totalImpressions * 0.03)} clicks/month`,
    confidence: '80%',
    whatDoneLooksLike: 'When finished, these pages will display rich snippets in search results that attract 2-3x more clicks than plain text links.',
    reversibility: '✓ Easily reversible — you can remove schema anytime',
    requiresConfirmation: false
  };
}

function buildImageSEOInsight(missingAltPages, noImagePages, lookups) {
  const totalAltIssues = missingAltPages.reduce((s, p) => s + p.count, 0);
  const allPages = [...missingAltPages.map(p => ({ ...p, issue: 'missing-alt' })), ...noImagePages.map(p => ({ ...p, issue: 'no-images' }))];
  const uniquePages = [...new Map(allPages.map(p => [p.url, p])).values()];

  const pageDetails = uniquePages.slice(0, 5).map(p => {
    const el = p.el || {};
    const gsc = getPageGSCData(p.url, lookups);
    const issues = [];
    if (el.imagesWithoutAlt > 0) issues.push(`${el.imagesWithoutAlt} images missing alt text`);
    if (el.totalImages === 0) issues.push('no images at all');

    // Build specific alt text suggestions based on page keywords
    const altSuggestions = gsc.keywords.slice(0, 3).map(k =>
      `alt="${k.query} - ${el.title || 'descriptive context'}"`
    );

    return {
      url: p.url,
      path: p.path,
      problem: issues.join(', '),
      keywords: gsc.keywords,
      position: gsc.avgPosition,
      impressions: gsc.totalImpressions,
      clicks: gsc.totalClicks,
      whatToDo: [
        el.imagesWithoutAlt > 0 ? `Fix ${el.imagesWithoutAlt} images on ${p.path} missing alt text` : null,
        altSuggestions.length > 0 ? `Use page keywords in alt text. Examples: ${altSuggestions.join(', ')}` : null,
        el.totalImages === 0 ? `${p.path} has zero images — add 2-4 visuals (screenshots, diagrams, infographics)` : null,
        el.totalImages === 0 ? `Suggested filenames: ${gsc.keywords.slice(0, 2).map(k => `"${k.query.replace(/\\s+/g, '-')}.webp"`).join(', ') || '"descriptive-name.webp"'}` : null,
        gsc.keywords.length ? `This page ranks for: ${gsc.keywords.map(k => `"${k.query}" (pos ${k.position.toFixed(1)})`).join(', ')}` : null,
        'Compress all images to <100KB using WebP format for faster loading'
      ].filter(Boolean),
      effort: el.totalImages === 0 ? 'medium' : 'low',
      effortTime: el.totalImages === 0 ? '30-60 min' : '10-15 min',
      projectedOutcome: `estimated +${Math.round(gsc.totalClicks * 0.2)} clicks/month`,
      confidence: '70%',
      whatDoneLooksLike: 'When finished, this page will appear in Google Images search results and get additional traffic from visual searches.',
      reversibility: '✓ Easily reversible — you can remove images anytime',
      requiresConfirmation: false
    };
  });

  return {
    id: 'insight-image-seo',
    severity: 'medium',
    title: `${uniquePages.length} Pages Are Missing Out on Image Search Traffic`,
    why: `Google Images accounts for 20%+ of all searches, but your pages have image problems that prevent this traffic. ${totalAltIssues > 0 ? `${totalAltIssues} images missing descriptions that tell Google what they show. ` : ''}${noImagePages.length > 0 ? `${noImagePages.length} pages have zero images — visitors expect visual content.` : ''}People searching for visual answers won't find your content.`,
    actions: pageDetails.map(p => `${p.path}: ${p.problem}`),
    evidence: `${totalAltIssues} images missing alt text, ${noImagePages.length} pages with no images`,
    pageDetails,
    projectedOutcome: `estimated +${Math.round(uniquePages.reduce((sum, p) => sum + (getPageGSCData(p.url, lookups).totalClicks * 0.2), 0))} clicks/month`,
    confidence: '70%',
    whatDoneLooksLike: 'When finished, these pages will appear in Google Images search results and get additional traffic from visual searches.',
    reversibility: '✓ Easily reversible — you can remove images anytime',
    requiresConfirmation: false
  };
}

function buildContentDepthInsight(thinContentPages, lookups) {
  const pageDetails = thinContentPages.slice(0, 5).map(p => {
    const gsc = getPageGSCData(p.url, lookups);
    const el = p.el || {};
    const topKws = gsc.keywords.slice(0, 3);
    const wordTarget = el.wordCount < 200 ? 1200 : 800;
    const wordsNeeded = wordTarget - (p.words || 0);

    // Build suggested H2 outline from keywords
    const suggestedH2s = [];
    if (topKws.length) {
      suggestedH2s.push(`What Is ${capitalizeKeyword(topKws[0].query)}?`);
      suggestedH2s.push(`How ${capitalizeKeyword(topKws[0].query)} Works`);
      if (topKws[1]) suggestedH2s.push(`${capitalizeKeyword(topKws[0].query)} vs ${capitalizeKeyword(topKws[1].query)}`);
      suggestedH2s.push(`${capitalizeKeyword(topKws[0].query)}: Step-by-Step Guide`);
      suggestedH2s.push(`Common ${capitalizeKeyword(topKws[0].query)} Mistakes to Avoid`);
      suggestedH2s.push(`FAQ: ${capitalizeKeyword(topKws[0].query)}`);
    } else {
      const slug = (p.path || '').split('/').filter(Boolean).pop()?.replace(/-/g, ' ') || 'this topic';
      suggestedH2s.push(`What Is ${capitalizeKeyword(slug)}?`);
      suggestedH2s.push(`How to Get Started with ${capitalizeKeyword(slug)}`);
      suggestedH2s.push(`Best Practices for ${capitalizeKeyword(slug)}`);
      suggestedH2s.push(`FAQ: ${capitalizeKeyword(slug)}`);
    }

    return {
      url: p.url,
      path: p.path,
      problem: `Only ${p.words} words (need ${wordsNeeded}+ more to compete)`,
      keywords: gsc.keywords,
      position: gsc.avgPosition,
      impressions: gsc.totalImpressions,
      clicks: gsc.totalClicks,
      whatToDo: [
        `${p.path} has ${p.words} words — page-1 average is 1,447. You need ~${wordsNeeded} more words.`,
        el.h2Count < 3 ? `Only ${el.h2Count || 0} H2 headings. Add these H2 sections:` : `Has ${el.h2Count} H2s already — add 2-3 more:`,
        suggestedH2s.map((h, i) => `<h2>${h}</h2>`).join('\n'),
        topKws.length ? `Write 150-200 words per section focused on: ${topKws.map(k => `"${k.query}" (pos ${k.position.toFixed(1)}, ${k.impressions} imp)`).join(', ')}` : 'Write 150-200 words per section with practical examples',
        'Add an FAQ section with 3-5 questions — each answer 40-60 words (this also qualifies for FAQ rich snippets)',
        'Include 1-2 data points, statistics, or examples per section — this signals expertise to Google',
        gsc.totalImpressions > 50 ? `This page gets ${gsc.totalImpressions} impressions — deeper content converts impressions to clicks` : null
      ].filter(Boolean),
      effort: 'high',
      effortTime: `${Math.ceil(wordsNeeded / 300)} hours writing`,
      projectedOutcome: `estimated +${Math.round(gsc.totalClicks * 0.4)} clicks/month`,
      confidence: '75%',
      whatDoneLooksLike: 'When finished, this page will have comprehensive content that matches what searchers expect, improving rankings and click-through rates.',
      reversibility: '✓ Easily reversible — you can shorten content anytime',
      requiresConfirmation: false
    };
  });

  return {
    id: 'insight-content-depth',
    severity: 'high',
    title: `${thinContentPages.length} Pages Are Too Short to Compete in Search`,
    why: `Your ${thinContentPages.length} pages have fewer than 300 words — that's not enough content to rank competitively. The average top-10 result has 1,447 words. Searchers want comprehensive answers, not quick summaries. These thin pages are like showing up to a job interview unprepared — you won't get the position.`,
    actions: pageDetails.map(p => `${p.path}: ${p.words} words — expand to ${p.words < 200 ? '1200' : '800'}+`),
    evidence: `${thinContentPages.length} pages below 300 words. Average page-1 result has 1,447 words.`,
    pageDetails,
    projectedOutcome: `estimated +${pageDetails.reduce((sum, p) => sum + Math.round(getPageGSCData(p.url, lookups).totalClicks * 0.4), 0)} clicks/month`,
    confidence: '75%',
    whatDoneLooksLike: 'When finished, these pages will have comprehensive content that matches what searchers expect, improving rankings and click-through rates.',
    reversibility: '✓ Easily reversible — you can shorten content anytime',
    requiresConfirmation: false
  };
}

function buildInternalLinkingInsight(lowLinkPages, lookups) {
  // Build a map of all known pages with their impressions for cross-referencing
  const allPages = (lookups.qpMap || []).reduce((acc, row) => {
    const page = row.page?.replace(/\/$/, '');
    if (page && !acc[page]) acc[page] = { url: row.page, impressions: 0, clicks: 0 };
    if (page) {
      acc[page].impressions += row.impressions || 0;
      acc[page].clicks += row.clicks || 0;
    }
    return acc;
  }, {});
  // Sort all known pages by impressions desc to find best link sources
  const highTrafficPages = Object.values(allPages).sort((a, b) => b.impressions - a.impressions);

  const pageDetails = lowLinkPages.slice(0, 5).map(p => {
    const gsc = getPageGSCData(p.url, lookups);
    const el = p.el || {};
    const topKws = gsc.keywords.slice(0, 3);
    const normalizedUrl = (p.url || '').replace(/\/$/, '');

    // Find specific pages to link FROM (high-traffic pages that aren't this page)
    const linkSources = highTrafficPages
      .filter(hp => hp.url?.replace(/\/$/, '') !== normalizedUrl)
      .slice(0, 3)
      .map(hp => hp.url?.replace(/^https?:\/\/[^/]+/, '') || '/');

    return {
      url: p.url,
      path: p.path,
      problem: `Only ${p.links} internal link${p.links !== 1 ? 's' : ''} — isolated from the rest of your site`,
      keywords: gsc.keywords,
      position: gsc.avgPosition,
      impressions: gsc.totalImpressions,
      clicks: gsc.totalClicks,
      whatToDo: [
        `${p.path} has only ${p.links} internal links — Google can barely find this page`,
        linkSources.length > 0 ? `Add links TO this page from your highest-traffic pages: ${linkSources.join(', ')}` : 'Add links to this page from your homepage and navigation',
        topKws.length ? `Use these as anchor text (not "click here"): ${topKws.map(k => `<a href="${p.path}">${k.query}</a>`).join(', ')}` : `Use descriptive anchor text: <a href="${p.path}">${(p.path || '').split('/').filter(Boolean).pop()?.replace(/-/g, ' ') || 'descriptive text'}</a>`,
        el.wordCount > 500 ? `Content is ${el.wordCount} words — add a "Related Reading" section at the bottom with 3-5 links to other pages on your site` : null,
        topKws.length ? `This page ranks for: ${topKws.map(k => `"${k.query}" (pos ${k.position.toFixed(1)})`).join(', ')} — linking boosts these rankings` : null,
        gsc.totalImpressions > 50 ? `${gsc.totalImpressions} impressions — better linking helps Google trust and rank this page higher` : null
      ].filter(Boolean),
      effort: 'low',
      effortTime: '15-20 min',
      projectedOutcome: `estimated +${Math.round(gsc.totalClicks * 0.3)} clicks/month`,
      confidence: '70%',
      whatDoneLooksLike: 'When finished, this page will be better connected to your site\'s traffic flow, improving its search rankings and discoverability.',
      reversibility: '✓ Easily reversible — you can remove links anytime',
      requiresConfirmation: false
    };
  });

  return {
    id: 'insight-internal-linking',
    severity: 'medium',
    title: `${lowLinkPages.length} Pages Are Isolated From Your Site's Traffic Flow`,
    why: `${lowLinkPages.length} pages have fewer than 3 internal links pointing to them — Google can barely find these pages. Internal links distribute your site's authority and help visitors discover more content. Without them, these pages are like islands — great content that no one can reach.`,
    actions: pageDetails.map(p => `${p.path}: ${p.problem}`),
    evidence: `${lowLinkPages.length} pages with fewer than 3 internal links`,
    pageDetails,
    projectedOutcome: `estimated +${pageDetails.reduce((sum, p) => sum + Math.round(getPageGSCData(p.url, lookups).totalClicks * 0.3), 0)} clicks/month`,
    confidence: '70%',
    whatDoneLooksLike: 'When finished, these pages will be better connected to your site\'s traffic flow, improving their search rankings and discoverability.',
    reversibility: '✓ Easily reversible — you can remove links anytime',
    requiresConfirmation: false
  };
}

function buildTechnicalSEOInsight(siteIssues, lookups) {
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

  // ── Build per-page detail cards (one card per actual affected page) ──────
  const pageDetails = [];

  // Helper to build what-to-do steps for each issue type — now with copy-pasteable code
  const whatToDoByType = {
    Mobile: (p, gsc) => [
      `Add this tag to the <head> of ${p.path}:`,
      `<meta name="viewport" content="width=device-width, initial-scale=1">`,
      'CRITICAL — Google uses mobile-first indexing; without this tag, the page ranks poorly on mobile',
      gsc.keywords.length ? `This page ranks for: ${gsc.keywords.map(k => `"${k.query}" (pos ${k.position.toFixed(1)}, ${k.impressions} imp)`).join(', ')}` : null,
      'Test at: search.google.com/test/mobile-friendly'
    ].filter(Boolean),
    Canonical: (p, gsc) => [
      `Add this tag to the <head> of ${p.path}:`,
      `<link rel="canonical" href="${p.url}">`,
      'This tells Google which URL version is the "real" one — prevents duplicate content penalties',
      gsc.keywords.length ? `Page keywords: ${gsc.keywords.map(k => `"${k.query}" (pos ${k.position.toFixed(1)})`).join(', ')}` : null
    ].filter(Boolean),
    Social: (p, gsc) => {
      const el = p.el || {};
      const topKw = gsc.keywords[0];
      const ogTitle = el.title || (topKw ? topKw.query : 'Page Title');
      // Build a social-friendly description (conversational, not SEO-stuffed)
      let ogDesc = '';
      if (el.metaDescription) {
        // Take first sentence or first 120 chars, whichever is shorter
        const firstSentence = el.metaDescription.split(/\.\s/)[0];
        ogDesc = firstSentence.length <= 120 ? firstSentence + '.' : el.metaDescription.substring(0, 120).trim() + '...';
      } else if (el.bodyTextPreview) {
        ogDesc = el.bodyTextPreview.substring(0, 120).trim() + '...';
      }
      const missing = [];
      const existing = [];
      if (!el.ogTitle) missing.push('og:title'); else existing.push('og:title');
      if (!el.ogDescription) missing.push('og:description'); else existing.push('og:description');
      if (!el.ogImage) missing.push('og:image'); else existing.push('og:image');

      // Build ONE combined code block with all needed tags
      const tagLines = [];
      tagLines.push('<!-- Open Graph Tags -->');
      if (!el.ogTitle) tagLines.push(`<meta property="og:title" content="${ogTitle}">`);
      if (!el.ogDescription) tagLines.push(`<meta property="og:description" content="${ogDesc || 'A brief, compelling description for social sharing'}">`);
      if (!el.ogImage) tagLines.push('<meta property="og:image" content="https://yourdomain.com/images/og-' + (p.path || '').replace(/^\//,'').replace(/\//g, '-') + '.png">');
      tagLines.push(`<meta property="og:url" content="${p.url}">`);
      tagLines.push('<meta property="og:type" content="website">');
      const combinedBlock = tagLines.join('\n');

      const steps = [];
      // Current state
      if (existing.length) steps.push(`Already present: ${existing.join(', ')}. Missing: ${missing.join(', ')}`);
      else steps.push(`Missing all Open Graph tags: ${missing.join(', ')}`);

      // One combined code block
      steps.push('Add this to the <head> section — copy the entire block:');
      steps.push(combinedBlock);

      // Image guidance specific to this page
      if (!el.ogImage) {
        const pageSlug = (p.path || '').replace(/^\//,'').replace(/\//g, ' ').trim() || 'page';
        steps.push(`Create a 1200×630px sharing image for "${pageSlug}": use your brand colors, include the title "${ogTitle.substring(0,50)}", and add your logo. Save as og-${pageSlug.replace(/\s+/g,'-')}.png`);
      }

      if (topKw) steps.push(`This page's top keyword is "${topKw.query}" (pos ${topKw.position.toFixed(1)}, ${topKw.impressions} imp) — the OG title should include this naturally`);
      if (gsc.totalImpressions) steps.push(`${gsc.totalImpressions} search impressions — adding OG tags means shared links show rich previews instead of blank cards`);
      steps.push('Validate at: developers.facebook.com/tools/debug/');
      return steps;
    },
    H1: (p, gsc) => {
      const el = p.el || {};
      const topKw = gsc.keywords[0];
      const suggestedH1 = el.title || (topKw ? topKw.query : null);
      return [
        `Add an H1 heading to ${p.path}:`,
        suggestedH1 ? `<h1>${suggestedH1}</h1>` : '<h1>Your descriptive page heading here</h1>',
        topKw ? `Primary keyword: "${topKw.query}" (pos ${topKw.position.toFixed(1)}) — include it naturally in the H1` : null,
        'Each page should have exactly one H1. It should describe the page\'s main topic.',
        el.h2Count > 0 ? `Page currently has ${el.h2Count} H2s but no H1 — the H1 should come before any H2s` : null
      ].filter(Boolean);
    },
    CTA: (p, gsc) => {
      const el = p.el || {};
      const topKw = gsc.keywords[0];
      const pageTitle = el.title || el.h1s?.[0] || (topKw ? topKw.query : '');
      // Infer page purpose from slug and title
      const slug = (p.path || '').toLowerCase();
      const title = (pageTitle || '').toLowerCase();
      const combined = slug + ' ' + title;
      let ctaText = 'Get Started';
      let ctaHref = '#contact';
      let ctaContext = '';
      if (combined.match(/doc|guide|tutorial|learn|how/)) {
        ctaText = 'Try It Now';
        ctaHref = '#getting-started';
        ctaContext = 'documentation/learning page';
      } else if (combined.match(/pric|plan|buy|order/)) {
        ctaText = 'Start Free Trial';
        ctaHref = '#signup';
        ctaContext = 'pricing/sales page';
      } else if (combined.match(/blog|article|post|news/)) {
        ctaText = 'Read More';
        ctaHref = '#subscribe';
        ctaContext = 'blog/content page';
      } else if (combined.match(/about|team|company|story/)) {
        ctaText = 'Contact Us';
        ctaHref = '#contact';
        ctaContext = 'about page';
      } else if (combined.match(/feature|product|service|solution/)) {
        ctaText = 'See How It Works';
        ctaHref = '#demo';
        ctaContext = 'product/feature page';
      } else if (combined.match(/comparison|vs|alternative/)) {
        ctaText = 'Try It Free';
        ctaHref = '#signup';
        ctaContext = 'comparison page';
      } else {
        ctaContext = 'general page';
      }

      const steps = [
        `${p.path} (${ctaContext}, ${el.wordCount || '?'} words) — no call-to-action detected`,
      ];
      // Current state context
      if (el.h1s?.[0]) steps.push(`Page heading: "${el.h1s[0]}"`);
      if (topKw) steps.push(`Top keyword: "${topKw.query}" (pos ${topKw.position.toFixed(1)}) — ${gsc.totalImpressions || 0} impressions, ${gsc.totalClicks || 0} clicks`);

      // Primary CTA — page-aware
      steps.push(`Add a primary CTA above the fold:`);
      steps.push(`<a href="${ctaHref}" class="cta-button">${ctaText}</a>`);

      // Secondary CTA
      steps.push('Add a secondary CTA after the main content:');
      const h3Text = pageTitle ? `Ready to ${ctaText.toLowerCase().replace('see ', '').replace('read ', '')}?` : 'Ready to take the next step?';
      steps.push(`<div class="cta-section"><h3>${h3Text}</h3><p>Brief value proposition here.</p><a href="${ctaHref}" class="cta-button">${ctaText}</a></div>`);

      if (gsc.totalImpressions > 20) steps.push(`${gsc.totalImpressions} impressions but ${gsc.totalClicks || 0} clicks — a clear CTA helps convert visitors who find this page`);
      return steps;
    }
  };

  // Flatten all issue types into per-page cards
  const issueMap = {
    Mobile: siteIssues.noViewport,
    Canonical: siteIssues.noCanonical,
    Social: siteIssues.missingOG,
    H1: siteIssues.noH1,
    CTA: siteIssues.noCTA
  };

  // Page-specific problem descriptions instead of generic category labels
  const problemByType = {
    Mobile: (p) => `No viewport meta tag — this page is not mobile-friendly`,
    Canonical: (p) => `No canonical tag — Google may treat URL variants as duplicates`,
    Social: (p) => {
      const el = p.el || {};
      const missing = [];
      if (!el.ogTitle) missing.push('og:title');
      if (!el.ogDescription) missing.push('og:description');
      if (!el.ogImage) missing.push('og:image');
      return `Missing ${missing.join(', ')} — shared links show blank previews`;
    },
    H1: (p) => {
      const el = p.el || {};
      return el.h2Count > 0 ? `No H1 heading (has ${el.h2Count} H2s — needs a primary heading)` : `No H1 heading — page has no heading hierarchy`;
    },
    CTA: (p) => {
      const el = p.el || {};
      return `No call-to-action detected (${el.wordCount || '?'} words of content, 0 CTA elements)`;
    }
  };

  for (const issue of techIssues) {
    const pages = issueMap[issue.type] || [];
    for (const p of pages) {
      const gsc = getPageGSCData(p.url, lookups);
      pageDetails.push({
        url: p.url,
        path: p.path || p.url?.replace(/^https?:\/\/[^/]+/, '') || '/',
        problem: problemByType[issue.type]?.(p) || `${issue.type}: ${issue.desc}`,
        keywords: gsc.keywords,
        position: gsc.avgPosition,
        impressions: gsc.totalImpressions,
        clicks: gsc.totalClicks,
        whatToDo: whatToDoByType[issue.type]?.(p, gsc) || [],
        effort: 'low',
        effortTime: '5-10 min',
        projectedOutcome: `estimated +${Math.round(gsc.totalClicks * 0.2)} clicks/month`,
        confidence: '75%',
        whatDoneLooksLike: 'When finished, this page will have proper technical implementation, improving its search rankings and user experience.',
        reversibility: '✓ Easily reversible — you can remove technical fixes anytime',
        requiresConfirmation: false
      });
    }
  }

  const totalIssueCount = techIssues.reduce((s, i) => s + i.count, 0);

  return {
    id: 'insight-technical-seo',
    severity: techIssues.some(i => i.severity === 'critical') ? 'high' : 'medium',
    title: `${totalIssueCount} Basic Site Problems Preventing Good Rankings`,
    why: `Your site has ${totalIssueCount} foundational problems that hurt rankings: ${techIssues.map(i => `${i.count} ${i.desc}`).join('; ')}. These aren't advanced SEO tactics — they're basic requirements that every competitive site must have. Like showing up to a meeting without pants, these issues make you look unprofessional to Google.`,
    actions: techIssues.map(i => `${i.type}: ${i.count} ${i.desc}`),
    evidence: `${totalIssueCount} issues across ${techIssues.length} categories: ${techIssues.map(i => i.type).join(', ')}`,
    pageDetails,
    projectedOutcome: `estimated +${pageDetails.reduce((sum, p) => sum + Math.round(p.clicks * 0.2), 0)} clicks/month`,
    confidence: '75%',
    whatDoneLooksLike: 'When finished, these pages will have proper technical implementation, improving their search rankings and user experience.',
    reversibility: '✓ Easily reversible — you can remove technical fixes anytime',
    requiresConfirmation: false
  };
}

// ══════════════════════════════════════════════════════════════════════════
// Phase 17: Competitive & Intelligence Insight Builders
// ══════════════════════════════════════════════════════════════════════════

function buildIntentMismatchCompetitiveInsight(intentData) {
  const mismatches = intentData.intentMismatches || [];
  const pageDetails = mismatches.slice(0, 5).map(m => {
    const pagePath = m.page?.replace(/^https?:\/\/[^\/]+/, '') || m.page;
    const intent = (m.intent || '').toLowerCase();

    // Build intent-specific, surgical fix steps
    const whatToDo = [`"${m.query}" [${m.intent} intent] → ${pagePath}: ${m.mismatch}`];
    if (m.fix) whatToDo.push(m.fix);

    if (intent === 'transactional') {
      whatToDo.push('Searchers want to BUY. Your page needs above the fold:');
      whatToDo.push('<div class="cta-hero"><h1>Product/Service Name</h1><p>One-line value prop</p><a href="#buy" class="btn">Start Free Trial / Buy Now</a><div class="trust">✓ Money-back guarantee ✓ Used by X customers</div></div>');
      whatToDo.push('Add: pricing table, trust badges, testimonial, and a sticky CTA button');
    } else if (intent === 'commercial') {
      whatToDo.push('Searchers are COMPARING options. Your page needs:');
      whatToDo.push('1. Comparison table (Feature | You | Competitor A | Competitor B)');
      whatToDo.push('2. Pros/cons list for each option');
      whatToDo.push('3. Clear recommendation with reasoning');
      whatToDo.push('4. Review/rating schema for rich star ratings in SERP');
    } else if (intent === 'informational') {
      whatToDo.push('Searchers want ANSWERS. Your page needs:');
      whatToDo.push('1. Direct answer in the first paragraph (wins featured snippets)');
      whatToDo.push('2. Comprehensive H2 sections covering all subtopics');
      whatToDo.push('3. FAQ section with 5+ related questions');
      whatToDo.push('4. Visual aids: diagrams, screenshots, step-by-step images');
    } else if (intent === 'navigational') {
      whatToDo.push('Searchers want a SPECIFIC page. Ensure:');
      whatToDo.push('1. Your brand/product name is prominent in the title');
      whatToDo.push('2. Sitelinks schema is implemented');
      whatToDo.push('3. Page loads fast and provides immediate navigation');
    }
    whatToDo.push(`Test: search "${m.query}" incognito, click the top 3 results — note what format/content they use that you don't`);

    return {
      url: m.page,
      path: pagePath,
      problem: `"${m.query}" [${m.intent}] → ${m.mismatch}`,
      whatToDo,
      effort: 'medium',
      effortTime: '1-2 hours',
      projectedOutcome: `estimated +${Math.round((m.clicks || 0) * 0.6)} clicks/month`,
      confidence: '70%',
      whatDoneLooksLike: 'When finished, this page will match search intent expectations, converting more visitors who find it through search.',
      reversibility: '✓ Easily reversible — you can change content anytime',
      requiresConfirmation: false
    };
  });

  return {
    id: 'insight-intent-mismatches',
    severity: 'critical',
    title: `${mismatches.length} Pages Are Wasting Prime Search Positions`,
    why: `You rank well for ${mismatches.length} searches, but visitors bounce immediately because your pages don't match what they're actually looking for. Someone searching "buy X" lands on a blog post — they leave frustrated. These mismatches are your biggest traffic leak — good rankings that produce zero value.`,
    actions: mismatches.slice(0, 5).map(m => `"${m.query}": ${m.explanation}`),
    evidence: `${mismatches.length} queries where page content type doesn't match search intent`,
    pageDetails,
    projectedOutcome: `estimated +${pageDetails.reduce((sum, p) => sum + Math.round(((p.problem || '').match(/(\d+)/)?.[1] || 0) * 0.6), 0)} clicks/month`,
    confidence: '70%',
    whatDoneLooksLike: 'When finished, these pages will match search intent expectations, converting more visitors who find them through search.',
    reversibility: '✓ Easily reversible — you can change content anytime',
    requiresConfirmation: false
  };
}

function buildSERPFeatureInsight(serpData, contentInsights, lookups) {
  const features = serpData.serpFeatures || [];
  const candidates = features.filter(f =>
    f.feature?.includes('candidate') || f.feature?.includes('featured') || f.feature?.includes('people')
  );
  const existing = features.filter(f => !f.feature?.includes('candidate'));

  // Cross-reference with content audit: find pages WITH and WITHOUT schema
  const pagesWithSchema = [];
  const pagesWithoutSchema = [];
  if (contentInsights && Array.isArray(contentInsights)) {
    for (const ci of contentInsights) {
      const path = (ci.url || '').replace(/^https?:\/\/[^/]+/, '') || '/';
      if (ci.elements?.hasSchema) {
        pagesWithSchema.push({ url: ci.url, path, schemaTypes: ci.elements?.schemaTypes || [] });
      } else {
        pagesWithoutSchema.push({ url: ci.url, path, title: ci.elements?.title || path, wordCount: ci.elements?.wordCount || 0, h2Count: ci.elements?.h2Count || 0 });
      }
    }
  }

  const pageDetails = features.slice(0, 5).map(f => {
    const featureType = (f.feature || '').toLowerCase();
    const clicks = f.clicks || 0;
    const impressions = f.impressions || 0;
    const isSiteWide = f.keyword === '(site-wide)' || !f.keyword;

    // Build feature-type-specific, actionable steps
    const whatToDo = [];

    // Header: contextualize with real stats
    if (isSiteWide) {
      whatToDo.push(`${f.feature}: ${clicks} clicks from ${impressions} impressions across your site`);
    } else {
      whatToDo.push(`"${f.keyword}" — ${f.feature} opportunity${f.page ? ' on ' + (f.page?.replace(/^https?:\/\/[^\/]+/, '') || f.page) : ''}`);
    }
    if (f.opportunity) whatToDo.push(f.opportunity);

    // ── Feature-type-specific guidance ──
    if (featureType.includes('review_snippet') || featureType.includes('review')) {
      whatToDo.push('You already have review snippets working. To expand:');
      if (pagesWithoutSchema.length > 0) {
        const candidates = pagesWithoutSchema.filter(p =>
          p.path.match(/product|service|pricing|review|testimonial|case.study/i) || p.wordCount > 300
        ).slice(0, 3);
        if (candidates.length > 0) {
          whatToDo.push(`Add Review/AggregateRating schema to these pages: ${candidates.map(p => p.path).join(', ')}`);
          whatToDo.push(`<script type="application/ld+json">\n{"@context":"https://schema.org","@type":"Product","name":"${candidates[0].title}","aggregateRating":{"@type":"AggregateRating","ratingValue":"4.8","reviewCount":"12"}}\n</script>`);
        } else {
          whatToDo.push(`All ${pagesWithoutSchema.length} pages without schema: ${pagesWithoutSchema.slice(0,3).map(p => p.path).join(', ')} — add review schema where applicable`);
        }
      }
      whatToDo.push('Validate at: search.google.com/test/rich-results');

    } else if (featureType.includes('faq_rich_result') || featureType.includes('faq')) {
      whatToDo.push('FAQ rich results are working. To expand:');
      const infoPages = pagesWithoutSchema.filter(p => p.h2Count >= 2 || p.wordCount > 400).slice(0, 3);
      if (infoPages.length > 0) {
        whatToDo.push(`These pages have H2s/content that qualify for FAQ schema: ${infoPages.map(p => p.path).join(', ')}`);
        whatToDo.push('Add FAQPage schema using the existing H2 headings as questions:');
        const samplePage = infoPages[0];
        whatToDo.push(`<script type="application/ld+json">\n{"@context":"https://schema.org","@type":"FAQPage","mainEntity":[{"@type":"Question","name":"[Your H2 question]","acceptedAnswer":{"@type":"Answer","text":"[Your answer]"}}]}\n</script>`);
      }
      whatToDo.push('Each FAQ dropdown takes ~2x more vertical space in search results');

    } else if (featureType.includes('rich_result') || featureType === 'rich') {
      whatToDo.push('Rich results active. To earn more:');
      if (pagesWithoutSchema.length > 0) {
        whatToDo.push(`${pagesWithoutSchema.length} pages have NO schema yet: ${pagesWithoutSchema.slice(0, 5).map(p => p.path).join(', ')}`);
        whatToDo.push('Add the most appropriate schema type per page:');
        whatToDo.push('• Pages with H2 questions → FAQPage schema');
        whatToDo.push('• How-to/tutorial pages → HowTo schema');
        whatToDo.push('• Product/service pages → Product + AggregateRating schema');
        whatToDo.push('• Blog/article pages → Article schema');
      }
      if (pagesWithSchema.length > 0) {
        whatToDo.push(`Currently ${pagesWithSchema.length} pages have schema: ${pagesWithSchema.slice(0,3).map(p => p.path).join(', ')}`);
      }
      whatToDo.push('Validate all at: search.google.com/test/rich-results');

    } else if (featureType.includes('video')) {
      whatToDo.push('Video results appearing. To maximize:');
      whatToDo.push('1. Add VideoObject schema to every page with an embedded video');
      whatToDo.push(`<script type="application/ld+json">\n{"@context":"https://schema.org","@type":"VideoObject","name":"Video Title","description":"Brief description","thumbnailUrl":"https://example.com/thumb.jpg","uploadDate":"${new Date().toISOString().split('T')[0]}"}\n</script>`);
      whatToDo.push('2. Use eye-catching custom thumbnails (not auto-generated)');
      if (clicks === 0 && impressions > 0) {
        whatToDo.push(`${impressions} impressions but 0 clicks — your video titles/thumbnails aren't compelling enough. Rewrite video titles to include the search query and a benefit`);
      }

    } else if (featureType.includes('amp')) {
      whatToDo.push('AMP pages appearing in results:');
      if (clicks === 0 && impressions > 0) {
        whatToDo.push(`${impressions} impressions but 0 clicks from AMP — check that AMP page titles and descriptions match the canonical versions`);
        whatToDo.push('Verify AMP pages load correctly: search.google.com/test/amp');
      } else {
        whatToDo.push('Ensure all content-heavy pages have AMP versions for faster mobile loading');
      }

    } else if (featureType.includes('breadcrumb')) {
      whatToDo.push('Breadcrumbs appearing in search — this improves click-through by showing site structure');
      if (pagesWithoutSchema.length > 0) {
        whatToDo.push(`${pagesWithoutSchema.length} pages may not have breadcrumb schema: ${pagesWithoutSchema.slice(0,3).map(p => p.path).join(', ')}`);
        whatToDo.push('Add BreadcrumbList schema to ensure consistent breadcrumb display across all pages');
      }

    } else if (featureType.includes('sitelinks')) {
      whatToDo.push('Sitelinks searchbox active — this is a strong domain authority signal from Google');
      whatToDo.push('No action needed on sitelinks — focus on other SERP features for click growth');

    } else if (featureType.includes('merchant') || featureType.includes('shopping')) {
      whatToDo.push('Shopping/merchant listings appearing:');
      if (clicks === 0 && impressions > 0) {
        whatToDo.push(`${impressions} impressions but 0 clicks — optimize your product feed:`);
        whatToDo.push('1. Use high-quality product images (white background, 800x800px+)');
        whatToDo.push('2. Include price, availability, and brand in feed titles');
        whatToDo.push('3. Add gtins/MPNs for better matching');
      } else {
        whatToDo.push('Expand product feed to cover all products and product variants');
      }

    } else if (featureType.includes('featured-snippet') || featureType.includes('featured_snippet')) {
      whatToDo.push('To win the featured snippet:');
      whatToDo.push(`1. Add an H2 that IS the question: <h2>${f.keyword}</h2>`);
      whatToDo.push('2. Answer directly in the next paragraph (40-50 words, factual)');
      whatToDo.push('3. Format as a list or table if the current snippet uses that format');
      whatToDo.push(`4. Search "${f.keyword}" — note the current snippet format and mirror it`);

    } else if (featureType.includes('people') || featureType.includes('paa')) {
      whatToDo.push('To appear in People Also Ask:');
      whatToDo.push('1. Add an FAQ section with 5-7 H3 questions related to this topic');
      whatToDo.push('2. Keep each answer to 40-60 words (Google prefers concise answers)');
      whatToDo.push('3. Add FAQ schema markup so Google can parse the Q&A structure');

    } else {
      // Unknown feature type — still contextualize with real data
      whatToDo.push(`This is a ${f.feature} result type with ${impressions} impressions and ${clicks} clicks`);
      if (pagesWithoutSchema.length > 0) {
        whatToDo.push(`${pagesWithoutSchema.length} pages have no structured data — adding schema is the first step to earning more SERP features`);
      }
    }

    // Cross-reference context: how many pages have schema vs don't
    if (isSiteWide && pagesWithSchema.length + pagesWithoutSchema.length > 0) {
      const total = pagesWithSchema.length + pagesWithoutSchema.length;
      const coverage = ((pagesWithSchema.length / total) * 100).toFixed(0);
      whatToDo.push(`Schema coverage: ${pagesWithSchema.length}/${total} pages (${coverage}%) — ${pagesWithoutSchema.length} pages still need structured data`);
    }

    whatToDo.push('Monitor weekly in Google Search Console → Search Appearance report');

    return {
      url: f.page || (isSiteWide ? null : f.keyword),
      path: f.page ? (f.page.replace(/^https?:\/\/[^\/]+/, '') || f.page) : (isSiteWide ? '(site-wide)' : f.keyword),
      problem: `[${f.feature}] ${isSiteWide ? clicks + ' clicks, ' + impressions + ' impressions' : 'opportunity for "' + f.keyword + '"'}`,
      whatToDo,
      effort: 'medium',
      effortTime: '30-60 min',
      projectedOutcome: `estimated +${Math.round(clicks * 0.5)} clicks/month`,
      confidence: '65%',
      whatDoneLooksLike: 'When finished, this page will display rich features in search results that attract more clicks than plain text links.',
      reversibility: '✓ Easily reversible — you can remove schema anytime',
      requiresConfirmation: false
    };
  });

  // Build a better "why" using real numbers
  const totalSerpClicks = features.reduce((s, f) => s + (f.clicks || 0), 0);
  const totalSerpImpressions = features.reduce((s, f) => s + (f.impressions || 0), 0);

  return {
    id: 'insight-serp-features',
    severity: 'high',
    title: `${features.length} Ways Your Site Could Stand Out More in Search Results`,
    why: `Search results with rich features (star ratings, FAQ boxes, how-to guides) get way more attention because they look more helpful. ${existing.length > 0 ? `You're already getting ${existing.length} special feature${existing.length !== 1 ? 's' : ''} (${totalSerpClicks} clicks from ${totalSerpImpressions} views). ` : ''}${candidates.length > 0 ? `${candidates.length} more opportunities exist that you're missing. ` : ''}${pagesWithoutSchema.length > 0 ? `${pagesWithoutSchema.length} pages still show as plain text — competitors with rich features are stealing your clicks.` : ''}`,
    actions: features.slice(0, 5).map(f => `[${f.feature}] ${f.keyword === '(site-wide)' ? (f.clicks || 0) + ' clicks, ' + (f.impressions || 0) + ' imp' : '"' + f.keyword + '"'}: ${f.opportunity}`),
    evidence: `${features.length} SERP feature opportunities. Schema coverage: ${pagesWithSchema.length}/${pagesWithSchema.length + pagesWithoutSchema.length} pages.`,
    pageDetails,
    projectedOutcome: `estimated +${Math.round(totalSerpClicks * 0.5)} clicks/month`,
    confidence: '65%',
    whatDoneLooksLike: 'When finished, your pages will display rich features in search results that attract more clicks than plain text links.',
    reversibility: '✓ Easily reversible — you can remove schema anytime',
    requiresConfirmation: false
  };
}

function buildContentGapInsight(serpData) {
  const gaps = serpData.contentGaps || [];

  const pageDetails = gaps.slice(0, 5).map(g => {
    const whatToDo = [`Content gap: "${g.query}" — ${g.explanation || 'competitors outrank you here'}`];
    if (g.recommendation) whatToDo.push(g.recommendation);

    // Keyword-specific content creation guidance
    const kw = g.query || '';
    const kwCap = capitalizeKeyword(kw);
    whatToDo.push(`Create or expand a page specifically targeting "${kw}" with this structure:`);
    whatToDo.push(`<h1>${kwCap}: Complete Guide</h1>\n<h2>What Is ${kwCap}?</h2>\n<h2>How ${kwCap} Works</h2>\n<h2>${kwCap} Best Practices</h2>\n<h2>${kwCap} Examples</h2>\n<h2>FAQ: ${kwCap}</h2>`);
    whatToDo.push(`Aim for 1,200+ words — cover the topic more comprehensively than current top 3 results`);
    whatToDo.push(`Search "${kw}" incognito — read the top 3 results and note what sections they cover. Your page must cover all of those PLUS add unique value (original data, expert insight, templates)`);
    whatToDo.push('After publishing, add 3-5 internal links from your existing related pages to the new content');

    return {
      url: g.page || g.query,
      path: g.page ? (g.page.replace(/^https?:\/\/[^\/]+/, '') || g.page) : `(create new page for "${g.query}")`,
      problem: g.explanation || `Competitors outranking for "${g.query}"`,
      whatToDo,
      effort: 'high',
      effortTime: '2-4 hours',
      projectedOutcome: `estimated +${Math.round((g.impressions || 0) * 0.1)} clicks/month`,
      confidence: '50%',
      whatDoneLooksLike: 'When finished, this page will rank competitively for this keyword, capturing traffic that was previously going to competitors.',
      reversibility: '✓ Easily reversible — you can remove content anytime',
      requiresConfirmation: false
    };
  });

  return {
    id: 'insight-content-gaps',
    severity: 'high',
    title: `${gaps.length} Topics Where Competitors Are Getting All the Traffic`,
    why: `You have ${gaps.length} search terms where competitors dominate completely — you're either not ranking or ranking way below them. This represents daily traffic you're losing to competitors who simply created better content. Every day you delay is another day of lost customers going to them instead of you.`,
    actions: gaps.slice(0, 5).map(g => `"${g.query}": ${g.explanation}`),
    evidence: `${gaps.length} content gaps identified through competitive analysis`,
    pageDetails,
    projectedOutcome: `estimated +${pageDetails.reduce((sum, p) => sum + Math.round(((p.problem || '').match(/(\d+)/)?.[1] || 0) * 0.1), 0)} clicks/month`,
    confidence: '50%',
    whatDoneLooksLike: 'When finished, these pages will rank competitively for their target keywords, capturing traffic that was previously going to competitors.',
    reversibility: '✓ Easily reversible — you can remove content anytime',
    requiresConfirmation: false
  };
}

function buildCrossPlatformInsight(serpData) {
  const gaps = serpData.crossPlatformGaps || [];

  const pageDetails = gaps.slice(0, 5).map(g => {
    const gPos = Math.round(g.googlePosition || 0);
    const bPos = Math.round(g.bingPosition || 0);
    const whatToDo = [];

    if (g.gap === 'bing-better') {
      whatToDo.push(`"${g.query}" ranks #${bPos} on Bing but #${gPos} on Google — ${gPos - bPos} position gap`);
      whatToDo.push('Google likely wants DIFFERENT signals than Bing for this keyword:');
      whatToDo.push('1. Google prioritizes E-E-A-T — add author bio, credentials, and "About" links');
      whatToDo.push('2. Google rewards comprehensive content — expand to cover all subtopics');
      whatToDo.push('3. Check Google Search Console for any crawl or indexing issues on this page');
      whatToDo.push('4. Get 2-3 quality backlinks from relevant sites (Google weighs links more than Bing)');
    } else if (g.gap === 'google-better') {
      whatToDo.push(`"${g.query}" ranks #${gPos} on Google but #${bPos} on Bing — ${bPos - gPos} position gap`);
      whatToDo.push('Bing optimization opportunities:');
      whatToDo.push('1. Submit this page in Bing Webmaster Tools and request crawl');
      whatToDo.push('2. Add social sharing buttons — Bing weighs social signals heavily');
      whatToDo.push('3. Add multimedia (images, videos) — Bing favors rich media content');
      whatToDo.push('4. Use exact keyword in title and H1 — Bing Prefers exact match more than Google');
    } else {
      whatToDo.push(`"${g.query}" ranks on Bing (#${bPos}) but not tracked in Google`);
      whatToDo.push('1. Submit the URL to Google Search Console → URL Inspection → Request Indexing');
      whatToDo.push('2. Add the URL to your XML sitemap');
      whatToDo.push('3. Ensure internal links point to this page from indexed pages');
    }

    return {
      url: g.page || g.query,
      path: g.page ? (g.page.replace(/^https?:\/\/[^\/]+/, '') || g.page) : g.query,
      problem: g.explanation,
      whatToDo,
      effort: 'medium',
      effortTime: '1-2 hours',
      projectedOutcome: `estimated +${Math.round((g.impressions || 0) * 0.05)} clicks/month`,
      confidence: '55%',
      whatDoneLooksLike: 'When finished, this page will rank consistently across search engines, capturing additional traffic from Bing users.',
      reversibility: '✓ Easily reversible — you can remove optimizations anytime',
      requiresConfirmation: false
    };
  });

  return {
    id: 'insight-cross-platform-gaps',
    severity: 'medium',
    title: `${gaps.length} Keywords Where You Rank Better on One Search Engine Than Another`,
    why: `${gaps.length} search terms show big ranking differences between Google and Bing. This reveals your strengths and weaknesses across search engines. Bing sends 6-12% of global search traffic — you're leaving money on the table by only optimizing for Google. Think of it as having a great product but only selling it in one store.`,
    actions: gaps.slice(0, 5).map(g => g.explanation),
    evidence: `${gaps.length} keywords with 10+ position difference between Google and Bing`,
    pageDetails,
    projectedOutcome: `estimated +${pageDetails.reduce((sum, p) => sum + Math.round((p.impressions || 0) * 0.05), 0)} clicks/month`,
    confidence: '55%',
    whatDoneLooksLike: 'When finished, these pages will rank consistently across search engines, capturing additional traffic from Bing users.',
    reversibility: '✓ Easily reversible — you can remove optimizations anytime',
    requiresConfirmation: false
  };
}

function buildIndexingInsight(indexingData) {
  const notIndexed = indexingData.summary?.notIndexed || 0;
  const issues = indexingData.issues || [];
  const changes = indexingData.changes || [];

  const pageDetails = issues.slice(0, 5).map(i => {
    const reason = (i.reason || i.status || 'unknown').toLowerCase();
    const pagePath = i.url?.replace(/^https?:\/\/[^\/]+/, '') || i.url;

    // Reason-specific fix steps
    const whatToDo = [`${pagePath} is NOT indexed by Google — it gets zero search traffic`];

    if (reason.includes('noindex') || reason.includes('tag')) {
      whatToDo.push('A noindex meta tag or X-Robots-Tag header is blocking this page. Remove:');
      whatToDo.push('<meta name="robots" content="noindex"> ← delete this line');
      whatToDo.push('Also check HTTP response headers for X-Robots-Tag: noindex');
    } else if (reason.includes('robot') || reason.includes('blocked') || reason.includes('disallow')) {
      whatToDo.push('This page is blocked by robots.txt. Open your robots.txt and look for:');
      whatToDo.push(`Disallow: ${pagePath}  ← remove or comment out this line`);
      whatToDo.push('After fixing, test at: search.google.com/search-console/robots-testing-tool');
    } else if (reason.includes('redirect') || reason.includes('3xx')) {
      whatToDo.push('This URL redirects and Google only indexes the destination. Either:');
      whatToDo.push('1. Update your internal links to point to the final URL directly');
      whatToDo.push('2. Or remove the redirect if this page should be accessible at this URL');
    } else if (reason.includes('404') || reason.includes('not found') || reason.includes('soft')) {
      whatToDo.push('This page returns a 404 error. Fix by:');
      whatToDo.push('1. Restore the page if it was deleted accidentally');
      whatToDo.push('2. Or add a 301 redirect to the most relevant existing page');
      whatToDo.push('3. Remove any internal links pointing to this broken URL');
    } else if (reason.includes('duplicate') || reason.includes('canonical')) {
      whatToDo.push('Google considers this a duplicate of another page. Fix by:');
      whatToDo.push(`1. Add a canonical tag: <link rel="canonical" href="${i.url}">`);
      whatToDo.push('2. Or consolidate the duplicate content into one authoritative page');
    } else if (reason.includes('crawl') || reason.includes('discovered')) {
      whatToDo.push('Google has discovered but not yet crawled this page. Speed up crawling by:');
      whatToDo.push('1. Add internal links from your homepage or high-traffic pages');
      whatToDo.push('2. Submit the URL via Google Search Console URL Inspection tool');
      whatToDo.push('3. Add the URL to your XML sitemap');
    } else {
      whatToDo.push(`Reason: "${i.reason || i.status}" — check Google Search Console URL Inspection for details`);
      whatToDo.push('Common fixes: remove noindex tags, unblock in robots.txt, fix broken pages, add canonical tags');
    }

    whatToDo.push('After fixing, request re-indexing via Google Search Console → URL Inspection → "Request Indexing"');

    return {
      url: i.url,
      path: pagePath,
      problem: `Not indexed: ${i.reason || i.status}`,
      whatToDo,
      effort: reason.includes('noindex') || reason.includes('robot') ? 'low' : 'medium',
      effortTime: reason.includes('noindex') || reason.includes('robot') ? '5 min fix + 1-7 days re-crawl' : '15-30 min fix + 1-7 days re-crawl',
      projectedOutcome: `estimated +${Math.round((i.impressions || 0) * 0.1)} clicks/month`,
      confidence: '60%',
      whatDoneLooksLike: 'When finished, this page will appear in Google search results and start receiving organic traffic.',
      reversibility: '⚠️ Partially reversible — some fixes like removing redirects may be harder to undo',
      requiresConfirmation: false
    };
  });

  return {
    id: 'insight-indexing-issues',
    severity: 'critical',
    title: `🚨 ${notIndexed} Pages Are Completely Invisible to Search Engines`,
    why: `${notIndexed} of your pages are NOT in Google's index — they get absolutely zero search traffic no matter how amazing the content is. This is like having a fantastic store but forgetting to put it in the phone book. All your other SEO efforts are wasted on these pages.`,
    actions: issues.slice(0, 5).map(i => `${i.url}: ${i.reason || i.status}`),
    evidence: `${notIndexed} pages not indexed out of ${indexingData.inspected || 0} inspected`,
    pageDetails,
    projectedOutcome: `estimated +${pageDetails.reduce((sum, p) => sum + Math.round(((p.problem || '').match(/(\d+)/)?.[1] || 0) * 0.1), 0)} clicks/month`,
    confidence: '60%',
    whatDoneLooksLike: 'When finished, these pages will appear in Google search results and start receiving organic traffic.',
    reversibility: '⚠️ Partially reversible — some fixes like removing redirects may be harder to undo',
    requiresConfirmation: false
  };
}

function buildAnomalyInsight(anomalyData) {
  const anomalies = anomalyData.anomalies || [];
  const critical = anomalies.filter(a => a.severity === 'critical');
  const warnings = anomalies.filter(a => a.severity === 'warning');

  const pageDetails = anomalies.slice(0, 5).map(a => {
    const metric = (a.metric || a.type || '').toLowerCase();
    const whatToDo = [];
    const change = a.currentValue !== undefined ? `Changed from ${a.previousValue} to ${a.currentValue}${a.changePercent ? ` (${a.changePercent > 0 ? '+' : ''}${a.changePercent}%)` : ''}` : null;

    whatToDo.push(`${a.severity?.toUpperCase()} anomaly: ${a.message || a.description}`);
    if (change) whatToDo.push(change);

    // Metric-specific investigation steps
    if (metric.includes('impression') || metric.includes('visibility')) {
      const direction = (a.changePercent || 0) < 0 ? 'dropped' : 'spiked';
      whatToDo.push(`Impressions ${direction} — this could mean:`);
      if (direction === 'dropped') {
        whatToDo.push('1. Check Google Search Console → Security & Manual Actions for penalties');
        whatToDo.push('2. Verify robots.txt hasn\'t accidentally blocked pages');
        whatToDo.push('3. Check if a recent deployment changed URLs or broke pages');
        whatToDo.push('4. Search "Google algorithm update" + today\'s date — could be a broad update');
      } else {
        whatToDo.push('1. Good sign — new keywords likely appearing. Check GSC for new query data');
        whatToDo.push('2. Create content to capitalize on this increased visibility');
      }
    } else if (metric.includes('click') || metric.includes('ctr')) {
      whatToDo.push('Click/CTR change detected:');
      whatToDo.push('1. Check if page titles or descriptions were recently changed');
      whatToDo.push('2. Review whether competitors have added rich snippets that push you down visually');
      whatToDo.push('3. Check if your structured data is still valid (search.google.com/test/rich-results)');
    } else if (metric.includes('position') || metric.includes('rank')) {
      whatToDo.push('Position change detected:');
      whatToDo.push('1. Identify which specific pages/keywords shifted (check GSC Performance report)');
      whatToDo.push('2. Review content freshness — has the content become outdated?');
      whatToDo.push('3. Check if competitors published new content in this space');
    } else {
      whatToDo.push('Investigation steps:');
      whatToDo.push('1. Check Google Search Console for manual actions or security issues');
      whatToDo.push('2. Review recent site changes (content edits, deployments, URL changes)');
      whatToDo.push('3. Compare with industry-wide trends — is this you-specific or a broad change?');
    }

    return {
      url: a.metric || a.type,
      path: a.metric || a.type,
      problem: a.message || a.description || `${a.type || 'Unknown'} anomaly detected`,
      whatToDo,
      effort: a.severity === 'critical' ? 'high' : 'medium',
      effortTime: a.severity === 'critical' ? '1-2 hours investigation' : '30-60 min investigation',
      projectedOutcome: `estimated +${Math.round((a.currentValue || 0) * 0.1)} clicks/month`,
      confidence: '40%',
      whatDoneLooksLike: 'When finished, this anomaly will be resolved and your search performance will stabilize.',
      reversibility: '✓ Easily reversible — investigation changes are typically reversible',
      requiresConfirmation: false
    };
  });

  return {
    id: 'insight-anomaly-alerts',
    severity: critical.length > 0 ? 'critical' : 'high',
    title: `⚡ ${anomalies.length} Sudden Changes in Your Search Performance`,
    why: `Your search metrics changed dramatically — ${critical.length} critical issues and ${warnings.length} warnings detected. This could mean Google updated their algorithm, a competitor made a big move, or something broke on your site. Like noticing your store's lights went out, these anomalies demand immediate attention before you lose more ground.`,
    actions: anomalies.slice(0, 5).map(a => `[${a.severity}] ${a.metric || a.type}: ${a.message || a.description}`),
    evidence: `${anomalies.length} anomalies: ${critical.length} critical, ${warnings.length} warning`,
    pageDetails,
    projectedOutcome: `estimated +${pageDetails.reduce((sum, p) => sum + Math.round(((p.problem || '').match(/(\d+)/)?.[1] || 0) * 0.1), 0)} clicks/month`,
    confidence: '40%',
    whatDoneLooksLike: 'When finished, these anomalies will be resolved and your search performance will stabilize.',
    reversibility: '✓ Easily reversible — investigation changes are typically reversible',
    requiresConfirmation: false
  };
}
