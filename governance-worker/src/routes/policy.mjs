import { POLICY_REQUIRED_FIELDS } from "../contracts/api-schemas.mjs";
import { createPolicy, deletePolicy, getPolicyById, listPolicies, updatePolicy } from "../services/policy-service.mjs";
import { invalidatePolicyCache, invalidateTenantScopeCache } from "../services/cache-service.mjs";
import { parseJson, requireFields } from "../middleware/validation.mjs";

export async function handlePolicyRoutes(request, env, pathname, requestId) {
    if (request.method === "POST" && pathname === "/v1/policies") {
        const body = await parseJson(request);
        requireFields(body, POLICY_REQUIRED_FIELDS);
        const policy = await createPolicy(env, body, requestId);
        await invalidatePolicyCache(env, policy.id);
        await invalidateTenantScopeCache(env, policy.tenant_id, policy.scope);
        return { ok: true, requestId, data: policy };
    }

    if (request.method === "GET" && pathname === "/v1/policies") {
        const tenantId = new URL(request.url).searchParams.get("tenantId");
        const policies = await listPolicies(env, tenantId);
        return { ok: true, requestId, data: policies };
    }

    if (request.method === "GET" && pathname.startsWith("/v1/policies/")) {
        const id = pathname.split("/").pop();
        const policy = await getPolicyById(env, id);
        return { ok: true, requestId, data: policy };
    }

    if (request.method === "PUT" && pathname.startsWith("/v1/policies/")) {
        const id = pathname.split("/").pop();
        const body = await parseJson(request);
        const policy = await updatePolicy(env, id, body, requestId);
        if (policy) {
            await invalidatePolicyCache(env, id);
            await invalidateTenantScopeCache(env, policy.tenant_id, policy.scope);
        }
        return { ok: true, requestId, data: policy };
    }

    if (request.method === "DELETE" && pathname.startsWith("/v1/policies/")) {
        const id = pathname.split("/").pop();
        await deletePolicy(env, id, requestId);
        await invalidatePolicyCache(env, id);
        return { ok: true, requestId, data: { deleted: true, id } };
    }

    return null;
}
