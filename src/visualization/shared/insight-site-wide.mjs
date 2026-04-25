/**
 * Insight Engine — Site-wide insight builders.
 * Builds insights from content audit data that apply across multiple pages.
 */

import { getPageGSCData, capitalizeKeyword } from './insight-helpers.mjs';
import {
  inferSchemaTypes,
  generateSchemaMarkup,
  detectPlatform,
  getCMSInstructions,
} from '../../analysis/schema-generator.mjs';
import {
  REVERSIBILITY,
  computeConfidence,
  computePageEffort,
  computeInsightEffort,
  buildDoneDescription,
  EFFORT_BASELINES,
} from '../../config/insight-constants.mjs';

// ── Site-Wide Insight Builders ────────────────────────────────────────────

export function buildSchemaOpportunityInsight(noSchemaPages, totalImpressions, lookups) {
  // Detect platform from first page (assume same CMS across site)
  const firstEl = noSchemaPages[0]?.el || {};
  const platform = detectPlatform(firstEl);
  const platformLabel =
    platform === 'custom'
      ? ''
      : ` (${platform.charAt(0).toUpperCase() + platform.slice(1)} detected)`;

  const pageDetails = noSchemaPages.slice(0, 5).map((p) => {
    const el = p.el || {};
    const gsc = getPageGSCData(p.url, lookups);

    // Use the schema generator for proper type inference
    const { primary: primaryType, secondary: secondaryTypes } = inferSchemaTypes(
      el,
      p.path,
      gsc.keywords
    );
    const allTypes = [primaryType, ...secondaryTypes.filter((t) => t !== 'BreadcrumbList')];

    // Build real, copy-pasteable JSON-LD from actual page data
    const pageData = {
      url: p.url,
      path: p.path,
      title: el.title || '',
      description: el.metaDescription || '',
      h2s: el.h2s || [],
      wordCount: el.wordCount || 0,
      keywords: gsc.keywords,
      bodyPreview: el.bodyTextPreview || '',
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
        ...cmsSteps.map((step) => `📋 ${step}`),
        secondaryTypes.filter((t) => t !== 'BreadcrumbList').length > 0
          ? `Consider also adding ${secondaryTypes.filter((t) => t !== 'BreadcrumbList').join(', ')} schema for additional rich snippets`
          : null,
        gsc.keywords.length
          ? `Target keywords for this page: ${gsc.keywords.map((k) => `"${k.query}" (pos ${k.position.toFixed(1)}, ${k.impressions} imp)`).join(', ')}`
          : null,
      ].filter(Boolean),
      effort: 'low',
      effortTime: computePageEffort({ issueTypes: ['add_schema'], issueCount: 1 }).label,
      projectedOutcome: `estimated +${Math.round(gsc.totalClicks * 0.5)} clicks/month`,
      ...(() => {
        const pc = computeConfidence({
          impressions: gsc.totalImpressions,
          pageCount: 1,
          scannedPages: 1,
          keywordCount: gsc.keywords.length,
          hasContentAudit: true,
          category: 'schema',
        });
        return { confidence: pc.percent, confidenceScore: pc.score, confidenceLabel: pc.label };
      })(),
      whatDoneLooksLike: buildDoneDescription({
        path: p.path,
        topKeyword: gsc.keywords[0]?.query,
        projectedClicks: Math.round(gsc.totalClicks * 0.5),
        category: 'schema',
      }),
      reversibility: REVERSIBILITY.schema,
      requiresConfirmation: false,
    };
  });

  const estimatedExtraClicks = Math.max(1, Math.round(totalImpressions * 0.03));

  return {
    id: 'insight-schema-opportunities',
    severity: 'high',
    title: `${noSchemaPages.length} Pages Could Show Rich Previews in Search — But Don't`,
    why: `Search results with rich snippets (star ratings, FAQ dropdowns, how-to steps) get 2-3x more clicks because they stand out visually. Your ${noSchemaPages.length} pages have no structured data, so they appear as plain text links while competitors show eye-catching previews. This is like showing up to a party in sweatpants while everyone else is dressed up.`,
    actions: pageDetails.map((p) => `${p.path}: ${p.problem}`),
    evidence: `${noSchemaPages.length} pages with no JSON-LD schema. Estimated ${estimatedExtraClicks}+ additional clicks/month with rich snippets.`,
    pageDetails,
    projectedOutcome: `estimated +${Math.round(totalImpressions * 0.03)} clicks/month`,
    ...(() => {
      const ic = computeConfidence({
        impressions: totalImpressions,
        pageCount: noSchemaPages.length,
        scannedPages: noSchemaPages.length,
        keywordCount: pageDetails.reduce((s, p) => s + p.keywords.length, 0),
        hasContentAudit: true,
        category: 'schema',
      });
      const ie = computeInsightEffort(
        pageDetails.map(() => ({ minutes: EFFORT_BASELINES.schemaAdd }))
      );
      return {
        confidence: ic.percent,
        confidenceScore: ic.score,
        confidenceLabel: ic.label,
        effortTime: ie.label,
      };
    })(),
    whatDoneLooksLike: `These ${noSchemaPages.length} pages will display rich snippets in search results, targeting ~${estimatedExtraClicks}+ additional clicks/month.`,
    reversibility: REVERSIBILITY.schema,
    requiresConfirmation: false,
  };
}

