import { requireInternalAuth } from "./middleware/auth.mjs";
import { ensureRequestId } from "./middleware/request-id.mjs";
import { enforceRateLimit } from "./middleware/rate-limit.mjs";
import { HttpError } from "./utils/errors.mjs";
import { logError, logInfo } from "./utils/logger.mjs";
import { handleAuthorityGraphRoutes } from "./routes/authority-graph.mjs";
import { handleCacheRoutes } from "./routes/cache.mjs";
import { handleDecisionRoutes } from "./routes/decision.mjs";
import { handleHealth, handleReady } from "./routes/health.mjs";
import { handlePolicyRoutes } from "./routes/policy.mjs";
import { handleReplayRoutes } from "./routes/replay.mjs";
import { handleSimulationRoutes } from "./routes/simulation.mjs";

function jsonResponse(body, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            "content-type": "application/json; charset=utf-8"
        }
    });
}

async function dispatch(request, env, ctx) {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const requestId = ensureRequestId(request);

    enforceRateLimit(request);
    requireInternalAuth(request, env, pathname);

    if (request.method === "GET" && pathname === "/health") {
        return handleHealth(requestId);
    }

    if (request.method === "GET" && pathname === "/ready") {
        return handleReady(env, requestId);
    }

    const handlers = [
        handlePolicyRoutes,
        handleAuthorityGraphRoutes,
        handleDecisionRoutes,
        handleSimulationRoutes,
        handleReplayRoutes,
        handleCacheRoutes
    ];

    for (const handler of handlers) {
        const result = await handler(request, env, pathname, requestId, ctx);
        if (result) {
            return result;
        }
    }

    throw new HttpError(404, "not_found", "Route not found");
}

export default {
    async fetch(request, env, ctx) {
        try {
            const body = await dispatch(request, env, ctx);
            logInfo("request_ok", { path: new URL(request.url).pathname, requestId: body.requestId });
            return jsonResponse(body, 200);
        } catch (error) {
            const requestId = ensureRequestId(request);
            const status = error instanceof HttpError ? error.status : 500;
            const code = error instanceof HttpError ? error.code : "internal_error";
            const message = error instanceof HttpError ? error.message : "Unhandled error";

            logError("request_failed", {
                path: new URL(request.url).pathname,
                requestId,
                status,
                code,
                message,
                details: error.details || null
            });

            return jsonResponse(
                {
                    ok: false,
                    requestId,
                    error: {
                        code,
                        message,
                        details: error.details || null
                    }
                },
                status
            );
        }
    }
};
