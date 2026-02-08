/**
 * Structured AI Prompt Builder
 * 
 * Assembles a rich, token-efficient analysis brief from all Phase 2 intelligence
 * (keyword clusters, opportunity scores, trend analysis) and consolidated data.
 * 
 * Target: ~3,000 tokens of structured context → 4,096 tokens of specific advice.
 * Replaces the old 6-data-point prompt with evidence-backed context.
 */

// ── Public API ──────────────────────────────────────────────────────────

/**
 * Build a structured AI prompt from consolidated data + analysis intelligence.
 * 
 * @param {Object} enrichedData - Consolidated data enriched with analysis results
 * @param {Object} options - Token budget and formatting options
 * @returns {{ systemPrompt: string, userPrompt: string, tokenEstimate: number }}
 */
export function buildStructuredPrompt(enrichedData, options = {}) {
  const maxOpportunities = options.maxOpportunities || 10;
  const maxClusters = options.maxClusters || 5;
  const maxTrends = options.maxTrends || 8;
  const maxAlerts = options.maxAlerts || 5;
  const siteUrl = options.siteUrl || 'the website';

  const sections = [];

  // ── Section 1: Performance overview ──────────────────────────────────
  sections.push(buildPerformanceOverview(enrichedData));

  // ── Section 2: Top opportunities with scores ─────────────────────────
  sections.push(buildOpportunitiesSection(enrichedData, maxOpportunities));

  // ── Section 3: Keyword clusters & cannibalization ────────────────────
  sections.push(buildClustersSection(enrichedData, maxClusters));

  // ── Section 4: Trend warnings & alerts ───────────────────────────────
  sections.push(buildTrendsSection(enrichedData, maxTrends, maxAlerts));

  // ── Section 5: Device & geo gaps ─────────────────────────────────────
  sections.push(buildDeviceGeoSection(enrichedData));

  // ── Section 6: Quick wins ────────────────────────────────────────────
  sections.push(buildQuickWinsSection(enrichedData));

  // ── Section 7: Raw query-page pairs (most important for page-specific recs) ──
  sections.push(buildQueryPageSection(enrichedData));

  // ── Section 8: Content audit (current titles & descriptions) ─────────
  sections.push(buildContentAuditSection(enrichedData));

  // ── Section 9: Historical effectiveness (Phase 5 — adaptive learning) ──
  sections.push(buildHistoricalSection(enrichedData, options.maxHistoricalCategories || 6));

  // Filter out empty sections
  const filledSections = sections.filter(s => s.content.trim().length > 0);

  const userPrompt = filledSections.map(s => `## ${s.heading}\n${s.content}`).join('\n\n');

  // Build system prompt with optional adaptive learning rules
  const systemPrompt = buildSystemPrompt(siteUrl) + buildAdaptiveRules(enrichedData);

  // Rough token estimate: ~4 chars per token for English
  const tokenEstimate = Math.ceil((systemPrompt.length + userPrompt.length) / 4);

  return { systemPrompt, userPrompt, tokenEstimate };
}

// ── System prompt ──────────────────────────────────────────────────────

