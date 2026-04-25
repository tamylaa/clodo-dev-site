/**
 * Insight Engine — Computes data-driven insights directly from analytics data.
 * These are always available when data exists — no AI dependency.
 *
 * Extracts page-specific, actionable SEO insights by cross-referencing
 * GSC query data, content audit data, and keyword opportunity maps.
 */

import {
  estimateClicksFromPosition,
  capitalizeKeyword,
  buildLookupMaps,
  getPageGSCData,
} from './insight-helpers.mjs';
import {
  buildSchemaOpportunityInsight,
  buildImageSEOInsight,
  buildContentDepthInsight,
  buildInternalLinkingInsight,
  buildTechnicalSEOInsight,
} from './insight-site-wide.mjs';
import {
  buildIntentMismatchCompetitiveInsight,
  buildSERPFeatureInsight,
  buildContentGapInsight,
  buildCrossPlatformInsight,
  buildIndexingInsight,
  buildAnomalyInsight,
} from './insight-competitive.mjs';
import {
  CTR_BENCHMARKS,
  REVERSIBILITY,
  computeConfidence,
  computePageEffort,
  computeInsightEffort,
  buildDoneDescription,
} from '../../config/insight-constants.mjs';

/** Average CTR benchmark by position (industry data — uses centralised CTR_BENCHMARKS) */
function estimateCTRBenchmark(position) {
  const pos = Math.round(position);
  return CTR_BENCHMARKS[pos] || (pos <= 10 ? 0.02 : 0.003);
}

// ── Executive Summary Verdict Builder ─────────────────────────────────────

