/**
 * Tests for src/ai/ai-provider.mjs — Unified AI Provider
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock resilientFetch at the module level
vi.mock('../../src/utils/resilient-fetch.mjs', () => ({
  resilientFetch: vi.fn(),
}));

const { resilientFetch } = await import('../../src/utils/resilient-fetch.mjs');
const { AIProvider, createAIProvider } = await import('../../src/ai/ai-provider.mjs');

// ── Helpers ──

function makeAnthropicResponse(text = 'Hello from Claude', inputTokens = 100, outputTokens = 50) {
  return {
    ok: true,
    status: 200,
    json: () => Promise.resolve({
      content: [{ text }],
      usage: { input_tokens: inputTokens, output_tokens: outputTokens },
    }),
  };
}

function makeOpenAIResponse(text = 'Hello from GPT', promptTokens = 80, completionTokens = 40, model = 'gpt-4o-mini') {
  return {
    ok: true,
    status: 200,
    json: () => Promise.resolve({
      choices: [{ message: { content: text } }],
      usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens },
      model,
    }),
  };
}

function makeErrorResponse(status = 500, message = 'Server error') {
  return {
    ok: false,
    status,
    statusText: 'Internal Server Error',
    json: () => Promise.resolve({ error: { message } }),
  };
}

function baseEnv(provider = 'anthropic') {
  return {
    AI_PROVIDER: provider,
    ANTHROPIC_API_KEY: 'sk-ant-test',
    OPENAI_API_KEY: 'sk-openai-test',
    AZURE_OPENAI_API_KEY: 'az-key-test',
    AZURE_OPENAI_ENDPOINT: 'https://my-resource.openai.azure.com',
    AZURE_OPENAI_DEPLOYMENT: 'gpt-4',
  };
}

// ── Tests ──

describe('AIProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('constructor', () => {
    it('defaults to anthropic when AI_PROVIDER not set', () => {
      const ai = new AIProvider({});
      expect(ai.primary).toBe('anthropic');
      expect(ai.fallback).toBeNull();
    });

    it('respects AI_PROVIDER and AI_FALLBACK_PROVIDER env vars', () => {
      const ai = new AIProvider({ AI_PROVIDER: 'openai', AI_FALLBACK_PROVIDER: 'anthropic' });
      expect(ai.primary).toBe('openai');
      expect(ai.fallback).toBe('anthropic');
    });

    it('uses custom model overrides from env', () => {
      const ai = new AIProvider({
        ANTHROPIC_MODEL: 'claude-3-haiku-20240307',
        OPENAI_MODEL: 'gpt-4-turbo',
        AZURE_OPENAI_DEPLOYMENT: 'gpt-4o',
      });
      expect(ai.models.anthropic).toBe('claude-3-haiku-20240307');
      expect(ai.models.openai).toBe('gpt-4-turbo');
      expect(ai.models.azure).toBe('gpt-4o');
    });
  });

  describe('complete() — Anthropic', () => {
    it('calls Anthropic API with correct params', async () => {
      resilientFetch.mockResolvedValue(makeAnthropicResponse());
      const ai = new AIProvider(baseEnv('anthropic'));

      const result = await ai.complete({
        systemPrompt: 'Be helpful',
        userPrompt: 'What is SEO?',
      });

      expect(result.content).toBe('Hello from Claude');
      expect(result.provider).toBe('anthropic');
      expect(result.tokensUsed).toEqual({ input: 100, output: 50 });
      expect(result.costEstimate).toBeGreaterThan(0);
      expect(result.attempts).toBe(1);

      // Verify fetch call
      const [url, fetchOpts] = resilientFetch.mock.calls[0];
      expect(url).toBe('https://api.anthropic.com/v1/messages');
      const body = JSON.parse(fetchOpts.body);
      expect(body.system).toBe('Be helpful');
      expect(body.messages[0].content).toBe('What is SEO?');
    });

    it('throws when ANTHROPIC_API_KEY missing', async () => {
      const ai = new AIProvider({ AI_PROVIDER: 'anthropic' });
      await expect(ai.complete({
        systemPrompt: 'x',
        userPrompt: 'y',
      })).rejects.toThrow('ANTHROPIC_API_KEY not configured');
    });
  });

  describe('complete() — OpenAI', () => {
    it('calls OpenAI API with json_object format when jsonMode=true', async () => {
      resilientFetch.mockResolvedValue(makeOpenAIResponse());
      const ai = new AIProvider(baseEnv('openai'));

      const result = await ai.complete({
        systemPrompt: 'Return JSON',
        userPrompt: 'Keywords?',
        jsonMode: true,
      });

      expect(result.content).toBe('Hello from GPT');
      expect(result.provider).toBe('openai');

      const body = JSON.parse(resilientFetch.mock.calls[0][1].body);
      expect(body.response_format).toEqual({ type: 'json_object' });
    });

    it('does not include response_format when jsonMode=false', async () => {
      resilientFetch.mockResolvedValue(makeOpenAIResponse());
      const ai = new AIProvider(baseEnv('openai'));

      await ai.complete({ systemPrompt: 's', userPrompt: 'u' });

      const body = JSON.parse(resilientFetch.mock.calls[0][1].body);
      expect(body.response_format).toBeUndefined();
    });
  });

  describe('complete() — Azure', () => {
    it('constructs correct Azure URL with deployment and api-version', async () => {
      resilientFetch.mockResolvedValue(makeOpenAIResponse('Azure reply'));
      const env = { ...baseEnv('azure'), AZURE_OPENAI_API_VERSION: '2024-02-01' };
      const ai = new AIProvider(env);

      const result = await ai.complete({ systemPrompt: 's', userPrompt: 'u' });

      expect(result.content).toBe('Azure reply');
      const url = resilientFetch.mock.calls[0][0];
      expect(url).toContain('my-resource.openai.azure.com');
      expect(url).toContain('gpt-4');
      expect(url).toContain('api-version=2024-02-01');
    });

    it('throws when Azure credentials are missing', async () => {
      const ai = new AIProvider({ AI_PROVIDER: 'azure' });
      await expect(ai.complete({ systemPrompt: 's', userPrompt: 'u' }))
        .rejects.toThrow('AZURE_OPENAI_API_KEY and AZURE_OPENAI_ENDPOINT not configured');
    });
  });

  describe('provider fallback', () => {
    it('falls back to secondary provider when primary fails', async () => {
      resilientFetch
        .mockRejectedValueOnce(new Error('Anthropic down'))
        .mockResolvedValueOnce(makeOpenAIResponse());

      const ai = new AIProvider({
        ...baseEnv('anthropic'),
        AI_FALLBACK_PROVIDER: 'openai',
      });

      const result = await ai.complete({ systemPrompt: 's', userPrompt: 'u' });

      expect(result.provider).toBe('openai');
      expect(result.content).toBe('Hello from GPT');
      expect(result.attempts).toBe(2);
    });

    it('throws last error when all providers fail', async () => {
      resilientFetch
        .mockRejectedValueOnce(new Error('Anthropic down'))
        .mockRejectedValueOnce(new Error('OpenAI also down'));

      const ai = new AIProvider({
        ...baseEnv('anthropic'),
        AI_FALLBACK_PROVIDER: 'openai',
      });

      await expect(ai.complete({ systemPrompt: 's', userPrompt: 'u' }))
        .rejects.toThrow('OpenAI also down');
    });

    it('skips fallback when skipFallback is set', async () => {
      resilientFetch.mockRejectedValue(new Error('Primary down'));

      const ai = new AIProvider({
        ...baseEnv('anthropic'),
        AI_FALLBACK_PROVIDER: 'openai',
      });

      await expect(ai.complete(
        { systemPrompt: 's', userPrompt: 'u' },
        { skipFallback: true }
      )).rejects.toThrow('Primary down');

      expect(resilientFetch).toHaveBeenCalledTimes(1);
    });

    it('uses overrideProvider instead of primary+fallback', async () => {
      resilientFetch.mockResolvedValue(makeOpenAIResponse());

      const ai = new AIProvider(baseEnv('anthropic'));
      const result = await ai.complete(
        { systemPrompt: 's', userPrompt: 'u' },
        { overrideProvider: 'openai' }
      );

      expect(result.provider).toBe('openai');
      expect(resilientFetch).toHaveBeenCalledTimes(1);
    });
  });

  describe('complete() — error handling', () => {
    it('throws on HTTP error response', async () => {
      resilientFetch.mockResolvedValue(makeErrorResponse(429, 'Rate limited'));

      const ai = new AIProvider(baseEnv('anthropic'));
      await expect(ai.complete({ systemPrompt: 's', userPrompt: 'u' }))
        .rejects.toThrow('Rate limited');
    });

    it('throws on null response (network failure)', async () => {
      resilientFetch.mockResolvedValue(null);

      const ai = new AIProvider(baseEnv('anthropic'));
      await expect(ai.complete({ systemPrompt: 's', userPrompt: 'u' }))
        .rejects.toThrow('no response');
    });

    it('throws on unknown provider', async () => {
      const ai = new AIProvider({ AI_PROVIDER: 'gemini' });
      await expect(ai.complete({ systemPrompt: 's', userPrompt: 'u' }))
        .rejects.toThrow('Unknown AI provider: gemini');
    });
  });

  describe('complete() — options', () => {
    it('passes custom maxTokens to the provider', async () => {
      resilientFetch.mockResolvedValue(makeAnthropicResponse());
      const ai = new AIProvider(baseEnv('anthropic'));

      await ai.complete({ systemPrompt: 's', userPrompt: 'u', maxTokens: 2000 });

      const body = JSON.parse(resilientFetch.mock.calls[0][1].body);
      expect(body.max_tokens).toBe(2000);
    });

    it('passes abort signal through to fetch', async () => {
      resilientFetch.mockResolvedValue(makeAnthropicResponse());
      const ai = new AIProvider(baseEnv('anthropic'));
      const controller = new AbortController();

      await ai.complete(
        { systemPrompt: 's', userPrompt: 'u' },
        { signal: controller.signal }
      );

      expect(resilientFetch.mock.calls[0][1].signal).toBe(controller.signal);
    });

    it('passes custom apiKey to provider instead of env key', async () => {
      resilientFetch.mockResolvedValue(makeOpenAIResponse());
      const ai = new AIProvider(baseEnv('openai'));

      await ai.complete(
        { systemPrompt: 's', userPrompt: 'u' },
        { apiKey: 'sk-user-custom-key' }
      );

      const headers = resilientFetch.mock.calls[0][1].headers;
      expect(headers.Authorization).toBe('Bearer sk-user-custom-key');
    });
  });

  describe('_estimateCost', () => {
    it('returns a positive number for anthropic', () => {
      const ai = new AIProvider(baseEnv());
      const cost = ai._estimateCost('anthropic', { input: 1000, output: 500 });
      // (1000/1000 * 0.003) + (500/1000 * 0.015) = 0.003 + 0.0075 = 0.0105
      expect(cost).toBeCloseTo(0.0105, 4);
    });

    it('returns a positive number for openai (gpt-4o-mini pricing)', () => {
      const ai = new AIProvider(baseEnv());
      const cost = ai._estimateCost('openai', { input: 1000, output: 500 });
      // (1000/1000 * 0.00015) + (500/1000 * 0.0006) = 0.00015 + 0.0003 = 0.00045
      expect(cost).toBeCloseTo(0.00045, 5);
    });

    it('falls back to openai pricing for unknown providers', () => {
      const ai = new AIProvider(baseEnv());
      const cost = ai._estimateCost('unknown-provider', { input: 1000, output: 500 });
      expect(cost).toBeCloseTo(0.00045, 5);
    });

    it('returns 0 for zero tokens', () => {
      const ai = new AIProvider(baseEnv());
      expect(ai._estimateCost('anthropic', { input: 0, output: 0 })).toBe(0);
    });
  });

  describe('chat()', () => {
    it('wraps complete() with history formatting', async () => {
      resilientFetch.mockResolvedValue(makeAnthropicResponse('Chat reply'));
      const ai = new AIProvider(baseEnv('anthropic'));

      const result = await ai.chat('How are keywords trending?', {
        systemPrompt: 'You are an SEO assistant',
        history: [
          { role: 'user', content: 'Hi' },
          { role: 'assistant', content: 'Hello!' },
        ],
      });

      expect(result.content).toBe('Chat reply');
      const body = JSON.parse(resilientFetch.mock.calls[0][1].body);
      expect(body.system).toBe('You are an SEO assistant');
      const userMsg = body.messages[0].content;
      expect(userMsg).toContain('Previous conversation');
      expect(userMsg).toContain('How are keywords trending?');
    });

    it('works without history or system prompt', async () => {
      resilientFetch.mockResolvedValue(makeAnthropicResponse('Simple reply'));
      const ai = new AIProvider(baseEnv('anthropic'));

      const result = await ai.chat('Hello');

      expect(result.content).toBe('Simple reply');
      const body = JSON.parse(resilientFetch.mock.calls[0][1].body);
      expect(body.system).toBe('You are a helpful assistant.');
    });
  });

  describe('createAIProvider factory', () => {
    it('returns an AIProvider instance', () => {
      const ai = createAIProvider(baseEnv());
      expect(ai).toBeInstanceOf(AIProvider);
      expect(ai.primary).toBe('anthropic');
    });
  });
});
