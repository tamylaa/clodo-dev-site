/**
 * Insight Constants — Thresholds, effort baselines, reversibility labels,
 * and confidence computation for the insight pipeline.
 *
 * Centralises all hardcoded values previously scattered across
 * insight-engine, insight-site-wide, and insight-competitive modules.
 *
 * @module config/insight-constants
 */

// ── Industry-Average CTR by Position ─────────────────────────────────────
// Source: industry aggregates — labelled as estimates in UI.
// Keys are SERP position (1-based); values are decimal CTR.
export const CTR_BENCHMARKS = Object.freeze({
  1: 0.28,
  2: 0.15,
  3: 0.11,
  4: 0.08,
  5: 0.06,
  6: 0.05,
  7: 0.04,
  8: 0.03,
  9: 0.03,
  10: 0.02,
  15: 0.005,
  20: 0.002,
});

// ── Effort Baselines (minutes per page by task category) ─────────────────
// Used to compute effort from issue complexity instead of hardcoding.
export const EFFORT_BASELINES = Object.freeze({
  /** Title rewrite — straightforward text change */
  titleRewrite: 5,
  /** Meta description write/rewrite */
  descriptionRewrite: 5,
  /** JSON-LD schema addition (copy-paste ready markup) */
  schemaAdd: 8,
  /** Image alt-text fix (per image) */
  imageAltFix: 2,
  /** Content expansion writing (per 100 words) */
  contentWriting: 15,
  /** Internal link addition (per link) */
  internalLink: 3,
  /** H1 / heading structure fix */
  headingFix: 5,
  /** Open Graph tag addition */
  ogTagAdd: 5,
  /** CTA addition / improvement */
  ctaAdd: 10,
  /** Canonical tag addition */
  canonicalAdd: 3,
  /** Viewport / mobile fix */
  viewportFix: 3,
  /** External link addition */
  externalLink: 3,
  /** Content audit / page scan review */
  pageReview: 10,
  /** Intent mismatch — hero/CTA overhaul */
  intentRewrite: 30,
  /** Full page overhaul (multiple issues) */
  fullOverhaul: 60,
  /** Investigation / analysis task */
  investigation: 20,
  /** URL re-indexing request */
  reindexRequest: 5,
  /** Migration redirect audit (per URL) */
  redirectAudit: 5,
  /** A/B test review and decision */
  experimentReview: 10,
});

// ── Reversibility Labels ─────────────────────────────────────────────────
// Context-aware labels — different task types have different risk profiles.
export const REVERSIBILITY = Object.freeze({
  /** Title/desc changes — trivially undoable */
  snippet: '✓ Easily reversible — you can revert title or description changes anytime',
  /** Schema/structured data — additive, no risk */
  schema: '✓ Additive change — adding schema never harms existing rankings',
  /** Content expansion — can be trimmed back */
  content: '✓ Reversible — expanded content can be trimmed or reverted via version control',
  /** Internal linking — additive */
  linking: '✓ Low risk — internal links are additive and easy to remove',
  /** Technical fixes (canonical, viewport) — may affect crawling */
  technical: '⚠ Mostly reversible — test with Google URL Inspection after changing',
  /** Indexing changes — can affect visibility */
  indexing: '⚠ Partially reversible — re-indexing may take 1–2 weeks after changes',
  /** Generic fallback */
  default: '✓ Changes can be reverted if needed',
});

