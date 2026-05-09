export const ENFORCEMENT_MODES = new Set(["off", "observe", "enforce"]);

export const REASON_CODES = {
    MISSING_ACTOR_TENANT_ID: "missing_actor_tenant_id",
    MISSING_TARGET_TENANT_ID: "missing_target_tenant_id",
    INVALID_AUTHORITY_MODE: "invalid_authority_mode",
    INVALID_CONSENT_MODE: "invalid_consent_mode",
    MISSING_POLICY: "missing_policy",
    STALE_POLICY_VERSION: "stale_policy_version",
    TENANT_NOT_AUTHORIZED: "tenant_not_authorized",
    TOKEN_INVALID: "token_invalid",
    TOKEN_EXPIRED: "token_expired",
    RULE_DENIED: "rule_denied"
};
