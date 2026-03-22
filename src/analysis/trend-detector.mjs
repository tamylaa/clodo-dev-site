/**
 * Trend Detection Engine
 * Detects rising/falling/volatile trends for keywords and pages from time-series data.
 * Identifies "about to break through" and "slipping" keywords.
 *
 * Input: consolidated data object (from consolidator.mjs)
 * Output: { keywordTrends[], pageTrends[], alerts[], seasonality, stats }
 */

export function detectTrends(consolidated) {
  const gsc = consolidated?.gsc;

  if (!gsc?.queryDateSeries?.length && !gsc?.pageDateSeries?.length) {
    return {
      keywordTrends: [],
      pageTrends: [],
      alerts: [],
      seasonality: null,
      stats: { analyzedKeywords: 0, analyzedPages: 0, alertCount: 0 }
    };
  }

  // ── Keyword trends ────────────────────────────────────────────────────
  const keywordTrends = analyzeKeywordTrends(
    gsc.queryDateSeries || [],
    gsc.queries || []
  );

  // ── Page trends ───────────────────────────────────────────────────────
  const pageTrends = analyzePageTrends(
    gsc.pageDateSeries || [],
    gsc.pages || []
  );

  // ── Alerts ────────────────────────────────────────────────────────────
  const alerts = generateAlerts(keywordTrends, pageTrends);

  // ── Seasonality from daily totals ─────────────────────────────────────
  const seasonality = analyzeSeasonality(consolidated.dailyTrends || []);

  return {
    keywordTrends: keywordTrends.slice(0, 50),
    pageTrends: pageTrends.slice(0, 30),
    alerts: alerts.slice(0, 20),
    seasonality,
    stats: {
      analyzedKeywords: keywordTrends.length,
      analyzedPages: pageTrends.length,
      alertCount: alerts.length
    }
  };
}

// ─── Keyword Trend Analysis ─────────────────────────────────────────────────

function analyzeKeywordTrends(queryDateSeries, queries) {
  // Group by query
  const byQuery = groupByField(queryDateSeries, 'query');

  // Get latest position for each query (from queries array)
  const latestPosition = {};
  for (const q of queries) {
    latestPosition[q.query] = q.position;
  }

  const trends = [];

  for (const [query, dataPoints] of Object.entries(byQuery)) {
    const sorted = dataPoints.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    if (sorted.length < 3) {continue;} // Need at least 3 data points

    const positionSeries = sorted.map(d => ({ date: d.date, value: d.position }));
    const clickSeries = sorted.map(d => ({ date: d.date, value: d.clicks }));
    const impressionSeries = sorted.map(d => ({ date: d.date, value: d.impressions }));

    const positionTrend = computeTrendMetrics(positionSeries);
    const clickTrend = computeTrendMetrics(clickSeries);

    // For position: negative slope = improving (moving toward #1)
    const positionDirection = classifyPositionTrend(positionTrend);
    const clickDirection = classifyTrafficTrend(clickTrend);

    const currentPosition = latestPosition[query] || sorted[sorted.length - 1].position;
    const totalImpressions = sorted.reduce((s, d) => s + (d.impressions || 0), 0);

    trends.push({
      query,
      currentPosition: parseFloat(currentPosition.toFixed(1)),
      totalImpressions,
      dataPoints: sorted.length,
      position: {
        direction: positionDirection,
        slope7d: positionTrend.slope7d,
        slope14d: positionTrend.slope14d,
        slope28d: positionTrend.slope28d,
        volatility: positionTrend.volatility
      },
      clicks: {
        direction: clickDirection,
        slope7d: clickTrend.slope7d,
        slope14d: clickTrend.slope14d,
        recent7dAvg: clickTrend.recent7dAvg,
        previous7dAvg: clickTrend.previous7dAvg
      }
    });
  }

  // Sort by importance: high impressions + significant trend changes first
  return trends.sort((a, b) => {
    const aSignificance = a.totalImpressions * Math.abs(a.position.slope7d || 0);
    const bSignificance = b.totalImpressions * Math.abs(b.position.slope7d || 0);
    return bSignificance - aSignificance;
  });
}

// ─── Page Trend Analysis ────────────────────────────────────────────────────

