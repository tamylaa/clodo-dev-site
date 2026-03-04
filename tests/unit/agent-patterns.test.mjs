/**
 * Agent Patterns — Tests
 *
 * Validates AI agent, social, and search engine source detection.
 * These patterns drive traffic classification across all platform adapters.
 *
 * Key risks tested:
 * - AI agent detection for all major platforms
 * - Social media detection
 * - Search engine detection
 * - Frozen constants can't be mutated
 * - Medium category classification
 * - Helper functions return correct types
 */

import { describe, it, expect } from 'vitest';
import {
  AI_AGENT_SOURCES,
  AI_MEDIUM_VALUES,
  SOCIAL_SOURCES,
  SEARCH_ENGINE_SOURCES,
  MEDIUM_CATEGORIES,
  DEVICE_TYPES,
  ADAPTER_DEFAULTS,
  isAiAgentSource,
  isSocialSource,
  isSearchEngineSource,
} from '../../src/platforms/agent-patterns.mjs';

// ── AI Agent Detection ───────────────────────────────────────────────────────

describe('isAiAgentSource', () => {
  it('detects ChatGPT/OpenAI sources', () => {
    expect(isAiAgentSource('chatgpt.com')).toBe(true);
    expect(isAiAgentSource('chat.openai.com')).toBe(true);
    expect(isAiAgentSource('platform.openai.com')).toBe(true);
    expect(isAiAgentSource('searchgpt.com')).toBe(true);
  });

  it('detects Claude/Anthropic sources', () => {
    expect(isAiAgentSource('claude.ai')).toBe(true);
    expect(isAiAgentSource('anthropic.com')).toBe(true);
  });

  it('detects Google AI sources', () => {
    expect(isAiAgentSource('bard.google.com')).toBe(true);
    expect(isAiAgentSource('gemini.google.com')).toBe(true);
  });

  it('detects Perplexity', () => {
    expect(isAiAgentSource('perplexity.ai')).toBe(true);
  });

  it('detects Microsoft Copilot', () => {
    expect(isAiAgentSource('copilot.microsoft.com')).toBe(true);
  });

  it('detects Phind', () => {
    expect(isAiAgentSource('phind.com')).toBe(true);
  });

  it('does not detect regular websites', () => {
    expect(isAiAgentSource('google.com')).toBe(false);
    expect(isAiAgentSource('facebook.com')).toBe(false);
    expect(isAiAgentSource('example.com')).toBe(false);
  });

  it('does not detect empty string', () => {
    expect(isAiAgentSource('')).toBe(false);
  });
});

// ── Social Source Detection ──────────────────────────────────────────────────

describe('isSocialSource', () => {
  it('detects major social platforms', () => {
    expect(isSocialSource('facebook.com')).toBe(true);
    expect(isSocialSource('twitter.com')).toBe(true);
    expect(isSocialSource('x.com')).toBe(true);
    expect(isSocialSource('linkedin.com')).toBe(true);
    expect(isSocialSource('reddit.com')).toBe(true);
    expect(isSocialSource('instagram.com')).toBe(true);
    expect(isSocialSource('tiktok.com')).toBe(true);
    expect(isSocialSource('youtube.com')).toBe(true);
    expect(isSocialSource('pinterest.com')).toBe(true);
  });

  it('does not detect search engines', () => {
    expect(isSocialSource('google.com')).toBe(false);
    expect(isSocialSource('bing.com')).toBe(false);
  });
});

// ── Search Engine Detection ──────────────────────────────────────────────────

describe('isSearchEngineSource', () => {
  it('detects major search engines', () => {
    expect(isSearchEngineSource('google.com')).toBe(true);
    expect(isSearchEngineSource('bing.com')).toBe(true);
    expect(isSearchEngineSource('yahoo.com')).toBe(true);
    expect(isSearchEngineSource('duckduckgo.com')).toBe(true);
    expect(isSearchEngineSource('baidu.com')).toBe(true);
  });

  it('detects Google country variants', () => {
    expect(isSearchEngineSource('google.co.uk')).toBe(true);
    expect(isSearchEngineSource('google.de')).toBe(true);
  });

  it('does not detect social media', () => {
    expect(isSearchEngineSource('facebook.com')).toBe(false);
  });
});