function buildSystemPrompt(siteUrl) {
  return `You are an expert SEO strategist analyzing ${siteUrl}. You have been given a comprehensive data analysis brief with scored opportunities, keyword clusters, trend data, device/geo breakdowns, AND a detailed content audit showing each page's technical SEO state.

YOUR TASK: Generate 8-12 specific, evidence-backed recommendations as a JSON array.

CRITICAL — RECOMMENDATION DIVERSITY:
You MUST cover a BROAD range of SEO categories. DO NOT focus only on titles and meta descriptions — those are just one small piece of SEO. Your recommendations MUST span at least 5 of these categories:
- Schema / Structured Data: Add JSON-LD schemas (FAQ, Article, HowTo, Product, Review, LocalBusiness) for rich snippet eligibility
- Image SEO: Add missing alt text, optimize image filenames, add images to text-heavy pages, consider video embeds
- Internal Linking: Build hub-and-spoke structures, add contextual internal links between related pages
- Content Depth: Expand thin content (<300 words), add sections, FAQs, examples, data tables
- Technical SEO: Fix missing canonical tags, viewport meta, Open Graph tags, Twitter cards, hreflang
- Rich Snippets: Target featured snippets, People Also Ask, knowledge panels via structured content
- Call-to-Action: Add clear CTAs, improve conversion elements, add lead magnets
- Heading Structure: Fix missing/duplicate H1s, improve H2/H3 hierarchy for featured snippets
- Social Meta: Add/fix Open Graph and Twitter Card meta tags for social sharing
- External Authority: Add authoritative outbound links, fix broken external links
- Backlink Strategy: Identify link-worthy content, suggest outreach targets
- Content Gaps: Find topics competitors cover that this site doesn't
- On-Page: Title and meta description optimization (limit to 2-3 of these maximum)

RULES:
1. Every recommendation MUST reference specific pages and/or keywords from the data
2. Every recommendation MUST include a specific change to make (exact schema JSON to add, specific alt text, specific internal link to create, etc.)
3. Projected impact MUST be quantified (e.g. "+15% CTR", "+200 clicks/month", "eligible for rich snippets")
4. Include 3-5 specific implementation steps for each recommendation
5. Include expected outcome with timeline and measurable results
6. Never give generic advice — every recommendation must be traceable to data provided
7. Prioritize by opportunity score (highest first)
8. If cannibalization is detected, the FIRST recommendation must address it
9. MAXIMUM 2-3 recommendations about titles/meta descriptions — the rest MUST be about other SEO factors
10. Use the content audit data to identify pages missing schema, images, internal links, etc.

RESPOND WITH ONLY this JSON structure (no markdown, no wrapping):
{
  "recommendations": [
    {
      "id": "rec-1",
      "priority": "critical|high|medium|low",
      "category": "schema_markup|image_seo|internal_linking|content_depth|technical_seo|rich_snippets|social_meta|heading_structure|call_to_action|backlinks|content_gap|on_page|cannibalization|device_optimization|geo_targeting",
      "title": "Concise action title",
      "description": "What to do and why",
      "affectedPages": ["/page-url"],
      "affectedKeywords": ["keyword"],
      "currentMetrics": { "position": 5.2, "ctr": 0.031, "impressions": 1200 },
      "specificChange": "Add FAQ schema with 3 questions extracted from H2 headings: {exact JSON-LD to add}",
      "implementation_steps": ["Step 1: Do this", "Step 2: Do that", "Step 3: Verify with Rich Results Test"],
      "expected_outcome": "Expected to gain FAQ rich snippet within 2 weeks, increasing CTR by 20%",
      "projectedImpact": { "metric": "ctr", "currentValue": 0.031, "projectedValue": 0.078, "confidence": 0.7 },
      "evidence": "Page has 3 H2 headings in question format but no FAQ schema — 0% of pages have structured data",
      "complexity": "low|medium|high",
      "timeToImplement": "1 hour|1 day|1 week"
    }
  ],
  "summary": {
    "totalOpportunityScore": 0,
    "criticalIssues": 0,
    "quickWins": 0,
    "estimatedTotalImpact": "description of aggregate expected improvement",
    "categoryBreakdown": { "schema_markup": 2, "image_seo": 1, "internal_linking": 1 }
  }
}`;
}

// ── Section builders ───────────────────────────────────────────────────

