/**
 * Analysis Constants — Configuration for content similarity, topic clustering,
 * and link graph analysis features.
 *
 * Centralises thresholds, weights, limits, and severity rules used by:
 *   `src/insights/semantic-cannibalization-detector.mjs`  (content-similarity cannibalization)
 *   `src/analysis/keyword-clusters.mjs`                   (embedding-enhanced clustering)
 *   `src/analysis/link-graph.mjs`                         (internal link graph analysis)
 *   `src/insights/insights-engine.mjs`                    (detector integration)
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

// ── Shared Utilities ────────────────────────────────────────────────────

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