export function buildImageSEOInsight(missingAltPages, noImagePages, lookups) {
  const totalAltIssues = missingAltPages.reduce((s, p) => s + p.count, 0);
  const allPages = [
    ...missingAltPages.map((p) => ({ ...p, issue: 'missing-alt' })),
    ...noImagePages.map((p) => ({ ...p, issue: 'no-images' })),
  ];
  const uniquePages = [...new Map(allPages.map((p) => [p.url, p])).values()];

  const pageDetails = uniquePages.slice(0, 5).map((p) => {
    const el = p.el || {};
    const gsc = getPageGSCData(p.url, lookups);
    const issues = [];
    if (el.imagesWithoutAlt > 0) {
      issues.push(`${el.imagesWithoutAlt} images missing alt text`);
    }
    if (el.totalImages === 0) {
      issues.push('no images at all');
    }

    // Build specific alt text suggestions based on page keywords
    const altSuggestions = gsc.keywords
      .slice(0, 3)
      .map((k) => `alt="${k.query} - ${el.title || 'descriptive context'}"`);

    return {
      url: p.url,
      path: p.path,
      problem: issues.join(', '),
      keywords: gsc.keywords,
      position: gsc.avgPosition,
      impressions: gsc.totalImpressions,
      clicks: gsc.totalClicks,
      whatToDo: [
        el.imagesWithoutAlt > 0
          ? `Fix ${el.imagesWithoutAlt} images on ${p.path} missing alt text`
          : null,
        altSuggestions.length > 0
          ? `Use page keywords in alt text. Examples: ${altSuggestions.join(', ')}`
          : null,
        el.totalImages === 0
          ? `${p.path} has zero images — add 2-4 visuals (screenshots, diagrams, infographics)`
          : null,
        el.totalImages === 0
          ? `Suggested filenames: ${
              gsc.keywords
                .slice(0, 2)
                .map((k) => `"${k.query.replace(/\\s+/g, '-')}.webp"`)
                .join(', ') || '"descriptive-name.webp"'
            }`
          : null,
        gsc.keywords.length
          ? `This page ranks for: ${gsc.keywords.map((k) => `"${k.query}" (pos ${k.position.toFixed(1)})`).join(', ')}`
          : null,
        'Compress all images to <100KB using WebP format for faster loading',
      ].filter(Boolean),
      effort: el.totalImages === 0 ? 'medium' : 'low',
      effortTime: computePageEffort({
        issueTypes: el.totalImages === 0 ? ['add_images'] : ['fix_image_alt_text'],
        missingAltCount: el.imagesWithoutAlt || 0,
      }).label,
      projectedOutcome: `estimated +${Math.round(gsc.totalClicks * 0.2)} clicks/month`,
      ...(() => {
        const pc = computeConfidence({
          impressions: gsc.totalImpressions,
          pageCount: 1,
          scannedPages: 1,
          keywordCount: gsc.keywords.length,
          hasContentAudit: true,
          category: 'images',
        });
        return { confidence: pc.percent, confidenceScore: pc.score, confidenceLabel: pc.label };
      })(),
      whatDoneLooksLike: buildDoneDescription({
        path: p.path,
        topKeyword: gsc.keywords[0]?.query,
        projectedClicks: Math.round(gsc.totalClicks * 0.2),
        category: 'content-depth',
      }),
      reversibility: REVERSIBILITY.content,
      requiresConfirmation: false,
    };
  });

  return {
    id: 'insight-image-seo',
    severity: 'medium',
    title: `${uniquePages.length} Pages Are Missing Out on Image Search Traffic`,
    why: `Google Images accounts for 20%+ of all searches, but your pages have image problems that prevent this traffic. ${totalAltIssues > 0 ? `${totalAltIssues} images missing descriptions that tell Google what they show. ` : ''}${noImagePages.length > 0 ? `${noImagePages.length} pages have zero images — visitors expect visual content.` : ''}People searching for visual answers won't find your content.`,
    actions: pageDetails.map((p) => `${p.path}: ${p.problem}`),
    evidence: `${totalAltIssues} images missing alt text, ${noImagePages.length} pages with no images`,
    pageDetails,
    projectedOutcome: `estimated +${Math.round(uniquePages.reduce((sum, p) => sum + getPageGSCData(p.url, lookups).totalClicks * 0.2, 0))} clicks/month`,
    ...(() => {
      const ic = computeConfidence({
        impressions: uniquePages.reduce(
          (s, p) => s + (getPageGSCData(p.url, lookups).totalImpressions || 0),
          0
        ),
        pageCount: uniquePages.length,
        scannedPages: uniquePages.length,
        hasContentAudit: true,
        category: 'images',
      });
      const ie = computeInsightEffort(
        uniquePages.map((p) =>
          computePageEffort({
            missingAltCount: p.el?.imagesWithoutAlt || 0,
            issueTypes: p.el?.totalImages === 0 ? ['add_images'] : [],
          })
        )
      );
      return {
        confidence: ic.percent,
        confidenceScore: ic.score,
        confidenceLabel: ic.label,
        effortTime: ie.label,
      };
    })(),
    whatDoneLooksLike: `These ${uniquePages.length} pages will appear in Google Images and get additional traffic from visual searches.`,
    reversibility: REVERSIBILITY.content,
    requiresConfirmation: false,
  };
}

