/**
 * Predictive Analytics Service
 * Uses Clodo Framework's GenericDataService for advanced data operations
 * Provides trend analysis and forecasting capabilities
 */

import { createDataService, schemaManager } from '@tamyla/clodo-framework';

// Register analytics data model
const analyticsDataModel = {
  name: 'analytics_data',
  schema: {
    id: { type: 'string', required: true },
    timestamp: { type: 'date', required: true },
    period: {
      type: 'object',
      properties: {
        start: { type: 'date' },
        end: { type: 'date' }
      }
    },
    summary: {
      type: 'object',
      properties: {
        totalImpressions: { type: 'number' },
        totalClicks: { type: 'number' },
        avgPosition: { type: 'number' },
        avgCTR: { type: 'number' },
        trafficTrend: { type: 'string' }
      }
    },
    gsc: { type: 'object' },
    bing: { type: 'object' },
    cloudflare: { type: 'object' },
    metadata: { type: 'object' }
  },
  indexes: [
    { fields: ['timestamp'], unique: false },
    { fields: ['period.start'], unique: false }
  ]
};

// Register the model
schemaManager.registerModel(analyticsDataModel);

// Create data service instance
const analyticsDataService = createDataService({
  modelName: 'analytics_data',
  kvNamespace: 'KV_ANALYTICS'
});

/**
 * Predictive Analytics Engine
 */
export class PredictiveAnalyticsService {
  constructor(env) {
    this.env = env;
    this.dataService = analyticsDataService;
  }

