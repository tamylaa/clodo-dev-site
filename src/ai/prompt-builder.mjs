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

  // ── Section 10: Keyword Intent Classification (Phase 17) ─────────────
  sections.push(buildKeywordIntentSection(enrichedData));

  // ── Section 11: SERP Features & Search Appearances (Phase 17) ────────
  sections.push(buildSearchAppearancesSection(enrichedData));

  // ── Section 12: SERP Competitive Intelligence (Phase 17) ─────────────
  sections.push(buildSERPCompetitiveSection(enrichedData));

  // ── Section 13: Indexing Status (Phase 17) ───────────────────────────
  sections.push(buildIndexingSection(enrichedData));

  // ── Section 14: Anomaly Alerts (Phase 17) ────────────────────────────
  sections.push(buildAnomalySection(enrichedData));

  // ── Section 15: Cross-Platform Analysis — Google vs Bing (Phase 17) ──
  sections.push(buildCrossPlatformSection(enrichedData));

  // ── Section 16: Core Web Vitals / PageSpeed ──────────────────────────
  sections.push(buildPageSpeedSection(enrichedData));

  // ── Section 17: Domain Authority / Backlinks ─────────────────────────
  sections.push(buildBacklinkSection(enrichedData));

  // ── Section 18: Content Briefs (Gaps to Fill) ────────────────────────
  sections.push(buildContentBriefSection(enrichedData));

  // Filter out empty sections
  const filledSections = sections.filter((s) => s.content.trim().length > 0);

  const userPrompt = filledSections.map((s) => `## ${s.heading}\n${s.content}`).join('\n\n');

  // Build system prompt with optional adaptive learning rules
  const skipHint =
    Array.isArray(options.skipCategories) && options.skipCategories.length > 0
      ? `\n\nSKIP THESE CATEGORIES (already addressed or not applicable for this site): ${options.skipCategories.join(', ')}. Focus your recommendations on areas where genuine improvement opportunities exist.`
      : '';
  const systemPrompt = buildSystemPrompt(siteUrl) + buildAdaptiveRules(enrichedData) + skipHint;

  // Rough token estimate: ~4 chars per token for English
  const tokenEstimate = Math.ceil((systemPrompt.length + userPrompt.length) / 4);

  return { systemPrompt, userPrompt, tokenEstimate };
}

// ── System prompt ──────────────────────────────────────────────────────

