import { handleDecisionRoutes } from "./decision.mjs";

export async function handleSimulationRoutes(request, env, pathname, requestId) {
    if (pathname !== "/v1/decisions/simulate") {
        return null;
    }

    return handleDecisionRoutes(request, env, pathname, requestId);
}
