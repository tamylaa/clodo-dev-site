/**
 * Semantic Cannibalization Detector
 *
 * Identifies pages that cover overlapping topics based on content similarity,
 * even when GSC hasn't surfaced them competing for the same queries.
 *
 * Unlike the keyword-based cannibalization-detector.mjs (which relies on
 * consolidatedData.queryPageMapping.cannibalization[]), this detector:
 *   1. Collects title + description pairs from the content audit
 *   2. Generates embeddings via the AI Engine (/ai/embeddings)
 *   3. Computes pairwise cosine similarity
 *   4. Flags page pairs above the similarity threshold
 *   5. Cross-references with GSC metrics for severity + projected impact
 *
 * Data flow:
 *   contentAudit.pages[] → AI Engine embeddings → pairwise cosine → InsightResult[]
 *
 * Graceful degradation: if AI Engine is unavailable, returns empty insights
 * (the keyword-based detector still runs as primary).
 *
 * @module insights/semantic-cannibalization-detector
 */

import {
    SIMILARITY_THRESHOLDS,
    SEMANTIC_CANNIBALIZATION_SEVERITY,
    SEMANTIC_CANNIBALIZATION_LIMITS,
    cosineSimilarity,
} from '../config/analysis-constants.mjs';

/**
 * @typedef {Object} PageEmbeddingInput
 * @property {string} url
 * @property {string} title
 * @property {string} description
 * @property {string} text - title + " — " + description (embedding input)
 */

/**
 * Detect semantic cannibalization via content embeddings.
 *
 * @param {Object} consolidatedData - Output of consolidateData()
 * @param {Object} options
 * @param {Object} [options.contentAudit] - Content audit data from content-analyzer
 * @param {Object} [options.aiEngine] - AiEngineClient instance
 * @returns {Promise<import('./insights-engine.mjs').InsightResult[]>}
 */
export async function detectSemanticCannibalization(consolidatedData, options = {}) {
    const { contentAudit, aiEngine } = options;

    if (!aiEngine || !contentAudit?.pages?.length) { return []; }

    // ── Step 0: Filter by extraction confidence (skip JS shells) ──────
    const eligiblePages = contentAudit.pages.filter(_isConfidenceEligible);
    const excludedLowConfidence = contentAudit.pages.length - eligiblePages.length;
    const results = [];

    if (excludedLowConfidence > 0 && eligiblePages.length < 2) {
        results.push({
            type: 'semantic-cannibalization',
            severity: 'info',
            title: 'Semantic overlap scan deferred due to low crawl confidence',
            description: `${excludedLowConfidence} page${excludedLowConfidence !== 1 ? 's were' : ' was'} excluded because extraction confidence is low. Semantic overlap findings are suppressed to avoid false positives from JS shells or partial HTML.`,
            data: { excludedLowConfidence, eligiblePages: eligiblePages.length },
            suggestedAction: 'Re-run content crawl with improved rendering coverage, then rerun semantic analysis.',
            projectedImpact: 0,
        });
        return results;
    }

    // ── Step 1: Build title+description pairs for embedding ───────────
    const pages = buildEmbeddingInputs(eligiblePages);
    if (pages.length < 2) { return results; }

    // ── Step 2: Generate embeddings via AI Engine ─────────────────────
    const embeddings = await generatePageEmbeddings(pages, aiEngine);
    if (!embeddings) { return []; }

    // ── Step 3: Compute pairwise similarity and find cannibalizing pairs
    const pairs = findSimilarPairs(pages, embeddings);
    if (pairs.length === 0) { return []; }

    // ── Step 4: Build GSC lookup for severity + impact calculation ────
    const gscPageMetrics = buildGscPageLookup(consolidatedData);

    // ── Step 5: Convert pairs to InsightResult[] ──────────────────────
    if (excludedLowConfidence > 0) {
        results.push({
            type: 'semantic-cannibalization',
            severity: 'info',
            title: `${excludedLowConfidence} low-confidence page${excludedLowConfidence !== 1 ? 's' : ''} excluded from semantic scan`,
            description: `Semantic overlap metrics were computed on ${eligiblePages.length} high-confidence pages to reduce false positives from JS-only shells or partial HTML.`,
            data: { excludedLowConfidence, eligiblePages: eligiblePages.length },
            suggestedAction: 'Improve rendering coverage for excluded pages to include them in future scans.',
            projectedImpact: 0,
        });
    }
    return results.concat(pairs.map(pair => buildInsight(pair, gscPageMetrics)));
}

// ─── Step 1: Input Preparation ──────────────────────────────────────────────

