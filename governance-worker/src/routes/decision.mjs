import { DECISION_REQUIRED_FIELDS } from "../contracts/api-schemas.mjs";
import { parseJson, requireFields } from "../middleware/validation.mjs";
import { evaluateDecision, getDecisionById, queryDecisions } from "../services/decision-service.mjs";
import { verifyDecisionToken } from "../services/token-service.mjs";

export async function handleDecisionRoutes(request, env, pathname, requestId) {
    if (request.method === "POST" && (pathname === "/v1/decisions/outbound" || pathname === "/v1/decisions/enrollment")) {
        const body = await parseJson(request);
        requireFields(body, DECISION_REQUIRED_FIELDS);
        const result = await evaluateDecision(env, body, requestId);
        return { ok: true, requestId, data: result };
    }

    if (request.method === "POST" && pathname === "/v1/decisions/simulate") {
        const body = await parseJson(request);
        requireFields(body, DECISION_REQUIRED_FIELDS);
        const result = await evaluateDecision(env, body, requestId, { simulationAudit: body.writeAudit === true });
        return { ok: true, requestId, data: result };
    }

    if (request.method === "GET" && pathname === "/v1/decisions") {
        const params = new URL(request.url).searchParams;
        const data = await queryDecisions(env, {
            actorTenantId: params.get("actorTenantId"),
            targetTenantId: params.get("targetTenantId"),
            actionType: params.get("actionType")
        });
        return { ok: true, requestId, data };
    }

    if (request.method === "GET" && pathname.startsWith("/v1/decisions/")) {
        const decisionId = pathname.split("/").pop();
        const decision = await getDecisionById(env, decisionId);
        return { ok: true, requestId, data: decision };
    }

    if (request.method === "POST" && pathname === "/v1/tokens/verify") {
        const body = await parseJson(request);
        const verification = await verifyDecisionToken(env, body.token || "");
        return { ok: true, requestId, data: verification };
    }

    return null;
}
