/**
 * Data Formatter — Transform raw analytics intelligence into chart-ready structures
 * 
 * Converts the output of keyword-clusters, opportunity-scorer, trend-detector,
 * and consolidator into normalized data shapes for SVG charts and Chart.js.
 */

import { TTL_MS } from '../config/ttl.mjs';

// ── Quadrant assignment for scatter plots ──────────────────────────────────

const QUADRANTS = {
  QUICK_WINS: { label: 'Quick Wins', color: '#22c55e', description: 'High impressions, positions 4-10' },
  HARVEST:    { label: 'Harvest',    color: '#3b82f6', description: 'Top 3, high impressions' },
  LONG_SHOTS: { label: 'Long Shots', color: '#f59e0b', description: 'High impressions, page 2+' },
  MAINTAIN:   { label: 'Maintain',   color: '#6b7280', description: 'Low impressions, good positions' }
};

/**
 * Assign a keyword to a scatter plot quadrant based on position and impressions.
 */
export function assignQuadrant(position, impressions, medianImpressions = 100) {
  const highImpressions = impressions >= medianImpressions;
  const goodPosition = position <= 10;
  const topPosition = position <= 3;

  if (topPosition && highImpressions) {return 'HARVEST';}
  if (goodPosition && highImpressions) {return 'QUICK_WINS';}
  if (!goodPosition && highImpressions) {return 'LONG_SHOTS';}
  return 'MAINTAIN';
}

// ── Opportunity Scatter Plot Data ──────────────────────────────────────────

/**
 * Format opportunity data for a scatter plot.
 * X = impressions (volume), Y = position (inverted — lower is better),
 * size = CTR gap, color = quadrant.
 * 
 * @param {object} opportunities - Output from scoreOpportunities()
 * @param {object} [trends] - Optional output from detectTrends()
 * @returns {{ points: Array, quadrants: object, bounds: object }}
 */
export function formatScatterPlotData(opportunities, trends = null) {
  if (!opportunities?.keywordOpportunities?.length) {
    return { points: [], quadrants: QUADRANTS, bounds: { minX: 0, maxX: 100, minY: 0, maxY: 50 } };
  }

  const keywords = opportunities.keywordOpportunities;

  // Compute median impressions for quadrant threshold
  const sortedImpressions = [...keywords].sort((a, b) => a.impressions - b.impressions);
  const medianImpressions = sortedImpressions[Math.floor(sortedImpressions.length / 2)]?.impressions || 100;

  // Build trend lookup for color enrichment
  const trendLookup = new Map();
  if (trends?.keywordTrends) {
    for (const t of trends.keywordTrends) {
      trendLookup.set(t.query, t.position?.direction || 'stable');
    }
  }

  const points = keywords.map(kw => {
    const quadrant = assignQuadrant(kw.position, kw.impressions, medianImpressions);
    const trend = trendLookup.get(kw.query) || 'stable';

    return {
      query: kw.query,
      x: kw.impressions,
      y: kw.position,
      size: Math.max(2, Math.min(20, (kw.ctrGap || 0) * 200)), // Scale CTR gap to 2-20px radius
      quadrant,
      quadrantColor: QUADRANTS[quadrant].color,
      trend,
      trendColor: getTrendColor(trend),
      category: kw.category,
      score: kw.score,
      ctrGap: kw.ctrGap || 0,
      potentialClicks: kw.potentialClicks || 0
    };
  });

  const bounds = computeBounds(points);

  return { points, quadrants: QUADRANTS, bounds };
}

function getTrendColor(direction) {
  if (direction === 'improving' || direction === 'slightly_improving') {return '#22c55e';}
  if (direction === 'declining' || direction === 'slightly_declining') {return '#ef4444';}
  return '#6b7280';
}

function computeBounds(points) {
  if (!points.length) {return { minX: 0, maxX: 100, minY: 0, maxY: 50 };}

  const xs = points.map(p => p.x);
  const ys = points.map(p => p.y);

  return {
    minX: 0,
    maxX: Math.ceil(Math.max(...xs) * 1.1),
    minY: 0,
    maxY: Math.ceil(Math.max(...ys) * 1.1)
  };
}

// ── Keyword Trend Sparklines ──────────────────────────────────────────────

