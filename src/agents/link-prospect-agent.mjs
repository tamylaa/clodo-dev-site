/**
 * Link Prospect Agent — Phase 1: Heuristic prospect discovery
 *
 * Implements the architecture from docs/LINK_PROSPECT_ARCHITECTURE.md.
 *
 * Uses existing GSC data + SERP analysis to identify sites most likely to:
 *   1. Link to the domain (they already link to competitors)
 *   2. Offer partnership opportunities (directories, integrations, guest posts)
 *   3. Cover the domain's topic (topical relevance from shared keywords)
 *
 * No external API keys required — pure heuristic analysis from GSC data.
 *
 * Integration:
 *   - Runs after SERP analysis + backlinks estimation
 *   - Results cached in KV for 7d
 *   - Surfaced in cockpit Explore view (link prospects card)
 *   - Agent actions: generate_outreach, suggest_anchor_text
 */

/** @typedef {import('../insights/insights-engine.mjs').InsightResult} InsightResult */

/**
 * @typedef {Object} LinkProspect
 * @property {number} rank - Position in the ranking (1-based)
 * @property {string} domain - Prospect domain
 * @property {number} relevanceScore - 0-100 topical relevance
 * @property {number} overlapKeywords - Number of overlapping keywords
 * @property {string[]} sharedKeywords - Top shared keywords
 * @property {number} estimatedDA - Rough DA estimate from ranking signals
 * @property {string} rationale - Why this prospect was selected
 * @property {Object} contact - Contact heuristics
 * @property {Object[]} partnershipSignals - Detected partnership patterns
 * @property {Object} outreach - Generated outreach template
 */

// ── Constants ────────────────────────────────────────────────────────

/** Minimum keyword overlap to consider a domain as a prospect */
const MIN_KEYWORD_OVERLAP = 2;

/** Maximum prospects to return */
const MAX_PROSPECTS = 10;

/** Domains to always exclude (search engines, social, CDNs, etc.) */
const EXCLUDED_DOMAINS = new Set([
  'google.com',
  'youtube.com',
  'facebook.com',
  'twitter.com',
  'x.com',
  'instagram.com',
  'linkedin.com',
  'reddit.com',
  'pinterest.com',
  'wikipedia.org',
  'amazon.com',
  'ebay.com',
  'etsy.com',
  'shopify.com',
  'myshopify.com',
  'wordpress.com',
  'medium.com',
  'quora.com',
  'tiktok.com',
  'apple.com',
  'microsoft.com',
  'cloudflare.com',
  'googleapis.com',
  'gstatic.com',
  'cdn.shopify.com',
  'w3.org',
  'schema.org',
  'bing.com',
  'yahoo.com',
]);

// ── Public API ─────────────────────────────────────────────────────

/**
 * Identify link-building prospects from GSC data + SERP analysis.
 *
 * @param {Object} consolidatedData - Output of consolidateData()
 * @param {Object} [serpAnalysis] - Output of analyzeSERPCompetition()
 * @param {Object} [backlinkReport] - Output of analyzeBacklinks()
 * @param {Object} [options]
 * @param {string} [options.siteUrl] - The domain being analyzed
 * @param {string} [options.brandName] - Brand name for outreach personalization
 * @returns {{ prospects: LinkProspect[], insights: InsightResult[], metadata: Object }}
 */
export function identifyLinkProspects(
  consolidatedData,
  serpAnalysis,
  backlinkReport,
  options = {}
) {
  const siteUrl = options.siteUrl || '';
  const siteDomain = extractDomain(siteUrl);
  const brandName = options.brandName || siteDomain.split('.')[0] || 'our site';

  // ── Step 1: Extract competitor domains ───────────────────────────
  const competitorMap = buildCompetitorMap(consolidatedData, serpAnalysis, siteDomain);

  // ── Step 2: Score each competitor as a prospect ──────────────────
  const queries = consolidatedData?.queries || consolidatedData?.gsc?.queries || [];
  const scoredProspects = scoreProspects(competitorMap, queries, siteDomain, backlinkReport);

  // ── Step 3: Generate contact heuristics ──────────────────────────
  const withContacts = scoredProspects.map((p) => ({
    ...p,
    contact: generateContactHeuristics(p.domain),
    partnershipSignals: detectPartnershipSignals(p),
  }));

  // ── Step 4: Generate outreach templates ──────────────────────────
  const withOutreach = withContacts.map((p) => ({
    ...p,
    outreach: generateOutreachTemplate(p, brandName, queries),
  }));

  // ── Step 5: Rank and limit ───────────────────────────────────────
  const ranked = withOutreach
    .sort((a, b) => b.finalScore - a.finalScore)
    .slice(0, MAX_PROSPECTS)
    .map((p, i) => ({ ...p, rank: i + 1 }));

  // ── Step 6: Generate insights ────────────────────────────────────
  const insights = generateProspectInsights(ranked, queries.length);

  return {
    prospects: ranked,
    insights,
    metadata: {
      discoveryMethod: 'heuristic',
      totalCompetitorsAnalyzed: competitorMap.size,
      qualifiedProspects: ranked.length,
      analyzedAt: new Date().toISOString(),
    },
  };
}

