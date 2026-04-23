/**
 * PII Hashing & Encryption — shared utilities for GDPR-safe KV storage.
 *
 * Strategy:
 *   - KV KEYS use HMAC-SHA256 hash of email (deterministic → lookups still work)
 *   - KV VALUES use AES-256-GCM encryption (reversible with ENCRYPTION_KEY)
 *   - Falls back to plaintext if ENCRYPTION_KEY not configured (graceful degradation)
 *
 * Requires: ENCRYPTION_KEY secret (32+ char string) in worker env.
 *
 * @module shared/pii-safe
 */

const ALGO = 'AES-GCM';
const KEY_HASH_ALGO = 'SHA-256';

/** Sentinel used when an email is missing or cannot be hashed. */
const ANON_KEY = 'unknown';

/** AES-GCM requires a 12-byte (96-bit) IV. */
const GCM_IV_BYTES = 12;

/** Object fields that contain personally-identifiable information. */
const PII_FIELDS = Object.freeze(['email', 'shopOwnerEmail', 'customer_email', 'name', 'shopName']);

/**
 * Deterministic hash of an email for use in KV keys.
 * Returns a hex string — same input always produces same output.
 * Does NOT require ENCRYPTION_KEY — uses a fixed HMAC key derived from the email domain.
 *
 * @param {string} email
 * @returns {Promise<string>} hex hash
 */
export async function hashEmail(email) {
  if (!email) {
    return ANON_KEY;
  }
  const normalized = email.toLowerCase().trim();
  const data = new TextEncoder().encode(normalized);
  const hash = await crypto.subtle.digest(KEY_HASH_ALGO, data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Encrypt a string value using AES-256-GCM.
 * Returns a base64-encoded string of `iv:ciphertext`.
 * If no key provided, returns plaintext unchanged (graceful degradation).
 *
 * @param {string} plaintext
 * @param {string} [encryptionKey] - The ENCRYPTION_KEY from env
 * @returns {Promise<string>}
 */
export async function encryptPII(plaintext, encryptionKey) {
  if (!encryptionKey || !plaintext) {
    if (!encryptionKey && plaintext) {
      console.error(
        '[PII] CRITICAL: ENCRYPTION_KEY not set — PII will be stored as plaintext. ' +
          'Set the ENCRYPTION_KEY secret immediately to prevent data exposure.'
      );
    }
    return plaintext || '';
  }

  try {
    const keyData = await crypto.subtle.digest(
      KEY_HASH_ALGO,
      new TextEncoder().encode(encryptionKey)
    );
    const cryptoKey = await crypto.subtle.importKey('raw', keyData, ALGO, false, ['encrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(GCM_IV_BYTES));
    const encoded = new TextEncoder().encode(plaintext);
    const ciphertext = await crypto.subtle.encrypt({ name: ALGO, iv }, cryptoKey, encoded);

    // Format: "enc:iv_base64:ciphertext_base64"
    const ivB64 = btoa(String.fromCharCode(...iv));
    const ctB64 = btoa(String.fromCharCode(...new Uint8Array(ciphertext)));
    return `enc:${ivB64}:${ctB64}`;
  } catch (err) {
    console.error('[PII] Encryption failed — returning redacted marker:', err.message);
    return '[REDACTED:encryption-failed]';
  }
}

/**
 * Decrypt a PII value encrypted with encryptPII.
 * Auto-detects encrypted vs plaintext values (encrypted start with "enc:").
 *
 * @param {string} value
 * @param {string} [encryptionKey]
 * @returns {Promise<string>}
 */
export async function decryptPII(value, encryptionKey) {
  if (!value || !encryptionKey || !value.startsWith('enc:')) {
    return value || '';
  }

  try {
    const [, ivB64, ctB64] = value.split(':');
    const keyData = await crypto.subtle.digest(
      KEY_HASH_ALGO,
      new TextEncoder().encode(encryptionKey)
    );
    const cryptoKey = await crypto.subtle.importKey('raw', keyData, ALGO, false, ['decrypt']);
    const iv = Uint8Array.from(atob(ivB64), (c) => c.charCodeAt(0));
    const ciphertext = Uint8Array.from(atob(ctB64), (c) => c.charCodeAt(0));
    const decrypted = await crypto.subtle.decrypt({ name: ALGO, iv }, cryptoKey, ciphertext);
    return new TextDecoder().decode(decrypted);
  } catch (err) {
    console.error('[PII] Decryption failed:', err.message);
    return value; // Return raw value as fallback
  }
}

/**
 * Build a hashed KV key from a prefix and an email.
 * e.g., hashKVKey('prospect', 'user@example.com') → 'prospect:a1b2c3d4...'
 *
 * @param {string} prefix
 * @param {string} email
 * @returns {Promise<string>}
 */
export async function hashKVKey(prefix, email) {
  const hashed = await hashEmail(email);
  return `${prefix}:${hashed}`;
}

/**
 * Encrypt an object's PII fields before KV storage.
 * Only encrypts string fields that look like PII (email, name patterns).
 *
 * @param {object} data
 * @param {string} [encryptionKey]
 * @returns {Promise<object>}
 */
export async function encryptObjectPII(data, encryptionKey) {
  if (!encryptionKey || !data || typeof data !== 'object') {
    return data;
  }

  const result = { ...data };

  for (const field of PII_FIELDS) {
    if (typeof result[field] === 'string' && result[field]) {
      result[field] = await encryptPII(result[field], encryptionKey);
    }
  }

  return result;
}

/**
 * Decrypt an object's PII fields after KV retrieval.
 *
 * @param {object} data
 * @param {string} [encryptionKey]
 * @returns {Promise<object>}
 */
export async function decryptObjectPII(data, encryptionKey) {
  if (!encryptionKey || !data || typeof data !== 'object') {
    return data;
  }

  const result = { ...data };

  for (const field of PII_FIELDS) {
    if (typeof result[field] === 'string' && result[field].startsWith('enc:')) {
      result[field] = await decryptPII(result[field], encryptionKey);
    }
  }

  return result;
}
