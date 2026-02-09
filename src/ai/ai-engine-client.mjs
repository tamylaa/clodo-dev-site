/**
 * AI Engine Client
 * 
 * Pluggable client that visibility-analytics uses to call the ai-engine worker.
 * Supports both:
 *   1. Cloudflare Service Binding (zero-latency, no internet hop) — preferred
 *   2. HTTP fetch fallback (when deployed as separate worker)
 * 
 * Usage:
 *   const client = new AIEngineClient(env);
 *   if (client.isAvailable()) {
 *     const result = await client.classifyIntent(['best crm software', 'salesforce login']);
 *   }
 */

import { createLogger } from '@tamyla/clodo-framework';

const logger = createLogger('ai-client');

export class AIEngineClient {
  constructor(env) {
    this.env = env;
    // Service binding (preferred) — set in wrangler.toml as [[services]]
    this.serviceBinding = env.AI_ENGINE;
    // HTTP fallback URL
    this.baseUrl = env.AI_ENGINE_URL || null;
    // Auth token
    this.token = env.AI_ENGINE_TOKEN || '';
  }

  /**
   * Check if the AI Engine is available (either via binding or URL).
   */
  isAvailable() {
    return !!(this.serviceBinding || this.baseUrl);
  }

  /**
   * Discover available capabilities from the engine.
   */
  async getCapabilities() {
    return this._call('GET', '/ai/capabilities');
  }

  /**
   * Get usage statistics.
   */
  async getUsage() {
    return this._call('GET', '/ai/usage');
  }

  // ── Capability shortcuts ────────────────────────────────────────────

  /**
   * 1. AI Intent Classification
   * @param {string[]} keywords
   * @param {Object} [context] - { siteUrl, industry }
   */
  async classifyIntent(keywords, context = {}) {
    return this._call('POST', '/ai/intent-classify', { keywords, context });
  }

  /**
   * 2. Anomaly Diagnosis
   * @param {Object[]} anomalies
   * @param {Object} currentData - summary metrics
   */
  async diagnoseAnomalies(anomalies, currentData = {}) {
    return this._call('POST', '/ai/anomaly-diagnose', { anomalies, currentData });
  }

  /**
   * 3. Semantic Keyword Clustering
   * @param {Object[]} keywords - [{ query, clicks, impressions, ctr, position }]
   * @param {number} [minSimilarity=0.7]
   */
  async clusterKeywords(keywords, minSimilarity = 0.7) {
    return this._call('POST', '/ai/embedding-cluster', { keywords, minSimilarity });
  }

  /**
   * 4. Conversational AI Chat
   * @param {string} message
   * @param {Object} analyticsContext
   * @param {Object[]} [history]
   */
  async chat(message, analyticsContext = {}, history = []) {
    return this._call('POST', '/ai/chat', { message, analyticsContext, history });
  }

  /**
   * 5. Content Rewrite Suggestions
   * @param {Object[]} pages - [{ url, title, description, h1, targetKeywords }]
   */
  async generateRewrites(pages) {
    return this._call('POST', '/ai/content-rewrite', { pages });
  }

  /**
   * 6. Recommendation Refiner
   * @param {Object[]} recommendations
   * @param {Object} analyticsContext
   */
  async refineRecommendations(recommendations, analyticsContext = {}) {
    return this._call('POST', '/ai/refine-recs', { recommendations, analyticsContext });
  }

  /**
   * 7. Smart Forecasting
   * @param {Object[]} timeSeries - [{ date, impressions, clicks, ctr, position }]
   * @param {number} [forecastDays=14]
   * @param {string} [context]
   */
  async forecast(timeSeries, forecastDays = 14, context = '') {
    return this._call('POST', '/ai/smart-forecast', { timeSeries, forecastDays, context });
  }

  // ── Internal ────────────────────────────────────────────────────────

  async _call(method, path, body = null) {
    const headers = {
      'Content-Type': 'application/json',
      'x-ai-engine-service': 'visibility-analytics'
    };

    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }

    const requestInit = {
      method,
      headers,
      ...(body && method === 'POST' ? { body: JSON.stringify(body) } : {})
    };

    try {
      let response;

      if (this.serviceBinding) {
        // Cloudflare Service Binding — zero-latency, no internet hop
        response = await this.serviceBinding.fetch(
          new Request(`https://ai-engine${path}`, requestInit)
        );
      } else if (this.baseUrl) {
        // HTTP fallback
        response = await fetch(`${this.baseUrl}${path}`, requestInit);
      } else {
        throw new Error('AI Engine not configured — set AI_ENGINE binding or AI_ENGINE_URL');
      }

      if (!response.ok) {
        const err = await response.json().catch(() => ({ message: response.statusText }));
        throw new Error(`AI Engine error (${response.status}): ${err.message || response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      logger.error(`AI Engine call failed: ${method} ${path}:`, error.message);
      throw error;
    }
  }
}