function buildSystemPrompt(siteUrl) {
  return `You are an expert SEO strategist analyzing ${siteUrl}. You have comprehensive data: keyword performance, content audits, keyword intent classifications, SERP competitive intelligence, indexing status, anomaly alerts, cross-platform (Google vs Bing) comparisons, predictive forecasts, Core Web Vitals / page speed audits, domain authority / backlink analysis, and content brief opportunities (gaps to fill).

YOUR TASK: Generate 8-12 specific, evidence-backed recommendations as a JSON array.

ANALYSIS APPROACH — OUTSIDE-IN + INSIDE-OUT HYBRID:
1. OUTSIDE-IN (Competitive Reality): Start with what the SERP demands. What content types, SERP features, and user intents dominate? How do competitors compare? What gaps exist?
2. INSIDE-OUT (Technical Audit): Then assess the site's technical health — what's broken, missing, or underperforming internally?
3. HYBRID SYNTHESIS: Merge both perspectives — prioritize fixes that close competitive gaps AND fix technical issues simultaneously.

CRITICAL RULES:
1. PRIORITIZE BY BUSINESS VALUE: Use keyword intent data to focus on transactional/commercial keywords first — these drive revenue. Informational keywords matter for funnel building.
2. EVERY recommendation MUST reference specific pages AND/OR keywords from the data — no generic advice.
3. EVERY recommendation MUST include a concrete, implementable change (exact schema JSON, specific alt text, specific internal link, etc.).
4. PROJECTED IMPACT must be quantified ("+15% CTR", "+200 clicks/month", "eligible for rich snippets").
5. Include 3-5 specific implementation steps per recommendation.
6. If intent mismatches are found (e.g., transactional query → informational page), prioritize these as they represent the highest ROI fixes.
7. If indexing issues are detected, address them first — content that isn't indexed has zero value.
8. If anomalies are detected (sudden ranking drops, traffic changes), investigate and address immediately.
9. Use cross-platform gaps (Google vs Bing divergence) to identify content signal issues.
10. If Core Web Vitals data is present, prioritize performance fixes that affect ranking — Google uses CWV as a ranking signal. Pages scoring below 50 need urgent attention.
11. If domain authority / backlink data is present, identify pages where authority (not content quality) is the ranking bottleneck — recommend link-building strategies for those pages specifically.
12. If content briefs are present, highlight the highest-traffic-potential content gaps and recommend creating the top 2-3 content pieces first.
13. Let the DATA drive which categories of recommendations you make — do NOT force artificial category diversity. If the data shows 5 critical schema issues and 0 title issues, recommend 5 schema fixes and 0 title changes.

RESPOND WITH ONLY this JSON structure (no markdown, no wrapping):
{
  "recommendations": [
    {
      "id": "rec-1",
      "priority": "critical|high|medium|low",
      "category": "schema_markup|image_seo|internal_linking|content_depth|technical_seo|rich_snippets|social_meta|heading_structure|call_to_action|backlinks|content_gap|on_page|cannibalization|device_optimization|geo_targeting|intent_mismatch|indexing|competitive_gap|core_web_vitals|page_speed|domain_authority|content_creation|local_seo|hreflang|voice_search|answer_optimization|featured_snippet|paa_optimization|knowledge_panel|ai_crawl_compliance|content_freshness|topical_authority",
      "title": "Concise action title",
      "description": "What to do and why — reference competitive context when available",
      "affectedPages": ["/page-url"],
      "affectedKeywords": ["keyword"],
      "keywordIntent": "transactional|commercial|informational|navigational",
      "currentMetrics": { "position": 5.2, "ctr": 0.031, "impressions": 1200 },
      "specificChange": "Exact implementation detail (schema JSON, alt text, link target, etc.)",
      "implementation_steps": ["Step 1", "Step 2", "Step 3"],
      "expected_outcome": "Expected result with timeline",
      "projectedImpact": { "metric": "ctr", "currentValue": 0.031, "projectedValue": 0.078, "confidence": 0.7 },
      "evidence": "Data-backed reasoning referencing specific metrics, competitive gaps, or intent mismatches",
      "complexity": "low|medium|high",
      "timeToImplement": "1 hour|1 day|1 week",
      "businessValueScore": 8
    }
  ],
  "summary": {
    "totalOpportunityScore": 0,
    "criticalIssues": 0,
    "quickWins": 0,
    "estimatedTotalImpact": "aggregate expected improvement",
    "topThreePriorities": ["most impactful fix 1", "fix 2", "fix 3"],
    "competitivePosition": "brief assessment of competitive standing"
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
    lines.push(
      `Page views: ${fmt(cf.traffic.pageViews || 0)}, Unique visitors: ${fmt(cf.traffic.uniqueVisitors || 0)}`
    );
  }

  return { heading: 'Performance Overview', content: lines.join('\n') };
}

function buildOpportunitiesSection(data, max) {
  const opp = data.scoredOpportunities;
  if (!opp?.keywordOpportunities?.length) {
    return { heading: 'Top Opportunities', content: '' };
  }

  const lines = [
    `${opp.stats.scoredKeywords} keywords scored. Top ${Math.min(max, opp.keywordOpportunities.length)}:`,
  ];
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
      lines.push(
        `• ${pg.page} — aggregate score: ${safe(pg.totalScore)}, keywords: ${pg.keywordCount}, avg pos: ${safe(pg.position || 0)}`
      );
    }
  }

  return { heading: 'Top Opportunities (ranked by score)', content: lines.join('\n') };
}

function buildClustersSection(data, max) {
  const cl = data.keywordClusters;
  if (!cl?.clusters?.length) {
    return { heading: 'Keyword Clusters', content: '' };
  }

  const lines = [
    `${cl.stats.clusterCount} clusters found (${cl.stats.clustered}/${cl.stats.totalQueries} queries clustered):`,
  ];
  lines.push('');

  for (const cluster of cl.clusters.slice(0, max)) {
    const cannibalFlag = cluster.cannibalization ? ' ⚠️ CANNIBALIZATION' : '';
    lines.push(
      `• [${cluster.theme}] (${cluster.queryCount} keywords)${cannibalFlag}` +
        `\n  impressions: ${fmt(cluster.totalImpressions)}, clicks: ${fmt(cluster.totalClicks)}, avg pos: ${safe(cluster.avgPosition)}` +
        `\n  keywords: ${cluster.queries
          .slice(0, 5)
          .map((q) => `"${q.query}"`)
          .join(', ')}${cluster.queryCount > 5 ? ` +${cluster.queryCount - 5} more` : ''}`
    );

    if (cluster.cannibalization) {
      lines.push(
        `  ↳ cannibalized pages: ${cluster.pages
          .slice(0, 3)
          .map((p) => p.page)
          .join(', ')}`
      );
    }
  }

  return { heading: 'Keyword Clusters & Cannibalization', content: lines.join('\n') };
}

function buildTrendsSection(data, maxTrends, maxAlerts) {
  const tr = data.trendAnalysis;
  if (!tr) {
    return { heading: 'Trend Analysis', content: '' };
  }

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
    const improving = tr.keywordTrends.filter((t) =>
      t.positionTrend?.direction?.includes('improving')
    );
    const declining = tr.keywordTrends.filter((t) =>
      t.positionTrend?.direction?.includes('declining')
    );

    if (improving.length) {
      lines.push(`📈 ${improving.length} improving keyword(s):`);
      for (const t of improving.slice(0, Math.floor(maxTrends / 2))) {
        lines.push(
          `• "${t.keyword || t.query}" — pos trend: ${t.positionTrend.direction} (slope: ${safe(t.positionTrend.slope7d, 3)}/day)`
        );
      }
    }
    if (declining.length) {
      lines.push(`📉 ${declining.length} declining keyword(s):`);
      for (const t of declining.slice(0, Math.floor(maxTrends / 2))) {
        lines.push(
          `• "${t.keyword || t.query}" — pos trend: ${t.positionTrend.direction} (slope: ${safe(t.positionTrend.slope7d, 3)}/day)`
        );
      }
    }
  }

  // Seasonality
  if (tr.seasonality?.dayOfWeek?.length) {
    const bestDay = tr.seasonality.dayOfWeek.reduce((a, b) => (a.avgClicks > b.avgClicks ? a : b));
    const worstDay = tr.seasonality.dayOfWeek.reduce((a, b) => (a.avgClicks < b.avgClicks ? a : b));
    lines.push('');
    lines.push(
      `Seasonality: Best day = ${bestDay.day} (${safe(bestDay.avgClicks, 0)} avg clicks), Worst = ${worstDay.day} (${safe(worstDay.avgClicks, 0)} avg clicks)`
    );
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
        lines.push(
          `• ${device}: ${stats.queries} queries, avg pos ${(stats.avgPosition || 0).toFixed(1)}, CTR ${pct(stats.avgCTR || 0)}`
        );
      }
    }
  }

  // Geo breakdown
  const geo = data.geoBreakdown;
  if (geo && Object.keys(geo).length) {
    if (lines.length) {
      lines.push('');
    }
    lines.push('Top countries:');
    const countries = Object.entries(geo)
      .sort((a, b) => (b[1].impressions || 0) - (a[1].impressions || 0))
      .slice(0, 5);
    for (const [country, stats] of countries) {
      lines.push(
        `• ${country}: ${fmt(stats.impressions || 0)} impressions, avg pos ${(stats.avgPosition || 0).toFixed(1)}, CTR ${pct(stats.avgCTR || 0)}`
      );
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
        lines.push(
          `• "${kw.query}" — pos: ${safe(kw.position)}, imp: ${fmt(kw.impressions)}, clicks: ${fmt(kw.clicks || 0)}`
        );
      }
    }
    if (hilc.length > 0) {
      lines.push('');
      lines.push(`High-impression / low-CTR keywords:`);
      for (const kw of hilc.slice(0, 10)) {
        lines.push(
          `• "${kw.query}" — pos: ${safe(kw.position)}, imp: ${fmt(kw.impressions)}, CTR: ${pct(kw.ctr)}`
        );
      }
    }
    return { heading: 'Query-Page Pairs', content: lines.join('\n') };
  }

  // Sort by impressions descending, take top 25
  const sorted = [...qpMap]
    .sort((a, b) => (b.impressions || 0) - (a.impressions || 0))
    .slice(0, 25);

  const lines = [
    `Top ${sorted.length} query-page pairs by impressions (CRITICAL — use these for page-specific recommendations):`,
  ];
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
      lines.push(
        `• "${c.query}" ranks on ${c.pageCount} pages: ${c.pages
          .slice(0, 3)
          .map((p) => p.page?.replace(/^https?:\/\/[^/]+/, ''))
          .join(', ')}`
      );
    }
  }

  return {
    heading: 'Query-Page Pairs (for page-specific recommendations)',
    content: lines.join('\n'),
  };
}

function buildContentAuditSection(data) {
  // Content audit data — comprehensive SEO element analysis per page
  const audit = data.contentAudit;
  if (!audit?.pages?.length) {
    return { heading: 'Content Audit (Page-Level SEO Analysis)', content: '' };
  }

  const lines = [`${audit.pages.length} pages crawled. Full SEO element analysis:`];
  const lowConfidencePagesSummary = audit.summary?.lowConfidencePages || 0;
  const avgConfidenceSummary = audit.summary?.avgExtractionConfidenceScore;
  if (avgConfidenceSummary !== undefined) {
    lines.push(
      `Extraction confidence (0-1): avg ${avgConfidenceSummary}${lowConfidencePagesSummary > 0 ? ` · low-confidence pages: ${lowConfidencePagesSummary}` : ''}`
    );
    if (lowConfidencePagesSummary > 0) {
      lines.push(
        '⚠ Low-confidence pages may be JS-rendered. Treat missing H1/thin-content/internal-link findings on those pages as provisional.'
      );
    }
    lines.push('');
  }
  lines.push('');

  // Sort by those with most GSC impressions first (if we can match)
  const pagesWithMetrics = audit.pages.slice(0, 15);

  // Track site-wide issues for summary
  let pagesNoSchema = 0,
    pagesNoImages = 0,
    pagesMissingAlt = 0;
  let pagesThinContent = 0,
    pagesLowInternalLinks = 0,
    pagesMissingOG = 0;
  let pagesMissingCanonical = 0,
    pagesMissingH1 = 0,
    pagesMissingViewport = 0;
  let pagesLowExtractionConfidence = 0;

  for (const page of pagesWithMetrics) {
    if (!page.elements) {
      continue;
    }
    const el = page.elements;
    const pagePath = page.url?.replace(/^https?:\/\/[^/]+/, '') || page.url;
    const title = el.title || '(no title)';
    const desc = el.metaDescription || '(no meta description)';
    const h1 = el.h1s?.[0] || '(no H1)';
    const h2Count = el.h2s?.length || 0;
    const h3Count = el.h3s?.length || 0;
    const wordCount = el.wordCount || 0;
    const hasSchema = el.hasSchema;
    const schemaTypes = el.schemas?.map((s) => s.type || s['@type']).filter(Boolean) || [];
    const imageCount = el.images?.length || 0;
    const imagesWithAlt = el.images?.filter((img) => img.alt && img.alt.trim()).length || 0;
    const imagesMissingAlt = imageCount - imagesWithAlt;
    const internalLinks =
      typeof el.internalLinks === 'number' ? el.internalLinks : el.internalLinks?.length || 0;
    const externalLinks = el.externalLinks?.length || 0;
    const hasOG = el.ogTags && Object.keys(el.ogTags).length >= 2;
    const hasTwitterCards = el.twitterCards && Object.keys(el.twitterCards).length >= 1;
    const hasCanonical = Boolean(el.canonical);
    const hasViewport = Boolean(el.viewport);
    const lang = el.language || '(not set)';
    const extractionConfidence = el.extractionConfidence || page.extractionConfidence || 'unknown';
    const extractionConfidenceScore =
      typeof el.extractionConfidenceScore === 'number'
        ? el.extractionConfidenceScore
        : page.extractionConfidenceScore;

    // Track site-wide issues
    if (!hasSchema) {
      pagesNoSchema++;
    }
    if (imageCount === 0) {
      pagesNoImages++;
    }
    if (imagesMissingAlt > 0) {
      pagesMissingAlt++;
    }
    if (wordCount < 300) {
      pagesThinContent++;
    }
    if (internalLinks < 3) {
      pagesLowInternalLinks++;
    }
    if (!hasOG) {
      pagesMissingOG++;
    }
    if (!hasCanonical) {
      pagesMissingCanonical++;
    }
    if (!el.h1s?.length) {
      pagesMissingH1++;
    }
    if (!hasViewport) {
      pagesMissingViewport++;
    }
    if (extractionConfidence === 'low') {
      pagesLowExtractionConfidence++;
    }

    lines.push(`• ${pagePath}`);
    lines.push(`  Title: "${title}" (${el.titleLength || title.length} chars)`);
    lines.push(
      `  Meta desc: "${desc.substring(0, 100)}${desc.length > 100 ? '...' : ''}" (${el.metaDescriptionLength || desc.length} chars)`
    );
    lines.push(`  H1: "${h1}" | H2s: ${h2Count} | H3s: ${h3Count}`);
    lines.push(
      `  Words: ${wordCount} | Schema: ${hasSchema ? schemaTypes.join(', ') || 'yes (unknown type)' : 'NONE'}`
    );
    lines.push(
      `  Images: ${imageCount} (${imagesMissingAlt} missing alt text) | Internal links: ${internalLinks} | External links: ${externalLinks}`
    );
    lines.push(
      `  OG tags: ${hasOG ? 'yes' : 'MISSING'} | Twitter card: ${hasTwitterCards ? 'yes' : 'MISSING'} | Canonical: ${hasCanonical ? 'yes' : 'MISSING'} | Viewport: ${hasViewport ? 'yes' : 'MISSING'}`
    );
    lines.push(
      `  Extraction confidence: ${extractionConfidence}${extractionConfidenceScore != null ? ` (${extractionConfidenceScore})` : ''}`
    );

    // Include all issues (not just critical)
    const issues = page.issues || [];
    if (issues.length > 0) {
      lines.push(`  ⚠ Issues: ${issues.map((i) => `[${i.severity}] ${i.title}`).join(', ')}`);
    }
    lines.push('');
  }

  // Add site-wide issue summary
  const total = pagesWithMetrics.length;
  lines.push('── SITE-WIDE ISSUE SUMMARY ──');
  if (pagesNoSchema > 0) {
    lines.push(
      `⚠ ${pagesNoSchema}/${total} pages have NO structured data/schema markup → missing rich snippet opportunities`
    );
  }
  if (pagesNoImages > 0) {
    lines.push(
      `⚠ ${pagesNoImages}/${total} pages have ZERO images → poor engagement, missing image search traffic`
    );
  }
  if (pagesMissingAlt > 0) {
    lines.push(
      `⚠ ${pagesMissingAlt}/${total} pages have images with MISSING alt text → accessibility + image SEO issue`
    );
  }
  if (pagesThinContent > 0) {
    lines.push(
      `⚠ ${pagesThinContent}/${total} pages have THIN content (<300 words) → unlikely to rank well`
    );
  }
  if (pagesLowInternalLinks > 0) {
    lines.push(
      `⚠ ${pagesLowInternalLinks}/${total} pages have <3 internal links → weak internal link structure`
    );
  }
  if (pagesMissingOG > 0) {
    lines.push(
      `⚠ ${pagesMissingOG}/${total} pages are MISSING Open Graph tags → poor social sharing appearance`
    );
  }
  if (pagesMissingCanonical > 0) {
    lines.push(
      `⚠ ${pagesMissingCanonical}/${total} pages are MISSING canonical tags → duplicate content risk`
    );
  }
  if (pagesMissingH1 > 0) {
    lines.push(
      `⚠ ${pagesMissingH1}/${total} pages are MISSING H1 tags → critical heading structure issue`
    );
  }
  if (pagesMissingViewport > 0) {
    lines.push(
      `⚠ ${pagesMissingViewport}/${total} pages are MISSING viewport meta → mobile rendering issues`
    );
  }
  if (pagesLowExtractionConfidence > 0) {
    lines.push(
      `⚠ ${pagesLowExtractionConfidence}/${total} pages have LOW extraction confidence → content-depth and heading issues may be provisional`
    );
  }

  return { heading: 'Content Audit — Full Page-Level SEO Analysis', content: lines.join('\n') };
}

import {
  buildHistoricalEffectivenessSection,
  buildAdaptiveSystemRules,
} from '../feedback/learning-context.mjs';

function buildHistoricalSection(data, maxCategories) {
  return buildHistoricalEffectivenessSection(data.historicalEffectiveness, { maxCategories });
}

function buildAdaptiveRules(data) {
  return buildAdaptiveSystemRules(data.historicalEffectiveness);
}

// ── Phase 17: Keyword Intent Section ────────────────────────────────────

function buildKeywordIntentSection(data) {
  const intents = data.keywordIntents;
  if (!intents || !intents.totalClassified) {
    return { heading: 'Keyword Intent Analysis', content: '' };
  }

  const lines = [];
  lines.push(intents.summary || '');

  // High-value underperforming queries
  if (intents.highValueQueries?.length > 0) {
    lines.push('');
    lines.push(
      `🎯 HIGH-VALUE QUERIES NEEDING ATTENTION (transactional/commercial intent, underperforming):`
    );
    for (const q of intents.highValueQueries.slice(0, 8)) {
      lines.push(
        `• "${q.query}" [${q.intent}] — pos: ${safe(q.position)}, imp: ${fmt(q.impressions)}, biz value: ${q.businessValue}/10`
      );
      lines.push(
        `  Recommended content type: ${q.contentType}, likely SERP features: ${q.serpFeatures?.join(', ') || 'standard'}`
      );
    }
  }

  // Intent mismatches — highest ROI fixes
  if (intents.intentMismatches?.length > 0) {
    lines.push('');
    lines.push(
      `⚠ INTENT MISMATCHES (page content doesn't match search intent — fix these for highest ROI):`
    );
    for (const m of intents.intentMismatches.slice(0, 8)) {
      lines.push(`• "${m.query}" [${m.intent}] → ${m.page}`);
      lines.push(`  Problem: ${m.explanation}`);
      lines.push(`  Fix: ${m.fix}`);
    }
  }

  return {
    heading: 'Keyword Intent Analysis (Business Value Prioritization)',
    content: lines.join('\n'),
  };
}