function buildPerformanceOverview(data) {
  const summary = data.summary || {};
  const period = data.period || {};
  const meta = data.metadata || {};

  const lines = [
    `Period: ${period.start?.substring(0, 10) || '?'} → ${period.end?.substring(0, 10) || '?'}`,
    `Sources: ${meta.sourceCount || 0} (GSC: ${meta.dimensions?.gscQueries || 0} queries, ${meta.dimensions?.gscPages || 0} pages)`,
  ];

  if (summary.totalImpressions !== undefined) {
    lines.push(`Total impressions: ${fmt(summary.totalImpressions)}`);
  }
  if (summary.totalClicks !== undefined) {
    lines.push(`Total clicks: ${fmt(summary.totalClicks)}`);
  }
  if (summary.avgCTR !== undefined) {
    lines.push(`Avg CTR: ${pct(summary.avgCTR)}`);
  }
  if (summary.avgPosition !== undefined) {
    lines.push(`Avg position: ${safe(summary.avgPosition)}`);
  }
  if (summary.trafficTrend) {
    lines.push(`Traffic trend: ${summary.trafficTrend}`);
  }

  // Cloudflare traffic
  const cf = data.cloudflare;
  if (cf?.traffic) {
    lines.push(`Page views: ${fmt(cf.traffic.pageViews || 0)}, Unique visitors: ${fmt(cf.traffic.uniqueVisitors || 0)}`);
  }

  return { heading: 'Performance Overview', content: lines.join('\n') };
}

function buildOpportunitiesSection(data, max) {
  const opp = data.scoredOpportunities;
  if (!opp?.keywordOpportunities?.length) {
    return { heading: 'Top Opportunities', content: '' };
  }

  const lines = [`${opp.stats.scoredKeywords} keywords scored. Top ${Math.min(max, opp.keywordOpportunities.length)}:`];
  lines.push('');

  for (const kw of opp.keywordOpportunities.slice(0, max)) {
    const page = kw.bestPage || '?';
    lines.push(
      `• "${kw.keyword || kw.query}" — score: ${safe(kw.score)}, category: ${kw.category}` +
      `\n  pos: ${safe(kw.position)}, CTR: ${pct(kw.ctr)}, expected CTR: ${pct(kw.expectedCTR)}, gap: ${pct(kw.ctrGap)}` +
      `\n  impressions: ${fmt(kw.impressions)}, clicks: ${fmt(kw.clicks)}, best page: ${page}`
    );
  }

  // Page-level opportunities
  if (opp.pageOpportunities?.length) {
    lines.push('');
    lines.push(`Top pages by opportunity (${opp.pageOpportunities.length} total):`);
    for (const pg of opp.pageOpportunities.slice(0, 5)) {
      lines.push(`• ${pg.page} — aggregate score: ${safe(pg.totalScore)}, keywords: ${pg.keywordCount}, avg pos: ${safe(pg.position || 0)}`);
    }
  }

  return { heading: 'Top Opportunities (ranked by score)', content: lines.join('\n') };
}

function buildClustersSection(data, max) {
  const cl = data.keywordClusters;
  if (!cl?.clusters?.length) {
    return { heading: 'Keyword Clusters', content: '' };
  }

  const lines = [`${cl.stats.clusterCount} clusters found (${cl.stats.clustered}/${cl.stats.totalQueries} queries clustered):`];
  lines.push('');

  for (const cluster of cl.clusters.slice(0, max)) {
    const cannibalFlag = cluster.cannibalization ? ' ⚠️ CANNIBALIZATION' : '';
    lines.push(
      `• [${cluster.theme}] (${cluster.queryCount} keywords)${cannibalFlag}` +
      `\n  impressions: ${fmt(cluster.totalImpressions)}, clicks: ${fmt(cluster.totalClicks)}, avg pos: ${safe(cluster.avgPosition)}` +
      `\n  keywords: ${cluster.queries.slice(0, 5).map(q => `"${q.query}"`).join(', ')}${cluster.queryCount > 5 ? ` +${cluster.queryCount - 5} more` : ''}`
    );

    if (cluster.cannibalization) {
      lines.push(`  ↳ cannibalized pages: ${cluster.pages.slice(0, 3).map(p => p.page).join(', ')}`);
    }
  }

  return { heading: 'Keyword Clusters & Cannibalization', content: lines.join('\n') };
}

