/**
 * OAuth Worker Routes (legacy stub)
 * 
 * This module was originally part of the itty-router-based index.mjs entry point.
 * The current entry point is index-notification.mjs which handles OAuth routes
 * through oauth-handler.mjs instead.
 * 
 * This stub exists to prevent import errors in legacy code.
 */

export function registerOAuthRoutes(router) {
  // No-op: OAuth routes are now handled by index-notification.mjs → oauth-handler.mjs
}

export default { registerOAuthRoutes };