// ── Phase 17: Search Appearances (SERP Features) ───────────────────────

function buildSearchAppearancesSection(data) {
  const appearances = data.searchAppearances || [];
  if (appearances.length === 0) {
    return { heading: 'SERP Features & Search Appearances', content: '' };
  }

  const lines = [];
  lines.push(`Your site appears in ${appearances.length} different SERP feature types:`);
  lines.push('');

  for (const sa of appearances) {
    const type = sa.searchAppearance || sa.type || 'unknown';
    lines.push(
      `• ${type}: ${fmt(sa.impressions || 0)} impressions, ${fmt(sa.clicks || 0)} clicks, CTR: ${pct(sa.ctr || 0)}, pos: ${safe(sa.position)}`
    );
  }

  // Missing features analysis
  const hasFeature = new Set(
    appearances.map((a) => (a.searchAppearance || a.type || '').toUpperCase())
  );
  const missingFeatures = [];
  if (!hasFeature.has('RICH_RESULT') && !hasFeature.has('FAQ_RICH_RESULT')) {
    missingFeatures.push('FAQ/Rich Results (add FAQ schema to eligible pages)');
  }
  if (!hasFeature.has('VIDEO')) {
    missingFeatures.push('Video Results (add video content + VideoObject schema)');
  }
  if (!hasFeature.has('REVIEW_SNIPPET')) {
    missingFeatures.push('Review Snippets (add Review/AggregateRating schema)');
  }

  if (missingFeatures.length > 0) {
    lines.push('');
    lines.push('MISSING SERP features (opportunities to capture):');
    for (const f of missingFeatures) {
      lines.push(`• ${f}`);
    }
  }

  return { heading: 'SERP Features & Search Appearances', content: lines.join('\n') };
}

