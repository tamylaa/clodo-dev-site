/**
 * OAuth Admin Diagnostics — Health checks, monitoring, admin operations
 *
 * Provides:
 *   - OAuth configuration validation
 *   - Token health metrics
 *   - Error rate monitoring
 *   - Audit log analysis
 *   - Admin operations (force refresh, disconnect user, etc.)
 *
 * Access Control: Requires ADMIN_TOKEN header validation
 */

import { OAuthAuditLogger } from './audit-logger.mjs';
import { OAuthMultiAppManager } from './multi-app-manager.mjs';
import { TokenManager } from './token-manager.mjs';
import { jsonResponse } from '../utils/api-envelope.mjs';
import { TTL_MS } from '../config/ttl.mjs';
import { verifyAdminToken } from '../workers/middleware.mjs';

// ─── Helpers ────────────────────────────────────────────────────────────────

/** Convert a raw second count to a human-readable label like "1h 2m 3s". */
function _formatSeconds(secs) {
  if (secs <= 0) return '0s';
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  return [h ? `${h}h` : '', m ? `${m}m` : '', s ? `${s}s` : ''].filter(Boolean).join(' ');
}

// ─── OAuth Diagnostics ──────────────────────────────────────────────────────

export class OAuthDiagnostics {
  constructor(env, siteId) {
    this.env = env;
    this.siteId = siteId;
    this.kvStore = env.KV_ANALYTICS;
    this.auditLogger = new OAuthAuditLogger(env, siteId);
    this.multiAppManager = new OAuthMultiAppManager(env, siteId);
  }

  /**
   * Get overall OAuth health status.
   *
   * @returns {Promise<object>}
   */
  async getHealthStatus() {
    const now = Date.now();

    // Check configuration
    const configHealth = await this._checkConfiguration();

    // Check token status
    const tokenHealth = await this._checkTokenHealth();

    // Check error rate
    const errorMetrics = await this._getErrorMetrics();

    // Check audit logs
    const auditHealth = await this._checkAuditLogs();

    return {
      status: this._calculateOverallStatus(configHealth, tokenHealth, errorMetrics),
      timestamp: new Date().toISOString(),
      checks: {
        configuration: configHealth,
        tokens: tokenHealth,
        errors: errorMetrics,
        audit: auditHealth,
      },
      recommendations: this._generateRecommendations(configHealth, tokenHealth, errorMetrics),
    };
  }

  /**
   * Get detailed OAuth configuration.
   *
   * @returns {Promise<object>}
   */
  async getConfiguration() {
    return {
      oauth: {
        google: {
          gsc: {
            configured:
              Boolean(this.env.GOOGLE_CLIENT_ID) && Boolean(this.env.GOOGLE_CLIENT_SECRET),
            clientIdSet: Boolean(this.env.GOOGLE_CLIENT_ID),
            clientSecretSet: Boolean(this.env.GOOGLE_CLIENT_SECRET),
            scope: 'https://www.googleapis.com/auth/webmasters.readonly',
          },
          gmail: {
            configured: false,
            scope: 'https://www.googleapis.com/auth/gmail.readonly',
          },
          drive: {
            configured: false,
            scope: 'https://www.googleapis.com/auth/drive.readonly',
          },
        },
        microsoft: {
          configured: false,
          scope: 'https://graph.microsoft.com/.default',
        },
        encryption: {
          keyConfigured: Boolean(this.env.OAUTH_ENCRYPTION_KEY),
          keyLength: this.env.OAUTH_ENCRYPTION_KEY?.length || 0,
        },
      },
      deployment: {
        siteId: this.siteId,
        appUrl: this.env.APP_URL || 'https://api.workers.dev',
        deployMode: this.env.DEPLOY_MODE || 'dedicated',
      },
    };
  }

  /**
   * Get token statistics.
   *
   * @returns {Promise<object>}
   */
  async getTokenStats() {
    const providers = ['gsc', 'drive', 'gmail'];
    const stats = {};

    for (const provider of providers) {
      try {
        const manager = new TokenManager(this.env, this.siteId, provider);
        const status = await manager.getTokenStatus();
        stats[provider] = status;
      } catch (error) {
        stats[provider] = { connected: false, error: error.message };
      }
    }

    // Get multi-app stats if available
    try {
      const multiStats = await this.multiAppManager.getStats();
      stats.multiApp = multiStats;
    } catch {
      // Multi-app not configured
    }

    return stats;
  }