export function buildContentDepthInsight(thinContentPages, lookups) {
  const pageDetails = thinContentPages.slice(0, 5).map((p) => {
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
      if (topKws[1]) {
        suggestedH2s.push(
          `${capitalizeKeyword(topKws[0].query)} vs ${capitalizeKeyword(topKws[1].query)}`
        );
      }
      suggestedH2s.push(`${capitalizeKeyword(topKws[0].query)}: Step-by-Step Guide`);
      suggestedH2s.push(`Common ${capitalizeKeyword(topKws[0].query)} Mistakes to Avoid`);
      suggestedH2s.push(`FAQ: ${capitalizeKeyword(topKws[0].query)}`);
    } else {
      const slug =
        (p.path || '').split('/').filter(Boolean).pop()?.replace(/-/g, ' ') || 'this topic';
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
        el.h2Count < 3
          ? `Only ${el.h2Count || 0} H2 headings. Add these H2 sections:`
          : `Has ${el.h2Count} H2s already — add 2-3 more:`,
        suggestedH2s.map((h, i) => `<h2>${h}</h2>`).join('\n'),
        topKws.length
          ? `Write 150-200 words per section focused on: ${topKws.map((k) => `"${k.query}" (pos ${k.position.toFixed(1)}, ${k.impressions} imp)`).join(', ')}`
          : 'Write 150-200 words per section with practical examples',
        'Add an FAQ section with 3-5 questions — each answer 40-60 words (this also qualifies for FAQ rich snippets)',
        'Include 1-2 data points, statistics, or examples per section — this signals expertise to Google',
        gsc.totalImpressions > 50
          ? `This page gets ${gsc.totalImpressions} impressions — deeper content converts impressions to clicks`
          : null,
      ].filter(Boolean),
      effort: 'high',
      effortTime: computePageEffort({ wordGap: wordsNeeded }).label,
      projectedOutcome: `estimated +${Math.round(gsc.totalClicks * 0.4)} clicks/month`,
      ...(() => {
        const pc = computeConfidence({
          impressions: gsc.totalImpressions,
          pageCount: 1,
          scannedPages: 1,
          keywordCount: gsc.keywords.length,
          hasContentAudit: true,
          category: 'content-depth',
        });
        return { confidence: pc.percent, confidenceScore: pc.score, confidenceLabel: pc.label };
      })(),
      whatDoneLooksLike: buildDoneDescription({
        path: p.path,
        topKeyword: topKws[0]?.query,
        projectedClicks: Math.round(gsc.totalClicks * 0.4),
        category: 'content-depth',
      }),
      reversibility: REVERSIBILITY.content,
      requiresConfirmation: false,
    };
  });

  return {
    id: 'insight-content-depth',
    severity: 'high',
    title: `${thinContentPages.length} ${thinContentPages.length === 1 ? 'Page Is' : 'Pages Are'} Too Short to Compete in Search`,
    why: `Your ${thinContentPages.length} pages have fewer than 300 words — that's not enough content to rank competitively. The average top-10 result has 1,447 words. Searchers want comprehensive answers, not quick summaries. These thin pages are like showing up to a job interview unprepared — you won't get the position.`,
    actions: pageDetails.map(
      (p) => `${p.path}: ${p.words} words — expand to ${p.words < 200 ? '1200' : '800'}+`
    ),
    evidence: `${thinContentPages.length} pages below 300 words. Average page-1 result has 1,447 words.`,
    pageDetails,
    projectedOutcome: `estimated +${pageDetails.reduce((sum, p) => sum + Math.round(getPageGSCData(p.url, lookups).totalClicks * 0.4), 0)} clicks/month`,
    ...(() => {
      const ic = computeConfidence({
        impressions: pageDetails.reduce(
          (s, p) => s + (getPageGSCData(p.url, lookups).totalImpressions || 0),
          0
        ),
        pageCount: thinContentPages.length,
        scannedPages: thinContentPages.length,
        hasContentAudit: true,
        category: 'content-depth',
      });
      const ie = computeInsightEffort(
        pageDetails.map((p) =>
          computePageEffort({ wordGap: (p.words < 200 ? 1200 : 800) - (p.words || 0) })
        )
      );
      return {
        confidence: ic.percent,
        confidenceScore: ic.score,
        confidenceLabel: ic.label,
        effortTime: ie.label,
      };
    })(),
    whatDoneLooksLike: `These ${thinContentPages.length} pages will have comprehensive content that matches searcher expectations. Monitor rankings over 2–4 weeks.`,
    reversibility: REVERSIBILITY.content,
    requiresConfirmation: false,
  };
}

