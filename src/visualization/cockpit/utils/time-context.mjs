/**
 * Time Context — Canonical period management for the Pulse tab.
 *
 * Every data-bound element on Pulse reads from this context.
 * Ensures all KPIs, charts, and diagnostics reference the same window.
 *
 * Two modes:
 *   '7d'  → Last 7 complete days vs prior 7 days  (default)
 *   '28d' → Last 28 complete days vs prior 28 days
 *
 * Used by: cockpit-renderer.mjs, pulse-view.mjs, diagnostic-engine.mjs
 */

import { TTL_MS } from '../../../config/ttl.mjs';

const MS_PER_DAY = TTL_MS.ONE_DAY;

/**
 * @typedef {Object} Period
 * @property {string} start - YYYY-MM-DD
 * @property {string} end   - YYYY-MM-DD
 */

/**
 * @typedef {Object} TimeContext
 * @property {'7d'|'28d'} mode
 * @property {Period} currentPeriod
 * @property {Period} comparisonPeriod
 * @property {string} label - Human-readable label e.g. "Feb 9–15 vs Feb 2–8"
 * @property {number} daysInPeriod - 7 or 28
 */

/**
 * Build the canonical time context from daily KPI trend data.
 *
 * @param {Object} kpiTrend - Result from computeKPITrend(): { days: [{date,...}], hasData }
 * @param {'7d'|'28d'} mode - Period mode
 * @returns {TimeContext|null} null if insufficient data
 */
export function buildTimeContext(kpiTrend, mode = '7d') {
  if (!kpiTrend?.hasData || !kpiTrend.days?.length) {
    return null;
  }

  const periodDays = mode === '28d' ? 28 : 7;
  const minRequired = Math.ceil(periodDays * 0.6); // need 60% coverage

  const days = kpiTrend.days;
  const byDate = new Map();
  for (const d of days) {
    byDate.set(d.date, d);
  }

  // Anchor to most recent data date
  const latestDate = new Date(days[days.length - 1].date + 'T00:00:00Z');
  if (Number.isNaN(latestDate.getTime())) {
    return null;
  }

  // Collect current period days
  const currentDays = [];
  const comparisonDays = [];
  for (let i = 0; i < periodDays; i++) {
    const currentKey = _fmtDate(new Date(latestDate.getTime() - i * MS_PER_DAY));
    const comparisonKey = _fmtDate(new Date(latestDate.getTime() - (i + periodDays) * MS_PER_DAY));
    if (byDate.has(currentKey)) {
      currentDays.push(byDate.get(currentKey));
    }
    if (byDate.has(comparisonKey)) {
      comparisonDays.push(byDate.get(comparisonKey));
    }
  }

  if (currentDays.length < minRequired) {
    return null;
  }

  // Sort by date ascending
  currentDays.sort((a, b) => a.date.localeCompare(b.date));
  comparisonDays.sort((a, b) => a.date.localeCompare(b.date));

  const currentStart = _fmtDate(new Date(latestDate.getTime() - (periodDays - 1) * MS_PER_DAY));
  const currentEnd = days[days.length - 1].date;
  const compStart = _fmtDate(new Date(latestDate.getTime() - (periodDays * 2 - 1) * MS_PER_DAY));
  const compEnd = _fmtDate(new Date(latestDate.getTime() - periodDays * MS_PER_DAY));

  return {
    mode,
    daysInPeriod: periodDays,
    currentPeriod: { start: currentStart, end: currentEnd },
    comparisonPeriod: { start: compStart, end: compEnd },
    label: _formatLabel(currentStart, currentEnd, compStart, compEnd),
    currentDays,
    comparisonDays,
    dataQuality: {
      currentDaysCount: currentDays.length,
      comparisonDaysCount: comparisonDays.length,
      coverage: currentDays.length / periodDays,
      latestDataDate: currentEnd,
      dataLagDays: Math.round((Date.now() - latestDate.getTime()) / MS_PER_DAY),
    },
  };
}

