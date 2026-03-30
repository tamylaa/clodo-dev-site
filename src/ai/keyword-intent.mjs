/**
 * Keyword Intent Classifier
 *
 * Algorithmically classifies search queries by user intent and business value.
 * Zero API cost — uses linguistic patterns, query structure, and context signals.
 *
 * Intent types:
 *   - transactional: User wants to buy/convert (highest business value)
 *   - commercial:    User is researching before purchase (high value)
 *   - informational: User wants to learn/understand (medium value — builds trust)
 *   - navigational:  User looking for a specific site/page (varies)
 *
 * Each classification includes:
 *   - intent: primary intent category
 *   - confidence: 0-1 confidence score
 *   - businessValue: 1-10 estimated business value
 *   - contentType: recommended content format (listicle, guide, product page, etc.)
 *   - serpFeatures: SERP features likely to appear for this intent
 */

// ── Module-level classification constants ─────────────────────────────

/** Confidence cap — never report more than 95% certainty. */
const CONFIDENCE_CAP = 0.95;

/** Business-value penalty threshold — low-confidence shifts value down. */
const CONFIDENCE_LOW_THRESHOLD = 0.5;

/** Minimum business-value floor after low-confidence adjustment. */
const BV_LOW_FLOOR = 2;

/** Word count at or above which a query is treated as "long-tail". */
const LONG_TAIL_WORD_MIN = 5;

/** Word count at or below which a query is treated as "short / navigational". */
const SHORT_QUERY_MAX_WORDS = 2;

/** Minimum business value a query must have to be considered "high value". */
export const HIGH_VALUE_BV_MIN = 7;

/** Business value per intent category (1–10 scale). */
const BUSINESS_VALUE_MAP = Object.freeze({
  transactional: 9,
  commercial: 7,
  informational: 4,
  navigational: 5,
});

/**
 * Default SERP features expected to appear for each intent category.
 * Used for both pattern-based and hybrid classification.
 */
const SERP_FEATURES_MAP = Object.freeze({
  transactional: ['shopping-ads', 'local-pack', 'site-links'],
  commercial: ['featured-snippet', 'people-also-ask', 'review-stars', 'comparison-table'],
  informational: ['featured-snippet', 'people-also-ask', 'knowledge-panel', 'video-carousel'],
  navigational: ['site-links', 'knowledge-panel', 'twitter-box'],
});

/**
 * Derive the recommended content type for a given intent and signal set.
 * Extracted so both `classifyIntent` and `classifyIntentHybrid` share one definition.
 *
 * @param {string} intent - winning intent category
 * @param {Array}  signals - collected signal objects (each has a `.signal` string)
 * @returns {string} content type slug
 */
function _getContentType(intent, signals) {
  switch (intent) {
    case 'transactional':
      return signals.some((s) => s.signal === 'local-intent')
        ? 'landing-page-local'
        : 'landing-page';
    case 'commercial':
      return signals.some((s) => s.signal === 'comparison') ? 'comparison-page' : 'listicle';
    case 'informational':
      if (signals.some((s) => s.signal === 'definition-seeking')) {
        return 'glossary-entry';
      }
      if (signals.some((s) => s.signal === 'tips-seeking')) {
        return 'listicle';
      }
      return 'guide';
    case 'navigational':
    default:
      return 'brand-page';
  }
}

// ── Public API ──────────────────────────────────────────────────────────

/**
 * Classify a single query's search intent.
 * @param {string} query - The search query
 * @returns {{ intent, confidence, businessValue, contentType, serpFeatures, signals }}
 */
