/**
 * Content Brief Generator
 *
 * Transforms content gaps and keyword opportunities into actionable
 * article blueprints that a writer can execute immediately.
 *
 * Inputs:
 *  - Keyword clusters (from keyword-clusters.mjs)
 *  - Content gaps (from serp-analyzer.mjs or opportunity-scorer.mjs)
 *  - Query-page mapping (from GSC)
 *  - Content audit (existing pages)
 *  - Intent classification (from keyword-intent.mjs)
 *  - PageSpeed data (performance constraints)
 *
 * Output per brief:
 *  - Target primary keyword + related keywords
 *  - 3 title options
 *  - Meta description draft
 *  - H2 outline (6-10 headings)
 *  - Word count target (based on topic / competitors)
 *  - Internal links to weave in (from/to)
 *  - Schema type to add
 *  - Business value score
 *  - Estimated traffic potential
 */

/**
 * Generate content briefs from consolidated analytics data.
 *
 * @param {object} consolidatedData - Consolidated analytics data
 * @param {object} [intelligence] - Deep analysis results (clusters, opportunities, trends)
 * @param {object} [intentAnalysis] - Keyword intent classification results
 * @param {object} [serpAnalysis] - SERP competitive analysis results
 * @param {object} [contentAudit] - Existing content audit data
 * @param {object} [options]
 * @returns {{ briefs: ContentBrief[], summary: BriefSummary }}
 */
export function generateContentBriefs(
  consolidatedData,
  intelligence = null,
  intentAnalysis = null,
  serpAnalysis = null,
  contentAudit = null,
  options = {}
) {
  const { maxBriefs = 10, siteUrl = '', aiEntities = null } = options;

  const gsc = consolidatedData?.gsc || {};
  const queries = gsc.queries || [];
  const pages = gsc.pages || [];
  const queryPageMap = gsc.queryPageMap || [];
  const clusters = intelligence?.clusters?.clusters || [];
  const opportunities = intelligence?.opportunities?.keywordOpportunities || [];
  const contentGaps = serpAnalysis?.contentGaps || [];
  const intents = intentAnalysis?.classifications || [];

  // Build lookup maps
  const queryIntentMap = buildIntentMap(intents);
  const existingPageUrls = new Set(pages.map((p) => p.page));
  const existingContentMap = buildContentMap(contentAudit);
  const queryMetricsMap = buildQueryMetricsMap(queries);

  // ── Find brief-worthy topics ──────────────────────────────────────
  const candidates = [];

  // Source 1: Content gaps — keywords with impressions but no/weak content
  for (const gap of contentGaps) {
    const query = gap.query || gap.keyword;
    if (!query) {
      continue;
    }
    const metrics = queryMetricsMap.get(query) || gap;
    candidates.push({
      source: 'content-gap',
      primaryKeyword: query,
      impressions: metrics.impressions || gap.impressions || 0,
      clicks: metrics.clicks || 0,
      position: metrics.position || gap.position || 50,
      intent: queryIntentMap.get(query) || null,
      relatedQueries: [],
      existingPage: gap.page || null,
      gapType: gap.type || 'missing',
    });
  }

  // Source 2: Keyword clusters without a clear pillar page
  for (const cluster of clusters) {
    const clusterQueries = cluster.queries || [];
    if (clusterQueries.length < 2) {
      continue;
    }

    // Check if there's already a strong page for this cluster
    const topQuery = clusterQueries[0]?.query || cluster.theme || '';
    const hasStrongPage = clusterQueries.some((q) => {
      const mapping = queryPageMap.find((m) => m.query === q.query);
      return mapping && mapping.position <= 5;
    });
    if (hasStrongPage) {
      continue;
    } // Already ranking well

    const totalImpressions = clusterQueries.reduce((s, q) => s + (q.impressions || 0), 0);
    const relatedQueries = clusterQueries.slice(1, 8).map((q) => q.query);

    candidates.push({
      source: 'cluster-gap',
      primaryKeyword: topQuery,
      impressions: totalImpressions,
      clicks: clusterQueries.reduce((s, q) => s + (q.clicks || 0), 0),
      position: clusterQueries[0]?.position || 20,
      intent: queryIntentMap.get(topQuery) || null,
      relatedQueries,
      existingPage: null,
      gapType: 'topic-authority',
      clusterTheme: cluster.theme || topQuery,
      clusterSize: clusterQueries.length,
      cannibalized: cluster.cannibalization?.detected || false,
    });
  }

  // Source 3: High-impression striking-distance keywords that could be upgraded with dedicated content
  for (const opp of opportunities) {
    if (opp.tier !== 'striking_distance' && opp.tier !== 'almost_page_one') {
      continue;
    }
    if (opp.impressions < 100) {
      continue;
    }

    // Skip if already covered
    if (candidates.some((c) => c.primaryKeyword === opp.query)) {
      continue;
    }

    candidates.push({
      source: 'opportunity',
      primaryKeyword: opp.query,
      impressions: opp.impressions || 0,
      clicks: opp.clicks || 0,
      position: opp.position || 15,
      intent: queryIntentMap.get(opp.query) || null,
      relatedQueries: [],
      existingPage: opp.page || null,
      gapType: opp.tier,
      potentialClicks: opp.potentialClicks || 0,
    });
  }

  // ── Score and rank candidates ─────────────────────────────────────
  const scored = candidates.map((c) => ({
    ...c,
    score: scoreBriefCandidate(c, queryIntentMap),
  }));

  scored.sort((a, b) => b.score - a.score);

  // ── Generate briefs for top candidates ────────────────────────────
  // Build per-keyword SERP data lookup for real competitor info
  const serpCompetitors = serpAnalysis?.competitorAnalysis || serpAnalysis?.competitors || {};

  // Build keyword → AI entities lookup from pre-fetched NER results
  const aiEntityMap = buildAiEntityMap(aiEntities);

  const briefs = scored.slice(0, maxBriefs).map((candidate, index) => {
    const kwSerpData = serpCompetitors[candidate.primaryKeyword] || null;
    const kwEntities = aiEntityMap.get(candidate.primaryKeyword.toLowerCase()) || null;
    return buildBrief(
      candidate,
      index + 1,
      queryPageMap,
      queries,
      existingContentMap,
      siteUrl,
      kwSerpData,
      kwEntities
    );
  });

  const summary = {
    totalCandidates: candidates.length,
    briefsGenerated: briefs.length,
    topicSources: {
      contentGaps: briefs.filter((b) => b.source === 'content-gap').length,
      clusterGaps: briefs.filter((b) => b.source === 'cluster-gap').length,
      opportunities: briefs.filter((b) => b.source === 'opportunity').length,
    },
    estimatedTotalTrafficPotential: briefs.reduce((s, b) => s + (b.trafficPotential || 0), 0),
    generatedAt: new Date().toISOString(),
  };

  return { briefs, summary };
}