  /**
   * Get audit summary.
   *
   * @returns {Promise<object>}
   */
  async getAuditSummary() {
    return this.auditLogger.getSummary();
  }

  /**
   * Get recent errors.
   *
   * @param {number} limit
   * @returns {Promise<array>}
   */
  async getRecentErrors(limit = 20) {
    return this.auditLogger.getErrorSummary(limit);
  }

  /**
   * Force refresh a token (admin action).
   *
   * @param {string} provider
   * @returns {Promise<{refreshed: true, newExpiresAt: number}>}
   */
  async forceTokenRefresh(provider = 'gsc') {
    const manager = new TokenManager(this.env, this.siteId, provider);

    // Build OAuth config from env
    const clientId = this.env.GOOGLE_CLIENT_ID;
    const clientSecret = this.env.GOOGLE_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
      throw new Error('OAuth credentials not configured');
    }

    const result = await manager.forceRefresh({
      clientId,
      clientSecret,
    });

    await this.auditLogger.log({
      action: 'admin_force_refresh',
      provider,
      details: { newExpiresAt: result.newExpiresAt },
    });

    return result;
  }

  /**
   * Disconnect OAuth account (admin action).
   *
   * @param {string} provider
   * @returns {Promise<{disconnected: true}>}
   */
  async adminDisconnect(provider = 'gsc') {
    const manager = new TokenManager(this.env, this.siteId, provider);
    const result = await manager.revokeAndDelete();

    await this.auditLogger.log({
      action: 'admin_disconnect',
      provider,
      details: { reason: 'admin_operation' },
    });

    return { disconnected: true };
  }

  /**
   * Run full diagnostics and return health report.
   *
   * @returns {Promise<object>}
   */
  async runFullDiagnostics() {
    return {
      health: await this.getHealthStatus(),
      configuration: await this.getConfiguration(),
      tokens: await this.getTokenStats(),
      audit: await this.getAuditSummary(),
      recentErrors: await this.getRecentErrors(10),
      timestamp: new Date().toISOString(),
    };
  }

  // ── Private Helpers ────────────────────────────────────────────────

  async _checkConfiguration() {
    const googleConfigured =
      Boolean(this.env.GOOGLE_CLIENT_ID) && Boolean(this.env.GOOGLE_CLIENT_SECRET);
    const encryptionConfigured = Boolean(this.env.OAUTH_ENCRYPTION_KEY);

    return {
      status: googleConfigured && encryptionConfigured ? 'healthy' : 'warning',
      issues: [
        !this.env.GOOGLE_CLIENT_ID && 'Missing GOOGLE_CLIENT_ID',
        !this.env.GOOGLE_CLIENT_SECRET && 'Missing GOOGLE_CLIENT_SECRET',
        !this.env.OAUTH_ENCRYPTION_KEY && 'Missing OAUTH_ENCRYPTION_KEY',
      ].filter(Boolean),
    };
  }

  async _checkTokenHealth() {
    const providers = ['gsc'];
    const health = {};

    for (const provider of providers) {
      try {
        const manager = new TokenManager(this.env, this.siteId, provider);
        const status = await manager.getTokenStatus();

        if (!status.connected) {
          health[provider] = { status: 'not_connected' };
        } else {
          const now = Date.now();
          const timeToExpiry = status.expiresAt - now;
          const refreshNeeded = timeToExpiry < TTL_MS.ONE_HOUR; // Less than 1 hour

          const expiresInSeconds = Math.floor(timeToExpiry / 1000);
          const expiresInHuman = _formatSeconds(expiresInSeconds);
          health[provider] = {
            status: refreshNeeded ? 'warning' : 'healthy',
            connected: true,
            expiresIn: expiresInSeconds,
            expiresInHuman,
            refreshNeeded,
          };
        }
      } catch (error) {
        health[provider] = { status: 'error', error: error.message };
      }
    }

    return health;
  }

  async _getErrorMetrics() {
    const summary = await this.auditLogger.getSummary();
    const errorRateNum =
      summary.totalEvents > 0
        ? (summary.failedEvents / summary.totalEvents) * 100
        : 0;
    const errorRateDisplay =
      summary.totalEvents > 0 ? errorRateNum.toFixed(2) + '%' : 'N/A';

    return {
      successRate: summary.successRate,
      errorRate: errorRateDisplay,
      errorRateNum,
      totalEvents: summary.totalEvents,
      failedEvents: summary.failedEvents,
      status: errorRateNum > 10 ? 'warning' : 'healthy',
    };
  }

  async _checkAuditLogs() {
    const summary = await this.auditLogger.getSummary();
    const errors = await this.auditLogger.getErrorSummary(5);

    return {
      lastUpdated: summary.lastUpdated,
      recentErrors: errors.length,
      status: errors.length > 0 ? 'warning' : 'healthy',
    };
  }

  _calculateOverallStatus(config, tokens, errors) {
    if (
      config.status === 'warning' ||
      errors.status === 'warning' ||
      tokens.gsc?.status === 'error'
    ) {
      return 'warning';
    }
    if ((errors.errorRateNum ?? 0) > 10 || config.issues.length > 0) {
      return 'degraded';
    }
    return 'healthy';
  }

  _generateRecommendations(config, tokens, errors) {
    const recs = [];

    if (config.issues.length > 0) {
      recs.push({
        severity: 'high',
        message: 'OAuth configuration incomplete',
        action: `Set missing secrets: ${config.issues.join(', ')}`,
      });
    }

    if (tokens.gsc?.refreshNeeded) {
      recs.push({
        severity: 'medium',
        message: 'GSC token expiring soon',
        action: 'Run force refresh or have user reconnect',
      });
    }

    if ((errors.errorRateNum ?? 0) > 5) {
      recs.push({
        severity: 'medium',
        message: 'High OAuth error rate detected',
        action: 'Review recent errors and check Google service status',
      });
    }

    return recs;
  }
}