export function buildInternalLinkingInsight(lowLinkPages, lookups) {
  // Build a map of all known pages with their impressions for cross-referencing
  const allPages = (lookups.qpMap || []).reduce((acc, row) => {
    const page = row.page?.replace(/\/$/, '');
    if (page && !acc[page]) {
      acc[page] = { url: row.page, impressions: 0, clicks: 0 };
    }
    if (page) {
      acc[page].impressions += row.impressions || 0;
      acc[page].clicks += row.clicks || 0;
    }
    return acc;
  }, {});
  // Sort all known pages by impressions desc to find best link sources
  const highTrafficPages = Object.values(allPages).sort((a, b) => b.impressions - a.impressions);

  const pageDetails = lowLinkPages.slice(0, 5).map((p) => {
    const gsc = getPageGSCData(p.url, lookups);
    const el = p.el || {};
    const topKws = gsc.keywords.slice(0, 3);
    const normalizedUrl = (p.url || '').replace(/\/$/, '');

    // Find specific pages to link FROM (high-traffic pages that aren't this page)
    const linkSources = highTrafficPages
      .filter((hp) => hp.url?.replace(/\/$/, '') !== normalizedUrl)
      .slice(0, 3)
      .map((hp) => hp.url?.replace(/^https?:\/\/[^/]+/, '') || '/');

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
        linkSources.length > 0
          ? `Add links TO this page from your highest-traffic pages: ${linkSources.join(', ')}`
          : 'Add links to this page from your homepage and navigation',
        topKws.length
          ? `Use these as anchor text (not "click here"): ${topKws.map((k) => `<a href="${p.path}">${k.query}</a>`).join(', ')}`
          : `Use descriptive anchor text: <a href="${p.path}">${(p.path || '').split('/').filter(Boolean).pop()?.replace(/-/g, ' ') || 'descriptive text'}</a>`,
        el.wordCount > 500
          ? `Content is ${el.wordCount} words — add a "Related Reading" section at the bottom with 3-5 links to other pages on your site`
          : null,
        topKws.length
          ? `This page ranks for: ${topKws.map((k) => `"${k.query}" (pos ${k.position.toFixed(1)})`).join(', ')} — linking boosts these rankings`
          : null,
        gsc.totalImpressions > 50
          ? `${gsc.totalImpressions} impressions — better linking helps Google trust and rank this page higher`
          : null,
      ].filter(Boolean),
      effort: 'low',
      effortTime: computePageEffort({ linksToAdd: Math.max(0, 5 - (p.links || 0)) }).label,
      projectedOutcome: `estimated +${Math.round(gsc.totalClicks * 0.3)} clicks/month`,
      ...(() => {
        const pc = computeConfidence({
          impressions: gsc.totalImpressions,
          pageCount: 1,
          scannedPages: 1,
          keywordCount: gsc.keywords.length,
          hasContentAudit: true,
          category: 'internal-linking',
        });
        return { confidence: pc.percent, confidenceScore: pc.score, confidenceLabel: pc.label };
      })(),
      whatDoneLooksLike: buildDoneDescription({
        path: p.path,
        topKeyword: topKws[0]?.query,
        projectedClicks: Math.round(gsc.totalClicks * 0.3),
        category: 'internal-linking',
      }),
      reversibility: REVERSIBILITY.linking,
      requiresConfirmation: false,
    };
  });

  return {
    id: 'insight-internal-linking',
    severity: 'medium',
    title: `${lowLinkPages.length} Pages Are Isolated From Your Site's Traffic Flow`,
    why: `${lowLinkPages.length} pages have fewer than 3 internal links pointing to them — Google can barely find these pages. Internal links distribute your site's authority and help visitors discover more content. Without them, these pages are like islands — great content that no one can reach.`,
    actions: pageDetails.map((p) => `${p.path}: ${p.problem}`),
    evidence: `${lowLinkPages.length} pages with fewer than 3 internal links`,
    pageDetails,
    projectedOutcome: `estimated +${pageDetails.reduce((sum, p) => sum + Math.round(getPageGSCData(p.url, lookups).totalClicks * 0.3), 0)} clicks/month`,
    ...(() => {
      const ic = computeConfidence({
        impressions: pageDetails.reduce(
          (s, p) => s + (getPageGSCData(p.url, lookups).totalImpressions || 0),
          0
        ),
        pageCount: lowLinkPages.length,
        scannedPages: lowLinkPages.length,
        hasContentAudit: true,
        category: 'internal-linking',
      });
      const ie = computeInsightEffort(
        pageDetails.map((p) => computePageEffort({ linksToAdd: Math.max(0, 5 - (p.clicks || 0)) }))
      );
      return {
        confidence: ic.percent,
        confidenceScore: ic.score,
        confidenceLabel: ic.label,
        effortTime: ie.label,
      };
    })(),
    whatDoneLooksLike: `These ${lowLinkPages.length} pages will be better connected to your site's traffic flow, improving discoverability and rankings.`,
    reversibility: REVERSIBILITY.linking,
    requiresConfirmation: false,
  };
}