// ─── AI Entity Lookup ───────────────────────────────────────────────────────

/**
 * Build a keyword→entities map from pre-fetched NER results.
 * Each NER result entry has `{ url, entities }` where `url` is the keyword text
 * that was submitted as a pseudo-page to the NER endpoint.
 */
function buildAiEntityMap(aiEntities) {
  const map = new Map();
  if (!Array.isArray(aiEntities)) {
    return map;
  }
  for (const entry of aiEntities) {
    const key = (entry.url || '').toLowerCase();
    if (key && Array.isArray(entry.entities)) {
      map.set(key, entry.entities);
    }
  }
  return map;
}

// ─── Scoring ────────────────────────────────────────────────────────────────

function scoreBriefCandidate(candidate, intentMap) {
  let score = 0;

  // Traffic potential (impressions × CTR opportunity)
  const expectedCTR = candidate.position <= 3 ? 0.05 : candidate.position <= 10 ? 0.15 : 0.25;
  score += candidate.impressions * expectedCTR * 0.4;

  // Business value from intent
  const intent = candidate.intent;
  if (intent) {
    const intentMultiplier =
      {
        transactional: 3.0,
        commercial: 2.5,
        informational: 1.0,
        navigational: 0.5,
      }[intent.intent?.toLowerCase()] || 1.0;
    score *= intentMultiplier;
  }

  // Cluster bonus (more keywords = more topical coverage)
  if (candidate.relatedQueries?.length > 3) {
    score *= 1.3;
  }

  // Already have some ranking = easier to improve
  if (candidate.position > 0 && candidate.position <= 20) {
    score *= 1.2;
  }

  // Cannibalization penalty (harder to tackle)
  if (candidate.cannibalized) {
    score *= 0.8;
  }

  return Math.round(score);
}

// ─── Brief Builder ──────────────────────────────────────────────────────────

