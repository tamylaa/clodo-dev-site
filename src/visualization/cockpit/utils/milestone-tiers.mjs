/**
 * Milestone Tiers — Configuration-driven performance milestones for KPI cards.
 *
 * Instead of static benchmarks ("Good: 50+ clicks/day"), milestones are
 * computed from the site's actual profile and advance as the user improves.
 *
 * Tier assignment uses impression volume as a proxy for site maturity
 * (domain authority data is not available in the pipeline).
 *
 * Each metric has thresholds per tier. The "next milestone" is always the
 * nearest threshold above the current value — never the theoretical ceiling.
 *
 * This file is a configuration table, not logic. Values can be revised
 * based on observed user data without code changes.
 *
 * Used by: component-renderers.mjs → renderKPICard()
 */

import { TTL_MS } from '../../../config/ttl.mjs';

const MS_PER_DAY = TTL_MS.ONE_DAY;

/**
 * Performance tiers based on weekly impression volume.
 * Sites are assigned to the highest tier whose minImpressions they meet.
 */
export const SITE_TIERS = [
  { id: 'nascent',    label: 'New site',          minImpressions: 0 },
  { id: 'emerging',   label: 'Emerging',          minImpressions: 100 },
  { id: 'growing',    label: 'Growing',           minImpressions: 500 },
  { id: 'established',label: 'Established',       minImpressions: 2000 },
  { id: 'authority',  label: 'Authority',         minImpressions: 10000 },
];

/**
 * Milestone thresholds per metric per tier.
 * Each entry: { value, label } — value is the threshold, label is the human text.
 * Thresholds are ordered ascending. The next milestone is the first threshold
 * above the current value.
 */