function buildTrendsSection(data, maxTrends, maxAlerts) {
  const tr = data.trendAnalysis;
  if (!tr) return { heading: 'Trend Analysis', content: '' };

  const lines = [];

  // Alerts first (most actionable)
  if (tr.alerts?.length) {
    lines.push(`⚠ ${tr.alerts.length} alert(s):`);
    for (const alert of tr.alerts.slice(0, maxAlerts)) {
      lines.push(`• [${alert.severity}] ${alert.type}: "${alert.keyword}" — ${alert.message}`);
    }
    lines.push('');
  }

  // Keyword trends
  if (tr.keywordTrends?.length) {
    const improving = tr.keywordTrends.filter(t => t.positionTrend?.direction?.includes('improving'));
    const declining = tr.keywordTrends.filter(t => t.positionTrend?.direction?.includes('declining'));

    if (improving.length) {
      lines.push(`📈 ${improving.length} improving keyword(s):`);
      for (const t of improving.slice(0, Math.floor(maxTrends / 2))) {
        lines.push(`• "${t.keyword || t.query}" — pos trend: ${t.positionTrend.direction} (slope: ${safe(t.positionTrend.slope7d, 3)}/day)`);
      }
    }
    if (declining.length) {
      lines.push(`📉 ${declining.length} declining keyword(s):`);
      for (const t of declining.slice(0, Math.floor(maxTrends / 2))) {
        lines.push(`• "${t.keyword || t.query}" — pos trend: ${t.positionTrend.direction} (slope: ${safe(t.positionTrend.slope7d, 3)}/day)`);
      }
    }
  }

  // Seasonality
  if (tr.seasonality?.dayOfWeek?.length) {
    const bestDay = tr.seasonality.dayOfWeek.reduce((a, b) => a.avgClicks > b.avgClicks ? a : b);
    const worstDay = tr.seasonality.dayOfWeek.reduce((a, b) => a.avgClicks < b.avgClicks ? a : b);
    lines.push('');
    lines.push(`Seasonality: Best day = ${bestDay.day} (${safe(bestDay.avgClicks, 0)} avg clicks), Worst = ${worstDay.day} (${safe(worstDay.avgClicks, 0)} avg clicks)`);
  }

  return { heading: 'Trend Analysis & Alerts', content: lines.join('\n') };
}

function buildDeviceGeoSection(data) {
  const lines = [];

  // Device breakdown
  const devices = data.deviceBreakdown;
  if (devices && Object.keys(devices).length) {
    lines.push('Device breakdown:');
    for (const [device, stats] of Object.entries(devices)) {
      if (stats.queries !== undefined) {
        lines.push(`• ${device}: ${stats.queries} queries, avg pos ${(stats.avgPosition || 0).toFixed(1)}, CTR ${pct(stats.avgCTR || 0)}`);
      }
    }
  }

  // Geo breakdown
  const geo = data.geoBreakdown;
  if (geo && Object.keys(geo).length) {
    if (lines.length) lines.push('');
    lines.push('Top countries:');
    const countries = Object.entries(geo)
      .sort((a, b) => (b[1].impressions || 0) - (a[1].impressions || 0))
      .slice(0, 5);
    for (const [country, stats] of countries) {
      lines.push(`• ${country}: ${fmt(stats.impressions || 0)} impressions, avg pos ${(stats.avgPosition || 0).toFixed(1)}, CTR ${pct(stats.avgCTR || 0)}`);
    }
  }

  return { heading: 'Device & Geographic Breakdown', content: lines.join('\n') };
}

function buildQuickWinsSection(data) {
  const opp = data.scoredOpportunities;
  if (!opp?.quickWins?.length) {
    return { heading: 'Quick Wins', content: '' };
  }

  const lines = [`${opp.quickWins.length} quick win(s) identified:`];
  lines.push('');

  for (const qw of opp.quickWins.slice(0, 10)) {
    lines.push(
      `• [${qw.type}] "${qw.keyword || qw.query}" — pos: ${safe(qw.position)}, CTR: ${pct(qw.ctr)}, impressions: ${fmt(qw.impressions)}`
    );
  }

  return { heading: 'Quick Wins (Low Effort, High Impact)', content: lines.join('\n') };
}

