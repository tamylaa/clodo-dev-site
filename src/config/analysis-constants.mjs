/**
 * Analysis Constants — Configuration for content similarity, topic clustering,
 * link graph analysis, and SEO/AEO/AO detection features.
 *
 * Centralises thresholds, weights, limits, and severity rules used by:
 *   `src/insights/semantic-cannibalization-detector.mjs`  (content-similarity cannibalization)
 *   `src/analysis/keyword-clusters.mjs`                   (embedding-enhanced clustering)
 *   `src/analysis/link-graph.mjs`                         (internal link graph analysis)
 *   `src/insights/insights-engine.mjs`                    (detector integration)
 *   `src/insights/local-seo-detector.mjs`                 (local intent detection)
 *   `src/insights/image-seo-detector.mjs`                 (image SEO analysis)
 *   `src/insights/hreflang-detector.mjs`                  (international SEO validation)
 *   `src/insights/voice-readiness-detector.mjs`           (voice search readiness scoring)
 *   `src/insights/answer-conciseness-scorer.mjs`          (AEO answer quality scoring)
 *   `src/insights/snippet-steal-detector.mjs`             (featured snippet competitive monitoring)
 *   `src/insights/paa-tracker.mjs`                        (People Also Ask extraction)
 *   `src/insights/ai-crawl-compliance-detector.mjs`       (AO robots.txt validation)
 *   `src/insights/content-freshness-detector.mjs`         (AO freshness scoring)
 *   `src/insights/topical-authority-detector.mjs`          (AO topical depth scoring)
 *
 * @module config/analysis-constants
 */

// ── Content-Similarity Cannibalization ──────────────────────────────────

/**
 * Thresholds for detecting semantic overlap between page pairs.
 * Similarity is cosine distance between embedding vectors (0.0–1.0).
 */
export const SIMILARITY_THRESHOLDS = Object.freeze({
  /** Pages above this are near-duplicates — almost certainly cannibalising. */
  NEAR_DUPLICATE: 0.92,
  /** Strong overlap — high risk of cannibalisation. */
  HIGH: 0.8,
  /** Moderate overlap — review recommended. */
  MEDIUM: 0.65,
  /** Minimum similarity to flag. Below this = distinct enough. */
  MIN_FLAG: 0.65,
});

/**
 * Severity mapping for semantic cannibalization based on similarity + impressions.
 * Used by semantic-cannibalization-detector to assign severity to each pair.
 */
export const SEMANTIC_CANNIBALIZATION_SEVERITY = Object.freeze({
  /** Near-duplicate with any traffic → critical. */
  NEAR_DUPLICATE_TRAFFIC: 'critical',
  /** High similarity + high impressions (>500/mo combined). */
  HIGH_SIM_HIGH_TRAFFIC: 'high',
  /** High similarity + moderate impressions (100-500). */
  HIGH_SIM_MOD_TRAFFIC: 'medium',
  /** Moderate similarity OR low traffic. */
  MODERATE: 'low',
});

/**
 * Limits for the semantic cannibalization pipeline.
 */
export const SEMANTIC_CANNIBALIZATION_LIMITS = Object.freeze({
  /** Max pages to embed per analysis run (controls AI Engine cost). */
  MAX_PAGES_TO_EMBED: 200,
  /** Max page pairs to evaluate (n² problem — cap output). */
  MAX_PAIRS_TO_REPORT: 50,
  /** Min word count for a page to be worth embedding. */
  MIN_CONTENT_LENGTH: 50,
  /** Batch size for embedding API calls. */
  EMBEDDING_BATCH_SIZE: 25,
});

// ── Embedding-Enhanced Topic Clustering ─────────────────────────────────

/**
 * Weights for merging the three clustering signals.
 * Must sum to 1.0 for normalized scoring.
 */
export const CLUSTER_SIGNAL_WEIGHTS = Object.freeze({
  /** Shared-page adjacency: keywords ranking on same URLs. */
  PAGE_ADJACENCY: 0.45,
  /** N-gram token overlap (Jaccard). */
  NGRAM_SIMILARITY: 0.25,
  /** Semantic embedding similarity (via AI Engine). */
  EMBEDDING_SIMILARITY: 0.3,
});