export function classifyIntent(query) {
  if (!query || typeof query !== 'string') {
    return {
      intent: 'informational',
      confidence: 0.3,
      businessValue: 3,
      contentType: 'article',
      serpFeatures: [],
      signals: [],
    };
  }

  const q = query.toLowerCase().trim();
  const words = q.split(/\s+/);
  const wordCount = words.length;

  // Collect all matching signals
  const signals = [];

  // ── Transactional signals ─────────────────────────────────────────
  const transactionalPatterns = [
    {
      pattern: /\b(buy|purchase|order|subscribe|sign\s?up|register|download|get\s+started)\b/,
      weight: 0.9,
      signal: 'purchase-action',
    },
    {
      pattern: /\b(price|pricing|cost|how\s+much|cheap|affordable|budget|expensive)\b/,
      weight: 0.85,
      signal: 'price-inquiry',
    },
    {
      pattern: /\b(deal|discount|coupon|promo|sale|offer|free\s+trial|free\s+shipping)\b/,
      weight: 0.9,
      signal: 'deal-seeking',
    },
    { pattern: /\b(shop|store|cart|checkout|payment)\b/, weight: 0.85, signal: 'shopping-action' },
    {
      pattern: /\b(hire|book|schedule|appointment|consultation|quote)\b/,
      weight: 0.8,
      signal: 'service-booking',
    },
    {
      pattern: /\b(for\s+sale|in\s+stock|available|delivery)\b/,
      weight: 0.8,
      signal: 'availability-check',
    },
    {
      pattern: /\b(near\s+me|open\s+now|hours|location|directions)\b/,
      weight: 0.75,
      signal: 'local-intent',
    },
  ];

  // ── Commercial investigation signals ──────────────────────────────
  const commercialPatterns = [
    {
      pattern: /\b(best|top\s+\d+|top\s+rated|highest\s+rated)\b/,
      weight: 0.85,
      signal: 'best-of-list',
    },
    {
      pattern: /\b(review|reviews|rating|ratings|testimonial)\b/,
      weight: 0.8,
      signal: 'review-seeking',
    },
    {
      pattern: /\b(vs\.?|versus|compared?\s+to|comparison|differ(?:ence|ent))\b/,
      weight: 0.85,
      signal: 'comparison',
    },
    {
      pattern: /\b(alternative|alternatives?\s+to|similar\s+to|like)\b/,
      weight: 0.8,
      signal: 'alternative-seeking',
    },
    {
      pattern: /\b(recommend|suggestion|which\s+(?:one|is)|should\s+i)\b/,
      weight: 0.75,
      signal: 'recommendation-seeking',
    },
    {
      pattern: /\b(pros?\s+(?:and|&)\s+cons?|advantages?|disadvantages?|benefits?|drawbacks?)\b/,
      weight: 0.75,
      signal: 'evaluation',
    },
    {
      pattern: /\b(worth\s+it|reliable|trustworthy|legitimate|legit)\b/,
      weight: 0.7,
      signal: 'trust-evaluation',
    },
  ];

  // ── Navigational signals ──────────────────────────────────────────
  const navigationalPatterns = [
    {
      pattern: /\b(login|log\s+in|sign\s+in|my\s+account|dashboard|portal)\b/,
      weight: 0.9,
      signal: 'site-login',
    },
    {
      pattern: /\b(official\s+(?:site|website|page)|\.com|\.org|\.io)\b/,
      weight: 0.85,
      signal: 'official-site',
    },
    {
      pattern: /\b(contact|support|help\s+center|customer\s+service|about\s+us)\b/,
      weight: 0.7,
      signal: 'support-seeking',
    },
    {
      pattern: /\b(app|extension|plugin|download\s+for)\b/,
      weight: 0.65,
      signal: 'product-navigation',
    },
  ];

  // ── Informational signals ─────────────────────────────────────────
  const informationalPatterns = [
    { pattern: /^(how|what|why|when|where|who|which)\b/, weight: 0.85, signal: 'question-word' },
    {
      pattern: /\b(guide|tutorial|learn|course|training|explained|explanation|101)\b/,
      weight: 0.8,
      signal: 'learning-intent',
    },
    {
      pattern: /\b(tips?|tricks?|hacks?|ideas?|ways?\s+to|steps?\s+to)\b/,
      weight: 0.75,
      signal: 'tips-seeking',
    },
    {
      pattern: /\b(example|examples?|template|sample|checklist)\b/,
      weight: 0.7,
      signal: 'example-seeking',
    },
    {
      pattern: /\b(definition|meaning|what\s+is|what\s+are|difference\s+between)\b/,
      weight: 0.85,
      signal: 'definition-seeking',
    },
    {
      pattern: /\b(history|timeline|evolution|origin|background)\b/,
      weight: 0.7,
      signal: 'background-research',
    },
    {
      pattern: /\b(statistics|stats|data|research|study|survey|report)\b/,
      weight: 0.65,
      signal: 'data-seeking',
    },
    { pattern: /\?$/, weight: 0.6, signal: 'question-mark' },
  ];

  // Score each intent
  const scores = {
    transactional: 0,
    commercial: 0,
    navigational: 0,
    informational: 0,
  };

  for (const { pattern, weight, signal } of transactionalPatterns) {
    if (pattern.test(q)) {
      scores.transactional += weight;
      signals.push({ type: 'transactional', signal, weight });
    }
  }
  for (const { pattern, weight, signal } of commercialPatterns) {
    if (pattern.test(q)) {
      scores.commercial += weight;
      signals.push({ type: 'commercial', signal, weight });
    }
  }
  for (const { pattern, weight, signal } of navigationalPatterns) {
    if (pattern.test(q)) {
      scores.navigational += weight;
      signals.push({ type: 'navigational', signal, weight });
    }
  }
  for (const { pattern, weight, signal } of informationalPatterns) {
    if (pattern.test(q)) {
      scores.informational += weight;
      signals.push({ type: 'informational', signal, weight });
    }
  }

  // ── Query length heuristic ────────────────────────────────────────
  // Long-tail queries tend to be more informational or commercial
  if (wordCount >= LONG_TAIL_WORD_MIN && scores.transactional === 0 && scores.commercial === 0) {
    scores.informational += 0.3;
    signals.push({ type: 'informational', signal: 'long-tail', weight: 0.3 });
  }
  // Very short queries with no other signals are often navigational
  if (wordCount <= SHORT_QUERY_MAX_WORDS && signals.length === 0) {
    scores.navigational += 0.3;
    signals.push({ type: 'navigational', signal: 'short-query', weight: 0.3 });
  }

  // ── Determine winner ──────────────────────────────────────────────
  const entries = Object.entries(scores);
  const maxScore = Math.max(...entries.map(([, v]) => v));

  let intent, confidence;
  if (maxScore === 0) {
    // No signals matched — default to informational
    intent = 'informational';
    confidence = 0.4;
    signals.push({ type: 'informational', signal: 'default-fallback', weight: 0.4 });
  } else {
    intent = entries.find(([, v]) => v === maxScore)[0];
    // Confidence = winner score vs total, capped at CONFIDENCE_CAP
    const totalScore = entries.reduce((s, [, v]) => s + v, 0);
    confidence = Math.min(CONFIDENCE_CAP, maxScore / Math.max(totalScore, 1));
  }

  // ── Business value mapping ────────────────────────────────────────
  let businessValue = BUSINESS_VALUE_MAP[intent];

  // Adjust business value by confidence
  if (confidence < CONFIDENCE_LOW_THRESHOLD) {
    businessValue = Math.max(BV_LOW_FLOOR, businessValue - BV_LOW_FLOOR);
  }

  return {
    intent,
    confidence,
    businessValue,
    contentType: _getContentType(intent, signals),
    serpFeatures: SERP_FEATURES_MAP[intent],
    signals,
  };
}