function buildBrief(
  candidate,
  rank,
  queryPageMap,
  allQueries,
  existingContentMap,
  siteUrl,
  serpData,
  aiEntities
) {
  const { primaryKeyword, relatedQueries, impressions, clicks, position, intent, existingPage } =
    candidate;

  // Find related keywords from queries that share pages with the primary keyword
  const enhancedRelated = findRelatedKeywords(
    primaryKeyword,
    relatedQueries,
    queryPageMap,
    allQueries
  );

  // Generate the new brief structure (passes queryPageMap + serpData for real data)
  const brief = generateNewBriefStructure(
    primaryKeyword,
    enhancedRelated,
    impressions,
    position,
    intent,
    existingContentMap,
    siteUrl,
    queryPageMap,
    serpData,
    aiEntities
  );

  // Estimate traffic potential
  const trafficPotential = estimateTrafficPotential(impressions, position);

  return {
    rank,
    source: candidate.source,
    gapType: candidate.gapType,
    // Legacy fields for backward compatibility
    primaryKeyword,
    titles: [primaryKeyword], // Simple fallback
    outline:
      brief.recommendedStructure?.map((section) => ({
        heading: section,
        order: 1,
        targetKeywords: [primaryKeyword],
        estimatedWords: 200,
      })) || [],
    wordCountTarget: {
      minimum: 1500,
      target: 2000,
      maximum: 2500,
      reasoning: 'Content gap analysis',
    },
    internalLinks: brief.internalLinkingOpportunities || [],
    schemaType: 'Article',
    // New structure fields
    targetKeyword: primaryKeyword,
    searchVolume: Math.round(impressions * 0.1), // Rough estimate
    whatsRankingAboveYou: brief.whatsRankingAboveYou,
    yourAngle: brief.yourAngle,
    recommendedStructure: brief.recommendedStructure,
    entityConnections: brief.entityConnections,
    internalLinkingOpportunities: brief.internalLinkingOpportunities,
    trafficCeiling: brief.trafficCeiling,
    trafficPotential,
    currentMetrics: {
      impressions,
      clicks,
      position: Math.round(position * 10) / 10,
      existingPage,
    },
    intent: intent
      ? {
          type: intent.intent,
          confidence: intent.confidence,
          businessValue: intent.businessValue,
        }
      : null,
    clusterInfo: candidate.clusterTheme
      ? {
          theme: candidate.clusterTheme,
          size: candidate.clusterSize,
          cannibalized: candidate.cannibalized,
        }
      : null,
    score: candidate.score,
  };
}

// ─── New Brief Structure Generation ────────────────────────────────────────

function generateNewBriefStructure(
  primaryKeyword,
  relatedKeywords,
  impressions,
  position,
  intent,
  existingContentMap,
  siteUrl,
  queryPageMap,
  serpData,
  aiEntities
) {
  const intentType = intent?.intent?.toLowerCase() || 'informational';

  // Generate competitor analysis (uses real SERP data when available, falls back to queryPageMap)
  const whatsRankingAboveYou = generateCompetitorAnalysis(
    primaryKeyword,
    position,
    serpData,
    queryPageMap
  );

  // Generate unique angle
  const yourAngle = generateUniqueAngle(primaryKeyword, intentType, relatedKeywords);

  // Generate specific structure (keyword-aware, not generic templates)
  const recommendedStructure = generateSpecificStructure(
    primaryKeyword,
    intentType,
    relatedKeywords
  );

  // Generate entity connections (using AI NER entities when available, falls back to heuristic)
  const entityConnections = generateEntityConnections(
    primaryKeyword,
    intentType,
    relatedKeywords,
    aiEntities
  );

  // Generate internal linking opportunities (uses real page data)
  const internalLinkingOpportunities = generateInternalLinking(
    primaryKeyword,
    relatedKeywords,
    queryPageMap,
    existingContentMap,
    siteUrl
  );

  // Calculate traffic ceiling
  const trafficCeiling = calculateTrafficCeiling(impressions, position);

  return {
    whatsRankingAboveYou,
    yourAngle,
    recommendedStructure,
    entityConnections,
    internalLinkingOpportunities,
    trafficCeiling,
  };
}

function generateCompetitorAnalysis(keyword, position, serpData, queryPageMap) {
  // Use real SERP data if available (from serp-analyzer.mjs)
  if (serpData?.competitors?.length) {
    return serpData.competitors.slice(0, 5).map((comp) => {
      const domain = comp.domain || comp.name || 'unknown';
      const reason = comp.advantage || comp.reason || `ranks at position ${comp.position || '?'}`;
      return `${domain} — ${reason}`;
    });
  }

  // Use queryPageMap to find which of YOUR pages compete for this keyword and related terms
  const competingPages = [];
  if (queryPageMap && typeof queryPageMap === 'object') {
    const kwLower = keyword.toLowerCase();
    for (const [query, pages] of Object.entries(queryPageMap)) {
      if (query.toLowerCase().includes(kwLower) || kwLower.includes(query.toLowerCase())) {
        for (const page of Array.isArray(pages) ? pages : []) {
          const url = typeof page === 'string' ? page : page?.page || page?.url;
          if (url && !competingPages.some((p) => p.url === url)) {
            const pos = typeof page === 'object' ? page.position || page.avgPosition : null;
            competingPages.push({ url, position: pos });
          }
        }
      }
    }
  }

  const posRange = position <= 10 ? 'page 1' : position <= 20 ? 'page 2' : 'page 3+';
  const analysis = [`Currently at ${posRange} (position ${Math.round(position)}) for "${keyword}"`];

  if (competingPages.length > 1) {
    analysis.push(
      `${competingPages.length} of your pages rank for this keyword or variants — review for potential cannibalization`
    );
    const urls = competingPages.slice(0, 3).map((p) => {
      const path = p.url.replace(/^https?:\/\/[^/]+/, '') || '/';
      return p.position ? `${path} (pos ${Math.round(p.position)})` : path;
    });
    analysis.push(`Competing pages: ${urls.join(', ')}`);
  } else if (competingPages.length === 0 && position > 20) {
    analysis.push(
      'No existing page is strongly targeting this keyword — a dedicated page could capture this traffic'
    );
  }

  if (position > 3) {
    analysis.push(
      'Top-ranking pages likely have stronger topical depth and backlink profiles — consider comprehensive content that covers subtopics competitors miss'
    );
  }

  return analysis;
}

