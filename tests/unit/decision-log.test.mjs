/**
 * Authority Decision Log — Unit Tests
 *
 * Covers:
 *   - buildDecisionRecord shape
 *   - logAuthorityDecision KV write, capping, TTL, graceful degradation
 *   - getDecisionLog read, missing key, error handling
 *   - summarizeDecisionLog aggregate counts
 */

import { describe, it, expect, vi } from 'vitest';
import {
    buildDecisionRecord,
    logAuthorityDecision,
    getDecisionLog,
    summarizeDecisionLog,
    backfillAuthorityDecisionIds,
} from '../../src/governance/decision-log.mjs';
import { createMockKV } from '../helpers/mock-kv.js';

function makeValidDecision(overrides = {}) {
    return {
        allowed: true,
        mode: 'observe',
        contract: {
            decisionId: 'test-decision-id',
            actorTenantId: 'tenant-a',
            targetTenantId: 'tenant-a',
            authorityMode: 'system_autonomous',
            policyVersion: 'tenant-isolation-v1',
            consentMode: 'inherit_tenant_policy',
            approvedBy: 'auto_policy',
            issuedAt: '2026-05-06T00:00:00.000Z',
        },
        validation: { ok: true, errors: [] },
        enforcement: 'passed',
        ...overrides,
    };
}

// ── buildDecisionRecord ───────────────────────────────────────────────

describe('buildDecisionRecord', () => {
    it('maps all fields from a valid decision result', () => {
        const decision = makeValidDecision();
        const record = buildDecisionRecord(decision, 'enrichment_emit');

        expect(record.decisionId).toBe('test-decision-id');
        expect(record.source).toBe('enrichment_emit');
        expect(record.allowed).toBe(true);
        expect(record.enforcement).toBe('passed');
        expect(record.mode).toBe('observe');
        expect(record.reason).toBeNull();
        expect(record.actorTenantId).toBe('tenant-a');
        expect(record.targetTenantId).toBe('tenant-a');
        expect(record.authorityMode).toBe('system_autonomous');
        expect(record.policyVersion).toBe('tenant-isolation-v1');
        expect(record.consentMode).toBe('inherit_tenant_policy');
        expect(record.errors).toHaveLength(0);
        expect(record.ts).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });

    it('includes reason and errors for blocked decisions', () => {
        const decision = makeValidDecision({
            allowed: false,
            enforcement: 'blocked',
            reason: 'missing_actor_tenant_id,missing_target_tenant_id',
            validation: { ok: false, errors: ['missing_actor_tenant_id', 'missing_target_tenant_id'] },
        });
        const record = buildDecisionRecord(decision, 'backfill_sweep');
        expect(record.reason).toBe('missing_actor_tenant_id,missing_target_tenant_id');
        expect(record.errors).toEqual(['missing_actor_tenant_id', 'missing_target_tenant_id']);
    });

    it('defaults source to unknown when omitted', () => {
        const record = buildDecisionRecord(makeValidDecision());
        expect(record.source).toBe('unknown');
    });

    it('handles null contract gracefully', () => {
        const record = buildDecisionRecord({ allowed: true, enforcement: 'observed_violation', contract: null, validation: { ok: false, errors: ['no_authority_context'] } }, 'tracking_ingress');
        expect(record.decisionId).toBeTruthy();
        expect(record.actorTenantId).toBeNull();
        expect(record.source).toBe('tracking_ingress');
    });
});

// ── logAuthorityDecision ──────────────────────────────────────────────

describe('logAuthorityDecision', () => {
    it('writes a decision record to the daily KV bucket', async () => {
        const kv = createMockKV();
        const env = { KV_ANALYTICS: kv };
        const decision = makeValidDecision();

        await logAuthorityDecision(env, decision, 'enrichment_emit');

        const dateKey = new Date().toISOString().slice(0, 10);
        const records = await kv.get(`gov:decisions:${dateKey}`, 'json');
        expect(Array.isArray(records)).toBe(true);
        expect(records).toHaveLength(1);
        expect(records[0].source).toBe('enrichment_emit');
        expect(records[0].enforcement).toBe('passed');
    });

    it('accumulates multiple decisions in the same bucket', async () => {
        const kv = createMockKV();
        const env = { KV_ANALYTICS: kv };

        await logAuthorityDecision(env, makeValidDecision(), 'backfill_sweep');
        await logAuthorityDecision(env, makeValidDecision({ enforcement: 'observed_violation', allowed: true }), 'enrichment_emit');
        await logAuthorityDecision(env, makeValidDecision({ enforcement: 'blocked', allowed: false }), 'backfill_sweep');

        const dateKey = new Date().toISOString().slice(0, 10);
        const records = await kv.get(`gov:decisions:${dateKey}`, 'json');
        expect(records).toHaveLength(3);
        expect(records.map(r => r.enforcement)).toEqual(['passed', 'observed_violation', 'blocked']);
    });

    it('does nothing when KV_ANALYTICS is absent', async () => {
        // Should not throw.
        await expect(logAuthorityDecision({}, makeValidDecision(), 'enrichment_emit')).resolves.toBeUndefined();
        await expect(logAuthorityDecision(null, makeValidDecision(), 'enrichment_emit')).resolves.toBeUndefined();
    });

    it('does not throw when KV write fails', async () => {
        const kv = createMockKV();
        kv.put = vi.fn(async () => { throw new Error('KV write failed'); });
        kv.get = vi.fn(async () => null);
        const env = { KV_ANALYTICS: kv };
        vi.spyOn(console, 'warn').mockImplementation(() => { });

        // Should not propagate the KV error.
        await expect(logAuthorityDecision(env, makeValidDecision(), 'enrichment_emit')).resolves.toBeUndefined();
    });
});

