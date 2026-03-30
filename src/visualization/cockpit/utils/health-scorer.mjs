/**
 * Health Score Engine
 *
 * Computes a 0-100 health score from multiple signals:
 *   - CTR performance (20 pts) vs industry benchmarks
 *   - Position quality (20 pts) % of keywords on page 1
 *   - Technical health (20 pts) issues found / pages audited
 *   - Trend direction (20 pts) improving / stable / declining
 *   - Core Web Vitals (20 pts) page speed & CWV pass rate
 *
 * Used by: cockpit-renderer.mjs → renderCockpit()
 */

/**
 * Compute a 0-100 health score from multiple signals.
 *
 * @param {Object} consolidatedData - All analytics data
 * @param {Object} kpiData - Formatted KPI cards data
 * @param {Array} insights - Computed insights (to count issues)
 * @param {Object} contentInsights - Content audit results
 * @param {Object} pageSpeed - Core Web Vitals data
 * @returns {Object} { score, grade, emoji, breakdown, ringColor, pathToC }
 */
export function computeHealthScore(
  consolidatedData,
  kpiData,
  insights,
  contentInsights,
  pageSpeed
) {
  let score = 50; // baseline
  const breakdown = [];

  const kpis = kpiData?.kpis || [];
  const avgCTR = kpis.find((k) => k.label === 'Avg CTR')?.value || 0;
  const avgPos = kpis.find((k) => k.label === 'Avg Position')?.value || 0;
  const totalClicks = kpis.find((k) => k.label === 'Total Clicks')?.value || 0;
  const totalImp = kpis.find((k) => k.label === 'Total Impressions')?.value || 0;

  // ─── CTR SCORING (20 pts) ───────────────────────────────────────
  let ctrScore;
  if (avgCTR >= 5) {
    ctrScore = 20; // excellent
  } else if (avgCTR >= 3) {
    ctrScore = 16; // good
  } else if (avgCTR >= 2) {
    ctrScore = 12; // ok
  } else if (avgCTR > 0) {
    ctrScore = 8; // poor
  } else {
    ctrScore = 0; // no clicks
  }

  const ctrMeaning =
    ctrScore >= 16
      ? 'Your search results are highly clickable and engaging users effectively.'
      : ctrScore >= 12
        ? 'Your search results are moderately engaging but could be more compelling.'
        : ctrScore >= 8
          ? 'Your pages appear in search but almost no one clicks through.'
          : 'Your search results are not resonating with users at all.';

  const ctrAction =
    ctrScore >= 16
      ? 'Keep optimizing titles and descriptions for continued success.'
      : ctrScore >= 12
        ? 'Test different title variations to improve click-through rates.'
        : ctrScore >= 8
          ? 'Fix title tags on your zero-click page-1 keywords to improve this score.'
          : 'Rewrite meta titles and descriptions to be more compelling and relevant.';

  breakdown.push({
    label: 'CTR Performance',
    score: ctrScore,
    max: 20,
    meaning: ctrMeaning,
    action: ctrAction,
  });

  // ─── POSITION SCORING (20 pts) ──────────────────────────────────
  let posScore;
  if (avgPos <= 5) {
    posScore = 20; // top positions
  } else if (avgPos <= 10) {
    posScore = 15; // page 1
  } else if (avgPos <= 20) {
    posScore = 10; // page 2
  } else {
    posScore = 5; // beyond page 2
  }

  const posMeaning =
    posScore >= 15
      ? 'Most of your keywords rank on the first page of search results.'
      : posScore >= 10
        ? 'Many keywords are on page 1, but some are buried deeper.'
        : posScore >= 5
          ? 'Your average position suggests most traffic comes from page 2+ results.'
          : 'Your keywords are ranking very deep in search results.';

  const posAction =
    posScore >= 15
      ? 'Focus on maintaining top positions with ongoing content updates.'
      : posScore >= 10
        ? 'Optimize underperforming page-2 keywords to reach page 1.'
        : posScore >= 5
          ? 'Target page-1 keywords with content and technical improvements.'
          : 'Build backlinks and improve content quality for better rankings.';

  breakdown.push({
    label: 'Search Positions',
    score: posScore,
    max: 20,
    meaning: posMeaning,
    action: posAction,
  });

  // ─── TECHNICAL HEALTH (20 pts) ──────────────────────────────────
  const criticalInsights = insights.filter((i) => i.severity === 'critical').length;
  const highInsights = insights.filter((i) => i.severity === 'high').length;
  const techDeduction = Math.min(20, criticalInsights * 6 + highInsights * 3);
  const techScore = Math.max(0, 20 - techDeduction);

  const techMeaning =
    techScore >= 15
      ? 'Your site has minimal technical issues affecting search performance.'
      : techScore >= 10
        ? 'Some technical issues are present but not severely impacting rankings.'
        : techScore >= 5
          ? 'Multiple technical problems are likely hurting your search visibility.'
          : 'Critical technical issues are severely damaging your search performance.';

  const techAction =
    techScore >= 15
      ? 'Monitor for new technical issues and maintain current standards.'
      : techScore >= 10
        ? 'Address high-severity technical issues to prevent ranking drops.'
        : techScore >= 5
          ? 'Fix critical technical problems like broken links and slow pages.'
          : 'Resolve all critical technical issues immediately to stop ranking damage.';

  breakdown.push({
    label: 'Technical Health',
    score: techScore,
    max: 20,
    meaning: techMeaning,
    action: techAction,
  });

  // ─── TREND DIRECTION (20 pts) ───────────────────────────────────
  const trendKpi = kpis.find((k) => k.delta !== undefined);
  let trendScore;
  if (!trendKpi) {
    trendScore = 10; // no data
  } else if (trendKpi.delta > 5) {
    trendScore = 20; // strong growth
  } else if (trendKpi.delta > 0) {
    trendScore = 15; // growing
  } else if (trendKpi.delta > -5) {
    trendScore = 10; // stable
  } else {
    trendScore = 5; // declining
  }

  const trendMeaning =
    trendScore >= 15
      ? 'Your search traffic is growing, indicating successful optimization efforts.'
      : trendScore >= 10
        ? 'Your search performance is stable with no major changes.'
        : trendScore >= 5
          ? 'Your search traffic is declining, requiring immediate attention.'
          : 'Your search visibility is in serious decline and needs urgent fixes.';

  const trendAction =
    trendScore >= 15
      ? 'Continue current strategies that are driving growth.'
      : trendScore >= 10
        ? 'Monitor trends closely and be ready to act on changes.'
        : trendScore >= 5
          ? 'Identify and fix recent changes that caused the decline.'
          : "Conduct a comprehensive audit to identify what's causing the traffic drop.";

  breakdown.push({
    label: 'Trend Direction',
    score: trendScore,
    max: 20,
    meaning: trendMeaning,
    action: trendAction,
  });

  // ─── CORE WEB VITALS (20 pts) ───────────────────────────────────
  let cwvScore;
  let hasCWVData = false;
  if (pageSpeed?.summary) {
    const passing = pageSpeed.summary.cwvPassing || 0;
    const total = pageSpeed.summary.cwvTotal || 1;
    const passRate = total > 0 ? passing / total : 0;
    const perfScore = pageSpeed.summary.avgPerformanceScore || 50;

    // Combine CWV pass rate (50%) + performance score (50%)
    cwvScore = Math.round(passRate * 50 + perfScore * 0.1);
    cwvScore = Math.min(20, Math.max(0, cwvScore));
    hasCWVData = true;

    const cwvMeaning =
      cwvScore >= 15
        ? 'Your pages load quickly and provide a good user experience.'
        : cwvScore >= 10
          ? 'Page speed is acceptable but could be improved for better rankings.'
          : cwvScore >= 5
            ? 'Slow loading pages are hurting user experience and rankings.'
            : 'Critical speed issues are severely impacting user experience.';

    const cwvAction =
      cwvScore >= 15
        ? 'Maintain current performance standards and monitor for regressions.'
        : cwvScore >= 10
          ? 'Optimize images and reduce server response times.'
          : cwvScore >= 5
            ? 'Implement critical speed optimizations like image compression and caching.'
            : 'Fix fundamental performance issues like large images and slow servers.';

    breakdown.push({
      label: 'Core Web Vitals',
      score: cwvScore,
      max: 20,
      meaning: cwvMeaning,
      action: cwvAction,
    });
  }
  // If no CWV data, suppress the sub-score entirely

  score = breakdown.reduce((s, b) => s + b.score, 0);

  // Calculate maximum possible score based on available categories
  const maxScore = breakdown.reduce((s, b) => s + b.max, 0);

  // ─── GRADE & STYLING ──────────────────────────────────────────
  // Grade based on percentage of available points achieved
  const scorePercentage = maxScore > 0 ? (score / maxScore) * 100 : 0;
  const grade =
    scorePercentage >= 80
      ? 'A'
      : scorePercentage >= 65
        ? 'B'
        : scorePercentage >= 50
          ? 'C'
          : scorePercentage >= 35
            ? 'D'
            : 'F';

  const emoji = score >= 80 ? '🟢' : score >= 65 ? '🟡' : score >= 50 ? '🟠' : '🔴';

  const ringColor =
    score >= 80
      ? 'var(--ring-good)'
      : score >= 65
        ? 'var(--ring-ok)'
        : score >= 50
          ? 'var(--ring-ok)'
          : score >= 35
            ? 'var(--ring-warn)'
            : 'var(--ring-bad)';

  // ─── PATH TO C GRADE ──────────────────────────────────────────
  // Find the single most impactful action to reach 50+
  let pathToC = 'Complete high-impact technical fixes to improve your score.';
  const lowScoreItems = breakdown.filter((b) => b.score < b.max * 0.5);
  if (lowScoreItems.length > 0) {
    // Prioritize by potential impact (max score - current score)
    const mostImpactful = lowScoreItems.reduce((best, current) =>
      current.max - current.score > best.max - best.score ? current : best
    );
    pathToC = mostImpactful.action;
  }

  return { score, grade, emoji, breakdown, ringColor, pathToC, hasCWVData };
}