function generateUniqueAngle(keyword, intentType, relatedKeywords) {
  const kw = keyword.toLowerCase();
  const related = (relatedKeywords || [])
    .map((r) => (typeof r === 'string' ? r : r.query || r.keyword || ''))
    .filter(Boolean);

  // Extract topic modifiers from related keywords to find a specific angle
  const modifiers = related
    .flatMap((r) => r.toLowerCase().split(/\s+/))
    .filter((w) => w.length > 3 && !kw.includes(w))
    .reduce((acc, w) => {
      acc[w] = (acc[w] || 0) + 1;
      return acc;
    }, {});

  // Find the most common modifier theme (appears in 2+ related keywords)
  const topModifiers = Object.entries(modifiers)
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([word]) => word);

  // Build a specific angle using the keyword + modifier context
  if (topModifiers.length >= 2) {
    const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
    return `Your audience is searching for "${keyword}" alongside themes like ${topModifiers.slice(0, 2).map(cap).join(' and ')}. Cover their intersection — most competitors treat them separately.`;
  }

  if (related.length >= 3) {
    return `Cover the topic from ${related.length} angles people actually search for: ${related
      .slice(0, 3)
      .map((r) => `"${r}"`)
      .join(', ')}. This breadth is what none of the current top results provide.`;
  }

  // Intent-specific but keyword-aware fallbacks
  const angles = {
    transactional: `People searching "${keyword}" are ready to act — focus on real pricing data, implementation timelines, and ROI metrics that close the decision gap`,
    commercial: `Searchers comparing options around "${keyword}" need specifics — cost breakdowns, feature matrices, and honest pros/cons that generic reviews skip`,
    informational: `For "${keyword}", readers want depth that AI-generated overviews can't match — original data, first-hand experience, or a unique framework`,
    navigational: `Be the definitive reference for "${keyword}" — aggregate official docs, community solutions, and advanced use cases in one place`,
  };

  return angles[intentType] || angles.informational;
}

