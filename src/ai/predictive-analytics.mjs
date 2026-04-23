/**
 * Predictive Analytics Service
 * Provides trend analysis and forecasting capabilities
 * Reads historical data from R2 daily files, stores results to KV
 */

import { TTL } from '../config/ttl.mjs';
import {
  FORECAST_DEFAULTS,
  FORECAST_THRESHOLDS,
  POSITION_THRESHOLDS,
  IMPRESSION_THRESHOLDS,
  CTR_THRESHOLDS,
  WOW_THRESHOLDS,
} from '../config/forecast-constants.mjs';

/**
 * Predictive Analytics Engine
 */
export class PredictiveAnalyticsService {
  constructor(env) {
    this.env = env;
  }

  /**
   * Analyze historical trends and generate predictions
   */
  async analyzeTrends(options = {}) {
    const {
      days = FORECAST_DEFAULTS.DAYS,
      forecastDays = FORECAST_DEFAULTS.FORECAST_DAYS,
      confidence = FORECAST_DEFAULTS.CONFIDENCE,
    } = options;

    try {
      // Get historical data
      const historicalData = await this.getHistoricalData(days);

      if (historicalData.length < FORECAST_DEFAULTS.MIN_DATA_POINTS) {
        return {
          error: 'Insufficient historical data for trend analysis',
          required: FORECAST_DEFAULTS.MIN_DATA_POINTS,
          available: historicalData.length,
        };
      }

      // Calculate trends
      const trends = this.calculateTrends(historicalData);

      // Generate local predictions first
      const predictions = this.generatePredictions(trends, forecastDays, confidence);

      // Try AI Engine for enhanced smart forecasting
      let aiForecasts = null;
      try {
        const { createAiEngineClient } = await import('./ai-engine-client.mjs');
        const aiEngine = createAiEngineClient(this.env);

        if (aiEngine.enabled) {
          // Build time series data from historical records
          const timeSeries = historicalData
            .map((d) => ({
              date: d.timestamp || d.period?.end,
              impressions: d.summary?.totalImpressions || 0,
              clicks: d.summary?.totalClicks || 0,
              ctr: d.summary?.avgCTR || 0,
              position: d.summary?.avgPosition || 0,
            }))
            .filter((d) => d.date);

          if (timeSeries.length >= 7) {
            aiForecasts = await aiEngine.generateForecast(timeSeries, {
              forecastDays,
              siteUrl: this.env.SITE_URL || '',
              confidence,
              includeBriefing: true, // Request AI to generate structured briefing
            });

            // Guard: AI Engine may return { error: "..." } as HTTP 200
            if (aiForecasts?.error) {
              console.warn(`[PredictiveAnalytics] AI Engine returned error: ${aiForecasts.error}`);
              aiForecasts = null;
            }

            if (aiForecasts) {
              // Enrich AI forecasts with narrative insights derived from stats
              this._enrichWithInsights(aiForecasts);
              console.log(
                `[PredictiveAnalytics] ✓ AI Engine smart forecast received (${forecastDays} days)`
              );
            }
          }
        }
      } catch (aiErr) {
        console.warn(
          '[PredictiveAnalytics] AI Engine forecast unavailable, using local predictions:',
          aiErr.message
        );
      }

      // Identify opportunities
      const opportunities = this.identifyOpportunities(trends, predictions);

      return {
        trends,
        predictions,
        aiForecasts,
        opportunities,
        confidence,
        aiEnhanced: Boolean(aiForecasts),
        analysisPeriod: {
          days,
          dataPoints: historicalData.length,
        },
      };
    } catch (error) {
      console.error('[PredictiveAnalytics] Trend analysis failed:', error);
      throw error;
    }
  }

  /**
   * Get historical analytics data from R2 daily files.
   *
   * Previous implementation queried the `analytics_data` framework model which
   * was never populated — daily data actually lives in R2 as
   * `gsc/daily/YYYY-MM-DD.json` files containing { date, clicks, impressions,
   * ctr, position }.  We load those and reshape them into the format
   * `analyzeTrends` expects: `{ timestamp, summary: { totalImpressions, … } }`.
   */
  async getHistoricalData(days) {
    const endDate = new Date();
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    try {
      const r2 = this.env.R2_ANALYTICS;
      if (!r2) {
        console.warn('[PredictiveAnalytics] No R2_ANALYTICS bucket — falling back to KV');
        return this._getHistoricalFromKV();
      }

      // Generate date list for the window
      const dates = [];
      for (let d = new Date(startDate); d <= endDate; d.setDate(d.getDate() + 1)) {
        dates.push(d.toISOString().split('T')[0]);
      }

      // Batch-load R2 daily files (10 at a time to respect Worker limits)
      const records = [];
      const batchSize = 10;
      for (let i = 0; i < dates.length; i += batchSize) {
        const batch = dates.slice(i, i + batchSize);
        const results = await Promise.allSettled(
          batch.map(async (date) => {
            try {
              const obj = await r2.get(`gsc/daily/${date}.json`);
              if (!obj) {
                return null;
              }
              const data = await obj.json();
              return { date, ...data };
            } catch {
              return null;
            }
          })
        );
        for (const result of results) {
          if (result.status === 'fulfilled' && result.value) {
            records.push(result.value);
          }
        }
      }

      if (records.length === 0) {
        console.warn('[PredictiveAnalytics] No R2 daily files found — falling back to KV');
        return this._getHistoricalFromKV();
      }

      // Reshape R2 records into the format analyzeTrends expects
      return records
        .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
        .map((r) => ({
          timestamp: r.date,
          period: { start: r.date, end: r.date },
          summary: {
            totalImpressions: r.impressions ?? r.totalImpressions ?? 0,
            totalClicks: r.clicks ?? r.totalClicks ?? 0,
            avgCTR: r.ctr ?? r.avgCTR ?? 0,
            avgPosition: r.position ?? r.avgPosition ?? 0,
          },
        }));
    } catch (error) {
      console.error('[PredictiveAnalytics] Failed to fetch historical data:', error);
      return this._getHistoricalFromKV();
    }
  }