function buildQueryPageSection(data) {
  // Raw query-page pairs — critical for page-specific recommendations
  const qpMap = data.gsc?.queryPageMap || [];
  if (qpMap.length === 0) {
    // Fallback to striking distance + high-imp-low-ctr from summary
    const sd = data.summary?.strikingDistance || [];
    const hilc = data.summary?.highImpLowCtr || [];
    if (sd.length === 0 && hilc.length === 0) {
      return { heading: 'Query-Page Pairs', content: '' };
    }

    const lines = [];
    if (sd.length > 0) {
      lines.push(`Striking distance keywords (positions 4-15, >50 imp):`);
      for (const kw of sd.slice(0, 10)) {
        lines.push(`• "${kw.query}" — pos: ${safe(kw.position)}, imp: ${fmt(kw.impressions)}, clicks: ${fmt(kw.clicks || 0)}`);
      }
    }
    if (hilc.length > 0) {
      lines.push('');
      lines.push(`High-impression / low-CTR keywords:`);
      for (const kw of hilc.slice(0, 10)) {
        lines.push(`• "${kw.query}" — pos: ${safe(kw.position)}, imp: ${fmt(kw.impressions)}, CTR: ${pct(kw.ctr)}`);
      }
    }
    return { heading: 'Query-Page Pairs', content: lines.join('\n') };
  }

  // Sort by impressions descending, take top 25
  const sorted = [...qpMap].sort((a, b) => (b.impressions || 0) - (a.impressions || 0)).slice(0, 25);

  const lines = [`Top ${sorted.length} query-page pairs by impressions (CRITICAL — use these for page-specific recommendations):`];
  lines.push('');

  for (const row of sorted) {
    const pagePath = row.page?.replace(/^https?:\/\/[^/]+/, '') || row.page;
    lines.push(
      `• "${row.query}" → ${pagePath}` +
      `\n  pos: ${safe(row.position)}, imp: ${fmt(row.impressions)}, clicks: ${fmt(row.clicks || 0)}, CTR: ${pct(row.ctr || 0)}`
    );
  }

  // Add cannibalization from queryPageMapping
  const cannibal = data.queryPageMapping?.cannibalization || [];
  if (cannibal.length > 0) {
    lines.push('');
    lines.push(`⚠ CANNIBALIZATION: ${cannibal.length} queries rank on multiple pages:`);
    for (const c of cannibal.slice(0, 5)) {
      lines.push(`• "${c.query}" ranks on ${c.pageCount} pages: ${c.pages.slice(0, 3).map(p => p.page?.replace(/^https?:\/\/[^/]+/, '')).join(', ')}`);
    }
  }

  return { heading: 'Query-Page Pairs (for page-specific recommendations)', content: lines.join('\n') };
}

