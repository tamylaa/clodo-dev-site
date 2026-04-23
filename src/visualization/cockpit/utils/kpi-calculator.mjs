/**
 * KPI Calculator
 *
 * Computes key performance indicators:
 *   - KPI extraction (clicks, impressions, CTR, position)
 *   - Progress tracking (completed, in-progress, ready)
 *   - KPI trends (daily aggregates for charting)
 *
 * Used by: cockpit-renderer.mjs → renderCockpit()
 *
 * Note: Week-over-week deltas were removed in Phase D2 — period-over-period
 *       deltas now flow through `periodKPIs` from `time-context.mjs`,
 *       which is the canonical comparison surface for the Pulse tab.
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
    clicks: kpis.find((k) => k.label === 'Total Clicks')?.value || 0,
    impressions: kpis.find((k) => k.label === 'Total Impressions')?.value || 0,
    ctr: kpis.find((k) => k.label === 'Avg CTR')?.value || 0,
    position: kpis.find((k) => k.label === 'Avg Position')?.value || 0,
    potential: kpis.find((k) => k.label === 'Potential Clicks')?.value || 0,
    clicksDelta: kpis.find((k) => k.label === 'Total Clicks')?.delta,
    ctrDelta: kpis.find((k) => k.label === 'Avg CTR')?.delta,
    positionDelta: kpis.find((k) => k.label === 'Avg Position')?.delta,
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
  let total = 0,
    completed = 0,
    inProgress = 0,
    dismissed = 0;

  for (const insight of insights) {
    const status = recStatusMap.get(insight.id)?.status || 'generated';
    total++;
    if (status === 'completed' || status === 'verified') {
      completed++;
    }
    if (status === 'acted' || status === 'in-progress') {
      inProgress++;
    }
    if (status === 'dismissed') {
      dismissed++;
    }
  }
  for (const rec of aiRecs) {
    const status = recStatusMap.get(rec.id)?.status || 'generated';
    total++;
    if (status === 'completed' || status === 'verified') {
      completed++;
    }
    if (status === 'acted' || status === 'in-progress') {
      inProgress++;
    }
    if (status === 'dismissed') {
      dismissed++;
    }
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

  // Primary path: aggregate from queryDateSeries (per-query-per-date rows)
  if (qds.length > 0) {
    return _aggregateFromQueryDateSeries(qds);
  }

  // Fallback: use pre-aggregated dailyTotals if available
  const dailyTotals = consolidatedData?.gsc?.dailyTotals || [];
  if (dailyTotals.length > 0) {
    const days = dailyTotals
      .filter((d) => d.date)
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((d) => ({
        date: d.date,
        clicks: d.clicks || 0,
        impressions: d.impressions || 0,
        ctr: d.impressions > 0 ? ((d.clicks || 0) / d.impressions) * 100 : 0,
        position: d.position || null,
      }));
    return { days, hasData: days.length > 0 };
  }

  // Fallback: use multi-source dailyTrends for non-GSC users
  const dailyTrends = consolidatedData?.dailyTrends || [];
  if (dailyTrends.length > 0) {
    const days = dailyTrends
      .filter((d) => d.date)
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((d) => {
        const cf = d.cloudflare || {};
        const fb = d.firebase || {};
        const vr = d.vercel || {};
        const nl = d.netlify || {};
        const bg = d.bing || {};
        // Map multi-source metrics to a unified shape:
        // clicks = bing clicks + cloudflare requests (as proxy for visits)
        // impressions = firebase sessions + vercel visitors + netlify visitors + bing impressions
        const clicks = (bg.clicks || 0) + (cf.requests || 0);
        const impressions =
          (fb.sessions || 0) +
          (fb.pageviews || 0) +
          (vr.visitors || 0) +
          (nl.visitors || 0) +
          (bg.impressions || 0);
        return {
          date: d.date,
          clicks,
          impressions,
          ctr: impressions > 0 ? (clicks / impressions) * 100 : 0,
          position: bg.position || null,
        };
      })
      .filter((d) => d.clicks > 0 || d.impressions > 0);
    if (days.length > 0) {
      return { days, hasData: true, multiSource: true };
    }
  }

  // Last resort: synthesize a single-day entry from summary so KPIs aren't zero
  const summary = consolidatedData?.summary;
  if (summary && (summary.totalClicks > 0 || summary.totalImpressions > 0)) {
    // Use dateRange end or today as the anchor date
    const anchorDate =
      consolidatedData?.period?.end ||
      consolidatedData?.metadata?.gscEndDate ||
      new Date().toISOString().split('T')[0];
    const days = [
      {
        date: anchorDate,
        clicks: summary.totalClicks || 0,
        impressions: summary.totalImpressions || 0,
        ctr: summary.avgCTR != null ? summary.avgCTR * 100 : 0,
        position: summary.avgPosition || null,
      },
    ];
    return { days, hasData: true, synthetic: true };
  }

  return { days: [], hasData: false };
}

/** Aggregate queryDateSeries rows into daily KPI buckets */
function _aggregateFromQueryDateSeries(qds) {
  // Aggregate by date — track clicks, impressions AND weighted position
  const byDate = new Map();
  for (const entry of qds) {
    const date = entry.date;
    if (!date) {
      continue;
    } // Skip entries without dates
    if (!byDate.has(date)) {
      byDate.set(date, {
        date,
        clicks: 0,
        impressions: 0,
        positionWeightedSum: 0,
        positionWeight: 0,
      });
    }
    const day = byDate.get(date);
    day.clicks += entry.clicks || 0;
    day.impressions += entry.impressions || 0;
    // Weight position by impressions so high-traffic queries dominate
    if (entry.position != null && (entry.impressions || 0) > 0) {
      day.positionWeightedSum += entry.position * entry.impressions;
      day.positionWeight += entry.impressions;
    }
  }

  const days = [...byDate.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => ({
      date: d.date,
      clicks: d.clicks,
      impressions: d.impressions,
      ctr: d.impressions > 0 ? (d.clicks / d.impressions) * 100 : 0,
      position: d.positionWeight > 0 ? d.positionWeightedSum / d.positionWeight : null,
    }));

  return { days, hasData: days.length > 0 };
}