function generateSpecificStructure(keyword, intentType, relatedKeywords) {
  const kw = keyword.toLowerCase();
  const related = (relatedKeywords || [])
    .map((r) => (typeof r === 'string' ? r : r.query || r.keyword || ''))
    .filter(Boolean);
  const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  // Detect query pattern to pick the right structure shape
  const isComparison = /\bvs\.?\b|versus|compared?\s+to|difference\b/.test(kw);
  const isHowTo = /^how\s+(to|do|does|can|should)\b/.test(kw);
  const isWhatIs = /^what\s+(is|are|does)\b/.test(kw);
  const isList = /^(best|top\s+\d+|\d+\s+(?:best|top|ways|tips|tools))\b/.test(kw);
  const isWho = /^who\s/.test(kw);

  // Comparison queries ("X vs Y")
  if (isComparison) {
    const parts = kw.split(/\s+(?:vs\.?|versus|compared?\s+to)\s+/);
    const a = capitalize(parts[0]?.trim() || 'Option A');
    const b = capitalize(parts[1]?.trim() || 'Option B');
    return [
      `What is ${a}? (Core Concepts)`,
      `What is ${b}? (Core Concepts)`,
      `${a} vs ${b}: Key Differences`,
      'Feature-by-Feature Comparison Table',
      `When to Choose ${a} Over ${b} (and Vice Versa)`,
      `Real-World Use Cases & Recommendations`,
    ];
  }

  // How-to queries
  if (isHowTo) {
    return [
      `${capitalize(keyword)}: Quick Answer`,
      'Prerequisites & What You Need',
      'Step-by-Step Process',
      'Common Mistakes to Avoid',
      related.length > 0
        ? `Related: ${related.slice(0, 3).map(capitalize).join(', ')}`
        : 'Advanced Tips & Optimization',
      'FAQ & Troubleshooting',
    ];
  }

  // "What is" definition queries
  if (isWhatIs) {
    return [
      `${capitalize(keyword)}: Definition`,
      'How It Works (Explained Simply)',
      'Why It Matters for Your Business',
      'Practical Examples & Use Cases',
      related.length > 0
        ? `Related Concepts: ${related.slice(0, 3).map(capitalize).join(', ')}`
        : 'Key Benefits & Limitations',
      'Getting Started & Next Steps',
    ];
  }

  // "Best X" / list queries
  if (isList) {
    return [
      `How We Evaluated (Selection Criteria)`,
      `Top Picks: ${capitalize(keyword)}`,
      'Detailed Comparison Table',
      'Best for Different Use Cases',
      'What to Look For When Choosing',
      'Our Recommendation',
    ];
  }

  // "Who uses/does" queries
  if (isWho) {
    return [
      `${capitalize(keyword)}: Overview`,
      'Notable Companies & Organizations',
      'Industry Breakdown by Sector',
      'Why They Chose It (Decision Factors)',
      'Case Studies & Results',
      'How to Evaluate It for Your Needs',
    ];
  }

  // Intent-based fallbacks (still better — use keyword in headings)
  const intentStructures = {
    transactional: [
      `${capitalize(keyword)}: What You Need to Know Before Buying`,
      'Pricing & Plan Comparison',
      'Implementation Requirements',
      'Integration & Compatibility',
      'ROI Expectations & Success Metrics',
      'How to Get Started',
    ],
    commercial: [
      `${capitalize(keyword)}: Market Overview`,
      'Key Features Compared',
      'Pricing Analysis',
      'Pros & Cons',
      related.length > 0
        ? `Alternatives: ${related.slice(0, 3).map(capitalize).join(', ')}`
        : 'Alternative Options',
      'Our Verdict',
    ],
    informational: [
      `What is ${capitalize(keyword)}?`,
      'How It Works',
      `Best Practices for ${capitalize(keyword)}`,
      'Common Challenges & How to Solve Them',
      related.length > 0
        ? `Related Topics: ${related.slice(0, 3).map(capitalize).join(', ')}`
        : 'Advanced Considerations',
      'Key Takeaways & Next Steps',
    ],
    navigational: [
      `${capitalize(keyword)}: Getting Started`,
      'Core Features Overview',
      'Setup & Configuration Guide',
      'Tips for Power Users',
      'Troubleshooting Common Issues',
      'Support & Community Resources',
    ],
  };

  return intentStructures[intentType] || intentStructures.informational;
}

function generateEntityConnections(keyword, intentType, relatedKeywords, aiEntities) {
  // ── Use AI NER entities when available ────────────────────────────
  if (aiEntities?.length) {
    const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
    const seen = new Set();
    const result = [];
    for (const entity of aiEntities) {
      const text = (entity.text || '').trim();
      const key = text.toLowerCase();
      if (!text || seen.has(key)) {
        continue;
      }
      seen.add(key);
      result.push(cap(text));
    }
    if (result.length > 0) {
      return result.slice(0, 6);
    }
    // Fall through to heuristic if AI returned empty after dedup
  }

  // ── Heuristic fallback ────────────────────────────────────────────
  const kw = keyword.toLowerCase();
  const stopWords = new Set([
    'what',
    'how',
    'when',
    'where',
    'which',
    'best',
    'this',
    'that',
    'with',
    'from',
    'your',
    'does',
    'about',
    'like',
    'good',
    'need',
    'make',
    'work',
    'more',
    'most',
    'just',
    'very',
    'also',
    'than',
    'them',
    'then',
    'into',
    'over',
    'only',
  ]);
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  // Extract multi-word entities from the keyword (2-3 word noun phrases)
  const kwWords = kw.split(/\s+/).filter((w) => w.length > 2 && !stopWords.has(w));
  const keyEntities = [];
  // Extract bigrams as potential entities
  for (let i = 0; i < kwWords.length - 1; i++) {
    keyEntities.push(cap(kwWords[i]) + ' ' + cap(kwWords[i + 1]));
  }
  // Also keep individual significant words
  for (const w of kwWords) {
    if (w.length > 4) {
      keyEntities.push(cap(w));
    }
  }

  // Mine related keywords for entity phrases not in the primary keyword
  const related = (relatedKeywords || [])
    .map((r) => (typeof r === 'string' ? r : r.query || r.keyword || ''))
    .filter(Boolean);
  const relatedEntities = [];
  for (const rel of related.slice(0, 10)) {
    const relWords = rel
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length > 3 && !stopWords.has(w) && !kw.includes(w));
    for (const w of relWords) {
      relatedEntities.push(cap(w));
    }
  }

  // Count frequency of related entities and pick most common
  const entityFreq = {};
  for (const e of relatedEntities) {
    entityFreq[e] = (entityFreq[e] || 0) + 1;
  }
  const topRelatedEntities = Object.entries(entityFreq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([e]) => e);

  // Combine: keyword-derived entities + frequent related entities (deduplicated)
  const allEntities = [...new Set([...keyEntities.slice(0, 3), ...topRelatedEntities])];

  if (allEntities.length === 0) {
    // Fallback to intent-based entities
    const contextEntities = {
      transactional: ['Pricing', 'ROI', 'Implementation'],
      commercial: ['Feature Comparison', 'User Reviews', 'Market Position'],
      informational: ['Concepts', 'Best Practices', 'Use Cases'],
      navigational: ['Documentation', 'Configuration', 'API Reference'],
    };
    return contextEntities[intentType] || contextEntities.informational;
  }

  return allEntities.slice(0, 6);
}

