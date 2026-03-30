/**
 * Unified AI Provider — Single entry point for all LLM API calls.
 *
 * Handles provider selection, retry with backoff, provider fallback,
 * token tracking, and cost estimation in one place.
 *
 * Replaces the duplicated callAnthropic/callOpenAI/callAzureOpenAI
 * implementations across recommendation-engine.mjs and recommendation-engine-v2.mjs.
 *
 * @module ai/ai-provider
 */

import { resilientFetch } from '../utils/resilient-fetch.mjs';
import { AI_ENDPOINTS, AZURE_OPENAI } from '../config/api-constants.mjs';

// ── Default pricing per 1K tokens (updated Feb 2025) ──

const DEFAULT_PRICING = {
  anthropic: { inputPer1K: 0.003, outputPer1K: 0.015 },
  openai: { inputPer1K: 0.00015, outputPer1K: 0.0006 }, // gpt-4o-mini
  'openai-gpt4': { inputPer1K: 0.01, outputPer1K: 0.03 }, // gpt-4-turbo
  azure: { inputPer1K: 0.01, outputPer1K: 0.03 },
};

// ── Provider implementations ──

async function _callAnthropic(apiKey, model, systemPrompt, userPrompt, maxTokens, signal) {
  const startMs = Date.now();

  const resp = await resilientFetch(
    AI_ENDPOINTS.ANTHROPIC,
    {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      }),
      signal,
    },
    { maxAttempts: 2, baseDelayMs: 2000, label: 'Anthropic' }
  );

  if (!resp) {
    throw new Error('Anthropic: no response (network unavailable)');
  }
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error(`Anthropic ${resp.status}: ${err.error?.message || resp.statusText}`);
  }

  const result = await resp.json();
  return {
    responseText: result.content?.[0]?.text || '',
    model,
    tokensUsed: {
      input: result.usage?.input_tokens || 0,
      output: result.usage?.output_tokens || 0,
    },
    analysisTimeMs: Date.now() - startMs,
  };
}

async function _callOpenAI(apiKey, model, systemPrompt, userPrompt, maxTokens, jsonMode, signal) {
  const startMs = Date.now();

  const body = {
    model,
    max_tokens: maxTokens,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
  };
  if (jsonMode) {
    body.response_format = { type: 'json_object' };
  }

  const resp = await resilientFetch(
    AI_ENDPOINTS.OPENAI,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal,
    },
    { maxAttempts: 2, baseDelayMs: 2000, label: 'OpenAI' }
  );

  if (!resp) {
    throw new Error('OpenAI: no response (network unavailable)');
  }
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error(`OpenAI ${resp.status}: ${err.error?.message || resp.statusText}`);
  }

  const result = await resp.json();
  return {
    responseText: result.choices?.[0]?.message?.content || '',
    model: result.model || model,
    tokensUsed: {
      input: result.usage?.prompt_tokens || 0,
      output: result.usage?.completion_tokens || 0,
    },
    analysisTimeMs: Date.now() - startMs,
  };
}

async function _callAzure(
  apiKey,
  endpoint,
  deployment,
  apiVersion,
  systemPrompt,
  userPrompt,
  maxTokens,
  jsonMode,
  signal
) {
  const startMs = Date.now();
  const url = `${endpoint}/openai/deployments/${deployment}/chat/completions?api-version=${apiVersion}`;

  const body = {
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    max_tokens: maxTokens,
    temperature: 0.7,
  };
  if (jsonMode) {
    body.response_format = { type: 'json_object' };
  }

  const resp = await resilientFetch(
    url,
    {
      method: 'POST',
      headers: { 'api-key': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    },
    { maxAttempts: 2, baseDelayMs: 2000, label: 'AzureOpenAI' }
  );

  if (!resp) {
    throw new Error('Azure OpenAI: no response (network unavailable)');
  }
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error(`Azure ${resp.status}: ${err.error?.message || resp.statusText}`);
  }

  const result = await resp.json();
  return {
    responseText: result.choices?.[0]?.message?.content || '',
    model: deployment,
    tokensUsed: {
      input: result.usage?.prompt_tokens || 0,
      output: result.usage?.completion_tokens || 0,
    },
    analysisTimeMs: Date.now() - startMs,
  };
}

// ── AIProvider class ──

/**
 * Unified AI provider with retry, fallback, and cost tracking.
 *
 * Usage:
 *   const ai = new AIProvider(env);
 *   const result = await ai.complete({
 *     systemPrompt: '...',
 *     userPrompt: '...',
 *     jsonMode: true,
 *   });
 *   console.log(result.content, result.costEstimate);
 */
export class AIProvider {
  /**
   * @param {object} env - Worker environment bindings
   */
  constructor(env) {
    this.env = env;
    this.primary = env.AI_PROVIDER || 'anthropic';
    this.fallback = env.AI_FALLBACK_PROVIDER || null;
    this.models = {
      anthropic: env.ANTHROPIC_MODEL || 'claude-sonnet-4-20250514',
      openai: env.OPENAI_MODEL || 'gpt-4o-mini',
      azure: env.AZURE_OPENAI_DEPLOYMENT || 'gpt-4',
    };
    this.maxTokens = {
      anthropic: 8192,
      openai: 4096,
      azure: 4096,
    };
  }