// ── Phase 17: SERP Competitive Intelligence ─────────────────────────────

function buildSERPCompetitiveSection(data) {
  const serp = data.serpCompetition;
  if (!serp) {
    return { heading: 'Competitive SERP Intelligence', content: '' };
  }

  const lines = [];
  lines.push(`Analysis mode: ${serp.mode}`);

  // Competitor domains
  if (serp.competitors?.length > 0) {
    lines.push('');
    lines.push('Top competing domains in your keyword space:');
    for (const c of serp.competitors.slice(0, 5)) {
      lines.push(
        `• ${c.domain}: appears ${c.appearances}x, avg pos ${safe(c.avgPosition)}, keywords: ${c.keywords.slice(0, 3).join(', ')}`
      );
    }
  }

  // Content gaps
  if (serp.contentGaps?.length > 0) {
    lines.push('');
    lines.push(
      `⚠ CONTENT GAPS (${serp.contentGaps.length} keywords where competitors outrank you):`
    );
    for (const gap of serp.contentGaps.slice(0, 8)) {
      lines.push(`• "${gap.query}" — ${gap.explanation}`);
      if (gap.recommendation) {
        lines.push(`  → ${gap.recommendation}`);
      }
    }
  }

  // SERP feature opportunities
  if (serp.serpFeatures?.length > 0) {
    lines.push('');
    lines.push('SERP feature opportunities:');
    for (const f of serp.serpFeatures.slice(0, 8)) {
      lines.push(`• [${f.feature}] "${f.keyword}" — ${f.opportunity}`);
    }
  }

  // Competitive edges (protect these)
  if (serp.competitiveEdges?.length > 0) {
    lines.push('');
    lines.push('✅ COMPETITIVE EDGES (protect these positions):');
    for (const e of serp.competitiveEdges.slice(0, 5)) {
      lines.push(`• ${e.edge}`);
    }
  }

  // Cross-platform gaps
  if (serp.crossPlatformGaps?.length > 0) {
    lines.push('');
    lines.push('🔄 CROSS-PLATFORM GAPS (Google vs Bing divergence):');
    for (const g of serp.crossPlatformGaps.slice(0, 5)) {
      lines.push(`• ${g.explanation}`);
    }
  }

  return { heading: 'Competitive SERP Intelligence', content: lines.join('\n') };
}

