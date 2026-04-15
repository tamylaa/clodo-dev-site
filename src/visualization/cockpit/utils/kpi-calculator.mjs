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

import { TTL_MS } from '../../../config/ttl.mjs';

const MS_PER_DAY = TTL_MS.ONE_DAY;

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

/**
 * Compute week-over-week deltas from daily KPI trend.
 * Uses calendar-aligned 7-day windows anchored to the most recent data date
 * (not just tail slicing) so that gaps from missed cron runs or GSC's 2-day
 * data lag don't silently distort the comparison.
 *
 * @param {Object} kpiTrend - Result from computeKPITrend()
 * @returns {Object|null} { clicks, impressions, ctr, position, periodLabel } or null if insufficient data
 */
export function computeWoWDeltas(kpiTrend) {
  if (!kpiTrend?.hasData || !kpiTrend.days || kpiTrend.days.length < 8) {
    return null;
  }

  const days = kpiTrend.days;

  // Build a date-keyed lookup for O(1) access
  const byDate = new Map();
  for (const d of days) {
    byDate.set(d.date, d);
  }

  // Anchor to the most recent date in the dataset (accounts for GSC 2-day lag)
  const latestDate = new Date(days[days.length - 1].date + 'T00:00:00Z');

  // Collect days for "this week" (latest 7 calendar days that have data)
  // and "last week" (the 7 calendar days before that)
  const recentDays = [];
  const priorDays = [];
  for (let i = 0; i < 7; i++) {
    const recentKey = _fmtDate(new Date(latestDate.getTime() - i * MS_PER_DAY));
    const priorKey = _fmtDate(new Date(latestDate.getTime() - (i + 7) * MS_PER_DAY));
    if (byDate.has(recentKey)) {
      recentDays.push(byDate.get(recentKey));
    }
    if (byDate.has(priorKey)) {
      priorDays.push(byDate.get(priorKey));
    }
  }

  // Need at least 4 days in each window to be meaningful
  if (recentDays.length < 4 || priorDays.length < 4) {
    return null;
  }

  const sum = (arr, key) => arr.reduce((s, d) => s + (d[key] || 0), 0);
  const avg = (arr, key) => {
    const vals = arr.filter((d) => d[key] != null);
    return vals.length > 0 ? vals.reduce((s, d) => s + d[key], 0) / vals.length : 0;
  };

  const recentClicks = sum(recentDays, 'clicks');
  const priorClicks = sum(priorDays, 'clicks');
  const recentImpressions = sum(recentDays, 'impressions');
  const priorImpressions = sum(priorDays, 'impressions');
  const recentCTR = avg(recentDays, 'ctr');
  const priorCTR = avg(priorDays, 'ctr');
  const recentPosition = avg(recentDays, 'position');
  const priorPosition = avg(priorDays, 'position');

  const pctChange = (current, previous) => {
    if (previous === 0) {
      return null;
    }
    return ((current - previous) / previous) * 100;
  };

  // Sort recent days by date for period label
  recentDays.sort((a, b) => a.date.localeCompare(b.date));

  return {
    clicks: {
      current: recentClicks,
      previous: priorClicks,
      delta: pctChange(recentClicks, priorClicks),
    },
    impressions: {
      current: recentImpressions,
      previous: priorImpressions,
      delta: pctChange(recentImpressions, priorImpressions),
    },
    ctr: { current: recentCTR, previous: priorCTR, delta: pctChange(recentCTR, priorCTR) },
    position: {
      current: recentPosition,
      previous: priorPosition,
      delta: pctChange(recentPosition, priorPosition),
    },
    periodLabel: `${recentDays[0]?.date || ''} — ${recentDays[recentDays.length - 1]?.date || ''}`,
    dataQuality: {
      recentDaysCount: recentDays.length,
      priorDaysCount: priorDays.length,
      latestDataDate: days[days.length - 1].date,
      dataLagDays: Math.round((Date.now() - latestDate.getTime()) / MS_PER_DAY),
    },
  };
}

/** Format a Date as YYYY-MM-DD (UTC) */
function _fmtDate(d) {
  return d.toISOString().split('T')[0];
}
