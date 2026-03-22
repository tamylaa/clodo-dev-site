/**
 * OAuth Audit Logger — Track all OAuth operations for compliance & debugging
 * 
 * Logs:
 *   - OAuth flow initiation
 *   - Authorization code exchange
 *   - Token refresh
 *   - Token revocation
 *   - Connection status checks
 *   - Errors and failures
 *   - Full user journey
 * 
 * Storage:
 *   {siteId}:oauth:audit:2026-02-21  (daily log files)
 *   {siteId}:oauth:audit-summary     (aggregated stats)
 */

// ─── Audit Logger ──────────────────────────────────────────────────────────
import { TTL } from '../config/ttl.mjs';
export class OAuthAuditLogger {
  constructor(env, siteId) {
    this.env = env;
    this.siteId = siteId;
    this.kvStore = env.KV_ANALYTICS;
  }

  /**
   * Log an OAuth event.
   * 
   * @param {Object} event
   * @param {string} event.action          - 'initiate', 'exchange', 'refresh', 'revoke', 'check', 'error'
   * @param {string} event.provider        - OAuth provider ('gsc', 'drive', etc.)
   * @param {Object} [event.details]       - Additional context
   * @param {string} [event.userId]        - User email/identifier
   * @param {string} [event.appId]         - OAuth app ID
   * @param {number} [event.statusCode]    - HTTP status code
   * @param {string} [event.errorMessage]  - Error message if failed
   * @param {Object} [event.metadata]      - Custom metadata
   */
  async log(event) {
    const {
      action,
      provider = 'unknown',
      details = {},
      userId = 'unknown',
      appId,
      statusCode,
      errorMessage,
      metadata = {}
    } = event;

    const now = new Date();
    const dateKey = now.toISOString().split('T')[0]; // YYYY-MM-DD
    const timestamp = now.toISOString();

    // Build log entry
    const logEntry = {
      timestamp,
      action,
      provider,
      userId,
      appId,
      statusCode,
      errorMessage,
      success: !errorMessage,
      details,
      metadata
    };

    // Daily log file
    const dailyKey = `${this.siteId}:oauth:audit:${dateKey}`;
    const dailyLog = await this._getOrCreateDailyLog(dailyKey);
    dailyLog.push(logEntry);
    
    // Keep last 100 logs per day
    if (dailyLog.length > 100) {
      dailyLog.shift();
    }

    await this.kvStore.put(
      dailyKey,
      JSON.stringify(dailyLog),
      { expirationTtl: TTL.REMEMBER_ME } // 90-day retention
    );

    // Update aggregated stats
    await this._updateSummary(action, provider, Boolean(errorMessage));

    // Console log with appropriate level
    const severity = action === 'error' ? 'ERROR' :
                    errorMessage ? 'WARN' : 'INFO';
    console.log(
      `[OAuth:${severity}] ${action}/${provider} user:${userId} ${errorMessage ? 'FAILED: ' + errorMessage : 'OK'}`
    );
  }

  /**
   * Get audit logs for a date range.
   * 
   * @param {Object} options
   * @param {string} [options.startDate]   - YYYY-MM-DD (default: today)
   * @param {string} [options.endDate]     - YYYY-MM-DD (default: today)
   * @param {string} [options.action]      - Filter by action
   * @param {string} [options.provider]    - Filter by provider
   * @param {boolean} [options.errorsOnly] - Only failed operations
   * 
   * @returns {Promise<Object[]>}
   */
  async getLogs(options = {}) {
    const startDate = new Date(options.startDate || new Date());
    const endDate = new Date(options.endDate || new Date());
    endDate.setDate(endDate.getDate() + 1); // Include full end day

    const logs = [];

    // Iterate through each day
    for (let d = new Date(startDate); d < endDate; d.setDate(d.getDate() + 1)) {
      const dateStr = d.toISOString().split('T')[0];
      const dailyKey = `${this.siteId}:oauth:audit:${dateStr}`;
      const dailyLog = await this.kvStore.get(dailyKey, 'json') || [];

      for (const log of dailyLog) {
        // Apply filters
        if (options.action && log.action !== options.action) {continue;}
        if (options.provider && log.provider !== options.provider) {continue;}
        if (options.errorsOnly && log.success) {continue;}

        logs.push(log);
      }
    }

    return logs.reverse(); // Newest first
  }

  /**
   * Get audit summary statistics.
   * 
   * @returns {Promise<{...}>}
   */
  async getSummary() {
    const key = `${this.siteId}:oauth:audit-summary`;
    const data = await this.kvStore.get(key, 'json');
    return data || this._getEmptySummary();
  }

  /**
   * Get user OAuth activity (for a specific user).
   * 
   * @param {string} userId - User email
   * @param {number} [daysBefore=30] - How many days to look back
   * 
   * @returns {Promise<Object[]>}
   */
  async getUserActivity(userId, daysBefore = 30) {
    const endDate = new Date();
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - daysBefore);

    const logs = await this.getLogs({
      startDate: startDate.toISOString().split('T')[0],
      endDate: endDate.toISOString().split('T')[0]
    });

    return logs.filter(log => log.userId === userId || log.userId === 'unknown');
  }

  /**
   * Get error summary (recent failures).
   * 
   * @param {number} [limit=50]
   * @returns {Promise<Object[]>}
   */
  async getErrorSummary(limit = 50) {
    const endDate = new Date();
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - 7); // Last 7 days

    const logs = await this.getLogs({
      startDate: startDate.toISOString().split('T')[0],
      endDate: endDate.toISOString().split('T')[0],
      errorsOnly: true
    });

    return logs.slice(0, limit);
  }

  // ── Private Helpers ────────────────────────────────────────────────

  async _getOrCreateDailyLog(dailyKey) {
    const existing = await this.kvStore.get(dailyKey, 'json');
    return existing || [];
  }

  async _updateSummary(action, provider, isError) {
    const key = `${this.siteId}:oauth:audit-summary`;
    const summary = await this.getSummary();

    // Update counts
    summary.totalEvents = (summary.totalEvents || 0) + 1;
    summary.successfulEvents = (summary.successfulEvents || 0) + (isError ? 0 : 1);
    summary.failedEvents = (summary.failedEvents || 0) + (isError ? 1 : 0);

    // Update by action
    summary.byAction = summary.byAction || {};
    summary.byAction[action] = (summary.byAction[action] || 0) + 1;

    // Update by provider
    summary.byProvider = summary.byProvider || {};
    summary.byProvider[provider] = (summary.byProvider[provider] || 0) + 1;

    // Update success rate
    summary.successRate = 
      summary.totalEvents > 0 
        ? (summary.successfulEvents / summary.totalEvents * 100).toFixed(2) + '%'
        : 'N/A';

    summary.lastUpdated = new Date().toISOString();

    await this.kvStore.put(
      key,
      JSON.stringify(summary),
      { expirationTtl: TTL.REMEMBER_ME }
    );
  }

  _getEmptySummary() {
    return {
      totalEvents: 0,
      successfulEvents: 0,
      failedEvents: 0,
      successRate: 'N/A',
      byAction: {},
      byProvider: {},
      lastUpdated: new Date().toISOString()
    };
  }
}

export default OAuthAuditLogger;
