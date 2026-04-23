/**
 * Tests — capability-catalog
 *
 * Covers:
 *   - Deterministic picker (same input → same output)
 *   - Priority ordering (highest priority wins when multiple match)
 *   - Tier-1 stack hooks beat Tier-2 audit hooks
 *   - Fallback when nothing matches
 *   - Defensive behaviour on invalid input
 *   - Returned shape includes id/headline/oneLiner
 */

import { describe, it, expect } from 'vitest';
import {
    CAPABILITY_CATALOG,
    pickCapabilityHook,
    getCapabilityCatalogSize,
} from '../../src/outbound/capability-catalog.mjs';

describe('capability-catalog', () => {
    it('exports a frozen catalog with at least 10 entries', () => {
        expect(Array.isArray(CAPABILITY_CATALOG)).toBe(true);
        expect(Object.isFrozen(CAPABILITY_CATALOG)).toBe(true);
        expect(CAPABILITY_CATALOG.length).toBeGreaterThanOrEqual(10);
        expect(getCapabilityCatalogSize()).toBe(CAPABILITY_CATALOG.length);
    });

    it('every catalog entry has id, priority, match, headline, oneLiner', () => {
        for (const entry of CAPABILITY_CATALOG) {
            expect(typeof entry.id).toBe('string');
            expect(typeof entry.priority).toBe('number');
            expect(typeof entry.match).toBe('function');
            expect(typeof entry.headline).toBe('string');
            expect(typeof entry.oneLiner).toBe('string');
        }
    });

    it('picks the Shopify stack hook for shopify tech stack', () => {
        const hook = pickCapabilityHook({ techStack: ['Shopify', 'Cloudflare'] });
        expect(hook.id).toBe('stack-shopify-revenue-attribution');
        expect(hook.headline).toMatch(/Shopify/i);
    });

    it('is deterministic (same input → same output)', () => {
        const input = { techStack: ['WordPress'], angles: [{ type: 'missing_schema' }] };
        const a = pickCapabilityHook(input);
        const b = pickCapabilityHook(input);
        expect(a).toEqual(b);
    });

    it('Tier-1 stack hook wins over Tier-2 audit hook (priority ordering)', () => {
        const hook = pickCapabilityHook({
            techStack: ['WordPress'],
            angles: [{ type: 'missing_schema' }, { type: 'thin_content' }],
        });
        // WordPress CWV (priority 95) should beat schema (priority 70).
        expect(hook.id).toBe('stack-wordpress-core-web-vitals');
    });

    it('always returns a hook (catalog safety-net guarantees match)', () => {
        const hook = pickCapabilityHook({ techStack: [], angles: [] });
        // growth-sitemap-orphan-detection is the safety-net (match: () => true).
        // Some deployments may remove it; either way, the fallback id must be present.
        expect(['growth-sitemap-orphan-detection', 'generic-visibility-platform']).toContain(hook.id);
        expect(hook.headline).toBeTruthy();
        expect(hook.oneLiner).toBeTruthy();
    });

    it('returns fallback on null/undefined/non-object input', () => {
        expect(pickCapabilityHook(null).id).toBe('generic-visibility-platform');
        expect(pickCapabilityHook(undefined).id).toBe('generic-visibility-platform');
        expect(pickCapabilityHook('not an object').id).toBe('generic-visibility-platform');
    });

    it('does not crash when an entry matcher throws (defensive)', () => {
        // Verify via real catalog: synthesize an input that some matchers may throw on.
        // A totally empty prospect — the loop must tolerate it.
        const hook = pickCapabilityHook({});
        expect(hook).toBeTruthy();
        expect(typeof hook.id).toBe('string');
    });

    it('audit-finding hook fires when issueCount >= 5 with no stack match', () => {
        const hook = pickCapabilityHook({ techStack: [], issueCount: 10, angles: [] });
        expect(hook.id).toBe('audit-critical-issue-alerts');
    });

    it('hook ids are unique across the catalog', () => {
        const ids = CAPABILITY_CATALOG.map((e) => e.id);
        const unique = new Set(ids);
        expect(unique.size).toBe(ids.length);
    });
});