/**
 * Extract and validate title+description from content audit pages.
 * Filters out pages with insufficient content for meaningful embedding.
 */
function buildEmbeddingInputs(auditPages) {
    const inputs = [];

    for (const page of auditPages) {
        const el = page.elements || page;
        const title = (el.title || '').trim();
        const description = (el.metaDescription || el.description || '').trim();

        // Skip pages without meaningful content for embedding
        const text = title && description
            ? `${title} — ${description}`
            : title || description;

        if (text.length < SEMANTIC_CANNIBALIZATION_LIMITS.MIN_CONTENT_LENGTH) { continue; }

        inputs.push({
            url: page.url || page.finalUrl || '',
            title,
            description,
            text,
        });
    }

    return inputs.slice(0, SEMANTIC_CANNIBALIZATION_LIMITS.MAX_PAGES_TO_EMBED);
}

// ─── Step 2: Embedding Generation ───────────────────────────────────────────

/**
 * Generate embeddings in batches through AI Engine.
 * Returns null if embeddings are unavailable (graceful degradation).
 *
 * @param {PageEmbeddingInput[]} pages
 * @param {import('../ai/ai-engine-client.mjs').AiEngineClient} aiEngine
 * @returns {Promise<number[][]|null>}
 */
async function generatePageEmbeddings(pages, aiEngine) {
    const batchSize = SEMANTIC_CANNIBALIZATION_LIMITS.EMBEDDING_BATCH_SIZE;
    const allEmbeddings = [];

    for (let i = 0; i < pages.length; i += batchSize) {
        const batch = pages.slice(i, i + batchSize);
        const texts = batch.map(p => p.text);

        const embeddings = await aiEngine.generateEmbeddings(texts);
        if (!embeddings) {
            console.warn('[SemanticCannibalization] AI Engine embedding failed — skipping');
            return null;
        }

        allEmbeddings.push(...embeddings);
    }

    // Validate: must have one embedding per page
    if (allEmbeddings.length !== pages.length) {
        console.warn(`[SemanticCannibalization] Embedding count mismatch: ${allEmbeddings.length} vs ${pages.length} pages`);
        return null;
    }

    return allEmbeddings;
}

// ─── Step 3: Pairwise Similarity ────────────────────────────────────────────

/**
 * @typedef {Object} SimilarPair
 * @property {PageEmbeddingInput} pageA
 * @property {PageEmbeddingInput} pageB
 * @property {number} similarity - Cosine similarity (0.0–1.0)
 */

/**
 * Find all page pairs above the similarity threshold.
 * O(n²) but capped by MAX_PAGES_TO_EMBED.
 *
 * @param {PageEmbeddingInput[]} pages
 * @param {number[][]} embeddings
 * @returns {SimilarPair[]}
 */
function findSimilarPairs(pages, embeddings) {
    /** @type {SimilarPair[]} */
    const pairs = [];

    for (let i = 0; i < pages.length; i++) {
        for (let j = i + 1; j < pages.length; j++) {
            const similarity = cosineSimilarity(embeddings[i], embeddings[j]);

            if (similarity >= SIMILARITY_THRESHOLDS.MIN_FLAG) {
                pairs.push({
                    pageA: pages[i],
                    pageB: pages[j],
                    similarity,
                });
            }
        }
    }

    // Sort by similarity (highest first), cap output
    return pairs
        .sort((a, b) => b.similarity - a.similarity)
        .slice(0, SEMANTIC_CANNIBALIZATION_LIMITS.MAX_PAIRS_TO_REPORT);
}

// ─── Step 4: GSC Metrics Lookup ─────────────────────────────────────────────

/**
 * Build a lookup from page URL → aggregate GSC metrics.
 * Used to determine severity and projected impact.
 */
function buildGscPageLookup(consolidatedData) {
    const lookup = {};
    const gsc = consolidatedData?.gsc;
    if (!gsc) { return lookup; }

    // Aggregate from queryPageMap (most granular)
    for (const row of (gsc.queryPageMap || [])) {
        if (!lookup[row.page]) {
            lookup[row.page] = { clicks: 0, impressions: 0, queries: [] };
        }
        lookup[row.page].clicks += row.clicks || 0;
        lookup[row.page].impressions += row.impressions || 0;
        lookup[row.page].queries.push(row.query);
    }

    return lookup;
}

// ─── Step 5: Insight Construction ───────────────────────────────────────────

