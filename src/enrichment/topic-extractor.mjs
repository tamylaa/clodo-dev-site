/**
 * Topic Extractor — Zero-API-cost content topic analysis.
 *
 * Extracts topics from HTML content using n-gram frequency analysis,
 * heading/title signal boosting, and TF weighting.  Produces:
 *
 *   1. **Covered topics** — what the page is about (shown fully in L1).
 *   2. **Missing topics**  — related terms competitors likely cover
 *      (creates the curiosity gap for L2 GSC connect).
 *   3. **Visibility competitiveness** — heuristic for impression estimates.
 *
 * No AI API calls.  Uses statistical NLP only (viable on edge Workers).
 *
 * @module enrichment/topic-extractor
 */

import {
  STOP_WORDS,
  TOPIC_MIN_FREQUENCY,
  TOPIC_MAX_COUNT,
  VISIBILITY_POTENTIAL,
} from '../config/audit-constants.mjs';

// ── Public API ──────────────────────────────────────────────────────────

/**
 * Extract topics and compute visibility potential from page HTML.
 *
 * @param {string} html        — Raw page HTML.
 * @param {string} url         — The page URL (for domain extraction).
 * @param {{ entities?: Array<{text: string, type: string, confidence: number}> }} [options]
 *        — Optional NER entities to seed/boost topic extraction.
 * @returns {TopicResult}
 *
 * @typedef {Object} TopicResult
 * @property {Topic[]}  topics         — Extracted topics, ranked by relevance.
 * @property {Topic[]}  missingTopics  — Related topics the page doesn't cover.
 * @property {string}   primaryTopic   — Best single-phrase summary of page topic.
 * @property {string}   competitiveness — 'low' | 'medium' | 'high'.
 * @property {{ min: number, max: number, label: string }} potential
 *           — Estimated monthly impression range.
 */
export function extractTopics(html, url, options = {}) {
  // ── 1. Extract text layers ────────────────────────────────────────
  const title = extractTitle(html);
  const h1 = extractHeadings(html, 'h1');
  const h2 = extractHeadings(html, 'h2');
  const metaDesc = extractMetaDescription(html);
  const bodyText = stripToText(html);

  // ── 2. Tokenise & build n-gram frequencies ────────────────────────
  const uniFreq = buildFrequencies(bodyText, 1);
  const biFreq = buildFrequencies(bodyText, 2);
  const triFreq = buildFrequencies(bodyText, 3);

  const wordCount = bodyText.split(/\s+/).filter((w) => w.length > 0).length;
  const minCount = Math.max(2, Math.floor(wordCount * TOPIC_MIN_FREQUENCY));

  // ── 3. Score candidates ───────────────────────────────────────────
  /** @type {Map<string, number>} term → score */
  const candidates = new Map();

  // Unigrams (single meaningful words)
  for (const [term, count] of uniFreq) {
    if (count < minCount) {
      continue;
    }
    if (term.length < 4) {
      continue;
    } // skip short words
    if (STOP_WORDS.has(term)) {
      continue;
    }
    candidates.set(term, count);
  }

  // Bigrams (two-word phrases — often the most topical)
  for (const [term, count] of biFreq) {
    if (count < Math.max(2, minCount / 2)) {
      continue;
    }
    const words = term.split(' ');
    if (words.some((w) => STOP_WORDS.has(w) && w.length < 4)) {
      continue;
    }
    candidates.set(term, count * 2); // bigrams get 2× weight
  }

  // Trigrams (three-word phrases — very specific)
  for (const [term, count] of triFreq) {
    if (count < 2) {
      continue;
    }
    const words = term.split(' ');
    // At most one stop word allowed in trigrams
    if (words.filter((w) => STOP_WORDS.has(w)).length > 1) {
      continue;
    }
    candidates.set(term, count * 3);
  }

  // ── 4. Boost terms appearing in title/headings ────────────────────
  const titleTerms = new Set(tokenise(title));
  const h1Terms = new Set(h1.flatMap(tokenise));
  const h2Terms = new Set(h2.flatMap(tokenise));
  const descTerms = new Set(tokenise(metaDesc));

  for (const [term, score] of candidates) {
    let boost = 0;
    const termWords = term.split(' ');
    if (termWords.some((w) => titleTerms.has(w))) {
      boost += 10;
    }
    if (termWords.some((w) => h1Terms.has(w))) {
      boost += 8;
    }
    if (termWords.some((w) => h2Terms.has(w))) {
      boost += 5;
    }
    if (termWords.some((w) => descTerms.has(w))) {
      boost += 4;
    }
    if (boost > 0) {
      candidates.set(term, score + boost);
    }
  }

  // ── 4b. Boost / inject NER entity seeds ───────────────────────────
  const entities = options?.entities;
  if (Array.isArray(entities) && entities.length > 0) {
    for (const entity of entities) {
      const text = (entity.text || '').toLowerCase().trim();
      if (!text || text.length < 3) {
        continue;
      }
      const tokens = text.split(/\s+/);
      // Boost existing candidates that overlap with entity text
      let matched = false;
      for (const [term, score] of candidates) {
        const termWords = term.split(' ');
        if (tokens.some((t) => termWords.includes(t))) {
          candidates.set(term, score + 6);
          matched = true;
        }
      }
      // Inject entity as a new candidate if not already present
      if (!matched && !candidates.has(text)) {
        candidates.set(text, 6);
      }
    }
  }

  // ── 5. Rank and cap ───────────────────────────────────────────────
  const ranked = [...candidates.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, TOPIC_MAX_COUNT)
    .map(([term, score]) => ({
      term,
      score,
      inTitle: titleTerms.has(term) || term.split(' ').some((w) => titleTerms.has(w)),
      inHeadings:
        h1Terms.has(term) ||
        h2Terms.has(term) ||
        term.split(' ').some((w) => h1Terms.has(w) || h2Terms.has(w)),
    }));

  // ── 6. Generate "missing topics" ──────────────────────────────────
  const missing = generateMissingTopics(ranked, bodyText);

  // ── 7. Competitiveness heuristic ──────────────────────────────────
  const competitiveness = estimateCompetitiveness(ranked, wordCount, h2.length);
  const potential = VISIBILITY_POTENTIAL[competitiveness];

  // ── 8. Primary topic ──────────────────────────────────────────────
  const primaryTopic = ranked.length > 0 ? ranked[0].term : (title || '').toLowerCase();

  return {
    topics: ranked,
    missingTopics: missing,
    primaryTopic,
    competitiveness,
    potential,
  };
}