// ── Phase 17: Indexing Status ───────────────────────────────────────────

function buildIndexingSection(data) {
  const idx = data.indexingResults;
  if (!idx || !idx.inspected) {
    return { heading: 'Indexing Status', content: '' };
  }

  const lines = [];
  lines.push(`${idx.inspected} URLs inspected:`);
  lines.push(`• Indexed: ${idx.summary?.indexed || 0}`);
  lines.push(`• Not indexed: ${idx.summary?.notIndexed || 0}`);
  if (idx.summary?.crawled) {
    lines.push(`• Crawled (not yet indexed): ${idx.summary.crawled}`);
  }

  // Indexing issues
  if (idx.issues?.length > 0) {
    lines.push('');
    lines.push('⚠ INDEXING ISSUES (fix these first — non-indexed pages get ZERO traffic):');
    for (const issue of idx.issues.slice(0, 10)) {
      lines.push(`• ${issue.url}: ${issue.status} — ${issue.reason || 'unknown reason'}`);
    }
  }

  // Indexing changes (newly deindexed)
  if (idx.changes?.length > 0) {
    lines.push('');
    lines.push('🚨 RECENT INDEXING CHANGES:');
    for (const change of idx.changes.slice(0, 5)) {
      lines.push(`• ${change.url}: ${change.previousStatus} → ${change.currentStatus}`);
    }
  }

  return {
    heading: 'Indexing Status (Pages Not Indexed = Zero Traffic)',
    content: lines.join('\n'),
  };
}