/**
 * Format keyword trend data into sparkline-ready arrays.
 * Each keyword gets a mini time-series of position values plus color.
 * 
 * @param {object} trends - Output from detectTrends()
 * @param {object} consolidatedData - Consolidated data with dailyTrends
 * @param {object} [options] - { maxKeywords: 20 }
 * @returns {{ sparklines: Array }}
 */
export function formatSparklineData(trends, consolidatedData, options = {}) {
  const { maxKeywords = 20 } = options;

  if (!trends?.keywordTrends?.length) {
    return { sparklines: [] };
  }

  // Build per-query daily position series from consolidated data
  const queryDailySeries = buildQueryDailySeries(consolidatedData);

  const sparklines = trends.keywordTrends
    .slice(0, maxKeywords)
    .map(kw => {
      const series = queryDailySeries.get(kw.query) || [];
      const direction = kw.position?.direction || 'stable';

      return {
        query: kw.query,
        direction,
        color: getTrendColor(direction),
        currentPosition: kw.currentPosition,
        totalImpressions: kw.totalImpressions,
        volatility: kw.position?.volatility || 0,
        values: series.map(d => d.position),
        dates: series.map(d => d.date),
        slope7d: kw.position?.slope7d,
        slope28d: kw.position?.slope28d,
        clicksTrend: kw.clicks?.direction || 'stable'
      };
    });

  return { sparklines };
}

/**
 * Build per-query daily series from consolidated data's raw GSC data.
 */
function buildQueryDailySeries(consolidatedData) {
  const seriesMap = new Map();

  // Use queryDateSeries from GSC multi-dimensional data if available
  const qds = consolidatedData?.gsc?.queryDateSeries;
  if (Array.isArray(qds)) {
    for (const entry of qds) {
      if (!entry.query) {continue;}
      if (!seriesMap.has(entry.query)) {seriesMap.set(entry.query, []);}
      seriesMap.get(entry.query).push({
        date: entry.date,
        position: entry.position,
        clicks: entry.clicks,
        impressions: entry.impressions
      });
    }
    // Sort each series by date
    for (const [, series] of seriesMap) {
      series.sort((a, b) => a.date.localeCompare(b.date));
    }
  }

  return seriesMap;
}

// ── Geo Performance Heatmap ──────────────────────────────────────────────

/**
 * Format geographic data for a heatmap table (country performance).
 * Color intensity = opportunity size (gap between current and potential CTR).
 * 
 * @param {object} consolidatedData - With geoBreakdown
 * @returns {{ rows: Array, stats: object }}
 */
export function formatGeoHeatmapData(consolidatedData) {
  const geo = consolidatedData?.geoBreakdown;
  if (!Array.isArray(geo) || !geo.length) {
    return { rows: [], stats: { countries: 0, topCountry: null } };
  }

  // Compute global avg CTR as baseline
  const totalClicks = geo.reduce((s, g) => s + (g.clicks || 0), 0);
  const totalImpressions = geo.reduce((s, g) => s + (g.impressions || 0), 0);
  const globalAvgCTR = totalImpressions > 0 ? totalClicks / totalImpressions : 0;

  const rows = geo.map(g => {
    const ctr = g.avgCTR || (g.impressions > 0 ? g.clicks / g.impressions : 0);
    const opportunityGap = Math.max(0, globalAvgCTR - ctr);

    return {
      country: g.country,
      clicks: g.clicks || 0,
      impressions: g.impressions || 0,
      avgPosition: g.avgPosition || 0,
      avgCTR: ctr,
      queryCount: g.queryCount || 0,
      opportunityGap,
      // 0-1 intensity for coloring: higher gap = more intense (red-ish)
      intensity: globalAvgCTR > 0 ? Math.min(1, opportunityGap / globalAvgCTR) : 0,
      // Green to red: low gap = green, high gap = red
      color: opportunityGapColor(opportunityGap, globalAvgCTR)
    };
  });

  return {
    rows,
    stats: {
      countries: rows.length,
      topCountry: rows[0]?.country || null,
      globalAvgCTR,
      totalClicks,
      totalImpressions
    }
  };
}

function opportunityGapColor(gap, baseline) {
  if (baseline === 0) {return '#6b7280';}
  const ratio = Math.min(1, gap / baseline);
  // Green (low gap) → Yellow → Red (high gap)
  if (ratio < 0.3) {return '#22c55e';}
  if (ratio < 0.6) {return '#f59e0b';}
  return '#ef4444';
}