function generateInternalLinking(
  primaryKeyword,
  relatedKeywords,
  queryPageMap,
  existingContentMap,
  siteUrl
) {
  // Use the real internal link finder that checks actual site pages
  const result = findInternalLinkOpportunities(
    primaryKeyword,
    relatedKeywords || [],
    queryPageMap || [],
    existingContentMap,
    siteUrl
  );

  const links = [];
  for (const link of result.linkFrom || []) {
    links.push(`${link.path} — link FROM this page (anchor: "${link.anchorText}")`);
  }
  for (const link of result.linkTo || []) {
    links.push(`${link.path} — link TO this page (${link.reason || 'related content'})`);
  }

  if (links.length === 0) {
    links.push(
      'No existing pages found to link from/to. Consider creating hub content to establish topical clusters.'
    );
  }

  return links;
}

function calculateTrafficCeiling(impressions, position) {
  const positionMultipliers = {
    5: 0.08, // 8% CTR at position 5
    3: 0.12, // 12% CTR at position 3
    1: 0.18, // 18% CTR at position 1
  };

  return {
    position5: Math.round(impressions * (positionMultipliers[5] || 0.08)),
    position3: Math.round(impressions * (positionMultipliers[3] || 0.12)),
    position1: Math.round(impressions * (positionMultipliers[1] || 0.18)),
  };
}

// ─── Title Generation ───────────────────────────────────────────────────────

function generateTitleOptions(keyword, intent, relatedKeywords) {
  const year = new Date().getFullYear();
  const kw = capitalize(keyword);
  const intentType = intent?.intent?.toLowerCase() || 'informational';

  const templates = {
    transactional: [
      `Best ${kw}: Top Picks for ${year}`,
      `${kw} — Compare Prices & Features [${year}]`,
      `Where to Get the Best ${kw} (Expert Tested)`,
    ],
    commercial: [
      `${kw}: Complete Buyer's Guide [${year}]`,
      `${kw} Review — Is It Worth It?`,
      `Top 10 ${kw} Options Compared (${year})`,
    ],
    informational: [
      `${kw}: The Complete Guide [${year}]`,
      `What Is ${kw}? Everything You Need to Know`,
      `How to ${kw}: A Step-by-Step Guide`,
    ],
    navigational: [
      `${kw} — Official Guide & Resources`,
      `Getting Started with ${kw}`,
      `${kw}: Quick Start Guide`,
    ],
  };

  return templates[intentType] || templates.informational;
}

// ─── Meta Description ───────────────────────────────────────────────────────

function generateMetaDescription(keyword, intent) {
  const intentType = intent?.intent?.toLowerCase() || 'informational';
  const year = new Date().getFullYear();

  const templates = {
    transactional: `Looking for the best ${keyword}? Compare top options, prices, and features. Updated for ${year} with expert recommendations.`,
    commercial: `Our comprehensive ${keyword} guide covers everything you need to decide. Reviews, comparisons, and expert insights for ${year}.`,
    informational: `Learn everything about ${keyword} in this complete guide. Step-by-step instructions, examples, and expert tips for ${year}.`,
    navigational: `Your complete resource for ${keyword}. Find guides, documentation, and everything you need to get started.`,
  };

  const desc = templates[intentType] || templates.informational;
  return desc.substring(0, 155);
}

// ─── Outline Generation ─────────────────────────────────────────────────────