function analyzePageTrends(pageDateSeries, pages) {
  const byPage = groupByField(pageDateSeries, 'page');

  const trends = [];

  for (const [page, dataPoints] of Object.entries(byPage)) {
    const sorted = dataPoints.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    if (sorted.length < 3) {continue;}

    const clickSeries = sorted.map(d => ({ date: d.date, value: d.clicks }));
    const impressionSeries = sorted.map(d => ({ date: d.date, value: d.impressions }));
    const positionSeries = sorted.map(d => ({ date: d.date, value: d.position }));

    const clickTrend = computeTrendMetrics(clickSeries);
    const impressionTrend = computeTrendMetrics(impressionSeries);
    const positionTrend = computeTrendMetrics(positionSeries);

    const totalClicks = sorted.reduce((s, d) => s + (d.clicks || 0), 0);
    const totalImpressions = sorted.reduce((s, d) => s + (d.impressions || 0), 0);

    trends.push({
      page,
      totalClicks,
      totalImpressions,
      dataPoints: sorted.length,
      clicks: {
        direction: classifyTrafficTrend(clickTrend),
        slope7d: clickTrend.slope7d,
        recent7dAvg: clickTrend.recent7dAvg,
        previous7dAvg: clickTrend.previous7dAvg
      },
      impressions: {
        direction: classifyTrafficTrend(impressionTrend),
        slope7d: impressionTrend.slope7d
      },
      position: {
        direction: classifyPositionTrend(positionTrend),
        slope7d: positionTrend.slope7d,
        volatility: positionTrend.volatility
      }
    });
  }

  return trends.sort((a, b) => b.totalImpressions - a.totalImpressions);
}

// ─── Alert Generation ───────────────────────────────────────────────────────

function generateAlerts(keywordTrends, pageTrends) {
  const alerts = [];

  for (const kw of keywordTrends) {
    // "About to break through": position 11-15, trending up (negative slope = improving)
    if (
      kw.currentPosition >= 11 && kw.currentPosition <= 15 &&
      (kw.position.direction === 'improving' || kw.position.direction === 'slightly_improving') &&
      kw.totalImpressions > 50
    ) {
      alerts.push({
        type: 'breakthrough_candidate',
        severity: 'opportunity',
        query: kw.query,
        currentPosition: kw.currentPosition,
        positionSlope: kw.position.slope7d,
        impressions: kw.totalImpressions,
        message: `"${kw.query}" at position ${kw.currentPosition} is trending toward page 1`,
        action: 'Boost with internal links and content expansion to push to page 1'
      });
    }

    // "Slipping": top 10, trending down (positive slope = worsening)
    if (
      kw.currentPosition <= 10 &&
      (kw.position.direction === 'declining' || kw.position.direction === 'slightly_declining') &&
      kw.totalImpressions > 100
    ) {
      alerts.push({
        type: 'slipping_keyword',
        severity: 'warning',
        query: kw.query,
        currentPosition: kw.currentPosition,
        positionSlope: kw.position.slope7d,
        impressions: kw.totalImpressions,
        message: `"${kw.query}" is losing position (currently ${kw.currentPosition})`,
        action: 'Review content freshness, competitor changes, and add supporting content'
      });
    }

    // "Volatile": high volatility keywords (unstable rankings)
    if (
      kw.position.volatility > 3 &&
      kw.totalImpressions > 100
    ) {
      alerts.push({
        type: 'volatile_keyword',
        severity: 'info',
        query: kw.query,
        currentPosition: kw.currentPosition,
        volatility: kw.position.volatility,
        impressions: kw.totalImpressions,
        message: `"${kw.query}" has volatile rankings (±${kw.position.volatility.toFixed(1)} positions)`,
        action: 'Consolidate competing pages and strengthen topical authority'
      });
    }

    // "Traffic crash": clicks dropping sharply
    if (
      kw.clicks.direction === 'declining' &&
      kw.clicks.previous7dAvg > 0 &&
      kw.clicks.recent7dAvg < kw.clicks.previous7dAvg * 0.5
    ) {
      alerts.push({
        type: 'traffic_crash',
        severity: 'critical',
        query: kw.query,
        recentAvg: kw.clicks.recent7dAvg,
        previousAvg: kw.clicks.previous7dAvg,
        dropPercent: Math.round((1 - kw.clicks.recent7dAvg / kw.clicks.previous7dAvg) * 100),
        message: `"${kw.query}" clicks dropped ${Math.round((1 - kw.clicks.recent7dAvg / kw.clicks.previous7dAvg) * 100)}% week-over-week`,
        action: 'Investigate SERP changes, check for manual actions or algorithm updates'
      });
    }
  }

  // Page-level alerts
  for (const pg of pageTrends) {
    // Page traffic surge (unexpected increase)
    if (
      pg.clicks.direction === 'growing' &&
      pg.clicks.previous7dAvg > 0 &&
      pg.clicks.recent7dAvg > pg.clicks.previous7dAvg * 2
    ) {
      alerts.push({
        type: 'traffic_surge',
        severity: 'opportunity',
        page: pg.page,
        recentAvg: pg.clicks.recent7dAvg,
        previousAvg: pg.clicks.previous7dAvg,
        message: `${pg.page} traffic surged ${Math.round((pg.clicks.recent7dAvg / pg.clicks.previous7dAvg - 1) * 100)}%`,
        action: 'Capitalize on momentum — add CTAs, internal links from this page, and expand content'
      });
    }
  }

  // Sort: critical first, then warnings, then opportunities
  const severityOrder = { critical: 0, warning: 1, opportunity: 2, info: 3 };
  return alerts.sort((a, b) =>
    (severityOrder[a.severity] || 4) - (severityOrder[b.severity] || 4)
  );
}

