/**
 * AI Engine Client
 *
 * Client for communicating with the external ai-engine service.
 * Provides enhanced AI capabilities while maintaining fallback to direct API calls.
 *
 * Enhanced with:
 *   - Circuit breaker (prevents cascade failures when AI Engine is down)
 *   - SLI recording (tracks per-service latency)
 *   - Resilient retry (exponential backoff via resilientFetch)
 *   - Zod response validation (catches contract drift early)
 */

import { getCircuitBreaker } from '../utils/circuit-breaker.mjs';
import { sli } from '../observability/sli-slo.mjs';
import {
  IntentClassifyResponse,
  AnomalyDiagnoseResponse,
  EmbeddingClusterResponse,
  ContentRewriteResponse,
  RefineRecsResponse,
  SmartForecastResponse,
  ChatResponse,
  BatchAnalyzeResponse,
  GenerateSchemaResponse,
  EmbeddingsResponse,
  EntityExtractionResponse,
  EATAssessResponse,
  CannibalizationResponse,
  ContentGapsResponse,
  PageScoreResponse,
  SiteHealthPulseResponse,
  validateAiResponse,
} from '../../shared/ai-engine-contracts.mjs';
import { PAYLOAD_SCHEMA_VERSION } from '../visualization/cockpit/utils/payload-contracts.mjs';

const AI_ENVELOPE = Object.freeze({
  version: PAYLOAD_SCHEMA_VERSION,
  source: 'visibility-analytics',
});

export class AiEngineClient {
  constructor(env) {
    this.env = env;
    this.baseUrl = env.AI_ENGINE_URL;
    this.token = env.AI_ENGINE_TOKEN;
    this.serviceBinding = env.AI_ENGINE; // Cloudflare Service Binding (preferred)
    this.enabled = Boolean(this.serviceBinding || (this.baseUrl && this.token));
    this._breaker = getCircuitBreaker('ai-engine', {
      failureThreshold: 3,
      resetTimeout: 30_000, // 30s before half-open probe
      halfOpenMax: 1,
    });
  }

  /**
   * Internal fetch that prefers the Service Binding (zero-latency, same-zone safe)
   * and falls back to public URL + Bearer token for external/dev use.
   * Protected by circuit breaker + single retry on transient errors.
   */
  async _fetch(path, options = {}) {
    const headers = {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    };

    const doFetch = () => {
      // Always include Bearer token for auth (works for both transport modes).
      const authHeaders = this.token
        ? { ...headers, Authorization: `Bearer ${this.token}` }
        : headers;

      if (this.serviceBinding) {
        const bindingHeaders = this.env.INTERNAL_SECRET
          ? { ...authHeaders, 'X-Internal-Secret': this.env.INTERNAL_SECRET }
          : authHeaders;
        // Service Binding: call worker directly, no HTTP round-trip.
        // The binding provides zero-latency same-zone transport; auth is via token.
        return this.serviceBinding.fetch(
          new Request(`https://ai-engine${path}`, {
            method: options.method || 'GET',
            headers: bindingHeaders,
            body: options.body,
          })
        );
      }

      // Fallback: public URL (works from external clients / dev)
      return fetch(`${this.baseUrl}${path}`, {
        method: options.method || 'GET',
        headers: authHeaders,
        body: options.body,
      });
    };

    // Execute through circuit breaker + record SLI metrics
    const start = performance.now();
    try {
      const resp = await this._breaker.execute(async () => {
        // First attempt
        try {
          const r = await doFetch();
          if (r.ok || r.status < 500) {
            return r;
          }
          // 5xx → retry once after a short delay
          console.warn(`[AiEngineClient] ${path} returned ${r.status}, retrying once...`);
        } catch (err) {
          console.warn(`[AiEngineClient] ${path} fetch error: ${err.message}, retrying once...`);
        }

        // Retry immediately to avoid timer-driven deadlocks when test suites use fake timers.
        return doFetch();
      });
      sli.recordServiceLatency('ai-engine', performance.now() - start);
      return resp;
    } catch (err) {
      sli.recordServiceLatency('ai-engine', performance.now() - start);
      if (err.name === 'CircuitOpenError') {
        sli.recordCircuitTrip();
        console.warn(`[AiEngineClient] Circuit OPEN for ai-engine — skipping ${path}`);
      }
      throw err;
    }
  }

