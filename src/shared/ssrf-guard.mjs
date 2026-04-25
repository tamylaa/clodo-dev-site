/**
 * SSRF Guard — shared hostname validation for outbound HTTP requests.
 *
 * Prevents Server-Side Request Forgery by blocking requests (and redirect
 * destinations) that resolve to private, loopback, link-local, or cloud
 * metadata IP ranges.
 *
 * Used by: src/api/marketing/free-audit-handler.mjs, src/enrichment/contact-extractor.mjs
 *
 * @module shared/ssrf-guard
 */

/** Hostname blocklist — prevent scanning internal networks */
const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  '0.0.0.0',
  '[::1]',
  'metadata.google.internal',
  'metadata.google',
  'instance-data',
  'kubernetes.default.svc',
]);

const BLOCKED_HOSTNAME_SUFFIXES = ['.internal', '.local', '.localdomain', '.lan', '.home.arpa'];

export function normalizeHostname(hostname) {
  return String(hostname || '')
    .trim()
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/g, '')
    .toLowerCase();
}

/**
 * Test whether a hostname resolves to a private or reserved IP range.
 * Returns true if the hostname should be blocked (SSRF risk).
 *
 * @param {string} hostname
 * @returns {boolean}
 */
export function isPrivateOrReserved(hostname) {
  const normalizedHost = normalizeHostname(hostname);
  if (!normalizedHost) {
    return true;
  }
  if (BLOCKED_HOSTNAMES.has(normalizedHost)) {
    return true;
  }
  if (BLOCKED_HOSTNAME_SUFFIXES.some((suffix) => normalizedHost.endsWith(suffix))) {
    return true;
  }

  // IPv4 private/reserved ranges
  const ipv4 = normalizedHost.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [, a, b] = ipv4.map(Number);
    if (a === 10) {
      return true;
    } // 10.0.0.0/8
    if (a === 172 && b >= 16 && b <= 31) {
      return true;
    } // 172.16.0.0/12
    if (a === 192 && b === 168) {
      return true;
    } // 192.168.0.0/16
    if (a === 127) {
      return true;
    } // 127.0.0.0/8
    if (a === 169 && b === 254) {
      return true;
    } // 169.254.0.0/16 (link-local + cloud metadata)
    if (a === 0) {
      return true;
    } // 0.0.0.0/8
    if (a >= 224) {
      return true;
    } // multicast + reserved
  }

  // IPv6 loopback / link-local
  const cleaned = normalizedHost;
  if (
    cleaned === '::1' ||
    cleaned.startsWith('fe80:') ||
    cleaned.startsWith('fc00:') ||
    cleaned.startsWith('fd')
  ) {
    return true;
  }

  return false;
}

/**
 * Check the final URL of a fetch response against the SSRF blocklist.
 * Guards against open-redirect chains that lead to private hosts.
 * Call after each fetch when redirect: 'follow' is used.
 *
 * @param {Response} response — fetch() response object
 * @returns {boolean} true if the final destination is blocked
 */
export function isRedirectToPrivateHost(response) {
  if (!response?.url) {
    return false;
  }
  try {
    const { hostname } = new URL(response.url);
    return isPrivateOrReserved(hostname);
  } catch {
    return false;
  }
}