// ─── Seasonality Analysis ───────────────────────────────────────────────────

function analyzeSeasonality(dailyTrends) {
  if (!dailyTrends || dailyTrends.length < 14) {return null;}

  const sorted = [...dailyTrends].sort((a, b) => a.date.localeCompare(b.date));

  // Check day-of-week patterns using GSC clicks
  const dayOfWeek = { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };

  for (const day of sorted) {
    const d = new Date(day.date);
    if (!isNaN(d.getTime())) {
      const dow = d.getDay();
      const clicks = (day.gsc?.clicks || 0) + (day.bing?.clicks || 0);
      dayOfWeek[dow].push(clicks);
    }
  }

  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const dayAverages = {};
  let maxDay = null;
  let maxAvg = 0;
  let minDay = null;
  let minAvg = Infinity;

  for (const [dow, values] of Object.entries(dayOfWeek)) {
    if (values.length > 0) {
      const avg = values.reduce((s, v) => s + v, 0) / values.length;
      dayAverages[dayNames[dow]] = Math.round(avg);
      if (avg > maxAvg) { maxAvg = avg; maxDay = dayNames[dow]; }
      if (avg < minAvg) { minAvg = avg; minDay = dayNames[dow]; }
    }
  }

  return {
    dayOfWeekPattern: dayAverages,
    peakDay: maxDay,
    lowDay: minDay,
    peakToLowRatio: minAvg > 0 ? parseFloat((maxAvg / minAvg).toFixed(2)) : null
  };
}

// ─── Trend Computation Utilities ────────────────────────────────────────────

function computeTrendMetrics(series) {
  if (series.length < 3) {
    return { slope7d: null, slope14d: null, slope28d: null, volatility: 0, recent7dAvg: 0, previous7dAvg: 0 };
  }

  const values = series.map(s => s.value);
  const n = values.length;

  // Recent vs previous averages (7-day windows)
  const recent7 = values.slice(-Math.min(7, n));
  const previous7 = n >= 14 ? values.slice(-14, -7) : values.slice(0, Math.min(7, Math.floor(n / 2)));

  const recent7dAvg = recent7.reduce((s, v) => s + v, 0) / recent7.length;
  const previous7dAvg = previous7.length > 0 ? previous7.reduce((s, v) => s + v, 0) / previous7.length : 0;

  // Linear regression slope for different windows
  const slope7d = linearSlope(values.slice(-Math.min(7, n)));
  const slope14d = n >= 14 ? linearSlope(values.slice(-14)) : null;
  const slope28d = n >= 28 ? linearSlope(values) : null;

  // Volatility: standard deviation of position values
  const mean = values.reduce((s, v) => s + v, 0) / n;
  const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / n;
  const volatility = parseFloat(Math.sqrt(variance).toFixed(2));

  return {
    slope7d: slope7d !== null ? parseFloat(slope7d.toFixed(3)) : null,
    slope14d: slope14d !== null ? parseFloat(slope14d.toFixed(3)) : null,
    slope28d: slope28d !== null ? parseFloat(slope28d.toFixed(3)) : null,
    volatility,
    recent7dAvg: parseFloat(recent7dAvg.toFixed(2)),
    previous7dAvg: parseFloat(previous7dAvg.toFixed(2))
  };
}

function linearSlope(values) {
  const n = values.length;
  if (n < 2) {return null;}

  // Simple linear regression: y = mx + b
  let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
  for (let i = 0; i < n; i++) {
    sumX += i;
    sumY += values[i];
    sumXY += i * values[i];
    sumXX += i * i;
  }

  const denominator = n * sumXX - sumX * sumX;
  if (denominator === 0) {return 0;}

  return (n * sumXY - sumX * sumY) / denominator;
}

// ─── Classification ─────────────────────────────────────────────────────────

function classifyPositionTrend(metrics) {
  const slope = metrics.slope7d;
  if (slope === null) {return 'unknown';}
  // Negative slope = position improving (moving toward 1)
  if (slope < -0.3) {return 'improving';}
  if (slope < -0.1) {return 'slightly_improving';}
  if (slope > 0.3) {return 'declining';}
  if (slope > 0.1) {return 'slightly_declining';}
  return 'stable';
}

function classifyTrafficTrend(metrics) {
  const slope = metrics.slope7d;
  if (slope === null) {return 'unknown';}
  // Positive slope = traffic growing
  if (slope > 0.5) {return 'growing';}
  if (slope > 0.1) {return 'slightly_growing';}
  if (slope < -0.5) {return 'declining';}
  if (slope < -0.1) {return 'slightly_declining';}
  return 'stable';
}

// ─── Utility ────────────────────────────────────────────────────────────────

function groupByField(array, field) {
  const groups = {};
  for (const item of array) {
    const key = item[field];
    if (!groups[key]) {groups[key] = [];}
    groups[key].push(item);
  }
  return groups;
}
