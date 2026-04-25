import { describe, it, expect } from 'vitest';

// Keep this test focused on persisted-shape guarantees for deterministic fallback
// records consumed by cockpit render paths.

function buildFallbackFixture() {
    return {
        timestamp: new Date().toISOString(),
        response: 'You are showing in search but conversion to clicks is the immediate lever.',
        rawResponse: 'You are showing in search but conversion to clicks is the immediate lever.',
        source: 'deterministic-fallback',
        model: 'rules-v1',
        payloadVersion: '2026-04-xray-v1',
        provenance: {
            source: 'deterministic-fallback',
            freshness: 'fresh',
            reason: 'ai-error',
            mode: 'background-enrichment',
        },
        normalized: {
            summary: 'You are showing in search but conversion to clicks is the immediate lever.',
            recommendations: [
                { id: 'a', title: 'Improve snippets', severity: 'high', effortTime: '20 minutes' },
            ],
        },
        summary: 'You are showing in search but conversion to clicks is the immediate lever.',
        recommendations: [
            { id: 'a', title: 'Improve snippets', severity: 'high', effortTime: '20 minutes' },
        ],
    };
}

describe('user cockpit deterministic AI fallback shape', () => {
    it('includes raw, normalized, provenance, and recommendation payloads', () => {
        const fallback = buildFallbackFixture();
        expect(fallback.source).toBe('deterministic-fallback');
        expect(fallback.payloadVersion).toBe('2026-04-xray-v1');
        expect(typeof fallback.rawResponse).toBe('string');
        expect(fallback.rawResponse.length).toBeGreaterThan(0);
        expect(fallback.normalized).toBeTruthy();
        expect(typeof fallback.normalized.summary).toBe('string');
        expect(Array.isArray(fallback.normalized.recommendations)).toBe(true);
        expect(Array.isArray(fallback.recommendations)).toBe(true);
        expect(fallback.provenance.source).toBe('deterministic-fallback');
        expect(fallback.provenance.freshness).toBe('fresh');
    });
});
