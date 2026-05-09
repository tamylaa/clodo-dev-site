import { normalizeAuthorityContract, validateAuthorityContract } from "../contracts/authority-contract.mjs";
import { REASON_CODES } from "../contracts/decision-types.mjs";
import { exec, many, one } from "../data/d1.mjs";
import { canActForTarget } from "./authority-graph-service.mjs";
import { getActivePolicy } from "./policy-service.mjs";
import { signDecisionToken } from "./token-service.mjs";
import { sha256Hex } from "../utils/hashing.mjs";
import { addSeconds, nowIso } from "../utils/time.mjs";

export async function evaluateDecision(env, payload, requestId, options = {}) {
    const ts = nowIso();
    const authority = normalizeAuthorityContract(payload.authority, env.GOVERNANCE_DEFAULT_MODE || "observe");
    const validationErrors = validateAuthorityContract(authority);
    const mode = authority.authorityMode;
    const actionType = payload.actionType || "unknown";

    const policy = await getActivePolicy(env, authority.targetTenantId || "", payload.scope || "outbound");
    const relationshipAllowed = await canActForTarget(env, authority.actorTenantId, authority.targetTenantId);

    let allowed = true;
    let reason = "allowed";

    if (!policy) {
        reason = REASON_CODES.MISSING_POLICY;
        allowed = mode !== "enforce";
    }

    if (policy && authority.policyVersion && policy.policy_version !== authority.policyVersion) {
        reason = REASON_CODES.STALE_POLICY_VERSION;
        allowed = mode !== "enforce";
    }

    if (validationErrors.length > 0) {
        reason = validationErrors[0];
        allowed = mode !== "enforce";
    }

    if (!relationshipAllowed) {
        reason = REASON_CODES.TENANT_NOT_AUTHORIZED;
        allowed = mode !== "enforce";
    }

    if (policy && allowed) {
        const parsedRules = safeJson(policy.rules_json, {});
        if (parsedRules.forceDeny === true) {
            reason = REASON_CODES.RULE_DENIED;
            allowed = mode !== "enforce";
        }
    }

    const enforcement = mode;
    const decisionId = crypto.randomUUID();
    const expiresAt = addSeconds(ts, Number(env.DECISION_TOKEN_TTL_SECONDS || 300));
    const digest = await sha256Hex(JSON.stringify(payload));

    const tokenPayload = {
        decisionId,
        actorTenantId: authority.actorTenantId,
        targetTenantId: authority.targetTenantId,
        actionType,
        allowed,
        policyVersion: policy?.policy_version || authority.policyVersion || null,
        issuedAt: ts,
        expiresAt,
        jti: crypto.randomUUID()
    };

    const signedDecisionToken = await signDecisionToken(env, tokenPayload);

    await exec(
        env.DB,
        `INSERT INTO governance_decisions
      (decision_id, ts, action_type, actor_tenant_id, target_tenant_id, authority_mode, policy_version, consent_mode, allowed, enforcement, reason, validation_errors_json, input_hash, signature_kid, token_jti, source_worker, request_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            decisionId,
            ts,
            actionType,
            authority.actorTenantId,
            authority.targetTenantId,
            authority.authorityMode,
            policy?.policy_version || authority.policyVersion || null,
            authority.consentMode,
            allowed ? 1 : 0,
            enforcement,
            reason,
            JSON.stringify(validationErrors),
            digest,
            env.GOVERNANCE_SIGNING_KID || "default",
            tokenPayload.jti,
            payload.sourceWorker || "unknown",
            requestId
        ]
    );

    if (options.simulationAudit === true) {
        await exec(
            env.DB,
            "INSERT INTO policy_audit_log (id, ts, actor, operation, tenant_id, resource_type, resource_id, before_json, after_json, request_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [
                crypto.randomUUID(),
                ts,
                "internal",
                "simulate",
                authority.targetTenantId,
                "decision",
                decisionId,
                null,
                JSON.stringify({ payload, decisionId, allowed, reason }),
                requestId
            ]
        );
    }

    return {
        decisionId,
        allowed,
        enforcement,
        reason,
        validation: validationErrors,
        policyVersion: policy?.policy_version || authority.policyVersion || null,
        signedDecisionToken,
        expiresAt
    };
}

export async function queryDecisions(env, filters = {}) {
    const clauses = [];
    const binds = [];

    if (filters.actorTenantId) {
        clauses.push("actor_tenant_id = ?");
        binds.push(filters.actorTenantId);
    }

    if (filters.targetTenantId) {
        clauses.push("target_tenant_id = ?");
        binds.push(filters.targetTenantId);
    }

    if (filters.actionType) {
        clauses.push("action_type = ?");
        binds.push(filters.actionType);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    return many(env.DB, `SELECT * FROM governance_decisions ${where} ORDER BY ts DESC LIMIT 200`, binds);
}

export async function getDecisionById(env, decisionId) {
    return one(env.DB, "SELECT * FROM governance_decisions WHERE decision_id = ?", [decisionId]);
}

function safeJson(value, fallback) {
    try {
        return JSON.parse(value);
    } catch {
        return fallback;
    }
}