// ── Phase 17: Anomaly Alerts ────────────────────────────────────────────

function buildAnomalySection(data) {
  const anomalies = data.anomalyResults;
  if (!anomalies?.anomalies?.length) {
    return { heading: 'Anomaly Alerts', content: '' };
  }

  const lines = [];
  const stats = anomalies.stats || {};
  lines.push(
    `${stats.total || anomalies.anomalies.length} anomalies detected (${stats.critical || 0} critical, ${stats.warning || 0} warning):`
  );
  lines.push('');

  for (const a of anomalies.anomalies.slice(0, 10)) {
    const severity = a.severity || 'info';
    const emoji = severity === 'critical' ? '🚨' : severity === 'warning' ? '⚠' : 'ℹ';
    lines.push(`${emoji} [${severity}] ${a.metric || a.type}: ${a.message || a.description}`);
    if (a.currentValue !== undefined && a.previousValue !== undefined) {
      lines.push(
        `  Previous: ${a.previousValue} → Current: ${a.currentValue} (${a.changePercent ? a.changePercent + '%' : 'changed'})`
      );
    }
  }

  return {
    heading: 'Anomaly Alerts (Sudden Changes Requiring Investigation)',
    content: lines.join('\n'),
  };
}

// ── Phase 17: Cross-Platform Section (Google vs Bing) ───────────────────

function buildCrossPlatformSection(data) {
  const bing = data.bing;
  if (!bing?.queries?.length) {
    return { heading: 'Cross-Platform Analysis', content: '' };
  }

  const bingQueries = bing.queries || [];
  const gscQueries = data.gsc?.queries || [];

  const lines = [];
  lines.push(`Bing data: ${bingQueries.length} keywords tracked`);

  // Overall Bing stats
  const bingTotalClicks = bingQueries.reduce((s, q) => s + (q.clicks || 0), 0);
  const bingTotalImp = bingQueries.reduce((s, q) => s + (q.impressions || 0), 0);
  const bingAvgPos =
    bingQueries.length > 0
      ? bingQueries.reduce((s, q) => s + (q.position || 0), 0) / bingQueries.length
      : 0;
  lines.push(
    `Bing totals: ${fmt(bingTotalImp)} impressions, ${fmt(bingTotalClicks)} clicks, avg pos ${safe(bingAvgPos)}`
  );

  // Top Bing queries not in GSC top queries
  const gscQuerySet = new Set(gscQueries.map((q) => q.query?.toLowerCase()));
  const bingOnly = bingQueries
    .filter((q) => !gscQuerySet.has((q.query || q.keyword || '').toLowerCase()))
    .sort((a, b) => (b.impressions || 0) - (a.impressions || 0))
    .slice(0, 5);

  if (bingOnly.length > 0) {
    lines.push('');
    lines.push('Bing-only keywords (not tracked in Google — potential Google opportunities):');
    for (const q of bingOnly) {
      lines.push(
        `• "${q.query || q.keyword}" — ${fmt(q.impressions || 0)} imp, pos: ${safe(q.position)}`
      );
    }
  }

  // Bing top performers
  const bingTop = bingQueries.sort((a, b) => (b.clicks || 0) - (a.clicks || 0)).slice(0, 5);
  if (bingTop.length > 0) {
    lines.push('');
    lines.push('Top Bing keywords by clicks:');
    for (const q of bingTop) {
      lines.push(
        `• "${q.query || q.keyword}" — ${fmt(q.clicks || 0)} clicks, ${fmt(q.impressions || 0)} imp, pos: ${safe(q.position)}`
      );
    }
  }

  return { heading: 'Cross-Platform Analysis: Google vs Bing', content: lines.join('\n') };
}