/**
 * Fallback weights when embeddings are unavailable (AI Engine down / not configured).
 * Matches the original 60/40 page/ngram split.
 */
export const CLUSTER_SIGNAL_WEIGHTS_FALLBACK = Object.freeze({
  PAGE_ADJACENCY: 0.6,
  NGRAM_SIMILARITY: 0.4,
  EMBEDDING_SIMILARITY: 0.0,
});

/**
 * Limits for the embedding-enhanced clustering pipeline.
 */
export const CLUSTER_EMBEDDING_LIMITS = Object.freeze({
  /** Max keywords to send for embedding (top by impressions). */
  MAX_KEYWORDS_TO_EMBED: 500,
  /** Batch size for embedding API calls. */
  EMBEDDING_BATCH_SIZE: 50,
  /** Min similarity from embeddings to count as related (0.0–1.0). */
  MIN_EMBEDDING_SIMILARITY: 0.35,
});

// ── Internal Link Graph ─────────────────────────────────────────────────

/**
 * Thresholds for link graph health analysis.
 */
export const LINK_GRAPH_THRESHOLDS = Object.freeze({
  /** Pages with fewer internal links than this are "orphans". */
  ORPHAN_MAX_INLINKS: 1,
  /** Pages linking to many others are potential "hubs". */
  HUB_MIN_OUTLINKS: 10,
  /** Pages receiving many links are "authority" pages. */
  AUTHORITY_MIN_INLINKS: 8,
  /** Max ratio of a single page's inlinks to total links (concentration). */
  CONCENTRATION_WARN: 0.25,
});

/**
 * Severity rules for link graph insights.
 */
export const LINK_GRAPH_SEVERITY = Object.freeze({
  /** Orphan page with significant GSC traffic → critical (at risk). */
  ORPHAN_WITH_TRAFFIC: 'high',
  /** Orphan page with no traffic → low priority. */
  ORPHAN_NO_TRAFFIC: 'low',
  /** Extreme link concentration → medium (fragile architecture). */
  HIGH_CONCENTRATION: 'medium',
  /** Hub page missing key connections → medium. */
  HUB_GAP: 'medium',
});

/**
 * Limits for link graph construction.
 */
export const LINK_GRAPH_LIMITS = Object.freeze({
  /** Max pages to include in graph (performance cap). */
  MAX_PAGES: 500,
  /** Max orphan pages to surface in insights. */
  MAX_ORPHANS_REPORTED: 20,
  /** Max hub pages to surface. */
  MAX_HUBS_REPORTED: 10,
  /** Max link suggestions to generate. */
  MAX_SUGGESTIONS: 25,
});

// ── Technical Integrity (Canonical / Redirect / Duplicate) ───────────────

/**
 * Thresholds for technical-integrity checks derived from content audit + indexing.
 */
export const TECHNICAL_INTEGRITY_THRESHOLDS = Object.freeze({
  /** Minimum duplicate pages in a cluster before we raise a duplicate-content insight. */
  MIN_DUPLICATE_CLUSTER_SIZE: 2,
  /** Minimum title length to include in duplicate-title matching. */
  MIN_TITLE_LEN_FOR_DUP_CHECK: 15,
  /** Minimum matching tokens for fallback duplicate-title grouping. */
  MIN_TITLE_TOKEN_OVERLAP: 3,
  /** Internal links pointing to redirected URLs above this imply link hygiene debt. */
  REDIRECTED_INTERNAL_LINK_WARN: 3,
});

/**
 * Severity labels for technical-integrity detector outputs.
 */
export const TECHNICAL_INTEGRITY_SEVERITY = Object.freeze({
  CANONICAL_CONFLICT: 'high',
  MISSING_CANONICAL: 'medium',
  REDIRECT_CHAIN_RISK: 'medium',
  REDIRECTED_INTERNAL_LINKS: 'medium',
  DUPLICATE_CLUSTER: 'high',
  DUPLICATE_CLUSTER_LOW_TRAFFIC: 'low',
});

/**
 * Limits for technical-integrity analysis outputs.
 */
