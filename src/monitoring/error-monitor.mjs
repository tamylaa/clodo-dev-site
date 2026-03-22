// @ts-check
/**
 * Error Monitoring & Logging — Centralized error handling
 *
 * Integrates with Sentry (in production) and logs critical errors
 * to KV for admin dashboard review.
 */

import { TTL, TTL_MS } from '../config/ttl.mjs';

const ERROR_LOG_KEY_PREFIX = 'error-log';
const MAX_ERROR_LOGS = 1000; // Keep last N errors
const ERROR_LOG_TTL = TTL.CONSOLIDATED_DATA; // 1 week

/**
 * Error severity levels
 */
export const ErrorSeverity = {
  LOW: 'low',
  MEDIUM: 'medium',
  HIGH: 'high',
  CRITICAL: 'critical',
};

/**
 * Capture and log an error.
 * In production, also sends to Sentry if configured.
 *
 * @param {Error} err - Error object
 * @param {string} context - Where the error occurred (e.g. 'cockpit-ssr', 'payment-handler')
 * @param {object} options - Additional context
 */
export async function captureError(err, context, options = {}) {
  const now = new Date().toISOString();
  const severity = options.severity || ErrorSeverity.MEDIUM;
  const userId = options.userId || 'unknown';
  const requestId = options.requestId || 'no-id';

  const errorLog = {
    timestamp: now,
    context,
    message: err?.message || 'Unknown error',
    stack: err?.stack?.slice(0, 500) || '',
    severity,
    userId,
    requestId,
    metadata: options.metadata || {},
    environment: (typeof process !== 'undefined' && process.env.NODE_ENV) || 'unknown',
  };

  // Log to console (always)
  console.error(`[Error ${severity.toUpperCase()}] ${context}:`, {
    message: errorLog.message,
    timestamp: now,
    userId,
    requestId,
  });

  // Store in KV for dashboard (best effort, failures are silent)
  if (options.env?.KV_ERRORS) {
    try {
      const key = `${ERROR_LOG_KEY_PREFIX}:${Date.now()}:${Math.random().toString(36).slice(2, 9)}`;
      await options.env.KV_ERRORS.put(key, JSON.stringify(errorLog), {
        expirationTtl: ERROR_LOG_TTL,
      });
    } catch (kvErr) {
      console.warn('[Error] Failed to log error to KV:', kvErr.message);
    }
  }

  // Send to Sentry (if configured — CRITICAL and HIGH only)
  if (options.env?.SENTRY_DSN && (severity === ErrorSeverity.CRITICAL || severity === ErrorSeverity.HIGH)) {
    try {
      // Parse DSN: https://<public_key>@<host>/<project_id>
      const dsn = options.env.SENTRY_DSN;
      const dsnMatch = dsn.match(/^https?:\/\/([^@]+)@([^/]+)\/(.+)$/);
      if (dsnMatch) {
        const [, publicKey, host, projectId] = dsnMatch;
        const sentryUrl = `https://${host}/api/${projectId}/store/`;
        await fetch(sentryUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Sentry-Auth': `Sentry sentry_version=7, sentry_client=visibility-analytics/1.0, sentry_key=${publicKey}`,
          },
          body: JSON.stringify({
            event_id: crypto.randomUUID().replace(/-/g, ''),
            timestamp: new Date().toISOString(),
            level: severity === ErrorSeverity.CRITICAL ? 'fatal' : 'error',
            platform: 'javascript',
            logger: context,
            message: { formatted: errorLog.message },
            exception: err?.stack ? {
              values: [{
                type: err.constructor?.name || 'Error',
                value: err.message,
                stacktrace: { frames: [{ filename: context, function: 'unknown', in_app: true }] },
              }],
            } : undefined,
            extra: errorLog.metadata,
            user: { id: userId },
            tags: { context, requestId, severity },
            environment: errorLog.environment,
          }),
        }).catch(() => {}); /* silent: prevent recursive error-reporting loop */
      }
    } catch {} /* silent: error persistence must never throw */
  }

  return errorLog;
}

/**
 * Wrap a handler function with automatic error capturing.
 * Usage: wrap(handleMyEndpoint, 'my-endpoint', env)
 */
export function wrapWithErrorCapture(handler, context, env) {
  return async (...args) => {
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    try {
      return await handler(...args);
    } catch (err) {
      await captureError(err, context, {
        env,
        requestId,
        severity: ErrorSeverity.HIGH,
      });
      // Return error response
      if (args[0]?.json) {
        // Hono context
        return args[0].json({ error: 'Internal server error', requestId }, { status: 500 });
      }
      // Plain Response
      return new Response(
        JSON.stringify({ error: 'Internal server error', requestId }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }
  };
}

/**
 * Get error logs for admin dashboard.
 * Scans KV keys and returns recent errors paginated.
 */
export async function getRecentErrors(env, limit = 50) {
  if (!env.KV_ERRORS) {return [];}
  try {
    const list = await env.KV_ERRORS.list({ prefix: ERROR_LOG_KEY_PREFIX, limit: 200 });
    const errors = [];

    for (const key of list.keys.slice(-limit)) {
      try {
        const log = await env.KV_ERRORS.get(key.name, 'json');
        if (log) {errors.unshift(log);}
      } catch {} /* silent: skip individual error log read failures */
    }

    return errors;
  } catch (err) {
    console.warn('[Error] Failed to retrieve error logs:', err.message);
    return [];
  }
}

/**
 * Clear error logs older than N days.
 */
export async function clearOldErrorLogs(env, daysOld = 7) {
  if (!env.KV_ERRORS) {return 0;}
  const threshold = Date.now() - daysOld * TTL_MS.ONE_DAY;
  const list = await env.KV_ERRORS.list({ prefix: ERROR_LOG_KEY_PREFIX, limit: 500 });

  let deleted = 0;
  for (const key of list.keys) {
    const timestamp = parseInt(key.name.split(':')[1]);
    if (timestamp < threshold) {
      await env.KV_ERRORS.delete(key.name);
      deleted++;
    }
  }
  return deleted;
}

/**
 * Generate HTML error page (fallback for uncaught errors).
 */
export function renderErrorPage(message = 'Something went wrong', requestId = 'unknown') {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Error</title>
  <style>
    body {
      margin: 0;
      padding: 20px;
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      color: #333;
    }
    .container {
      background: white;
      border-radius: 8px;
      padding: 40px;
      max-width: 500px;
      box-shadow: 0 10px 40px rgba(0, 0, 0, 0.2);
      text-align: center;
    }
    h1 {
      font-size: 32px;
      margin: 0 0 10px 0;
      color: #e74c3c;
    }
    p {
      font-size: 16px;
      margin: 10px 0;
      color: #666;
    }
    .request-id {
      font-family: monospace;
      font-size: 12px;
      color: #999;
      margin-top: 20px;
      padding: 10px;
      background: #f5f5f5;
      border-radius: 4px;
      word-break: break-all;
    }
    a {
      color: #667eea;
      text-decoration: none;
    }
    a:hover {
      text-decoration: underline;
    }
  </style>
</head>
<body>
  <div class="container">
    <h1>⚠️ Error</h1>
    <p>${message}</p>
    <p><a href="/">← Back to home</a></p>
    <div class="request-id">Request ID: ${requestId}</div>
  </div>
</body>
</html>`;
}
