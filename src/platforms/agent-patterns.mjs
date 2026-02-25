/**
 * Agent & Traffic Source Detection Patterns
 *
 * Centralizes the AI-agent, social media, search engine, and medium
 * classification patterns used by all platform adapters. Having a single
 * source of truth ensures consistent detection across Firebase/GA4,
 * Vercel, Netlify, and Cloudflare adapters.
 *
 * When a new AI product launches (e.g. a new ChatGPT competitor),
 * add it here ONCE and all adapters detect it automatically.
 *
 * @module platforms/agent-patterns
 */

// ═══════════════════════════════════════════════════════════════════════════
// AI / AGENT REFERRER PATTERNS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Known AI agent referrer domain fragments.
 * Matched via `source.includes(pattern)` — so 'openai' matches
 * 'chat.openai.com', 'platform.openai.com', etc.
 *
 * Superset of all adapters' individual lists (34 entries).
 * @type {readonly string[]}
 */
export const AI_AGENT_SOURCES = Object.freeze([
  // OpenAI family
  'chatgpt', 'openai', 'chat.openai', 'searchgpt',
  // Anthropic
  'claude', 'anthropic',
  // Google AI
  'bard', 'bard.google', 'gemini', 'gemini.google',
  // Microsoft
  'copilot', 'copilot.microsoft', 'bing-copilot',
  // Perplexity
  'perplexity', 'perplexity.ai',
  // Other AI search engines
  'you.com', 'you',
  'phind', 'phind.com',
  'kagi', 'kagi.com',
  'brave-search', 'brave',
  'neeva',
  'andi', 'andi.search',
  'arc-search',
  // AI assistants / chat platforms
  'poe', 'poe.com',
  'meta.ai',
  'pi.ai',
  'huggingchat',
  // AI content platforms
  'writesonic',
  'jasper', 'jasper.ai',
]);

/**
 * GA4-specific medium values indicating AI/agent traffic.
 * Used by Firebase/GA4 adapter which has source+medium pairs.
 * @type {readonly string[]}
 */
export const AI_MEDIUM_VALUES = Object.freeze([
  'ai', 'chatbot', 'assistant',
]);

// ═══════════════════════════════════════════════════════════════════════════
// SOCIAL MEDIA PATTERNS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Known social media referrer domain fragments.
 * @type {readonly string[]}
 */
export const SOCIAL_SOURCES = Object.freeze([
  'facebook', 'twitter', 'x.com', 'linkedin', 'reddit',
  'instagram', 'tiktok', 'youtube', 'pinterest', 'threads',
]);

// ═══════════════════════════════════════════════════════════════════════════
// SEARCH ENGINE PATTERNS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Known search engine referrer domain fragments.
 * @type {readonly string[]}
 */
export const SEARCH_ENGINE_SOURCES = Object.freeze([
  'google.', 'bing.com', 'yahoo.', 'duckduckgo', 'baidu.',
]);

// ═══════════════════════════════════════════════════════════════════════════
// MEDIUM CLASSIFICATION (GA4-specific)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * GA4 medium values mapped to traffic categories.
 * @type {Readonly<Record<string, string>>}
 */
export const MEDIUM_CATEGORIES = Object.freeze({
  'organic':        'organic',
  'organic-search': 'organic',
  '(none)':         'direct',
  'cpc':            'paid',
  'ppc':            'paid',
  'paid':           'paid',
  'email':          'email',
  'newsletter':     'email',
  'social':         'social',
  'referral':       'referral',
});

// ═══════════════════════════════════════════════════════════════════════════
// DEVICE TYPES
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Recognized device categories from analytics platforms.
 * @type {readonly string[]}
 */
export const DEVICE_TYPES = Object.freeze([
  'desktop', 'mobile', 'tablet',
]);

// ═══════════════════════════════════════════════════════════════════════════
// ADAPTER QUERY DEFAULTS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Default configuration values shared across all adapters.
 * @type {Readonly<Record<string, number>>}
 */
export const ADAPTER_DEFAULTS = Object.freeze({
  /** Default lookback period in days */
  QUERY_DAYS:           30,
  /** Max rows for top-pages queries */
  TOP_PAGES_LIMIT:      50,
  /** Max rows for traffic-source queries */
  TRAFFIC_SOURCES_LIMIT: 100,
  /** Max rows for events queries */
  TOP_EVENTS_LIMIT:     30,
  /** Max daily time-series rows */
  DAILY_ROWS_LIMIT:     90,
});

// ═══════════════════════════════════════════════════════════════════════════
// HELPER: Classify referrer/source against patterns
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Check if a lowercase source string matches any AI agent pattern.
 * @param {string} source — Lowercase referrer/source string
 * @returns {boolean}
 */
export function isAiAgentSource(source) {
  return AI_AGENT_SOURCES.some(p => source.includes(p));
}

/**
 * Check if a lowercase source matches a social media pattern.
 * @param {string} source
 * @returns {boolean}
 */
export function isSocialSource(source) {
  return SOCIAL_SOURCES.some(p => source.includes(p));
}

/**
 * Check if a lowercase source matches a search engine pattern.
 * @param {string} source
 * @returns {boolean}
 */
export function isSearchEngineSource(source) {
  return SEARCH_ENGINE_SOURCES.some(p => source.includes(p));
}
