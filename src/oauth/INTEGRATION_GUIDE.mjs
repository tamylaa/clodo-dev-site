/**
 * OAuth Integration Guide — Wire Reusable OAuth to All 3 Client Endpoints
 * 
 * This module shows how to integrate the OAuth system with:
 *   1. Shopify App (`shopify-app/src/api/routes.mjs`)
 *   2. Cockpit Dashboard (`src/workers/index.mjs`)
 *   3. Public Dashboard (`dashboard.html`)
 * 
 * ══════════════════════════════════════════════════════════════════════════════
 * INTEGRATION #1: SHOPIFY APP
 * ══════════════════════════════════════════════════════════════════════════════
 * 
 * File: `shopify-app/src/api/routes.mjs`
 * 
 * Old code (line ~1282):
 *   async function getConnectGsc(request, env, ctx, auth) {
 *     // Build Google OAuth URL for GSC read access
 *     const clientId = env.GOOGLE_CLIENT_ID;
 *     ...
 *   }
 * 
 * New code (use reusable OAuth handler):
 *   import { initiateOAuth, handleOAuthCallback } from '../../../src/oauth/oauth-callback-router.mjs';
 *   import { TenantContext } from '../../../src/tenancy/tenant-context.mjs';
 *   
 *   async function getConnectGsc(request, env, ctx, auth) {
 *     // Create tenant context for this Shopify shop
 *     const tenant = await TenantContext.fromShopifyAuth(auth, env);
 *     
 *     // Use reusable OAuth handler
 *     return initiateOAuth(request, env, tenant);
 *   }
 *   
 *   async function handleGscCallback(code, stateB64, env, auth) {
 *     const tenant = await TenantContext.fromShopifyAuth(auth, env);
 *     
 *     // Let the OAuth handler manage the flow
 *     // Just return the response
 *     return handleOAuthCallback(req, env, tenant);
 *   }
 * 
 * ══════════════════════════════════════════════════════════════════════════════
 * INTEGRATION #2: COCKPIT DASHBOARD (Main Worker)
 * ══════════════════════════════════════════════════════════════════════════════
 * 
 * File: `src/workers/index.mjs`
 * 
 * Add new route handlers:
 *   
 *   import { 
 *     initiateOAuth, 
 *     handleOAuthCallback, 
 *     handleOAuthStatus,
 *     handleOAuthDisconnect 
 *   } from '../oauth/oauth-callback-router.mjs';
 *   import { resolveTenantContext } from '../tenancy/tenant-context.mjs';
 *   
 *   // OAuth routes (add to router)
 *   router.get('/api/oauth/google/initiate', handleOAuthInitiate);
 *   router.get('/api/oauth/google/callback', handleOAuthCallback);
 *   router.get('/api/oauth/google/status', handleOAuthStatus);
 *   router.post('/api/oauth/google/disconnect', handleOAuthDisconnect);
 *   
 *   async function handleOAuthInitiate(request, env) {
 *     const tenant = await resolveTenantContext(request, env);
 *     return initiateOAuth(request, env, tenant);
 *   }
 *   
 *   async function handleOAuthCallback(request, env) {
 *     const tenant = await resolveTenantContext(request, env);
 *     return handleOAuthCallback(request, env, tenant);  // renamed import
 *   }
 *   
 *   async function handleOAuthStatus(request, env) {
 *     const tenant = await resolveTenantContext(request, env);
 *     return handleOAuthStatus(request, env, tenant);  // renamed import
 *   }
 *   
 *   async function handleOAuthDisconnect(request, env) {
 *     const tenant = await resolveTenantContext(request, env);
 *     return handleOAuthDisconnect(request, env, tenant);  // renamed import
 *   }
 * 
 * ══════════════════════════════════════════════════════════════════════════════
 * INTEGRATION #3: PUBLIC DASHBOARD (HTML)
 * ══════════════════════════════════════════════════════════════════════════════
 * 
 * File: `dashboard.html`
 * 
 * Client-side JavaScript:
 * 
 *   // Button to initiate OAuth
 *   document.getElementById('btn-connect-gsc').addEventListener('click', async () => {
 *     const response = await fetch('/api/oauth/google/initiate?provider=gsc', {
 *       headers: { 'X-Requested-With': 'XMLHttpRequest' }
 *     });
 *     const { authUrl } = await response.json();
 *     
 *     // Open in popup
 *     const popup = window.open(authUrl, 'gsc-oauth', 'width=500,height=600');
 *     
 *     // Listen for OAuth success message
 *     window.addEventListener('message', (event) => {
 *       if (event.data.type === 'oauth-success' && event.data.provider === 'gsc') {
 *         popup.close();
 *         location.reload(); // Refresh dashboard
 *       }
 *     });
 *   });
 *   
 *   // Check connection status
 *   async function checkGSCStatus() {
 *     const response = await fetch('/api/oauth/google/status?provider=gsc');
 *     const status = await response.json();
 *     
 *     if (status.connected) {
 *       document.querySelector('.gsc-status').textContent = 
 *         `✓ Connected (${status.userId})`;
 *     } else {
 *       document.querySelector('.gsc-status').textContent = '○ Not connected';
 *     }
 *   }
 *   
 *   // Disconnect
 *   document.getElementById('btn-disconnect-gsc').addEventListener('click', async () => {
 *     if (confirm('Disconnect Google Search Console?')) {
 *       await fetch('/api/oauth/google/disconnect', {
 *         method: 'POST',
 *         headers: { 'Content-Type': 'application/json' },
 *         body: JSON.stringify({ provider: 'gsc' })
 *       });
 *       location.reload();
 *     }
 *   });
 * 
 * ══════════════════════════════════════════════════════════════════════════════
 * TENANT CONTEXT EXTENSION
 * ══════════════════════════════════════════════════════════════════════════════
 * 
 * Add these methods to `TenantContext` class:
 * 
 *   // Get OAuth credential from env + config
 *   getCredential(secretName) {
 *     return this.env[secretName];
 *   }
 *   
 *   // Get OAuth app URL
 *   getAppUrl() {
 *     return this.env.APP_URL || 'https://visibility-analytics.workers.dev';
 *   }
 *   
 *   // Get OAuth config for a provider
 *   getOAuthConfig(provider = 'gsc') {
 *     const googleConfig = this.config?.oauth?.google?.[provider];
 *     if (!googleConfig?.enabled) return null;
 *     
 *     return {
 *       clientId: this.getCredential(googleConfig.clientIdSecret),
 *       clientSecret: this.getCredential(googleConfig.clientSecretSecret),
 *       scopes: googleConfig.scopes,
 *     };
 *   }
 * 
 * ══════════════════════════════════════════════════════════════════════════════
 * WRANGLER SECRETS SETUP
 * ══════════════════════════════════════════════════════════════════════════════
 * 
 * Each deployment needs these secrets configured:
 * 
 *   # Per-tenant OAuth credentials (same for all tenants in SaaS mode)
 *   wrangler secret put GOOGLE_CLIENT_ID
 *   wrangler secret put GOOGLE_CLIENT_SECRET
 *   
 *   # Encryption key for token storage
 *   # Generate with: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
 *   wrangler secret put OAUTH_ENCRYPTION_KEY
 * 
 * ══════════════════════════════════════════════════════════════════════════════
 * USAGE EXAMPLES
 * ══════════════════════════════════════════════════════════════════════════════
 * 
 * 1. Initiate OAuth (from Cockpit UI):
 *    GET /api/oauth/google/initiate?provider=gsc&returnUrl=/dashboard/gsc
 *    Response: { authUrl: "https://accounts.google.com/...", state: "...", provider: "gsc" }
 * 
 * 2. Google redirects user back with authorization code:
 *    GET /api/oauth/google/callback?code=4/0A...&state=...
 *    Response: HTML page that auto-closes or JSON success message
 * 
 * 3. Check connection status (from UI):
 *    GET /api/oauth/google/status?provider=gsc
 *    Response: { connected: true, userId: "user@example.com", expiresAt: 1708... }
 * 
 * 4. Get access token (internal, from extractors):
 *    const manager = new TokenManager(env, siteId, 'gsc');
 *    const { accessToken } = await manager.getAccessToken({ 
 *      autoRefresh: true, 
 *      oauthConfig: tenant.getOAuthConfig('gsc') 
 *    });
 * 
 * 5. Disconnect (from UI):
 *    POST /api/oauth/google/disconnect
 *    Body: { provider: "gsc" }
 *    Response: { disconnected: true }
 * 
 */

export function integrationGuide() {
  // This is just a documentation module. No runtime code.
}