export function buildTechnicalSEOInsight(siteIssues, lookups) {
  const techIssues = [];
  if (siteIssues.noViewport.length > 0) {
    techIssues.push({
      type: 'Mobile',
      severity: 'critical',
      count: siteIssues.noViewport.length,
      desc: 'pages not mobile-friendly (missing viewport meta tag)',
    });
  }
  if (siteIssues.noCanonical.length > 0) {
    techIssues.push({
      type: 'Canonical',
      severity: 'medium',
      count: siteIssues.noCanonical.length,
      desc: 'pages without canonical tags (duplicate content risk)',
    });
  }
  if (siteIssues.missingOG.length > 0) {
    techIssues.push({
      type: 'Social',
      severity: 'low',
      count: siteIssues.missingOG.length,
      desc: 'pages missing Open Graph tags (poor social sharing)',
    });
  }
  if (siteIssues.noH1.length > 0) {
    techIssues.push({
      type: 'H1',
      severity: 'high',
      count: siteIssues.noH1.length,
      desc: 'pages without H1 heading',
    });
  }
  if (siteIssues.noCTA.length > 0) {
    techIssues.push({
      type: 'CTA',
      severity: 'medium',
      count: siteIssues.noCTA.length,
      desc: 'pages without a clear call-to-action',
    });
  }

  // ── Build per-page detail cards (one card per actual affected page) ──────
  const pageDetails = [];

  // Helper to build what-to-do steps for each issue type — now with copy-pasteable code
  const whatToDoByType = {
    Mobile: (p, gsc) =>
      [
        `Add this tag to the <head> of ${p.path}:`,
        `<meta name="viewport" content="width=device-width, initial-scale=1">`,
        'CRITICAL — Google uses mobile-first indexing; without this tag, the page ranks poorly on mobile',
        gsc.keywords.length
          ? `This page ranks for: ${gsc.keywords.map((k) => `"${k.query}" (pos ${k.position.toFixed(1)}, ${k.impressions} imp)`).join(', ')}`
          : null,
        'Test at: search.google.com/test/mobile-friendly',
      ].filter(Boolean),
    Canonical: (p, gsc) =>
      [
        `Add this tag to the <head> of ${p.path}:`,
        `<link rel="canonical" href="${p.url}">`,
        'This tells Google which URL version is the "real" one — prevents duplicate content penalties',
        gsc.keywords.length
          ? `Page keywords: ${gsc.keywords.map((k) => `"${k.query}" (pos ${k.position.toFixed(1)})`).join(', ')}`
          : null,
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
        ogDesc =
          firstSentence.length <= 120
            ? firstSentence + '.'
            : el.metaDescription.substring(0, 120).trim() + '...';
      } else if (el.bodyTextPreview) {
        ogDesc = el.bodyTextPreview.substring(0, 120).trim() + '...';
      }
      const missing = [];
      const existing = [];
      if (!el.ogTitle) {
        missing.push('og:title');
      } else {
        existing.push('og:title');
      }
      if (!el.ogDescription) {
        missing.push('og:description');
      } else {
        existing.push('og:description');
      }
      if (!el.ogImage) {
        missing.push('og:image');
      } else {
        existing.push('og:image');
      }

      // Build ONE combined code block with all needed tags
      const tagLines = [];
      tagLines.push('<!-- Open Graph Tags -->');
      if (!el.ogTitle) {
        tagLines.push(`<meta property="og:title" content="${ogTitle}">`);
      }
      if (!el.ogDescription) {
        tagLines.push(
          `<meta property="og:description" content="${ogDesc || 'A brief, compelling description for social sharing'}">`
        );
      }
      if (!el.ogImage) {
        tagLines.push(
          '<meta property="og:image" content="https://yourdomain.com/images/og-' +
            (p.path || '').replace(/^\//, '').replace(/\//g, '-') +
            '.png">'
        );
      }
      tagLines.push(`<meta property="og:url" content="${p.url}">`);
      tagLines.push('<meta property="og:type" content="website">');
      const combinedBlock = tagLines.join('\n');

      const steps = [];
      // Current state
      if (existing.length) {
        steps.push(`Already present: ${existing.join(', ')}. Missing: ${missing.join(', ')}`);
      } else {
        steps.push(`Missing all Open Graph tags: ${missing.join(', ')}`);
      }

      // One combined code block
      steps.push('Add this to the <head> section — copy the entire block:');
      steps.push(combinedBlock);

      // Image guidance specific to this page
      if (!el.ogImage) {
        const pageSlug = (p.path || '').replace(/^\//, '').replace(/\//g, ' ').trim() || 'page';
        steps.push(
          `Create a 1200×630px sharing image for "${pageSlug}": use your brand colors, include the title "${ogTitle.substring(0, 50)}", and add your logo. Save as og-${pageSlug.replace(/\s+/g, '-')}.png`
        );
      }

      if (topKw) {
        steps.push(
          `This page's top keyword is "${topKw.query}" (pos ${topKw.position.toFixed(1)}, ${topKw.impressions} imp) — the OG title should include this naturally`
        );
      }
      if (gsc.totalImpressions) {
        steps.push(
          `${gsc.totalImpressions} search impressions — adding OG tags means shared links show rich previews instead of blank cards`
        );
      }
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
        topKw
          ? `Primary keyword: "${topKw.query}" (pos ${topKw.position.toFixed(1)}) — include it naturally in the H1`
          : null,
        "Each page should have exactly one H1. It should describe the page's main topic.",
        el.h2Count > 0
          ? `Page currently has ${el.h2Count} H2s but no H1 — the H1 should come before any H2s`
          : null,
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
      if (el.h1s?.[0]) {
        steps.push(`Page heading: "${el.h1s[0]}"`);
      }
      if (topKw) {
        steps.push(
          `Top keyword: "${topKw.query}" (pos ${topKw.position.toFixed(1)}) — ${gsc.totalImpressions || 0} impressions, ${gsc.totalClicks || 0} clicks`
        );
      }

      // Primary CTA — page-aware
      steps.push(`Add a primary CTA above the fold:`);
      steps.push(`<a href="${ctaHref}" class="cta-button">${ctaText}</a>`);

      // Secondary CTA
      steps.push('Add a secondary CTA after the main content:');
      const h3Text = pageTitle
        ? `Ready to ${ctaText.toLowerCase().replace('see ', '').replace('read ', '')}?`
        : 'Ready to take the next step?';
      steps.push(
        `<div class="cta-section"><h3>${h3Text}</h3><p>Brief value proposition here.</p><a href="${ctaHref}" class="cta-button">${ctaText}</a></div>`
      );

      if (gsc.totalImpressions > 20) {
        steps.push(
          `${gsc.totalImpressions} impressions but ${gsc.totalClicks || 0} clicks — a clear CTA helps convert visitors who find this page`
        );
      }
      return steps;
    },
  };

  // Flatten all issue types into per-page cards
  const issueMap = {
    Mobile: siteIssues.noViewport,
    Canonical: siteIssues.noCanonical,
    Social: siteIssues.missingOG,
    H1: siteIssues.noH1,
    CTA: siteIssues.noCTA,
  };

  // Page-specific problem descriptions instead of generic category labels
  const problemByType = {
    Mobile: (p) => `No viewport meta tag — this page is not mobile-friendly`,
    Canonical: (p) => `No canonical tag — Google may treat URL variants as duplicates`,
    Social: (p) => {
      const el = p.el || {};
      const missing = [];
      if (!el.ogTitle) {
        missing.push('og:title');
      }
      if (!el.ogDescription) {
        missing.push('og:description');
      }
      if (!el.ogImage) {
        missing.push('og:image');
      }
      return `Missing ${missing.join(', ')} — shared links show blank previews`;
    },
    H1: (p) => {
      const el = p.el || {};
      return el.h2Count > 0
        ? `No H1 heading (has ${el.h2Count} H2s — needs a primary heading)`
        : `No H1 heading — page has no heading hierarchy`;
    },
    CTA: (p) => {
      const el = p.el || {};
      return `No call-to-action detected (${el.wordCount || '?'} words of content, 0 CTA elements)`;
    },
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
        effortTime: computePageEffort({
          issueTypes: [
            issue.type === 'Mobile'
              ? 'add_viewport'
              : issue.type === 'Canonical'
                ? 'add_canonical'
                : issue.type === 'Social'
                  ? 'add_open_graph'
                  : issue.type === 'H1'
                    ? 'add_h1'
                    : 'add_call_to_action',
          ],
        }).label,
        projectedOutcome: `estimated +${Math.round(gsc.totalClicks * 0.2)} clicks/month`,
        ...(() => {
          const pc = computeConfidence({
            impressions: gsc.totalImpressions,
            pageCount: 1,
            scannedPages: 1,
            keywordCount: gsc.keywords.length,
            hasContentAudit: true,
            category: 'technical',
          });
          return { confidence: pc.percent, confidenceScore: pc.score, confidenceLabel: pc.label };
        })(),
        whatDoneLooksLike: buildDoneDescription({
          path: p.path || p.url?.replace(/^https?:\/\/[^/]+/, '') || '/',
          topKeyword: gsc.keywords[0]?.query,
          category: 'technical',
        }),
        reversibility: REVERSIBILITY.technical,
        requiresConfirmation: false,
      });
    }
  }

  const totalIssueCount = techIssues.reduce((s, i) => s + i.count, 0);

  return {
    id: 'insight-technical-seo',
    severity: techIssues.some((i) => i.severity === 'critical') ? 'high' : 'medium',
    title: `${totalIssueCount} Basic Site Problems Preventing Good Rankings`,
    why: `Your site has ${totalIssueCount} foundational problems that hurt rankings: ${techIssues.map((i) => `${i.count} ${i.desc}`).join('; ')}. These aren't advanced SEO tactics — they're basic requirements that every competitive site must have. Like showing up to a meeting without pants, these issues make you look unprofessional to Google.`,
    actions: techIssues.map((i) => `${i.type}: ${i.count} ${i.desc}`),
    evidence: `${totalIssueCount} issues across ${techIssues.length} categories: ${techIssues.map((i) => i.type).join(', ')}`,
    pageDetails,
    projectedOutcome: `estimated +${pageDetails.reduce((sum, p) => sum + Math.round(p.clicks * 0.2), 0)} clicks/month`,
    ...(() => {
      const ic = computeConfidence({
        impressions: pageDetails.reduce((s, p) => s + p.impressions, 0),
        pageCount: totalIssueCount,
        scannedPages: totalIssueCount,
        hasContentAudit: true,
        category: 'technical',
      });
      const ie = computeInsightEffort(
        pageDetails.map((p) => ({ minutes: parseInt(p.effortTime) || 5 }))
      );
      return {
        confidence: ic.percent,
        confidenceScore: ic.score,
        confidenceLabel: ic.label,
        effortTime: ie.label,
      };
    })(),
    whatDoneLooksLike: `These ${totalIssueCount} technical issues will be fixed, improving search rankings and user experience. Verify with Google URL Inspection.`,
    reversibility: REVERSIBILITY.technical,
    requiresConfirmation: false,
  };
}
