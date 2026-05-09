import { parseJson } from "../middleware/validation.mjs";
import { getReplayJob, startReplay } from "../services/replay-service.mjs";

export async function handleReplayRoutes(request, env, pathname, requestId) {
    if (request.method === "POST" && pathname === "/v1/decisions/replay") {
        const body = await parseJson(request);
        const actor = request.headers.get("x-actor") || "internal";
        const job = await startReplay(env, body, actor);
        return { ok: true, requestId, data: job };
    }

    if (request.method === "GET" && pathname.startsWith("/v1/decisions/replay/")) {
        const id = pathname.split("/").pop();
        const job = await getReplayJob(env, id);
        return { ok: true, requestId, data: job };
    }

    return null;
}