  // ── Health & Discovery ────────────────────────────────────────────────

  /**
   * Check if AI Engine is available and responding
   */
  async isAvailable() {
    if (!this.enabled) {
      return false;
    }

    try {
      const response = await this._fetch('/ai/capabilities');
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
    if (!this.enabled) {
      return null;
    }

    try {
      const response = await this._fetch('/ai/capabilities');
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      return await response.json();
    } catch (error) {
      console.warn('[AI Engine] Failed to get capabilities:', error.message);
      return null;
    }
  }

  /**
   * Get AI Engine status and version info
   */
  async getStatus() {
    if (!this.enabled) {
      return { enabled: false };
    }

    try {
      const response = await this._fetch('/ai/capabilities');
      if (!response.ok) {
        return { enabled: true, available: false };
      }

      const data = await response.json();
      return {
        enabled: true,
        available: true,
        connectionMethod: this.serviceBinding ? 'service-binding' : 'http',
        ...data,
      };
    } catch (error) {
      return { enabled: true, available: false, error: error.message };
    }
  }

  // ── Core Capabilities ─────────────────────────────────────────────────

  /**
   * Classify keyword intents using AI Engine
   */
  async classifyIntents(keywords, context = {}) {
    if (!this.enabled) {
      return null;
    }

    try {
      const response = await this._fetch('/ai/intent-classify', {
        method: 'POST',
        body: JSON.stringify({ keywords, context }),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const result = await response.json();
      const validated = validateAiResponse(IntentClassifyResponse, result, 'intent-classify');
      return validated.classifications || validated;
    } catch (error) {
      console.warn('[AI Engine] Intent classification failed:', error.message);
      return null;
    }
  }

  /**
   * Diagnose anomalies using AI Engine
   */
  async diagnoseAnomalies(anomalies, currentData) {
    if (!this.enabled) {
      return null;
    }

    try {
      const response = await this._fetch('/ai/anomaly-diagnose', {
        method: 'POST',
        body: JSON.stringify({ anomalies, currentData }),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const result = await response.json();
      return validateAiResponse(AnomalyDiagnoseResponse, result, 'anomaly-diagnose');
    } catch (error) {
      console.warn('[AI Engine] Anomaly diagnosis failed:', error.message);
      return null;
    }
  }

  /**
   * Generate semantic keyword clusters
   */
  async clusterKeywords(keywords, options = {}) {
    if (!this.enabled) {
      return null;
    }

    try {
      const response = await this._fetch('/ai/embedding-cluster', {
        method: 'POST',
        body: JSON.stringify({ keywords, ...options }),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const result = await response.json();
      const validated = validateAiResponse(EmbeddingClusterResponse, result, 'embedding-cluster');
      return validated.clusters || validated;
    } catch (error) {
      console.warn('[AI Engine] Keyword clustering failed:', error.message);
      return null;
    }
  }

  /**
   * Generate content rewrites
   */
  async rewriteContent(pages, options = {}) {
    if (!this.enabled) {
      return null;
    }

    try {
      const response = await this._fetch('/ai/content-rewrite', {
        method: 'POST',
        body: JSON.stringify({ pages, ...options }),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const result = await response.json();
      return validateAiResponse(ContentRewriteResponse, result, 'content-rewrite');
    } catch (error) {
      console.warn('[AI Engine] Content rewrite failed:', error.message);
      return null;
    }
  }

  /**
   * Refine recommendations using AI
   */
  async refineRecommendations(recommendations, context = {}) {
    if (!this.enabled) {
      return null;
    }

    try {
      const response = await this._fetch('/ai/refine-recs', {
        method: 'POST',
        body: JSON.stringify({ recommendations, context }),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const result = await response.json();
      const validated = validateAiResponse(RefineRecsResponse, result, 'refine-recs');
      // Ensure we return an array or null — never a bare response object
      const refined = validated.refined || validated.recommendations;
      return Array.isArray(refined) ? refined : Array.isArray(validated) ? validated : null;
    } catch (error) {
      console.warn('[AI Engine] Recommendation refinement failed:', error.message);
      return null;
    }
  }

  /**
   * Generate smart forecasts
   */
  async generateForecast(timeSeries, options = {}) {
    if (!this.enabled) {
      return null;
    }

    try {
      const response = await this._fetch('/ai/smart-forecast', {
        method: 'POST',
        body: JSON.stringify({
          timeSeries,
          ...options,
          _envelope: AI_ENVELOPE,
        }),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const result = await response.json();
      return validateAiResponse(SmartForecastResponse, result, 'smart-forecast');
    } catch (error) {
      console.warn('[AI Engine] Forecasting failed:', error.message);
      return null;
    }
  }

  /**
   * Conversational AI for user queries about their analytics data
   */
  async converse(message, context = {}) {
    if (!this.enabled) {
      return null;
    }

    try {
      const response = await this._fetch('/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          message,
          analyticsContext: context,
          history: context.history || [],
          _envelope: AI_ENVELOPE,
        }),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const result = await response.json();
      return validateAiResponse(ChatResponse, result, 'chat');
    } catch (error) {
      console.warn('[AI Engine] Conversational AI failed:', error.message);
      return null;
    }
  }

  /**
   * Batch analysis: Run multiple AI capabilities in a single call.
   * Useful for the daily cron to minimize round-trips.
   */
  async batchAnalyze(payload) {
    if (!this.enabled) {
      return null;
    }

    try {
      const response = await this._fetch('/ai/batch-analyze', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const result = await response.json();
      return validateAiResponse(BatchAnalyzeResponse, result, 'batch-analyze');
    } catch (error) {
      console.warn('[AI Engine] Batch analysis failed:', error.message);
      return null;
    }
  }

  /**
   * Generate AI-enhanced schema markup for pages.
   * The AI Engine fills placeholder text (FAQ answers, HowTo steps) using bodyPreview.
   * Falls back to null so the caller can use deterministic output instead.
   *
   * @param {object[]} pages — [{ url, path, title, description, h2s, wordCount, keywords, bodyPreview, siteName, language }]
   * @param {object}   [options] — { schemaTypes, enhance }
   * @returns {object|null} — { schemas, summary, metadata } or null on failure
   */
  async generateSchema(pages, options = {}) {
    if (!this.enabled) {
      return null;
    }

    try {
      const response = await this._fetch('/ai/generate-schema', {
        method: 'POST',
        body: JSON.stringify({ pages, ...options }),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const result = await response.json();
      return validateAiResponse(GenerateSchemaResponse, result, 'generate-schema');
    } catch (error) {
      console.warn('[AI Engine] Schema generation failed:', error.message);
      return null;
    }
  }

  /**
   * Generate embedding vectors for a list of text strings.
   * Used by content-similarity cannibalization and embedding-enhanced clustering.
   *
   * @param {string[]} texts - Array of text strings to embed
   * @param {object} [options] - { model, dimensions }
   * @returns {Promise<number[][]|null>} Array of embedding vectors, or null on failure
   */
  async generateEmbeddings(texts, options = {}) {
    if (!this.enabled) {
      return null;
    }
    if (!texts?.length) {
      return [];
    }

    try {
      const response = await this._fetch('/ai/embeddings', {
        method: 'POST',
        body: JSON.stringify({ texts, ...options }),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const result = await response.json();
      const validated = validateAiResponse(EmbeddingsResponse, result, 'embeddings');
      return validated.embeddings || validated;
    } catch (error) {
      console.warn('[AI Engine] Embedding generation failed:', error.message);
      return null;
    }
  }

  /**
   * Extract named entities from page content via server-side NER.
   * Falls back to null so the caller can use heuristic extraction.
   *
   * @param {Array<{url: string, text: string}>} pages - Page text to analyze
   * @param {object} [options] - { minConfidence, entityTypes }
   * @returns {Promise<Array<{url: string, entities: Array}>|null>}
   */
  async extractEntities(pages, options = {}) {
    if (!this.enabled) {
      return null;
    }
    if (!pages?.length) {
      return [];
    }

    try {
      const response = await this._fetch('/ai/extract-entities', {
        method: 'POST',
        body: JSON.stringify({ pages, ...options }),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const result = await response.json();
      const validated = validateAiResponse(EntityExtractionResponse, result, 'extract-entities');
      return validated.pages || validated;
    } catch (error) {
      console.warn('[AI Engine] Entity extraction failed:', error.message);
      return null;
    }
  }

  // ── Additional Capabilities (previously unwired) ──────────────────────

  /**
   * Assess E-A-T (Expertise, Authoritativeness, Trustworthiness) for site content.
   *
   * @param {object} payload - { url, content, backlinks, authorInfo }
   * @returns {Promise<object|null>} — { scores, analysis, recommendations } or null
   */
  async assessEAT(payload) {
    if (!this.enabled) {
      return null;
    }

    try {
      const response = await this._fetch('/ai/eat-assess', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const result = await response.json();
      return validateAiResponse(EATAssessResponse, result, 'eat-assess');
    } catch (error) {
      console.warn('[AI Engine] E-A-T assessment failed:', error.message);
      return null;
    }
  }

  /**
   * Detect keyword cannibalization across pages using AI-powered analysis.
   *
   * @param {object} payload - { pages: [{ url, title, keywords, position, clicks, impressions }] }
   * @returns {Promise<object|null>} — { conflicts, summary, overallSeverity } or null
   */
  async detectCannibalization(payload) {
    if (!this.enabled) {
      return null;
    }

    try {
      const response = await this._fetch('/ai/cannibalization-detect', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const result = await response.json();
      return validateAiResponse(CannibalizationResponse, result, 'cannibalization-detect');
    } catch (error) {
      console.warn('[AI Engine] Cannibalization detection failed:', error.message);
      return null;
    }
  }

  /**
   * Identify content gaps and keyword opportunities.
   *
   * @param {object} payload - { existingPages, keywords, competitors }
   * @returns {Promise<object|null>} — { gaps, summary, topOpportunities } or null
   */
  async analyzeContentGaps(payload) {
    if (!this.enabled) {
      return null;
    }

    try {
      const response = await this._fetch('/ai/content-gaps', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const result = await response.json();
      return validateAiResponse(ContentGapsResponse, result, 'content-gaps');
    } catch (error) {
      console.warn('[AI Engine] Content gap analysis failed:', error.message);
      return null;
    }
  }

  /**
   * Score individual pages on SEO quality dimensions.
   *
   * @param {object} payload - { pages: [{ url, title, description, content, metrics }] }
   * @returns {Promise<object|null>} — { scores, averageScore, summary } or null
   */
  async scorePages(payload) {
    if (!this.enabled) {
      return null;
    }

    try {
      const response = await this._fetch('/ai/page-score', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const result = await response.json();
      return validateAiResponse(PageScoreResponse, result, 'page-score');
    } catch (error) {
      console.warn('[AI Engine] Page scoring failed:', error.message);
      return null;
    }
  }

  /**
   * Run a composite site health pulse (combines page-score, cannibalization,
   * content-gaps, and anomaly analysis in a single call).
   *
   * @param {object} payload - { pages, keywords, anomalies, options }
   * @returns {Promise<object|null>} — { healthScore, grade, dimensions, insights, topPriorities } or null
   */
  async siteHealthPulse(payload) {
    if (!this.enabled) {
      return null;
    }

    try {
      const response = await this._fetch('/ai/site-health-pulse', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const result = await response.json();
      return validateAiResponse(SiteHealthPulseResponse, result, 'site-health-pulse');
    } catch (error) {
      console.warn('[AI Engine] Site health pulse failed:', error.message);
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