function buildVerdict(
  totalImpressions,
  totalClicks,
  avgCTR,
  avgPosition,
  page1NoClicks,
  potentialClicks,
  kpis
) {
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
    const positionTrend = kpis.find((k) => k.label === 'Avg Position');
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
        detail: `<strong>${totalImpressions}</strong> impressions → <strong>0</strong> clicks. Your search snippets (titles + descriptions) aren't persuading users to click.`,
      });
    } else {
      findings.push({
        icon: '🎯',
        title: `${avgCTR.toFixed(1)}% Click-Through Rate`,
        detail: `${totalClicks} clicks from ${totalImpressions} impressions. ${avgCTR < 2 ? 'Below average — room for improvement.' : 'Decent, but look for optimization opportunities.'}`,
      });
    }
  }

  // Finding: Page-1 presence
  if (page1NoClicks.length > 0) {
    const topQueries = page1NoClicks
      .sort((a, b) => b.x - a.x)
      .slice(0, 3)
      .map((p) => `"${p.query}"`)
      .join(', ');
    findings.push({
      icon: '🔑',
      title: `${page1NoClicks.length} Page-1 Keywords`,
      detail: `Keywords ranking in positions 1-10 with no clicks. Top: ${topQueries}. <strong>Fix titles/descriptions for these first.</strong>`,
    });
  }

  // Finding: Pages needing attention
  const criticalPages = pages.filter((p) => p.health?.level === 'critical');
  const warningPages = pages.filter((p) => p.health?.level === 'warning');
  if (criticalPages.length > 0 || warningPages.length > 0) {
    findings.push({
      icon: '📄',
      title: `${criticalPages.length} Critical Pages`,
      detail: `${criticalPages.length} pages in critical state, ${warningPages.length} need attention. Focus on pages with the most impressions first.`,
    });
  }

  // Finding: Geographic concentration
  const geoRows = geoData?.rows || [];
  if (geoRows.length > 0) {
    const topCountry = geoRows[0];
    const topPct =
      totalImpressions > 0 ? ((topCountry.impressions / totalImpressions) * 100).toFixed(0) : 0;
    findings.push({
      icon: '🌍',
      title: `${geoRows.length} Countries Reached`,
      detail: `${topPct}% of impressions from ${topCountry.country?.toUpperCase()}. ${topCountry.clicks === 0 ? '<strong>Zero clicks from any country</strong> — this is a global snippet problem, not geo-specific.' : ''}`,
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
  // 'headline' scope = only title/description/schema/H1 (CTR-relevant steps)
  // 'full' scope (default) = everything
  const scope = options.scope || 'full';
  const isHeadline = scope === 'headline';

  // ── Title ── (always relevant)
  const titleAction = actions.find((a) => a.type === 'rewrite_title');
  if (titleAction) {
    steps.push(`Rewrite the <title> tag: ${titleAction.before} → ${titleAction.after}`);
  } else if (!el.title) {
    steps.push(`Add a <title> tag targeting ${kwText} (aim for 50-60 characters)`);
  } else if (isHeadline) {
    // Title exists but CTR is zero — still needs a rewrite
    const titleLen = el.title?.length || 0;
    if (topKeyword?.query && !el.title.toLowerCase().includes(topKeyword.query.toLowerCase())) {
      steps.push(
        `Rewrite the <title> to include ${kwText} — searchers don't see their query reflected in your listing (current: "${el.title.substring(0, 50)}${titleLen > 50 ? '...' : ''}")`
      );
    } else if (titleLen > 60) {
      steps.push(
        `Shorten your <title> from ${titleLen} to ~55 chars — Google truncates it, hiding key info (current: "${el.title.substring(0, 50)}...")`
      );
    } else {
      steps.push(
        `Rewrite the <title> to be more compelling — it ranks on page 1 but gets zero clicks. Try front-loading ${kwText} with a benefit (current: "${el.title.substring(0, 50)}${titleLen > 50 ? '...' : ''}")`
      );
    }
  }

  // ── Meta Description ── (always relevant)
  const descAction = actions.find(
    (a) => a.type === 'add_meta_description' || a.type === 'improve_meta_description'
  );
  if (descAction) {
    steps.push(
      descAction.type === 'add_meta_description'
        ? `Add a meta description (150-160 chars) mentioning ${kwText} with a clear value proposition and call-to-action`
        : `Improve meta description: ${descAction.before?.substring(0, 50)}... → make it more compelling with a CTA`
    );
  } else if (!el.metaDescription) {
    steps.push(
      `Add a meta description (150-160 chars) mentioning ${kwText} — Google is auto-generating your snippet`
    );
  } else if (isHeadline) {
    steps.push(
      `Rewrite the meta description to be more compelling — add a specific benefit and end with a CTA like "Learn how →" or "See examples" (current: "${el.metaDescription.substring(0, 60)}...")`
    );
  }

  // ── Schema / Rich Snippets ── (affects CTR via rich results)
  const schemaAction = actions.find(
    (a) => a.type === 'add_schema' || a.type === 'add_rich_snippet_schema'
  );
  if (schemaAction) {
    steps.push(`Add structured data: ${schemaAction.after}`);
  } else if (!el.hasSchema) {
    steps.push(
      'Add JSON-LD schema markup (FAQ, Article, or HowTo) to earn rich snippets in search results'
    );
  }

  // ── H1 ── (affects CTR indirectly via Google's title generation)
  const h1Action = actions.find((a) => a.type === 'optimize_h1' || a.type === 'add_h1');
  if (h1Action) {
    steps.push(
      h1Action.type === 'add_h1'
        ? `Add an H1 heading: ${h1Action.after}`
        : `Optimize H1: ${h1Action.before} → ${h1Action.after}`
    );
  }

  // ── Steps below only apply in 'full' scope ──
  if (!isHeadline) {
    // ── Heading Structure ──
    const headingAction = actions.find((a) => a.type === 'add_heading_structure');
    if (headingAction) {
      steps.push(
        'Add 3-5 H2 subheadings to break up content into scannable sections (also helps win featured snippets)'
      );
    }

    // ── Content Depth ──
    const thinAction = actions.find((a) => a.type === 'expand_thin_content');
    if (thinAction) {
      steps.push(
        `Expand thin content (${el.wordCount || 'few'} words) — add FAQs, examples, case studies, or data to reach 800+ words`
      );
    }

    // ── Images ──
    const imgAltAction = actions.find((a) => a.type === 'fix_image_alt_text');
    const addImgAction = actions.find((a) => a.type === 'add_images');
    if (imgAltAction) {
      steps.push(
        `Fix ${el.imagesWithoutAlt} images missing alt text — describe each image and include ${kwText} where natural`
      );
    }
    if (addImgAction) {
      steps.push(
        'Add 2-4 relevant images (screenshots, diagrams, or infographics) with descriptive alt text'
      );
    }

    // ── Internal Linking ──
    const linkAction = actions.find((a) => a.type === 'improve_internal_linking');
    if (linkAction) {
      steps.push(
        `Add more internal links (currently ${el.internalLinks || 0}) — link to 5-10 related pages on your site`
      );
    }

    // ── Open Graph / Social ──
    const ogAction = actions.find((a) => a.type === 'add_open_graph');
    if (ogAction) {
      steps.push(
        `Add Open Graph meta tags (${ogAction.before}) for rich social sharing previews on Facebook, LinkedIn, Twitter`
      );
    }

    // ── CTA ──
    const ctaAction = actions.find((a) => a.type === 'add_call_to_action');
    if (ctaAction) {
      steps.push('Add a clear call-to-action above the fold and at the end of content');
    }

    // ── Canonical ──
    const canonicalAction = actions.find((a) => a.type === 'add_canonical');
    if (canonicalAction) {
      steps.push('Add a canonical tag to prevent duplicate content issues');
    }

    // ── External Links ──
    const extLinkAction = actions.find((a) => a.type === 'add_external_links');
    if (extLinkAction) {
      steps.push('Add 2-3 outbound links to authoritative sources (builds topical trust)');
    }

    // ── Viewport / Mobile ──
    const viewportAction = actions.find((a) => a.type === 'add_viewport');
    if (viewportAction) {
      steps.push('CRITICAL: Add viewport meta tag — your page is not mobile-friendly');
    }
  }

  // If content audit wasn't run, add specific suggestions (scoped)
  if (steps.length === 0) {
    steps.push(
      `Open ${pagePath} and click "🔍 Scan My Pages" to get page-specific recommendations`
    );
    steps.push(
      `Meanwhile — rewrite the <title> tag to naturally include ${kwText} (50-60 chars, front-load the keyword)`
    );
    steps.push(
      `Write a meta description (150-160 chars): start with what the page offers, include ${kwText}, end with a CTA`
    );
    steps.push('Add FAQ or HowTo JSON-LD schema to the <head> for rich-snippet eligibility');
    if (!isHeadline) {
      steps.push(
        'Audit all images — each needs descriptive alt text that includes relevant keywords'
      );
      steps.push(
        'Add 5+ internal links from your other pages pointing to this page with keyword-rich anchor text'
      );
    }
  }

  return steps;
}

/**
 * Collect all unique action types across all pages from content audit.
 * Used to build site-wide insight categories.
 */
function collectSiteWideIssues(contentInsights) {
  const issues = {
    noSchema: [],
    noImages: [],
    missingAltText: [],
    thinContent: [],
    lowInternalLinks: [],
    missingOG: [],
    noCTA: [],
    noCanonical: [],
    noViewport: [],
    noH1: [],
    noHeadingStructure: [],
    noExternalLinks: [],
  };

  if (!contentInsights || !Array.isArray(contentInsights)) {
    return issues;
  }

  for (const ci of contentInsights) {
    const actions = ci.specificActions || [];
    const el = ci.elements || {};
    const url = ci.url || '';
    const path = url.replace(/^https?:\/\/[^/]+/, '') || '/';

    if (
      actions.find((a) => a.type === 'add_schema' || a.type === 'add_rich_snippet_schema') ||
      !el.hasSchema
    ) {
      issues.noSchema.push({ url, path, el, actions });
    }
    if (actions.find((a) => a.type === 'add_images') || el.totalImages === 0) {
      issues.noImages.push({ url, path, el });
    }
    if (actions.find((a) => a.type === 'fix_image_alt_text') || el.imagesWithoutAlt > 0) {
      issues.missingAltText.push({ url, path, el, count: el.imagesWithoutAlt || 0 });
    }
    if (
      actions.find((a) => a.type === 'expand_thin_content') ||
      (el.wordCount > 0 && el.wordCount < 300)
    ) {
      issues.thinContent.push({ url, path, el, words: el.wordCount || 0 });
    }
    if (actions.find((a) => a.type === 'improve_internal_linking') || el.internalLinks < 3) {
      issues.lowInternalLinks.push({ url, path, el, links: el.internalLinks || 0 });
    }
    if (actions.find((a) => a.type === 'add_open_graph')) {
      issues.missingOG.push({ url, path, el });
    }
    if (actions.find((a) => a.type === 'add_call_to_action')) {
      issues.noCTA.push({ url, path, el });
    }
    if (actions.find((a) => a.type === 'add_canonical') || !el.canonical) {
      issues.noCanonical.push({ url, path, el });
    }
    if (actions.find((a) => a.type === 'add_viewport') || !el.hasViewport) {
      issues.noViewport.push({ url, path, el });
    }
    if (el.h1Count === 0) {
      issues.noH1.push({ url, path, el });
    }
    if (
      actions.find((a) => a.type === 'add_heading_structure') ||
      (el.h2Count === 0 && el.wordCount > 200)
    ) {
      issues.noHeadingStructure.push({ url, path, el });
    }
    if (
      actions.find((a) => a.type === 'add_external_links') ||
      (el.externalLinks === 0 && el.wordCount > 300)
    ) {
      issues.noExternalLinks.push({ url, path, el });
    }
  }

  return issues;
}

// ── Individual Insight Builders ───────────────────────────────────────────

function buildCTRCrisisInsight(totalImpressions, consolidatedData, lookups) {
  const { qpMap, getPageContent } = lookups;

  const zeroClickPages = (consolidatedData?.gsc?.pages || [])
    .filter((p) => p.impressions > 0 && (p.clicks || 0) === 0)
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 5);

  const pageDetails = zeroClickPages.map((p) => {
    const content = getPageContent(p.page);
    const pageQueries = qpMap
      .filter((qp) => qp.page === p.page)
      .sort((a, b) => b.impressions - a.impressions)
      .slice(0, 3);
    const topKeyword = pageQueries[0];
    const projectedClicks = estimateClicksFromPosition(p.position || 20, p.impressions);
    const pagePath = p.page.replace(/^https?:\/\/[^/]+/, '') || '/';

    const allActions = content?.specificActions || [];
    const titleAction = allActions.find((a) => a.type === 'rewrite_title');
    const descAction = allActions.find(
      (a) => a.type === 'add_meta_description' || a.type === 'improve_meta_description'
    );
    const schemaAction = allActions.find(
      (a) => a.type === 'add_schema' || a.type === 'add_rich_snippet_schema'
    );
    const imgAction = allActions.find(
      (a) => a.type === 'fix_image_alt_text' || a.type === 'add_images'
    );

    // Count how many issue categories this page has
    const issueCount = allActions.length;
    const issueTypes = [
      ...new Set(
        allActions.map((a) => {
          if (a.type.includes('title') || a.type.includes('h1')) {
            return 'title/headings';
          }
          if (a.type.includes('description')) {
            return 'meta description';
          }
          if (a.type.includes('schema') || a.type.includes('rich_snippet')) {
            return 'structured data';
          }
          if (a.type.includes('image') || a.type.includes('alt')) {
            return 'images';
          }
          if (a.type.includes('link')) {
            return 'linking';
          }
          if (a.type.includes('content') || a.type.includes('thin')) {
            return 'content depth';
          }
          if (a.type.includes('og') || a.type.includes('open_graph')) {
            return 'social tags';
          }
          return a.type.replace(/_/g, ' ');
        })
      ),
    ];

    // CTR benchmark & problem diagnosis
    const pagePosition = p.position || 20;
    const expectedCTR = estimateCTRBenchmark(pagePosition);
    const expectedClicks = Math.round(p.impressions * expectedCTR);
    const currentTitle = content?.elements?.title || null;
    const currentDesc = content?.elements?.metaDescription || null;

    const problemParts = [];
    problemParts.push(
      `This page has ${p.impressions.toLocaleString()} impressions at position ${pagePosition.toFixed(1)} but zero clicks.`
    );
    problemParts.push(
      `At position ${Math.round(pagePosition)}, average CTR is ${(expectedCTR * 100).toFixed(1)}% — you should be getting ~${expectedClicks} clicks/month.`
    );
    if (issueTypes.length > 0) {
      problemParts.push(`Content audit found ${issueCount} issues: ${issueTypes.join(', ')}.`);
    }
    if (
      currentTitle &&
      topKeyword?.query &&
      !currentTitle.toLowerCase().includes(topKeyword.query.toLowerCase())
    ) {
      problemParts.push(`Title doesn't contain your top keyword "${topKeyword.query}".`);
    }
    if (!currentDesc) {
      problemParts.push('No meta description — Google auto-generates your snippet.');
    }
    const problem = problemParts.join(' ');

    return {
      url: p.page,
      path: pagePath,
      position: pagePosition,
      impressions: p.impressions,
      clicks: 0,
      ctr: 0,
      ctrBenchmark: expectedCTR,
      ctrGap: expectedCTR,
      problem,
      topKeyword: topKeyword?.query || null,
      keywords: pageQueries.map((q) => ({
        query: q.query,
        position: q.position,
        impressions: q.impressions,
      })),
      currentTitle: content?.elements?.title || null,
      suggestedTitle: titleAction?.after || null,
      titleProblem: titleAction?.why || (content?.elements?.title ? null : 'No title tag found'),
      currentDescription: content?.elements?.metaDescription || null,
      suggestedDescription: descAction?.after || null,
      descProblem:
        descAction?.why ||
        (content?.elements?.metaDescription
          ? null
          : 'No meta description — Google auto-generates snippet'),
      issueCount,
      issueTypes,
      schemaAction,
      imgAction,
      whatToDo: buildPageWhatToDo(pagePath, topKeyword, content, { scope: 'headline' }),
      projectedClicks,
      ...(() => {
        const actionTypes = allActions.map((a) => a.type);
        const pe = computePageEffort({
          issueTypes: actionTypes,
          issueCount,
          missingAltCount: content?.elements?.imagesWithoutAlt || 0,
        });
        const pc = computeConfidence({
          impressions: p.impressions,
          pageCount: 1,
          scannedPages: content ? 1 : 0,
          keywordCount: pageQueries.length,
          hasContentAudit: Boolean(content),
          category: 'ctr-crisis',
        });
        return {
          effort: pe.minutes > 30 ? 'medium' : 'low',
          effortTime: pe.label,
          confidence: pc.percent,
          confidenceScore: pc.score,
          confidenceLabel: pc.label,
        };
      })(),
      projectedOutcome: `estimated +${projectedClicks} clicks/month from this page`,
      whatDoneLooksLike: buildDoneDescription({
        path: pagePath,
        topKeyword: topKeyword?.query,
        projectedClicks,
        currentPosition: pagePosition,
        category: 'ctr-crisis',
      }),
      reversibility: REVERSIBILITY.snippet,
      requiresConfirmation: false,
    };
  });

  // Summarize all issue types across pages
  const allIssueTypes = [...new Set(pageDetails.flatMap((p) => p.issueTypes))];
  const issueTypeSummary =
    allIssueTypes.length > 0 ? ` Issues found across pages: ${allIssueTypes.join(', ')}.` : '';

  const insightConfidence = computeConfidence({
    impressions: totalImpressions,
    pageCount: pageDetails.length,
    scannedPages: pageDetails.filter((p) => p.issueCount > 0).length,
    keywordCount: pageDetails.reduce((s, p) => s + p.keywords.length, 0),
    hasContentAudit: pageDetails.some((p) => p.issueCount > 0),
    category: 'ctr-crisis',
  });
  const pageEfforts = pageDetails.map((p) => ({ minutes: parseInt(p.effortTime) || 15 }));
  const insightEffort = computeInsightEffort(pageEfforts);

  return {
    id: 'insight-ctr-crisis',
    severity: 'critical',
    title: 'You appear in search but no one clicks — fix what they see first',
    why: `Google shows your pages ${totalImpressions.toLocaleString()} times but nobody clicks. People see your titles and descriptions but aren't compelled to visit — this costs you thousands of potential customers every month.${issueTypeSummary} These are your highest-traffic pages that need immediate attention.`,
    actions:
      pageDetails.length > 0
        ? pageDetails.map(
            (p) =>
              `${p.path}: ${p.impressions} impressions, 0 clicks — ${p.issueTypes.length} issue areas: ${p.issueTypes.join(', ')}`
          )
        : [
            'Audit every page title — make them specific, benefit-oriented, and include your target keyword naturally',
            'Write unique meta descriptions (150-160 chars) for every page with a clear value proposition',
            'Add structured data (FAQ, HowTo, Article schema) to earn rich snippets',
            'Fix missing image alt text and add descriptive visuals',
            'Improve internal linking — each page should link to 5+ related pages',
            'Add Open Graph meta tags for better social sharing previews',
            'Study the top-ranking competitors for your keywords — what do their snippets look like?',
          ],
    evidence: `${totalImpressions.toLocaleString()} impressions, 0 clicks, 0.0% CTR across all pages and all countries`,
    projectedOutcome: `estimated +${Math.round(totalImpressions * 0.05)} clicks/month`,
    confidence: insightConfidence.percent,
    confidenceScore: insightConfidence.score,
    confidenceLabel: insightConfidence.label,
    effortTime: insightEffort.label,
    whatDoneLooksLike: `Your search snippets will be more compelling and click-worthy across ${pageDetails.length} pages, targeting ~${Math.round(totalImpressions * 0.05)} additional clicks/month. Verify in GSC after 7–14 days.`,
    reversibility: REVERSIBILITY.snippet,
    requiresConfirmation: false,
    pageDetails,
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

  const pageDetails = sortedGroups.map((group) => {
    const content = getPageContent(group.page);
    const pagePath =
      group.page !== 'unknown'
        ? group.page.replace(/^https?:\/\/[^/]+/, '') || '/'
        : 'unknown page';
    const kwsSorted = group.kws.sort((a, b) => b.impressions - a.impressions);
    const topKw = kwsSorted[0];
    const projectedClicks = kwsSorted.reduce(
      (sum, k) => sum + estimateClicksFromPosition(k.position, k.impressions),
      0
    );

    const titleAction = content?.specificActions?.find((a) => a.type === 'rewrite_title');
    const descAction = content?.specificActions?.find(
      (a) => a.type === 'add_meta_description' || a.type === 'improve_meta_description'
    );

    const currentTitle = content?.elements?.title || null;
    const currentDesc = content?.elements?.metaDescription || null;

    // Fallback: keyword-based title/description suggestions when no content audit
    let suggestedTitle = titleAction?.after || null;
    let suggestedDescription = descAction?.after || null;
    if (!suggestedTitle && !currentTitle && topKw) {
      const slug =
        pagePath === '/'
          ? 'Home'
          : pagePath.split('/').filter(Boolean).pop()?.replace(/-/g, ' ') || '';
      suggestedTitle =
        capitalizeKeyword(topKw.query) +
        (slug ? ' — ' + capitalizeKeyword(slug) : '') +
        ' Guide ' +
        new Date().getFullYear();
    }
    if (!suggestedDescription && !currentDesc && topKw) {
      const kwCap = capitalizeKeyword(topKw.query);
      suggestedDescription = `Learn everything about ${topKw.query}. Step-by-step guide with practical examples and proven strategies. Updated ${new Date().getFullYear()}.`;
    }

    // ── CTR benchmark & problem diagnosis ──
    const expectedCTR = estimateCTRBenchmark(group.bestPos);
    const actualCTR = 0; // zero clicks by definition for this insight
    const ctrGap = expectedCTR - actualCTR;

    // Build a specific problem diagnosis for this page
    const problemParts = [];
    const posLabel = group.bestPos <= 3 ? 'top 3' : group.bestPos <= 5 ? 'top 5' : 'page 1';
    problemParts.push(
      `This page ranks in the ${posLabel} (position ${group.bestPos.toFixed(1)}) for ${kwsSorted.length} keyword${kwsSorted.length !== 1 ? 's' : ''} with ${group.totalImp} impressions — but gets zero clicks.`
    );
    problemParts.push(
      `At position ${Math.round(group.bestPos)}, the average click-through rate is ${(expectedCTR * 100).toFixed(1)}% — you should be getting ~${Math.round(group.totalImp * expectedCTR)} clicks/month.`
    );
    if (!currentTitle) {
      problemParts.push(
        'We haven\'t scanned this page yet — the title may be missing or generic. Click "🔍 Scan My Pages" above to see your actual title.'
      );
    } else {
      const titleLen = currentTitle.length;
      if (titleLen < 30) {
        problemParts.push(
          `Your title is only ${titleLen} chars — too short to be descriptive. Expand it to 50-60 characters.`
        );
      } else if (titleLen > 65) {
        problemParts.push(
          `Your title is ${titleLen} chars — Google truncates after ~60 characters. Searchers see a cut-off title.`
        );
      }
      if (topKw && !currentTitle.toLowerCase().includes(topKw.query.toLowerCase())) {
        problemParts.push(
          `Your title doesn't contain your top keyword "${topKw.query}" — searchers don't see their query reflected.`
        );
      }
    }
    if (!currentDesc) {
      problemParts.push(
        'No meta description set — Google auto-generates your snippet, which is often unpersuasive.'
      );
    } else if (currentDesc.length < 100) {
      problemParts.push(
        `Meta description is only ${currentDesc.length} chars — too short. Use 150-160 chars with a clear value prop.`
      );
    }
    const problem = problemParts.join(' ');

    return {
      url: group.page !== 'unknown' ? group.page : null,
      path: pagePath,
      position: group.bestPos,
      impressions: group.totalImp,
      clicks: 0,
      ctr: 0,
      ctrBenchmark: expectedCTR,
      ctrGap,
      keywords: kwsSorted.map((kw) => ({
        ...kw,
        ctr: 0,
        expectedCTR: estimateCTRBenchmark(kw.position),
      })),
      currentTitle,
      suggestedTitle,
      titleProblem:
        titleAction?.why ||
        (!currentTitle
          ? `Page title not scanned yet — click "🔍 Scan My Pages" for your actual title, then we can suggest a rewrite`
          : `Title may not be compelling enough for "${topKw.query}" searchers`),
      currentDescription: currentDesc,
      suggestedDescription,
      descProblem:
        descAction?.why ||
        (!currentDesc
          ? `Meta description not scanned — click "🔍 Scan My Pages" to check. Add a 150-char description mentioning "${topKw.query}"`
          : null),
      problem,
      whatToDo: buildPageWhatToDo(pagePath, topKw, content, {
        scope: 'headline',
        includeKeywordCount: kwsSorted.length,
        keywords: kwsSorted,
      }),
      projectedClicks,
      ...(() => {
        const actionTypes = (content?.specificActions || []).map((a) => a.type);
        const pe = computePageEffort({ issueTypes: actionTypes, issueCount: actionTypes.length });
        const pc = computeConfidence({
          impressions: group.totalImp,
          pageCount: 1,
          scannedPages: content ? 1 : 0,
          keywordCount: kwsSorted.length,
          hasContentAudit: Boolean(content),
          category: 'page1-keywords',
        });
        return {
          effort: pe.minutes > 30 ? 'medium' : 'low',
          effortTime: pe.label,
          confidence: pc.percent,
          confidenceScore: pc.score,
          confidenceLabel: pc.label,
        };
      })(),
      projectedOutcome: `estimated +${projectedClicks} clicks/month from this page`,
      whatDoneLooksLike: buildDoneDescription({
        path: pagePath,
        topKeyword: topKw?.query,
        projectedClicks,
        currentPosition: group.bestPos,
        category: 'page1-keywords',
      }),
      reversibility: REVERSIBILITY.snippet,
      requiresConfirmation: false,
    };
  });

  const totalProjectedClicks = pageDetails.reduce((s, p) => s + p.projectedClicks, 0);
  const pageCount = sortedGroups.length;
  const topPages = pageDetails
    .slice(0, 3)
    .map((p) => p.path)
    .join(', ');
  const totalImpressions = page1NoClicks.reduce((s, p) => s + p.x, 0);

  const insightConfidence = computeConfidence({
    impressions: totalImpressions,
    pageCount,
    scannedPages: pageDetails.filter((p) => p.currentTitle).length,
    keywordCount: page1NoClicks.length,
    hasContentAudit: pageDetails.some((p) => p.currentTitle),
    category: 'page1-keywords',
  });
  const pageEfforts = pageDetails.map((p) => ({ minutes: parseInt(p.effortTime) || 10 }));
  const insightEffort = computeInsightEffort(pageEfforts);

  return {
    id: 'insight-page1-keywords',
    severity: 'high',
    title: `You're on page 1 for ${page1NoClicks.length} searches — but no one is clicking. Fix the headline.`,
    why: `You rank in the top 10 results for ${page1NoClicks.length} searches across ${pageCount} page${pageCount !== 1 ? 's' : ''} (${topPages}) — but people scroll past you. ${totalImpressions.toLocaleString()} impressions generated zero clicks. At these positions, you should be getting ~${totalProjectedClicks} clicks/month. Your titles and descriptions aren't compelling enough to win the click. Fix these and you'll capture the traffic you deserve.`,
    actions: pageDetails.map(
      (p) =>
        `${p.path} (${p.keywords.length} keyword${p.keywords.length !== 1 ? 's' : ''}, ${p.impressions} imp, pos ${p.position.toFixed(1)}) — ${p.currentTitle ? 'rewrite title to be more compelling' : 'add title targeting "' + p.keywords[0].query + '"'}`
    ),
    evidence: `${page1NoClicks.length} page-1 keywords across ${pageCount} pages, ${totalImpressions.toLocaleString()} total impressions, 0 clicks. Estimated ${totalProjectedClicks} clicks/month achievable.`,
    projectedOutcome: `estimated +${totalProjectedClicks} clicks/month`,
    confidence: insightConfidence.percent,
    confidenceScore: insightConfidence.score,
    confidenceLabel: insightConfidence.label,
    effortTime: insightEffort.label,
    whatDoneLooksLike: `These ${pageCount} pages will have compelling titles and descriptions, targeting ~${totalProjectedClicks} additional clicks/month from page-1 positions. Verify in GSC after 7–14 days.`,
    reversibility: REVERSIBILITY.snippet,
    requiresConfirmation: false,
    pageDetails,
    totalProjectedClicks,
  };
}

function buildCriticalPagesInsight(criticalPages, lookups) {
  const { qpMap, getPageContent } = lookups;

  const pageDetails = criticalPages.slice(0, 5).map((p) => {
    const content = getPageContent(p.page);
    const pagePath = p.page.replace(/^https?:\/\/[^/]+/, '') || '/';
    const pageQueries = qpMap
      .filter((qp) => qp.page === p.page)
      .sort((a, b) => b.impressions - a.impressions)
      .slice(0, 3);
    const projectedClicks = estimateClicksFromPosition(
      p.metrics.position || 20,
      p.metrics.impressions || 0
    );
    const topKeyword = pageQueries[0];

    const allActions = content?.specificActions || [];
    const titleAction = allActions.find((a) => a.type === 'rewrite_title');
    const descAction = allActions.find(
      (a) => a.type === 'add_meta_description' || a.type === 'improve_meta_description'
    );
    const issueCount = allActions.length;

    // Identify the primary problem
    const problems = [];
    if (p.metrics.clicks === 0 && p.metrics.impressions > 0) {
      problems.push('zero clicks despite impressions');
    }
    if ((p.metrics.position || 0) > 15) {
      problems.push('poor ranking position');
    }
    if (!content?.elements?.hasSchema) {
      problems.push('no structured data');
    }
    if ((content?.elements?.wordCount || 0) < 300 && content?.elements?.wordCount > 0) {
      problems.push('thin content');
    }
    if ((content?.elements?.imagesWithoutAlt || 0) > 0) {
      problems.push('missing image alt text');
    }
    if ((content?.elements?.internalLinks || 0) < 3) {
      problems.push('insufficient internal links');
    }

    return {
      url: p.page,
      path: pagePath,
      position: p.metrics.position || 0,
      impressions: p.metrics.impressions || 0,
      clicks: p.metrics.clicks || 0,
      healthLevel: p.health?.level || 'unknown',
      keywords: pageQueries.map((q) => ({
        query: q.query,
        position: q.position,
        impressions: q.impressions,
      })),
      currentTitle: content?.elements?.title || null,
      suggestedTitle: titleAction?.after || null,
      currentDescription: content?.elements?.metaDescription || null,
      suggestedDescription: descAction?.after || null,
      problem: problems.length > 0 ? problems.join(', ') : 'underperforming vs expectations',
      issueCount,
      whatToDo: buildPageWhatToDo(pagePath, topKeyword, content),
      projectedClicks,
      ...(() => {
        const actionTypes = allActions.map((a) => a.type);
        const wordGap =
          (content?.elements?.wordCount || 0) < 300 ? 300 - (content?.elements?.wordCount || 0) : 0;
        const pe = computePageEffort({
          issueTypes: actionTypes,
          issueCount,
          wordGap,
          missingAltCount: content?.elements?.imagesWithoutAlt || 0,
          linksToAdd: Math.max(0, 3 - (content?.elements?.internalLinks || 0)),
        });
        const pc = computeConfidence({
          impressions: p.metrics.impressions || 0,
          pageCount: 1,
          scannedPages: content ? 1 : 0,
          keywordCount: pageQueries.length,
          hasContentAudit: Boolean(content),
          category: 'critical-pages',
        });
        return {
          effort: pe.minutes > 60 ? 'high' : 'medium',
          effortTime: pe.label,
          confidence: pc.percent,
          confidenceScore: pc.score,
          confidenceLabel: pc.label,
        };
      })(),
      projectedOutcome: `estimated +${Math.round(projectedClicks * 0.3)} clicks/month`,
      whatDoneLooksLike: buildDoneDescription({
        path: pagePath,
        topKeyword: topKeyword?.query,
        projectedClicks: Math.round(projectedClicks * 0.3),
        currentPosition: p.metrics.position,
        category: 'critical-pages',
      }),
      reversibility: problems.some(
        (pr) => pr.includes('structured data') || pr.includes('internal links')
      )
        ? REVERSIBILITY.technical
        : REVERSIBILITY.content,
      requiresConfirmation: false,
    };
  });

  const insightConfidence = computeConfidence({
    impressions: pageDetails.reduce((s, p) => s + p.impressions, 0),
    pageCount: pageDetails.length,
    scannedPages: pageDetails.filter((p) => p.issueCount > 0).length,
    keywordCount: pageDetails.reduce((s, p) => s + p.keywords.length, 0),
    hasContentAudit: pageDetails.some((p) => p.issueCount > 0),
    category: 'critical-pages',
  });
  const pageEfforts = pageDetails.map((p) => ({ minutes: parseInt(p.effortTime) || 30 }));
  const insightEffort = computeInsightEffort(pageEfforts);

  return {
    id: 'insight-critical-pages',
    severity: 'high',
    title: `${criticalPages.length} pages underperforming across multiple signals — these need a full review`,
    why: `${criticalPages.length} pages have multiple issues — ${pageDetails
      .slice(0, 3)
      .map((p) => `${p.path} (${p.problem})`)
      .join(
        '; '
      )}${criticalPages.length > 3 ? ` and ${criticalPages.length - 3} more` : ''}. Content quality, technical problems, and user experience all need attention.`,
    actions: pageDetails.map((p) => `${p.path}: ${p.problem} (${p.issueCount} fixes needed)`),
    evidence: `${criticalPages.length} pages flagged as critical based on position trends, CTR, and impression volume`,
    pageDetails,
    projectedOutcome: `estimated +${pageDetails.reduce((sum, p) => sum + Math.round(p.projectedClicks * 0.3), 0)} clicks/month`,
    confidence: insightConfidence.percent,
    confidenceScore: insightConfidence.score,
    confidenceLabel: insightConfidence.label,
    effortTime: insightEffort.label,
    whatDoneLooksLike: `These ${criticalPages.length} pages will have comprehensive fixes, targeting ~${pageDetails.reduce((sum, p) => sum + Math.round(p.projectedClicks * 0.3), 0)} additional clicks/month. Monitor position and CTR in GSC over 2–4 weeks.`,
    reversibility: REVERSIBILITY.content,
    requiresConfirmation: false,
  };
}

function buildIntentMismatchInsight(harvestOpps, lookups) {
  const { getPageContent, getBestPageForQuery } = lookups;

  const pageDetails = harvestOpps.slice(0, 5).map((p) => {
    const bestPage = getBestPageForQuery(p.query);
    const pageUrl = bestPage?.page || null;
    const content = pageUrl ? getPageContent(pageUrl) : null;
    const pagePath = pageUrl ? pageUrl.replace(/^https?:\/\/[^/]+/, '') || '/' : 'unknown';
    const projectedClicks = estimateClicksFromPosition(p.y, p.x);
    const el = content?.elements || {};

    // Diagnose why top-3 isn't getting clicks
    const diagnosisReasons = [];
    if (!el.hasSchema) {
      diagnosisReasons.push('no rich snippets (competitors likely have FAQ/star ratings)');
    }
    if (!el.metaDescription) {
      diagnosisReasons.push('no meta description (auto-generated snippet)');
    }
    if (el.titleLength < 30 || !el.title) {
      diagnosisReasons.push('weak/missing title');
    }
    if (el.totalImages === 0) {
      diagnosisReasons.push('no images (less engaging)');
    }
    if (el.wordCount < 300 && el.wordCount > 0) {
      diagnosisReasons.push('thin content may not match intent');
    }
    if (diagnosisReasons.length === 0) {
      diagnosisReasons.push(
        'search intent mismatch — your content may not answer what searchers expect'
      );
    }

    // Build specific whatToDo based on actual diagnosis reasons
    const whatToDo = [`"${p.query}" at pos ${p.y.toFixed(1)} on ${pagePath} — top-3 but 0 clicks`];
    if (!el.metaDescription) {
      whatToDo.push(
        `No meta description — Google is auto-generating your snippet. Add: <meta name="description" content="Discover ${p.query} with practical examples and step-by-step guidance. Updated ${new Date().getFullYear()}.">`
      );
    } else if (el.metaDescription.length < 100) {
      whatToDo.push(
        `Meta description is only ${el.metaDescription.length} chars ("${el.metaDescription.substring(0, 60)}...") — expand to 150-160 chars with a compelling hook`
      );
    }
    if (!el.title || el.titleLength < 30) {
      whatToDo.push(
        `Title ${el.title ? `"${el.title}" is too short (${el.titleLength} chars)` : 'is missing'} — write a 50-60 char title with "${p.query}" + a benefit or number`
      );
    } else {
      whatToDo.push(
        `Title "${el.title}" may not stand out next to competitors — add a differentiator: year, number, or unique angle`
      );
    }
    if (!el.hasSchema) {
      whatToDo.push(
        `No structured data — add FAQ schema to earn dropdowns in search results (these steal clicks from competitors)`
      );
    }
    if (el.totalImages === 0) {
      whatToDo.push(
        'No images on this page — add 2-3 visuals (competitors with thumbnails get more attention in search)'
      );
    }
    if (el.wordCount > 0 && el.wordCount < 300) {
      whatToDo.push(
        `Only ${el.wordCount} words — searchers for "${p.query}" likely need more depth. Expand to 800+ words.`
      );
    }
    whatToDo.push(
      `Search "${p.query}" in incognito — study the top 3 results' titles and descriptions. What makes them click-worthy that yours isn't?`
    );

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
      ...(() => {
        const pe = computePageEffort({
          issueTypes: (content?.specificActions || []).map((a) => a.type),
          issueCount: diagnosisReasons.length,
        });
        const pc = computeConfidence({
          impressions: p.x,
          pageCount: 1,
          scannedPages: content ? 1 : 0,
          keywordCount: 1,
          hasContentAudit: Boolean(content),
          category: 'intent-mismatch',
        });
        return {
          effort: pe.minutes > 30 ? 'medium' : 'low',
          effortTime: pe.label,
          confidence: pc.percent,
          confidenceScore: pc.score,
          confidenceLabel: pc.label,
        };
      })(),
      projectedOutcome: `estimated +${Math.round(projectedClicks * 0.4)} clicks/month`,
      whatDoneLooksLike: buildDoneDescription({
        path: pagePath,
        topKeyword: p.query,
        projectedClicks: Math.round(projectedClicks * 0.4),
        currentPosition: p.y,
        category: 'ctr-crisis',
      }),
      reversibility: REVERSIBILITY.snippet,
      requiresConfirmation: false,
    };
  });

  const insightConf = computeConfidence({
    impressions: harvestOpps.reduce((s, p) => s + p.x, 0),
    pageCount: pageDetails.length,
    scannedPages: pageDetails.filter((p) => p.currentTitle).length,
    keywordCount: harvestOpps.length,
    hasContentAudit: pageDetails.some((p) => p.currentTitle),
    category: 'intent-mismatch',
  });
  const insightEff = computeInsightEffort(
    pageDetails.map((p) => ({ minutes: parseInt(p.effortTime) || 30 }))
  );

  return {
    id: 'insight-intent-mismatch',
    severity: 'medium',
    title: 'You rank in the top 3 but still get no clicks — the snippet needs work',
    why: `You appear in the top 3 results for ${harvestOpps.length} searches but people aren't clicking. Your search snippets (titles, descriptions, and features) aren't compelling enough compared to competitors. Small improvements here can capture significant traffic.`,
    actions: pageDetails.map(
      (p) => `${p.path} → "${p.query}" at #${p.position.toFixed(0)} — ${p.problem}`
    ),
    evidence: `${harvestOpps.length} top-3 keywords: ${harvestOpps
      .slice(0, 3)
      .map((p) => `"${p.query}"`)
      .join(', ')}`,
    pageDetails,
    projectedOutcome: `estimated +${pageDetails.reduce((sum, p) => sum + Math.round(p.projectedClicks * 0.4), 0)} clicks/month`,
    confidence: insightConf.percent,
    confidenceScore: insightConf.score,
    confidenceLabel: insightConf.label,
    effortTime: insightEff.label,
    whatDoneLooksLike: `Search snippets across ${pageDetails.length} pages will be more compelling, targeting ~${pageDetails.reduce((sum, p) => sum + Math.round(p.projectedClicks * 0.4), 0)} additional clicks/month. Verify in GSC after 7–14 days.`,
    reversibility: REVERSIBILITY.snippet,
    requiresConfirmation: false,
  };
}

function buildStrikingDistanceInsight(strikingDistance, lookups) {
  const { getPageContent, getBestPageForQuery } = lookups;

  const pageDetails = strikingDistance
    .sort((a, b) => a.y - b.y)
    .slice(0, 5)
    .map((p) => {
      const bestPage = getBestPageForQuery(p.query);
      const pageUrl = bestPage?.page || null;
      const content = pageUrl ? getPageContent(pageUrl) : null;
      const pagePath = pageUrl ? pageUrl.replace(/^https?:\/\/[^/]+/, '') || '/' : 'unknown';

      const el = content?.elements || {};
      const gsc = getPageGSCData(pageUrl, lookups);
      const gap = Math.round(p.y) - 10;

      // Build position-aware, keyword-specific whatToDo
      const whatToDo = [];
      whatToDo.push(
        `"${p.query}" ranks at pos ${p.y.toFixed(1)} — needs to move ${gap} position${gap === 1 ? '' : 's'} to reach page 1`
      );

      // Title optimization with the specific keyword
      if (el.title) {
        const titleHasKw = el.title.toLowerCase().includes(p.query.toLowerCase());
        if (!titleHasKw) {
          whatToDo.push(
            `Title "${el.title}" doesn't mention "${p.query}" — rewrite to include it in the first 60 chars`
          );
        } else {
          whatToDo.push(
            `Title already includes "${p.query}" — make it more click-worthy: add a number, year, or benefit (e.g., "${capitalizeKeyword(p.query)}: ${new Date().getFullYear()} Guide with ${Math.floor(Math.random() * 5) + 5} Examples")`
          );
        }
      } else {
        whatToDo.push(
          `No title tag found — add: <title>${capitalizeKeyword(p.query)} — Practical Guide | YourSite</title>`
        );
      }

      // Meta description
      if (!el.metaDescription) {
        whatToDo.push(
          `No meta description — add 150-char description mentioning "${p.query}" with a clear benefit`
        );
      }

      // Content depth — specific for striking distance
      if (el.wordCount > 0 && el.wordCount < 800) {
        whatToDo.push(
          `Only ${el.wordCount} words — page-1 avg is 1,447. Add 2-3 H2 sections: "${capitalizeKeyword(p.query)} Best Practices", "${capitalizeKeyword(p.query)} Examples", "FAQ"`
        );
      } else if (el.wordCount >= 800) {
        whatToDo.push(
          `Content depth OK (${el.wordCount} words) — focus on freshness: update stats, add ${new Date().getFullYear()} examples`
        );
      }

      // Schema
      if (!el.hasSchema) {
        whatToDo.push(
          `No structured data — add FAQ schema about "${p.query}" to earn rich snippets and push past competitors`
        );
      }

      // Internal linking — specific
      if ((el.internalLinks || 0) < 5) {
        whatToDo.push(
          `Only ${el.internalLinks || 0} internal links — add links to this page from your homepage, navigation, or related content pages`
        );
      }

      // External authority
      if ((el.externalLinks || 0) === 0 && el.wordCount > 300) {
        whatToDo.push(
          'Add 2-3 outbound links to authoritative sources — builds topical trust and signals expertise to Google'
        );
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
        ...(() => {
          const pe = computePageEffort({
            issueTypes: (content?.specificActions || []).map((a) => a.type),
            issueCount: whatToDo.length - 1,
            wordGap: el.wordCount && el.wordCount < 800 ? 800 - el.wordCount : 0,
            linksToAdd: Math.max(0, 5 - (el.internalLinks || 0)),
          });
          const pc = computeConfidence({
            impressions: p.x,
            pageCount: 1,
            scannedPages: content ? 1 : 0,
            keywordCount: 1,
            hasContentAudit: Boolean(content),
            category: 'striking-distance',
          });
          return {
            effort: pe.minutes > 120 ? 'high' : pe.minutes > 30 ? 'medium' : 'low',
            effortTime: pe.label,
            confidence: pc.percent,
            confidenceScore: pc.score,
            confidenceLabel: pc.label,
          };
        })(),
        projectedOutcome: `estimated +${Math.round(estimateClicksFromPosition(8, p.x) * 0.6)} clicks/month`,
        whatDoneLooksLike: buildDoneDescription({
          path: pagePath,
          topKeyword: p.query,
          projectedClicks: Math.round(estimateClicksFromPosition(8, p.x) * 0.6),
          currentPosition: p.y,
          category: 'striking-distance',
        }),
        reversibility: REVERSIBILITY.content,
        requiresConfirmation: false,
      };
    });

  return {
    id: 'insight-striking-distance',
    severity: 'medium',
    title: `${strikingDistance.length} searches where you rank 11th–20th — a small push gets you to the clicks`,
    why: `You appear on page 2 for ${strikingDistance.length} searches where competitors dominate page 1. Page 1 gets 90% of all clicks — these opportunities are close enough to capture with focused improvements to content, titles, and linking.`,
    actions: pageDetails.map(
      (p) =>
        `"${p.query}" at pos ${p.position.toFixed(1)} → ${p.path}: needs ${p.positionGap} position${p.positionGap === 1 ? '' : 's'} improvement (${p.effortTime})`
    ),
    evidence: `${strikingDistance.length} keywords on page 2, ${strikingDistance.reduce((s, p) => s + p.x, 0)} total impressions. Moving to page 1 could yield ${pageDetails.reduce((s, p) => s + p.projectedClicks, 0)} clicks/month.`,
    pageDetails,
    projectedOutcome: `estimated +${pageDetails.reduce((sum, p) => sum + Math.round(estimateClicksFromPosition(8, p.impressions) * 0.6), 0)} clicks/month`,
    ...(() => {
      const ic = computeConfidence({
        impressions: strikingDistance.reduce((s, p) => s + p.x, 0),
        pageCount: pageDetails.length,
        scannedPages: pageDetails.filter((p) => p.currentTitle).length,
        keywordCount: strikingDistance.length,
        hasContentAudit: pageDetails.some((p) => p.currentTitle),
        category: 'striking-distance',
      });
      const ie = computeInsightEffort(
        pageDetails.map((p) => ({ minutes: parseInt(p.effortTime) || 60 }))
      );
      return {
        confidence: ic.percent,
        confidenceScore: ic.score,
        confidenceLabel: ic.label,
        effortTime: ie.label,
      };
    })(),
    whatDoneLooksLike: `These ${pageDetails.length} pages will rank on page 1 for their target keywords, targeting ~${pageDetails.reduce((sum, p) => sum + Math.round(estimateClicksFromPosition(8, p.impressions) * 0.6), 0)} additional clicks/month. Monitor over 2–4 weeks.`,
    reversibility: REVERSIBILITY.content,
    requiresConfirmation: false,
  };
}

function buildDecliningKeywordsInsight(decliningKeywords, sparklineData, lookups) {
  const { getPageContent, getBestPageForQuery } = lookups;

  const pageDetails = decliningKeywords.slice(0, 5).map((s) => {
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
    whatToDo.push(
      `"${s.query}" is ${severity} (now pos ${posNow.toFixed(1)}) on ${pagePath} — content may be going stale`
    );

    // Title refresh if it exists
    if (el.title) {
      const hasKw = el.title.toLowerCase().includes(s.query.toLowerCase());
      if (!hasKw) {
        whatToDo.push(
          `Title "${el.title}" doesn't contain "${s.query}" — rewrite to include it naturally`
        );
      } else {
        whatToDo.push(
          `Title includes the keyword but may be outdated — update the date/year and make it more compelling than competitor titles`
        );
      }
    }

    // Content freshness
    if (el.wordCount) {
      if (el.wordCount < 500) {
        whatToDo.push(
          `Only ${el.wordCount} words — competitors probably have 1000+. Add 2-3 new H2 sections with updated info, examples, or data`
        );
      } else {
        whatToDo.push(
          `Content is ${el.wordCount} words — add a new section addressing recent developments or FAQ about "${s.query}"`
        );
      }
    }

    // Specific H2 suggestions based on keyword
    const kw = s.query;
    whatToDo.push(
      `Add new H2 sections: "${capitalizeKeyword(kw)} in ${new Date().getFullYear()}", "Common ${capitalizeKeyword(kw)} Mistakes", "${capitalizeKeyword(kw)} FAQ"`
    );

    // Schema check
    if (!el.hasSchema) {
      whatToDo.push(
        `No structured data — add FAQ schema with 3-5 questions about "${kw}" to win rich snippets`
      );
    }

    // Internal linking boost
    if ((el.internalLinks || 0) < 5) {
      whatToDo.push(
        `Only ${el.internalLinks || 0} internal links — add 3-5 more from your other pages to boost this page's authority`
      );
    }

    // Competitor hint
    whatToDo.push(
      `Search Google for "${kw}" — study what the top 3 results cover that you don't, then add that content`
    );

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
      ...(() => {
        const pe = computePageEffort({
          issueTypes: (content?.specificActions || []).map((a) => a.type),
          issueCount: whatToDo.length - 1,
          wordGap: el.wordCount && el.wordCount < 800 ? 800 - el.wordCount : 0,
        });
        const pc = computeConfidence({
          impressions: gsc.totalImpressions,
          pageCount: 1,
          scannedPages: content ? 1 : 0,
          keywordCount: gsc.keywords.length,
          hasContentAudit: Boolean(content),
          category: 'declining',
        });
        return {
          effort: pe.minutes > 120 ? 'high' : 'medium',
          effortTime: pe.label,
          confidence: pc.percent,
          confidenceScore: pc.score,
          confidenceLabel: pc.label,
        };
      })(),
      projectedOutcome: `estimated +${Math.round(gsc.totalClicks * 0.5)} clicks/month`,
      whatDoneLooksLike: buildDoneDescription({
        path: pagePath,
        topKeyword: s.query,
        projectedClicks: Math.round(gsc.totalClicks * 0.5),
        currentPosition: posNow,
        category: 'content-depth',
      }),
      reversibility: REVERSIBILITY.content,
      requiresConfirmation: false,
    };
  });

  const decConf = computeConfidence({
    impressions: pageDetails.reduce((s, p) => s + p.impressions, 0),
    pageCount: pageDetails.length,
    scannedPages: pageDetails.filter((p) => p.currentTitle).length,
    keywordCount: decliningKeywords.length,
    hasContentAudit: pageDetails.some((p) => p.currentTitle),
    category: 'declining',
  });
  const decEff = computeInsightEffort(
    pageDetails.map((p) => ({ minutes: parseInt(p.effortTime) || 60 }))
  );

  return {
    id: 'insight-declining-keywords',
    severity: 'medium',
    title: `${decliningKeywords.length} searches where you used to show up higher — stop the slide before it worsens`,
    why: `You used to rank better for ${decliningKeywords.length} searches but are now losing ground. Without fresh content and updates, you'll keep dropping — and competitors will capture the traffic you're losing.`,
    actions: pageDetails.map(
      (p) =>
        `"${p.query}" (pos ${p.position.toFixed(1)}, ${p.direction}) → ${p.path}: ${p.whatToDo[0]}`
    ),
    evidence: `${decliningKeywords.length} of ${sparklineData?.sparklines?.length || 0} tracked keywords declining`,
    pageDetails,
    projectedOutcome: `estimated +${pageDetails.reduce((sum, p) => sum + Math.round(p.clicks * 0.5), 0)} clicks/month`,
    confidence: decConf.percent,
    confidenceScore: decConf.score,
    confidenceLabel: decConf.label,
    effortTime: decEff.label,
    whatDoneLooksLike: `These ${pageDetails.length} pages will have fresh, updated content that stops the position decline, targeting ~${pageDetails.reduce((sum, p) => sum + Math.round(p.clicks * 0.5), 0)} recovered clicks/month. Monitor over 2–4 weeks.`,
    reversibility: REVERSIBILITY.content,
    requiresConfirmation: false,
  };
}