// ── Page Health Cards ─────────────────────────────────────────────────────

/**
 * Format page-level data into health card structures.
 * Each page gets a summary of its keyword portfolio, trends, and device split.
 * 
 * @param {object} opportunities - Output from scoreOpportunities()
 * @param {object} trends - Output from detectTrends()
 * @param {object} clusters - Output from clusterKeywords()
 * @param {object} consolidatedData - Full consolidated data
 * @param {object} [options] - { maxPages: 15 }
 * @returns {{ pages: Array }}
 */
export function formatPageHealthCards(opportunities, trends, clusters, consolidatedData, options = {}) {
  const { maxPages = 15 } = options;

  if (!opportunities?.pageOpportunities?.length) {
    return { pages: [] };
  }

  // Build keyword-to-page mapping from clusters
  const pageKeywordMap = buildPageKeywordMap(clusters);

  // Build page trend lookup
  const pageTrendMap = new Map();
  if (trends?.pageTrends) {
    for (const pt of trends.pageTrends) {
      pageTrendMap.set(pt.page, pt);
    }
  }

  // Build device breakdown per page from consolidated data
  const pageDeviceMap = buildPageDeviceMap(consolidatedData);

  const pages = opportunities.pageOpportunities
    .slice(0, maxPages)
    .map(pageOpp => {
      const pageTrend = pageTrendMap.get(pageOpp.page);
      const keywords = pageKeywordMap.get(pageOpp.page) || [];
      const devices = pageDeviceMap.get(pageOpp.page) || [];

      // Overall health: green/yellow/red based on opportunity score and trends
      const health = computePageHealth(pageOpp, pageTrend);

      return {
        page: pageOpp.page,
        health,
        metrics: {
          position: pageOpp.position,
          impressions: pageOpp.impressions,
          clicks: pageOpp.clicks,
          ctr: pageOpp.ctr,
          keywordCount: pageOpp.keywordCount,
          opportunityScore: pageOpp.opportunityScore,
          potentialClicks: pageOpp.potentialClicks
        },
        categories: pageOpp.categories || {},
        positionTrend: pageTrend?.position?.direction || 'stable',
        clicksTrend: pageTrend?.clicks?.direction || 'stable',
        volatility: pageTrend?.position?.volatility || 0,
        keywords: keywords.slice(0, 10), // Top 10 keywords for this page
        devices
      };
    });

  return { pages };
}

function buildPageKeywordMap(clusters) {
  const map = new Map();
  if (!clusters?.clusters) {return map;}

  for (const cluster of clusters.clusters) {
    for (const page of (cluster.pages || [])) {
      if (!map.has(page.page)) {map.set(page.page, []);}
      for (const q of cluster.queries) {
        map.get(page.page).push({
          query: q.query,
          position: q.position,
          clicks: q.clicks,
          impressions: q.impressions,
          cluster: cluster.theme
        });
      }
    }
  }

  // Sort each page's keywords by impressions desc
  for (const [, keywords] of map) {
    keywords.sort((a, b) => b.impressions - a.impressions);
  }

  return map;
}

function buildPageDeviceMap(consolidatedData) {
  const map = new Map();
  // Use GSC queryDeviceMap if available
  const deviceData = consolidatedData?.gsc?.queryDeviceMap;
  if (Array.isArray(deviceData)) {
    for (const entry of deviceData) {
      const page = entry.page;
      if (!page) {continue;}
      if (!map.has(page)) {map.set(page, []);}
      map.get(page).push({
        device: entry.device || 'UNKNOWN',
        clicks: entry.clicks || 0,
        impressions: entry.impressions || 0
      });
    }
  }
  return map;
}