// ── Competitor Map Builder ─────────────────────────────────────────

/**
 * Build a map of competitor domains from GSC data + SERP analysis.
 * Each domain has its appearance count, shared keywords, and position data.
 */
function buildCompetitorMap(consolidatedData, serpAnalysis, siteDomain) {
  /** @type {Map<string, { domain: string, keywords: Set<string>, positions: number[], appearances: number }>} */
  const map = new Map();

  // Source 1: SERP analysis competitors (most reliable)
  if (serpAnalysis?.competitors) {
    for (const comp of serpAnalysis.competitors) {
      const domain = comp.domain;
      if (!domain || isExcluded(domain, siteDomain)) {
        continue;
      }

      if (!map.has(domain)) {
        map.set(domain, { domain, keywords: new Set(), positions: [], appearances: 0 });
      }
      const entry = map.get(domain);
      entry.appearances += comp.appearances || 1;
      if (comp.keywords) {
        comp.keywords.forEach((k) => entry.keywords.add(k));
      }
      if (comp.positions) {
        comp.positions.forEach((p) => entry.positions.push(p));
      }
    }
  }

  // Source 2: SERP keyword competitors (per-keyword analysis)
  if (serpAnalysis?.keywordCompetitors) {
    for (const kw of serpAnalysis.keywordCompetitors) {
      if (!kw.topCompetitors) {
        continue;
      }
      for (const comp of kw.topCompetitors) {
        const domain = comp.domain;
        if (!domain || isExcluded(domain, siteDomain)) {
          continue;
        }

        if (!map.has(domain)) {
          map.set(domain, { domain, keywords: new Set(), positions: [], appearances: 0 });
        }
        const entry = map.get(domain);
        entry.keywords.add(kw.query);
        entry.positions.push(comp.position || 10);
        entry.appearances++;
      }
    }
  }

  // Source 3: GSC query position data (heuristic — if domains rank for same queries)
  // We don't have competitor data directly from GSC, but we can infer from
  // queries where we rank poorly (position > 10) — competitors are likely above us
  const queries = consolidatedData?.queries || consolidatedData?.gsc?.queries || [];
  const highCompetitionQueries = queries
    .filter((q) => q.impressions > 100 && q.position > 5)
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 50);

  // Use these as "competitive keywords" even without SERP data
  // The SERP analyzer already handles this, but if it wasn't run, we still have data
  if (map.size === 0 && highCompetitionQueries.length > 0) {
    // Create synthetic competitor entries from competitive keyword patterns
    // Group by likely topic clusters
    const topicClusters = clusterKeywords(highCompetitionQueries);
    for (const [topic, kws] of topicClusters) {
      // Each topic cluster suggests competitors we can't see
      // We'll note this as a gap in the insights
      map.set(`[topic:${topic}]`, {
        domain: `[topic:${topic}]`,
        keywords: new Set(kws.map((k) => k.query)),
        positions: [],
        appearances: kws.length,
      });
    }
  }

  return map;
}

// ── Prospect Scoring ───────────────────────────────────────────────