// ── Insight Taxonomy — maps detector `type` → user-facing `category` ────
// Used by insights-engine post-processing and action-view grouping/filtering.
export const INSIGHT_TAXONOMY = Object.freeze({
  // Technical
  'technical-integrity': 'technical',
  'index-quality': 'technical',
  'sitemap-health': 'technical',
  'cwv-root-cause': 'technical',
  'render-parity': 'technical',
  'platform-readiness': 'technical',

  // Content
  'thin-content': 'content',
  'content-decay': 'content',
  'content-freshness': 'content',
  'ai-content-detection': 'content',

  // Keywords
  cannibalization: 'keywords',
  'semantic-cannibalization': 'keywords',
  'quick-win': 'keywords',
  'brand-split': 'keywords',
  'emd-risk': 'keywords',

  // Authority
  'entity-authority': 'authority',
  'eeat-score': 'authority',
  'topical-authority': 'authority',
  'factual-contradiction': 'authority',
  'link-graph': 'authority',

  // SERP
  'search-appearance': 'serp',
  'serp-ownership': 'serp',
  'ownership-deterioration': 'serp',
  'ownership-momentum': 'serp',
  'snippet-steal': 'serp',
  'serp-preview': 'serp',

  // Answer Engine Optimization
  'paa-extraction': 'aeo',
  'answer-conciseness': 'aeo',
  'answer-templates': 'aeo',
  'paa-topic-clusters': 'aeo',
  'voice-search': 'aeo',
  'knowledge-panel': 'aeo',
  'voice-readiness': 'aeo',

  // AI Optimization
  'ai-crawl-compliance': 'ai_optimization',
  'ai-citation-provenance': 'ai_optimization',
  'llm-citation': 'ai_optimization',
  'brand-mentions': 'ai_optimization',
  'ai-overview-citation': 'ai_optimization',
  'conversational-query': 'ai_optimization',

  // International
  hreflang: 'international',
  'local-seo': 'international',
  'vernacular-intent-gap': 'international',

  // Monitoring
  'disappearing-pages': 'monitoring',
  'seo-experiment': 'monitoring',
  'migration-tracker': 'monitoring',
  'data-freshness': 'monitoring',
  'cross-signal': 'monitoring',

  // Image SEO
  'image-seo': 'content',
});

/** Human-readable labels for each taxonomy category. */
export const INSIGHT_CATEGORY_LABELS = Object.freeze({
  technical: 'Technical',
  content: 'Content',
  keywords: 'Keywords',
  authority: 'Authority',
  serp: 'SERP',
  aeo: 'Answer Engine',
  ai_optimization: 'AI Optimization',
  international: 'International',
  monitoring: 'Monitoring',
});

/**
 * Resolve the taxonomy category for an insight type.
 * @param {string} type - The insight detector type (e.g. 'cannibalization')
 * @returns {string} Category key (e.g. 'keywords'), or 'general' as fallback
 */
export function resolveInsightCategory(type) {
  return INSIGHT_TAXONOMY[type] || 'general';
}

// ── Confidence Computation ───────────────────────────────────────────────

/**
 * Compute data-driven confidence score for an insight.
 * Replaces all hardcoded '80%' / '65%' strings with a score derived
 * from actual data quality signals.
 *
 * @param {Object} signals
 * @param {number} [signals.impressions]       - Total impressions across affected pages
 * @param {number} [signals.pageCount]         - Number of affected pages
 * @param {number} [signals.scannedPages]      - Number of pages with content audit data
 * @param {number} [signals.keywordCount]      - Number of keywords driving the insight
 * @param {number} [signals.dataAgeDays]       - Age of the underlying data in days
 * @param {boolean} [signals.hasContentAudit]  - Whether page scan data exists
 * @param {string}  [signals.category]         - Insight category for base adjustment
 * @returns {{ score: number, label: string, percent: string }}
 */
