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

// ── Public API ──────────────────────────────────────────────────────────

/**
 * Classify a single query's search intent.
 * @param {string} query - The search query
 * @returns {{ intent, confidence, businessValue, contentType, serpFeatures, signals }}
 */
export function classifyIntent(query) {
  if (!query || typeof query !== 'string') {
    return { intent: 'informational', confidence: 0.3, businessValue: 3, contentType: 'article', serpFeatures: [], signals: [] };
  }

  const q = query.toLowerCase().trim();
  const words = q.split(/\s+/);
  const wordCount = words.length;

  // Collect all matching signals
  const signals = [];

  // ── Transactional signals ─────────────────────────────────────────
  const transactionalPatterns = [
    { pattern: /\b(buy|purchase|order|subscribe|sign\s?up|register|download|get\s+started)\b/, weight: 0.9, signal: 'purchase-action' },
    { pattern: /\b(price|pricing|cost|how\s+much|cheap|affordable|budget|expensive)\b/, weight: 0.85, signal: 'price-inquiry' },
    { pattern: /\b(deal|discount|coupon|promo|sale|offer|free\s+trial|free\s+shipping)\b/, weight: 0.9, signal: 'deal-seeking' },
    { pattern: /\b(shop|store|cart|checkout|payment)\b/, weight: 0.85, signal: 'shopping-action' },
    { pattern: /\b(hire|book|schedule|appointment|consultation|quote)\b/, weight: 0.8, signal: 'service-booking' },
    { pattern: /\b(for\s+sale|in\s+stock|available|delivery)\b/, weight: 0.8, signal: 'availability-check' },
    { pattern: /\b(near\s+me|open\s+now|hours|location|directions)\b/, weight: 0.75, signal: 'local-intent' }
  ];

  // ── Commercial investigation signals ──────────────────────────────
  const commercialPatterns = [
    { pattern: /\b(best|top\s+\d+|top\s+rated|highest\s+rated)\b/, weight: 0.85, signal: 'best-of-list' },
    { pattern: /\b(review|reviews|rating|ratings|testimonial)\b/, weight: 0.8, signal: 'review-seeking' },
    { pattern: /\b(vs\.?|versus|compared?\s+to|comparison|differ(?:ence|ent))\b/, weight: 0.85, signal: 'comparison' },
    { pattern: /\b(alternative|alternatives?\s+to|similar\s+to|like)\b/, weight: 0.8, signal: 'alternative-seeking' },
    { pattern: /\b(recommend|suggestion|which\s+(?:one|is)|should\s+i)\b/, weight: 0.75, signal: 'recommendation-seeking' },
    { pattern: /\b(pros?\s+(?:and|&)\s+cons?|advantages?|disadvantages?|benefits?|drawbacks?)\b/, weight: 0.75, signal: 'evaluation' },
    { pattern: /\b(worth\s+it|reliable|trustworthy|legitimate|legit)\b/, weight: 0.7, signal: 'trust-evaluation' }
  ];

  // ── Navigational signals ──────────────────────────────────────────
  const navigationalPatterns = [
    { pattern: /\b(login|log\s+in|sign\s+in|my\s+account|dashboard|portal)\b/, weight: 0.9, signal: 'site-login' },
    { pattern: /\b(official\s+(?:site|website|page)|\.com|\.org|\.io)\b/, weight: 0.85, signal: 'official-site' },
    { pattern: /\b(contact|support|help\s+center|customer\s+service|about\s+us)\b/, weight: 0.7, signal: 'support-seeking' },
    { pattern: /\b(app|extension|plugin|download\s+for)\b/, weight: 0.65, signal: 'product-navigation' }
  ];

  // ── Informational signals ─────────────────────────────────────────
  const informationalPatterns = [
    { pattern: /^(how|what|why|when|where|who|which)\b/, weight: 0.85, signal: 'question-word' },
    { pattern: /\b(guide|tutorial|learn|course|training|explained|explanation|101)\b/, weight: 0.8, signal: 'learning-intent' },
    { pattern: /\b(tips?|tricks?|hacks?|ideas?|ways?\s+to|steps?\s+to)\b/, weight: 0.75, signal: 'tips-seeking' },
    { pattern: /\b(example|examples?|template|sample|checklist)\b/, weight: 0.7, signal: 'example-seeking' },
    { pattern: /\b(definition|meaning|what\s+is|what\s+are|difference\s+between)\b/, weight: 0.85, signal: 'definition-seeking' },
    { pattern: /\b(history|timeline|evolution|origin|background)\b/, weight: 0.7, signal: 'background-research' },
    { pattern: /\b(statistics|stats|data|research|study|survey|report)\b/, weight: 0.65, signal: 'data-seeking' },
    { pattern: /\?$/, weight: 0.6, signal: 'question-mark' }
  ];

  // Score each intent
  const scores = {
    transactional: 0,
    commercial: 0,
    navigational: 0,
    informational: 0
  };

  for (const { pattern, weight, signal } of transactionalPatterns) {
    if (pattern.test(q)) { scores.transactional += weight; signals.push({ type: 'transactional', signal, weight }); }
  }
  for (const { pattern, weight, signal } of commercialPatterns) {
    if (pattern.test(q)) { scores.commercial += weight; signals.push({ type: 'commercial', signal, weight }); }
  }
  for (const { pattern, weight, signal } of navigationalPatterns) {
    if (pattern.test(q)) { scores.navigational += weight; signals.push({ type: 'navigational', signal, weight }); }
  }
  for (const { pattern, weight, signal } of informationalPatterns) {
    if (pattern.test(q)) { scores.informational += weight; signals.push({ type: 'informational', signal, weight }); }
  }

  // ── Query length heuristic ────────────────────────────────────────
  // Long-tail queries (4+ words) tend to be more informational or commercial
  if (wordCount >= 5 && scores.transactional === 0 && scores.commercial === 0) {
    scores.informational += 0.3;
    signals.push({ type: 'informational', signal: 'long-tail', weight: 0.3 });
  }
  // Very short queries (1-2 words) with no other signals are often navigational
  if (wordCount <= 2 && signals.length === 0) {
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
    // Confidence = winner score vs total, capped at 0.95
    const totalScore = entries.reduce((s, [, v]) => s + v, 0);
    confidence = Math.min(0.95, maxScore / Math.max(totalScore, 1));
  }

  // ── Business value mapping ────────────────────────────────────────
  const businessValueMap = {
    transactional: 9,
    commercial: 7,
    informational: 4,
    navigational: 5
  };
  let businessValue = businessValueMap[intent];

  // Adjust business value by confidence
  if (confidence < 0.5) {businessValue = Math.max(2, businessValue - 2);}

  // ── Recommended content type ──────────────────────────────────────
  const contentTypeMap = {
    transactional: signals.some(s => s.signal === 'local-intent') ? 'landing-page-local' : 'landing-page',
    commercial: signals.some(s => s.signal === 'comparison') ? 'comparison-page' : 'listicle',
    informational: signals.some(s => s.signal === 'definition-seeking') ? 'glossary-entry' :
                   signals.some(s => s.signal === 'tips-seeking') ? 'listicle' : 'guide',
    navigational: 'brand-page'
  };
  const contentType = contentTypeMap[intent];

  // ── Expected SERP features ────────────────────────────────────────
  const serpFeaturesMap = {
    transactional: ['shopping-ads', 'local-pack', 'site-links'],
    commercial: ['featured-snippet', 'people-also-ask', 'review-stars', 'comparison-table'],
    informational: ['featured-snippet', 'people-also-ask', 'knowledge-panel', 'video-carousel'],
    navigational: ['site-links', 'knowledge-panel', 'twitter-box']
  };
  const serpFeatures = serpFeaturesMap[intent];

  return { intent, confidence, businessValue, contentType, serpFeatures, signals };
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

  // Build intent classification for each query
  const intentMap = {};
  const distribution = { transactional: 0, commercial: 0, informational: 0, navigational: 0 };
  const byValue = [];

  for (const q of queries) {
    const classification = classifyIntent(q.query);
    intentMap[q.query] = {
      ...classification,
      impressions: q.impressions,
      clicks: q.clicks,
      position: q.position,
      ctr: q.ctr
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
      weightedValue: classification.businessValue * (q.impressions || 1)
    });
  }

  // Sort by weighted business value (highest opportunity first)
  byValue.sort((a, b) => b.weightedValue - a.weightedValue);

  // Identify high-value queries that are underperforming
  const highValueQueries = byValue
    .filter(q => q.businessValue >= 7 && q.position > 5)
    .slice(0, 20);

  // Detect intent mismatches (query intent doesn't match content type)
  const intentMismatches = detectIntentMismatches(qpMap, intentMap, consolidatedData?.contentAudit);

  return {
    intentMap,
    distribution,
    highValueQueries,
    intentMismatches,
    totalClassified: queries.length,
    summary: buildIntentSummary(distribution, highValueQueries, intentMismatches)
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
      if (p.url) {auditPages[p.url] = p;}
    }
  }

  for (const row of qpMap) {
    const intent = intentMap[row.query];
    if (!intent || intent.confidence < 0.6) {continue;}

    const pageUrl = row.page;
    const pageAudit = auditPages[pageUrl] || auditPages[pageUrl?.replace(/\/$/, '')] || null;
    if (!pageAudit?.elements) {continue;}

    const el = pageAudit.elements;
    const wordCount = el.wordCount || 0;
    const hasSchema = el.hasSchema;
    const internalLinkCount = typeof el.internalLinks === 'number'
      ? el.internalLinks
      : (el.internalLinks?.length || 0);
    const hasCTA = el.hasCTA || (internalLinkCount > 5);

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
        position: row.position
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
        position: row.position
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
        position: row.position
      });
    }
  }

  return mismatches
    .sort((a, b) => (b.impressions || 0) - (a.impressions || 0))
    .slice(0, 15);
}

/**
 * Build a human-readable intent summary for the AI prompt.
 */
function buildIntentSummary(distribution, highValueQueries, intentMismatches) {
  const total = Object.values(distribution).reduce((s, v) => s + v, 0);
  if (total === 0) {return '';}

  const parts = [];
  parts.push(`Query intent distribution: ${total} queries classified`);
  for (const [intent, count] of Object.entries(distribution)) {
    if (count > 0) {
      parts.push(`  ${intent}: ${count} (${((count / total) * 100).toFixed(0)}%)`);
    }
  }

  if (highValueQueries.length > 0) {
    parts.push(`\n${highValueQueries.length} high-value queries (transactional/commercial) are underperforming:`);
    for (const q of highValueQueries.slice(0, 5)) {
      parts.push(`  • "${q.query}" [${q.intent}] — pos: ${q.position?.toFixed(1)}, imp: ${q.impressions}, value: ${q.businessValue}/10`);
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