function scoreProspects(competitorMap, queries, siteDomain, backlinkReport) {
  const totalQueries = queries.length || 1;
  const prospects = [];

  // Build a set of domains that already link to us (from backlink report).
  // Prospects that already link are marked — they're easier to re-engage.
  const existingLinkDomains = new Set();
  if (backlinkReport?.backlinks) {
    for (const bl of backlinkReport.backlinks) {
      const d = bl.sourceDomain || bl.domain;
      if (d) {
        existingLinkDomains.add(d.replace(/^www\./, ''));
      }
    }
  }

  for (const [domain, data] of competitorMap) {
    if (domain.startsWith('[topic:')) {
      continue;
    } // Skip synthetic entries

    const keywordOverlap = data.keywords.size;
    if (keywordOverlap < MIN_KEYWORD_OVERLAP) {
      continue;
    }

    // 1. Relevance score (keyword overlap / total queries, normalized to 0-100)
    const relevanceScore = Math.min(
      100,
      Math.round((keywordOverlap / Math.max(10, totalQueries)) * 100 * 5)
    );

    // 2. Authority estimate (from average position — sites ranking high are likely authoritative)
    const avgPosition =
      data.positions.length > 0
        ? data.positions.reduce((s, p) => s + p, 0) / data.positions.length
        : 50;
    // Lower avg position = higher authority. Normalize inversely.
    const estimatedDA = Math.min(90, Math.max(10, Math.round(100 - avgPosition * 2)));

    // 3. Linkability score — sites with many appearances across keywords are more likely to link
    let linkabilityScore = Math.min(100, data.appearances * 15);

    // 3b. Boost for domains that already link to us (re-engagement is easier)
    const alreadyLinks = existingLinkDomains.has(domain.replace(/^www\./, ''));
    if (alreadyLinks) {
      linkabilityScore = Math.min(100, linkabilityScore + 20);
    }

    // 4. Final score
    const finalScore = Math.round(
      relevanceScore * 0.35 + estimatedDA * 0.3 + linkabilityScore * 0.25 + 50 * 0.1 // base contact ease score
    );

    // Build rationale
    const topSharedKeywords = [...data.keywords].slice(0, 5);
    const rationale = buildRationale(domain, keywordOverlap, avgPosition, topSharedKeywords);

    prospects.push({
      domain,
      relevanceScore,
      overlapKeywords: keywordOverlap,
      sharedKeywords: topSharedKeywords,
      estimatedDA,
      avgPosition: Number(avgPosition.toFixed(1)),
      linkabilityScore,
      finalScore,
      rationale,
      appearances: data.appearances,
      alreadyLinks,
    });
  }

  return prospects;
}

function buildRationale(domain, overlapCount, avgPosition, sharedKeywords) {
  const parts = [];

  if (avgPosition <= 5) {
    parts.push(`Consistently outranks you (avg position ${avgPosition.toFixed(1)})`);
  } else if (avgPosition <= 10) {
    parts.push(`Competes on page 1 (avg position ${avgPosition.toFixed(1)})`);
  }

  parts.push(
    `Shares ${overlapCount} keyword${overlapCount > 1 ? 's' : ''}: "${sharedKeywords.slice(0, 3).join('", "')}"`
  );

  if (overlapCount >= 5) {
    parts.push('High topical overlap suggests editorial fit');
  }

  return parts.join('. ') + '.';
}

// ── Contact Heuristics ─────────────────────────────────────────────

function generateContactHeuristics(domain) {
  // Standard email patterns for outreach
  const emailPatterns = [
    `partnerships@${domain}`,
    `press@${domain}`,
    `hello@${domain}`,
    `contact@${domain}`,
    `editor@${domain}`,
  ];

  return {
    primaryEmail: emailPatterns[0],
    alternativeEmails: emailPatterns.slice(1),
    contactPageUrl: `https://${domain}/contact`,
    partnerPageUrl: `https://${domain}/partners`,
    difficulty: 'medium', // Heuristic — no way to know without checking
    suggestedApproach:
      'Start with partnerships@ or press@ for editorial outreach. Fall back to contact@ for general inquiries.',
  };
}

// ── Partnership Signal Detection ───────────────────────────────────

function detectPartnershipSignals(prospect) {
  const signals = [];
  const domain = prospect.domain;

  // Heuristic: Sites ranking for many overlapping keywords likely have similar audiences
  if (prospect.overlapKeywords >= 5) {
    signals.push({
      type: 'content_collaboration',
      description: `High keyword overlap (${prospect.overlapKeywords}) suggests complementary content`,
      effort: 'medium',
      expectedOutcome: 'Guest post or co-authored content with natural backlink',
    });
  }

  // Heuristic: High authority sites often have partner directories
  if (prospect.estimatedDA >= 60) {
    signals.push({
      type: 'partner_directory',
      description: 'High-authority site likely has partner/integration directory',
      effort: 'low',
      expectedOutcome: 'Directory listing with dofollow or nofollow link',
    });
  }

  // Heuristic: Sites consistently ranking nearby are natural comparison/alternative targets
  if (prospect.avgPosition <= 10 && prospect.appearances >= 3) {
    signals.push({
      type: 'comparison_article',
      description: 'Direct SERP competitor — ideal for "alternatives" or "vs" content',
      effort: 'medium',
      expectedOutcome: 'Mention in comparison articles or round-up posts',
    });
  }

  // Everyone should try broken link building
  signals.push({
    type: 'broken_link',
    description: `Check ${domain} for broken outbound links in their content. Offer your page as replacement.`,
    effort: 'low',
    expectedOutcome: 'Direct backlink replacement on existing page',
  });

  return signals;
}

