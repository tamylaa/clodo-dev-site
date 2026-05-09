import { exec, many, one } from "../data/d1.mjs";
import { nowIso } from "../utils/time.mjs";

export async function startReplay(env, filterJson, actor) {
    const id = crypto.randomUUID();
    const ts = nowIso();

    await exec(
        env.DB,
        "INSERT INTO replay_jobs (id, created_at, created_by, filter_json, status, output_json, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [id, ts, actor || "internal", JSON.stringify(filterJson || {}), "running", null, null]
    );

    const rows = await fetchReplayData(env, filterJson);
    const outputJson = JSON.stringify({ count: rows.length, decisions: rows });

    await exec(
        env.DB,
        "UPDATE replay_jobs SET status = ?, output_json = ?, completed_at = ? WHERE id = ?",
        ["completed", outputJson, nowIso(), id]
    );

    return getReplayJob(env, id);
}

export async function getReplayJob(env, id) {
    return one(env.DB, "SELECT * FROM replay_jobs WHERE id = ?", [id]);
}

async function fetchReplayData(env, filterJson = {}) {
    const clauses = [];
    const binds = [];

    if (filterJson.startTs) {
        clauses.push("ts >= ?");
        binds.push(filterJson.startTs);
    }

    if (filterJson.endTs) {
        clauses.push("ts <= ?");
        binds.push(filterJson.endTs);
    }

    if (filterJson.tenantId) {
        clauses.push("(actor_tenant_id = ? OR target_tenant_id = ?)");
        binds.push(filterJson.tenantId, filterJson.tenantId);
    }

    if (filterJson.actionType) {
        clauses.push("action_type = ?");
        binds.push(filterJson.actionType);
    }

    if (filterJson.enforcement) {
        clauses.push("enforcement = ?");
        binds.push(filterJson.enforcement);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    return many(env.DB, `SELECT * FROM governance_decisions ${where} ORDER BY ts DESC LIMIT 1000`, binds);
}