// ── Main Export ───────────────────────────────────────────────────────────

/**
 * Compute data-driven insights directly from the analytics data.
 * These are always available when data exists — no AI dependency.
 */
export function computeDataDrivenInsights(
  scatterData,
  pageData,
  sparklineData,
  geoData,
  kpiData,
  consolidatedData,
  contentInsights,
  extras = {}
) {
  const insights = [];
  const kpis = kpiData?.kpis || [];

  const totalClicks = kpis.find((k) => k.label === 'Total Clicks')?.value || 0;
  const totalImpressions = kpis.find((k) => k.label === 'Total Impressions')?.value || 0;
  const avgPosition = kpis.find((k) => k.label === 'Avg Position')?.value || 0;
  const avgCTR = kpis.find((k) => k.label === 'Avg CTR')?.value || 0;
  const potentialClicks = kpis.find((k) => k.label === 'Potential Clicks')?.value || 0;

  const pages = pageData?.pages || [];
  const points = scatterData?.points || [];

  if (!totalImpressions && !points.length) {
    return { verdict: null, findings: [], insights: [] };
  }

  // Build lookup maps
  const lookups = buildLookupMaps(consolidatedData, contentInsights);

  // Page-1 keywords with no clicks (used by multiple sections)
  const page1NoClicks = points.filter((p) => p.y <= 10 && p.x >= 5);
  const criticalPages = pages.filter((p) => p.health?.level === 'critical');

  // Build verdict and findings
  const verdict = buildVerdict(
    totalImpressions,
    totalClicks,
    avgCTR,
    avgPosition,
    page1NoClicks,
    potentialClicks,
    kpis
  );
  const findings = buildFindings(
    totalImpressions,
    totalClicks,
    avgCTR,
    page1NoClicks,
    pages,
    geoData
  );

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
  const harvestOpps = points.filter((p) => p.quadrant === 'HARVEST' || (p.y <= 3 && p.x >= 10));
  if (harvestOpps.length > 0) {
    insights.push(buildIntentMismatchInsight(harvestOpps, lookups));
  }

  // Insight 5: Striking distance keywords
  const strikingDistance = points.filter((p) => p.y > 10 && p.y <= 20 && p.x >= 5);
  if (strikingDistance.length > 0) {
    insights.push(buildStrikingDistanceInsight(strikingDistance, lookups));
  }

  // Insight 6: Declining keywords
  const decliningKeywords = (sparklineData?.sparklines || []).filter(
    (s) => s.direction === 'declining' || s.direction === 'slightly_declining'
  );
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
  const uniqueImageIssuePages = [...new Map(imageIssuePages.map((p) => [p.url, p])).values()];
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
  const techIssueCount =
    siteIssues.noViewport.length + siteIssues.noCanonical.length + siteIssues.missingOG.length;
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