// ── Outreach Template Generation ───────────────────────────────────

function generateOutreachTemplate(prospect, brandName, queries) {
  const domain = prospect.domain;
  const sharedKws = prospect.sharedKeywords.slice(0, 3).join(', ');

  // Pick the best angle based on prospect profile
  const angle =
    prospect.estimatedDA >= 60
      ? 'partnership'
      : prospect.overlapKeywords >= 5
        ? 'content_collaboration'
        : 'resource_suggestion';

  const templates = {
    partnership: {
      subject: `Partnership Opportunity — ${brandName} × ${domain}`,
      body: `Hi there,

I noticed that ${domain} and ${brandName} both serve audiences interested in ${sharedKws}. We're building [brief value prop] and think there's a natural fit for a partnership.

Would you be open to exploring how we could collaborate? Some ideas:
- Cross-promotion in your partner/tools directory
- Co-authored content on [shared topic]
- Integration showcase or case study

Happy to jump on a quick call to discuss. What works for you?

Best,
[Your Name]`,
      angle: 'partnership',
    },
    content_collaboration: {
      subject: `Content Idea for ${domain} — ${sharedKws}`,
      body: `Hi,

I've been following ${domain}'s content on ${sharedKws} — great stuff. I run ${brandName} and we have unique data/insights on [topic] that your readers would find valuable.

Would you be interested in a guest contribution or data collaboration? I can provide:
- Original research/data points from our platform
- Expert perspective on [shared topic]
- Custom visuals or interactive elements

Looking forward to hearing your thoughts.

Best,
[Your Name]`,
      angle: 'content_collaboration',
    },
    resource_suggestion: {
      subject: `Resource for your ${sharedKws} content`,
      body: `Hi,

I noticed your excellent content covering ${sharedKws} on ${domain}. We've built a free tool at ${brandName} that [brief description] — it might be a useful resource to mention for your readers.

No strings attached — just think it would genuinely help your audience. Happy to provide any additional context or custom data if it's useful for a future article.

Best,
[Your Name]`,
      angle: 'resource_suggestion',
    },
  };

  const template = templates[angle];

  return {
    ...template,
    suggestedAnchorTexts: generateAnchorTexts(brandName, prospect.sharedKeywords),
    suggestedLandingPages: suggestLandingPages(queries, prospect.sharedKeywords),
    followUpTiming: '5-7 days after initial email',
    personalizationNotes: [
      `Reference specific content on ${domain} about ${sharedKws}`,
      'Mention mutual connections in the space if any',
      "Include a data point or insight they haven't seen",
    ],
  };
}

function generateAnchorTexts(brandName, sharedKeywords) {
  const anchors = [brandName];
  for (const kw of sharedKeywords.slice(0, 3)) {
    anchors.push(`${brandName} ${kw} tool`);
    anchors.push(`${kw} by ${brandName}`);
  }
  return anchors;
}

function suggestLandingPages(queries, sharedKeywords) {
  // Suggest pages that rank best for the shared keywords
  const suggestions = [];
  for (const kw of sharedKeywords.slice(0, 3)) {
    suggestions.push({
      keyword: kw,
      suggestedPage: `/${kw.replace(/\s+/g, '-').toLowerCase()}`,
      note: 'Use the page that currently ranks best for this keyword, or create a dedicated landing page.',
    });
  }
  return suggestions;
}

// ── Insight Generation ─────────────────────────────────────────────

