/**
 * Data Service for historical analytics data
 * Uses R2 object storage for optimal time-series analytics
 * 
 * Supports optional siteId prefix for multi-tenant storage:
 *   - Without siteId: keys are flat (e.g. 'gsc/daily/2026-02-15.json')  — backward compatible
 *   - With siteId: keys are prefixed (e.g. 'clodo-dev/gsc/daily/2026-02-15.json') — multi-tenant safe
 */

export class DataService {
  /**
   * @param {Object} env - Worker environment (must have R2_ANALYTICS)
   * @param {Object} [options]
   * @param {string} [options.siteId] - Site identifier for key prefixing. If omitted, uses flat keys.
   */
  constructor(env, options = {}) {
    this.env = env;
    this.r2Bucket = env.R2_ANALYTICS;
    this.siteId = options.siteId || '';
  }

  /**
   * Build a storage key, optionally prefixed with siteId.
   * @param {string} key - The base key (e.g. 'gsc/daily/')
   * @returns {string} Prefixed key if siteId is set
   */
  _key(key) {
    if (!this.siteId) {return key;}
    return `${this.siteId}/${key}`;
  }

  /**
   * Get historical GSC data for trend analysis
   */
  async getHistoricalGSCData(days = 30) {
    if (!this.r2Bucket) {
      console.warn('[DataService] No R2 bucket available, returning empty data');
      return [];
    }

    try {
      const historicalData = [];
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      // Get list of daily metric files
      const listResult = await this.r2Bucket.list({
        prefix: this._key('gsc/daily/'),
        limit: days
      });

      // Fetch and parse each daily metrics file
      for (const object of listResult.objects || []) {
        try {
          const objectData = await this.r2Bucket.get(object.key);
          if (objectData) {
            const metrics = await objectData.json();
            // Only include data from our date range
            if (new Date(metrics.date) >= startDate) {
              historicalData.push(metrics);
            }
          }
        } catch (error) {
          console.warn(`[DataService] Failed to parse ${object.key}:`, error);
        }
      }

      // Sort by date
      return historicalData.sort((a, b) => new Date(a.date) - new Date(b.date));
    } catch (error) {
      console.error('[DataService] Failed to fetch GSC historical data:', error);
      return [];
    }
  }

  /**
   * Get top queries over time period
   */
  async getTopQueriesOverTime(days = 30, limit = 20) {
    if (!this.r2Bucket) {return [];}

    try {
      const queryCounts = new Map();
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      // Get recent query files
      const listResult = await this.r2Bucket.list({
        prefix: this._key('gsc/queries/'),
        limit: Math.min(days, 30) // Limit to avoid too many requests
      });

      // Aggregate query performance across days
      for (const object of listResult.objects || []) {
        try {
          const objectData = await this.r2Bucket.get(object.key);
          if (objectData) {
            const queryData = await objectData.json();
            if (new Date(queryData.date) >= startDate) {
              for (const query of queryData.queries || []) {
                const key = query.query;
                const existing = queryCounts.get(key) || {
                  query: key,
                  total_clicks: 0,
                  total_impressions: 0,
                  positions: [],
                  days_present: 0
                };

                existing.total_clicks += query.clicks || 0;
                existing.total_impressions += query.impressions || 0;
                existing.positions.push(query.position || 0);
                existing.days_present += 1;

                queryCounts.set(key, existing);
              }
            }
          }
        } catch (error) {
          console.warn(`[DataService] Failed to parse queries ${object.key}:`, error);
        }
      }

      // Convert to array and calculate averages
      const results = Array.from(queryCounts.values())
        .map(item => ({
          ...item,
          avg_position: item.positions.reduce((a, b) => a + b, 0) / item.positions.length
        }))
        .sort((a, b) => b.total_impressions - a.total_impressions)
        .slice(0, limit);

      return results;
    } catch (error) {
      console.error('[DataService] Failed to fetch top queries:', error);
      return [];
    }
  }

  /**
   * Get daily metrics for dashboard (most recent data)
   */
  async getDailyMetrics(days = 7) {
    if (!this.r2Bucket) {return [];}

    try {
      const metrics = [];
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      // Get daily metric files
      const listResult = await this.r2Bucket.list({
        prefix: this._key('gsc/daily/'),
        limit: days
      });

      for (const object of listResult.objects || []) {
        try {
          const objectData = await this.r2Bucket.get(object.key);
          if (objectData) {
            const dayMetrics = await objectData.json();
            if (new Date(dayMetrics.date) >= startDate) {
              metrics.push({
                date: dayMetrics.date,
                clicks: dayMetrics.totalClicks,
                impressions: dayMetrics.totalImpressions,
                ctr: dayMetrics.avgCTR,
                position: dayMetrics.avgPosition,
                queries_count: dayMetrics.queryCount
              });
            }
          }
        } catch (error) {
          console.warn(`[DataService] Failed to parse daily metrics ${object.key}:`, error);
        }
      }

      return metrics.sort((a, b) => new Date(b.date) - new Date(a.date));
    } catch (error) {
      console.error('[DataService] Failed to fetch daily metrics:', error);
      return [];
    }
  }

  /**
   * Check if we have sufficient historical data
   */
  async hasSufficientData(minDays = 7) {
    if (!this.r2Bucket) {return false;}

    try {
      const listResult = await this.r2Bucket.list({
        prefix: this._key('gsc/daily/'),
        limit: 30
      });

      const recentObjects = (listResult.objects || [])
        .filter(obj => {
          const dateStr = obj.key.split('/').pop().replace('.json', '');
          const objDate = new Date(dateStr);
          const weekAgo = new Date();
          weekAgo.setDate(weekAgo.getDate() - 7);
          return objDate >= weekAgo;
        });

      return recentObjects.length >= minDays;
    } catch (error) {
      console.error('[DataService] Failed to check data sufficiency:', error);
      return false;
    }
  }

  /**
   * Get latest available data date
   */
  async getLatestDataDate() {
    if (!this.r2Bucket) {return null;}

    try {
      const listResult = await this.r2Bucket.list({
        prefix: this._key('gsc/daily/'),
        limit: 1
      });

      if (listResult.objects && listResult.objects.length > 0) {
        const latestKey = listResult.objects[0].key;
        const dateStr = latestKey.split('/').pop().replace('.json', '');
        return dateStr;
      }

      return null;
    } catch (error) {
      console.error('[DataService] Failed to get latest data date:', error);
      return null;
    }
  }
}