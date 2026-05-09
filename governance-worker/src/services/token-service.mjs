import { fromBase64Url, toBase64Url } from "../utils/hashing.mjs";
import { HttpError } from "../utils/errors.mjs";

async function importHmacKey(secret) {
    if (!secret) {
        throw new HttpError(500, "missing_signing_key", "Signing key is not configured");
    }

    const keyBytes = new TextEncoder().encode(secret);
    return crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

async function hmacSign(secret, input) {
    const key = await importHmacKey(secret);
    const bytes = new TextEncoder().encode(input);
    const signature = await crypto.subtle.sign("HMAC", key, bytes);
    const b = new Uint8Array(signature);
    let binary = "";
    for (let i = 0; i < b.length; i += 1) {
        binary += String.fromCharCode(b[i]);
    }

    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export async function signDecisionToken(env, payload) {
    const header = {
        alg: "HS256",
        typ: "JWT",
        kid: env.GOVERNANCE_SIGNING_KID || "default"
    };

    const encodedHeader = toBase64Url(JSON.stringify(header));
    const encodedPayload = toBase64Url(JSON.stringify(payload));
    const signingInput = `${encodedHeader}.${encodedPayload}`;
    const signature = await hmacSign(env.GOVERNANCE_SIGNING_PRIVATE_KEY, signingInput);

    return `${signingInput}.${signature}`;
}

export async function verifyDecisionToken(env, token) {
    const [encodedHeader, encodedPayload, signature] = token.split(".");
    if (!encodedHeader || !encodedPayload || !signature) {
        return { valid: false, reason: "token_invalid" };
    }

    const signingInput = `${encodedHeader}.${encodedPayload}`;
    const expected = await hmacSign(env.GOVERNANCE_SIGNING_PRIVATE_KEY, signingInput);
    if (expected !== signature) {
        return { valid: false, reason: "token_invalid" };
    }

    const payload = JSON.parse(fromBase64Url(encodedPayload));
    if (payload.expiresAt && Date.now() > new Date(payload.expiresAt).getTime()) {
        return { valid: false, reason: "token_expired" };
    }

    return { valid: true, payload };
}