function generateProspectInsights(prospects, totalQueryCount) {
  /** @type {InsightResult[]} */
  const insights = [];

  if (prospects.length === 0) {
    insights.push({
      type: 'link-prospect',
      severity: 'info',
      title: 'Not enough data for link prospect analysis',
      description:
        'Connect SERP analysis (Google CSE API) or build more keyword data to discover link-building opportunities.',
      data: { reason: 'insufficient_data' },
      suggestedAction:
        'Add GOOGLE_CSE_API_KEY and GOOGLE_CSE_ID to enable live SERP analysis for competitor discovery.',
      projectedImpact: 0,
    });
    return insights;
  }

  // Top prospects insight
  const topProspects = prospects.slice(0, 5);
  insights.push({
    type: 'link-prospect',
    severity: topProspects.length >= 3 ? 'high' : 'medium',
    title: `${topProspects.length} high-priority link prospects identified`,
    description: `Based on SERP competitor analysis, we found ${prospects.length} domains with overlapping keyword targets. The top ${topProspects.length} have the highest relevance and estimated authority.`,
    data: {
      prospects: topProspects.map((p) => ({
        rank: p.rank,
        domain: p.domain,
        relevanceScore: p.relevanceScore,
        estimatedDA: p.estimatedDA,
        overlapKeywords: p.overlapKeywords,
        topSharedKeywords: p.sharedKeywords,
        contactEmail: p.contact.primaryEmail,
        bestAngle: p.outreach.angle,
        partnershipSignals: p.partnershipSignals.length,
      })),
    },
    suggestedAction: `Start outreach with the #1 prospect: ${topProspects[0].domain}. Use the "${topProspects[0].outreach.angle}" angle.`,
    projectedImpact: topProspects.length * 5, // each link is worth roughly 5 authority points
    agentAction: `generate_outreach:${topProspects[0].domain}`,
  });

  // Partnership opportunity insight
  const withPartnerPrograms = prospects.filter((p) =>
    p.partnershipSignals.some((s) => s.type === 'partner_directory')
  );
  if (withPartnerPrograms.length > 0) {
    insights.push({
      type: 'link-prospect',
      severity: 'medium',
      title: `${withPartnerPrograms.length} sites likely have partner directories`,
      description: `These high-authority sites probably maintain partner/integration directories — a low-effort way to get listed.`,
      data: {
        domains: withPartnerPrograms.map((p) => ({
          domain: p.domain,
          estimatedDA: p.estimatedDA,
          partnerPageUrl: p.contact.partnerPageUrl,
        })),
      },
      suggestedAction: `Visit each site's /partners page and apply for listing. Start with the highest DA site.`,
      projectedImpact: withPartnerPrograms.length * 3,
      agentAction: 'check_partner_directories',
    });
  }

  return insights;
}

// ── Utility Functions ──────────────────────────────────────────────

function extractDomain(url) {
  try {
    return new URL(url.startsWith('http') ? url : `https://${url}`).hostname.replace(/^www\./, '');
  } catch {
    return url?.replace(/^(https?:\/\/)?(www\.)?/, '')?.split('/')[0] || '';
  }
}

function isExcluded(domain, siteDomain) {
  if (!domain) {
    return true;
  }
  const clean = domain.replace(/^www\./, '');
  if (clean === siteDomain?.replace(/^www\./, '')) {
    return true;
  }
  // Check against excluded domains (also check parent domain for subdomains)
  for (const excluded of EXCLUDED_DOMAINS) {
    if (clean === excluded || clean.endsWith('.' + excluded)) {
      return true;
    }
  }
  return false;
}

/**
 * Simple keyword clustering by shared n-grams.
 * Groups keywords that share significant word overlap.
 */
function clusterKeywords(queries) {
  /** @type {Map<string, typeof queries>} */
  const clusters = new Map();
  const assigned = new Set();

  // Sort by impressions descending
  const sorted = [...queries].sort((a, b) => b.impressions - a.impressions);

  for (const q of sorted) {
    if (assigned.has(q.query)) {
      continue;
    }

    const words = q.query
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length > 2);
    if (words.length === 0) {
      continue;
    }

    // Use the most significant word as the cluster key
    const key = words[0];

    if (!clusters.has(key)) {
      clusters.set(key, []);
    }
    clusters.get(key).push(q);
    assigned.add(q.query);

    // Find other queries sharing words with this one
    for (const other of sorted) {
      if (assigned.has(other.query)) {
        continue;
      }
      const otherWords = other.query.toLowerCase().split(/\s+/);
      const overlap = words.filter((w) => otherWords.includes(w));
      if (overlap.length >= 1) {
        clusters.get(key).push(other);
        assigned.add(other.query);
      }
    }
  }

  return clusters;
}

// Export internals for testing
export {
  buildCompetitorMap,
  scoreProspects,
  generateContactHeuristics,
  generateOutreachTemplate,
  extractDomain,
  isExcluded,
  clusterKeywords,
};