  /**
   * Analyze historical trends and generate predictions
   */
  async analyzeTrends(options = {}) {
    const {
      days = 30,
      forecastDays = 7,
      confidence = 0.85
    } = options;

    try {
      // Get historical data
      const historicalData = await this.getHistoricalData(days);

      if (historicalData.length < 7) {
        return {
          error: 'Insufficient historical data for trend analysis',
          required: 7,
          available: historicalData.length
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
          const timeSeries = historicalData.map(d => ({
            date: d.timestamp || d.period?.end,
            impressions: d.summary?.totalImpressions || 0,
            clicks: d.summary?.totalClicks || 0,
            ctr: d.summary?.avgCTR || 0,
            position: d.summary?.avgPosition || 0
          })).filter(d => d.date);

          if (timeSeries.length >= 7) {
            aiForecasts = await aiEngine.generateForecast(timeSeries, {
              forecastDays,
              siteUrl: this.env.SITE_URL || 'unknown',
              confidence
            });

            if (aiForecasts) {
              console.log(`[PredictiveAnalytics] ✓ AI Engine smart forecast received (${forecastDays} days)`);
            }
          }
        }
      } catch (aiErr) {
        console.warn('[PredictiveAnalytics] AI Engine forecast unavailable, using local predictions:', aiErr.message);
      }

      // Identify opportunities
      const opportunities = this.identifyOpportunities(trends, predictions);

      return {
        trends,
        predictions,
        aiForecasts,
        opportunities,
        confidence,
        aiEnhanced: !!aiForecasts,
        analysisPeriod: {
          days,
          dataPoints: historicalData.length
        }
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
          batch.map(async date => {
            try {
              const obj = await r2.get(`gsc/daily/${date}.json`);
              if (!obj) return null;
              const data = await obj.json();
              return { date, ...data };
            } catch { return null; }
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
        .map(r => ({
          timestamp: r.date,
          period: { start: r.date, end: r.date },
          summary: {
            totalImpressions: r.impressions ?? r.totalImpressions ?? 0,
            totalClicks: r.clicks ?? r.totalClicks ?? 0,
            avgCTR: r.ctr ?? r.avgCTR ?? 0,
            avgPosition: r.position ?? r.avgPosition ?? 0
          }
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
      if (!kv) return [];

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
                  avgPosition: day.position ?? 0
                }
              });
            }
          } else {
            records.push({
              timestamp: data.timestamp || data.extractedAt || new Date().toISOString(),
              summary: {
                totalImpressions: data.summary?.totalImpressions || gsc.totalImpressions || 0,
                totalClicks: data.summary?.totalClicks || gsc.totalClicks || 0,
                avgCTR: data.summary?.avgCTR || gsc.avgCTR || 0,
                avgPosition: data.summary?.avgPosition || gsc.avgPosition || 0
              }
            });
          }
        }
      }

      // Deduplicate by date
      const seen = new Set();
      return records
        .filter(r => {
          const key = r.timestamp?.split('T')[0] || '';
          if (seen.has(key)) return false;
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
      traffic: this.calculateTrafficTrend(historicalData)
    };

    // Calculate trend strength and direction
    Object.keys(trends).forEach(metric => {
      const trend = trends[metric];
      trend.strength = Math.abs(trend.slope) > 0.1 ? 'strong' : Math.abs(trend.slope) > 0.05 ? 'moderate' : 'weak';
      trend.direction = trend.slope > 0.01 ? 'increasing' : trend.slope < -0.01 ? 'decreasing' : 'stable';
    });

    return trends;
  }

  /**
   * Calculate trend for a specific metric
   */
  calculateMetricTrend(data, path) {
    const values = data.map(item => this.getNestedValue(item, path)).filter(v => v != null);

    if (values.length < 2) {
      return { slope: 0, r2: 0, values: values.length };
    }

    // Simple linear regression
    const n = values.length;
    const sumX = (n * (n - 1)) / 2;
    const sumY = values.reduce((sum, val) => sum + val, 0);
    const sumXY = values.reduce((sum, val, i) => sum + (val * i), 0);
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
    const r2 = ssTot === 0 ? 0 : 1 - (ssRes / ssTot);

    return {
      slope: slope || 0,
      r2: Math.max(0, Math.min(1, r2)),
      values: n,
      latest: values[values.length - 1],
      average: sumY / n
    };
  }

  /**
   * Calculate traffic trend from Cloudflare data
   */
  calculateTrafficTrend(data) {
    const trafficValues = data
      .map(item => item.cloudflare?.traffic?.pageViews)
      .filter(v => v != null);

    return this.calculateMetricTrend(data.map((item, i) => ({
      summary: { totalTraffic: trafficValues[i] || 0 }
    })), 'summary.totalTraffic');
  }

  /**
   * Generate predictions based on trends
   */
  generatePredictions(trends, forecastDays, confidence) {
    const predictions = {};

    Object.keys(trends).forEach(metric => {
      const trend = trends[metric];
      const predictions_ = [];

      for (let day = 1; day <= forecastDays; day++) {
        const predictedValue = trend.latest + (trend.slope * day);
        const uncertainty = Math.abs(trend.slope) * day * (1 - trend.r2);

        predictions_.push({
          day,
          value: Math.max(0, predictedValue),
          range: {
            min: Math.max(0, predictedValue - uncertainty),
            max: predictedValue + uncertainty
          },
          confidence: trend.r2 * confidence
        });
      }

      predictions[metric] = {
        forecast: predictions_,
        confidence: trend.r2 * confidence,
        trendStrength: trend.strength
      };
    });

    return predictions;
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
          'Optimize for declining keywords'
        ],
        confidence: predictions.traffic?.confidence || 0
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
          'Enhance page speed and mobile experience'
        ],
        confidence: predictions.position?.confidence || 0
      });
    }

    // CTR improvement opportunity
    if (trends.ctr?.direction === 'stable' && trends.ctr?.latest < 0.03) {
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
          'Include numbers and brackets for attention'
        ],
        confidence: predictions.ctr?.confidence || 0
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
          'Plan promotional campaigns'
        ],
        confidence: predictions.traffic?.confidence || 0
      });
    }

    return opportunities.sort((a, b) => {
      const priorityOrder = { critical: 3, high: 2, medium: 1, low: 0 };
      return priorityOrder[b.priority] - priorityOrder[a.priority];
    });
  }

  /**
   * Get nested object value by path
   */
  getNestedValue(obj, path) {
    return path.split('.').reduce((current, key) => current?.[key], obj);
  }

  /**
   * Store prediction results using framework data service
   */
  async storePredictions(predictions, metadata = {}) {
    try {
      const predictionRecord = {
        id: `prediction-${Date.now()}`,
        timestamp: new Date().toISOString(),
        type: 'predictive_analysis',
        data: predictions,
        metadata: {
          ...metadata,
          framework: 'clodo',
          version: '2.0.0'
        }
      };

      await this.dataService.create(predictionRecord);
      return predictionRecord.id;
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