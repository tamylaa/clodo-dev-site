/**
 * Keyword Clustering Engine
 * Groups queries by semantic similarity (n-gram overlap + shared ranking pages).
 * Optionally enhanced with AI Engine embeddings as a third signal.
 * Produces themed clusters with aggregate metrics and cannibalization flags.
 *
 * Input: consolidated data object (from consolidator.mjs)
 * Output: { clusters[], orphans[], stats }
 *
 * Two entry points:
 *   clusterKeywords(consolidated)                — sync, original 2-signal (page + ngram)
 *   clusterKeywordsEnhanced(consolidated, opts)  — async, 3-signal (page + ngram + embedding)
 */

import {
  CLUSTER_SIGNAL_WEIGHTS,
  CLUSTER_SIGNAL_WEIGHTS_FALLBACK,
  CLUSTER_EMBEDDING_LIMITS,
  cosineSimilarity,
} from '../config/analysis-constants.mjs';

export function clusterKeywords(consolidated) {
  const gsc = consolidated?.gsc;
  if (!gsc?.queries?.length) {
    return { clusters: [], orphans: [], stats: { totalQueries: 0, clustered: 0, orphaned: 0, clusterCount: 0 } };
  }

  const queries = gsc.queries;
  const queryPageMap = gsc.queryPageMap || [];

  // ── Step 1: Build shared-page adjacency ──────────────────────────────
  const pageToQueries = buildPageToQueryIndex(queryPageMap);
  const sharedPagePairs = buildSharedPageAdjacency(pageToQueries);

  // ── Step 2: Build n-gram similarity adjacency ────────────────────────
  const ngramPairs = buildNgramAdjacency(queries);

  // ── Step 3: Merge adjacency scores ───────────────────────────────────
  const adjacency = mergeAdjacency(sharedPagePairs, ngramPairs);

  // ── Step 4: Greedy clustering ────────────────────────────────────────
  const rawClusters = greedyCluster(queries, adjacency, { minSimilarity: 0.3 });

  // ── Step 5: Enrich clusters ──────────────────────────────────────────
  const enriched = rawClusters.map(cluster =>
    enrichCluster(cluster, queryPageMap, gsc.queryDeviceMap || [])
  );

  // ── Step 6: Sort and split ───────────────────────────────────────────
  const clusters = enriched
    .filter(c => c.queries.length >= 2)
    .sort((a, b) => b.totalImpressions - a.totalImpressions);

  const clusteredQueries = new Set(clusters.flatMap(c => c.queries.map(q => q.query)));
  const orphans = queries
    .filter(q => !clusteredQueries.has(q.query))
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 50)
    .map(q => ({ query: q.query, clicks: q.clicks, impressions: q.impressions, ctr: q.ctr, position: q.position }));

  return {
    clusters: clusters.slice(0, 30),
    orphans,
    stats: {
      totalQueries: queries.length,
      clustered: clusteredQueries.size,
      orphaned: queries.length - clusteredQueries.size,
      clusterCount: clusters.length
    }
  };
}

// ─── Page → Query Index ─────────────────────────────────────────────────────

function buildPageToQueryIndex(queryPageMap) {
  const index = {};
  for (const row of queryPageMap) {
    const page = row.page;
    if (!index[page]) { index[page] = []; }
    index[page].push(row.query);
  }
  return index;
}

// ─── Shared Page Adjacency ──────────────────────────────────────────────────
// Two keywords are similar if they rank on the same pages.

function buildSharedPageAdjacency(pageToQueries) {
  const pairs = {};

  for (const queries of Object.values(pageToQueries)) {
    const unique = [...new Set(queries)];
    for (let i = 0; i < unique.length; i++) {
      for (let j = i + 1; j < unique.length; j++) {
        const key = pairKey(unique[i], unique[j]);
        pairs[key] = (pairs[key] || 0) + 1;
      }
    }
  }

  // Normalize: more shared pages = stronger link (cap at 1.0)
  const result = {};
  for (const [key, count] of Object.entries(pairs)) {
    result[key] = Math.min(count / 3, 1.0); // 3+ shared pages = max similarity
  }
  return result;
}

