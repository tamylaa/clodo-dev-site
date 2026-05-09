/**
 * Authority Enforcement — Integration Tests
 *
 * Exercises the governance enforcement path end-to-end through the
 * outbound tracking ingress and validates observe-vs-enforce behaviour
 * against the authority-contract module.
 *
 * Tests:
 *   - Tracking ingress: absent authority context → observed_violation logged, request allowed
 *   - Tracking ingress: valid forwarded authority contract → passes and is logged
 *   - Tracking ingress: invalid forwarded contract + enforce mode → request blocked
 *   - Tracking ingress: invalid forwarded contract + observe mode → request allowed
 *   - Decision log records are written for every evaluated authority check
 *   - Enrichment emit path: authority blocked in enforce mode → early return (no emit)
 *   - Enrichment emit path: authority allowed in observe mode → emit proceeds
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { handleOutboundTrackingEvent } from '../../src/outbound/outbound-tracking.mjs';
import { getDecisionLog } from '../../src/governance/decision-log.mjs';
import { createMockKV } from '../helpers/mock-kv.js';

// ── Helpers ──────────────────────────────────────────────────────────

function makeKV() {
    return createMockKV();
}

function makeDB(data = {}) {
    return {
        prepare(sql) {
            return {
                bind(...params) {
                    return {
                        async first() {
                            const email = params[0];
                            return data[email] ?? null;
                        },
                        async run() {
                            return { success: true, meta: { changes: 1 } };
                        },
                    };
                },
            };
        },
    };
}

function makeEnv(dbData = {}, envOverrides = {}) {
    return {
        DB: makeDB(dbData),
        KV_ANALYTICS: makeKV(),
        ...envOverrides,
    };
}

function trackingRequest(body) {
    return new Request('https://analytics/api/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
}

const VALID_AUTHORITY_CONTRACT = {
    actorTenantId: 'tenant-a',
    targetTenantId: 'tenant-a',
    authorityMode: 'system_autonomous',
    policyVersion: 'tenant-isolation-v1',
    consentMode: 'inherit_tenant_policy',
    approvedBy: 'auto_policy',
    decisionId: 'test-decision-abc',
};

const INVALID_AUTHORITY_CONTRACT = {
    actorTenantId: '', // missing
    targetTenantId: '', // missing
    authorityMode: 'system_autonomous',
    policyVersion: 'tenant-isolation-v1',
    consentMode: 'inherit_tenant_policy',
    approvedBy: 'auto_policy',
};

// ══════════════════════════════════════════════════════════════════════
// Tracking Ingress — Authority Observation Layer
// ══════════════════════════════════════════════════════════════════════

describe('outbound tracking ingress — authority observation', () => {
    let env;

    beforeEach(() => {
        env = makeEnv({ 'user@example.com': { status: 'qualified' } });
        vi.spyOn(console, 'warn').mockImplementation(() => { });
        vi.spyOn(console, 'error').mockImplementation(() => { });
    });

    it('allows requests with no authority context (existing Brevo webhook flows)', async () => {
        const req = trackingRequest({
            type: 'outbound.email_sent',
            source: 'visibility-marketing',
            data: { email: 'user@example.com' },
            // No authorityContract field — matches Brevo origination path.
        });
        const res = await handleOutboundTrackingEvent(req, env);
        expect(res.status).toBe(200);
    });

    it('logs an observed_violation when authority context is absent', async () => {
        const req = trackingRequest({
            type: 'outbound.email_opened',
            source: 'visibility-marketing',
            data: { email: 'user@example.com' },
        });
        await handleOutboundTrackingEvent(req, env);

        const records = await getDecisionLog(env);
        const ingressRecords = records.filter(r => r.source === 'tracking_ingress');
        expect(ingressRecords.length).toBeGreaterThan(0);
        expect(ingressRecords[0].enforcement).toBe('observed_violation');
        expect(ingressRecords[0].reason).toBe('no_authority_context');
        expect(ingressRecords[0].allowed).toBe(true);
    });

    it('allows and logs as passed when a valid authority contract is forwarded', async () => {
        const req = trackingRequest({
            type: 'outbound.email_opened',
            source: 'visibility-marketing',
            data: {
                email: 'user@example.com',
                authorityContract: VALID_AUTHORITY_CONTRACT,
            },
        });
        const res = await handleOutboundTrackingEvent(req, env);
        expect(res.status).toBe(200);

        const records = await getDecisionLog(env);
        const ingressRecords = records.filter(r => r.source === 'tracking_ingress');
        expect(ingressRecords.length).toBeGreaterThan(0);
        expect(ingressRecords[0].enforcement).toBe('passed');
        expect(ingressRecords[0].allowed).toBe(true);
    });

    it('allows request with invalid contract when mode is observe (default)', async () => {
        // Default mode is observe — invalid contracts should still pass.
        const req = trackingRequest({
            type: 'outbound.email_bounced',
            source: 'visibility-marketing',
            data: {
                email: 'user@example.com',
                authorityContract: INVALID_AUTHORITY_CONTRACT,
            },
        });
        const res = await handleOutboundTrackingEvent(req, env);
        expect(res.status).toBe(200);

        const records = await getDecisionLog(env);
        const ingressRecords = records.filter(r => r.source === 'tracking_ingress');
        expect(ingressRecords[0].enforcement).toBe('observed_violation');
        expect(ingressRecords[0].allowed).toBe(true);
    });

    it('blocks request with invalid forwarded contract when mode is enforce', async () => {
        env = makeEnv(
            { 'user@example.com': { status: 'qualified' } },
            { OUTBOUND_AUTHORITY_ENFORCEMENT_MODE: 'enforce' }
        );
        const req = trackingRequest({
            type: 'outbound.email_bounced',
            source: 'visibility-marketing',
            data: {
                email: 'user@example.com',
                authorityContract: INVALID_AUTHORITY_CONTRACT,
            },
        });
        const res = await handleOutboundTrackingEvent(req, env);
        expect(res.status).toBe(403);
        const body = await res.json();
        expect(body.error).toBe('Authority contract invalid');
    });

    it('allows request with absent contract even in enforce mode', async () => {
        // Absent authority = external Brevo webhook, never blocked regardless of mode.
        env = makeEnv(
            { 'user@example.com': { status: 'qualified' } },
            { OUTBOUND_AUTHORITY_ENFORCEMENT_MODE: 'enforce' }
        );
        const req = trackingRequest({
            type: 'outbound.email_sent',
            source: 'visibility-marketing',
            data: { email: 'user@example.com' },
        });
        const res = await handleOutboundTrackingEvent(req, env);
        expect(res.status).toBe(200);
    });
});

// ══════════════════════════════════════════════════════════════════════
// Tracking Ingress — Tenant-Scoped Predicates
// ══════════════════════════════════════════════════════════════════════

describe('outbound tracking ingress — tenant-scoped predicates', () => {
    beforeEach(() => {
        vi.spyOn(console, 'warn').mockImplementation(() => { });
        vi.spyOn(console, 'error').mockImplementation(() => { });
    });

    it('passes tenantId through when present in event data', async () => {
        const dbCalls = [];
        const db = {
            prepare(sql) {
                return {
                    bind(...params) {
                        dbCalls.push({ sql, params });
                        return {
                            async first() { return { status: 'sent' }; },
                            async run() { return { success: true, meta: { changes: 1 } }; },
                        };
                    },
                };
            },
        };
        const env = { DB: db, KV_ANALYTICS: makeKV() };

        const req = trackingRequest({
            type: 'outbound.email_opened',
            source: 'visibility-marketing',
            data: { email: 'user@example.com', tenantId: 'site-42' },
        });
        await handleOutboundTrackingEvent(req, env);

        // At least one DB call should include site-42 as a predicate parameter.
        const tenantScopedCalls = dbCalls.filter(c => c.params.includes('site-42'));
        expect(tenantScopedCalls.length).toBeGreaterThan(0);
    });

    it('skips claim mutation when no tenantId in data', async () => {
        const dbCalls = [];
        const db = {
            prepare(sql) {
                return {
                    bind(...params) {
                        dbCalls.push({ sql, params });
                        return {
                            async first() { return { status: 'sent' }; },
                            async run() { return { success: true, meta: { changes: 1 } }; },
                        };
                    },
                };
            },
        };
        const env = { DB: db, KV_ANALYTICS: makeKV() };

        const req = trackingRequest({
            type: 'outbound.email_opened',
            source: 'visibility-marketing',
            data: { email: 'user@example.com' }, // No tenantId
        });
        await handleOutboundTrackingEvent(req, env);

        // Tenant context is required for claim mutation.
        // Without tenantId, tracking should not issue claim-state queries.
        const claimQueries = dbCalls.filter(
            c => c.sql.includes('lead_claims') || c.sql.includes('JOIN lead_sources')
        );
        expect(claimQueries.length).toBe(0);
    });
});

// ══════════════════════════════════════════════════════════════════════
// Authority Enforcement — observe vs enforce (contract-level)
// ══════════════════════════════════════════════════════════════════════

describe('evaluateAuthorityContract via tracking ingress — observe vs enforce', () => {
    beforeEach(() => {
        vi.spyOn(console, 'warn').mockImplementation(() => { });
    });

    it('observe mode: invalid forwarded contract → allowed, observed_violation logged', async () => {
        const env = makeEnv({}, { OUTBOUND_AUTHORITY_ENFORCEMENT_MODE: 'observe' });
        const req = trackingRequest({
            type: 'outbound.email_sent',
            source: 'visibility-marketing',
            data: {
                email: 'x@example.com',
                authorityContract: INVALID_AUTHORITY_CONTRACT,
            },
        });
        const res = await handleOutboundTrackingEvent(req, env);
        expect(res.status).toBe(200);

        const records = await getDecisionLog(env);
        const relevant = records.filter(r => r.source === 'tracking_ingress' && r.enforcement === 'observed_violation');
        expect(relevant.length).toBeGreaterThan(0);
    });

    it('enforce mode: valid forwarded contract → allowed, passed logged', async () => {
        const env = makeEnv({}, { OUTBOUND_AUTHORITY_ENFORCEMENT_MODE: 'enforce' });
        const req = trackingRequest({
            type: 'outbound.email_sent',
            source: 'visibility-marketing',
            data: {
                email: 'x@example.com',
                authorityContract: VALID_AUTHORITY_CONTRACT,
            },
        });
        const res = await handleOutboundTrackingEvent(req, env);
        expect(res.status).toBe(200);

        const records = await getDecisionLog(env);
        const relevant = records.filter(r => r.source === 'tracking_ingress' && r.enforcement === 'passed');
        expect(relevant.length).toBeGreaterThan(0);
    });
});
