/**
 * KPI Calculator
 *
 * Computes key performance indicators:
 *   - KPI extraction (clicks, impressions, CTR, position)
 *   - Progress tracking (completed, in-progress, ready)
 *   - KPI trends (daily aggregates for charting)
 *   - Week-over-week deltas
 *
 * Used by: cockpit-renderer.mjs → renderCockpit()
 */

/**
 * Extract main KPIs from formatted KPI data.
 *
 * @param {Object} kpiData - Formatted KPI cards from data-formatter
 * @returns {Object} { clicks, impressions, ctr, position, potential, ...Deltas }
 */
export function extractKPIs(kpiData) {
  const kpis = kpiData?.kpis || [];
  return {
    clicks: kpis.find(k => k.label === 'Total Clicks')?.value || 0,
    impressions: kpis.find(k => k.label === 'Total Impressions')?.value || 0,
    ctr: kpis.find(k => k.label === 'Avg CTR')?.value || 0,
    position: kpis.find(k => k.label === 'Avg Position')?.value || 0,
    potential: kpis.find(k => k.label === 'Potential Clicks')?.value || 0,
    clicksDelta: kpis.find(k => k.label === 'Total Clicks')?.delta,
    ctrDelta: kpis.find(k => k.label === 'Avg CTR')?.delta,
    positionDelta: kpis.find(k => k.label === 'Avg Position')?.delta
  };
}

/**
 * Compute recommendation progress from status counts.
 * Tracks: total, completed, in-progress, dismissed, remaining, pct.
 *
 * @param {Array} insights - Computed insights
 * @param {Array} aiRecs - AI recommendations
 * @param {Map} recStatusMap - { id → { status, updatedAt } }
 * @returns {Object} { total, completed, inProgress, dismissed, remaining, pct }
 */
export function computeProgress(insights, aiRecs, recStatusMap) {
  let total = 0, completed = 0, inProgress = 0, dismissed = 0;

  for (const insight of insights) {
    const status = recStatusMap.get(insight.id)?.status || 'generated';
    total++;
    if (status === 'completed') completed++;
    if (status === 'acted' || status === 'in-progress') inProgress++;
    if (status === 'dismissed') dismissed++;
  }
  for (const rec of aiRecs) {
    const status = recStatusMap.get(rec.id)?.status || 'generated';
    total++;
    if (status === 'completed') completed++;
    if (status === 'acted' || status === 'in-progress') inProgress++;
    if (status === 'dismissed') dismissed++;
  }

  const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
  return { total, completed, inProgress, dismissed, remaining: total - completed - dismissed, pct };
}

/**
 * Compute daily KPI aggregates from query date series.
 * Aggregates clicks/impressions/CTR by date for trend charting.
 *
 * @param {Object} consolidatedData - All analytics data
 * @returns {Object} { days: [{date, clicks, impressions, ctr}], hasData: boolean }
 */
export function computeKPITrend(consolidatedData) {
  const qds = consolidatedData?.gsc?.queryDateSeries || [];
  if (qds.length === 0) return { days: [], hasData: false };

  // Aggregate by date
  const byDate = new Map();
  for (const entry of qds) {
    const date = entry.date;
    if (!date) continue; // Skip entries without dates
    if (!byDate.has(date)) {
      byDate.set(date, { date, clicks: 0, impressions: 0 });
    }
    const day = byDate.get(date);
    day.clicks += entry.clicks || 0;
    day.impressions += entry.impressions || 0;
  }

  const days = [...byDate.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(d => ({
      date: d.date,
      clicks: d.clicks,
      impressions: d.impressions,
      ctr: d.impressions > 0 ? ((d.clicks / d.impressions) * 100) : 0
    }));

  return { days, hasData: days.length > 0 };
}

/**
 * Compute week-over-week deltas from daily KPI trend.
 * Compares most recent 7 days vs prior 7 days.
 *
 * @param {Object} kpiTrend - Result from computeKPITrend()
 * @returns {Object|null} { clicks, impressions, ctr, periodLabel } or null if insufficient data
 */
export function computeWoWDeltas(kpiTrend) {
  if (!kpiTrend?.hasData || !kpiTrend.days || kpiTrend.days.length < 8) {
    return null;
  }

  const days = kpiTrend.days;
  const len = days.length;
  const recentDays = days.slice(Math.max(0, len - 7));
  const priorDays = days.slice(Math.max(0, len - 14), Math.max(0, len - 7));

  if (priorDays.length === 0 || recentDays.length === 0) return null;

  const sum = (arr, key) => arr.reduce((s, d) => s + (d[key] || 0), 0);
  const avg = (arr, key) => arr.length > 0 ? sum(arr, key) / arr.length : 0;

  const recentClicks = sum(recentDays, 'clicks');
  const priorClicks = sum(priorDays, 'clicks');
  const recentImpressions = sum(recentDays, 'impressions');
  const priorImpressions = sum(priorDays, 'impressions');
  const recentCTR = avg(recentDays, 'ctr');
  const priorCTR = avg(priorDays, 'ctr');

  const pctChange = (current, previous) => {
    if (previous === 0) return null;
    return ((current - previous) / previous) * 100;
  };

  return {
    clicks: { current: recentClicks, previous: priorClicks, delta: pctChange(recentClicks, priorClicks) },
    impressions: { current: recentImpressions, previous: priorImpressions, delta: pctChange(recentImpressions, priorImpressions) },
    ctr: { current: recentCTR, previous: priorCTR, delta: pctChange(recentCTR, priorCTR) },
    periodLabel: `${recentDays[0]?.date || ''} — ${recentDays[recentDays.length - 1]?.date || ''}`
  };
}