// ─── N-gram Similarity ──────────────────────────────────────────────────────
// Token overlap between query strings. "best seo tool" vs "seo tool review" share 2/5 tokens.

function buildNgramAdjacency(queries) {
  const pairs = {};
  const tokenized = queries.map(q => ({
    query: q.query,
    tokens: tokenize(q.query)
  }));

  for (let i = 0; i < tokenized.length; i++) {
    for (let j = i + 1; j < tokenized.length; j++) {
      const sim = tokenSimilarity(tokenized[i].tokens, tokenized[j].tokens);
      if (sim >= 0.3) {
        pairs[pairKey(tokenized[i].query, tokenized[j].query)] = sim;
      }
    }
  }

  return pairs;
}

function tokenize(query) {
  return (query || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .split(/\s+/)
    .filter(t => t.length > 1 && !STOP_WORDS.has(t));
}

function tokenSimilarity(tokensA, tokensB) {
  if (tokensA.length === 0 || tokensB.length === 0) { return 0; }
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  const intersection = [...setA].filter(t => setB.has(t)).length;
  const union = new Set([...setA, ...setB]).size;
  return union > 0 ? intersection / union : 0; // Jaccard similarity
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been',
  'to', 'of', 'in', 'for', 'on', 'at', 'by', 'with', 'from',
  'and', 'or', 'but', 'not', 'no', 'it', 'its', 'do', 'does',
  'how', 'what', 'when', 'where', 'which', 'who', 'why', 'can',
  'vs', 'que', 'de', 'la', 'le', 'les', 'un', 'une', 'des', 'du'
]);

// ─── Merge Adjacency Scores ────────────────────────────────────────────────

/**
 * Merge 2 or 3 similarity signals into a single adjacency score.
 * When embeddingPairs is provided, uses 3-signal weights from analysis-constants.
 * Otherwise falls back to the original 60/40 page/ngram split.
 *
 * @param {Object} sharedPagePairs - { pairKey: similarity }
 * @param {Object} ngramPairs - { pairKey: similarity }
 * @param {Object} [embeddingPairs] - { pairKey: similarity } (optional 3rd signal)
 * @returns {Object} merged adjacency map
 */
function mergeAdjacency(sharedPagePairs, ngramPairs, embeddingPairs) {
  const weights = embeddingPairs
    ? CLUSTER_SIGNAL_WEIGHTS
    : CLUSTER_SIGNAL_WEIGHTS_FALLBACK;

  const merged = {};
  const allKeys = new Set([
    ...Object.keys(sharedPagePairs),
    ...Object.keys(ngramPairs),
    ...(embeddingPairs ? Object.keys(embeddingPairs) : []),
  ]);

  for (const key of allKeys) {
    const pageSim = sharedPagePairs[key] || 0;
    const ngramSim = ngramPairs[key] || 0;
    const embedSim = embeddingPairs ? (embeddingPairs[key] || 0) : 0;

    merged[key] = pageSim * weights.PAGE_ADJACENCY
      + ngramSim * weights.NGRAM_SIMILARITY
      + embedSim * weights.EMBEDDING_SIMILARITY;
  }

  return merged;
}

// ─── Greedy Clustering ──────────────────────────────────────────────────────
// Start from highest-impression query, pull in all similar queries above threshold.

function greedyCluster(queries, adjacency, { minSimilarity = 0.3 } = {}) {
  const sorted = [...queries].sort((a, b) => b.impressions - a.impressions);
  const assigned = new Set();
  const clusters = [];

  for (const seed of sorted) {
    if (assigned.has(seed.query)) { continue; }

    const members = [seed];
    assigned.add(seed.query);

    // Find all unassigned queries similar to the seed
    for (const candidate of sorted) {
      if (assigned.has(candidate.query)) { continue; }
      const sim = adjacency[pairKey(seed.query, candidate.query)] || 0;
      if (sim >= minSimilarity) {
        members.push(candidate);
        assigned.add(candidate.query);
      }
    }

    clusters.push({
      seed: seed.query,
      members
    });
  }

  return clusters;
}

// ─── Cluster Enrichment ────────────────────────────────────────────────────