// ── SERP Feature & Metric Signals (Hybrid Enhancement) ──────────────────

/**
 * SERP-feature-to-intent signal map.
 * When we know which SERP features appear for a query, these nudge the classification.
 */
const SERP_INTENT_SIGNALS = {
  'shopping-ads': { type: 'transactional', weight: 0.7, signal: 'serp-shopping-ads' },
  'local-pack': { type: 'transactional', weight: 0.6, signal: 'serp-local-pack' },
  'product-carousel': { type: 'transactional', weight: 0.65, signal: 'serp-product-carousel' },
  'featured-snippet': { type: 'informational', weight: 0.5, signal: 'serp-featured-snippet' },
  'people-also-ask': { type: 'informational', weight: 0.4, signal: 'serp-paa' },
  'knowledge-panel': { type: 'informational', weight: 0.45, signal: 'serp-knowledge-panel' },
  'video-carousel': { type: 'informational', weight: 0.35, signal: 'serp-video-carousel' },
  'review-stars': { type: 'commercial', weight: 0.5, signal: 'serp-review-stars' },
  'comparison-table': { type: 'commercial', weight: 0.55, signal: 'serp-comparison' },
  'site-links': { type: 'navigational', weight: 0.5, signal: 'serp-sitelinks' },
  'twitter-box': { type: 'navigational', weight: 0.3, signal: 'serp-twitter' },
  'image-pack': { type: 'informational', weight: 0.25, signal: 'serp-image-pack' },
  'top-stories': { type: 'informational', weight: 0.3, signal: 'serp-news' },
  ads: { type: 'transactional', weight: 0.5, signal: 'serp-ads' },
};

