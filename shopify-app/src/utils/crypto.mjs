/**
 * Crypto utilities for Shopify HMAC verification, JWT session tokens, and nonce generation.
 * Uses Web Crypto API (native in Cloudflare Workers).
 */

const encoder = new TextEncoder();

/* ─── HMAC helpers ────────────────────────────────────────── */

async function importHmacKey(secret) {
  return crypto.subtle.importKey(
    'raw', encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false, ['sign', 'verify']
  );
}

export async function hmacSha256Hex(secret, data) {
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(data));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function hmacSha256Base64(secret, data) {
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(data));
  return btoa(String.fromCharCode(...new Uint8Array(sig)));
}

/* ─── OAuth HMAC verification ─────────────────────────────── */

/**
 * Verify Shopify OAuth callback HMAC.
 * Sorts all query params (except hmac/signature), joins as key=value&…,
 * computes HMAC-SHA256 hex digest, compares to provided hmac.
 */
export async function verifyOAuthHmac(queryString, secret) {
  const params = new URLSearchParams(queryString);
  const hmac = params.get('hmac');
  if (!hmac) return false;

  params.delete('hmac');
  params.delete('signature');

  const sorted = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b));
  const message = sorted.map(([k, v]) => `${k}=${v}`).join('&');

  const computed = await hmacSha256Hex(secret, message);
  return timingSafeEqual(computed, hmac);
}

/* ─── Webhook HMAC verification ───────────────────────────── */

/**
 * Verify Shopify webhook HMAC.
 * Computes HMAC-SHA256 base64 of raw body, compares to X-Shopify-Hmac-Sha256 header.
 */
export async function verifyWebhookHmac(rawBody, headerHmac, secret) {
  if (!headerHmac || !rawBody) return false;
  const computed = await hmacSha256Base64(secret, rawBody);
  return timingSafeEqual(computed, headerHmac);
}

/* ─── App Bridge session token (JWT) verification ─────────── */

/**
 * Verify and decode a Shopify App Bridge session token (JWT HS256).
 * Returns decoded payload with `shop` extracted from `dest` claim.
 */
export async function verifySessionToken(token, apiKey, apiSecret) {
  const parts = token.split('.');
  if (parts.length !== 3) throw createError('Invalid token format', 401);

  const [headerB64, payloadB64, signatureB64] = parts;

  // Verify HS256 signature
  const key = await importHmacKey(apiSecret);
  const data = encoder.encode(`${headerB64}.${payloadB64}`);
  const signature = base64UrlDecodeBytes(signatureB64);

  const valid = await crypto.subtle.verify('HMAC', key, signature, data);
  if (!valid) throw createError('Invalid token signature', 401);

  const payload = JSON.parse(base64UrlDecodeString(payloadB64));

  // Validate standard JWT claims
  const now = Math.floor(Date.now() / 1000);
  if (payload.exp && payload.exp < now) throw createError('Token expired', 401);
  if (payload.nbf && payload.nbf > now + 10) throw createError('Token not yet valid', 401);
  if (payload.aud !== apiKey) throw createError('Invalid audience', 401);

  // Extract shop domain from dest claim (https://store.myshopify.com → store.myshopify.com)
  const shop = (payload.dest || payload.iss || '').replace(/^https?:\/\//, '');
  if (!shop) throw createError('Missing shop in token', 401);

  // Validate iss matches dest (prevents token reuse across shops)
  if (payload.iss && payload.dest) {
    const issHost = payload.iss.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    const destHost = payload.dest.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (issHost !== destHost) throw createError('Token iss/dest mismatch', 401);
  }

  // Validate shop domain format
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(shop)) {
    throw createError('Invalid shop domain in token', 401);
  }

  return { ...payload, shop };
}

/* ─── Nonce generation ────────────────────────────────────── */

export function generateNonce(length = 32) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
}

/* ─── Constant-time comparison ────────────────────────────── */

export function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  // Pad shorter string to prevent length-based timing leaks
  const maxLen = Math.max(a.length, b.length);
  const paddedA = a.padEnd(maxLen, '\0');
  const paddedB = b.padEnd(maxLen, '\0');
  let result = a.length ^ b.length; // non-zero if lengths differ
  for (let i = 0; i < maxLen; i++) {
    result |= paddedA.charCodeAt(i) ^ paddedB.charCodeAt(i);
  }
  return result === 0;
}

/* ─── Base64URL helpers ───────────────────────────────────── */

function base64UrlDecodeBytes(str) {
  const base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const padding = '='.repeat((4 - base64.length % 4) % 4);
  const binary = atob(base64 + padding);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}

function base64UrlDecodeString(str) {
  return new TextDecoder().decode(base64UrlDecodeBytes(str));
}

/* ─── Error helper ────────────────────────────────────────── */

function createError(message, status = 500) {
  const err = new Error(message);
  err.status = status;
  return err;
}