  /**
   * Make a completion request with automatic retry and optional provider fallback.
   *
   * @param {object} request
   * @param {string} request.systemPrompt - System-level prompt
   * @param {string} request.userPrompt   - User prompt
   * @param {number} [request.maxTokens]  - Override default max tokens
   * @param {boolean} [request.jsonMode=false] - Request JSON format (OpenAI/Azure)
   * @param {object} [options]
   * @param {AbortSignal} [options.signal] - Abort signal for deadline
   * @param {string} [options.label='ai-completion'] - Logging label
   * @param {boolean} [options.skipFallback=false] - Don't try fallback provider
   * @param {string} [options.overrideProvider] - Force a specific provider
   * @param {string} [options.apiKey] - Use a specific API key (e.g. user-provided)
   * @returns {Promise<AICompletionResult>}
   */
  async complete(request, options = {}) {
    const { systemPrompt, userPrompt, maxTokens, jsonMode = false } = request;
    const {
      signal,
      label = 'ai-completion',
      skipFallback = false,
      overrideProvider,
      apiKey,
    } = options;

    const providers = [overrideProvider || this.primary];
    if (this.fallback && !skipFallback && !overrideProvider) {
      providers.push(this.fallback);
    }

    let lastError;
    let totalAttempts = 0;

    for (const provider of providers) {
      try {
        totalAttempts++;
        const result = await this._callProvider(provider, systemPrompt, userPrompt, {
          maxTokens: maxTokens || this.maxTokens[provider] || 4096,
          jsonMode,
          signal,
          apiKey,
        });

        const costEstimate = this._estimateCost(provider, result.tokensUsed);

        return {
          content: result.responseText,
          model: result.model,
          provider,
          tokensUsed: result.tokensUsed,
          costEstimate,
          analysisTimeMs: result.analysisTimeMs,
          attempts: totalAttempts,
        };
      } catch (err) {
        lastError = err;
        console.warn(
          `[AIProvider] ${provider} failed (${label}): ${err.message}${providers.length > 1 ? ', trying next provider' : ''}`
        );
      }
    }

    throw lastError;
  }

  /**
   * Simplified chat call — accepts a message + conversation history.
   *
   * @param {string} message - User message
   * @param {object} context - Chat context
   * @param {string} [context.systemPrompt] - System prompt
   * @param {Array} [context.history] - Previous messages [{role, content}]
   * @param {object} [options] - Same options as complete()
   * @returns {Promise<AICompletionResult>}
   */
  async chat(message, context = {}, options = {}) {
    const history = (context.history || []).slice(-6);
    const historyText = history
      .map((h) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.content || h.message || ''}`)
      .join('\n');

    const userPrompt = historyText
      ? `Previous conversation:\n${historyText}\n\nUser: ${message}`
      : message;

    return this.complete(
      {
        systemPrompt: context.systemPrompt || 'You are a helpful assistant.',
        userPrompt,
        maxTokens: options.maxTokens || 1500,
      },
      options
    );
  }

  /** @private */
  async _callProvider(provider, systemPrompt, userPrompt, opts) {
    const { maxTokens, jsonMode, signal, apiKey } = opts;

    switch (provider) {
      case 'anthropic': {
        const key = apiKey || this.env.ANTHROPIC_API_KEY;
        if (!key) {
          throw new Error('ANTHROPIC_API_KEY not configured');
        }
        return _callAnthropic(
          key,
          this.models.anthropic,
          systemPrompt,
          userPrompt,
          maxTokens,
          signal
        );
      }
      case 'openai': {
        const key = apiKey || this.env.OPENAI_API_KEY;
        if (!key) {
          throw new Error('OPENAI_API_KEY not configured');
        }
        return _callOpenAI(
          key,
          this.models.openai,
          systemPrompt,
          userPrompt,
          maxTokens,
          jsonMode,
          signal
        );
      }
      case 'azure': {
        const key = apiKey || this.env.AZURE_OPENAI_API_KEY;
        const endpoint = this.env.AZURE_OPENAI_ENDPOINT;
        const deployment = this.models.azure;
        const version = this.env.AZURE_OPENAI_API_VERSION || AZURE_OPENAI.DEFAULT_API_VERSION;
        if (!key || !endpoint) {
          throw new Error('AZURE_OPENAI_API_KEY and AZURE_OPENAI_ENDPOINT not configured');
        }
        return _callAzure(
          key,
          endpoint,
          deployment,
          version,
          systemPrompt,
          userPrompt,
          maxTokens,
          jsonMode,
          signal
        );
      }
      default:
        throw new Error(`Unknown AI provider: ${provider}`);
    }
  }

  /**
   * Estimate the cost of a completion based on token usage.
   * @param {string} provider
   * @param {{ input: number, output: number }} tokensUsed
   * @returns {number} Estimated cost in USD
   */
  _estimateCost(provider, tokensUsed) {
    const pricing = DEFAULT_PRICING[provider] || DEFAULT_PRICING.openai;
    const inputCost = (tokensUsed.input / 1000) * pricing.inputPer1K;
    const outputCost = (tokensUsed.output / 1000) * pricing.outputPer1K;
    return Math.round((inputCost + outputCost) * 1000000) / 1000000; // 6dp precision
  }
}

/**
 * Factory: create an AIProvider from env bindings.
 * @param {object} env
 * @returns {AIProvider}
 */
export function createAIProvider(env) {
  return new AIProvider(env);
}

/**
 * @typedef {object} AICompletionResult
 * @property {string} content       - Response text
 * @property {string} model         - Model used
 * @property {string} provider      - Provider used ('anthropic'|'openai'|'azure')
 * @property {{ input: number, output: number }} tokensUsed
 * @property {number} costEstimate  - Estimated cost in USD
 * @property {number} analysisTimeMs - Time taken
 * @property {number} attempts      - Number of provider attempts
 */
