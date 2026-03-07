/**
 * HTTP response helpers for the Shopify app Worker.
 */

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': 'https://admin.shopify.com',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
};

/**
 * Build CORS headers that match the requesting origin if it's an allowed Shopify origin.
 * Falls back to admin.shopify.com.
 */
export function getCorsHeaders(request) {
  const origin = request?.headers?.get?.('Origin') || '';
  if (
    origin === 'https://admin.shopify.com' ||
    /^https:\/\/[a-z0-9-]+\.myshopify\.com$/.test(origin)
  ) {
    return { ...CORS_HEADERS, 'Access-Control-Allow-Origin': origin };
  }
  return CORS_HEADERS;
}

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

export function htmlResponse(html, status = 200) {
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html;charset=utf-8',
      // Allow Shopify admin to embed via iframe
      'Content-Security-Policy':
        "frame-ancestors https://*.myshopify.com https://admin.shopify.com;",
    },
  });
}

export function redirect(url, status = 302) {
  return new Response(null, { status, headers: { Location: url } });
}

export function errorResponse(message, status = 500) {
  return jsonResponse({ error: message }, status);
}

export function corsPreflightResponse(request) {
  const headers = request ? getCorsHeaders(request) : CORS_HEADERS;
  return new Response(null, { status: 204, headers });
}