/**
 * Create admin diagnostics endpoint handler.
 *
 * Usage in worker:
 *   GET /admin/oauth/diagnostics → Full health check
 *   GET /admin/oauth/config → Configuration details
 *   POST /admin/oauth/refresh → Force token refresh
 */
export async function handleOAuthDiagnosticsRequest(request, env, tenant) {
  // Verify admin access (timing-safe + rollover-aware)
  const authHeader = request.headers.get('Authorization');
  if (!verifyAdminToken(authHeader, env)) {
    return jsonResponse({ error: 'Unauthorized' }, { status: 401 });
  }

  const url = new URL(request.url);
  const path = url.pathname;
  const diagnostics = new OAuthDiagnostics(env, tenant.siteId);

  try {
    if (path === '/admin/oauth/diagnostics') {
      const report = await diagnostics.runFullDiagnostics();
      return jsonResponse(report);
    }

    if (path === '/admin/oauth/config') {
      const config = await diagnostics.getConfiguration();
      return jsonResponse(config);
    }

    if (path === '/admin/oauth/tokens') {
      const stats = await diagnostics.getTokenStats();
      return jsonResponse(stats);
    }

    if (path === '/admin/oauth/audit') {
      const audit = await diagnostics.getAuditSummary();
      return jsonResponse(audit);
    }

    if (path === '/admin/oauth/errors' && request.method === 'GET') {
      const limit = parseInt(url.searchParams.get('limit')) || 20;
      const errors = await diagnostics.getRecentErrors(limit);
      return jsonResponse({ errors });
    }

    if (path === '/admin/oauth/refresh' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const provider = body.provider || 'gsc';
      const result = await diagnostics.forceTokenRefresh(provider);
      return jsonResponse({ success: true, ...result });
    }

    if (path === '/admin/oauth/disconnect' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const provider = body.provider || 'gsc';
      const result = await diagnostics.adminDisconnect(provider);
      return jsonResponse({ success: true, ...result });
    }

    return jsonResponse({ error: 'Not found' }, { status: 404 });
  } catch (error) {
    console.error('[OAuth Admin] Error:', error.message);
    return jsonResponse({ error: error.message }, { status: 500 });
  }
}

// jsonResponse imported from ../utils/api-envelope.mjs

export default OAuthDiagnostics;