function buildContentAuditSection(data) {
  // Content audit data — comprehensive SEO element analysis per page
  const audit = data.contentAudit;
  if (!audit?.pages?.length) {
    return { heading: 'Content Audit (Page-Level SEO Analysis)', content: '' };
  }

  const lines = [`${audit.pages.length} pages crawled. Full SEO element analysis:`];
  lines.push('');

  // Sort by those with most GSC impressions first (if we can match)
  const pagesWithMetrics = audit.pages.slice(0, 15);

  // Track site-wide issues for summary
  let pagesNoSchema = 0, pagesNoImages = 0, pagesMissingAlt = 0;
  let pagesThinContent = 0, pagesLowInternalLinks = 0, pagesMissingOG = 0;
  let pagesMissingCanonical = 0, pagesMissingH1 = 0, pagesMissingViewport = 0;

  for (const page of pagesWithMetrics) {
    if (!page.elements) continue;
    const el = page.elements;
    const pagePath = page.url?.replace(/^https?:\/\/[^/]+/, '') || page.url;
    const title = el.title || '(no title)';
    const desc = el.metaDescription || '(no meta description)';
    const h1 = el.h1s?.[0] || '(no H1)';
    const h2Count = el.h2s?.length || 0;
    const h3Count = el.h3s?.length || 0;
    const wordCount = el.wordCount || 0;
    const hasSchema = el.hasSchema;
    const schemaTypes = el.schemas?.map(s => s.type || s['@type']).filter(Boolean) || [];
    const imageCount = el.images?.length || 0;
    const imagesWithAlt = el.images?.filter(img => img.alt && img.alt.trim()).length || 0;
    const imagesMissingAlt = imageCount - imagesWithAlt;
    const internalLinks = el.internalLinks?.length || 0;
    const externalLinks = el.externalLinks?.length || 0;
    const hasOG = el.ogTags && Object.keys(el.ogTags).length >= 2;
    const hasTwitterCards = el.twitterCards && Object.keys(el.twitterCards).length >= 1;
    const hasCanonical = !!el.canonical;
    const hasViewport = !!el.viewport;
    const lang = el.language || '(not set)';

    // Track site-wide issues
    if (!hasSchema) pagesNoSchema++;
    if (imageCount === 0) pagesNoImages++;
    if (imagesMissingAlt > 0) pagesMissingAlt++;
    if (wordCount < 300) pagesThinContent++;
    if (internalLinks < 3) pagesLowInternalLinks++;
    if (!hasOG) pagesMissingOG++;
    if (!hasCanonical) pagesMissingCanonical++;
    if (!el.h1s?.length) pagesMissingH1++;
    if (!hasViewport) pagesMissingViewport++;

    lines.push(`• ${pagePath}`);
    lines.push(`  Title: "${title}" (${el.titleLength || title.length} chars)`);
    lines.push(`  Meta desc: "${desc.substring(0, 100)}${desc.length > 100 ? '...' : ''}" (${el.metaDescriptionLength || desc.length} chars)`);
    lines.push(`  H1: "${h1}" | H2s: ${h2Count} | H3s: ${h3Count}`);
    lines.push(`  Words: ${wordCount} | Schema: ${hasSchema ? schemaTypes.join(', ') || 'yes (unknown type)' : 'NONE'}`);
    lines.push(`  Images: ${imageCount} (${imagesMissingAlt} missing alt text) | Internal links: ${internalLinks} | External links: ${externalLinks}`);
    lines.push(`  OG tags: ${hasOG ? 'yes' : 'MISSING'} | Twitter card: ${hasTwitterCards ? 'yes' : 'MISSING'} | Canonical: ${hasCanonical ? 'yes' : 'MISSING'} | Viewport: ${hasViewport ? 'yes' : 'MISSING'}`);

    // Include all issues (not just critical)
    const issues = page.issues || [];
    if (issues.length > 0) {
      lines.push(`  ⚠ Issues: ${issues.map(i => `[${i.severity}] ${i.title}`).join(', ')}`);
    }
    lines.push('');
  }

  // Add site-wide issue summary
  const total = pagesWithMetrics.length;
  lines.push('── SITE-WIDE ISSUE SUMMARY ──');
  if (pagesNoSchema > 0) lines.push(`⚠ ${pagesNoSchema}/${total} pages have NO structured data/schema markup → missing rich snippet opportunities`);
  if (pagesNoImages > 0) lines.push(`⚠ ${pagesNoImages}/${total} pages have ZERO images → poor engagement, missing image search traffic`);
  if (pagesMissingAlt > 0) lines.push(`⚠ ${pagesMissingAlt}/${total} pages have images with MISSING alt text → accessibility + image SEO issue`);
  if (pagesThinContent > 0) lines.push(`⚠ ${pagesThinContent}/${total} pages have THIN content (<300 words) → unlikely to rank well`);
  if (pagesLowInternalLinks > 0) lines.push(`⚠ ${pagesLowInternalLinks}/${total} pages have <3 internal links → weak internal link structure`);
  if (pagesMissingOG > 0) lines.push(`⚠ ${pagesMissingOG}/${total} pages are MISSING Open Graph tags → poor social sharing appearance`);
  if (pagesMissingCanonical > 0) lines.push(`⚠ ${pagesMissingCanonical}/${total} pages are MISSING canonical tags → duplicate content risk`);
  if (pagesMissingH1 > 0) lines.push(`⚠ ${pagesMissingH1}/${total} pages are MISSING H1 tags → critical heading structure issue`);
  if (pagesMissingViewport > 0) lines.push(`⚠ ${pagesMissingViewport}/${total} pages are MISSING viewport meta → mobile rendering issues`);

  return { heading: 'Content Audit — Full Page-Level SEO Analysis', content: lines.join('\n') };
}

