import { HttpError } from "../utils/errors.mjs";

export async function parseJson(request) {
    try {
        return await request.json();
    } catch (_error) {
        throw new HttpError(400, "invalid_json", "Request body must be valid JSON");
    }
}

export function requireFields(payload, requiredFields) {
    const missing = requiredFields.filter((field) => {
        const value = payload[field];
        return value === undefined || value === null || value === "";
    });

    if (missing.length > 0) {
        throw new HttpError(400, "missing_required_fields", "Missing required fields", { missing });
    }
}