export const TECHNICAL_INTEGRITY_LIMITS = Object.freeze({
  MAX_CANONICAL_ISSUES: 20,
  MAX_REDIRECT_ISSUES: 20,
  MAX_DUPLICATE_CLUSTERS: 15,
});

// ── Index Quality Ratio ────────────────────────────────────────────────────

/**
 * Thresholds for index quality (indexed vs non-indexed and issue mix).
 */
export const INDEX_QUALITY_THRESHOLDS = Object.freeze({
  /** Minimum inspected URLs before computing ratio-based insights. */
  MIN_INSPECTED_URLS: 10,
  /** Non-indexed ratio where we raise a warning. */
  WARN_NON_INDEXED_RATIO: 0.25,
  /** Non-indexed ratio where we raise high severity. */
  HIGH_NON_INDEXED_RATIO: 0.4,
  /** Ratio of crawl-blocking reasons considered significant. */
  BLOCKING_REASON_RATIO_WARN: 0.2,
});

/**
 * Index-quality severity mapping.
 */
export const INDEX_QUALITY_SEVERITY = Object.freeze({
  HEALTHY: 'info',
  WARN: 'medium',
  HIGH: 'high',
});

// ── SERP Ownership Depth ───────────────────────────────────────────────────

/**
 * Thresholds for SERP ownership depth insights (SOV proxy + answer surfaces).
 */
export const SERP_OWNERSHIP_THRESHOLDS = Object.freeze({
  /** Ignore very low-volume queries to reduce noise. */
  MIN_QUERY_IMPRESSIONS: 30,
  /** Minimum query sample size to compute a stable ownership score. */
  MIN_TRACKED_QUERIES: 8,
  /** Below this score, ownership is materially weak. */
  LOW_OWNERSHIP_SCORE: 0.28,
  /** Target floor for healthy SERP ownership across tracked queries. */
  TARGET_OWNERSHIP_SCORE: 0.45,
  /** Minimum impressions before surfacing position-zero candidates. */
  QUESTION_QUERY_MIN_IMPRESSIONS: 120,
  /** Candidate upper bound for "almost there" answer-box queries. */
  POSITION_ZERO_MAX_POSITION: 8,
  /** Minimum latent demand to consider a missing answer surface meaningful. */
  FEATURE_GAP_MIN_IMPRESSIONS: 150,
});

/**
 * Severity labels for SERP ownership insights.
 */
export const SERP_OWNERSHIP_SEVERITY = Object.freeze({
  HIGH: 'high',
  MEDIUM: 'medium',
  LOW: 'low',
});

/**
 * Output-size caps for SERP ownership insights.
 */
export const SERP_OWNERSHIP_LIMITS = Object.freeze({
  MAX_QUERY_SAMPLES: 8,
  MAX_MISSING_SURFACES: 3,
});

/**
 * Thresholds for deterioration detection using ownership rollups.
 * Compares weekly (7d) share against monthly (28d/30d baseline).
 */
export const OWNERSHIP_DETERIORATION_THRESHOLDS = Object.freeze({
  /** Minimum absolute drop in ownership share to flag (e.g. -0.04 = -4pp). */
  MIN_DROP_PCT: 0.04,
  /** Severe drop threshold for high severity. */
  HIGH_DROP_PCT: 0.08,
  /** Minimum samples required for directional confidence. */
  MIN_WEEKLY_SAMPLES: 50,
  /** Require at least one declining surface with this confidence to escalate. */
  MIN_CONFIDENCE: 'medium',
});

/**
 * Thresholds for positive momentum detection using ownership rollups.
 * Compares weekly (7d) share against monthly (28d/30d baseline).
 */
export const OWNERSHIP_MOMENTUM_THRESHOLDS = Object.freeze({
  /** Minimum absolute gain in ownership share to flag (e.g. 0.04 = +4pp). */
  MIN_GAIN_PCT: 0.04,
  /** Strong gain threshold for high severity. */
  HIGH_GAIN_PCT: 0.08,
  /** Minimum samples required for directional confidence. */
  MIN_WEEKLY_SAMPLES: 50,
  /** Require at least this confidence hint to escalate severity. */
  MIN_CONFIDENCE: 'medium',
});

// ── Sitemap Health Audit ────────────────────────────────────────────────