/**
 * Compute KPIs scoped to a TimeContext.
 * Replaces the old extractKPIs() which read cumulative totals.
 *
 * @param {TimeContext} ctx - Time context with currentDays / comparisonDays
 * @returns {Object} { clicks, impressions, ctr, position, clicksDelta, impressionsDelta, ctrDelta, positionDelta }
 */
export function computePeriodKPIs(ctx) {
  if (!ctx) {
    return {
      clicks: 0,
      impressions: 0,
      ctr: 0,
      position: 0,
      clicksDelta: null,
      impressionsDelta: null,
      ctrDelta: null,
      positionDelta: null,
    };
  }

  const { currentDays, comparisonDays } = ctx;

  const sum = (arr, key) => arr.reduce((s, d) => s + (d[key] || 0), 0);
  const avg = (arr, key) => {
    const vals = arr.filter((d) => d[key] != null);
    return vals.length > 0 ? vals.reduce((s, d) => s + d[key], 0) / vals.length : 0;
  };

  const curClicks = sum(currentDays, 'clicks');
  const curImpressions = sum(currentDays, 'impressions');
  const curCTR = curImpressions > 0 ? (curClicks / curImpressions) * 100 : 0;
  const curPosition = avg(currentDays, 'position');

  const prevClicks = sum(comparisonDays, 'clicks');
  const prevImpressions = sum(comparisonDays, 'impressions');
  const prevCTR = prevImpressions > 0 ? (prevClicks / prevImpressions) * 100 : 0;
  const prevPosition = avg(comparisonDays, 'position');

  const pctChange = (current, previous) => {
    if (previous === 0) {
      return current > 0 ? 100 : null;
    }
    return ((current - previous) / previous) * 100;
  };

  return {
    clicks: curClicks,
    impressions: curImpressions,
    ctr: curCTR,
    position: curPosition,
    // Deltas as percentages
    clicksDelta: pctChange(curClicks, prevClicks),
    impressionsDelta: pctChange(curImpressions, prevImpressions),
    ctrDelta: pctChange(curCTR, prevCTR),
    positionDelta: pctChange(curPosition, prevPosition),
    // Raw previous values (for diagnostic engine)
    previous: {
      clicks: prevClicks,
      impressions: prevImpressions,
      ctr: prevCTR,
      position: prevPosition,
    },
    // Potential (approximate from impressions and CTR gap to 5% benchmark)
    potential:
      curCTR < 5 && curImpressions > 0 ? Math.round(curImpressions * (0.05 - curCTR / 100)) : 0,
  };
}

/** Format period label: "Feb 9–15 vs Feb 2–8" */
function _formatLabel(curStart, curEnd, compStart, compEnd) {
  const fmt = (dateStr) => {
    const d = new Date(dateStr + 'T00:00:00Z');
    const months = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];
    return `${months[d.getUTCMonth()]} ${d.getUTCDate()}`;
  };

  const curStartFmt = fmt(curStart);
  const curEndFmt = fmt(curEnd);
  const compStartFmt = fmt(compStart);
  const compEndFmt = fmt(compEnd);

  // Abbreviate if same month
  const curStartMonth = curStart.substring(5, 7);
  const curEndMonth = curEnd.substring(5, 7);
  const compStartMonth = compStart.substring(5, 7);
  const compEndMonth = compEnd.substring(5, 7);

  const curLabel =
    curStartMonth === curEndMonth
      ? `${curStartFmt}–${new Date(curEnd + 'T00:00:00Z').getUTCDate()}`
      : `${curStartFmt} – ${curEndFmt}`;

  const compLabel =
    compStartMonth === compEndMonth
      ? `${compStartFmt}–${new Date(compEnd + 'T00:00:00Z').getUTCDate()}`
      : `${compStartFmt} – ${compEndFmt}`;

  return `${curLabel} vs ${compLabel}`;
}

/** Format a Date as YYYY-MM-DD (UTC). Returns null for invalid dates. */
function _fmtDate(d) {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) {
    return null;
  }
  return d.toISOString().split('T')[0];
}