function buildHistoricalSection(data, maxCategories) {
  const memory = data.historicalEffectiveness;
  if (!memory || !memory.totalRecommendationsAnalyzed) {
    return { heading: 'Historical Effectiveness', content: '' };
  }

  const lines = [];
  lines.push(`Based on ${memory.totalRecommendationsAnalyzed} past recommendations:`);
  if (memory.actionabilityScore != null) {
    lines.push(`• Action rate: ${memory.actionabilityScore}% of recommendations were acted upon`);
  }
  if (memory.overallSuccessRate != null) {
    lines.push(`• Success rate: ${memory.overallSuccessRate}% showed positive impact`);
  }

  const ranked = memory.rankedCategories || [];
  if (ranked.length) {
    lines.push('');
    lines.push('Category effectiveness:');
    for (const cat of ranked.slice(0, maxCategories)) {
      const posStr = cat.avgPositionGain ? `, avg +${cat.avgPositionGain} positions` : '';
      lines.push(`• ${cat.category.replace(/_/g, ' ')}: ${cat.successRate}% success (n=${cat.sampleSize})${posStr}`);
    }
  }

  if (memory.topInsight) {
    lines.push('');
    lines.push(`KEY: ${memory.topInsight}`);
  }

  return { heading: 'Historical Effectiveness (Learning from Past Outcomes)', content: lines.join('\n') };
}

function buildAdaptiveRules(data) {
  const memory = data.historicalEffectiveness;
  if (!memory?.rankedCategories?.length) return '';

  const rules = [];
  const best = memory.rankedCategories[0];
  if (best && best.successRate >= 60) {
    rules.push(`LEARNING: "${best.category.replace(/_/g, ' ')}" recommendations have ${best.successRate}% success rate — prioritize when evidence supports it.`);
  }
  const worst = memory.rankedCategories[memory.rankedCategories.length - 1];
  if (worst && worst.successRate < 30 && worst.sampleSize >= 3) {
    rules.push(`CAUTION: "${worst.category.replace(/_/g, ' ')}" has only ${worst.successRate}% success — only recommend with very strong evidence.`);
  }
  if (memory.actionabilityScore != null && memory.actionabilityScore < 40) {
    rules.push('Past action rate was low — be more specific and prefer quick wins under 1 hour.');
  }
  return rules.length ? '\n\n' + rules.join('\n') : '';
}

// ── Formatting helpers ─────────────────────────────────────────────────

function fmt(n) {
  if (n === undefined || n === null) return '0';
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K';
  return String(Math.round(n));
}

function pct(v) {
  if (v === undefined || v === null) return '0%';
  // If the value looks like a ratio (< 1), convert to percentage
  if (Math.abs(v) < 1) return (v * 100).toFixed(1) + '%';
  return v.toFixed(1) + '%';
}

/** Safe toFixed — returns fallback string if value is undefined/null/NaN */
function safe(v, decimals = 1, fallback = '?') {
  if (v === undefined || v === null || isNaN(v)) return fallback;
  return Number(v).toFixed(decimals);
}
