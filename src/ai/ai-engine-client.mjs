/**
 * AI Engine Client
 *
 * Client for communicating with the external ai-engine service.
 * Provides enhanced AI capabilities while maintaining fallback to direct API calls.
 */

export class AiEngineClient {
  constructor(env) {
    this.env = env;
    this.baseUrl = env.AI_ENGINE_URL;
    this.token = env.AI_ENGINE_TOKEN;
    this.enabled = !!(this.baseUrl && this.token);
  }

  /**
   * Check if AI Engine is available and responding
   */
  async isAvailable() {
    if (!this.enabled) return false;

    try {
      const response = await fetch(`${this.baseUrl}/ai/capabilities`, {
        headers: {
          'Authorization': `Bearer ${this.token}`,
          'Content-Type': 'application/json'
        }
      });

      return response.ok;
    } catch (error) {
      console.warn('[AI Engine] Service unavailable:', error.message);
      return false;
    }
  }

  /**
   * Get AI Engine capabilities manifest
   */
  async getCapabilities() {
    if (!this.enabled) return null;

    try {
      const response = await fetch(`${this.baseUrl}/ai/capabilities`, {
        headers: {
          'Authorization': `Bearer ${this.token}`,
          'Content-Type': 'application/json'
        }
      });

      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      return await response.json();
    } catch (error) {
      console.warn('[AI Engine] Failed to get capabilities:', error.message);
      return null;
    }
  }

  /**
   * Classify keyword intents using AI Engine
   */
  async classifyIntents(keywords, context = {}) {
    if (!this.enabled) return null;

    try {
      const response = await fetch(`${this.baseUrl}/ai/intent-classify`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ keywords, context })
      });

      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const result = await response.json();
      return result.classifications || result;
    } catch (error) {
      console.warn('[AI Engine] Intent classification failed:', error.message);
      return null;
    }
  }

  /**
   * Diagnose anomalies using AI Engine
   */
  async diagnoseAnomalies(anomalies, currentData) {
    if (!this.enabled) return null;

    try {
      const response = await fetch(`${this.baseUrl}/ai/anomaly-diagnose`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ anomalies, currentData })
      });

      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      return await response.json();
    } catch (error) {
      console.warn('[AI Engine] Anomaly diagnosis failed:', error.message);
      return null;
    }
  }

  /**
   * Generate semantic keyword clusters
   */
  async clusterKeywords(keywords, options = {}) {
    if (!this.enabled) return null;

    try {
      const response = await fetch(`${this.baseUrl}/ai/embedding-cluster`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ keywords, ...options })
      });

      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const result = await response.json();
      return result.clusters || result;
    } catch (error) {
      console.warn('[AI Engine] Keyword clustering failed:', error.message);
      return null;
    }
  }

  /**
   * Generate content rewrites
   */
  async rewriteContent(content, options = {}) {
    if (!this.enabled) return null;

    try {
      const response = await fetch(`${this.baseUrl}/ai/content-rewrites`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ content, ...options })
      });

      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      return await response.json();
    } catch (error) {
      console.warn('[AI Engine] Content rewrite failed:', error.message);
      return null;
    }
  }

  /**
   * Refine recommendations using AI
   */
  async refineRecommendations(recommendations, context = {}) {
    if (!this.enabled) return null;

    try {
      const response = await fetch(`${this.baseUrl}/ai/recommendation-refine`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ recommendations, context })
      });

      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const result = await response.json();
      return result.refined || result;
    } catch (error) {
      console.warn('[AI Engine] Recommendation refinement failed:', error.message);
      return null;
    }
  }

  /**
   * Generate smart forecasts
   */
  async generateForecast(data, options = {}) {
    if (!this.enabled) return null;

    try {
      const response = await fetch(`${this.baseUrl}/ai/smart-forecast`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ data, ...options })
      });

      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      return await response.json();
    } catch (error) {
      console.warn('[AI Engine] Forecasting failed:', error.message);
      return null;
    }
  }

  /**
   * Conversational AI for user queries
   */
  async converse(message, context = {}) {
    if (!this.enabled) return null;

    try {
      const response = await fetch(`${this.baseUrl}/ai/conversational`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ message, context })
      });

      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      return await response.json();
    } catch (error) {
      console.warn('[AI Engine] Conversational AI failed:', error.message);
      return null;
    }
  }
}

/**
 * Create AI Engine client instance
 */
export function createAiEngineClient(env) {
  return new AiEngineClient(env);
}