function enrichCluster(cluster, queryPageMap, queryDeviceMap) {
  const querySet = new Set(cluster.members.map(m => m.query));

  // Aggregate metrics
  const totalClicks = cluster.members.reduce((s, m) => s + m.clicks, 0);
  const totalImpressions = cluster.members.reduce((s, m) => s + m.impressions, 0);
  const avgPosition = cluster.members.reduce((s, m) => s + m.position, 0) / cluster.members.length;
  const avgCTR = cluster.members.reduce((s, m) => s + m.ctr, 0) / cluster.members.length;

  // Find all pages that rank for queries in this cluster
  const clusterPages = {};
  for (const row of queryPageMap) {
    if (querySet.has(row.query)) {
      if (!clusterPages[row.page]) {
        clusterPages[row.page] = { page: row.page, clicks: 0, impressions: 0, queries: 0 };
      }
      clusterPages[row.page].clicks += row.clicks;
      clusterPages[row.page].impressions += row.impressions;
      clusterPages[row.page].queries++;
    }
  }

  const pages = Object.values(clusterPages)
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 5);

  // Detect cannibalization within this cluster
  const cannibalizing = pages.length >= 2 && pages[1].impressions > pages[0].impressions * 0.3;

  // Derive theme label from common tokens
  const theme = deriveThemeLabel(cluster.members.map(m => m.query));

  // Device split for this cluster
  const devices = {};
  for (const row of queryDeviceMap) {
    if (querySet.has(row.query)) {
      const d = row.device || 'UNKNOWN';
      if (!devices[d]) { devices[d] = { clicks: 0, impressions: 0 }; }
      devices[d].clicks += row.clicks;
      devices[d].impressions += row.impressions;
    }
  }

  return {
    theme,
    seed: cluster.seed,
    queries: cluster.members.map(m => ({
      query: m.query,
      clicks: m.clicks,
      impressions: m.impressions,
      ctr: m.ctr,
      position: m.position
    })),
    pages,
    devices: Object.entries(devices).length > 0
      ? Object.entries(devices).map(([device, d]) => ({ device, ...d }))
      : null,
    totalClicks,
    totalImpressions,
    avgPosition: parseFloat(avgPosition.toFixed(1)),
    avgCTR: parseFloat(avgCTR.toFixed(4)),
    queryCount: cluster.members.length,
    cannibalizing
  };
}

// ─── Theme Label Derivation ─────────────────────────────────────────────────
// Find the most common meaningful tokens across cluster queries.

function deriveThemeLabel(queryStrings) {
  const tokenFreq = {};
  for (const q of queryStrings) {
    const tokens = tokenize(q);
    const seen = new Set();
    for (const t of tokens) {
      if (!seen.has(t)) {
        tokenFreq[t] = (tokenFreq[t] || 0) + 1;
        seen.add(t);
      }
    }
  }

  const sorted = Object.entries(tokenFreq)
    .sort((a, b) => b[1] - a[1])
    .filter(([, count]) => count >= Math.max(2, queryStrings.length * 0.3))
    .slice(0, 3)
    .map(([token]) => token);

  return sorted.length > 0 ? sorted.join(' ') : queryStrings[0] || 'misc';
}

// ─── Utility ────────────────────────────────────────────────────────────────

function pairKey(a, b) {
  return a < b ? `${a}|||${b}` : `${b}|||${a}`;
}

// ═══════════════════════════════════════════════════════════════════════════
// Enhanced Clustering with Embedding Signal
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Enhanced keyword clustering with optional AI Engine embedding signal.
 *
 * Same pipeline as clusterKeywords() but adds a third embedding-similarity
 * dimension. If the AI Engine is down or returns null, transparently falls
 * back to the original 2-signal pipeline (graceful degradation).
 *
 * @param {Object} consolidated - Output of consolidateData()
 * @param {Object} [options]
 * @param {import('../ai/ai-engine-client.mjs').AiEngineClient} [options.aiEngine] - AI Engine client
 * @returns {Promise<{ clusters: Object[], orphans: Object[], stats: Object }>}
 */
