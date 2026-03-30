/**
 * Resilient Fetch — Fetch wrapper with retry, backoff, and observability.
 *
 * Replaces scattered single-attempt fetch() calls with a resilient default.
 * Retries on transient HTTP errors (429, 5xx) and network failures.
 * Respects AbortSignal for deadline integration.
 *
 * @module utils/resilient-fetch
 */

const DEFAULT_RETRY_STATUS = [429, 500, 502, 503, 504];

/**
 * Fetch with automatic retry and exponential backoff.
 *
 * @param {string|Request} url - URL or Request to fetch
 * @param {RequestInit} [options={}] - Standard fetch options (including signal)
 * @param {object} [retryOpts] - Retry configuration
 * @param {number} [retryOpts.maxAttempts=3] - Total attempts (1 = no retry)
 * @param {number} [retryOpts.baseDelayMs=1000] - Base delay before first retry
 * @param {number[]} [retryOpts.retryOn] - HTTP status codes to retry on
 * @param {string} [retryOpts.label='fetch'] - Label for log messages
 * @param {boolean} [retryOpts.quiet=false] - Suppress retry warnings
 * @returns {Promise<Response>}
 */
export async function resilientFetch(
  url,
  options = {},
  {
    maxAttempts = 3,
    baseDelayMs = 1000,
    retryOn = DEFAULT_RETRY_STATUS,
    label = 'fetch',
    quiet = false,
  } = {}
) {
  let lastError;
  let lastResponse;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const resp = await fetch(url, options);

      // Success or non-retryable status → return immediately
      if (resp.ok || !retryOn.includes(resp.status)) {
        return resp;
      }

      // Retryable status but last attempt → return the response as-is
      lastResponse = resp;
      if (attempt === maxAttempts) {
        return resp;
      }

      const delay = _backoffDelay(attempt, baseDelayMs);
      if (!quiet) {
        console.warn(
          `[${label}] HTTP ${resp.status}, retry ${attempt}/${maxAttempts} in ${Math.round(delay)}ms`
        );
      }
      await _sleep(delay);
    } catch (err) {
      // AbortError = explicit signal cancellation — don't retry
      if (err?.name === 'AbortError' || err?.name === 'TimeoutError') {
        throw err;
      }

      lastError = err;
      if (attempt === maxAttempts) {
        throw err;
      }

      const delay = _backoffDelay(attempt, baseDelayMs);
      if (!quiet) {
        console.warn(
          `[${label}] ${err.message}, retry ${attempt}/${maxAttempts} in ${Math.round(delay)}ms`
        );
      }
      await _sleep(delay);
    }
  }

  // Shouldn't reach here, but safety net
  if (lastResponse) {
    return lastResponse;
  }
  throw lastError || new Error(`${label}: exhausted ${maxAttempts} attempts`);
}

/**
 * Exponential backoff with jitter.
 * @param {number} attempt - Current attempt (1-based)
 * @param {number} baseMs - Base delay
 * @returns {number}
 */
function _backoffDelay(attempt, baseMs) {
  return baseMs * Math.pow(2, attempt - 1) + Math.random() * 500;
}

/** @param {number} ms */
function _sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
