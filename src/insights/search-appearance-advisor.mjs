/**
 * Search Appearance Advisor
 *
 * Identifies rich result opportunities the site is missing by cross-referencing:
 *   1. Current search appearances from GSC data
 *   2. Content structure from the content audit (headings, lists, FAQ patterns)
 *   3. Schema markup already present on pages
 *   4. URL Inspection rich results data
 *
 * Rich result types and their CTR lift (industry benchmarks):
 *   - FAQ: +15-25% CTR
 *   - HowTo: +10-20% CTR
 *   - Product (review stars): +20-35% CTR
 *   - Breadcrumb: +5-10% CTR
 *   - Sitelinks search box: brand queries
 *   - Video: +15-30% CTR
 *   - Article: +5-15% CTR
 */

/** CTR lift benchmarks by rich result type */
const RICH_RESULT_CTR_LIFT = {
  FAQ: { min: 15, max: 25, description: 'FAQ Rich Result', schemaType: 'FAQPage' },
  HOWTO: { min: 10, max: 20, description: 'HowTo Rich Result', schemaType: 'HowTo' },
  PRODUCT: { min: 20, max: 35, description: 'Product Rich Result (Stars)', schemaType: 'Product' },
  REVIEW: { min: 15, max: 25, description: 'Review Rich Result', schemaType: 'Review' },
  BREADCRUMB: {
    min: 5,
    max: 10,
    description: 'Breadcrumb Navigation',
    schemaType: 'BreadcrumbList',
  },
  VIDEO: { min: 15, max: 30, description: 'Video Rich Result', schemaType: 'VideoObject' },
  ARTICLE: { min: 5, max: 15, description: 'Article Rich Result', schemaType: 'Article' },
  EVENT: { min: 10, max: 20, description: 'Event Rich Result', schemaType: 'Event' },
  RECIPE: { min: 20, max: 40, description: 'Recipe Rich Result', schemaType: 'Recipe' },
};