// ── Constants Immutability ───────────────────────────────────────────────────

describe('Frozen Constants', () => {
  it('AI_AGENT_SOURCES is frozen', () => {
    expect(Object.isFrozen(AI_AGENT_SOURCES)).toBe(true);
  });

  it('SOCIAL_SOURCES is frozen', () => {
    expect(Object.isFrozen(SOCIAL_SOURCES)).toBe(true);
  });

  it('SEARCH_ENGINE_SOURCES is frozen', () => {
    expect(Object.isFrozen(SEARCH_ENGINE_SOURCES)).toBe(true);
  });

  it('MEDIUM_CATEGORIES is frozen', () => {
    expect(Object.isFrozen(MEDIUM_CATEGORIES)).toBe(true);
  });

  it('DEVICE_TYPES is frozen', () => {
    expect(Object.isFrozen(DEVICE_TYPES)).toBe(true);
  });

  it('ADAPTER_DEFAULTS is frozen', () => {
    expect(Object.isFrozen(ADAPTER_DEFAULTS)).toBe(true);
  });
});

// ── Medium Classification ────────────────────────────────────────────────────

describe('MEDIUM_CATEGORIES', () => {
  it('maps organic mediums', () => {
    expect(MEDIUM_CATEGORIES['organic']).toBe('organic');
    expect(MEDIUM_CATEGORIES['organic-search']).toBe('organic');
  });

  it('maps paid mediums', () => {
    expect(MEDIUM_CATEGORIES['cpc']).toBe('paid');
    expect(MEDIUM_CATEGORIES['ppc']).toBe('paid');
    expect(MEDIUM_CATEGORIES['paid']).toBe('paid');
  });

  it('maps direct traffic', () => {
    expect(MEDIUM_CATEGORIES['(none)']).toBe('direct');
  });

  it('maps email', () => {
    expect(MEDIUM_CATEGORIES['email']).toBe('email');
    expect(MEDIUM_CATEGORIES['newsletter']).toBe('email');
  });

  it('maps social and referral', () => {
    expect(MEDIUM_CATEGORIES['social']).toBe('social');
    expect(MEDIUM_CATEGORIES['referral']).toBe('referral');
  });
});

// ── AI Medium Values ─────────────────────────────────────────────────────────

describe('AI_MEDIUM_VALUES', () => {
  it('includes ai, chatbot, assistant', () => {
    expect(AI_MEDIUM_VALUES).toContain('ai');
    expect(AI_MEDIUM_VALUES).toContain('chatbot');
    expect(AI_MEDIUM_VALUES).toContain('assistant');
  });
});

// ── Adapter Defaults ─────────────────────────────────────────────────────────

describe('ADAPTER_DEFAULTS', () => {
  it('has sensible default query period', () => {
    expect(ADAPTER_DEFAULTS.QUERY_DAYS).toBe(30);
  });

  it('limits top pages', () => {
    expect(ADAPTER_DEFAULTS.TOP_PAGES_LIMIT).toBe(50);
  });

  it('limits daily rows', () => {
    expect(ADAPTER_DEFAULTS.DAILY_ROWS_LIMIT).toBe(90);
  });
});

// ── Device Types ─────────────────────────────────────────────────────────────

describe('DEVICE_TYPES', () => {
  it('includes desktop, mobile, tablet', () => {
    expect(DEVICE_TYPES).toContain('desktop');
    expect(DEVICE_TYPES).toContain('mobile');
    expect(DEVICE_TYPES).toContain('tablet');
  });

  it('has exactly 3 types', () => {
    expect(DEVICE_TYPES).toHaveLength(3);
  });
});
