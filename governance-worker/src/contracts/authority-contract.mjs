import { ENFORCEMENT_MODES, REASON_CODES } from "./decision-types.mjs";

const CONSENT_MODES = new Set(["implicit", "explicit", "none"]);

export function normalizeAuthorityContract(input = {}, defaultMode = "observe") {
    return {
        actorTenantId: input.actorTenantId || null,
        targetTenantId: input.targetTenantId || null,
        authorityMode: input.authorityMode || defaultMode,
        policyVersion: input.policyVersion || null,
        consentMode: input.consentMode || "none",
        approvedBy: input.approvedBy || null,
        issuedAt: input.issuedAt || new Date().toISOString(),
        decisionId: input.decisionId || null
    };
}

export function validateAuthorityContract(contract) {
    const errors = [];

    if (!contract.actorTenantId) {
        errors.push(REASON_CODES.MISSING_ACTOR_TENANT_ID);
    }

    if (!contract.targetTenantId) {
        errors.push(REASON_CODES.MISSING_TARGET_TENANT_ID);
    }

    if (!ENFORCEMENT_MODES.has(contract.authorityMode)) {
        errors.push(REASON_CODES.INVALID_AUTHORITY_MODE);
    }

    if (!CONSENT_MODES.has(contract.consentMode)) {
        errors.push(REASON_CODES.INVALID_CONSENT_MODE);
    }

    return errors;
}
