/**
 * HTTP response helpers for the Shopify app Worker.
 */

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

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

export function corsPreflightResponse() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