/**
 * Thresholds for sitemap integrity detection.
 * The detector fetches sitemap.xml and spot-checks each <loc> entry via HEAD request.
 */
export const SITEMAP_HEALTH_THRESHOLDS = Object.freeze({
  /** GSC page count below which we bootstrap URLs from sitemap instead. */
  GSC_SPARSE_THRESHOLD: 5,
  /** Max <loc> entries to HEAD-check per audit run (subrequest budget). */
  MAX_SPOT_CHECK_URLS: 10,
  /** Redirecting entry ratio that indicates a systemic sitemap problem. */
  REDIRECT_RATIO_WARN: 0.3,
  /** Fetch timeout per HEAD request (ms). */
  HEAD_REQUEST_TIMEOUT_MS: 8000,
});

/**
 * Severity labels for sitemap-health detector outputs.
 */
export const SITEMAP_HEALTH_SEVERITY = Object.freeze({
  /** All key sitemap entries redirect — indexing is severely impaired. */
  ALL_REDIRECT: 'critical',
  /** Majority of sampled entries redirect. */
  MOSTLY_REDIRECT: 'high',
  /** Material fraction of entries redirect. */
  SOME_REDIRECT: 'medium',
  /** Sitemap itself is missing or returns an error. */
  SITEMAP_MISSING: 'high',
  /** No redirecting entries found — sitemap is healthy. */
  HEALTHY: 'info',
});

/**
 * Output-size caps for sitemap-health insight data.
 */
export const SITEMAP_HEALTH_LIMITS = Object.freeze({
  /** Max redirecting example entries to include in insight data. */
  MAX_REDIRECT_EXAMPLES: 8,
  /** Max sitemap URLs to parse from the XML (prevents giant sitemaps from stalling). */
  MAX_SITEMAP_PARSE: 200,
});

// ── NER / Entity Extraction (AI Engine Route-Through) ───────────────────

/**
 * Configuration for server-side NER via the AI Engine.
 * Replaces the client-side Transformers.js approach with a service-binding call.
 */
export const NER_CONFIG = Object.freeze({
  /** AI Engine endpoint for entity extraction. */
  ENDPOINT: '/ai/extract-entities',
  /** Supported entity types (NER label → canonical category). */
  ENTITY_TYPES: Object.freeze({
    PER: 'person',
    ORG: 'organization',
    LOC: 'location',
    MISC: 'concept',
  }),
  /** Min confidence from NER model to accept an entity. */
  MIN_CONFIDENCE: 0.7,
  /** Max entities to extract per page. */
  MAX_ENTITIES_PER_PAGE: 20,
  /** Max pages per NER batch request. */
  BATCH_SIZE: 10,
  /** Fallback: use heuristic extraction if AI Engine is unavailable. */
  FALLBACK_TO_HEURISTIC: true,
});

// ── Local SEO Detection ─────────────────────────────────────────────────

/**
 * Thresholds for local intent detection and local SEO opportunity flagging.
 */
export const LOCAL_SEO_THRESHOLDS = Object.freeze({
  /** Minimum impressions on a local-intent query to flag as opportunity. */
  MIN_IMPRESSIONS: 30,
  /** Minimum number of local-intent queries to generate an insight. */
  MIN_LOCAL_QUERIES: 3,
  /** Position within which a local query is considered "owned". */
  OWNED_POSITION: 5,
});

export const LOCAL_SEO_SEVERITY = Object.freeze({
  /** High: significant local demand with no local SEO presence. */
  HIGH_LOCAL_QUERY_COUNT: 10,
  /** Medium: some local demand detected. */
  MEDIUM_LOCAL_QUERY_COUNT: 5,
});

/**
 * Regex patterns for local-intent detection.
 * Matches common local signals in search queries.
 */
export const LOCAL_INTENT_RE =
  /\b(near me|nearby|near by|closest|in my area|local|near (?:us|you)|(?:in|at|around) (?:[\w-]{2,20}(?:\s[\w-]{2,20}){0,2}))\b/i;
export const CITY_SIGNAL_RE =
  /\b(city|town|county|district|neighborhood|suburb|metro|area|region|zip|zip code|postal)\b/i;