/**
 * Classify intent using both regex patterns AND SERP/metric context.
 *
 * @param {string} query — the search query
 * @param {Object} [context] — optional SERP & metric context
 * @param {string[]} [context.serpFeatures] — observed SERP features for this query
 * @param {number}   [context.position]     — avg position (lower = more navigational if branded)
 * @param {number}   [context.ctr]          — click-through rate (0-1)
 * @param {number}   [context.impressions]  — total impressions
 * @returns {{ intent, confidence, businessValue, contentType, serpFeatures, signals }}
 */
export function classifyIntentHybrid(query, context = {}) {
  // Start with the regex-based classification
  const base = classifyIntent(query);

  if (!context || (!context.serpFeatures?.length && context.ctr === undefined)) {
    return base;
  }

  // Clone scores from base signals
  const scores = { transactional: 0, commercial: 0, navigational: 0, informational: 0 };
  const allSignals = [...base.signals];

  for (const s of base.signals) {
    scores[s.type] = (scores[s.type] || 0) + s.weight;
  }

  // ── Add SERP feature signals ──────────────────────────────────────
  if (Array.isArray(context.serpFeatures)) {
    for (const feature of context.serpFeatures) {
      const sig = SERP_INTENT_SIGNALS[feature];
      if (sig) {
        scores[sig.type] = (scores[sig.type] || 0) + sig.weight;
        allSignals.push({ type: sig.type, signal: sig.signal, weight: sig.weight });
      }
    }
  }

  // ── CTR distribution signal ───────────────────────────────────────
  // Very high CTR (>15%) at top positions suggests navigational (branded)
  // Very low CTR (<1%) with high impressions suggests informational (browsing)
  if (typeof context.ctr === 'number' && typeof context.position === 'number') {
    if (context.ctr > 0.15 && context.position <= 3) {
      scores.navigational += 0.4;
      allSignals.push({ type: 'navigational', signal: 'high-ctr-top-position', weight: 0.4 });
    } else if (context.ctr < 0.01 && context.impressions > 500) {
      scores.informational += 0.3;
      allSignals.push({ type: 'informational', signal: 'low-ctr-high-impressions', weight: 0.3 });
    } else if (context.ctr > 0.05 && context.position > 5) {
      // Good CTR despite lower position = strong commercial/transactional interest
      scores.commercial += 0.3;
      allSignals.push({ type: 'commercial', signal: 'high-ctr-low-position', weight: 0.3 });
    }
  }

  // ── Re-determine winner ───────────────────────────────────────────
  const entries = Object.entries(scores);
  const maxScore = Math.max(...entries.map(([, v]) => v));
  const intent = maxScore > 0 ? entries.find(([, v]) => v === maxScore)[0] : 'informational';
  const totalScore = entries.reduce((s, [, v]) => s + v, 0);
  const confidence = Math.min(0.95, maxScore / Math.max(totalScore, 1));

  // Re-derive business value and content type using same maps as base
  const businessValueMap = { transactional: 9, commercial: 7, informational: 4, navigational: 5 };
  let businessValue = businessValueMap[intent];
  if (confidence < 0.5) {
    businessValue = Math.max(2, businessValue - 2);
  }

  const contentTypeMap = {
    transactional: allSignals.some((s) => s.signal === 'local-intent')
      ? 'landing-page-local'
      : 'landing-page',
    commercial: allSignals.some((s) => s.signal === 'comparison') ? 'comparison-page' : 'listicle',
    informational: allSignals.some((s) => s.signal === 'definition-seeking')
      ? 'glossary-entry'
      : allSignals.some((s) => s.signal === 'tips-seeking')
        ? 'listicle'
        : 'guide',
    navigational: 'brand-page',
  };

  const serpFeaturesMap = {
    transactional: ['shopping-ads', 'local-pack', 'site-links'],
    commercial: ['featured-snippet', 'people-also-ask', 'review-stars', 'comparison-table'],
    informational: ['featured-snippet', 'people-also-ask', 'knowledge-panel', 'video-carousel'],
    navigational: ['site-links', 'knowledge-panel', 'twitter-box'],
  };

  return {
    intent,
    confidence,
    businessValue,
    contentType: contentTypeMap[intent],
    serpFeatures: serpFeaturesMap[intent],
    signals: allSignals,
    hybrid: true,
  };
}