export function computeConfidence(signals = {}) {
  const {
    impressions = 0,
    pageCount = 0,
    scannedPages = 0,
    keywordCount = 0,
    dataAgeDays = 0,
    hasContentAudit = false,
    category = 'default',
  } = signals;

  // Base score by category (some insight types are inherently more certain)
  const categoryBase = {
    'page1-keywords': 70, // We KNOW they rank page 1 with zero clicks — very clear signal
    'ctr-crisis': 65, // Clear CTR gap, but root cause less certain
    'critical-pages': 55, // Multi-signal aggregation — inherently noisier
    'striking-distance': 50, // Position change is harder to guarantee
    declining: 45, // Trend data can reverse
    schema: 75, // Binary: has schema or doesn't — very clear
    images: 70, // Binary: alt-text missing or not
    'content-depth': 55, // Word count is a rough proxy for quality
    'internal-linking': 60, // Link count is measurable, impact less clear
    technical: 70, // Technical issues are verifiable
    'intent-mismatch': 50, // Intent classification is imprecise
    'serp-features': 45, // SERP feature data is sparse
    'content-gaps': 40, // Speculative — potential new content
    'cross-platform': 40, // Platform comparison is directional
    indexing: 65, // Indexing status is verifiable
    disappearing: 60, // Indexing + traffic signals are verifiable
    'seo-experiment': 70, // Statistical tests are quantifiable
    migration: 55, // Aggregate metrics — directional
    'semantic-cannibalization': 60, // Embedding similarity — measurable but depends on AI engine quality
    'link-graph': 65, // Link structure is objectively measurable
    'technical-integrity': 70, // Canonical/redirect/duplicate checks are deterministic
    'index-quality': 68, // URL inspection outcomes are deterministic with moderate sampling bias
    'serp-ownership': 58, // Position-weighted ownership is directional but query-backed
    anomaly: 35, // Anomalies need investigation, not action
    default: 50,
  };

  let score = categoryBase[category] ?? 50;

  // Impression volume boost — higher volume = more reliable signal
  if (impressions >= 1000) {
    score += 10;
  } else if (impressions >= 100) {
    score += 5;
  } else if (impressions < 10) {
    score -= 5;
  }

  // Content audit boost — having scan data makes diagnosis more precise
  if (hasContentAudit) {
    score += 8;
  } else if (scannedPages > 0) {
    score += Math.min(5, scannedPages * 2);
  }

  // Keyword count boost — more keywords = broader evidence
  if (keywordCount >= 10) {
    score += 5;
  } else if (keywordCount >= 3) {
    score += 2;
  }

  // Page count penalty — more pages = more generalised = less precise per-page
  if (pageCount > 10) {
    score -= 5;
  }

  // Stale data penalty
  if (dataAgeDays > 30) {
    score -= 10;
  } else if (dataAgeDays > 14) {
    score -= 5;
  }

  // Clamp to [15, 95]
  score = Math.max(15, Math.min(95, Math.round(score)));

  // Human label
  const label =
    score >= 80 ? 'High' : score >= 60 ? 'Moderate' : score >= 40 ? 'Low' : 'Exploratory';

  return { score, label, percent: `${score}%` };
}

// ── Effort Time Computation ──────────────────────────────────────────────

/**
 * Compute per-page effort from the issues present on that page.
 * Returns both total minutes and a human-readable string.
 *
 * @param {Object} opts
 * @param {string[]} [opts.issueTypes]       - Array of issue type strings (e.g. 'rewrite_title')
 * @param {number}   [opts.issueCount]       - Fallback: total issue count
 * @param {number}   [opts.wordGap]          - Words needed for content expansion
 * @param {number}   [opts.missingAltCount]  - Images without alt text
 * @param {number}   [opts.linksToAdd]       - Internal links to add
 * @returns {{ minutes: number, label: string }}
 */
export function computePageEffort(opts = {}) {
  const {
    issueTypes = [],
    issueCount = 0,
    wordGap = 0,
    missingAltCount = 0,
    linksToAdd = 0,
  } = opts;

  let minutes = 0;

  // Sum from specific issue types
  const typeMap = {
    rewrite_title: EFFORT_BASELINES.titleRewrite,
    add_meta_description: EFFORT_BASELINES.descriptionRewrite,
    improve_meta_description: EFFORT_BASELINES.descriptionRewrite,
    add_schema: EFFORT_BASELINES.schemaAdd,
    add_rich_snippet_schema: EFFORT_BASELINES.schemaAdd,
    fix_image_alt_text: 0, // handled by missingAltCount below
    add_images: EFFORT_BASELINES.imageAltFix * 3,
    expand_thin_content: 0, // handled by wordGap below
    improve_internal_linking: 0, // handled by linksToAdd below
    add_open_graph: EFFORT_BASELINES.ogTagAdd,
    add_call_to_action: EFFORT_BASELINES.ctaAdd,
    add_canonical: EFFORT_BASELINES.canonicalAdd,
    add_viewport: EFFORT_BASELINES.viewportFix,
    add_external_links: EFFORT_BASELINES.externalLink * 2,
    optimize_h1: EFFORT_BASELINES.headingFix,
    add_h1: EFFORT_BASELINES.headingFix,
    add_heading_structure: EFFORT_BASELINES.headingFix * 2,
  };

  for (const t of issueTypes) {
    minutes += typeMap[t] || EFFORT_BASELINES.pageReview;
  }

  // Granular counts
  if (missingAltCount > 0) {
    minutes += missingAltCount * EFFORT_BASELINES.imageAltFix;
  }
  if (wordGap > 0) {
    minutes += Math.ceil(wordGap / 100) * EFFORT_BASELINES.contentWriting;
  }
  if (linksToAdd > 0) {
    minutes += linksToAdd * EFFORT_BASELINES.internalLink;
  }

  // Fallback if no specific types given
  if (minutes === 0 && issueCount > 0) {
    minutes = issueCount * EFFORT_BASELINES.pageReview;
  }

  // Minimum 5 min
  minutes = Math.max(5, minutes);

  // Human label
  let label;
  if (minutes <= 15) {
    label = `~${minutes} min`;
  } else if (minutes <= 60) {
    label = `~${Math.round(minutes / 5) * 5} min`;
  } else if (minutes <= 120) {
    label = `~${(minutes / 60).toFixed(1)} hrs`;
  } else {
    label = `~${Math.round(minutes / 60)} hrs`;
  }

  return { minutes, label };
}