function computePageHealth(pageOpp, pageTrend) {
  let score = 100;

  // Penalize bad position
  if (pageOpp.position > 20) {score -= 40;}
  else if (pageOpp.position > 10) {score -= 20;}
  else if (pageOpp.position > 5) {score -= 10;}

  // CTR performance — the most important signal
  const impressions = pageOpp.impressions || 0;
  const clicks = pageOpp.clicks || 0;
  const ctr = pageOpp.ctr || 0;

  if (impressions >= 10 && clicks === 0) {
    // Zero clicks with meaningful impressions = major problem
    score -= 35;
  } else if (impressions >= 50 && ctr < 0.01) {
    // High impressions but near-zero CTR
    score -= 30;
  } else if (impressions >= 20 && ctr < 0.02) {
    score -= 20;
  }

  // Pages on page 1 with no clicks are underperforming severely
  if (pageOpp.position <= 10 && impressions >= 5 && clicks === 0) {
    score -= 20;
  }

  // Penalize declining trends
  const posDir = pageTrend?.position?.direction;
  if (posDir === 'declining') {score -= 25;}
  else if (posDir === 'slightly_declining') {score -= 10;}
  else if (posDir === 'improving') {score += 5;} // Reduced — improving position alone doesn't offset zero clicks

  // Penalize high volatility
  if ((pageTrend?.position?.volatility || 0) > 5) {score -= 15;}

  // Clamp
  score = Math.max(0, Math.min(100, score));

  // Map to health level
  if (score >= 70) {return { level: 'good', color: '#22c55e', label: 'Healthy' };}
  if (score >= 40) {return { level: 'warning', color: '#f59e0b', label: 'Needs Work' };}
  return { level: 'critical', color: '#ef4444', label: 'Critical' };
}

// ── Impact Timeline ──────────────────────────────────────────────────────

/**
 * Format recommendation history and impact data for a timeline visualization.
 * Each entry shows what was recommended, what was done, and what happened.
 * 
 * @param {Array} recommendationBatches - Prior recommendation batches from KV_HISTORY
 * @param {object} [options] - { maxEntries: 30, daysBack: 90 }
 * @returns {{ entries: Array, stats: object }}
 */
export function formatImpactTimeline(recommendationBatches, options = {}) {
  const { maxEntries = 30, daysBack = 90 } = options;
  const cutoff = new Date(Date.now() - daysBack * TTL_MS.ONE_DAY).toISOString();

  if (!Array.isArray(recommendationBatches) || !recommendationBatches.length) {
    return { entries: [], stats: { total: 0, acted: 0, completed: 0, withImpact: 0 } };
  }

  const entries = [];

  for (const batch of recommendationBatches) {
    const batchDate = batch.createdAt || batch.timestamp || '';
    if (batchDate && batchDate < cutoff) {continue;}

    const recs = Array.isArray(batch.recommendations) ? batch.recommendations : [];
    for (const rec of recs) {
      entries.push({
        id: rec.id || `rec-${entries.length}`,
        date: batchDate,
        title: rec.title || 'Untitled recommendation',
        category: rec.category || 'general',
        priority: rec.priority || 'medium',
        priorityColor: getPriorityColor(rec.priority),
        status: rec.status || 'generated',
        statusIcon: getStatusIcon(rec.status),
        affectedPages: rec.affectedPages || [],
        impact: rec.impact || null,
        completedAt: rec.completedAt || null,
        complexity: rec.complexity || 'medium'
      });
    }
  }

  // Sort by date desc
  entries.sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const stats = {
    total: entries.length,
    acted: entries.filter(e => e.status === 'acted' || e.status === 'completed').length,
    completed: entries.filter(e => e.status === 'completed').length,
    withImpact: entries.filter(e => e.impact).length
  };

  return { entries: entries.slice(0, maxEntries), stats };
}

function getPriorityColor(priority) {
  switch (priority) {
    case 'critical': return '#ef4444';
    case 'high':     return '#f59e0b';
    case 'medium':   return '#3b82f6';
    case 'low':      return '#6b7280';
    default:         return '#6b7280';
  }
}

function getStatusIcon(status) {
  switch (status) {
    case 'generated':  return '📋';
    case 'sent':       return '📨';
    case 'viewed':     return '👁️';
    case 'acted':      return '⚡';
    case 'completed':  return '✅';
    default:           return '📋';
  }
}

// ── Summary KPI Cards ─────────────────────────────────────────────────────

/**
 * Format top-level KPI data for dashboard summary cards.
 * 
 * @param {object} consolidatedData - Full consolidated data
 * @param {object} opportunities - Scored opportunities
 * @param {object} trends - Detected trends
 * @param {object} [aiResult] - AI recommendation result
 * @returns {{ kpis: Array }}
 */