function generateOutline(keyword, relatedKeywords, intent) {
  const intentType = intent?.intent?.toLowerCase() || 'informational';

  // Base outline structure by intent
  const baseOutline = {
    transactional: [
      `What to Look for in ${capitalize(keyword)}`,
      `Top ${capitalize(keyword)} Options`,
      `Feature Comparison`,
      `Pricing & Value Analysis`,
      `How to Choose the Right Option`,
      `Frequently Asked Questions`,
    ],
    commercial: [
      `What Is ${capitalize(keyword)}?`,
      `Key Features & Benefits`,
      `How ${capitalize(keyword)} Compares to Alternatives`,
      `Real-World Use Cases`,
      `Pros and Cons`,
      `Who Should Consider ${capitalize(keyword)}?`,
      `Frequently Asked Questions`,
    ],
    informational: [
      `What Is ${capitalize(keyword)}?`,
      `Why ${capitalize(keyword)} Matters`,
      `How ${capitalize(keyword)} Works`,
      `Step-by-Step Guide`,
      `Common Mistakes to Avoid`,
      `Best Practices & Tips`,
      `Frequently Asked Questions`,
    ],
    navigational: [
      `Getting Started with ${capitalize(keyword)}`,
      `Key Features Overview`,
      `How to Set Up ${capitalize(keyword)}`,
      `Configuration Guide`,
      `Troubleshooting Common Issues`,
      `Next Steps & Resources`,
    ],
  };

  const outline = [...(baseOutline[intentType] || baseOutline.informational)];

  // Inject related keyword topics as additional sections
  const topRelated = relatedKeywords
    .filter((rk) => !outline.some((h) => h.toLowerCase().includes(rk.toLowerCase())))
    .slice(0, 3);

  for (const rk of topRelated) {
    // Insert before FAQ (second-to-last position)
    const faqIdx = outline.findIndex((h) => h.toLowerCase().includes('frequently'));
    const insertIdx = faqIdx >= 0 ? faqIdx : outline.length;
    outline.splice(insertIdx, 0, capitalize(rk));
  }

  return outline.map((heading, i) => ({
    order: i + 1,
    heading,
    targetKeywords: i === 0 ? [keyword] : relatedKeywords.slice(i - 1, i + 1).filter(Boolean),
    estimatedWords: i === 0 ? 200 : 150,
  }));
}

// ─── Word Count Estimation ──────────────────────────────────────────────────

function estimateWordCount(intent, relatedCount) {
  const intentType = intent?.intent?.toLowerCase() || 'informational';

  const baseCounts = {
    transactional: 1500,
    commercial: 2000,
    informational: 2500,
    navigational: 1000,
  };

  const base = baseCounts[intentType] || 2000;
  // More related keywords = broader topic = more content needed
  const topicBreadth = Math.min(relatedCount * 100, 1500);

  return {
    minimum: base,
    target: base + topicBreadth,
    maximum: base + topicBreadth + 1000,
    reasoning: `${intentType} intent content + ${relatedCount} related subtopics`,
  };
}

// ─── Internal Linking ───────────────────────────────────────────────────────

function findInternalLinkOpportunities(
  keyword,
  relatedKeywords,
  queryPageMap,
  existingContentMap,
  siteUrl
) {
  const links = { from: [], to: [] };

  // Find existing pages that rank for related keywords — link FROM them
  const allKeywords = [keyword, ...relatedKeywords];
  const linkedFrom = new Set();

  for (const kw of allKeywords) {
    const mappings = queryPageMap.filter((m) => m.query === kw || m.query?.includes(kw));
    for (const mapping of mappings) {
      if (linkedFrom.has(mapping.page)) {
        continue;
      }
      linkedFrom.add(mapping.page);

      links.from.push({
        page: mapping.page,
        path: mapping.page.replace(/^https?:\/\/[^/]+/, '') || '/',
        anchorText: kw,
        reason: `This page ranks for "${kw}" — add a contextual link to the new article`,
        metrics: {
          clicks: mapping.clicks || 0,
          impressions: mapping.impressions || 0,
        },
      });
    }
  }

  // Find pages to link TO from the new article (high-authority related pages)
  for (const [url, content] of existingContentMap.entries()) {
    if (linkedFrom.has(url)) {
      continue;
    }

    // Check if this page covers a related topic
    const title = (content.title || '').toLowerCase();
    const isRelated = allKeywords.some((kw) => title.includes(kw.toLowerCase()));
    if (isRelated) {
      links.to.push({
        page: url,
        path: url.replace(/^https?:\/\/[^/]+/, '') || '/',
        anchorText: content.title || url,
        reason: `Related content — link to establish topical cluster`,
      });
    }
  }

  // Sort by authority (clicks)
  links.from.sort((a, b) => (b.metrics?.clicks || 0) - (a.metrics?.clicks || 0));

  return {
    linkFrom: links.from.slice(0, 5),
    linkTo: links.to.slice(0, 5),
    totalOpportunities: links.from.length + links.to.length,
  };
}