export const MILESTONE_TABLE = {
  clicks: {
    nascent:     [
      { value: 1,   label: '1 click this week' },
      { value: 5,   label: '5 clicks this week' },
      { value: 10,  label: '10 clicks this week' },
      { value: 25,  label: '25 clicks this week' },
    ],
    emerging:    [
      { value: 10,  label: '10 clicks this week' },
      { value: 25,  label: '25 clicks this week' },
      { value: 50,  label: '50 clicks this week' },
      { value: 100, label: '100 clicks this week' },
    ],
    growing:     [
      { value: 50,  label: '50 clicks this week' },
      { value: 100, label: '100 clicks this week' },
      { value: 250, label: '250 clicks this week' },
      { value: 500, label: '500 clicks this week' },
    ],
    established: [
      { value: 200, label: '200 clicks this week' },
      { value: 500, label: '500 clicks this week' },
      { value: 1000,label: '1,000 clicks this week' },
      { value: 2500,label: '2,500 clicks this week' },
    ],
    authority:   [
      { value: 1000, label: '1K clicks this week' },
      { value: 2500, label: '2.5K clicks this week' },
      { value: 5000, label: '5K clicks this week' },
      { value: 10000,label: '10K clicks this week' },
    ],
  },

  impressions: {
    nascent:     [
      { value: 50,   label: '50 impressions this week' },
      { value: 100,  label: '100 impressions this week' },
      { value: 250,  label: '250 impressions this week' },
      { value: 500,  label: '500 impressions this week' },
    ],
    emerging:    [
      { value: 250,  label: '250 impressions this week' },
      { value: 500,  label: '500 impressions this week' },
      { value: 1000, label: '1K impressions this week' },
      { value: 2000, label: '2K impressions this week' },
    ],
    growing:     [
      { value: 1000, label: '1K impressions this week' },
      { value: 2500, label: '2.5K impressions this week' },
      { value: 5000, label: '5K impressions this week' },
      { value: 10000,label: '10K impressions this week' },
    ],
    established: [
      { value: 5000,  label: '5K impressions this week' },
      { value: 10000, label: '10K impressions this week' },
      { value: 25000, label: '25K impressions this week' },
      { value: 50000, label: '50K impressions this week' },
    ],
    authority:   [
      { value: 20000, label: '20K impressions this week' },
      { value: 50000, label: '50K impressions this week' },
      { value: 100000,label: '100K impressions this week' },
      { value: 250000,label: '250K impressions this week' },
    ],
  },

  ctr: {
    nascent:     [
      { value: 0.5, label: '0.5% click-through rate' },
      { value: 1.0, label: '1% click-through rate' },
      { value: 2.0, label: '2% click-through rate' },
      { value: 3.0, label: '3% click-through rate' },
    ],
    emerging:    [
      { value: 1.0, label: '1% click-through rate' },
      { value: 2.0, label: '2% click-through rate' },
      { value: 3.5, label: '3.5% click-through rate' },
      { value: 5.0, label: '5% click-through rate' },
    ],
    growing:     [
      { value: 2.0, label: '2% click-through rate' },
      { value: 3.5, label: '3.5% click-through rate' },
      { value: 5.0, label: '5% click-through rate' },
      { value: 7.0, label: '7% click-through rate' },
    ],
    established: [
      { value: 3.0, label: '3% click-through rate' },
      { value: 5.0, label: '5% click-through rate' },
      { value: 7.0, label: '7% click-through rate' },
      { value: 10.0,label: '10% click-through rate' },
    ],
    authority:   [
      { value: 5.0,  label: '5% click-through rate' },
      { value: 7.0,  label: '7% click-through rate' },
      { value: 10.0, label: '10% click-through rate' },
      { value: 15.0, label: '15% click-through rate' },
    ],
  },

  position: {
    // Lower is better — thresholds descend
    nascent:     [
      { value: 30, label: 'Average position under 30' },
      { value: 20, label: 'Average position under 20' },
      { value: 15, label: 'Average position under 15' },
      { value: 10, label: 'Page 1 average' },
    ],
    emerging:    [
      { value: 20, label: 'Average position under 20' },
      { value: 15, label: 'Average position under 15' },
      { value: 10, label: 'Page 1 average' },
      { value: 7,  label: 'Top 7 average' },
    ],
    growing:     [
      { value: 15, label: 'Average position under 15' },
      { value: 10, label: 'Page 1 average' },
      { value: 7,  label: 'Top 7 average' },
      { value: 5,  label: 'Top 5 average' },
    ],
    established: [
      { value: 10, label: 'Page 1 average' },
      { value: 7,  label: 'Top 7 average' },
      { value: 5,  label: 'Top 5 average' },
      { value: 3,  label: 'Top 3 average' },
    ],
    authority:   [
      { value: 7,  label: 'Top 7 average' },
      { value: 5,  label: 'Top 5 average' },
      { value: 3,  label: 'Top 3 average' },
      { value: 1.5,label: 'Dominant position' },
    ],
  },

  potential: {
    // Additional visitors from near-miss optimization
    nascent:     [
      { value: 5,   label: '+5 potential visitors' },
      { value: 15,  label: '+15 potential visitors' },
      { value: 30,  label: '+30 potential visitors' },
      { value: 50,  label: '+50 potential visitors' },
    ],
    emerging:    [
      { value: 20,  label: '+20 potential visitors' },
      { value: 50,  label: '+50 potential visitors' },
      { value: 100, label: '+100 potential visitors' },
      { value: 200, label: '+200 potential visitors' },
    ],
    growing:     [
      { value: 50,  label: '+50 potential visitors' },
      { value: 150, label: '+150 potential visitors' },
      { value: 300, label: '+300 potential visitors' },
      { value: 500, label: '+500 potential visitors' },
    ],
    established: [
      { value: 200,  label: '+200 potential visitors' },
      { value: 500,  label: '+500 potential visitors' },
      { value: 1000, label: '+1K potential visitors' },
      { value: 2500, label: '+2.5K potential visitors' },
    ],
    authority:   [
      { value: 500,  label: '+500 potential visitors' },
      { value: 1500, label: '+1.5K potential visitors' },
      { value: 3000, label: '+3K potential visitors' },
      { value: 5000, label: '+5K potential visitors' },
    ],
  },
};

/**
 * Determine the site's performance tier from weekly impression count.
 *
 * @param {number} weeklyImpressions - Total impressions in the current period
 * @returns {string} Tier ID (e.g. 'nascent', 'emerging', 'growing', 'established', 'authority')
 */
export function assignTier(weeklyImpressions = 0) {
  let tier = SITE_TIERS[0].id;
  for (const t of SITE_TIERS) {
    if (weeklyImpressions >= t.minImpressions) {tier = t.id;}
  }
  return tier;
}

/**
 * Get the next milestone for a given metric and current value.
 *
 * @param {string} metric - Metric name: 'clicks', 'impressions', 'ctr', 'position', 'potential'
 * @param {number} currentValue - The current metric value
 * @param {string} tier - Site tier ID
 * @returns {{ value: number, label: string }|null} Next milestone or null if all achieved
 */
export function getNextMilestone(metric, currentValue, tier) {
  const thresholds = MILESTONE_TABLE[metric]?.[tier];
  if (!thresholds) {return null;}

  if (metric === 'position') {
    // Position: lower is better — find the first threshold below current value
    for (let i = 0; i < thresholds.length; i++) {
      if (currentValue > thresholds[i].value) {
        return thresholds[i];
      }
    }
    return null; // Already at or below all thresholds
  }

  // Normal metrics: higher is better — find the first threshold above current value
  for (const t of thresholds) {
    if (currentValue < t.value) {return t;}
  }
  return null; // All milestones achieved
}