// ── Text Extraction ─────────────────────────────────────────────────────

function extractTitle(html) {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? m[1].replace(/\s+/g, ' ').trim() : '';
}

function extractHeadings(html, tag) {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'gi');
  const results = [];
  for (const m of html.matchAll(re)) {
    const text = m[1]
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (text) {
      results.push(text);
    }
  }
  return results;
}

function extractMetaDescription(html) {
  const m =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["'][^>]*>/i) ||
    html.match(/<meta[^>]+content=["']([\s\S]*?)["'][^>]+name=["']description["'][^>]*>/i);
  return m ? m[1].trim() : '';
}

function stripToText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<nav[\s\S]*?<\/nav>/gi, '') // skip navigation
    .replace(/<footer[\s\S]*?<\/footer>/gi, '') // skip footer
    .replace(/<header[\s\S]*?<\/header>/gi, '') // skip header
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

// ── Tokenisation & Frequency Analysis ───────────────────────────────────

function tokenise(text) {
  if (!text) {
    return [];
  }
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
}

/**
 * Build n-gram frequency map from text.
 * @param {string} text  — Lowercased body text.
 * @param {number} n     — 1 for unigrams, 2 for bigrams, 3 for trigrams.
 * @returns {Map<string, number>}
 */
function buildFrequencies(text, n) {
  const words = text
    .replace(/[^a-z0-9\s-]/g, '')
    .split(/\s+/)
    .filter((w) => w.length > 1);

  /** @type {Map<string, number>} */
  const freq = new Map();
  for (let i = 0; i <= words.length - n; i++) {
    const gram = words.slice(i, i + n).join(' ');
    freq.set(gram, (freq.get(gram) || 0) + 1);
  }
  return freq;
}

// ── Missing Topics (Related Terms) ──────────────────────────────────────

/**
 * Common topic-relationship patterns.
 * Each entry maps a seed term to related terms a well-optimised page
 * would typically also cover.  This is a static heuristic — imperfect
 * but creates the right curiosity gap for the information ladder.
 */
const TOPIC_RELATIONS = Object.freeze({
  // Tech
  seo: [
    'search engine optimization',
    'organic traffic',
    'keyword research',
    'serp',
    'crawlability',
    'indexing',
  ],
  api: ['rest', 'graphql', 'authentication', 'rate limiting', 'webhook', 'sdk'],
  cloud: ['serverless', 'cdn', 'latency', 'edge computing', 'containers', 'microservices'],
  'machine learning': [
    'neural network',
    'training data',
    'inference',
    'model',
    'deep learning',
    'nlp',
  ],
  ai: ['artificial intelligence', 'machine learning', 'automation', 'prompt', 'llm', 'generative'],
  saas: ['subscription', 'churn', 'mrr', 'onboarding', 'retention', 'pricing'],
  ecommerce: [
    'conversion rate',
    'checkout',
    'cart abandonment',
    'product page',
    'inventory',
    'upsell',
  ],
  marketing: [
    'content marketing',
    'email marketing',
    'social media',
    'brand awareness',
    'lead generation',
    'analytics',
  ],
  security: [
    'encryption',
    'authentication',
    'vulnerability',
    'firewall',
    'compliance',
    'zero trust',
  ],
  performance: ['page speed', 'core web vitals', 'ttfb', 'lazy loading', 'caching', 'cdn'],
  design: ['user experience', 'ui', 'accessibility', 'responsive', 'typography', 'color theory'],
  analytics: ['tracking', 'dashboard', 'metrics', 'kpi', 'reporting', 'data visualization'],
  devops: ['ci cd', 'deployment', 'monitoring', 'infrastructure', 'kubernetes', 'docker'],
  database: ['sql', 'nosql', 'indexing', 'query optimization', 'migration', 'replication'],
  startup: ['mvp', 'product market fit', 'fundraising', 'growth', 'lean', 'traction'],
  content: [
    'blog',
    'copywriting',
    'editorial calendar',
    'evergreen content',
    'content strategy',
    'topic cluster',
  ],
  // Business
  pricing: [
    'freemium',
    'tiered pricing',
    'annual discount',
    'enterprise',
    'value proposition',
    'roi',
  ],
  productivity: [
    'automation',
    'workflow',
    'time management',
    'collaboration',
    'project management',
    'tools',
  ],
  leadership: [
    'management',
    'team building',
    'culture',
    'decision making',
    'delegation',
    'mentoring',
  ],
});

/**
 * Generate "missing topics" — related terms the page probably should cover
 * but doesn't mention.
 */
function generateMissingTopics(coveredTopics, bodyText) {
  const coveredTerms = new Set(coveredTopics.map((t) => t.term));
  const bodyLower = bodyText.toLowerCase();

  /** @type {Topic[]} */
  const missing = [];

  for (const covered of coveredTopics) {
    const termWords = covered.term.split(' ');
    for (const word of termWords) {
      const related = TOPIC_RELATIONS[word];
      if (!related) {
        continue;
      }
      for (const rel of related) {
        // Only suggest if not already mentioned on the page
        if (!bodyLower.includes(rel) && !coveredTerms.has(rel)) {
          missing.push({
            term: rel,
            score: covered.score * 0.6,
            inTitle: false,
            inHeadings: false,
          });
          coveredTerms.add(rel); // prevent duplicates
        }
      }
    }
  }

  // Cap at 8 and sort by score
  return missing.sort((a, b) => b.score - a.score).slice(0, 8);
}

// ── Competitiveness Heuristic ───────────────────────────────────────────

/**
 * Estimate topic competitiveness based on content signals.
 * Heuristic — NOT accurate.  Goal: create a directional teaser.
 *
 * @param {Topic[]} topics
 * @param {number} wordCount
 * @param {number} h2Count
 * @returns {'low' | 'medium' | 'high'}
 */
function estimateCompetitiveness(topics, wordCount, h2Count) {
  let signal = 0;

  // Long-form content suggests competitive topic
  if (wordCount > 2000) {
    signal += 2;
  } else if (wordCount > 800) {
    signal += 1;
  }

  // Many subheadings = structured content = competitive topic
  if (h2Count > 5) {
    signal += 2;
  } else if (h2Count > 2) {
    signal += 1;
  }

  // Multi-word topics tend to be more niche (less competitive)
  const avgTermWords =
    topics.length > 0
      ? topics.reduce((sum, t) => sum + t.term.split(' ').length, 0) / topics.length
      : 1;
  if (avgTermWords > 2.5) {
    signal -= 1;
  } // long-tail = niche

  // Many distinct topics = broad coverage = competitive space
  if (topics.length > 8) {
    signal += 1;
  }

  // Check if any topics match high-competition seed terms
  const highCompTerms = new Set([
    'seo',
    'marketing',
    'ai',
    'ecommerce',
    'saas',
    'cloud',
    'analytics',
  ]);
  if (topics.some((t) => t.term.split(' ').some((w) => highCompTerms.has(w)))) {
    signal += 1;
  }

  if (signal >= 4) {
    return 'high';
  }
  if (signal >= 2) {
    return 'medium';
  }
  return 'low';
}

// ── Exports for testing ─────────────────────────────────────────────────

export { buildFrequencies, generateMissingTopics, estimateCompetitiveness, tokenise, stripToText };