// ── Section 16: Core Web Vitals / PageSpeed ─────────────────────────────

function buildPageSpeedSection(data) {
  const ps = data.pageSpeedResults;
  if (!ps?.pages?.length) {
    return { heading: 'Core Web Vitals & Page Speed', content: '' };
  }

  const lines = [];
  const summary = ps.summary || {};

  // Site-wide summary
  if (summary.avgPerformanceScore !== undefined) {
    const avgScore = Math.round(summary.avgPerformanceScore);
    const scoreLabel = avgScore >= 90 ? 'GOOD' : avgScore >= 50 ? 'NEEDS WORK' : 'POOR';
    lines.push(`Site-wide performance score: ${avgScore}/100 (${scoreLabel})`);
  }

  // CWV pass/fail overview
  if (summary.cwvPassing !== undefined || summary.cwvFailing !== undefined) {
    const total = (summary.cwvPassing || 0) + (summary.cwvFailing || 0);
    const passRate = total > 0 ? (((summary.cwvPassing || 0) / total) * 100).toFixed(0) : '?';
    lines.push(
      `CWV pass rate: ${passRate}% of pages pass all Core Web Vitals (${summary.cwvPassing || 0}/${total})`
    );
  }

  // Per-page breakdown
  lines.push('');
  lines.push('Per-page breakdown (top pages by traffic):');
  for (const page of ps.pages.slice(0, 10)) {
    const score = page.performanceScore !== undefined ? Math.round(page.performanceScore) : '?';
    const path = page.url ? new URL(page.url).pathname : page.url;
    const cwv = page.cwv || {};

    const parts = [`Score: ${score}/100`];
    if (cwv.lcp?.value !== undefined) {
      parts.push(`LCP: ${safe(cwv.lcp.value / 1000, 2)}s [${cwv.lcp.rating || '?'}]`);
    }
    if (cwv.inp?.value !== undefined) {
      parts.push(`INP: ${safe(cwv.inp.value, 0)}ms [${cwv.inp.rating || '?'}]`);
    }
    if (cwv.cls?.value !== undefined) {
      parts.push(`CLS: ${safe(cwv.cls.value, 3)} [${cwv.cls.rating || '?'}]`);
    }
    if (cwv.fcp?.value !== undefined) {
      parts.push(`FCP: ${safe(cwv.fcp.value / 1000, 2)}s`);
    }

    lines.push(`• ${path} — ${parts.join(', ')}`);
  }

  // Top issues across all pages
  if (summary.topIssues?.length) {
    lines.push('');
    lines.push('Top issues (site-wide):');
    for (const issue of summary.topIssues.slice(0, 8)) {
      lines.push(`• ${issue.title} — affects ${issue.count} page(s), severity: ${issue.severity}`);
    }
  }

  // CWV failing summary
  if (summary.cwvFailing > 0) {
    lines.push('');
    const total = (summary.cwvPassing || 0) + summary.cwvFailing;
    lines.push(`⚠ ${summary.cwvFailing} of ${total} pages failing Core Web Vitals thresholds`);
  }

  return { heading: 'Core Web Vitals & Page Speed', content: lines.join('\n') };
}

// ── Section 17: Domain Authority / Backlinks ────────────────────────────

function buildBacklinkSection(data) {
  const bl = data.backlinkAnalysis;
  if (!bl) {
    return { heading: 'Domain Authority & Backlink Analysis', content: '' };
  }

  const lines = [];

  // Authority overview
  const mode = bl.mode === 'api' ? 'API data' : 'GSC-estimated heuristic';
  lines.push(`Analysis mode: ${mode}`);
  lines.push(
    `Domain authority score: ${safe(bl.authorityScore, 0)}/100 (${bl.estimatedAuthority || '?'})`
  );

  // Authority signals
  if (bl.signals?.length) {
    lines.push('');
    lines.push('Authority signals:');
    for (const sig of bl.signals) {
      lines.push(
        `• ${sig.signal || sig.name}: ${sig.description || sig.value} — ${sig.impact || sig.interpretation || ''}`
      );
    }
  }

  // API-specific metrics
  if (bl.mode === 'api' && bl.metrics) {
    const m = bl.metrics;
    lines.push('');
    lines.push('Backlink metrics:');
    if (m.totalBacklinks !== undefined) {
      lines.push(`• Total backlinks: ${fmt(m.totalBacklinks)}`);
    }
    if (m.referringDomains !== undefined) {
      lines.push(`• Referring domains: ${fmt(m.referringDomains)}`);
    }
    if (m.domainRating !== undefined) {
      lines.push(`• Domain rating: ${safe(m.domainRating, 0)}`);
    }
    if (m.domainAuthority !== undefined) {
      lines.push(`• Domain authority: ${safe(m.domainAuthority, 0)}`);
    }
  }

  // Page-level bottlenecks
  if (bl.pageBottlenecks?.length) {
    lines.push('');
    lines.push('Pages where authority (not content) is the ranking bottleneck:');
    for (const pb of bl.pageBottlenecks.slice(0, 8)) {
      const path = pb.page ? new URL(pb.page).pathname : pb.page;
      lines.push(
        `• ${path} — avg pos: ${safe(pb.avgPosition)}, imp: ${fmt(pb.impressions)}, reason: ${pb.bottleneck || 'low authority'}`
      );
    }
  }

  // Recommendations
  if (bl.recommendations?.length) {
    lines.push('');
    lines.push('Authority-building recommendations:');
    for (const rec of bl.recommendations.slice(0, 5)) {
      if (typeof rec === 'string') {
        lines.push(`• ${rec}`);
      } else {
        lines.push(`• [${rec.priority || 'medium'}] ${rec.action}`);
      }
    }
  }

  return { heading: 'Domain Authority & Backlink Analysis', content: lines.join('\n') };
}

