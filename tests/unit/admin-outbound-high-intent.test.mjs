/**
 * Tests — handleAdminOutboundHighIntent
 *
 * Covers:
 *   - Unauthorized access rejection (403)
 *   - Default filter values (minScore, limit) from config
 *   - Capability breakdown aggregation
 *   - JSON format output shape
 *   - Tech + industry filter application
 *   - Over-fetch + slice to final limit
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockIsServiceBindingOrAdmin = vi.fn(() => true);
vi.mock('../../src/workers/middleware.mjs', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        isServiceBindingOrAdmin: (...args) => mockIsServiceBindingOrAdmin(...args),
        jsonError: actual.jsonError,
    };
});

const { handleAdminOutboundHighIntent } = await import('../../src/workers/admin-outbound-dashboard.mjs');
const { HIGH_INTENT_LIMITS } = await import('../../src/config/outbound-admin-config.mjs');

function row(overrides = {}) {
    return {
        id: 1,
        domain: 'example.com',
        company_name: 'Example',
        contact_email: 'owner@example.com',
        contact_name: 'Owner',
        contact_title: 'CEO',
        source: 'hackernews',
        score: 90,
        industry: 'saas',
        employee_range: '11-50',
        status: 'qualified',
        raw_data: JSON.stringify({ auditScore: 75, auditGrade: 'B', angles: [], issueCount: 2, passCount: 15 }),
        tech_stack: JSON.stringify(['Shopify']),
        prev_tech_stack: '[]',
        linkedin_url: null,
        source_url: 'https://example.com',
        enriched_at: '2026-04-22T00:00:00Z',
        qualified_at: '2026-04-22T00:00:00Z',
        last_engaged_at: null,
        ...overrides,
    };
}

function ctx({ url = 'https://test.dev/admin/outbound/high-intent', rows = [] } = {}) {
    let capturedSql = null;
    let capturedBinds = null;
    const env = {
        ADMIN_TOKEN: 'token',
        DB: {
            prepare: vi.fn((sql) => {
                capturedSql = sql;
                return {
                    bind: vi.fn(function (...params) {
                        capturedBinds = params;
                        return this;
                    }),
                    all: vi.fn(async () => ({ results: rows })),
                };
            }),
        },
    };
    const reqRaw = new Request(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${env.ADMIN_TOKEN}` },
    });
    return {
        req: { raw: reqRaw, url, param: () => null },
        env,
        url,
        json: vi.fn((data) => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })),
        html: vi.fn((str) => new Response(str, { headers: { 'Content-Type': 'text/html' } })),
        _capturedSql: () => capturedSql,
        _capturedBinds: () => capturedBinds,
    };
}

describe('handleAdminOutboundHighIntent', () => {
    beforeEach(() => {
        mockIsServiceBindingOrAdmin.mockReset();
        mockIsServiceBindingOrAdmin.mockReturnValue(true);
    });

    it('rejects unauthorized (403)', async () => {
        mockIsServiceBindingOrAdmin.mockReturnValue(false);
        const c = ctx();
        const resp = await handleAdminOutboundHighIntent(c);
        expect(resp.status).toBe(403);
    });

    it('uses config defaults for minScore + limit', async () => {
        const c = ctx({ url: 'https://test.dev/admin/outbound/high-intent?format=json' });
        await handleAdminOutboundHighIntent(c);
        const binds = c._capturedBinds();
        expect(binds[0]).toBe(HIGH_INTENT_LIMITS.MIN_SCORE_DEFAULT);
        expect(binds[1]).toBe(HIGH_INTENT_LIMITS.LIMIT_DEFAULT * HIGH_INTENT_LIMITS.OVERFETCH_MULTIPLIER);
    });

    it('clamps minScore to ceiling', async () => {
        const c = ctx({ url: 'https://test.dev/admin/outbound/high-intent?format=json&minScore=999' });
        await handleAdminOutboundHighIntent(c);
        expect(c._capturedBinds()[0]).toBe(HIGH_INTENT_LIMITS.MIN_SCORE_CEILING);
    });

    it('returns JSON with summary + prospects + capabilityBreakdown', async () => {
        const rows = [row({ id: 1, score: 95 }), row({ id: 2, score: 90, tech_stack: JSON.stringify(['WordPress']) })];
        const c = ctx({ url: 'https://test.dev/admin/outbound/high-intent?format=json', rows });
        const resp = await handleAdminOutboundHighIntent(c);
        const body = await resp.json();
        expect(body.ok).toBe(true);
        expect(body.prospects).toHaveLength(2);
        expect(body.summary.total).toBe(2);
        expect(body.summary.capabilityBreakdown['stack-shopify-revenue-attribution']).toBe(1);
        expect(body.summary.capabilityBreakdown['stack-wordpress-core-web-vitals']).toBe(1);
    });

    it('filters by techContains (case-insensitive substring)', async () => {
        const rows = [
            row({ id: 1, tech_stack: JSON.stringify(['Shopify']) }),
            row({ id: 2, tech_stack: JSON.stringify(['WordPress']) }),
        ];
        const c = ctx({ url: 'https://test.dev/admin/outbound/high-intent?format=json&techContains=shop', rows });
        const resp = await handleAdminOutboundHighIntent(c);
        const body = await resp.json();
        expect(body.prospects).toHaveLength(1);
        expect(body.prospects[0].id).toBe(1);
    });

    it('filters by industry (case-insensitive substring)', async () => {
        const rows = [row({ id: 1, industry: 'saas' }), row({ id: 2, industry: 'ecommerce' })];
        const c = ctx({ url: 'https://test.dev/admin/outbound/high-intent?format=json&industry=saas', rows });
        const resp = await handleAdminOutboundHighIntent(c);
        const body = await resp.json();
        expect(body.prospects).toHaveLength(1);
        expect(body.prospects[0].id).toBe(1);
    });

    it('renders HTML by default', async () => {
        const c = ctx({ rows: [row()] });
        const resp = await handleAdminOutboundHighIntent(c);
        const text = await resp.text();
        expect(resp.headers.get('Content-Type')).toContain('text/html');
        expect(text).toContain('High-Intent Queue');
        expect(text).toContain('data-enqueue'); // action row present
        expect(text).toContain('/admin/outbound/prospect/1'); // timeline link
    });
});
