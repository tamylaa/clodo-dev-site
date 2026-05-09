import { AUTHORITY_GRAPH_REQUIRED_FIELDS } from "../contracts/api-schemas.mjs";
import { parseJson, requireFields } from "../middleware/validation.mjs";
import { addEdge, listEdges, removeEdge } from "../services/authority-graph-service.mjs";
import { invalidateGraphCache } from "../services/cache-service.mjs";

export async function handleAuthorityGraphRoutes(request, env, pathname, requestId) {
    if (request.method === "POST" && pathname === "/v1/authority-graph/edges") {
        const body = await parseJson(request);
        requireFields(body, AUTHORITY_GRAPH_REQUIRED_FIELDS);
        const edge = await addEdge(env, body);
        await invalidateGraphCache(env, body.master_tenant_id);
        return { ok: true, requestId, data: edge };
    }

    if (request.method === "GET" && pathname === "/v1/authority-graph/edges") {
        const tenantId = new URL(request.url).searchParams.get("tenantId");
        const edges = await listEdges(env, tenantId);
        return { ok: true, requestId, data: edges };
    }

    if (request.method === "DELETE" && pathname.startsWith("/v1/authority-graph/edges/")) {
        const id = pathname.split("/").pop();
        await removeEdge(env, id);
        return { ok: true, requestId, data: { deleted: true, id } };
    }

    if (request.method === "GET" && pathname.startsWith("/v1/authority-graph/tenants/")) {
        const tenantId = pathname.split("/").pop();
        const edges = await listEdges(env, tenantId);
        return { ok: true, requestId, data: edges };
    }

    return null;
}
