/**
 * API request handler
 * Routes /api/* endpoints
 */
export async function handleAPIRequest(request, env) {
  return new Response(JSON.stringify({
    error: 'API endpoint not found'
  }), {
    status: 404,
    headers: { 'Content-Type': 'application/json' }
  });
}