// ── Section 18: Content Briefs (Opportunity-driven) ─────────────────────

function buildContentBriefSection(data) {
  const briefs = data.contentBriefs;
  if (!briefs?.briefs?.length) {
    return { heading: 'Content Brief Opportunities', content: '' };
  }

  const lines = [];
  const summary = briefs.summary || {};

  lines.push(
    `Content briefs generated: ${briefs.briefs.length} (from ${summary.totalCandidates || '?'} candidates)`
  );
  if (summary.estimatedTotalTrafficPotential) {
    lines.push(
      `Estimated total traffic potential: ${fmt(summary.estimatedTotalTrafficPotential)} monthly visits`
    );
  }

  // Top briefs
  lines.push('');
  lines.push('Top content opportunities to create:');
  for (const brief of briefs.briefs.slice(0, 8)) {
    lines.push('');
    // Use titles array (first option) or primaryKeyword as fallback
    const displayTitle =
      (brief.titles && brief.titles[0]) || brief.title || brief.primaryKeyword || 'Untitled';
    lines.push(`■ "${displayTitle}"`);
    const intentType = brief.intent?.type || brief.searchIntent || 'informational';
    if (brief.primaryKeyword) {
      lines.push(`  Primary keyword: "${brief.primaryKeyword}" (${intentType} intent)`);
    }
    if (brief.trafficPotential) {
      lines.push(`  Estimated traffic: ${fmt(brief.trafficPotential)}/mo`);
    }
    if (brief.estimatedTraffic) {
      lines.push(`  Estimated traffic: ${fmt(brief.estimatedTraffic)}/mo`);
    }
    const wordCount =
      typeof brief.wordCountTarget === 'object'
        ? brief.wordCountTarget?.target
        : brief.wordCountTarget || brief.recommendedWordCount;
    if (wordCount) {
      lines.push(`  Recommended length: ${fmt(wordCount)} words`);
    }
    if (brief.outline?.length) {
      lines.push('  Suggested outline:');
      for (const h2 of brief.outline.slice(0, 5)) {
        lines.push(`    - ${h2}`);
      }
    }
    if (brief.relatedKeywords?.length) {
      lines.push(
        `  Related keywords to include: ${brief.relatedKeywords
          .slice(0, 5)
          .map((k) => `"${k}"`)
          .join(', ')}`
      );
    }
    const links = brief.internalLinks || brief.internalLinkTargets || [];
    if (links.length) {
      const linkTargets = links
        .slice(0, 3)
        .map((l) => (typeof l === 'string' ? l : l.target || l.page || ''))
        .filter(Boolean);
      if (linkTargets.length) {
        lines.push(`  Internal link to: ${linkTargets.join(', ')}`);
      }
    }
    const schema = brief.schemaType || brief.schemaRecommendation;
    if (schema) {
      lines.push(`  Schema markup: ${schema}`);
    }
  }

  // Sources breakdown
  if (summary.topicSources) {
    lines.push('');
    lines.push('Brief sources:');
    const src = summary.topicSources;
    if (src.contentGaps) {
      lines.push(`• Content gaps: ${src.contentGaps}`);
    }
    if (src.clusterGaps) {
      lines.push(`• Cluster/pillar gaps: ${src.clusterGaps}`);
    }
    if (src.strikingDistance) {
      lines.push(`• Striking-distance opportunities: ${src.strikingDistance}`);
    }
  }

  return { heading: 'Content Brief Opportunities', content: lines.join('\n') };
}

// ── Formatting helpers ─────────────────────────────────────────────────

function fmt(n) {
  if (n === undefined || n === null) {
    return '0';
  }
  if (n >= 1_000_000) {
    return (n / 1_000_000).toFixed(1) + 'M';
  }
  if (n >= 1_000) {
    return (n / 1_000).toFixed(1) + 'K';
  }
  return String(Math.round(n));
}

function pct(v) {
  if (v === undefined || v === null) {
    return '0%';
  }
  // If the value looks like a ratio (< 1), convert to percentage
  if (Math.abs(v) < 1) {
    return (v * 100).toFixed(1) + '%';
  }
  return v.toFixed(1) + '%';
}

/** Safe toFixed — returns fallback string if value is undefined/null/NaN */
function safe(v, decimals = 1, fallback = '?') {
  if (v === undefined || v === null || isNaN(v)) {
    return fallback;
  }
  return Number(v).toFixed(decimals);
}