export const GBP_SIGNAL_RE =
  /\b(directions|hours|open now|phone number|reviews|rating|google maps?|map)\b/i;

// ── Image SEO Detection ─────────────────────────────────────────────────

/**
 * Thresholds for image SEO quality analysis.
 */
export const IMAGE_SEO_THRESHOLDS = Object.freeze({
  /** Minimum alt text coverage % to consider acceptable. */
  MIN_ALT_COVERAGE_PCT: 0.8,
  /** Below this coverage %, severity is high. */
  CRITICAL_ALT_COVERAGE_PCT: 0.5,
  /** Minimum pages audited to generate reliable insights. */
  MIN_PAGES_SCANNED: 3,
  /** Maximum image file size (bytes) — larger triggers optimization recommendation. */
  MAX_IMAGE_SIZE_BYTES: 200_000,
  /** Minimum image-search impressions to flag opportunity. */
  MIN_IMAGE_IMPRESSIONS: 20,
});

export const IMAGE_SEO_SEVERITY = Object.freeze({
  CRITICAL: 'high',
  BELOW_MIN: 'medium',
  OK: 'low',
});

/** Minimum images on a page to include in per-page analysis. */
export const IMAGE_SEO_MIN_IMAGES_PER_PAGE = 3;

/** Minimum GSC image-search impressions to flag as opportunity. */
export const IMAGE_SEO_MIN_IMAGE_SEARCH_IMPRESSIONS = 50;

// ── Hreflang / International SEO Detection ──────────────────────────────

/**
 * Thresholds for hreflang validation and international SEO analysis.
 */
export const HREFLANG_THRESHOLDS = Object.freeze({
  /** Min vernacular queries to flag international SEO opportunity. */
  MIN_VERNACULAR_QUERIES: 5,
  /** Min impressions on non-primary-language queries. */
  MIN_INTL_IMPRESSIONS: 50,
  /** Min pages scanned for hreflang coverage analysis. */
  MIN_PAGES_SCANNED: 3,
  /** Ratio threshold — if pagesWithout > pagesWithHreflang * this, flag partial. */
  MIN_COVERAGE_RATIO: 2,
});

export const HREFLANG_SEVERITY = Object.freeze({
  /** Partial implementation (most pages lack hreflang). */
  PARTIAL: 'high',
  /** Errors found in hreflang tags. */
  ERRORS: 'medium',
  /** No issues. */
  OK: 'low',
});

// ── Voice Search Readiness ──────────────────────────────────────────────

/**
 * Thresholds for voice search readiness scoring.
 * Voice answers are typically 40–60 words, simple sentences, question-first structure.
 */
export const VOICE_READINESS_THRESHOLDS = Object.freeze({
  /** Ideal answer length range for voice assistants (words). */
  MIN_ANSWER_WORDS: 29,
  MAX_ANSWER_WORDS: 60,
  /** Max Flesch-Kincaid grade level for voice-friendly content. */
  MAX_GRADE_LEVEL: 9,
  /** Max average sentence length (words) for voice readiness. */
  MAX_AVG_SENTENCE_LENGTH: 20,
  /** Min featured-snippet queries to generate voice readiness insight. */
  MIN_SNIPPET_QUERIES: 3,
  /** Position threshold — only evaluate voice readiness for top-ranking content. */
  MAX_POSITION: 5,
  /** Minimum word count for a page to be evaluated for voice readiness. */
  MIN_CONTENT_WORDS: 100,
});

export const VOICE_READINESS_SEVERITY = Object.freeze({
  /** Below this readiness pct → critical / high severity. */
  CRITICAL_PCT: 0.25,
  /** Below this readiness pct → warning / medium severity. */
  WARNING_PCT: 0.6,
});

// ── Answer Conciseness Scoring (AEO Phase 2) ────────────────────────────

/**
 * Thresholds for answer conciseness and snippet-readiness scoring.
 */