/** Content patterns that suggest a rich result opportunity */
const CONTENT_PATTERNS = {
  FAQ: {
    patterns: [
      /\bfaq\b/i,
      /frequently asked/i,
      /\bq\s*&\s*a\b/i,
      /^(what|how|why|when|where|can|does|is)\s/im,
    ],
    headingPatterns: [/^(q|question)[\s:.]/i, /\?$/],
  },
  HOWTO: {
    patterns: [
      /\bhow to\b/i,
      /step[s]?\s*\d/i,
      /\btutorial\b/i,
      /\bguide\b/i,
      /\binstructions?\b/i,
    ],
    headingPatterns: [/^step\s*\d/i, /^how to/i],
  },
  PRODUCT: {
    patterns: [/\bprice\b/i, /\breview[s]?\b/i, /\b(buy|purchase|order)\b/i, /\$\d+/],
    urlPatterns: [/\/product[s]?\//i, /\/shop\//i, /\/store\//i],
  },
  VIDEO: {
    patterns: [/\bvideo\b/i, /\byoutube\b/i, /\bwatch\b/i],
    embedPatterns: [/<iframe.*youtube/i, /<video/i],
  },
};

/**
 * @param {Object} consolidatedData - Output of consolidateData()
 * @param {Object} [options]
 * @param {Object} [options.contentAudit] - Content audit data with page structure
 * @param {Object} [options.indexingResults] - URL Inspection rich results
 * @returns {import('./insights-engine.mjs').InsightResult[]}
 */
export function detectSearchAppearanceOpportunities(consolidatedData, options = {}) {
  /** @type {import('./insights-engine.mjs').InsightResult[]} */
  const insights = [];
  const queries = consolidatedData?.gsc?.queries || consolidatedData?.queries || [];

  // ── 1. Analyze current search appearances ────────────────────────
  const searchAppearances = consolidatedData?.searchAppearances || [];
  const currentTypes = new Set(searchAppearances.map((sa) => sa.searchAppearance?.toUpperCase()));

  // ── 2. Check what the content audit reveals (page-level) ─────────
  const allAuditPages = options?.contentAudit?.pages || [];
  const auditPages = allAuditPages.filter(_isConfidenceEligible);
  const lowConfidenceExcludedCount = Math.max(0, allAuditPages.length - auditPages.length);
  const pageOpportunities = new Map(); // page → Set<richResultType>

  for (const page of auditPages) {
    const opps = new Set();
    const el = page.elements || page;
    const title = el.title || page.title || '';
    const metaDescription = el.metaDescription || page.metaDescription || '';
    const headings = [
      ...(el.h1s || []),
      ...(el.h2s || []),
      ...(el.h3s || []),
      ...(page.headings || []),
    ];
    const content = `${title} ${metaDescription} ${headings.join(' ')}`;

    // Check for FAQ pattern
    if (CONTENT_PATTERNS.FAQ.patterns.some((p) => p.test(content))) {
      opps.add('FAQ');
    }
    // Check for HowTo pattern
    if (CONTENT_PATTERNS.HOWTO.patterns.some((p) => p.test(content))) {
      opps.add('HOWTO');
    }
    // Check for Product pattern
    if (
      CONTENT_PATTERNS.PRODUCT.patterns.some((p) => p.test(content)) ||
      CONTENT_PATTERNS.PRODUCT.urlPatterns?.some((p) => p.test(page.url || ''))
    ) {
      opps.add('PRODUCT');
    }

    if (opps.size > 0) {
      pageOpportunities.set(page.url || page.page, opps);
    }
  }

  // ── 3. Build insights for missing rich result types ──────────────

  // Check for globally missing types
  const allQueriesWithFAQIntent = queries.filter((q) =>
    /^(what|how|why|when|where|can|does|is|should|will)\s/i.test(q.query)
  );
  const questionImpressions = allQueriesWithFAQIntent.reduce((s, q) => s + (q.impressions || 0), 0);

  if (
    !currentTypes.has('FAQ_PAGE') &&
    !currentTypes.has('RICH_RESULT') &&
    questionImpressions > 100
  ) {
    const avgCtrLift = (RICH_RESULT_CTR_LIFT.FAQ.min + RICH_RESULT_CTR_LIFT.FAQ.max) / 2 / 100;
    const projectedGain = Math.round(questionImpressions * avgCtrLift);

    insights.push({
      type: 'search-appearance',
      severity: projectedGain > 100 ? 'high' : 'medium',
      title: 'Add FAQ schema to question-answering pages',
      description: `You have ${allQueriesWithFAQIntent.length} question-type keywords generating ${questionImpressions.toLocaleString()} impressions. Adding FAQPage schema could boost CTR by ${RICH_RESULT_CTR_LIFT.FAQ.min}-${RICH_RESULT_CTR_LIFT.FAQ.max}%.`,
      data: {
        missingType: 'FAQ',
        questionKeywords: allQueriesWithFAQIntent.length,
        questionImpressions,
        ctrLift: `${RICH_RESULT_CTR_LIFT.FAQ.min}-${RICH_RESULT_CTR_LIFT.FAQ.max}%`,
        confidencePolicy: 'query-signals + high-medium-content-evidence',
        lowConfidenceExcludedCount,
        topQuestionKeywords: allQueriesWithFAQIntent.slice(0, 5).map((q) => q.query),
        schemaType: 'FAQPage',
        pagesWithFAQContent: [...pageOpportunities.entries()]
          .filter(([, types]) => types.has('FAQ'))
          .map(([url]) => url)
          .slice(0, 5),
      },
      suggestedAction: `Add FAQPage schema markup to pages that answer questions. Start with the pages ranking for question keywords.`,
      projectedImpact: projectedGain,
      agentAction: 'generate_schema:FAQPage',
    });
  }

  // Check for HowTo opportunities
  const howToQueries = queries.filter((q) => /^how (to|do|can|should)/i.test(q.query));
  const howToImpressions = howToQueries.reduce((s, q) => s + (q.impressions || 0), 0);

  if (!currentTypes.has('HOWTO') && howToImpressions > 50) {
    const avgCtrLift = (RICH_RESULT_CTR_LIFT.HOWTO.min + RICH_RESULT_CTR_LIFT.HOWTO.max) / 2 / 100;
    const projectedGain = Math.round(howToImpressions * avgCtrLift);

    insights.push({
      type: 'search-appearance',
      severity: projectedGain > 50 ? 'medium' : 'low',
      title: 'Add HowTo schema to tutorial/guide pages',
      description: `You rank for ${howToQueries.length} "how to" keywords with ${howToImpressions.toLocaleString()} impressions. HowTo schema could add step-by-step rich results.`,
      data: {
        missingType: 'HowTo',
        howToKeywords: howToQueries.length,
        howToImpressions,
        ctrLift: `${RICH_RESULT_CTR_LIFT.HOWTO.min}-${RICH_RESULT_CTR_LIFT.HOWTO.max}%`,
        confidencePolicy: 'query-signals + high-medium-content-evidence',
        lowConfidenceExcludedCount,
        topHowToKeywords: howToQueries.slice(0, 5).map((q) => q.query),
        schemaType: 'HowTo',
        pagesWithHowToContent: [...pageOpportunities.entries()]
          .filter(([, types]) => types.has('HOWTO'))
          .map(([url]) => url)
          .slice(0, 5),
      },
      suggestedAction: `Add HowTo schema to guide/tutorial pages with clear step-by-step instructions.`,
      projectedImpact: projectedGain,
      agentAction: 'generate_schema:HowTo',
    });
  }

  // ── 4. Existing rich results summary (informational) ─────────────
  if (searchAppearances.length > 0) {
    const typeBreakdown = {};
    for (const sa of searchAppearances) {
      const type = sa.searchAppearance || 'UNKNOWN';
      if (!typeBreakdown[type]) {
        typeBreakdown[type] = { impressions: 0, clicks: 0 };
      }
      typeBreakdown[type].impressions += sa.impressions || 0;
      typeBreakdown[type].clicks += sa.clicks || 0;
    }

    insights.push({
      type: 'search-appearance',
      severity: 'info',
      title: `Active: ${Object.keys(typeBreakdown).length} rich result type(s)`,
      description: `Your site appears with ${Object.keys(typeBreakdown).join(', ')} in search results. These rich results boost your click-through rate.`,
      data: {
        activeTypes: typeBreakdown,
        totalAppearanceImpressions: searchAppearances.reduce(
          (s, sa) => s + (sa.impressions || 0),
          0
        ),
      },
      suggestedAction:
        'Review each rich result type to ensure all eligible pages have the correct schema markup.',
      projectedImpact: 0,
    });
  }

  // ── 5. Organization/WebSite schema on homepage (entity declaration) ─────────
  // Without Organization or WebSite schema on the homepage, Google has no machine-readable
  // entity declaration for the site — blocking Knowledge Panel generation and AI engine citations.
  if (auditPages.length > 0) {
    const homePage = auditPages.reduce((best, page) => {
      const pathA = _normPagePath(page.url || '');
      const pathB = _normPagePath(best?.url || '');
      if (pathA === '/') {
        return page;
      }
      if (pathB === '/') {
        return best;
      }
      return pathA.length < pathB.length ? page : best;
    }, auditPages[0]);

    const homeSchemas = (homePage?.elements?.schemas || []).map((s) =>
      (s.type || '').toLowerCase()
    );
    const hasOrgOrWebsite = homeSchemas.some(
      (t) => t === 'organization' || t === 'website' || t === 'localbusiness'
    );

    if (!hasOrgOrWebsite) {
      insights.push({
        type: 'search-appearance',
        severity: 'high',
        title:
          'Homepage missing Organization or WebSite schema — entity not declared for Google Knowledge Graph',
        description:
          'The homepage has no Organization or WebSite JSON-LD schema. This is the minimum machine-readable ' +
          'entity declaration that Google requires to build a Knowledge Panel and that AI engines ' +
          '(Perplexity, ChatGPT, Grok) use when citing or describing your site. ' +
          'Without it, the site exists as an anonymous URL rather than a named entity.',
        data: {
          missingType: 'Organization + WebSite',
          homepageUrl: homePage.url,
          currentSchemas: homeSchemas,
          schemaType: 'Organization',
        },
        suggestedAction:
          'Add Organization and WebSite JSON-LD to the homepage <head>. Minimum fields: ' +
          '"@type": "Organization", "name", "url", "logo" (ImageObject), "sameAs" (array of verified profiles). ' +
          'Also add WebSite schema with "potentialAction": SearchAction for sitelinks search box eligibility.',
        projectedImpact: 0,
        agentAction: 'generate_schema:Organization',
      });
    }
  }

  return insights;
}

function _isConfidenceEligible(page) {
  const confidence = page?.extractionConfidence || page?.elements?.extractionConfidence;
  return !confidence || confidence === 'high' || confidence === 'medium';
}

function _normPagePath(url) {
  try {
    return new URL(url).pathname.replace(/\/+$/, '') || '/';
  } catch {
    return String(url).split('?')[0].replace(/\/+$/, '') || '/';
  }
}