/**
 * Convert a similar page pair into a standard InsightResult.
 *
 * @param {SimilarPair} pair
 * @param {Object} gscPageMetrics - url → { clicks, impressions, queries }
 * @returns {import('./insights-engine.mjs').InsightResult}
 */
function buildInsight(pair, gscPageMetrics) {
    const { pageA, pageB, similarity } = pair;
    const metricsA = gscPageMetrics[pageA.url] || { clicks: 0, impressions: 0, queries: [] };
    const metricsB = gscPageMetrics[pageB.url] || { clicks: 0, impressions: 0, queries: [] };

    const combinedImpressions = metricsA.impressions + metricsB.impressions;
    const combinedClicks = metricsA.clicks + metricsB.clicks;

    // Determine severity
    const severity = classifySeverity(similarity, combinedImpressions);

    // Find shared queries (already cannibalizing in GSC data)
    const sharedQueries = metricsA.queries.filter(q => metricsB.queries.includes(q));
    const isAlsoKeywordCannibalized = sharedQueries.length > 0;

    // Determine winner (higher clicks)
    const [winner, loser] = metricsA.clicks >= metricsB.clicks
        ? [pageA, pageB]
        : [pageB, pageA];
    // Projected gain: consolidation could lift winner's CTR
    const projectedGain = Math.round(combinedImpressions * 0.03); // conservative 3% CTR lift

    // Strategy recommendation
    const strategy = similarity >= SIMILARITY_THRESHOLDS.NEAR_DUPLICATE
        ? 'merge'
        : similarity >= SIMILARITY_THRESHOLDS.HIGH
            ? 'consolidate'
            : 'differentiate';

    const strategyText = {
        merge: `Near-duplicate content — merge ${_shortPath(loser.url)} into ${_shortPath(winner.url)} and 301 redirect`,
        consolidate: `High overlap — consolidate the weaker page into ${_shortPath(winner.url)} or add canonical`,
        differentiate: `Moderate overlap — differentiate by targeting distinct intent angles`,
    };

    const similarityPct = Math.round(similarity * 100);

    return {
        type: 'semantic-cannibalization',
        severity,
        title: `${similarityPct}% content overlap: ${_shortPath(pageA.url)} ↔ ${_shortPath(pageB.url)}`,
        description: `These two pages have ${similarityPct}% content similarity based on their title and description. ${isAlsoKeywordCannibalized ? `They also compete for ${sharedQueries.length} shared keyword${sharedQueries.length > 1 ? 's' : ''} in GSC.` : 'GSC hasn\'t flagged this yet — proactive detection via content analysis.'}`,
        data: {
            pageA: { url: pageA.url, title: pageA.title, ...metricsA },
            pageB: { url: pageB.url, title: pageB.title, ...metricsB },
            similarity,
            similarityPct,
            sharedQueries,
            isAlsoKeywordCannibalized,
            strategy,
            combinedImpressions,
            combinedClicks,
        },
        suggestedAction: strategyText[strategy],
        projectedImpact: projectedGain,
        shareText: `🔍 Found ${similarityPct}% content overlap between two pages — semantic cannibalization detected before it shows up in rankings. Spotted by Visibility Engine.`,
    };
}

/**
 * Classify severity based on similarity level and combined impressions.
 */
function classifySeverity(similarity, combinedImpressions) {
    if (similarity >= SIMILARITY_THRESHOLDS.NEAR_DUPLICATE && combinedImpressions > 0) {
        return SEMANTIC_CANNIBALIZATION_SEVERITY.NEAR_DUPLICATE_TRAFFIC;
    }
    if (similarity >= SIMILARITY_THRESHOLDS.HIGH && combinedImpressions > 500) {
        return SEMANTIC_CANNIBALIZATION_SEVERITY.HIGH_SIM_HIGH_TRAFFIC;
    }
    if (similarity >= SIMILARITY_THRESHOLDS.HIGH && combinedImpressions > 100) {
        return SEMANTIC_CANNIBALIZATION_SEVERITY.HIGH_SIM_MOD_TRAFFIC;
    }
    return SEMANTIC_CANNIBALIZATION_SEVERITY.MODERATE;
}

// ─── Utilities ──────────────────────────────────────────────────────────────

function _shortPath(url) {
    try { return new URL(url).pathname; }
    catch { return url?.slice(0, 60) || ''; }
}

/**
 * Accept medium/high confidence pages; missing confidence defaults to true
 * for backward compatibility with older content-audit snapshots.
 */
function _isConfidenceEligible(page) {
    const confidence = page?.extractionConfidence || page?.elements?.extractionConfidence;
    return !confidence || confidence === 'high' || confidence === 'medium';
}
