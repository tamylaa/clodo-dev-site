/**
 * OAuth Multi-App Manager — Support multiple OAuth apps per provider
 * 
 * Enables:
 *   - Test vs Production Google apps
 *   - Regional app switching
 *   - App rotation for rate limiting
 *   - App-specific token storage
 * 
 * Storage Structure:
 *   {siteId}:oauth:apps:{app-id}:tokens
 *   {siteId}:oauth:apps:{app-id}:metadata
 *   {siteId}:oauth:current-app:{provider}  → Currently active app ID
 */

import { TokenManager } from './token-manager.mjs';
import { TTL } from '../config/ttl.mjs';

// ─── Multi-App Manager ──────────────────────────────────────────────────────

export class OAuthMultiAppManager {
  constructor(env, siteId) {
    this.env = env;
    this.siteId = siteId;
    this.kvStore = env.KV_ANALYTICS;
  }

  /**
   * Register an OAuth app configuration.
   * 
   * @param {Object} app
   * @param {string} app.id               - Unique app identifier (e.g., 'gsc-prod', 'gsc-test')
   * @param {string} app.provider         - Provider name (e.g., 'gsc', 'drive')
   * @param {string} app.displayName      - Human-readable name
   * @param {string} app.clientIdSecret   - Wrangler secret name for client ID
   * @param {string} app.clientSecretSecret - Wrangler secret name for client secret
   * @param {string[]} app.scopes         - OAuth scopes
   * @param {boolean} [app.isDefault]     - Set as default app
   * @param {Object} [app.metadata]       - Custom metadata
   * 
   * @returns {Promise<{registered: true, appId: string}>}
   */
  async registerApp(app) {
    const {
      id,
      provider,
      displayName,
      clientIdSecret,
      clientSecretSecret,
      scopes,
      isDefault = false,
      metadata = {}
    } = app;

    if (!id || !provider) {
      throw new Error('[MultiAppManager] Missing app ID or provider');
    }

    // Store app configuration
    const appConfig = {
      id,
      provider,
      displayName,
      clientIdSecret,
      clientSecretSecret,
      scopes,
      registeredAt: new Date().toISOString(),
      metadata,
      enabled: true,
      stats: {
        tokensIssued: 0,
        tokensRefreshed: 0,
        tokenErrors: 0,
        lastUsedAt: null
      }
    };

    const key = `${this.siteId}:oauth:apps:${id}`;
    await this.kvStore.put(key, JSON.stringify(appConfig), { expirationTtl: TTL.OAUTH_TOKEN });

    // Set as default if specified
    if (isDefault) {
      await this._setDefaultApp(provider, id);
    }

    console.log(`[MultiAppManager] Registered app '${id}' for ${provider}`);

    return { registered: true, appId: id };
  }

  /**
   * Get app configuration.
   * 
   * @param {string} appId - App identifier
   * @returns {Promise<Object>}
   */
  async getApp(appId) {
    const key = `${this.siteId}:oauth:apps:${appId}`;
    const data = await this.kvStore.get(key, 'json');
    
    if (!data) {
      throw new Error(`[MultiAppManager] App not found: ${appId}`);
    }

    return data;
  }

  /**
   * Get the active (default) app for a provider.
   * 
   * @param {string} provider - Provider name (e.g., 'gsc')
   * @returns {Promise<Object>}
   */
  async getDefaultApp(provider) {
    const key = `${this.siteId}:oauth:current-app:${provider}`;
    const appId = await this.kvStore.get(key);

    if (!appId) {
      throw new Error(`[MultiAppManager] No default app for provider: ${provider}`);
    }

    return this.getApp(appId);
  }

  /**
   * Set the active (default) app for a provider.
   * 
   * @param {string} provider - Provider name
   * @param {string} appId    - App ID to make default
   */
  async setDefaultApp(provider, appId) {
    // Verify app exists
    await this.getApp(appId);
    
    return this._setDefaultApp(provider, appId);
  }

  /**
   * List all registered apps for a provider.
   * 
   * @param {string} provider
   * @returns {Promise<Object[]>}
   */
  async listApps(provider) {
    const prefix = `${this.siteId}:oauth:apps:`;
    const { keys } = await this.kvStore.list({ prefix });

    const apps = [];
    for (const { name } of keys) {
      const app = await this.kvStore.get(name, 'json');
      if (app && app.provider === provider) {
        apps.push(app);
      }
    }

    return apps;
  }

  /**
   * Get token manager for a specific app.
   * 
   * @param {string} appId - App ID
   * @returns {TokenManager}
   */
  getTokenManager(appId) {
    return new TokenManager(this.env, `${this.siteId}@${appId}`, 'app-scoped');
  }

  /**
   * Record app usage statistic.
   * 
   * @param {string} appId - App ID used
   * @param {string} action - 'token_issued', 'token_refreshed', 'token_error'
   */
  async recordUsage(appId, action) {
    try {
      const app = await this.getApp(appId);
      
      if (action === 'token_issued') {
        app.stats.tokensIssued++;
      } else if (action === 'token_refreshed') {
        app.stats.tokensRefresheed++;
      } else if (action === 'token_error') {
        app.stats.tokenErrors++;
      }

      app.stats.lastUsedAt = new Date().toISOString();

      const key = `${this.siteId}:oauth:apps:${appId}`;
      await this.kvStore.put(key, JSON.stringify(app), { expirationTtl: TTL.OAUTH_TOKEN });
    } catch (error) {
      console.warn('[MultiAppManager] Failed to record usage:', error.message);
    }
  }

  /**
   * Get statistics for all apps.
   */
  async getStats() {
    const prefix = `${this.siteId}:oauth:apps:`;
    const { keys } = await this.kvStore.list({ prefix });

    const stats = {
      totalApps: 0,
      enabledApps: 0,
      totalTokensIssued: 0,
      totalTokenErrors: 0,
      apps: {}
    };

    for (const { name } of keys) {
      const app = await this.kvStore.get(name, 'json');
      if (app) {
        stats.totalApps++;
        if (app.enabled) {stats.enabledApps++;}
        stats.totalTokensIssued += app.stats.tokensIssued;
        stats.totalTokenErrors += app.stats.tokenErrors;
        stats.apps[app.id] = app.stats;
      }
    }

    return stats;
  }

  // ── Private Helpers ────────────────────────────────────────────────

  async _setDefaultApp(provider, appId) {
    const key = `${this.siteId}:oauth:current-app:${provider}`;
    await this.kvStore.put(key, appId, { expirationTtl: TTL.OAUTH_TOKEN });
    console.log(`[MultiAppManager] Set default app for ${provider}: ${appId}`);
  }
}

export default OAuthMultiAppManager;
