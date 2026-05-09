/**
 * Authority Contract — Unit Tests
 *
 * Covers:
 *   - generateDecisionId (format, uniqueness)
 *   - buildAuthorityContract (defaults, trimming, decisionId generation)
 *   - validateAuthorityContract (per-field error taxonomy)
 *   - evaluateAuthorityContract across all three enforcement modes
 *     (off, observe, enforce) with valid and invalid contracts
 *   - resolveAuthorityEnforcementMode (env var parsing + fallbacks)
 */

import { describe, it, expect } from 'vitest';
import {
    generateDecisionId,
    buildAuthorityContract,
    validateAuthorityContract,
    evaluateAuthorityContract,
    resolveAuthorityEnforcementMode,
} from '../../src/governance/authority-contract.mjs';

// ── generateDecisionId ────────────────────────────────────────────────

describe('generateDecisionId', () => {
    it('returns a non-empty string', () => {
        expect(typeof generateDecisionId()).toBe('string');
        expect(generateDecisionId().length).toBeGreaterThan(0);
    });

    it('generates unique values across calls', () => {
        const ids = new Set(Array.from({ length: 20 }, generateDecisionId));
        expect(ids.size).toBe(20);
    });
});

// ── buildAuthorityContract ────────────────────────────────────────────

describe('buildAuthorityContract', () => {
    it('fills all defaults when input is empty', () => {
        const c = buildAuthorityContract({});
        expect(c.authorityMode).toBe('system_autonomous');
        expect(c.policyVersion).toBe('tenant-isolation-v1');
        expect(c.consentMode).toBe('inherit_tenant_policy');
        expect(c.approvedBy).toBe('auto_policy');
        expect(c.decisionId).toBeTruthy();
        expect(c.issuedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });

    it('preserves provided values over defaults', () => {
        const c = buildAuthorityContract({
            actorTenantId: 'master-1',
            targetTenantId: 'sub-2',
            authorityMode: 'master_delegated',
            policyVersion: 'v2',
            consentMode: 'explicit_opt_in',
            approvedBy: 'admin@example.com',
            decisionId: 'fixed-id',
        });
        expect(c.actorTenantId).toBe('master-1');
        expect(c.targetTenantId).toBe('sub-2');
        expect(c.authorityMode).toBe('master_delegated');
        expect(c.policyVersion).toBe('v2');
        expect(c.consentMode).toBe('explicit_opt_in');
        expect(c.approvedBy).toBe('admin@example.com');
        expect(c.decisionId).toBe('fixed-id');
    });

    it('trims whitespace from all string fields', () => {
        const c = buildAuthorityContract({
            actorTenantId: '  master-1  ',
            targetTenantId: '  sub-2  ',
            authorityMode: '  master_delegated  ',
        });
        expect(c.actorTenantId).toBe('master-1');
        expect(c.targetTenantId).toBe('sub-2');
        expect(c.authorityMode).toBe('master_delegated');
    });

    it('generates a fresh decisionId when none is provided', () => {
        const c1 = buildAuthorityContract({});
        const c2 = buildAuthorityContract({});
        expect(c1.decisionId).toBeTruthy();
        expect(c2.decisionId).toBeTruthy();
        expect(c1.decisionId).not.toBe(c2.decisionId);
    });

    it('does not override a provided decisionId', () => {
        const c = buildAuthorityContract({ decisionId: 'stable-id' });
        expect(c.decisionId).toBe('stable-id');
    });
});

// ── validateAuthorityContract ─────────────────────────────────────────

describe('validateAuthorityContract', () => {
    const VALID = {
        actorTenantId: 'tenant-a',
        targetTenantId: 'tenant-b',
        authorityMode: 'system_autonomous',
        policyVersion: 'tenant-isolation-v1',
        consentMode: 'inherit_tenant_policy',
        approvedBy: 'auto_policy',
    };

    it('returns ok:true for a fully valid contract', () => {
        const { ok, errors } = validateAuthorityContract(VALID);
        expect(ok).toBe(true);
        expect(errors).toHaveLength(0);
    });

    it('errors on missing actorTenantId', () => {
        const { ok, errors } = validateAuthorityContract({ ...VALID, actorTenantId: '' });
        expect(ok).toBe(false);
        expect(errors).toContain('missing_actor_tenant_id');
    });

    it('errors on missing targetTenantId', () => {
        const { ok, errors } = validateAuthorityContract({ ...VALID, targetTenantId: '   ' });
        expect(ok).toBe(false);
        expect(errors).toContain('missing_target_tenant_id');
    });

    it('errors on unrecognised authorityMode', () => {
        const { ok, errors } = validateAuthorityContract({ ...VALID, authorityMode: 'rogue_mode' });
        expect(ok).toBe(false);
        expect(errors).toContain('invalid_authority_mode');
    });

    it('accepts all valid authorityMode values', () => {
        const modes = ['master_delegated', 'subtenant_self', 'operator_override', 'system_autonomous'];
        for (const mode of modes) {
            const { ok } = validateAuthorityContract({ ...VALID, authorityMode: mode });
            expect(ok, `mode=${mode}`).toBe(true);
        }
    });

    it('errors on missing policyVersion', () => {
        const { ok, errors } = validateAuthorityContract({ ...VALID, policyVersion: '' });
        expect(ok).toBe(false);
        expect(errors).toContain('missing_policy_version');
    });

    it('errors on unrecognised consentMode', () => {
        const { ok, errors } = validateAuthorityContract({ ...VALID, consentMode: 'implicit_opt_out' });
        expect(ok).toBe(false);
        expect(errors).toContain('invalid_consent_mode');
    });

    it('accepts all valid consentMode values', () => {
        const modes = ['inherit_tenant_policy', 'explicit_opt_in', 'explicit_opt_out', 'not_required'];
        for (const mode of modes) {
            const { ok } = validateAuthorityContract({ ...VALID, consentMode: mode });
            expect(ok, `consentMode=${mode}`).toBe(true);
        }
    });

    it('errors on missing approvedBy', () => {
        const { ok, errors } = validateAuthorityContract({ ...VALID, approvedBy: '' });
        expect(ok).toBe(false);
        expect(errors).toContain('missing_approval_attribution');
    });

    it('accumulates multiple errors in one pass', () => {
        const { ok, errors } = validateAuthorityContract({
            actorTenantId: '',
            targetTenantId: '',
            authorityMode: 'bad',
            policyVersion: '',
            consentMode: 'bad',
            approvedBy: '',
        });
        expect(ok).toBe(false);
        expect(errors.length).toBeGreaterThanOrEqual(5);
    });
});

// ── resolveAuthorityEnforcementMode ──────────────────────────────────

describe('resolveAuthorityEnforcementMode', () => {
    it('defaults to observe when env var is absent', () => {
        expect(resolveAuthorityEnforcementMode({})).toBe('observe');
    });

    it('returns off when set to off', () => {
        expect(resolveAuthorityEnforcementMode({ OUTBOUND_AUTHORITY_ENFORCEMENT_MODE: 'off' })).toBe('off');
    });

    it('returns enforce when set to enforce', () => {
        expect(resolveAuthorityEnforcementMode({ OUTBOUND_AUTHORITY_ENFORCEMENT_MODE: 'enforce' })).toBe('enforce');
    });

    it('falls back to observe for unknown value', () => {
        expect(resolveAuthorityEnforcementMode({ OUTBOUND_AUTHORITY_ENFORCEMENT_MODE: 'strict' })).toBe('observe');
    });

    it('is case-insensitive', () => {
        expect(resolveAuthorityEnforcementMode({ OUTBOUND_AUTHORITY_ENFORCEMENT_MODE: 'ENFORCE' })).toBe('enforce');
        expect(resolveAuthorityEnforcementMode({ OUTBOUND_AUTHORITY_ENFORCEMENT_MODE: 'OFF' })).toBe('off');
    });
});

// ── evaluateAuthorityContract ─────────────────────────────────────────

// Helper contracts
const VALID_INPUT = {
    actorTenantId: 'tenant-a',
    targetTenantId: 'tenant-b',
    authorityMode: 'system_autonomous',
    policyVersion: 'tenant-isolation-v1',
    consentMode: 'inherit_tenant_policy',
    approvedBy: 'auto_policy',
};

const INVALID_INPUT = {
    actorTenantId: '', // missing
    targetTenantId: '', // missing
    authorityMode: 'system_autonomous',
    policyVersion: 'tenant-isolation-v1',
    consentMode: 'inherit_tenant_policy',
    approvedBy: 'auto_policy',
};

describe('evaluateAuthorityContract — enforce mode', () => {
    const env = { OUTBOUND_AUTHORITY_ENFORCEMENT_MODE: 'enforce' };

    it('allows a valid contract', () => {
        const result = evaluateAuthorityContract(env, buildAuthorityContract(VALID_INPUT));
        expect(result.allowed).toBe(true);
        expect(result.enforcement).toBe('passed');
        expect(result.mode).toBe('enforce');
    });

    it('blocks an invalid contract (missing tenant IDs)', () => {
        const result = evaluateAuthorityContract(env, buildAuthorityContract(INVALID_INPUT));
        expect(result.allowed).toBe(false);
        expect(result.enforcement).toBe('blocked');
        expect(result.reason).toContain('missing_actor_tenant_id');
    });

    it('includes the normalised contract and validation detail in the result', () => {
        const result = evaluateAuthorityContract(env, buildAuthorityContract(VALID_INPUT));
        expect(result.contract.actorTenantId).toBe('tenant-a');
        expect(result.validation.ok).toBe(true);
        expect(result.validation.errors).toHaveLength(0);
    });

    it('decisionId is present on the contract', () => {
        const result = evaluateAuthorityContract(env, buildAuthorityContract(VALID_INPUT));
        expect(result.contract.decisionId).toBeTruthy();
    });
});

describe('evaluateAuthorityContract — observe mode', () => {
    const env = { OUTBOUND_AUTHORITY_ENFORCEMENT_MODE: 'observe' };

    it('allows a valid contract', () => {
        const result = evaluateAuthorityContract(env, buildAuthorityContract(VALID_INPUT));
        expect(result.allowed).toBe(true);
        expect(result.enforcement).toBe('passed');
    });

    it('allows an invalid contract but marks as observed_violation', () => {
        const result = evaluateAuthorityContract(env, buildAuthorityContract(INVALID_INPUT));
        expect(result.allowed).toBe(true);
        expect(result.enforcement).toBe('observed_violation');
        expect(result.reason).toContain('missing_actor_tenant_id');
    });

    it('is the default enforcement mode', () => {
        const result = evaluateAuthorityContract({}, buildAuthorityContract(INVALID_INPUT));
        expect(result.mode).toBe('observe');
        expect(result.allowed).toBe(true);
        expect(result.enforcement).toBe('observed_violation');
    });
});

describe('evaluateAuthorityContract — off mode', () => {
    const env = { OUTBOUND_AUTHORITY_ENFORCEMENT_MODE: 'off' };

    it('allows a valid contract', () => {
        const result = evaluateAuthorityContract(env, buildAuthorityContract(VALID_INPUT));
        expect(result.allowed).toBe(true);
        expect(result.enforcement).toBe('passed');
    });

    it('allows an invalid contract and marks as bypassed', () => {
        const result = evaluateAuthorityContract(env, buildAuthorityContract(INVALID_INPUT));
        expect(result.allowed).toBe(true);
        expect(result.enforcement).toBe('bypassed');
    });

    it('does not expose reason when mode is off and contract valid', () => {
        const result = evaluateAuthorityContract(env, buildAuthorityContract(VALID_INPUT));
        expect(result.reason).toBeUndefined();
    });
});

// ── Cross-mode property invariants ────────────────────────────────────

describe('evaluateAuthorityContract — cross-mode invariants', () => {
    const modes = ['off', 'observe', 'enforce'];

    for (const mode of modes) {
        it(`always returns allowed:true for valid contract in ${mode} mode`, () => {
            const env = { OUTBOUND_AUTHORITY_ENFORCEMENT_MODE: mode };
            const result = evaluateAuthorityContract(env, buildAuthorityContract(VALID_INPUT));
            expect(result.allowed).toBe(true);
        });

        it(`always populates result.contract in ${mode} mode`, () => {
            const env = { OUTBOUND_AUTHORITY_ENFORCEMENT_MODE: mode };
            const result = evaluateAuthorityContract(env, buildAuthorityContract(VALID_INPUT));
            expect(result.contract).toBeDefined();
            expect(result.contract.decisionId).toBeTruthy();
        });
    }

    it('only blocks in enforce mode', () => {
        const evalFor = (m) =>
            evaluateAuthorityContract(
                { OUTBOUND_AUTHORITY_ENFORCEMENT_MODE: m },
                buildAuthorityContract(INVALID_INPUT)
            );

        expect(evalFor('enforce').allowed).toBe(false);
        expect(evalFor('observe').allowed).toBe(true);
        expect(evalFor('off').allowed).toBe(true);
    });
});