/**
 * Classify all queries in a dataset and add intent metadata.
 * Returns enriched data + aggregate intent distribution.
 *
 * @param {Object} consolidatedData - Full consolidated data object
 * @returns {{ intentMap, distribution, highValueQueries, intentMismatches }}
 */
export function classifyAllQueries(consolidatedData) {
  const queries = consolidatedData?.gsc?.queries || [];
  const qpMap = consolidatedData?.gsc?.queryPageMap || [];

  // SERP analysis for hybrid classification — build a lookup
  const serpData = consolidatedData?.serpAnalysis || {};
  const serpByQuery = new Map();
  if (serpData.results) {
    for (const r of serpData.results) {
      if (r.query) {
        serpByQuery.set(r.query, r.features || []);
      }
    }
  }

  // Build intent classification for each query
  const intentMap = {};
  const distribution = { transactional: 0, commercial: 0, informational: 0, navigational: 0 };
  const byValue = [];

  for (const q of queries) {
    // Use hybrid classification when SERP features or metric context are available
    const context = {
      serpFeatures: serpByQuery.get(q.query) || [],
      position: q.position,
      ctr: q.ctr,
      impressions: q.impressions,
    };
    const hasSerpContext = context.serpFeatures.length > 0;
    const classification = hasSerpContext
      ? classifyIntentHybrid(q.query, context)
      : classifyIntent(q.query);
    intentMap[q.query] = {
      ...classification,
      impressions: q.impressions,
      clicks: q.clicks,
      position: q.position,
      ctr: q.ctr,
    };
    distribution[classification.intent]++;
    byValue.push({
      query: q.query,
      ...classification,
      impressions: q.impressions,
      clicks: q.clicks,
      position: q.position,
      ctr: q.ctr,
      // Weighted value = business value × impressions (opportunity sizing)
      weightedValue: classification.businessValue * (q.impressions || 1),
    });
  }

  // Sort by weighted business value (highest opportunity first)
  byValue.sort((a, b) => b.weightedValue - a.weightedValue);

  // Identify high-value queries that are underperforming
  const highValueQueries = byValue
    .filter((q) => q.businessValue >= HIGH_VALUE_BV_MIN && q.position > 5)
    .slice(0, 20);

  // Detect intent mismatches (query intent doesn't match content type)
  const intentMismatches = detectIntentMismatches(qpMap, intentMap, consolidatedData?.contentAudit);

  return {
    intentMap,
    distribution,
    highValueQueries,
    intentMismatches,
    totalClassified: queries.length,
    summary: buildIntentSummary(distribution, highValueQueries, intentMismatches),
  };
}

/**
 * Detect when page content type doesn't match the likely search intent.
 * E.g., a transactional query lands on an informational blog post.
 */