/**
 * Compute weekly aggregate data from daily kpiTrend for sparklines.
 * Groups days into ISO weeks, returns the most recent N weeks.
 *
 * @param {Object} kpiTrend - { days: [{date, clicks, impressions, ctr, position}], hasData }
 * @param {number} [maxWeeks=8] - Maximum number of weeks to return
 * @returns {Array<{weekStart: string, clicks: number, impressions: number, ctr: number, position: number|null}>}
 */
export function computeWeeklyAggregates(kpiTrend, maxWeeks = 8) {
  if (!kpiTrend?.hasData || !kpiTrend.days?.length) {return [];}

  const days = kpiTrend.days;

  // Group by ISO week (Monday-start)
  const weekBuckets = new Map();
  for (const day of days) {
    const d = new Date(day.date + 'T00:00:00Z');
    // Get Monday of this week
    const dayOfWeek = d.getUTCDay(); // 0=Sun, 1=Mon, ...
    const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const monday = new Date(d.getTime() + mondayOffset * MS_PER_DAY);
    const weekKey = monday.toISOString().split('T')[0];

    if (!weekBuckets.has(weekKey)) {
      weekBuckets.set(weekKey, { weekStart: weekKey, days: [] });
    }
    weekBuckets.get(weekKey).days.push(day);
  }

  // Aggregate each week and filter to weeks with at least 3 days of data
  const weeks = [...weekBuckets.values()]
    .filter(w => w.days.length >= 3) // Don't show partial weeks
    .map(w => {
      const clicks = w.days.reduce((s, d) => s + (d.clicks || 0), 0);
      const impressions = w.days.reduce((s, d) => s + (d.impressions || 0), 0);
      const ctr = impressions > 0 ? (clicks / impressions) * 100 : 0;
      const positionDays = w.days.filter(d => d.position != null);
      const position = positionDays.length > 0
        ? positionDays.reduce((s, d) => s + d.position, 0) / positionDays.length
        : null;
      return { weekStart: w.weekStart, clicks, impressions, ctr, position, dayCount: w.days.length };
    })
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart));

  // Return most recent N weeks
  return weeks.slice(-maxWeeks);
}

/**
 * Render an inline SVG sparkline (mini bar chart) for a KPI card.
 * No axes, no labels, no interaction — pure visual trend.
 *
 * @param {number[]} values - Array of values (weekly aggregates)
 * @param {Object} [opts] - Options
 * @param {string} [opts.color='var(--accent)'] - Bar color
 * @param {string} [opts.highlightColor] - Color for the most recent bar
 * @param {boolean} [opts.lowerBetter=false] - Invert interpretation for position metrics
 * @returns {string} SVG HTML string, or empty string if fewer than 2 data points
 */
export function renderSparklineSVG(values, opts = {}) {
  if (!values || values.length < 2) {return '';}

  const {
    color = 'var(--accent)',
    highlightColor = 'var(--text-primary)',
    lowerBetter = false
  } = opts;

  const width = 80;
  const height = 24;
  const gap = 2;
  const barCount = values.length;
  const barWidth = Math.max(4, (width - gap * (barCount - 1)) / barCount);

  // Normalize values to 0–1 range
  const max = Math.max(...values);
  const min = Math.min(...values);
  const range = max - min || 1;
  const normalized = values.map(v => (v - min) / range);

  // For position (lower is better), invert: smaller value → taller bar
  const heights = lowerBetter
    ? normalized.map(n => 1 - n)
    : normalized;

  const minBarHeight = 3; // Minimum visible bar height

  const bars = heights.map((h, i) => {
    const barHeight = Math.max(minBarHeight, h * (height - 2));
    const x = i * (barWidth + gap);
    const y = height - barHeight;
    const isLatest = i === heights.length - 1;
    const fillColor = isLatest ? highlightColor : color;
    return `<rect x="${x}" y="${y}" width="${barWidth}" height="${barHeight}" rx="1" fill="${fillColor}" opacity="${isLatest ? '1' : '0.5'}"/>`;
  });

  const totalWidth = barCount * barWidth + (barCount - 1) * gap;
  return `<svg class="kpi-sparkline" viewBox="0 0 ${totalWidth} ${height}" width="${totalWidth}" height="${height}" aria-hidden="true">${bars.join('')}</svg>`;
}
