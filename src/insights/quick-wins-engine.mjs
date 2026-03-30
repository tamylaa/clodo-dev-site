/**
 * Quick Wins Engine
 *
 * Identifies fast, high-impact SEO improvements that users can execute in
 * under 15 minutes for measurable click gains.
 *
 * Three classes of quick wins:
 *
 * 1. **Striking Distance** — Keywords at position 4-10 with high impressions.
 *    Small on-page improvements can push them onto page 1.
 *    Data: consolidatedData.gscSummary.strikingDistance[]
 *
 * 2. **High Impression / Low CTR** — Keywords with lots of search visibility
 *    but poor click-through. Better titles/descriptions can fix this.
 *    Data: consolidatedData.gscSummary.highImpLowCtr[]
 *
 * 3. **Almost-There Pages** — Pages at position 1-3 but with below-average CTR
 *    for their position. Usually means the title/description isn't compelling enough.
 *    Data: derived from consolidatedData.pages[]
 *
 * For each quick win, we project the monthly click gain based on:
 *   - Position-based expected CTR curves
 *   - Current vs expected CTR gap
 *   - Total impressions
 */

/** Expected CTR by position (based on industry averages) */
const EXPECTED_CTR_BY_POSITION = {
  1: 0.316,
  2: 0.241,
  3: 0.186,
  4: 0.111,
  5: 0.081,
  6: 0.063,
  7: 0.052,
  8: 0.044,
  9: 0.038,
  10: 0.033,
  11: 0.026,
  12: 0.023,
  13: 0.02,
  14: 0.018,
  15: 0.016,
  16: 0.014,
  17: 0.013,
  18: 0.012,
  19: 0.011,
  20: 0.01,
};

/**
 * @param {Object} consolidatedData - Output of consolidateData()
 * @returns {import('./insights-engine.mjs').InsightResult[]}
 */
