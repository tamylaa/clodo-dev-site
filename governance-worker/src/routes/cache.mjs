import { parseJson } from "../middleware/validation.mjs";
import {
    invalidateAll,
    invalidateGraphCache,
    invalidatePolicyCache,
    invalidateTenantScopeCache
} from "../services/cache-service.mjs";

export async function handleCacheRoutes(request, env, pathname, requestId) {
    if (request.method !== "POST" || pathname !== "/v1/cache/invalidate") {
        return null;
    }

    const body = await parseJson(request);

    if (body.policyId) {
        await invalidatePolicyCache(env, body.policyId);
    }

    if (body.tenantId && body.scope) {
        await invalidateTenantScopeCache(env, body.tenantId, body.scope);
    }

    if (body.graphTenantId) {
        await invalidateGraphCache(env, body.graphTenantId);
    }

    if (body.all === true) {
        await invalidateAll(env);
    }

    return {
        ok: true,
        requestId,
        data: { invalidated: true, request: body }
    };
}