export function formatKPICards(consolidatedData, opportunities, trends, aiResult) {
  const summary = consolidatedData?.summary || {};
  const kpis = [];

  kpis.push({
    label: 'Total Clicks',
    value: summary.totalClicks || 0,
    format: 'number',
    trend: summary.trafficTrend || 'stable',
    trendColor: getTrendColor(
      summary.trafficTrend === 'increasing' ? 'improving' :
      summary.trafficTrend === 'decreasing' ? 'declining' : 'stable'
    ),
    icon: '🖱️'
  });

  kpis.push({
    label: 'Total Impressions',
    value: summary.totalImpressions || 0,
    format: 'number',
    trend: 'stable',
    trendColor: '#6b7280',
    icon: '👁️'
  });

  kpis.push({
    label: 'Avg Position',
    value: summary.avgPosition || 0,
    format: 'decimal',
    trend: trends?.keywordTrends?.[0]?.position?.direction || 'stable',
    trendColor: getTrendColor(trends?.keywordTrends?.[0]?.position?.direction || 'stable'),
    icon: '📊'
  });

  kpis.push({
    label: 'Avg CTR',
    value: (summary.avgCTR || 0) * 100,
    format: 'percent',
    trend: 'stable',
    trendColor: '#6b7280',
    icon: '🎯'
  });

  kpis.push({
    label: 'Potential Clicks',
    value: opportunities?.stats?.totalPotentialClicks || 0,
    format: 'number',
    trend: 'opportunity',
    trendColor: '#22c55e',
    icon: '🚀'
  });

  kpis.push({
    label: 'Active Alerts',
    value: trends?.stats?.alertCount || 0,
    format: 'number',
    trend: (trends?.stats?.alertCount || 0) > 3 ? 'declining' : 'stable',
    trendColor: (trends?.stats?.alertCount || 0) > 3 ? '#ef4444' : '#6b7280',
    icon: '⚠️'
  });

  // Cloudflare site-wide traffic (different from search impressions)
  if (summary.cfPageViews > 0 || summary.cfVisitors > 0) {
    kpis.push({
      label: 'Site Visitors',
      value: summary.cfVisitors || 0,
      format: 'number',
      trend: 'stable',
      trendColor: '#8b5cf6',
      icon: '🌐'
    });
  }

  if (aiResult?.recommendations) {
    const recs = Array.isArray(aiResult.recommendations) ? aiResult.recommendations : [];
    kpis.push({
      label: 'Recommendations',
      value: recs.length,
      format: 'number',
      trend: 'stable',
      trendColor: '#3b82f6',
      icon: '💡'
    });
  }

  return { kpis };
}

// ── Category Distribution ─────────────────────────────────────────────────

/**
 * Format recommendation category and priority distribution for donut/bar charts.
 * 
 * @param {Array} recommendations - Array of recommendation objects
 * @returns {{ categories: Array, priorities: Array }}
 */
export function formatDistributionData(recommendations) {
  if (!Array.isArray(recommendations) || !recommendations.length) {
    return { categories: [], priorities: [] };
  }

  const catCounts = {};
  const priCounts = {};

  for (const rec of recommendations) {
    const cat = rec.category || 'general';
    const pri = rec.priority || 'medium';
    catCounts[cat] = (catCounts[cat] || 0) + 1;
    priCounts[pri] = (priCounts[pri] || 0) + 1;
  }

  const CATEGORY_COLORS = {
    content_optimization: '#3b82f6',
    keyword_targeting: '#8b5cf6',
    technical_seo: '#ef4444',
    cannibalization: '#f59e0b',
    device_optimization: '#06b6d4',
    geo_targeting: '#22c55e',
    'disappearing-pages': '#a855f7',
    'seo-experiment': '#0891b2',
    'migration-tracker': '#f97316',
    general: '#6b7280'
  };

  const categories = Object.entries(catCounts)
    .map(([name, count]) => ({
      name: name.replace(/_/g, ' '),
      rawName: name,
      count,
      color: CATEGORY_COLORS[name] || '#6b7280'
    }))
    .sort((a, b) => b.count - a.count);

  const priorities = ['critical', 'high', 'medium', 'low']
    .filter(p => priCounts[p])
    .map(name => ({
      name,
      count: priCounts[name],
      color: getPriorityColor(name)
    }));

  return { categories, priorities };
}