/**
 * Compute total effort for an insight across all pages.
 * @param {Array<{minutes: number}>} pageEfforts - Per-page effort results from computePageEffort
 * @returns {{ minutes: number, label: string }}
 */
export function computeInsightEffort(pageEfforts) {
  const total = pageEfforts.reduce((s, e) => s + (e.minutes || 0), 0);
  let label;
  if (total <= 15) {
    label = `~${total} min`;
  } else if (total <= 60) {
    label = `~${Math.round(total / 5) * 5} min`;
  } else if (total <= 120) {
    label = `~${(total / 60).toFixed(1)} hrs`;
  } else {
    label = `~${Math.round(total / 60)} hrs`;
  }
  return { minutes: total, label };
}

// ── What-Done-Looks-Like Templates ───────────────────────────────────────

/**
 * Generate a specific, data-driven definition-of-done for a page.
 * Replaces the generic "When finished, this page will…" with concrete metrics.
 *
 * @param {Object} opts
 * @param {string}  opts.path             - Page path
 * @param {string}  [opts.topKeyword]     - Top keyword driving impressions
 * @param {number}  [opts.projectedClicks] - Projected click gain
 * @param {number}  [opts.currentPosition] - Current avg position
 * @param {string}  [opts.category]       - Insight category for context
 * @returns {string} Specific definition of done
 */
export function buildDoneDescription(opts = {}) {
  const { path, topKeyword, projectedClicks, currentPosition, category } = opts;
  const pageName = path || 'this page';
  const kwPhrase = topKeyword ? ` for "${topKeyword}"` : '';
  const clickPhrase =
    projectedClicks > 0 ? `, targeting ~${projectedClicks} additional clicks/month` : '';

  switch (category) {
    case 'page1-keywords':
    case 'ctr-crisis':
      return `${pageName} will have a compelling title and description${kwPhrase}${clickPhrase}. Verify in GSC after 7–14 days.`;
    case 'schema':
      return `${pageName} will have valid JSON-LD schema markup, eligible for rich snippets in search results.`;
    case 'content-depth':
      return `${pageName} will have comprehensive content${kwPhrase}${clickPhrase}. Monitor position changes over 2–4 weeks.`;
    case 'internal-linking':
      return `${pageName} will have improved internal link equity, helping search engines discover and rank it.`;
    case 'striking-distance':
      return `${pageName}${kwPhrase} will be closer to page 1 (currently pos ${currentPosition?.toFixed?.(1) || '?'})${clickPhrase}.`;
    case 'technical':
      return `${pageName} will pass technical SEO requirements. Verify with Google URL Inspection.`;
    case 'indexing':
      return `${pageName} will be eligible for Google indexing. Re-indexing typically takes 1–2 weeks.`;
    default:
      return `${pageName} will be optimised${kwPhrase}${clickPhrase}. Monitor in GSC over 2–4 weeks.`;
  }
}