function detectIntentMismatches(qpMap, intentMap, contentAudit) {
  const mismatches = [];
  const auditPages = {};
  if (contentAudit?.pages) {
    for (const p of contentAudit.pages) {
      if (p.url) {
        auditPages[p.url] = p;
      }
    }
  }

  for (const row of qpMap) {
    const intent = intentMap[row.query];
    if (!intent || intent.confidence < 0.6) {
      continue;
    }

    const pageUrl = row.page;
    const pageAudit = auditPages[pageUrl] || auditPages[pageUrl?.replace(/\/$/, '')] || null;
    if (!pageAudit?.elements) {
      continue;
    }

    const el = pageAudit.elements;
    const wordCount = el.wordCount || 0;
    const hasSchema = el.hasSchema;
    const internalLinkCount =
      typeof el.internalLinks === 'number' ? el.internalLinks : el.internalLinks?.length || 0;
    const hasCTA = el.hasCTA || internalLinkCount > 5;

    // Transactional query → should have CTA, short/focused content, schema
    if (intent.intent === 'transactional' && wordCount > 2000 && !hasCTA) {
      mismatches.push({
        query: row.query,
        page: pageUrl,
        intent: intent.intent,
        mismatch: 'transactional-query-informational-page',
        explanation: `"${row.query}" has transactional intent (users want to buy/act) but lands on a long-form page (${wordCount} words) with no clear CTA`,
        fix: 'Add prominent CTA, pricing section, or conversion element above the fold',
        impressions: row.impressions,
        position: row.position,
      });
    }

    // Commercial query → should have comparison structure, review schema
    if (intent.intent === 'commercial' && !hasSchema) {
      mismatches.push({
        query: row.query,
        page: pageUrl,
        intent: intent.intent,
        mismatch: 'commercial-query-no-review-schema',
        explanation: `"${row.query}" has commercial/comparison intent but the page has no structured data (review, product, or comparison schema)`,
        fix: 'Add Review or Product schema. Structure content as comparison table or pros/cons list',
        impressions: row.impressions,
        position: row.position,
      });
    }

    // Informational query → should have comprehensive content
    if (intent.intent === 'informational' && wordCount < 300) {
      mismatches.push({
        query: row.query,
        page: pageUrl,
        intent: intent.intent,
        mismatch: 'informational-query-thin-content',
        explanation: `"${row.query}" has informational intent (users want to learn) but the page has only ${wordCount} words — insufficient depth`,
        fix: 'Expand to 1000+ words with FAQs, examples, step-by-step instructions, and supporting data',
        impressions: row.impressions,
        position: row.position,
      });
    }
  }

  return mismatches.sort((a, b) => (b.impressions || 0) - (a.impressions || 0)).slice(0, 15);
}

/**
 * Build a human-readable intent summary for the AI prompt.
 */
function buildIntentSummary(distribution, highValueQueries, intentMismatches) {
  const total = Object.values(distribution).reduce((s, v) => s + v, 0);
  if (total === 0) {
    return '';
  }

  const parts = [];
  parts.push(`Query intent distribution: ${total} queries classified`);
  for (const [intent, count] of Object.entries(distribution)) {
    if (count > 0) {
      parts.push(`  ${intent}: ${count} (${((count / total) * 100).toFixed(0)}%)`);
    }
  }

  if (highValueQueries.length > 0) {
    parts.push(
      `\n${highValueQueries.length} high-value queries (transactional/commercial) are underperforming:`
    );
    for (const q of highValueQueries.slice(0, 5)) {
      parts.push(
        `  • "${q.query}" [${q.intent}] — pos: ${q.position?.toFixed(1)}, imp: ${q.impressions}, value: ${q.businessValue}/10`
      );
    }
  }

  if (intentMismatches.length > 0) {
    parts.push(`\n⚠ ${intentMismatches.length} intent mismatches detected:`);
    for (const m of intentMismatches.slice(0, 5)) {
      parts.push(`  • "${m.query}" → ${m.mismatch}: ${m.explanation}`);
    }
  }

  return parts.join('\n');
}
