/**
 * Opportunity Scoring Engine
 * Scores every keyword and page by potential click impact.
 *
 * Keyword score = impressions × positionGap × ctrGap
 *   - positionGap: how far from position 1 (bigger = more room to grow)
 *   - ctrGap: expected CTR at current position minus actual CTR
 *
 * Page score = aggregate opportunity across its keyword portfolio.
 *
 * Input: consolidated data object (from consolidator.mjs)
 * Output: { keywordOpportunities[], pageOpportunities[], quickWins[], stats }
 */

export function scoreOpportunities(consolidated) {
  const gsc = consolidated?.gsc;
  if (!gsc?.queries?.length) {
    return {
      keywordOpportunities: [],
      pageOpportunities: [],
      quickWins: [],
      stats: { totalKeywords: 0, totalPages: 0, scoredKeywords: 0, scoredPages: 0, totalPotentialClicks: 0 }
    };
  }

  const queries = gsc.queries;
  const pages = gsc.pages || [];
  const queryPageMap = gsc.queryPageMap || [];
  const deviceBreakdown = consolidated.deviceBreakdown || [];

  // ── Score keywords ────────────────────────────────────────────────────
  const keywordOpportunities = queries
    .map(q => scoreKeyword(q))
    .filter(k => k.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 50);

  // ── Score pages ───────────────────────────────────────────────────────
  const pageOpportunities = scorePages(pages, queryPageMap, deviceBreakdown);

  // ── Quick wins: low effort, high potential ────────────────────────────
  const quickWins = identifyQuickWins(queries, queryPageMap, consolidated);

  // ── Stats ─────────────────────────────────────────────────────────────
  const totalPotentialClicks = keywordOpportunities.reduce((s, k) => s + k.potentialClicks, 0);

  return {
    keywordOpportunities,
    pageOpportunities,
    quickWins,
    stats: {
      totalKeywords: queries.length,
      totalPages: pages.length,
      scoredKeywords: keywordOpportunities.length,
      scoredPages: pageOpportunities.length,
      totalPotentialClicks: Math.round(totalPotentialClicks)
    }
  };
}

// ─── Expected CTR Curve ─────────────────────────────────────────────────────
// Based on industry averages for organic search results.

const EXPECTED_CTR = [
  0.316,  // position 1
  0.241,  // position 2
  0.186,  // position 3
  0.108,  // position 4
  0.078,  // position 5
  0.063,  // position 6
  0.051,  // position 7
  0.041,  // position 8
  0.032,  // position 9
  0.031,  // position 10
  0.021,  // position 11-15 (avg)
  0.021,
  0.021,
  0.021,
  0.021,
  0.010,  // position 16-20 (avg)
  0.010,
  0.010,
  0.010,
  0.010
];

function getExpectedCTR(position) {
  const idx = Math.max(0, Math.min(Math.round(position) - 1, EXPECTED_CTR.length - 1));
  return EXPECTED_CTR[idx];
}

// ─── Keyword Scoring ────────────────────────────────────────────────────────

function scoreKeyword(query) {
  const { impressions, clicks, ctr, position } = query;

  // Position gap: room to grow (1 = already #1, 19 = lots of room)
  const positionGap = Math.max(0, Math.min(position - 1, 19));

  // CTR gap: are we underperforming for this position?
  const expectedCTR = getExpectedCTR(position);
  const ctrGap = Math.max(0, expectedCTR - ctr);

  // Raw opportunity = impressions × positionGap × ctrGap
  // This rewards: high volume keywords, far from #1, with CTR below expectations
  const rawScore = impressions * (positionGap / 19) * (1 + ctrGap * 10);

  // Potential additional clicks if we moved to position 1
  const currentClicks = clicks;
  const potentialClicks = Math.max(0, impressions * EXPECTED_CTR[0] - currentClicks);

  // Category based on actionability
  const category = categorizeOpportunity(position, impressions, ctr);

  return {
    query: query.query,
    position: parseFloat(position.toFixed(1)),
    impressions,
    clicks,
    ctr: parseFloat(ctr.toFixed(4)),
    expectedCTR: parseFloat(expectedCTR.toFixed(4)),
    ctrGap: parseFloat(ctrGap.toFixed(4)),
    potentialClicks: Math.round(potentialClicks),
    score: Math.round(rawScore * 100) / 100,
    category
  };
}

function categorizeOpportunity(position, impressions, ctr) {
  if (position <= 3 && ctr < getExpectedCTR(position) * 0.7) {return 'ctr_optimization';}
  if (position >= 4 && position <= 10) {return 'page_one_push';}
  if (position >= 11 && position <= 20) {return 'striking_distance';}
  if (position > 20 && impressions > 100) {return 'content_gap';}
  return 'long_tail';
}

