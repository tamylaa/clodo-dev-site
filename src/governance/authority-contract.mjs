/**
 * Authority Contract Helpers
 *
 * Defines and validates the minimum authority envelope required for autonomous
 * cross-worker actions in multi-tenant flows.
 */

const ENFORCEMENT_MODES = Object.freeze({
    OFF: 'off',
    OBSERVE: 'observe',
    ENFORCE: 'enforce',
});

const AUTHORITY_MODES = new Set([
    'master_delegated',
    'subtenant_self',
    'operator_override',
    'system_autonomous',
]);

const CONSENT_MODES = new Set([
    'inherit_tenant_policy',
    'explicit_opt_in',
    'explicit_opt_out',
    'not_required',
]);

function _clean(value = '') {
    return String(value || '').trim();
}

function _normalizeMode(value) {
    const raw = _clean(value).toLowerCase();
    if (!raw) return ENFORCEMENT_MODES.OBSERVE;
    if (raw === ENFORCEMENT_MODES.OFF) return ENFORCEMENT_MODES.OFF;
    if (raw === ENFORCEMENT_MODES.ENFORCE) return ENFORCEMENT_MODES.ENFORCE;
    return ENFORCEMENT_MODES.OBSERVE;
}

export function resolveAuthorityEnforcementMode(env = {}) {
    return _normalizeMode(env.OUTBOUND_AUTHORITY_ENFORCEMENT_MODE);
}

export function generateDecisionId() {
    // crypto.randomUUID() is available in both Cloudflare Workers and Node >=18.
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    // Deterministic fallback for test environments that stub globalThis.crypto.
    const ts = Date.now().toString(36);
    const rnd = Math.random().toString(36).slice(2, 9);
    return `${ts}-${rnd}`;
}

export function buildAuthorityContract(input = {}) {
    return {
        actorTenantId: _clean(input.actorTenantId),
        targetTenantId: _clean(input.targetTenantId),
        authorityMode: _clean(input.authorityMode) || 'system_autonomous',
        policyVersion: _clean(input.policyVersion) || 'tenant-isolation-v1',
        consentMode: _clean(input.consentMode) || 'inherit_tenant_policy',
        approvedBy: _clean(input.approvedBy) || 'auto_policy',
        // Always ensure a stable decisionId on every contract.
        decisionId: _clean(input.decisionId) || generateDecisionId(),
        issuedAt: _clean(input.issuedAt) || new Date().toISOString(),
    };
}

export function validateAuthorityContract(contract = {}) {
    const errors = [];

    if (!_clean(contract.actorTenantId)) {
        errors.push('missing_actor_tenant_id');
    }
    if (!_clean(contract.targetTenantId)) {
        errors.push('missing_target_tenant_id');
    }

    const authorityMode = _clean(contract.authorityMode);
    if (!AUTHORITY_MODES.has(authorityMode)) {
        errors.push('invalid_authority_mode');
    }

    if (!_clean(contract.policyVersion)) {
        errors.push('missing_policy_version');
    }

    const consentMode = _clean(contract.consentMode);
    if (!CONSENT_MODES.has(consentMode)) {
        errors.push('invalid_consent_mode');
    }

    if (!_clean(contract.approvedBy)) {
        errors.push('missing_approval_attribution');
    }

    return {
        ok: errors.length === 0,
        errors,
    };
}

export function evaluateAuthorityContract(env = {}, contract = {}) {
    const mode = resolveAuthorityEnforcementMode(env);
    const normalized = buildAuthorityContract(contract);
    const validation = validateAuthorityContract(normalized);

    if (validation.ok) {
        return {
            allowed: true,
            mode,
            contract: normalized,
            validation,
            enforcement: 'passed',
        };
    }

    if (mode === ENFORCEMENT_MODES.ENFORCE) {
        return {
            allowed: false,
            mode,
            contract: normalized,
            validation,
            enforcement: 'blocked',
            reason: validation.errors.join(','),
        };
    }

    return {
        allowed: true,
        mode,
        contract: normalized,
        validation,
        enforcement: mode === ENFORCEMENT_MODES.OFF ? 'bypassed' : 'observed_violation',
        reason: validation.errors.join(','),
    };
}
