/**
 * Tests — buildOutboundPayload
 *
 * Covers:
 *   - Accepts raw D1 row (snake_case, JSON strings)
 *   - Accepts normalized object (camelCase)
 *   - Parses raw_data / tech_stack / prev_tech_stack safely
 *   - Attaches a capability hook deterministically
 *   - Includes the batchId (default or override)
 *   - Handles malformed JSON without throwing
 *   - Throws TypeError on invalid input
 */

import { describe, it, expect } from 'vitest';
import { buildOutboundPayload } from '../../src/outbound/outbound-payload.mjs';

describe('buildOutboundPayload', () => {
    it('throws TypeError when row is missing', () => {
        expect(() => buildOutboundPayload(null)).toThrow(TypeError);
        expect(() => buildOutboundPayload(undefined)).toThrow(TypeError);
        expect(() => buildOutboundPayload('row')).toThrow(TypeError);
    });

    it('builds a payload from a snake_case D1 row with JSON strings', () => {
        const row = {
            id: 42,
            domain: 'acme.example',
            company_name: 'Acme',
            contact_email: 'owner@acme.example',
            contact_name: 'Owner',
            contact_title: 'CEO',
            source: 'hackernews',
            score: 88,
            industry: 'saas',
            employee_range: '11-50',
            tech_stack: JSON.stringify(['Shopify', 'Cloudflare']),
            prev_tech_stack: JSON.stringify(['WordPress']),
            raw_data: JSON.stringify({
                auditScore: 72,
                auditGrade: 'B',
                issueCount: 3,
                passCount: 18,
                angles: [{ type: 'missing_schema', hook: 'Schema missing', detail: 'No JSON-LD' }],
                auditedPages: ['/', '/pricing', '/docs'],
                primaryTopic: 'ecommerce',
                reportUrl: 'https://reports.example/42',
                socialHandles: { linkedin: 'https://linkedin.com/company/acme' },
            }),
        };

        const p = buildOutboundPayload(row, { batchId: 'unit-test' });

        expect(p.prospectId).toBe(42);
        expect(p.domain).toBe('acme.example');
        expect(p.companyName).toBe('Acme');
        expect(p.contactEmail).toBe('owner@acme.example');
        expect(p.techStack).toEqual(['Shopify', 'Cloudflare']);
        expect(p.prevTechStack).toEqual(['WordPress']);
        expect(p.auditScore).toBe(72);
        expect(p.auditGrade).toBe('B');
        expect(p.issueCount).toBe(3);
        expect(p.passCount).toBe(18);
        expect(p.primaryTopic).toBe('ecommerce');
        expect(p.auditedPages).toEqual(['/', '/pricing', '/docs']);
        expect(p.auditedPagesCount).toBe(3);
        expect(p.reportUrl).toBe('https://reports.example/42');
        expect(p.socialHandles).toEqual({ linkedin: 'https://linkedin.com/company/acme' });
        expect(p.angles).toHaveLength(1);
        expect(p.batchId).toBe('unit-test');
    });

    it('attaches a capability hook (Shopify → revenue attribution)', () => {
        const row = {
            id: 1,
            domain: 'x.com',
            tech_stack: JSON.stringify(['Shopify']),
            raw_data: JSON.stringify({}),
        };
        const p = buildOutboundPayload(row);
        expect(p.capabilityHook).toBeTruthy();
        expect(p.capabilityHook.id).toBe('stack-shopify-revenue-attribution');
    });

    it('always attaches a hook when no specific signals match', () => {
        const row = { id: 1, domain: 'y.com', tech_stack: '[]', raw_data: '{}' };
        const p = buildOutboundPayload(row);
        // Catalog safety-net (priority 30) or generic fallback — either is valid.
        expect(p.capabilityHook).toBeTruthy();
        expect(typeof p.capabilityHook.id).toBe('string');
        expect(p.capabilityHook.headline).toBeTruthy();
    });

    it('accepts a camelCase normalized object', () => {
        const input = {
            id: 7,
            domain: 'demo.com',
            companyName: 'Demo',
            contactEmail: 'a@b.c',
            techStack: ['WordPress'],
            prevTechStack: [],
            auditScore: 80,
            auditGrade: 'A',
            issueCount: 1,
            passCount: 20,
            angles: [],
            auditedPages: ['/', '/features'],
            primaryTopic: 'blog',
        };
        const p = buildOutboundPayload(input);
        expect(p.prospectId).toBe(7);
        expect(p.companyName).toBe('Demo');
        expect(p.contactEmail).toBe('a@b.c');
        expect(p.techStack).toEqual(['WordPress']);
        expect(p.auditScore).toBe(80);
        expect(p.auditedPages).toEqual(['/', '/features']);
        expect(p.auditedPagesCount).toBe(2);
        expect(p.capabilityHook.id).toBe('stack-wordpress-core-web-vitals');
    });

    it('handles malformed JSON gracefully', () => {
        const row = {
            id: 9,
            domain: 'bad.com',
            tech_stack: '{not json',
            prev_tech_stack: 'also bad',
            raw_data: '###',
        };
        const p = buildOutboundPayload(row);
        expect(p.techStack).toEqual([]);
        expect(p.prevTechStack).toEqual([]);
        expect(p.auditScore).toBeNull();
        expect(p.capabilityHook).toBeTruthy();
    });

    it('generates a batchId when one is not provided', () => {
        const row = { id: 1, domain: 'z.com', tech_stack: '[]', raw_data: '{}' };
        const p = buildOutboundPayload(row);
        expect(typeof p.batchId).toBe('string');
        expect(p.batchId.startsWith('outbound-')).toBe(true);
    });

    it('produces deterministic capability hooks for identical input', () => {
        const row = {
            id: 1,
            domain: 'a.com',
            tech_stack: JSON.stringify(['Webflow']),
            raw_data: JSON.stringify({ issueCount: 10 }),
        };
        const p1 = buildOutboundPayload(row, { batchId: 'b' });
        const p2 = buildOutboundPayload(row, { batchId: 'b' });
        expect(p1.capabilityHook).toEqual(p2.capabilityHook);
    });
});
