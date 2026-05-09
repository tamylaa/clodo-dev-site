import { HttpError } from "../utils/errors.mjs";

const WINDOW_MS = 60_000;
const LIMIT = 600;
const buckets = new Map();

export function enforceRateLimit(request) {
    const ip = request.headers.get("cf-connecting-ip") || "local";
    const now = Date.now();
    const bucket = buckets.get(ip) || { count: 0, resetAt: now + WINDOW_MS };

    if (now > bucket.resetAt) {
        bucket.count = 0;
        bucket.resetAt = now + WINDOW_MS;
    }

    bucket.count += 1;
    buckets.set(ip, bucket);

    if (bucket.count > LIMIT) {
        throw new HttpError(429, "rate_limited", "Too many requests");
    }
}
