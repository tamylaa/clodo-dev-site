import { describe, it, expect } from 'vitest';
import {
    SIMILARITY_THRESHOLDS,
    SEMANTIC_CANNIBALIZATION_SEVERITY,
    SEMANTIC_CANNIBALIZATION_LIMITS,
    CLUSTER_SIGNAL_WEIGHTS,
    CLUSTER_SIGNAL_WEIGHTS_FALLBACK,
    CLUSTER_EMBEDDING_LIMITS,
    LINK_GRAPH_THRESHOLDS,
    LINK_GRAPH_SEVERITY,
    LINK_GRAPH_LIMITS,
    NER_CONFIG,
    cosineSimilarity,
} from '../../src/config/analysis-constants.mjs';

// ─── Constant Integrity ─────────────────────────────────────────────────────

describe('Analysis Constants', () => {
    describe('Similarity Thresholds', () => {
        it('should have thresholds in descending order', () => {
            expect(SIMILARITY_THRESHOLDS.NEAR_DUPLICATE).toBeGreaterThan(SIMILARITY_THRESHOLDS.HIGH);
            expect(SIMILARITY_THRESHOLDS.HIGH).toBeGreaterThan(SIMILARITY_THRESHOLDS.MEDIUM);
            expect(SIMILARITY_THRESHOLDS.MEDIUM).toBe(SIMILARITY_THRESHOLDS.MIN_FLAG);
        });

        it('should be in 0.0–1.0 range', () => {
            for (const v of Object.values(SIMILARITY_THRESHOLDS)) {
                expect(v).toBeGreaterThanOrEqual(0);
                expect(v).toBeLessThanOrEqual(1);
            }
        });

        it('should be frozen', () => {
            expect(Object.isFrozen(SIMILARITY_THRESHOLDS)).toBe(true);
        });
    });

    describe('Cluster Signal Weights', () => {
        it('should sum to 1.0 for 3-signal weights', () => {
            const sum = CLUSTER_SIGNAL_WEIGHTS.PAGE_ADJACENCY
                + CLUSTER_SIGNAL_WEIGHTS.NGRAM_SIMILARITY
                + CLUSTER_SIGNAL_WEIGHTS.EMBEDDING_SIMILARITY;
            expect(sum).toBeCloseTo(1.0);
        });

        it('should sum to 1.0 for fallback weights', () => {
            const sum = CLUSTER_SIGNAL_WEIGHTS_FALLBACK.PAGE_ADJACENCY
                + CLUSTER_SIGNAL_WEIGHTS_FALLBACK.NGRAM_SIMILARITY
                + CLUSTER_SIGNAL_WEIGHTS_FALLBACK.EMBEDDING_SIMILARITY;
            expect(sum).toBeCloseTo(1.0);
        });

        it('fallback should have zero embedding weight', () => {
            expect(CLUSTER_SIGNAL_WEIGHTS_FALLBACK.EMBEDDING_SIMILARITY).toBe(0);
        });

        it('should be frozen', () => {
            expect(Object.isFrozen(CLUSTER_SIGNAL_WEIGHTS)).toBe(true);
            expect(Object.isFrozen(CLUSTER_SIGNAL_WEIGHTS_FALLBACK)).toBe(true);
        });
    });

    describe('Link Graph Thresholds', () => {
        it('should have sensible defaults', () => {
            expect(LINK_GRAPH_THRESHOLDS.ORPHAN_MAX_INLINKS).toBeGreaterThanOrEqual(0);
            expect(LINK_GRAPH_THRESHOLDS.HUB_MIN_OUTLINKS).toBeGreaterThan(LINK_GRAPH_THRESHOLDS.ORPHAN_MAX_INLINKS);
            expect(LINK_GRAPH_THRESHOLDS.CONCENTRATION_WARN).toBeGreaterThan(0);
            expect(LINK_GRAPH_THRESHOLDS.CONCENTRATION_WARN).toBeLessThanOrEqual(1);
        });
    });

    describe('NER Config', () => {
        it('should have fallback to heuristic enabled', () => {
            expect(NER_CONFIG.FALLBACK_TO_HEURISTIC).toBe(true);
        });

        it('should have standard entity type mappings', () => {
            expect(NER_CONFIG.ENTITY_TYPES.PER).toBe('person');
            expect(NER_CONFIG.ENTITY_TYPES.ORG).toBe('organization');
            expect(NER_CONFIG.ENTITY_TYPES.LOC).toBe('location');
        });
    });
});

// ─── Cosine Similarity ──────────────────────────────────────────────────────

describe('cosineSimilarity', () => {
    it('should return 1.0 for identical vectors', () => {
        expect(cosineSimilarity([1, 0, 0], [1, 0, 0])).toBeCloseTo(1.0);
        expect(cosineSimilarity([0.5, 0.5], [0.5, 0.5])).toBeCloseTo(1.0);
    });

    it('should return 0 for orthogonal vectors', () => {
        expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
    });

    it('should return a value between 0 and 1 for typical vectors', () => {
        const sim = cosineSimilarity([1, 2, 3], [4, 5, 6]);
        expect(sim).toBeGreaterThan(0);
        expect(sim).toBeLessThanOrEqual(1);
    });

    it('should return 0 for empty vectors', () => {
        expect(cosineSimilarity([], [])).toBe(0);
        expect(cosineSimilarity(null, [1, 2])).toBe(0);
        expect(cosineSimilarity([1, 2], null)).toBe(0);
    });

    it('should return 0 for mismatched lengths', () => {
        expect(cosineSimilarity([1, 2], [1, 2, 3])).toBe(0);
    });

    it('should return 0 for zero vectors', () => {
        expect(cosineSimilarity([0, 0, 0], [1, 2, 3])).toBe(0);
    });

    it('should be symmetric', () => {
        const a = [1, 3, 5, 7];
        const b = [2, 4, 6, 8];
        expect(cosineSimilarity(a, b)).toBeCloseTo(cosineSimilarity(b, a));
    });

    it('should handle negative vectors (clamped to 0)', () => {
        // Opposite vectors → cosine = -1 → clamped to 0
        expect(cosineSimilarity([1, 0], [-1, 0])).toBe(0);
    });
});