// ─── Page Scoring ───────────────────────────────────────────────────────────

function scorePages(pages, queryPageMap, deviceBreakdown) {
  if (pages.length === 0) {return [];}

  // Build page → keyword opportunity map
  const pageKeywords = {};
  for (const row of queryPageMap) {
    if (!pageKeywords[row.page]) {pageKeywords[row.page] = [];}
    pageKeywords[row.page].push(row);
  }

  // Compute mobile penalty indicator
  const hasMobileData = deviceBreakdown && deviceBreakdown.length >= 2;

  return pages
    .map(page => {
      const keywords = pageKeywords[page.page] || [];
      const keywordScores = keywords.map(k => scoreKeyword(k));

      const totalOpportunityScore = keywordScores.reduce((s, k) => s + k.score, 0);
      const totalPotentialClicks = keywordScores.reduce((s, k) => s + k.potentialClicks, 0);
      const keywordCount = keywords.length;

      // Category distribution
      const categories = {};
      for (const k of keywordScores) {
        categories[k.category] = (categories[k.category] || 0) + 1;
      }

      return {
        page: page.page,
        position: parseFloat((page.position || 0).toFixed(1)),
        impressions: page.impressions || 0,
        clicks: page.clicks || 0,
        ctr: parseFloat((page.ctr || 0).toFixed(4)),
        keywordCount,
        opportunityScore: Math.round(totalOpportunityScore * 100) / 100,
        potentialClicks: Math.round(totalPotentialClicks),
        categories
      };
    })
    .filter(p => p.opportunityScore > 0)
    .sort((a, b) => b.opportunityScore - a.opportunityScore)
    .slice(0, 30);
}

// ─── Quick Wins ─────────────────────────────────────────────────────────────
// Keywords that need minimal effort for maximum gain.

function identifyQuickWins(queries, queryPageMap, consolidated) {
  const wins = [];

  // 1. CTR optimization: Top 3 position but below expected CTR → fix title/description
  const ctrWins = queries
    .filter(q => q.position <= 3 && q.ctr < getExpectedCTR(q.position) * 0.7 && q.impressions > 50)
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 10)
    .map(q => ({
      type: 'ctr_optimization',
      query: q.query,
      page: findBestPage(q.query, queryPageMap),
      position: parseFloat(q.position.toFixed(1)),
      currentCTR: parseFloat(q.ctr.toFixed(4)),
      expectedCTR: parseFloat(getExpectedCTR(q.position).toFixed(4)),
      potentialClicks: Math.round(q.impressions * (getExpectedCTR(q.position) - q.ctr)),
      action: 'Optimize title tag and meta description to improve CTR',
      effort: 'low',
      impact: 'high'
    }));

  // 2. Striking distance: Position 4-10, decent impressions → on-page optimization
  const strikingWins = queries
    .filter(q => q.position >= 4 && q.position <= 10 && q.impressions > 100)
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 10)
    .map(q => ({
      type: 'striking_distance',
      query: q.query,
      page: findBestPage(q.query, queryPageMap),
      position: parseFloat(q.position.toFixed(1)),
      currentCTR: parseFloat(q.ctr.toFixed(4)),
      potentialClicks: Math.round(q.impressions * (EXPECTED_CTR[0] - q.ctr)),
      action: 'Strengthen content depth and internal linking for this keyword',
      effort: 'medium',
      impact: 'high'
    }));

  // 3. Almost page one: Position 11-15 → small nudge needed
  const almostWins = queries
    .filter(q => q.position >= 11 && q.position <= 15 && q.impressions > 50)
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 10)
    .map(q => ({
      type: 'almost_page_one',
      query: q.query,
      page: findBestPage(q.query, queryPageMap),
      position: parseFloat(q.position.toFixed(1)),
      currentCTR: parseFloat(q.ctr.toFixed(4)),
      potentialClicks: Math.round(q.impressions * EXPECTED_CTR[4]), // Assume page 1 mid
      action: 'Add internal links and expand content section for this topic',
      effort: 'medium',
      impact: 'medium'
    }));

  wins.push(...ctrWins, ...strikingWins, ...almostWins);

  return wins
    .sort((a, b) => b.potentialClicks - a.potentialClicks)
    .slice(0, 20);
}

function findBestPage(query, queryPageMap) {
  const matches = queryPageMap
    .filter(r => r.query === query)
    .sort((a, b) => a.position - b.position);
  return matches.length > 0 ? matches[0].page : null;
}