export const ANSWER_CONCISENESS_THRESHOLDS = Object.freeze({
  /** Ideal first-paragraph word count for featured snippets. */
  IDEAL_FIRST_PARA_MIN: 40,
  IDEAL_FIRST_PARA_MAX: 60,
  /** Max average sentence length for concise answers. */
  MAX_AVG_SENTENCE_LENGTH: 18,
  /** Min impressions on question queries to evaluate. */
  MIN_QUESTION_IMPRESSIONS: 50,
  /** Position range to target for snippet capture. */
  MAX_POSITION: 8,
  /** Minimum pages evaluated to generate insight. */
  MIN_PAGES_EVALUATED: 3,
});

// ── Snippet Steal Detection (AEO Phase 2) ───────────────────────────────

/**
 * Thresholds for detecting when competitors gain or steal featured snippets.
 */
export const SNIPPET_STEAL_THRESHOLDS = Object.freeze({
  /** Position to consider as "featured snippet / position zero". */
  POSITION_ZERO_MAX: 1.2,
  /** Historical position prior must have been ≤ this to count as previously owned. */
  PREVIOUSLY_OWNED_MAX_POSITION: 1.5,
  /** Current position must have dropped to at least this to flag as "stolen". */
  STOLEN_MIN_POSITION: 2,
  /** Min impressions on the keyword to matter. */
  MIN_IMPRESSIONS: 100,
});

// ── AI Crawl Compliance (AO Phase 3) ────────────────────────────────────

/**
 * Known AI bot user-agent tokens for robots.txt validation.
 */
export const AI_BOT_USER_AGENTS = Object.freeze([
  { name: 'GPTBot', owner: 'OpenAI', critical: true },
  { name: 'ChatGPT-User', owner: 'OpenAI', critical: true },
  { name: 'Google-Extended', owner: 'Google', critical: true },
  { name: 'ClaudeBot', owner: 'Anthropic', critical: false },
  { name: 'PerplexityBot', owner: 'Perplexity', critical: false },
  { name: 'Amazonbot', owner: 'Amazon', critical: false },
  { name: 'FacebookBot', owner: 'Meta', critical: false },
  { name: 'Applebot-Extended', owner: 'Apple', critical: false },
]);

// ── Content Freshness (AO Phase 3) ──────────────────────────────────────

/**
 * Thresholds for content freshness scoring for AI model consumption.
 */
export const CONTENT_FRESHNESS_THRESHOLDS = Object.freeze({
  /** Days since last modification: fresh. */
  FRESH_DAYS: 90,
  /** Days since last modification: stale. */
  STALE_DAYS: 180,
  /** Days since last modification: very stale. */
  VERY_STALE_DAYS: 365,
  /** Min position to evaluate (only care about high-ranking stale pages). */
  MAX_POSITION: 10,
  /** Min impressions on the page to warrant freshness analysis. */
  MIN_IMPRESSIONS: 50,
});

// ── Topical Authority Depth (AO Phase 3) ────────────────────────────────

/**
 * Thresholds for topical authority depth analysis.
 */
export const TOPICAL_AUTHORITY_THRESHOLDS = Object.freeze({
  /** Minimum pages in a topic cluster to score depth. */
  MIN_CLUSTER_PAGES: 3,
  /** Minimum unique subtopics to consider a cluster "deep". */
  DEEP_SUBTOPIC_COUNT: 8,
  /** Minimum average word count for depth scoring. */
  MIN_AVG_WORD_COUNT: 800,
  /** Thin cluster: fewer subtopics than this. */
  THIN_SUBTOPIC_COUNT: 3,
  /** Minimum GSC queries to evaluate topical authority. */
  MIN_QUERIES: 20,
  /** Maximum topics to evaluate. */
  MAX_TOPICS: 20,
  /** Queries-per-topic count for a "strong" topic. */
  STRONG_TOPIC_QUERIES: 15,
});

/**
 * Compute cosine similarity between two vectors of equal length.
 * Returns 0.0–1.0 (clamped). Returns 0 for empty/mismatched vectors.
 *
 * @param {number[]} a - First vector
 * @param {number[]} b - Second vector
 * @returns {number} Cosine similarity (0.0–1.0)
 */
export function cosineSimilarity(a, b) {
  if (!a?.length || !b?.length || a.length !== b.length) {
    return 0;
  }

  let dot = 0,
    normA = 0,
    normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }

  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) {
    return 0;
  }

  return Math.max(0, Math.min(1, dot / denom));
}
