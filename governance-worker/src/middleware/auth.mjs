import { HttpError } from "../utils/errors.mjs";

const PUBLIC_PATHS = new Set(["/health", "/ready"]);

export function requireInternalAuth(request, env, pathname) {
    if (PUBLIC_PATHS.has(pathname)) {
        return;
    }

    const provided = request.headers.get("x-internal-secret");
    const expected = env.INTERNAL_SECRET;

    if (!expected || provided !== expected) {
        throw new HttpError(401, "unauthorized", "Invalid internal auth");
    }
}