// ── getDecisionLog ────────────────────────────────────────────────────

describe('getDecisionLog', () => {
    it('returns records for the current day', async () => {
        const kv = createMockKV();
        const env = { KV_ANALYTICS: kv };
        await logAuthorityDecision(env, makeValidDecision(), 'test');

        const records = await getDecisionLog(env);
        expect(Array.isArray(records)).toBe(true);
        expect(records.length).toBeGreaterThan(0);
    });

    it('returns records for a specified date', async () => {
        const kv = createMockKV();
        const env = { KV_ANALYTICS: kv };
        const dateKey = '2026-05-01';
        await kv.put(`gov:decisions:${dateKey}`, JSON.stringify([{ enforcement: 'passed', source: 'test' }]));

        const records = await getDecisionLog(env, dateKey);
        expect(records).toHaveLength(1);
        expect(records[0].source).toBe('test');
    });

    it('returns empty array when key does not exist', async () => {
        const env = { KV_ANALYTICS: createMockKV() };
        const records = await getDecisionLog(env, '2000-01-01');
        expect(records).toEqual([]);
    });

    it('returns empty array when KV_ANALYTICS absent', async () => {
        const records = await getDecisionLog({}, '2026-05-06');
        expect(records).toEqual([]);
    });
});

// ── summarizeDecisionLog ──────────────────────────────────────────────

describe('summarizeDecisionLog', () => {
    it('returns zero totals for empty array', () => {
        const s = summarizeDecisionLog([]);
        expect(s.total).toBe(0);
        expect(s.passed).toBe(0);
        expect(s.observed_violation).toBe(0);
        expect(s.blocked).toBe(0);
        expect(s.bypassed).toBe(0);
    });

    it('correctly counts each enforcement outcome', () => {
        const records = [
            { enforcement: 'passed', source: 'backfill_sweep' },
            { enforcement: 'passed', source: 'enrichment_emit' },
            { enforcement: 'observed_violation', source: 'tracking_ingress' },
            { enforcement: 'observed_violation', source: 'backfill_sweep' },
            { enforcement: 'blocked', source: 'enrichment_emit' },
            { enforcement: 'bypassed', source: 'tracking_ingress' },
        ];
        const s = summarizeDecisionLog(records);
        expect(s.total).toBe(6);
        expect(s.passed).toBe(2);
        expect(s.observed_violation).toBe(2);
        expect(s.blocked).toBe(1);
        expect(s.bypassed).toBe(1);
    });

    it('counts per-source breakdown', () => {
        const records = [
            { enforcement: 'passed', source: 'backfill_sweep' },
            { enforcement: 'passed', source: 'backfill_sweep' },
            { enforcement: 'observed_violation', source: 'tracking_ingress' },
        ];
        const s = summarizeDecisionLog(records);
        expect(s.sources['backfill_sweep']).toBe(2);
        expect(s.sources['tracking_ingress']).toBe(1);
    });
});

// ── backfillAuthorityDecisionIds ─────────────────────────────────────

describe('backfillAuthorityDecisionIds', () => {
    it('patches missing decisionId values in recent KV buckets', async () => {
        const kv = createMockKV();
        const env = { KV_ANALYTICS: kv };
        const dateKey = new Date().toISOString().slice(0, 10);
        await kv.put(
            `gov:decisions:${dateKey}`,
            JSON.stringify([
                { ts: '2026-05-06T00:00:00.000Z', source: 'tracking_ingress', allowed: true, enforcement: 'observed_violation', mode: 'observe', errors: ['no_authority_context'] },
                { decisionId: 'keep-me', ts: '2026-05-06T00:00:01.000Z', source: 'enrichment_emit', allowed: true, enforcement: 'passed', mode: 'observe', errors: [] },
            ])
        );

        const result = await backfillAuthorityDecisionIds(env, { daysBack: 1 });
        expect(result.scannedKeys).toBe(1);
        expect(result.patchedRecords).toBe(1);

        const updated = await kv.get(`gov:decisions:${dateKey}`, 'json');
        expect(updated[0].decisionId).toBeTruthy();
        expect(updated[1].decisionId).toBe('keep-me');
    });

    it('respects dryRun and does not write patched values', async () => {
        const kv = createMockKV();
        const env = { KV_ANALYTICS: kv };
        const dateKey = new Date().toISOString().slice(0, 10);
        await kv.put(
            `gov:decisions:${dateKey}`,
            JSON.stringify([
                { ts: '2026-05-06T00:00:00.000Z', source: 'tracking_ingress', allowed: true, enforcement: 'observed_violation', mode: 'observe', errors: ['no_authority_context'] },
            ])
        );

        const result = await backfillAuthorityDecisionIds(env, { daysBack: 1, dryRun: true });
        expect(result.dryRun).toBe(true);
        expect(result.patchedRecords).toBe(1);

        const unchanged = await kv.get(`gov:decisions:${dateKey}`, 'json');
        expect(unchanged[0].decisionId).toBeUndefined();
    });
});
