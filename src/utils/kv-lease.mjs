/**
 * Lightweight KV lease helpers.
 *
 * This is best-effort for Cloudflare KV (eventually consistent). It prevents
 * same-PoP stampedes and reduces duplicate expensive fetches.
 */

const DEFAULT_TTL_SECONDS = 30;

function toPositiveInt(value, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) {
    return fallback;
  }
  return Math.floor(num);
}

function newLeaseToken() {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function isLeaseActive(lease, nowMs = Date.now()) {
  const expiresAtMs = Number(lease?.expiresAtMs || 0);
  return Number.isFinite(expiresAtMs) && expiresAtMs > nowMs;
}

/**
 * Acquire a KV-backed lease.
 *
 * @param {KVNamespace} kv
 * @param {string} key
 * @param {object} [options]
 * @param {number} [options.ttlSeconds]
 * @param {boolean} [options.failOpen=true]
 * @param {object} [options.metadata]
 * @returns {Promise<{acquired: boolean, token?: string, lease?: object, retryAfter: number, bypassed?: boolean}>}
 */
export async function acquireKvLease(kv, key, options = {}) {
  const ttlSeconds = toPositiveInt(options.ttlSeconds, DEFAULT_TTL_SECONDS);
  const failOpen = options.failOpen !== false;
  const metadata = options.metadata && typeof options.metadata === 'object' ? options.metadata : {};
  const retryAfter = Math.max(1, ttlSeconds);

  if (!kv || !key) {
    return failOpen
      ? { acquired: true, retryAfter, bypassed: true }
      : { acquired: false, retryAfter };
  }

  const nowMs = Date.now();

  try {
    const existing = await kv.get(key, 'json');
    if (isLeaseActive(existing, nowMs)) {
      const remaining = Math.ceil((Number(existing.expiresAtMs) - nowMs) / 1000);
      return {
        acquired: false,
        lease: existing,
        retryAfter: Math.max(1, Number.isFinite(remaining) ? remaining : retryAfter),
      };
    }

    const token = newLeaseToken();
    const lease = {
      token,
      acquiredAtMs: nowMs,
      expiresAtMs: nowMs + ttlSeconds * 1000,
      ...metadata,
    };

    await kv.put(key, JSON.stringify(lease), { expirationTtl: ttlSeconds });

    // Verify ownership to reduce same-PoP overlap.
    const verify = await kv.get(key, 'json');
    if (verify?.token === token) {
      return { acquired: true, token, lease: verify, retryAfter };
    }

    // Some test/dev KV stubs don't reflect writes on immediate readback.
    // Fail-open here to avoid blocking core flows when verification is unavailable.
    if (!verify && failOpen) {
      return { acquired: true, token, lease, retryAfter, bypassed: true };
    }

    const verifyRemaining = Math.ceil((Number(verify?.expiresAtMs || 0) - nowMs) / 1000);
    return {
      acquired: false,
      lease: verify || null,
      retryAfter: Math.max(1, Number.isFinite(verifyRemaining) ? verifyRemaining : retryAfter),
    };
  } catch {
    return failOpen
      ? { acquired: true, retryAfter, bypassed: true }
      : { acquired: false, retryAfter };
  }
}

/**
 * Release lease only when token still matches.
 *
 * @param {KVNamespace} kv
 * @param {string} key
 * @param {string|null|undefined} token
 */
export async function releaseKvLease(kv, key, token) {
  if (!kv || !key || !token) {
    return;
  }
  try {
    const current = await kv.get(key, 'json');
    if (current?.token === token) {
      await kv.delete(key);
    }
  } catch {
    // Non-fatal best-effort cleanup.
  }
}

/**
 * Read lease object safely.
 *
 * @param {KVNamespace} kv
 * @param {string} key
 * @returns {Promise<object|null>}
 */
export async function readKvLease(kv, key) {
  if (!kv || !key) {
    return null;
  }
  try {
    return await kv.get(key, 'json');
  } catch {
    return null;
  }
}
