/**
 * Insight Engine — Competitive & intelligence insight builders.
 * Builds insights from SERP analysis, intent matching, and cross-platform data.
 */

import { capitalizeKeyword } from './insight-helpers.mjs';
import {
  REVERSIBILITY,
  computeConfidence,
  computePageEffort,
  computeInsightEffort,
  buildDoneDescription,
  EFFORT_BASELINES,
} from '../../config/insight-constants.mjs';

// ══════════════════════════════════════════════════════════════════════════
// Phase 17: Competitive & Intelligence Insight Builders
// ══════════════════════════════════════════════════════════════════════════

export function buildIntentMismatchCompetitiveInsight(intentData) {
  const mismatches = intentData.intentMismatches || [];
  const pageDetails = mismatches.slice(0, 5).map((m) => {
    const pagePath = m.page?.replace(/^https?:\/\/[^\/]+/, '') || m.page;
    const intent = (m.intent || '').toLowerCase();

    // Build intent-specific, surgical fix steps
    const whatToDo = [`"${m.query}" [${m.intent} intent] → ${pagePath}: ${m.mismatch}`];
    if (m.fix) {
      whatToDo.push(m.fix);
    }

    if (intent === 'transactional') {
      whatToDo.push('Searchers want to BUY. Your page needs above the fold:');
      whatToDo.push(
        '<div class="cta-hero"><h1>Product/Service Name</h1><p>One-line value prop</p><a href="#buy" class="btn">Start Free Trial / Buy Now</a><div class="trust">✓ Money-back guarantee ✓ Used by X customers</div></div>'
      );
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
    whatToDo.push(
      `Test: search "${m.query}" incognito, click the top 3 results — note what format/content they use that you don't`
    );

    return {
      url: m.page,
      path: pagePath,
      problem: `"${m.query}" [${m.intent}] → ${m.mismatch}`,
      whatToDo,
      effort: 'medium',
      effortTime: computePageEffort({ issueTypes: ['intentRewrite'], issueCount: 1 }).label,
      projectedOutcome: `estimated +${Math.round((m.clicks || 0) * 0.6)} clicks/month`,
      ...(() => {
        const pc = computeConfidence({
          impressions: m.impressions || 0,
          pageCount: 1,
          hasContentAudit: false,
          category: 'intent-mismatch',
        });
        return { confidence: pc.percent, confidenceScore: pc.score, confidenceLabel: pc.label };
      })(),
      whatDoneLooksLike: buildDoneDescription({
        path: pagePath,
        topKeyword: m.query,
        projectedClicks: Math.round((m.clicks || 0) * 0.6),
        category: 'content-depth',
      }),
      reversibility: REVERSIBILITY.content,
      requiresConfirmation: false,
    };
  });

  return {
    id: 'insight-intent-mismatches',
    severity: 'critical',
    title: `${mismatches.length} Pages Are Wasting Prime Search Positions`,
    why: `You rank well for ${mismatches.length} searches, but visitors bounce immediately because your pages don't match what they're actually looking for. Someone searching "buy X" lands on a blog post — they leave frustrated. These mismatches are your biggest traffic leak — good rankings that produce zero value.`,
    actions: mismatches.slice(0, 5).map((m) => `"${m.query}": ${m.explanation}`),
    evidence: `${mismatches.length} queries where page content type doesn't match search intent`,
    pageDetails,
    projectedOutcome: `estimated +${pageDetails.reduce((sum, p) => sum + Math.round(((p.problem || '').match(/(\d+)/)?.[1] || 0) * 0.6), 0)} clicks/month`,
    ...(() => {
      const ic = computeConfidence({
        pageCount: mismatches.length,
        hasContentAudit: false,
        category: 'intent-mismatch',
      });
      const ie = computeInsightEffort(
        pageDetails.map(() => ({ minutes: EFFORT_BASELINES.intentRewrite }))
      );
      return {
        confidence: ic.percent,
        confidenceScore: ic.score,
        confidenceLabel: ic.label,
        effortTime: ie.label,
      };
    })(),
    whatDoneLooksLike: `These ${mismatches.length} pages will match search intent expectations, converting more visitors into engaged users.`,
    reversibility: REVERSIBILITY.content,
    requiresConfirmation: false,
  };
}

export function buildSERPFeatureInsight(serpData, contentInsights, lookups) {
  const features = serpData.serpFeatures || [];
  const candidates = features.filter(
    (f) =>
      f.feature?.includes('candidate') ||
      f.feature?.includes('featured') ||
      f.feature?.includes('people')
  );
  const existing = features.filter((f) => !f.feature?.includes('candidate'));

  // Cross-reference with content audit: find pages WITH and WITHOUT schema
  const pagesWithSchema = [];
  const pagesWithoutSchema = [];
  if (contentInsights && Array.isArray(contentInsights)) {
    for (const ci of contentInsights) {
      const path = (ci.url || '').replace(/^https?:\/\/[^/]+/, '') || '/';
      if (ci.elements?.hasSchema) {
        pagesWithSchema.push({ url: ci.url, path, schemaTypes: ci.elements?.schemaTypes || [] });
      } else {
        pagesWithoutSchema.push({
          url: ci.url,
          path,
          title: ci.elements?.title || path,
          wordCount: ci.elements?.wordCount || 0,
          h2Count: ci.elements?.h2Count || 0,
        });
      }
    }
  }

  const pageDetails = features.slice(0, 5).map((f) => {
    const featureType = (f.feature || '').toLowerCase();
    const clicks = f.clicks || 0;
    const impressions = f.impressions || 0;
    const isSiteWide = f.keyword === '(site-wide)' || !f.keyword;

    // Build feature-type-specific, actionable steps
    const whatToDo = [];

    // Header: contextualize with real stats
    if (isSiteWide) {
      whatToDo.push(
        `${f.feature}: ${clicks} clicks from ${impressions} impressions across your site`
      );
    } else {
      whatToDo.push(
        `"${f.keyword}" — ${f.feature} opportunity${f.page ? ' on ' + (f.page?.replace(/^https?:\/\/[^\/]+/, '') || f.page) : ''}`
      );
    }
    if (f.opportunity) {
      whatToDo.push(f.opportunity);
    }

    // ── Feature-type-specific guidance ──
    if (featureType.includes('review_snippet') || featureType.includes('review')) {
      whatToDo.push('You already have review snippets working. To expand:');
      if (pagesWithoutSchema.length > 0) {
        const candidates = pagesWithoutSchema
          .filter(
            (p) =>
              p.path.match(/product|service|pricing|review|testimonial|case.study/i) ||
              p.wordCount > 300
          )
          .slice(0, 3);
        if (candidates.length > 0) {
          whatToDo.push(
            `Add Review/AggregateRating schema to these pages: ${candidates.map((p) => p.path).join(', ')}`
          );
          whatToDo.push(
            `<script type="application/ld+json">\n{"@context":"https://schema.org","@type":"Product","name":"${candidates[0].title}","aggregateRating":{"@type":"AggregateRating","ratingValue":"4.8","reviewCount":"12"}}\n</script>`
          );
        } else {
          whatToDo.push(
            `All ${pagesWithoutSchema.length} pages without schema: ${pagesWithoutSchema
              .slice(0, 3)
              .map((p) => p.path)
              .join(', ')} — add review schema where applicable`
          );
        }
      }
      whatToDo.push('Validate at: search.google.com/test/rich-results');
    } else if (featureType.includes('faq_rich_result') || featureType.includes('faq')) {
      whatToDo.push('FAQ rich results are working. To expand:');
      const infoPages = pagesWithoutSchema
        .filter((p) => p.h2Count >= 2 || p.wordCount > 400)
        .slice(0, 3);
      if (infoPages.length > 0) {
        whatToDo.push(
          `These pages have H2s/content that qualify for FAQ schema: ${infoPages.map((p) => p.path).join(', ')}`
        );
        whatToDo.push('Add FAQPage schema using the existing H2 headings as questions:');
        const samplePage = infoPages[0];
        whatToDo.push(
          `<script type="application/ld+json">\n{"@context":"https://schema.org","@type":"FAQPage","mainEntity":[{"@type":"Question","name":"[Your H2 question]","acceptedAnswer":{"@type":"Answer","text":"[Your answer]"}}]}\n</script>`
        );
      }
      whatToDo.push('Each FAQ dropdown takes ~2x more vertical space in search results');
    } else if (featureType.includes('rich_result') || featureType === 'rich') {
      whatToDo.push('Rich results active. To earn more:');
      if (pagesWithoutSchema.length > 0) {
        whatToDo.push(
          `${pagesWithoutSchema.length} pages have NO schema yet: ${pagesWithoutSchema
            .slice(0, 5)
            .map((p) => p.path)
            .join(', ')}`
        );
        whatToDo.push('Add the most appropriate schema type per page:');
        whatToDo.push('• Pages with H2 questions → FAQPage schema');
        whatToDo.push('• How-to/tutorial pages → HowTo schema');
        whatToDo.push('• Product/service pages → Product + AggregateRating schema');
        whatToDo.push('• Blog/article pages → Article schema');
      }
      if (pagesWithSchema.length > 0) {
        whatToDo.push(
          `Currently ${pagesWithSchema.length} pages have schema: ${pagesWithSchema
            .slice(0, 3)
            .map((p) => p.path)
            .join(', ')}`
        );
      }
      whatToDo.push('Validate all at: search.google.com/test/rich-results');
    } else if (featureType.includes('video')) {
      whatToDo.push('Video results appearing. To maximize:');
      whatToDo.push('1. Add VideoObject schema to every page with an embedded video');
      whatToDo.push(
        `<script type="application/ld+json">\n{"@context":"https://schema.org","@type":"VideoObject","name":"Video Title","description":"Brief description","thumbnailUrl":"https://example.com/thumb.jpg","uploadDate":"${new Date().toISOString().split('T')[0]}"}\n</script>`
      );
      whatToDo.push('2. Use eye-catching custom thumbnails (not auto-generated)');
      if (clicks === 0 && impressions > 0) {
        whatToDo.push(
          `${impressions} impressions but 0 clicks — your video titles/thumbnails aren't compelling enough. Rewrite video titles to include the search query and a benefit`
        );
      }
    } else if (featureType.includes('amp')) {
      whatToDo.push('AMP pages appearing in results:');
      if (clicks === 0 && impressions > 0) {
        whatToDo.push(
          `${impressions} impressions but 0 clicks from AMP — check that AMP page titles and descriptions match the canonical versions`
        );
        whatToDo.push('Verify AMP pages load correctly: search.google.com/test/amp');
      } else {
        whatToDo.push('Ensure all content-heavy pages have AMP versions for faster mobile loading');
      }
    } else if (featureType.includes('breadcrumb')) {
      whatToDo.push(
        'Breadcrumbs appearing in search — this improves click-through by showing site structure'
      );
      if (pagesWithoutSchema.length > 0) {
        whatToDo.push(
          `${pagesWithoutSchema.length} pages may not have breadcrumb schema: ${pagesWithoutSchema
            .slice(0, 3)
            .map((p) => p.path)
            .join(', ')}`
        );
        whatToDo.push(
          'Add BreadcrumbList schema to ensure consistent breadcrumb display across all pages'
        );
      }
    } else if (featureType.includes('sitelinks')) {
      whatToDo.push(
        'Sitelinks searchbox active — this is a strong domain authority signal from Google'
      );
      whatToDo.push(
        'No action needed on sitelinks — focus on other SERP features for click growth'
      );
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
    } else if (
      featureType.includes('featured-snippet') ||
      featureType.includes('featured_snippet')
    ) {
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
      whatToDo.push(
        `This is a ${f.feature} result type with ${impressions} impressions and ${clicks} clicks`
      );
      if (pagesWithoutSchema.length > 0) {
        whatToDo.push(
          `${pagesWithoutSchema.length} pages have no structured data — adding schema is the first step to earning more SERP features`
        );
      }
    }

    // Cross-reference context: how many pages have schema vs don't
    if (isSiteWide && pagesWithSchema.length + pagesWithoutSchema.length > 0) {
      const total = pagesWithSchema.length + pagesWithoutSchema.length;
      const coverage = ((pagesWithSchema.length / total) * 100).toFixed(0);
      whatToDo.push(
        `Schema coverage: ${pagesWithSchema.length}/${total} pages (${coverage}%) — ${pagesWithoutSchema.length} pages still need structured data`
      );
    }

    whatToDo.push('Monitor weekly in Google Search Console → Search Appearance report');

    return {
      url: f.page || (isSiteWide ? null : f.keyword),
      path: f.page
        ? f.page.replace(/^https?:\/\/[^\/]+/, '') || f.page
        : isSiteWide
          ? '(site-wide)'
          : f.keyword,
      problem: `[${f.feature}] ${isSiteWide ? clicks + ' clicks, ' + impressions + ' impressions' : 'opportunity for "' + f.keyword + '"'}`,
      whatToDo,
      effort: 'medium',
      effortTime: computePageEffort({ issueTypes: ['add_schema'], issueCount: 1 }).label,
      projectedOutcome: `estimated +${Math.round(clicks * 0.5)} clicks/month`,
      ...(() => {
        const pc = computeConfidence({
          impressions,
          pageCount: 1,
          hasContentAudit: pagesWithSchema.length + pagesWithoutSchema.length > 0,
          category: 'serp-features',
        });
        return { confidence: pc.percent, confidenceScore: pc.score, confidenceLabel: pc.label };
      })(),
      whatDoneLooksLike: buildDoneDescription({
        path: f.page ? f.page.replace(/^https?:\/\/[^\/]+/, '') || f.page : f.keyword,
        category: 'schema',
      }),
      reversibility: REVERSIBILITY.schema,
      requiresConfirmation: false,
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
    actions: features
      .slice(0, 5)
      .map(
        (f) =>
          `[${f.feature}] ${f.keyword === '(site-wide)' ? (f.clicks || 0) + ' clicks, ' + (f.impressions || 0) + ' imp' : '"' + f.keyword + '"'}: ${f.opportunity}`
      ),
    evidence: `${features.length} SERP feature opportunities. Schema coverage: ${pagesWithSchema.length}/${pagesWithSchema.length + pagesWithoutSchema.length} pages.`,
    pageDetails,
    projectedOutcome: `estimated +${Math.round(totalSerpClicks * 0.5)} clicks/month`,
    ...(() => {
      const ic = computeConfidence({
        impressions: totalSerpImpressions,
        pageCount: features.length,
        hasContentAudit: pagesWithSchema.length + pagesWithoutSchema.length > 0,
        category: 'serp-features',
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
    whatDoneLooksLike: `Your pages will display rich features in search results, targeting ~${Math.round(totalSerpClicks * 0.5)} additional clicks/month.`,
    reversibility: REVERSIBILITY.schema,
    requiresConfirmation: false,
  };
}

export function buildContentGapInsight(serpData) {
  const gaps = serpData.contentGaps || [];

  const pageDetails = gaps.slice(0, 5).map((g) => {
    const whatToDo = [
      `Content gap: "${g.query}" — ${g.explanation || 'competitors outrank you here'}`,
    ];
    if (g.recommendation) {
      whatToDo.push(g.recommendation);
    }

    // Keyword-specific content creation guidance
    const kw = g.query || '';
    const kwCap = capitalizeKeyword(kw);
    whatToDo.push(`Create or expand a page specifically targeting "${kw}" with this structure:`);
    whatToDo.push(
      `<h1>${kwCap}: Complete Guide</h1>\n<h2>What Is ${kwCap}?</h2>\n<h2>How ${kwCap} Works</h2>\n<h2>${kwCap} Best Practices</h2>\n<h2>${kwCap} Examples</h2>\n<h2>FAQ: ${kwCap}</h2>`
    );
    whatToDo.push(
      `Aim for 1,200+ words — cover the topic more comprehensively than current top 3 results`
    );
    whatToDo.push(
      `Search "${kw}" incognito — read the top 3 results and note what sections they cover. Your page must cover all of those PLUS add unique value (original data, expert insight, templates)`
    );
    whatToDo.push(
      'After publishing, add 3-5 internal links from your existing related pages to the new content'
    );

    return {
      url: g.page || g.query,
      path: g.page
        ? g.page.replace(/^https?:\/\/[^\/]+/, '') || g.page
        : `(create new page for "${g.query}")`,
      problem: g.explanation || `Competitors outranking for "${g.query}"`,
      whatToDo,
      effort: 'high',
      effortTime: computePageEffort({ wordGap: 1200 }).label,
      projectedOutcome: `estimated +${Math.round((g.impressions || 0) * 0.1)} clicks/month`,
      ...(() => {
        const pc = computeConfidence({
          impressions: g.impressions || 0,
          pageCount: 1,
          hasContentAudit: false,
          category: 'content-gaps',
        });
        return { confidence: pc.percent, confidenceScore: pc.score, confidenceLabel: pc.label };
      })(),
      whatDoneLooksLike: buildDoneDescription({
        path: g.page
          ? g.page.replace(/^https?:\/\/[^\/]+/, '') || g.page
          : `new page for "${g.query}"`,
        topKeyword: g.query,
        projectedClicks: Math.round((g.impressions || 0) * 0.1),
        category: 'content-depth',
      }),
      reversibility: REVERSIBILITY.content,
      requiresConfirmation: false,
    };
  });

  return {
    id: 'insight-content-gaps',
    severity: 'high',
    title: `${gaps.length} Topics Where Competitors Are Getting All the Traffic`,
    why: `You have ${gaps.length} search terms where competitors dominate completely — you're either not ranking or ranking way below them. This represents daily traffic you're losing to competitors who simply created better content. Every day you delay is another day of lost customers going to them instead of you.`,
    actions: gaps.slice(0, 5).map((g) => `"${g.query}": ${g.explanation}`),
    evidence: `${gaps.length} content gaps identified through competitive analysis`,
    pageDetails,
    projectedOutcome: `estimated +${pageDetails.reduce((sum, p) => sum + Math.round((p.impressions || 0) * 0.1), 0)} clicks/month`,
    ...(() => {
      const ic = computeConfidence({
        pageCount: gaps.length,
        hasContentAudit: false,
        category: 'content-gaps',
      });
      const ie = computeInsightEffort(pageDetails.map(() => computePageEffort({ wordGap: 1200 })));
      return {
        confidence: ic.percent,
        confidenceScore: ic.score,
        confidenceLabel: ic.label,
        effortTime: ie.label,
      };
    })(),
    whatDoneLooksLike: `These ${gaps.length} content gaps will be addressed with targeted pages, capturing traffic currently going to competitors.`,
    reversibility: REVERSIBILITY.content,
    requiresConfirmation: false,
  };
}

export function buildCrossPlatformInsight(serpData) {
  const gaps = serpData.crossPlatformGaps || [];

  const pageDetails = gaps.slice(0, 5).map((g) => {
    const gPos = Math.round(g.googlePosition || 0);
    const bPos = Math.round(g.bingPosition || 0);
    const whatToDo = [];

    if (g.gap === 'bing-better') {
      whatToDo.push(
        `"${g.query}" ranks #${bPos} on Bing but #${gPos} on Google — ${gPos - bPos} position gap`
      );
      whatToDo.push('Google likely wants DIFFERENT signals than Bing for this keyword:');
      whatToDo.push(
        '1. Google prioritizes E-E-A-T — add author bio, credentials, and "About" links'
      );
      whatToDo.push('2. Google rewards comprehensive content — expand to cover all subtopics');
      whatToDo.push('3. Check Google Search Console for any crawl or indexing issues on this page');
      whatToDo.push(
        '4. Get 2-3 quality backlinks from relevant sites (Google weighs links more than Bing)'
      );
    } else if (g.gap === 'google-better') {
      whatToDo.push(
        `"${g.query}" ranks #${gPos} on Google but #${bPos} on Bing — ${bPos - gPos} position gap`
      );
      whatToDo.push('Bing optimization opportunities:');
      whatToDo.push('1. Submit this page in Bing Webmaster Tools and request crawl');
      whatToDo.push('2. Add social sharing buttons — Bing weighs social signals heavily');
      whatToDo.push('3. Add multimedia (images, videos) — Bing favors rich media content');
      whatToDo.push(
        '4. Use exact keyword in title and H1 — Bing Prefers exact match more than Google'
      );
    } else {
      whatToDo.push(`"${g.query}" ranks on Bing (#${bPos}) but not tracked in Google`);
      whatToDo.push(
        '1. Submit the URL to Google Search Console → URL Inspection → Request Indexing'
      );
      whatToDo.push('2. Add the URL to your XML sitemap');
      whatToDo.push('3. Ensure internal links point to this page from indexed pages');
    }

    return {
      url: g.page || g.query,
      path: g.page ? g.page.replace(/^https?:\/\/[^\/]+/, '') || g.page : g.query,
      problem: g.explanation,
      whatToDo,
      effort: 'medium',
      effortTime: computePageEffort({ issueTypes: ['pageReview'], issueCount: 1 }).label,
      projectedOutcome: `estimated +${Math.round((g.impressions || 0) * 0.05)} clicks/month`,
      ...(() => {
        const pc = computeConfidence({
          impressions: g.impressions || 0,
          pageCount: 1,
          hasContentAudit: false,
          category: 'cross-platform',
        });
        return { confidence: pc.percent, confidenceScore: pc.score, confidenceLabel: pc.label };
      })(),
      whatDoneLooksLike: buildDoneDescription({
        path: g.page ? g.page.replace(/^https?:\/\/[^\/]+/, '') || g.page : g.query,
        topKeyword: g.query,
        category: 'content-depth',
      }),
      reversibility: REVERSIBILITY.content,
      requiresConfirmation: false,
    };
  });

  return {
    id: 'insight-cross-platform-gaps',
    severity: 'medium',
    title: `${gaps.length} Keywords Where You Rank Better on One Search Engine Than Another`,
    why: `${gaps.length} search terms show big ranking differences between Google and Bing. This reveals your strengths and weaknesses across search engines. Bing sends 6-12% of global search traffic — you're leaving money on the table by only optimizing for Google. Think of it as having a great product but only selling it in one store.`,
    actions: gaps.slice(0, 5).map((g) => g.explanation),
    evidence: `${gaps.length} keywords with 10+ position difference between Google and Bing`,
    pageDetails,
    projectedOutcome: `estimated +${pageDetails.reduce((sum, p) => sum + Math.round((p.impressions || 0) * 0.05), 0)} clicks/month`,
    ...(() => {
      const ic = computeConfidence({
        pageCount: gaps.length,
        hasContentAudit: false,
        category: 'cross-platform',
      });
      const ie = computeInsightEffort(
        pageDetails.map(() => ({ minutes: EFFORT_BASELINES.investigation }))
      );
      return {
        confidence: ic.percent,
        confidenceScore: ic.score,
        confidenceLabel: ic.label,
        effortTime: ie.label,
      };
    })(),
    whatDoneLooksLike: `These ${gaps.length} pages will rank consistently across Google and Bing, capturing additional traffic.`,
    reversibility: REVERSIBILITY.content,
    requiresConfirmation: false,
  };
}

export function buildIndexingInsight(indexingData) {
  const notIndexed = indexingData.summary?.notIndexed || 0;
  const issues = indexingData.issues || [];
  const changes = indexingData.changes || [];

  const pageDetails = issues.slice(0, 5).map((i) => {
    const reason = (i.reason || i.status || 'unknown').toLowerCase();
    const pagePath = i.url?.replace(/^https?:\/\/[^\/]+/, '') || i.url;

    // Reason-specific fix steps
    const whatToDo = [`${pagePath} is NOT indexed by Google — it gets zero search traffic`];

    if (reason.includes('noindex') || reason.includes('tag')) {
      whatToDo.push('A noindex meta tag or X-Robots-Tag header is blocking this page. Remove:');
      whatToDo.push('<meta name="robots" content="noindex"> ← delete this line');
      whatToDo.push('Also check HTTP response headers for X-Robots-Tag: noindex');
    } else if (
      reason.includes('robot') ||
      reason.includes('blocked') ||
      reason.includes('disallow')
    ) {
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
      whatToDo.push(
        `Reason: "${i.reason || i.status}" — check Google Search Console URL Inspection for details`
      );
      whatToDo.push(
        'Common fixes: remove noindex tags, unblock in robots.txt, fix broken pages, add canonical tags'
      );
    }

    whatToDo.push(
      'After fixing, request re-indexing via Google Search Console → URL Inspection → "Request Indexing"'
    );

    return {
      url: i.url,
      path: pagePath,
      problem: `Not indexed: ${i.reason || i.status}`,
      whatToDo,
      effort: reason.includes('noindex') || reason.includes('robot') ? 'low' : 'medium',
      effortTime: computePageEffort({
        issueTypes:
          reason.includes('noindex') || reason.includes('robot')
            ? ['canonicalAdd']
            : ['pageReview'],
      }).label,
      projectedOutcome: `estimated +${Math.round((i.impressions || 0) * 0.1)} clicks/month`,
      ...(() => {
        const pc = computeConfidence({
          impressions: i.impressions || 0,
          pageCount: 1,
          hasContentAudit: false,
          category: 'indexing',
        });
        return { confidence: pc.percent, confidenceScore: pc.score, confidenceLabel: pc.label };
      })(),
      whatDoneLooksLike: buildDoneDescription({ path: pagePath, category: 'indexing' }),
      reversibility: REVERSIBILITY.indexing,
      requiresConfirmation: false,
    };
  });

  return {
    id: 'insight-indexing-issues',
    severity: 'critical',
    title: `🚨 ${notIndexed} Pages Are Completely Invisible to Search Engines`,
    why: `${notIndexed} of your pages are NOT in Google's index — they get absolutely zero search traffic no matter how amazing the content is. This is like having a fantastic store but forgetting to put it in the phone book. All your other SEO efforts are wasted on these pages.`,
    actions: issues.slice(0, 5).map((i) => `${i.url}: ${i.reason || i.status}`),
    evidence: `${notIndexed} pages not indexed out of ${indexingData.inspected || 0} inspected`,
    pageDetails,
    projectedOutcome: `estimated +${pageDetails.reduce((sum, p) => sum + Math.round((p.impressions || 0) * 0.1), 0)} clicks/month`,
    ...(() => {
      const ic = computeConfidence({
        pageCount: issues.length,
        hasContentAudit: false,
        category: 'indexing',
      });
      const ie = computeInsightEffort(
        pageDetails.map((p) => computePageEffort({ issueTypes: ['canonicalAdd'] }))
      );
      return {
        confidence: ic.percent,
        confidenceScore: ic.score,
        confidenceLabel: ic.label,
        effortTime: ie.label,
      };
    })(),
    whatDoneLooksLike: `These ${notIndexed} pages will be eligible for Google indexing. Re-indexing typically takes 1–2 weeks.`,
    reversibility: REVERSIBILITY.indexing,
    requiresConfirmation: false,
  };
}

export function buildAnomalyInsight(anomalyData) {
  const anomalies = anomalyData.anomalies || [];
  const critical = anomalies.filter((a) => a.severity === 'critical');
  const warnings = anomalies.filter((a) => a.severity === 'warning');

  const pageDetails = anomalies.slice(0, 5).map((a) => {
    const metric = (a.metric || a.type || '').toLowerCase();
    const whatToDo = [];
    const change =
      a.currentValue !== undefined
        ? `Changed from ${a.previousValue} to ${a.currentValue}${a.changePercent ? ` (${a.changePercent > 0 ? '+' : ''}${a.changePercent}%)` : ''}`
        : null;

    whatToDo.push(`${a.severity?.toUpperCase()} anomaly: ${a.message || a.description}`);
    if (change) {
      whatToDo.push(change);
    }

    // Metric-specific investigation steps
    if (metric.includes('impression') || metric.includes('visibility')) {
      const direction = (a.changePercent || 0) < 0 ? 'dropped' : 'spiked';
      whatToDo.push(`Impressions ${direction} — this could mean:`);
      if (direction === 'dropped') {
        whatToDo.push('1. Check Google Search Console → Security & Manual Actions for penalties');
        whatToDo.push("2. Verify robots.txt hasn't accidentally blocked pages");
        whatToDo.push('3. Check if a recent deployment changed URLs or broke pages');
        whatToDo.push(
          '4. Search "Google algorithm update" + today\'s date — could be a broad update'
        );
      } else {
        whatToDo.push('1. Good sign — new keywords likely appearing. Check GSC for new query data');
        whatToDo.push('2. Create content to capitalize on this increased visibility');
      }
    } else if (metric.includes('click') || metric.includes('ctr')) {
      whatToDo.push('Click/CTR change detected:');
      whatToDo.push('1. Check if page titles or descriptions were recently changed');
      whatToDo.push(
        '2. Review whether competitors have added rich snippets that push you down visually'
      );
      whatToDo.push(
        '3. Check if your structured data is still valid (search.google.com/test/rich-results)'
      );
    } else if (metric.includes('position') || metric.includes('rank')) {
      whatToDo.push('Position change detected:');
      whatToDo.push(
        '1. Identify which specific pages/keywords shifted (check GSC Performance report)'
      );
      whatToDo.push('2. Review content freshness — has the content become outdated?');
      whatToDo.push('3. Check if competitors published new content in this space');
    } else {
      whatToDo.push('Investigation steps:');
      whatToDo.push('1. Check Google Search Console for manual actions or security issues');
      whatToDo.push('2. Review recent site changes (content edits, deployments, URL changes)');
      whatToDo.push(
        '3. Compare with industry-wide trends — is this you-specific or a broad change?'
      );
    }

    return {
      url: a.metric || a.type,
      path: a.metric || a.type,
      problem: a.message || a.description || `${a.type || 'Unknown'} anomaly detected`,
      whatToDo,
      effort: a.severity === 'critical' ? 'high' : 'medium',
      effortTime: computePageEffort({ issueTypes: ['investigation'], issueCount: 1 }).label,
      projectedOutcome: `estimated +${Math.round((a.currentValue || 0) * 0.1)} clicks/month`,
      ...(() => {
        const pc = computeConfidence({ hasContentAudit: false, category: 'anomaly' });
        return { confidence: pc.percent, confidenceScore: pc.score, confidenceLabel: pc.label };
      })(),
      whatDoneLooksLike:
        'Anomaly investigated and root cause identified — corrective action taken or monitoring in place.',
      reversibility: REVERSIBILITY.default,
      requiresConfirmation: false,
    };
  });

  return {
    id: 'insight-anomaly-alerts',
    severity: critical.length > 0 ? 'critical' : 'high',
    title: `⚡ ${anomalies.length} Sudden Changes in Your Search Performance`,
    why: `Your search metrics changed dramatically — ${critical.length} critical issues and ${warnings.length} warnings detected. This could mean Google updated their algorithm, a competitor made a big move, or something broke on your site. Like noticing your store's lights went out, these anomalies demand immediate attention before you lose more ground.`,
    actions: anomalies
      .slice(0, 5)
      .map((a) => `[${a.severity}] ${a.metric || a.type}: ${a.message || a.description}`),
    evidence: `${anomalies.length} anomalies: ${critical.length} critical, ${warnings.length} warning`,
    pageDetails,
    projectedOutcome: `estimated impact varies — requires investigation`,
    ...(() => {
      const ic = computeConfidence({
        pageCount: anomalies.length,
        hasContentAudit: false,
        category: 'anomaly',
      });
      const ie = computeInsightEffort(
        pageDetails.map(() => ({ minutes: EFFORT_BASELINES.investigation }))
      );
      return {
        confidence: ic.percent,
        confidenceScore: ic.score,
        confidenceLabel: ic.label,
        effortTime: ie.label,
      };
    })(),
    whatDoneLooksLike: `These ${anomalies.length} anomalies will be investigated and root causes addressed. Search performance will stabilise.`,
    reversibility: REVERSIBILITY.default,
    requiresConfirmation: false,
  };
}