export async function clusterKeywordsEnhanced(consolidated, options = {}) {
  const { aiEngine } = options;
  const gsc = consolidated?.gsc;
  if (!gsc?.queries?.length) {
    return { clusters: [], orphans: [], stats: { totalQueries: 0, clustered: 0, orphaned: 0, clusterCount: 0, embeddingUsed: false } };
  }

  const queries = gsc.queries;
  const queryPageMap = gsc.queryPageMap || [];

  // ── Steps 1-2: Same as sync version ──────────────────────────────
  const pageToQueries = buildPageToQueryIndex(queryPageMap);
  const sharedPagePairs = buildSharedPageAdjacency(pageToQueries);
  const ngramPairs = buildNgramAdjacency(queries);

  // ── Step 2.5: Build embedding similarity (optional) ──────────────
  let embeddingPairs = null;
  let embeddingUsed = false;

  if (aiEngine) {
    embeddingPairs = await buildEmbeddingAdjacency(queries, aiEngine);
    embeddingUsed = embeddingPairs !== null;
    if (!embeddingUsed) {
      console.warn('[KeywordClusters] Embedding signal unavailable — falling back to 2-signal merge');
    }
  }

  // ── Step 3: Merge with 2 or 3 signals ────────────────────────────
  const adjacency = mergeAdjacency(sharedPagePairs, ngramPairs, embeddingPairs);

  // ── Steps 4-6: Same as sync version ──────────────────────────────
  const rawClusters = greedyCluster(queries, adjacency, { minSimilarity: 0.3 });
  const enriched = rawClusters.map(cluster =>
    enrichCluster(cluster, queryPageMap, gsc.queryDeviceMap || [])
  );

  const clusters = enriched
    .filter(c => c.queries.length >= 2)
    .sort((a, b) => b.totalImpressions - a.totalImpressions);

  const clusteredQueries = new Set(clusters.flatMap(c => c.queries.map(q => q.query)));
  const orphans = queries
    .filter(q => !clusteredQueries.has(q.query))
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 50)
    .map(q => ({ query: q.query, clicks: q.clicks, impressions: q.impressions, ctr: q.ctr, position: q.position }));

  return {
    clusters: clusters.slice(0, 30),
    orphans,
    stats: {
      totalQueries: queries.length,
      clustered: clusteredQueries.size,
      orphaned: queries.length - clusteredQueries.size,
      clusterCount: clusters.length,
      embeddingUsed,
    },
  };
}

// ─── Embedding Adjacency ────────────────────────────────────────────────────

/**
 * Generate embedding vectors for query strings and compute pairwise similarity.
 * Returns null if AI Engine is unavailable (caller falls back to 2-signal).
 *
 * @param {Object[]} queries - Array of { query, impressions, ... }
 * @param {import('../ai/ai-engine-client.mjs').AiEngineClient} aiEngine
 * @returns {Promise<Object|null>} pairKey → similarity, or null on failure
 */
async function buildEmbeddingAdjacency(queries, aiEngine) {
  // Select top queries by impressions to limit cost
  const topQueries = [...queries]
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, CLUSTER_EMBEDDING_LIMITS.MAX_KEYWORDS_TO_EMBED);

  const texts = topQueries.map(q => q.query);
  const batchSize = CLUSTER_EMBEDDING_LIMITS.EMBEDDING_BATCH_SIZE;
  const allEmbeddings = [];

  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const embeddings = await aiEngine.generateEmbeddings(batch);
    if (!embeddings) { return null; }
    allEmbeddings.push(...embeddings);
  }

  if (allEmbeddings.length !== topQueries.length) { return null; }

  // Build pairwise similarity map
  const pairs = {};
  for (let i = 0; i < topQueries.length; i++) {
    for (let j = i + 1; j < topQueries.length; j++) {
      const sim = cosineSimilarity(allEmbeddings[i], allEmbeddings[j]);
      if (sim >= CLUSTER_EMBEDDING_LIMITS.MIN_EMBEDDING_SIMILARITY) {
        pairs[pairKey(topQueries[i].query, topQueries[j].query)] = sim;
      }
    }
  }

  return Object.keys(pairs).length > 0 ? pairs : null;
}
