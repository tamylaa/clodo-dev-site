/**
 * API request handler
 * Routes /api/* endpoints
 */

import {
  handleActionRoutes,
  handleFeedbackRoutes,
  handleAnalyticsAPI,
  handleAIRoutes,
} from '../workers/routes/api-routes.mjs';

export async function handleAPIRequest(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;

  // Route to appropriate handler based on path
  if (path.startsWith('/api/actions/') || path === '/api/actions') {
    return handleActionRoutes(request, env);
  }

  if (path.startsWith('/api/feedback/') || path === '/api/feedback') {
    return handleFeedbackRoutes(request, env);
  }

  if (path.startsWith('/api/ai/') || path === '/api/ai') {
    return handleAIRoutes(request, env);
  }

  // Default analytics API routes
  if (path.startsWith('/api/')) {
    return handleAnalyticsAPI(request, env);
  }

  return new Response(
    JSON.stringify({
      error: 'API endpoint not found',
    }),
    {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    }
  );
}
