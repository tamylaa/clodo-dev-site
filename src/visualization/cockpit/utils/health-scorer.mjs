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
 * @returns {Object} { score, grade, emoji, breakdown, ringColor }
 */
export function computeHealthScore(consolidatedData, kpiData, insights, contentInsights, pageSpeed) {
  let score = 50; // baseline
  const breakdown = [];

  const kpis = kpiData?.kpis || [];
  const avgCTR = kpis.find(k => k.label === 'Avg CTR')?.value || 0;
  const avgPos = kpis.find(k => k.label === 'Avg Position')?.value || 0;
  const totalClicks = kpis.find(k => k.label === 'Total Clicks')?.value || 0;
  const totalImp = kpis.find(k => k.label === 'Total Impressions')?.value || 0;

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
  breakdown.push({ label: 'CTR Performance', score: ctrScore, max: 20 });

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
  breakdown.push({ label: 'Search Positions', score: posScore, max: 20 });

  // ─── TECHNICAL HEALTH (20 pts) ──────────────────────────────────
  const criticalInsights = insights.filter(i => i.severity === 'critical').length;
  const highInsights = insights.filter(i => i.severity === 'high').length;
  const techDeduction = Math.min(20, criticalInsights * 6 + highInsights * 3);
  const techScore = Math.max(0, 20 - techDeduction);
  breakdown.push({ label: 'Technical Health', score: techScore, max: 20 });

  // ─── TREND DIRECTION (20 pts) ───────────────────────────────────
  const trendKpi = kpis.find(k => k.delta !== undefined);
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
  breakdown.push({ label: 'Trend Direction', score: trendScore, max: 20 });

  // ─── CORE WEB VITALS (20 pts) ───────────────────────────────────
  let cwvScore;
  let hasCWVData = false;
  if (pageSpeed?.summary) {
    const passing = pageSpeed.summary.cwvPassing || 0;
    const total = pageSpeed.summary.cwvTotal || 1;
    const passRate = total > 0 ? passing / total : 0;
    const perfScore = pageSpeed.summary.avgPerformanceScore || 50;

    // Combine CWV pass rate (50%) + performance score (50%)
    cwvScore = Math.round((passRate * 50) + (perfScore * 0.1));
    cwvScore = Math.min(20, Math.max(0, cwvScore));
    hasCWVData = true;
    breakdown.push({ label: 'Core Web Vitals', score: cwvScore, max: 20 });
  }
  // If no CWV data, suppress the sub-score entirely

  score = breakdown.reduce((s, b) => s + b.score, 0);

  // Calculate maximum possible score based on available categories
  const maxScore = breakdown.reduce((s, b) => s + b.max, 0);

  // ─── GRADE & STYLING ──────────────────────────────────────────
  // Grade based on percentage of available points achieved
  const scorePercentage = maxScore > 0 ? (score / maxScore) * 100 : 0;
  const grade =
    scorePercentage >= 80 ? 'A' :
    scorePercentage >= 65 ? 'B' :
    scorePercentage >= 50 ? 'C' :
    scorePercentage >= 35 ? 'D' : 'F';

  const emoji =
    score >= 80 ? '🟢' :
    score >= 65 ? '🟡' :
    score >= 50 ? '🟠' : '🔴';

  const ringColor =
    score >= 80 ? 'var(--ring-good)' :
    score >= 65 ? 'var(--ring-ok)' :
    score >= 50 ? 'var(--ring-ok)' :
    score >= 35 ? 'var(--ring-warn)' : 'var(--ring-bad)';

  return { score, grade, emoji, breakdown, ringColor };
}
