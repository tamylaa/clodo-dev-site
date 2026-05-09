import { exec, many, one } from "../data/d1.mjs";
import { nowIso } from "../utils/time.mjs";

export async function createPolicy(env, input, requestId) {
    const id = crypto.randomUUID();
    const ts = nowIso();
    const rulesJson = JSON.stringify(input.rules_json);

    await exec(
        env.DB,
        `INSERT INTO governance_policies
      (id, tenant_id, scope, policy_version, mode, rules_json, effective_from, effective_to, active, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        [
            id,
            input.tenant_id,
            input.scope,
            input.policy_version,
            input.mode,
            rulesJson,
            input.effective_from || null,
            input.effective_to || null,
            input.created_by || "system",
            ts,
            ts
        ]
    );

    await writePolicyAudit(env, {
        operation: "create",
        tenant_id: input.tenant_id,
        resource_type: "policy",
        resource_id: id,
        after_json: JSON.stringify(input)
    }, requestId);

    return getPolicyById(env, id);
}

export async function listPolicies(env, tenantId = null) {
    if (!tenantId) {
        return many(env.DB, "SELECT * FROM governance_policies WHERE active = 1 ORDER BY updated_at DESC");
    }

    return many(
        env.DB,
        "SELECT * FROM governance_policies WHERE active = 1 AND tenant_id = ? ORDER BY updated_at DESC",
        [tenantId]
    );
}

export async function getPolicyById(env, id) {
    return one(env.DB, "SELECT * FROM governance_policies WHERE id = ?", [id]);
}

export async function updatePolicy(env, id, updates, requestId) {
    const existing = await getPolicyById(env, id);
    if (!existing) {
        return null;
    }

    const ts = nowIso();
    const mode = updates.mode || existing.mode;
    const rules = updates.rules_json ? JSON.stringify(updates.rules_json) : existing.rules_json;
    const policyVersion = updates.policy_version || existing.policy_version;

    await exec(
        env.DB,
        `UPDATE governance_policies
     SET mode = ?, policy_version = ?, rules_json = ?, effective_from = ?, effective_to = ?, updated_at = ?
     WHERE id = ?`,
        [
            mode,
            policyVersion,
            rules,
            updates.effective_from || existing.effective_from,
            updates.effective_to || existing.effective_to,
            ts,
            id
        ]
    );

    await writePolicyAudit(env, {
        operation: "update",
        tenant_id: existing.tenant_id,
        resource_type: "policy",
        resource_id: id,
        before_json: JSON.stringify(existing),
        after_json: JSON.stringify(updates)
    }, requestId);

    return getPolicyById(env, id);
}

export async function deletePolicy(env, id, requestId) {
    const existing = await getPolicyById(env, id);
    if (!existing) {
        return false;
    }

    await exec(
        env.DB,
        "UPDATE governance_policies SET active = 0, updated_at = ? WHERE id = ?",
        [nowIso(), id]
    );

    await writePolicyAudit(env, {
        operation: "delete",
        tenant_id: existing.tenant_id,
        resource_type: "policy",
        resource_id: id,
        before_json: JSON.stringify(existing)
    }, requestId);

    return true;
}

export async function getActivePolicy(env, tenantId, scope) {
    return one(
        env.DB,
        `SELECT * FROM governance_policies
     WHERE tenant_id = ? AND scope = ? AND active = 1
     ORDER BY updated_at DESC
     LIMIT 1`,
        [tenantId, scope]
    );
}

async function writePolicyAudit(env, event, requestId) {
    const id = crypto.randomUUID();
    const ts = nowIso();
    await exec(
        env.DB,
        `INSERT INTO policy_audit_log
      (id, ts, actor, operation, tenant_id, resource_type, resource_id, before_json, after_json, request_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            id,
            ts,
            "internal",
            event.operation,
            event.tenant_id || null,
            event.resource_type,
            event.resource_id,
            event.before_json || null,
            event.after_json || null,
            requestId
        ]
    );
}