// ─── Schema Recommendation ─────────────────────────────────────────────────

function recommendSchema(keyword, intent, outline) {
  const intentType = intent?.intent?.toLowerCase() || 'informational';
  const hasFAQ = outline.some(
    (h) =>
      h.heading?.toLowerCase().includes('faq') || h.heading?.toLowerCase().includes('frequently')
  );
  const hasHowTo = outline.some(
    (h) => h.heading?.toLowerCase().includes('step') || h.heading?.toLowerCase().includes('how to')
  );

  const schemas = [];

  // Always recommend Article schema
  schemas.push({
    type: 'Article',
    subtype: intentType === 'informational' ? 'Article' : 'Review',
    priority: 'required',
    reason: 'Base schema for all content — helps Google understand the article type',
  });

  // FAQ schema if outline has FAQ section
  if (hasFAQ) {
    schemas.push({
      type: 'FAQPage',
      priority: 'high',
      reason:
        'FAQ section detected — FAQPage schema can earn rich snippet with expandable questions in SERP',
    });
  }

  // HowTo schema for step-by-step content
  if (hasHowTo) {
    schemas.push({
      type: 'HowTo',
      priority: 'high',
      reason:
        'Step-by-step content detected — HowTo schema enables rich step-by-step display in search',
    });
  }

  // Product/Review schema for commercial/transactional
  if (intentType === 'transactional' || intentType === 'commercial') {
    schemas.push({
      type: 'Product',
      priority: 'high',
      reason: 'Commercial intent — Product schema enables star ratings and price display in SERP',
    });
  }

  // BreadcrumbList (always useful)
  schemas.push({
    type: 'BreadcrumbList',
    priority: 'medium',
    reason: 'Helps Google understand site structure — shows breadcrumb trail in SERP',
  });

  return schemas;
}

// ─── Traffic Potential Estimation ───────────────────────────────────────────

function estimateTrafficPotential(impressions, currentPosition) {
  // If we can reach position 1-3, what clicks can we expect?
  const targetCTR = 0.15; // ~15% CTR for position 2-3 average
  const currentCTR = getEstimatedCTR(currentPosition);

  // Potential = impressions × (targetCTR - currentCTR)
  const potential = Math.round(impressions * (targetCTR - currentCTR));
  return Math.max(0, potential);
}

function getEstimatedCTR(position) {
  const curve = [0.316, 0.241, 0.186, 0.108, 0.078, 0.063, 0.051, 0.041, 0.032, 0.031];
  if (position <= 0) {
    return 0;
  }
  if (position <= 10) {
    return curve[Math.round(position) - 1] || 0.03;
  }
  if (position <= 20) {
    return 0.021;
  }
  return 0.005;
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function buildIntentMap(intents) {
  const map = new Map();
  for (const item of intents) {
    if (item.query) {
      map.set(item.query, item);
    }
  }
  return map;
}

function buildContentMap(contentAudit) {
  const map = new Map();
  if (!contentAudit?.pages) {
    return map;
  }
  for (const page of contentAudit.pages) {
    if (page.url) {
      map.set(page.url, {
        title: page.elements?.title || page.title || '',
        wordCount: page.elements?.wordCount || 0,
        h1: page.elements?.h1s?.[0] || '',
        schemaTypes: page.elements?.schemaTypes || [],
      });
    }
  }
  return map;
}

function buildQueryMetricsMap(queries) {
  const map = new Map();
  for (const q of queries) {
    if (q.query) {
      map.set(q.query, q);
    }
  }
  return map;
}

function findRelatedKeywords(primary, existing, queryPageMap, allQueries) {
  const related = new Set(existing);

  // Find queries that co-occur on same pages as the primary keyword
  const primaryPages = queryPageMap.filter((m) => m.query === primary).map((m) => m.page);

  for (const page of primaryPages) {
    const coQueries = queryPageMap.filter((m) => m.page === page && m.query !== primary);
    for (const cq of coQueries.slice(0, 5)) {
      related.add(cq.query);
    }
  }

  // Find queries with shared words
  const primaryWords = new Set(primary.toLowerCase().split(/\s+/));
  for (const q of allQueries) {
    if (q.query === primary) {
      continue;
    }
    const words = q.query.toLowerCase().split(/\s+/);
    const overlap = words.filter((w) => primaryWords.has(w) && w.length > 3).length;
    if (overlap > 0 && q.impressions > 10) {
      related.add(q.query);
    }
  }

  // Remove primary and deduplicate
  related.delete(primary);
  return [...related].slice(0, 15);
}

function capitalize(str) {
  if (!str) {
    return '';
  }
  return str
    .split(' ')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}
