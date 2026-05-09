import { nowIso } from "../utils/time.mjs";

export function handleHealth(requestId) {
    return {
        ok: true,
        requestId,
        data: {
            status: "healthy",
            ts: nowIso()
        }
    };
}

export async function handleReady(env, requestId) {
    let d1Ok = false;
    let kvOk = false;

    try {
        await env.DB.prepare("SELECT 1 AS ok").first();
        d1Ok = true;
    } catch {
        d1Ok = false;
    }

    try {
        const key = `ready:${Date.now()}`;
        await env.KV_GOVERNANCE.put(key, "1", { expirationTtl: 30 });
        await env.KV_GOVERNANCE.get(key);
        kvOk = true;
    } catch {
        kvOk = false;
    }

    const signingOk = Boolean(env.GOVERNANCE_SIGNING_PRIVATE_KEY);
    const ready = d1Ok && kvOk && signingOk;

    return {
        ok: ready,
        requestId,
        data: {
            status: ready ? "ready" : "not_ready",
            checks: {
                d1Ok,
                kvOk,
                signingOk
            }
        }
    };
}