export function detectQuickWins(consolidatedData) {
  /** @type {import('./insights-engine.mjs').InsightResult[]} */
  const insights = [];

  // ── 1. Striking Distance keywords ────────────────────────────────
  const strikingDistance = consolidatedData?.gscSummary?.strikingDistance || [];
  for (const kw of strikingDistance.slice(0, 10)) {
    const currentPos = Math.round(kw.position);
    const targetPos = Math.max(1, currentPos - 3); // Aim to improve by 3 positions
    const expectedCTR = EXPECTED_CTR_BY_POSITION[targetPos] || 0.05;
    const currentCTR = kw.impressions > 0 ? kw.clicks / kw.impressions : 0;
    const projectedGain = Math.round((expectedCTR - currentCTR) * kw.impressions);

    if (projectedGain <= 0) {
      continue;
    }

    insights.push({
      type: 'quick-win',
      severity: projectedGain > 50 ? 'high' : projectedGain > 20 ? 'medium' : 'low',
      title: `"${_truncate(kw.query, 35)}" → page 1 opportunity`,
      description: `Currently at position ${currentPos.toFixed(1)} with ${kw.impressions.toLocaleString()} impressions. Moving to position ${targetPos} could unlock ~${projectedGain} extra clicks/month.`,
      data: {
        query: kw.query,
        currentPosition: currentPos,
        targetPosition: targetPos,
        impressions: kw.impressions,
        currentClicks: kw.clicks,
        currentCTR: Math.round(currentCTR * 10000) / 100,
        expectedCTR: Math.round(expectedCTR * 10000) / 100,
        projectedGain,
        category: 'striking-distance',
      },
      suggestedAction: `Strengthen on-page SEO for "${kw.query}": ensure it's in the H1, first paragraph, and meta title. Add 2-3 internal links from high-authority pages.`,
      projectedImpact: projectedGain,
      agentAction: `optimize_for_keyword:${kw.query}`,
    });
  }

  // ── 2. High Impression / Low CTR keywords ────────────────────────
  const highImpLowCtr = consolidatedData?.gscSummary?.highImpLowCtr || [];
  for (const kw of highImpLowCtr.slice(0, 10)) {
    const pos = Math.round(kw.position);
    const expectedCTR = EXPECTED_CTR_BY_POSITION[pos] || 0.03;
    const ctrGap = expectedCTR - kw.ctr;

    if (ctrGap <= 0.01) {
      continue;
    } // Already at or above expected CTR

    const projectedGain = Math.round(ctrGap * kw.impressions);
    if (projectedGain <= 0) {
      continue;
    }

    insights.push({
      type: 'quick-win',
      severity: projectedGain > 100 ? 'high' : projectedGain > 30 ? 'medium' : 'low',
      title: `"${_truncate(kw.query, 35)}" has ${Math.round(ctrGap * 100)}% CTR gap`,
      description: `At position ${pos}, the expected CTR is ${(expectedCTR * 100).toFixed(1)}% but you're getting ${(kw.ctr * 100).toFixed(1)}%. With ${kw.impressions.toLocaleString()} impressions, a better title could add ~${projectedGain} clicks/month.`,
      data: {
        query: kw.query,
        position: pos,
        impressions: kw.impressions,
        currentCTR: Math.round(kw.ctr * 10000) / 100,
        expectedCTR: Math.round(expectedCTR * 10000) / 100,
        ctrGap: Math.round(ctrGap * 10000) / 100,
        projectedGain,
        category: 'ctr-gap',
      },
      suggestedAction: `Rewrite your title tag for "${kw.query}" — add numbers, power words, or a clear benefit. Current title isn't compelling enough for the search intent.`,
      projectedImpact: projectedGain,
      agentAction: `rewrite_meta:${kw.query}`,
    });
  }

  // ── 3. Low-performing pages (high impressions, low CTR) ──────────
  const pages = consolidatedData?.gscSummary?.lowPerformingPages || [];
  for (const page of pages.slice(0, 5)) {
    const pos = Math.round(page.position);
    const expectedCTR = EXPECTED_CTR_BY_POSITION[pos] || 0.02;
    const ctrGap = expectedCTR - page.ctr;
    if (ctrGap <= 0.005) {
      continue;
    }

    const projectedGain = Math.round(ctrGap * page.impressions);
    if (projectedGain <= 0) {
      continue;
    }

    insights.push({
      type: 'quick-win',
      severity: projectedGain > 50 ? 'medium' : 'low',
      title: `${_shortPath(page.page)} underperforming by ${Math.round(ctrGap * 100)}%`,
      description: `This page gets ${page.impressions.toLocaleString()} impressions at position ${pos} but only ${(page.ctr * 100).toFixed(1)}% CTR (expected: ${(expectedCTR * 100).toFixed(1)}%). A title/meta rewrite could add ~${projectedGain} clicks/month.`,
      data: {
        page: page.page,
        position: pos,
        impressions: page.impressions,
        currentCTR: Math.round(page.ctr * 10000) / 100,
        expectedCTR: Math.round(expectedCTR * 10000) / 100,
        projectedGain,
        category: 'page-ctr-gap',
      },
      suggestedAction: `Audit the title and meta description of ${_shortPath(page.page)}. Test a rewrite that better matches search intent.`,
      projectedImpact: projectedGain,
      agentAction: `rewrite_meta:${page.page}`,
    });
  }

  // ── Summary insight ──────────────────────────────────────────────
  const totalGain = insights.reduce((s, i) => s + i.projectedImpact, 0);
  if (insights.length > 3 && totalGain > 50) {
    insights.unshift({
      type: 'quick-win',
      severity: totalGain > 500 ? 'high' : 'medium',
      title: `${insights.length} quick wins → +${totalGain} clicks/month`,
      description: `We found ${insights.length} improvements that could increase your traffic by ~${totalGain} clicks/month. Most take under 15 minutes each.`,
      data: {
        totalWins: insights.length,
        totalProjectedGain: totalGain,
        breakdown: {
          strikingDistance: insights.filter((i) => i.data?.category === 'striking-distance').length,
          ctrGap: insights.filter((i) => i.data?.category === 'ctr-gap').length,
          pageCtrGap: insights.filter((i) => i.data?.category === 'page-ctr-gap').length,
        },
      },
      suggestedAction: `Start with the highest-impact quick wins. Each one is a simple title/meta/content tweak that compounds over time.`,
      projectedImpact: totalGain,
    });
  }

  return insights;
}

// ── Helpers ──────────────────────────────────────────────────────────────

function _truncate(str, max) {
  return str.length > max ? str.slice(0, max - 1) + '…' : str;
}

function _shortPath(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return url.length > 60 ? url.slice(0, 57) + '...' : url;
  }
}
