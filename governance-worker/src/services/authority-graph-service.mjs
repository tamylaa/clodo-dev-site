import { exec, many } from "../data/d1.mjs";
import { nowIso } from "../utils/time.mjs";

export async function addEdge(env, input) {
    const id = crypto.randomUUID();
    const ts = nowIso();
    await exec(
        env.DB,
        `INSERT INTO authority_graph
      (id, master_tenant_id, subtenant_id, relationship_type, active, metadata_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, 1, ?, ?, ?)`,
        [
            id,
            input.master_tenant_id,
            input.subtenant_id,
            input.relationship_type || "delegated",
            JSON.stringify(input.metadata_json || {}),
            ts,
            ts
        ]
    );

    return { id, ...input, created_at: ts, updated_at: ts };
}

export async function listEdges(env, tenantId = null) {
    if (!tenantId) {
        return many(env.DB, "SELECT * FROM authority_graph WHERE active = 1 ORDER BY updated_at DESC");
    }

    return many(
        env.DB,
        "SELECT * FROM authority_graph WHERE active = 1 AND (master_tenant_id = ? OR subtenant_id = ?) ORDER BY updated_at DESC",
        [tenantId, tenantId]
    );
}

export async function removeEdge(env, id) {
    await exec(env.DB, "UPDATE authority_graph SET active = 0, updated_at = ? WHERE id = ?", [nowIso(), id]);
    return true;
}

export async function canActForTarget(env, actorTenantId, targetTenantId) {
    if (actorTenantId === targetTenantId) {
        return true;
    }

    const rows = await many(
        env.DB,
        "SELECT id FROM authority_graph WHERE active = 1 AND master_tenant_id = ? AND subtenant_id = ? LIMIT 1",
        [actorTenantId, targetTenantId]
    );

    return rows.length > 0;
}