  /**
   * Fallback: build a minimal time-series from KV consolidated snapshots.
   * Only yields 1-2 data points (latest + previous) so won't satisfy the
   * 7-point threshold on its own, but better than nothing.
   */
  async _getHistoricalFromKV() {
    try {
      const records = [];
      const kv = this.env.KV_ANALYTICS;
      if (!kv) {
        return [];
      }

      for (const key of ['previous-consolidated', 'latest-consolidated']) {
        const data = await kv.get(key, 'json');
        if (data) {
          const gsc = data.gsc || data.gscData || {};
          // Use dailyTotals if available — they give us per-day granularity
          if (gsc.dailyTotals?.length) {
            for (const day of gsc.dailyTotals) {
              records.push({
                timestamp: day.date,
                period: { start: day.date, end: day.date },
                summary: {
                  totalImpressions: day.impressions ?? 0,
                  totalClicks: day.clicks ?? 0,
                  avgCTR: day.ctr ?? 0,
                  avgPosition: day.position ?? 0,
                },
              });
            }
          } else {
            records.push({
              timestamp: data.timestamp || data.extractedAt || new Date().toISOString(),
              summary: {
                totalImpressions: data.summary?.totalImpressions || gsc.totalImpressions || 0,
                totalClicks: data.summary?.totalClicks || gsc.totalClicks || 0,
                avgCTR: data.summary?.avgCTR || gsc.avgCTR || 0,
                avgPosition: data.summary?.avgPosition || gsc.avgPosition || 0,
              },
            });
          }
        }
      }

      // Deduplicate by date
      const seen = new Set();
      return records
        .filter((r) => {
          const key = r.timestamp?.split('T')[0] || '';
          if (seen.has(key)) {
            return false;
          }
          seen.add(key);
          return true;
        })
        .sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || ''));
    } catch (error) {
      console.error('[PredictiveAnalytics] KV fallback failed:', error);
      return [];
    }
  }

  /**
   * Calculate trends from historical data
   */
  calculateTrends(historicalData) {
    if (!historicalData || historicalData.length === 0) {
      return {};
    }

    const trends = {
      impressions: this.calculateMetricTrend(historicalData, 'summary.totalImpressions'),
      clicks: this.calculateMetricTrend(historicalData, 'summary.totalClicks'),
      ctr: this.calculateMetricTrend(historicalData, 'summary.avgCTR'),
      position: this.calculateMetricTrend(historicalData, 'summary.avgPosition'),
      traffic: this.calculateTrafficTrend(historicalData),
    };

    // Calculate trend strength and direction using R² (scale-independent)
    // and relative slope (slope / average) for direction assessment
    Object.keys(trends).forEach((metric) => {
      const trend = trends[metric];
      const r2 = trend.r2 || 0;

      // R²-based strength: how well the linear model fits the data
      trend.strength =
        r2 > FORECAST_THRESHOLDS.R2_STRONG
          ? 'strong'
          : r2 > FORECAST_THRESHOLDS.R2_MODERATE
            ? 'moderate'
            : 'weak';

      // Direction: use relative slope (slope / average) to avoid scale issues
      const relSlope = trend.average ? trend.slope / trend.average : 0;
      trend.direction =
        relSlope > FORECAST_THRESHOLDS.DIRECTION_NOISE
          ? 'increasing'
          : relSlope < -FORECAST_THRESHOLDS.DIRECTION_NOISE
            ? 'decreasing'
            : 'stable';
    });

    return trends;
  }

  /**
   * Calculate trend for a specific metric
   */
  calculateMetricTrend(data, path) {
    const values = data.map((item) => this.getNestedValue(item, path)).filter((v) => v != null);

    if (values.length < 2) {
      return { slope: 0, r2: 0, values: values.length, rawValues: values };
    }

    // Simple linear regression
    const n = values.length;
    const sumX = (n * (n - 1)) / 2;
    const sumY = values.reduce((sum, val) => sum + val, 0);
    const sumXY = values.reduce((sum, val, i) => sum + val * i, 0);
    const sumXX = (n * (n - 1) * (2 * n - 1)) / 6;

    const slope = (n * sumXY - sumX * sumY) / (n * sumXX - sumX * sumX);
    const intercept = (sumY - slope * sumX) / n;

    // Calculate R-squared
    const yMean = sumY / n;
    const ssRes = values.reduce((sum, val, i) => {
      const predicted = slope * i + intercept;
      return sum + Math.pow(val - predicted, 2);
    }, 0);
    const ssTot = values.reduce((sum, val) => sum + Math.pow(val - yMean, 2), 0);
    const r2 = ssTot === 0 ? 0 : 1 - ssRes / ssTot;

    return {
      slope: slope || 0,
      r2: Math.max(0, Math.min(1, r2)),
      values: n,
      latest: values[values.length - 1],
      average: sumY / n,
      rawValues: values,
    };
  }

  /**
   * Calculate traffic trend from Cloudflare data
   */
  calculateTrafficTrend(data) {
    const trafficValues = data
      .map((item) => item.cloudflare?.traffic?.pageViews)
      .filter((v) => v != null);

    return this.calculateMetricTrend(
      data.map((item, i) => ({
        summary: { totalTraffic: trafficValues[i] || 0 },
      })),
      'summary.totalTraffic'
    );
  }

  /**
   * Generate predictions based on trends.
   * Uses Holt-Winters triple exponential smoothing when enough data is
   * available (>= 2 seasonal cycles), otherwise falls back to linear.
   */
  generatePredictions(trends, forecastDays, confidence) {
    const predictions = {};
    const SEASON_LENGTH = FORECAST_THRESHOLDS.SEASON_LENGTH; // weekly seasonality (day-of-week effects)

    Object.keys(trends).forEach((metric) => {
      const trend = trends[metric];
      const rawValues = trend.rawValues || [];

      // Use Holt-Winters if we have at least 2 full seasonal cycles
      if (rawValues.length >= SEASON_LENGTH * 2) {
        predictions[metric] = this._holtWintersForecast(
          rawValues,
          forecastDays,
          confidence,
          trend,
          SEASON_LENGTH
        );
        return;
      }

      // Fallback: linear extrapolation with prediction intervals
      const predictions_ = [];
      const n = trend.values || 2;
      const xMean = (n - 1) / 2;
      const sumXXDeviation = Array.from({ length: n }, (_, i) => Math.pow(i - xMean, 2)).reduce(
        (s, v) => s + v,
        0
      );
      const ssTot =
        trend.average > 0 ? trend.average * trend.average * n * (1 - trend.r2 + 0.01) : 1;
      const ssr = ssTot * Math.max(0, 1 - trend.r2);
      const se = n > 2 ? Math.sqrt(ssr / (n - 2)) : Math.abs(trend.slope);

      for (let day = 1; day <= forecastDays; day++) {
        const predictedValue = trend.latest + trend.slope * day;
        const xDev = Math.pow(n - 1 + day - xMean, 2);
        const predictionFactor = Math.sqrt(
          1 + 1 / n + (sumXXDeviation > 0 ? xDev / sumXXDeviation : 1)
        );
        const uncertainty = se * predictionFactor * FORECAST_THRESHOLDS.Z_SCORE_95;

        predictions_.push({
          day,
          value: Math.max(0, predictedValue),
          range: {
            min: Math.max(0, predictedValue - uncertainty),
            max: predictedValue + uncertainty,
          },
          confidence: trend.r2 * confidence,
        });
      }

      predictions[metric] = {
        forecast: predictions_,
        confidence: trend.r2 * confidence,
        trendStrength: trend.strength,
        method: 'linear',
      };
    });

    return predictions;
  }

  /**
   * Holt-Winters triple exponential smoothing (additive seasonality).
   *
   * Produces forecasts that account for level, trend, AND weekly seasonality.
   * Smoothing parameters are auto-tuned to minimize in-sample MSE using a
   * simple grid search (no external optimizer needed).
   *
   * @param {number[]} values — observed time series
   * @param {number} forecastDays — how many days to forecast
   * @param {number} confidence — base confidence multiplier
   * @param {Object} linearTrend — the linear regression trend for comparison
   * @param {number} m — seasonal period (7 = weekly)
   * @returns {Object} forecast object with method='holt-winters'
   */
  _holtWintersForecast(values, forecastDays, confidence, linearTrend, m = 7) {
    const n = values.length;

    // ── Initialize seasonal components from first full cycle ─────
    const firstCycleMean = values.slice(0, m).reduce((s, v) => s + v, 0) / m;
    const initialSeasonals = new Array(m);
    for (let i = 0; i < m; i++) {
      initialSeasonals[i] = values[i] - firstCycleMean;
    }

    // ── Initial level & trend from first two cycles ─────────────
    let secondCycleMean = firstCycleMean;
    if (n >= m * 2) {
      secondCycleMean = values.slice(m, m * 2).reduce((s, v) => s + v, 0) / m;
    }
    const initialLevel = firstCycleMean;
    const initialTrend = (secondCycleMean - firstCycleMean) / m;

    // ── Grid search for optimal smoothing parameters ────────────
    // α (level), β (trend), γ (seasonal) — coarse grid for speed
    let bestAlpha = 0.3,
      bestBeta = 0.1,
      bestGamma = 0.3,
      bestMSE = Infinity;

    for (const alpha of [0.1, 0.3, 0.5, 0.7]) {
      for (const beta of [0.01, 0.1, 0.2]) {
        for (const gamma of [0.1, 0.3, 0.5]) {
          const mse = this._hwMSE(
            values,
            alpha,
            beta,
            gamma,
            m,
            initialLevel,
            initialTrend,
            initialSeasonals
          );
          if (mse < bestMSE) {
            bestMSE = mse;
            bestAlpha = alpha;
            bestBeta = beta;
            bestGamma = gamma;
          }
        }
      }
    }

    // ── Final pass with best parameters ─────────────────────────
    let level = initialLevel;
    let trend = initialTrend;
    const seasonal = [...initialSeasonals];
    const residuals = [];

    for (let t = 0; t < n; t++) {
      const sIdx = t % m;
      const prevLevel = level;
      level = bestAlpha * (values[t] - seasonal[sIdx]) + (1 - bestAlpha) * (prevLevel + trend);
      trend = bestBeta * (level - prevLevel) + (1 - bestBeta) * trend;
      seasonal[sIdx] = bestGamma * (values[t] - level) + (1 - bestGamma) * seasonal[sIdx];
      const fitted = prevLevel + trend + seasonal[sIdx];
      residuals.push(values[t] - fitted);
    }

    // ── Forecast with seasonal adjustment ───────────────────────
    const residualStd = Math.sqrt(
      residuals.reduce((s, r) => s + r * r, 0) / Math.max(residuals.length - 3, 1)
    );
    const predictions = [];

    for (let h = 1; h <= forecastDays; h++) {
      const sIdx = (n + h - 1) % m;
      const forecastValue = level + trend * h + seasonal[sIdx];
      // Prediction interval widens with horizon
      const uncertainty = residualStd * Math.sqrt(h) * FORECAST_THRESHOLDS.Z_SCORE_95;

      predictions.push({
        day: h,
        value: Math.max(0, forecastValue),
        range: {
          min: Math.max(0, forecastValue - uncertainty),
          max: forecastValue + uncertainty,
        },
        confidence: Math.min(
          0.95,
          confidence * (1 - bestMSE / Math.max(1, linearTrend.average * linearTrend.average))
        ),
      });
    }

    return {
      forecast: predictions,
      confidence: Math.min(0.95, linearTrend.r2 * confidence * 1.1), // slight boost for richer model
      trendStrength: linearTrend.strength,
      method: 'holt-winters',
      parameters: { alpha: bestAlpha, beta: bestBeta, gamma: bestGamma, seasonLength: m },
    };
  }

  /**
   * Compute MSE for a given set of Holt-Winters parameters.
   * Used by the grid search optimizer.
   */
  _hwMSE(values, alpha, beta, gamma, m, initLevel, initTrend, initSeasonals) {
    let level = initLevel;
    let trend = initTrend;
    const seasonal = [...initSeasonals];
    let sse = 0;

    for (let t = 0; t < values.length; t++) {
      const sIdx = t % m;
      const forecast = level + trend + seasonal[sIdx];
      const error = values[t] - forecast;
      sse += error * error;

      const prevLevel = level;
      level = alpha * (values[t] - seasonal[sIdx]) + (1 - alpha) * (prevLevel + trend);
      trend = beta * (level - prevLevel) + (1 - beta) * trend;
      seasonal[sIdx] = gamma * (values[t] - level) + (1 - gamma) * seasonal[sIdx];
    }

    return sse / values.length;
  }

  /**
   * Identify opportunities based on trends and predictions
   */
  identifyOpportunities(trends, predictions) {
    const opportunities = [];

    // Traffic decline opportunity
    if (trends.traffic?.direction === 'decreasing' && trends.traffic?.strength === 'strong') {
      opportunities.push({
        type: 'traffic_recovery',
        priority: 'critical',
        title: 'Implement Traffic Recovery Strategies',
        description: 'Traffic is declining significantly. Immediate action required.',
        predictedImpact: 'Prevent further traffic loss',
        actions: [
          'Audit recent changes that may have caused traffic drop',
          'Check for technical issues (crawling, indexing)',
          'Implement content refresh strategy',
          'Optimize for declining keywords',
        ],
        confidence: predictions.traffic?.confidence || 0,
      });
    }

    // Ranking decline opportunity
    if (trends.position?.direction === 'decreasing') {
      opportunities.push({
        type: 'ranking_optimization',
        priority: 'high',
        title: 'Address Ranking Decline',
        description: 'Average position is worsening. Focus on ranking factors.',
        predictedImpact: `Improve position by ${Math.abs(trends.position.slope * 7).toFixed(1)} points in 7 days`,
        actions: [
          'Optimize title tags and meta descriptions',
          'Improve content relevance and quality',
          'Build high-quality backlinks',
          'Enhance page speed and mobile experience',
        ],
        confidence: predictions.position?.confidence || 0,
      });
    }

    // CTR improvement opportunity
    if (trends.ctr?.direction === 'stable' && trends.ctr?.latest < CTR_THRESHOLDS.STAGNANT) {
      opportunities.push({
        type: 'ctr_optimization',
        priority: 'medium',
        title: 'Improve Click-Through Rates',
        description: 'CTR is below optimal levels. Title and description optimization needed.',
        predictedImpact: '+20-30% CTR improvement expected',
        actions: [
          'A/B test title tag variations',
          'Optimize meta descriptions for click appeal',
          'Use power words and emotional triggers',
          'Include numbers and brackets for attention',
        ],
        confidence: predictions.ctr?.confidence || 0,
      });
    }

    // Seasonal traffic opportunity
    if (trends.traffic?.direction === 'increasing' && trends.traffic?.strength === 'moderate') {
      opportunities.push({
        type: 'seasonal_preparation',
        priority: 'medium',
        title: 'Prepare for Seasonal Traffic Surge',
        description: 'Traffic is trending upward. Capitalize on the momentum.',
        predictedImpact: 'Maximize seasonal traffic gains',
        actions: [
          'Scale up content production',
          'Optimize for trending keywords',
          'Prepare for increased server load',
          'Plan promotional campaigns',
        ],
        confidence: predictions.traffic?.confidence || 0,
      });
    }

    return opportunities.sort((a, b) => {
      const priorityOrd = { critical: 3, high: 2, medium: 1, low: 0 };
      return priorityOrd[b.priority] - priorityOrd[a.priority];
    });
  }

  /**
   * Enrich AI Engine forecast response with narrative insights.
   *
   * The AI Engine returns Claude-powered insights (overallOutlook, risks,
   * opportunities) nested inside `forecast`, but the dashboard expects them
   * at the top level of `aiForecasts`.  This method:
   *
   * 1) Promotes Claude's insights from `forecast` to the top level (preferred)
   * 2) Falls back to stats-based generation when Claude insights are absent
   *
   * Zero additional API cost in either case.
   */
  _enrichWithInsights(aiForecasts) {
    if (!aiForecasts) {
      return;
    }

    // ── Step 1: Promote Claude insights from nested forecast object ───
    const nested = aiForecasts.forecast;
    if (nested?.overallOutlook && !aiForecasts.overallOutlook) {
      aiForecasts.overallOutlook = nested.overallOutlook;
    }
    if (nested?.risks?.length && !aiForecasts.risks?.length) {
      aiForecasts.risks = nested.risks;
    }
    if (nested?.opportunities?.length && !aiForecasts.opportunities?.length) {
      aiForecasts.opportunities = nested.opportunities;
    }

    // If we got Claude's insights, extract briefing components
    // But continue with stats-based enrichment for any missing components
    if (aiForecasts.overallOutlook) {
      this._extractBriefingFromOutlook(aiForecasts);
      // Continue to stats-based enrichment below for any missing components
    }

    // ── Stats-based enrichment for missing AI components ────────
    const stats = aiForecasts?.stats;
    if (!stats) {
      return;
    }

    const imp = stats.impressions || {};
    const clk = stats.clicks || {};
    const ctr = stats.ctr || {};
    const pos = stats.position || {};

    // ── Generate Briefing Components (only if not provided by AI) ──

    // SITUATION: 2 sentences with specific numbers
    if (!aiForecasts.situation) {
      const situationParts = [];
      situationParts.push(
        `Your site reached ${Math.round(imp.current || 0)} people this period but converted only ${Math.round(clk.current || 0)} of them.`
      );
      if (ctr.current > 0) {
        situationParts.push(
          `The gap is ${ctr.current < 0.02 ? 'almost entirely' : 'largely'} a ${ctr.current < 0.02 ? 'click-through' : 'conversion'} problem${pos.current && pos.current > 10 ? ', not a ranking problem' : ''} — you're ${pos.current && pos.current <= 10 ? 'visible' : 'somewhat visible'}, but ${ctr.current < 0.02 ? 'not compelling' : 'could be more compelling'}.`
        );
      } else {
        situationParts.push(
          `The gap is entirely a click-through problem — you're visible, but not compelling.`
        );
      }
      aiForecasts.situation = situationParts.join(' ');
    }

    // CHANGE SINCE LAST BRIEFING: most significant change
    if (!aiForecasts.changeSinceLast) {
      let changeSinceLast = '';
      if (imp.weekOverWeek && Math.abs(imp.weekOverWeek) > WOW_THRESHOLDS.IMP_SIGNIFICANT) {
        changeSinceLast = `Impressions ${imp.weekOverWeek > 0 ? 'increased' : 'dropped'} ${Math.abs(imp.weekOverWeek).toFixed(0)}% week-over-week${Math.abs(imp.weekOverWeek) > WOW_THRESHOLDS.IMP_MAJOR ? ' \u2014 this is a significant shift' : ''}.`;
      } else if (pos.weekOverWeek && Math.abs(pos.weekOverWeek) > WOW_THRESHOLDS.POS_SIGNAL) {
        changeSinceLast = `Average position ${pos.weekOverWeek > 0 ? 'slipped' : 'improved'} by ${Math.abs(pos.weekOverWeek).toFixed(1)} points week-over-week.`;
      } else if (ctr.weekOverWeek && Math.abs(ctr.weekOverWeek) > WOW_THRESHOLDS.CTR_SIGNAL) {
        changeSinceLast = `Click-through rate ${ctr.weekOverWeek > 0 ? 'improved' : 'declined'} ${Math.abs(ctr.weekOverWeek).toFixed(0)}% week-over-week.`;
      } else {
        changeSinceLast =
          'Performance has been relatively stable with no major changes since the last briefing.';
      }
      aiForecasts.changeSinceLast = changeSinceLast;
    }

    // THE ONE THING: top recommendation with conviction
    if (!aiForecasts.theOneThing) {
      let theOneThing = '';
      let taskLink = null;

      if (ctr.current < 0.02 && pos.current <= 20) {
        theOneThing =
          'The highest-leverage action is rewriting title tags on your zero-click page-1 keywords — this could recover significant click volume with minimal effort.';
        taskLink = { text: '→ Start optimizing titles', onclick: "switchView('action');" };
      } else if (pos.current > 15) {
        theOneThing =
          'Focus on technical SEO fixes to improve your search rankings — better visibility will drive more traffic.';
        taskLink = { text: '→ View technical issues', onclick: "switchView('action');" };
      } else if (imp.current > 1000 && ctr.current < 0.03) {
        theOneThing =
          'Optimize your meta descriptions to improve click-through rates — small changes here can yield big traffic gains.';
        taskLink = {
          text: '→ Generate description rewrites',
          onclick: `switchView('ai'); document.querySelector('button[onclick*="generateContentRewrites"]')?.click();`,
        };
      } else if (imp.current > 0 && ctr.current >= 0.03) {
        theOneThing =
          'Your fundamentals are solid. Focus on expanding content around your strongest keywords to grow impressions further.';
        taskLink = {
          text: '\u2192 Explore keyword opportunities',
          onclick: "switchView('explore');",
        };
      } else {
        theOneThing =
          'Connect more data sources to unlock specific, actionable recommendations tailored to your site.';
        taskLink = {
          text: '\u2192 Setup data sources',
          onclick: "window.location.href='/my/settings';",
        };
      }

      aiForecasts.theOneThing = theOneThing;
      if (taskLink) {
        aiForecasts.taskLink = taskLink;
      }
    }

    // ── Overall Outlook ───────────────────────────────────────────
    const parts = [];

    if (imp.direction === 'rising' && imp.weekOverWeek > 0) {
      parts.push(
        `Impressions are rising (+${imp.weekOverWeek.toFixed(1)}% WoW) at ${Math.round(imp.current)}/day`
      );
    } else if (imp.direction === 'falling') {
      parts.push(
        `Impressions are declining (${imp.weekOverWeek?.toFixed(1)}% WoW) at ${Math.round(imp.current)}/day`
      );
    } else {
      parts.push(`Impressions are stable at ~${Math.round(imp.current || imp.mean || 0)}/day`);
    }

    if (pos.current && pos.current < pos.mean) {
      parts.push(
        `position has improved to ${pos.current.toFixed(1)} (avg was ${pos.mean.toFixed(1)})`
      );
    } else if (pos.current > pos.mean) {
      parts.push(
        `position has slipped to ${pos.current.toFixed(1)} (avg was ${pos.mean.toFixed(1)})`
      );
    }

    if (clk.current === 0 && imp.current > 50) {
      parts.push('but clicks remain at zero — CTR optimization is critical');
    } else if (ctr.current > 0 && ctr.current < 0.02) {
      parts.push(`CTR is low at ${(ctr.current * 100).toFixed(2)}%`);
    }

    aiForecasts.overallOutlook = parts.join(', ') + '.';

    // ── Risks ─────────────────────────────────────────────────────
    const risks = [];

    if (clk.current === 0 && imp.current > 0) {
      risks.push(
        'Zero clicks despite visible impressions — titles/descriptions may not be compelling'
      );
    }
    if (pos.direction === 'rising' || pos.weekOverWeek > WOW_THRESHOLDS.POS_RISK) {
      risks.push(
        `Position trending worse (${pos.direction}, +${(pos.weekOverWeek || 0).toFixed(1)}% WoW) \u2014 rankings slipping`
      );
    }
    if (imp.direction === 'falling' && (imp.weekOverWeek || 0) < -WOW_THRESHOLDS.IMP_SIGNIFICANT) {
      risks.push(`Impression volume dropping ${imp.weekOverWeek.toFixed(1)}% week-over-week`);
    }
    if (pos.stdDev > WOW_THRESHOLDS.RANKING_INSTABILITY) {
      risks.push('High position volatility \u2014 rankings are unstable across queries');
    }
    if (imp.current > IMPRESSION_THRESHOLDS.MED_FLOOR && ctr.max < CTR_THRESHOLDS.LOW) {
      risks.push('CTR has never exceeded 2% — possible search intent mismatch');
    }

    aiForecasts.risks = risks;

    // ── Opportunities ─────────────────────────────────────────────
    const opps = [];

    if (imp.direction === 'rising') {
      opps.push('Impressions are growing — good time to optimize titles for clicks');
    }
    if (
      pos.current < POSITION_THRESHOLDS.STRIKING_DISTANCE_HIGH &&
      pos.current > POSITION_THRESHOLDS.STRIKING_DISTANCE_LOW
    ) {
      opps.push(
        `Position ${pos.current.toFixed(1)} is within striking distance of page 1 top spots`
      );
    }
    if (pos.current <= POSITION_THRESHOLDS.TOP5) {
      opps.push(
        `Ranking in top 5 \u2014 focus on rich snippets and CTR to convert visibility to traffic`
      );
    }
    if (clk.current === 0 && imp.current > IMPRESSION_THRESHOLDS.MIN_FLOOR) {
      opps.push('Even a 1% CTR at current impressions would yield meaningful click volume');
    }
    if (imp.slope > 0 && pos.current < pos.mean) {
      opps.push('Both visibility and position are improving — momentum is on your side');
    }

    aiForecasts.opportunities = opps;
  }

  /**
   * Extract briefing components from AI-generated overallOutlook
   * Maximizes use of real AI insights rather than falling back to heuristics
   */
  _extractBriefingFromOutlook(aiForecasts) {
    const outlook = aiForecasts.overallOutlook || '';

    // Always parse and distribute AI outlook content for proper briefing structure
    // Even if AI provided some structure, ensure intelligent distribution across sections
    if (outlook) {
      const sentences = outlook.split(/[.!?]+/).filter((s) => s.trim().length > 0);

      if (sentences.length >= 3) {
        // Distribute across all three sections for comprehensive briefing
        aiForecasts.situation =
          sentences.slice(0, Math.min(2, sentences.length)).join('. ').trim() + '.';
        aiForecasts.changeSinceLast =
          sentences
            .slice(1, sentences.length - 1)
            .join('. ')
            .trim() + '.';
        aiForecasts.theOneThing = sentences[sentences.length - 1].trim() + '.';
      } else if (sentences.length === 2) {
        // Two sentences: situation and one thing
        aiForecasts.situation = sentences[0].trim() + '.';
        aiForecasts.changeSinceLast =
          'Performance trends indicate evolving opportunities in search visibility.';
        aiForecasts.theOneThing = sentences[1].trim() + '.';
      } else if (sentences.length === 1) {
        // Single sentence: use for situation and derive others
        aiForecasts.situation = sentences[0].trim() + '.';
        aiForecasts.changeSinceLast = 'Recent performance shows steady development in key metrics.';
        aiForecasts.theOneThing = 'Continue optimizing based on current performance insights.';
      }
      return; // Successfully parsed and distributed
    }

    // Fallback logic when no overallOutlook is available
    const risks = aiForecasts.risks || [];
    const opportunities = aiForecasts.opportunities || [];

    // ── Extract SITUATION from AI outlook ──────────────────────────
    if (!aiForecasts.situation) {
      // Split AI outlook into sentences for intelligent distribution
      const sentences = outlook.split(/[.!?]+/).filter((s) => s.trim().length > 0);

      if (sentences.length >= 3) {
        // Use first 1-2 sentences for situation (current state)
        aiForecasts.situation =
          sentences.slice(0, Math.min(2, sentences.length)).join('. ').trim() + '.';
      } else if (sentences.length === 2) {
        // Use first sentence for situation
        aiForecasts.situation = sentences[0].trim() + '.';
      } else if (outlook) {
        // Use entire outlook as situation if it's short
        aiForecasts.situation = outlook;
      } else {
        // Fallback to generic but still AI-informed situation
        aiForecasts.situation = `AI analysis shows ${outlook.toLowerCase().includes('improving') ? 'positive momentum' : outlook.toLowerCase().includes('declining') ? 'areas needing attention' : 'opportunities for optimization'} in your search visibility.`;
      }
    }

    // ── Extract THE ONE THING from AI insights ────────────────────
    if (!aiForecasts.theOneThing) {
      const sentences = outlook.split(/[.!?]+/).filter((s) => s.trim().length > 0);

      if (sentences.length >= 3) {
        // Use last sentence as the key action/recommendation
        aiForecasts.theOneThing = sentences[sentences.length - 1].trim() + '.';
      } else if (sentences.length === 2) {
        // Use second sentence as the one thing
        aiForecasts.theOneThing = sentences[1].trim() + '.';
      } else if (outlook) {
        // If only one sentence, use it as the one thing
        aiForecasts.theOneThing = outlook;
      } else if (risks.length > 0) {
        // Use the first risk as the thing to address
        aiForecasts.theOneThing = `Address this critical issue: ${risks[0]}`;
      } else if (opportunities.length > 0) {
        // Use the first opportunity as the thing to pursue
        aiForecasts.theOneThing = `Capitalize on this opportunity: ${opportunities[0]}`;
      } else {
        aiForecasts.theOneThing =
          'Prioritize one measurable action this week: improve snippets on your top-impression pages to lift click-through rate.';
      }
    }

    // ── Generate CHANGE SINCE LAST BRIEFING from AI data ────────
    if (!aiForecasts.changeSinceLast) {
      const sentences = outlook.split(/[.!?]+/).filter((s) => s.trim().length > 0);

      if (sentences.length >= 3) {
        // Use middle sentence(s) for change description
        const middleStart = Math.min(2, sentences.length - 1);
        const middleEnd = Math.max(middleStart + 1, sentences.length - 1);
        aiForecasts.changeSinceLast =
          sentences.slice(middleStart, middleEnd).join('. ').trim() + '.';
      } else {
        // Look for trend information in the AI outlook
        if (
          outlook.toLowerCase().includes('rising') ||
          outlook.toLowerCase().includes('increasing')
        ) {
          aiForecasts.changeSinceLast = 'Performance has been trending upward recently.';
        } else if (
          outlook.toLowerCase().includes('falling') ||
          outlook.toLowerCase().includes('declining')
        ) {
          aiForecasts.changeSinceLast =
            'Recent performance shows a declining trend that needs attention.';
        } else if (outlook.toLowerCase().includes('stable')) {
          aiForecasts.changeSinceLast = 'Performance has remained stable in recent periods.';
        } else {
          aiForecasts.changeSinceLast =
            'Recent changes indicate evolving opportunities in your search visibility.';
        }
      }
    }

    // ── Use AI-generated risks (limit to 2) ──────────────────────
    if (aiForecasts.risks && aiForecasts.risks.length > 2) {
      aiForecasts.risks = aiForecasts.risks.slice(0, 2);
    }

    // ── Generate task link based on AI insights ─────────────────
    if (!aiForecasts.taskLink) {
      if (
        aiForecasts.theOneThing.toLowerCase().includes('title') ||
        aiForecasts.theOneThing.toLowerCase().includes('meta')
      ) {
        aiForecasts.taskLink = {
          text: '→ Generate content rewrites',
          onclick: `switchView('ai'); document.querySelector('button[onclick*="generateContentRewrites"]')?.click();`,
        };
      } else if (
        aiForecasts.theOneThing.toLowerCase().includes('technical') ||
        aiForecasts.theOneThing.toLowerCase().includes('seo')
      ) {
        aiForecasts.taskLink = {
          text: '→ View technical issues',
          onclick: "switchView('action');",
        };
      } else {
        aiForecasts.taskLink = { text: '→ Start optimizing', onclick: "switchView('action');" };
      }
    }
  }

  /**
   * Get nested object value by path
   */
  getNestedValue(obj, path) {
    return path.split('.').reduce((current, key) => current?.[key], obj);
  }

  /**
   * Store prediction results to KV for historical tracking
   * Note: The orchestrator also stores to 'latest-predictions' KV key separately.
   * This method stores a timestamped snapshot for audit/history purposes.
   */
  async storePredictions(predictions, metadata = {}) {
    try {
      const id = `prediction-${Date.now()}`;
      const predictionRecord = {
        id,
        timestamp: new Date().toISOString(),
        type: 'predictive_analysis',
        data: predictions,
        metadata: {
          ...metadata,
          version: '2.0.0',
        },
      };

      await this.env.KV_ANALYTICS.put(id, JSON.stringify(predictionRecord), {
        expirationTtl: TTL.ACTIONS,
      });
      return id;
    } catch (error) {
      console.error('[PredictiveAnalytics] Failed to store predictions:', error);
      throw error;
    }
  }
}

/**
 * Create predictive analytics service instance
 */
export function createPredictiveAnalyticsService(env) {
  return new PredictiveAnalyticsService(env);
}
