import { nowIso } from "../utils/time.mjs";

export async function invalidatePolicyCache(env, policyId) {
    const marker = `invalidate:policy:${policyId}:${Date.now()}`;
    await env.KV_GOVERNANCE.put(marker, nowIso(), { expirationTtl: 300 });
}

export async function invalidateTenantScopeCache(env, tenantId, scope) {
    const marker = `invalidate:tenant-scope:${tenantId}:${scope}:${Date.now()}`;
    await env.KV_GOVERNANCE.put(marker, nowIso(), { expirationTtl: 300 });
}

export async function invalidateGraphCache(env, tenantId) {
    const marker = `invalidate:graph:${tenantId}:${Date.now()}`;
    await env.KV_GOVERNANCE.put(marker, nowIso(), { expirationTtl: 300 });
}

export async function invalidateAll(env) {
    const marker = `invalidate:all:${Date.now()}`;
    await env.KV_GOVERNANCE.put(marker, nowIso(), { expirationTtl: 300 });
}
