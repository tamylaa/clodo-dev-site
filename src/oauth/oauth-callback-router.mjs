/**
 * OAuth Callback Router — Unified Multi-Tenant Callback Handling
 *
 * Routes OAuth callbacks from Google to the correct context:
 *   - Shopify App (via `/shopify/api/oauth/callback`)
 *   - Cockpit Dashboard (via `/api/oauth/callback`)
 *   - Public Dashboard (via `/dashboard/oauth/callback`)
 *
 * Flow:
 *   1. Initiate request → Generate state, store in KV, redirect to Google
 *   2. Google OAuth → User consents, redirected to callback URL with `code` + `state`
 *   3. Callback handler → Validate state, exchange code for tokens, store encrypted tokens
 *   4. Response → JSON success or HTML auto-close window
 *
 * Usage as middleware in Workers:
 *   import { handleOAuthCallback, handleOAuthStatus, initiateOAuth } from './oauth-callback-router.mjs';
 *
 *   // In route handler:
 *   if (pathname === '/api/oauth/google/callback') {
 *     return handleOAuthCallback(request, env, tenant);
 *   }
 *   if (pathname === '/api/oauth/google/status') {
 *     return handleOAuthStatus(request, env, tenant);
 *   }
 *   if (pathname === '/api/oauth/google/initiate') {
 *     return initiateOAuth(request, env, tenant);
 *   }
 */

import {
  createAuthorizationUrl,
  generateRandomState,
  exchangeCodeForTokens,
  getOAuthErrorMessage,
} from './google-oauth-handler.mjs';

import { TokenManager } from './token-manager.mjs';
import { TTL } from '../config/ttl.mjs';
import { APP_BRAND_DEFAULTS as PLATFORM_DEFAULTS } from '../config/app-brand.mjs';
import { jsonResponse } from '../utils/api-envelope.mjs';
import { OUTBOUND_TOKEN_PREFIX } from '../config/audit-constants.mjs';
import { hashKVKey } from '../shared/pii-safe.mjs';

// ─── OAuth Initiation ───────────────────────────────────────────────────────

/**
 * Initiate OAuth flow — Generate authorization URL and redirect.
 *
 * Query Parameters:
 *   - provider: 'gsc' (default), 'drive', 'gmail'
 *   - returnUrl: Where to redirect after success (e.g., '/dashboard/settings')
 *
 * @param {Request} request
 * @param {Object} env         - Worker environment
 * @param {Object} tenant      - TenantContext instance
 *
 * @returns {Response}
 */
export async function initiateOAuth(request, env, tenant) {
  try {
    const url = new URL(request.url);
    const provider = url.searchParams.get('provider') || 'gsc';
    const rawReturnUrl = url.searchParams.get('returnUrl') || '/settings';
    // Prevent open redirect — only allow relative paths
    const returnUrl =
      rawReturnUrl.startsWith('/') && !rawReturnUrl.startsWith('//') ? rawReturnUrl : '/settings';

    // Get OAuth config for this tenant
    const clientId = tenant.getCredential('GOOGLE_CLIENT_ID');
    const redirectUri = buildRedirectUri(env, tenant, provider);

    if (!clientId) {
      return jsonResponse({ error: 'OAuth not configured for this account' }, { status: 501 });
    }

    // Determine scope based on provider
    const scope = getOAuthScope(provider);

    // Generate state for CSRF protection
    const state = generateRandomState();

    // Create authorization URL
    const { url: authUrl } = await createAuthorizationUrl({
      clientId,
      redirectUri,
      scope,
      state,
    });

    // Store state in KV for verification (10-minute TTL)
    const stateKey = `oauth-state:${provider}:${tenant.siteId}:${state}`;
    const kvSessions = env.KV_SESSIONS || env.KV_ANALYTICS;
    await kvSessions.put(
      stateKey,
      JSON.stringify({
        state,
        provider,
        siteId: tenant.siteId,
        returnUrl,
        createdAt: new Date().toISOString(),
      }),
      { expirationTtl: TTL.OAUTH_STATE }
    );

    console.log(`[OAuth] ✓ Initiated flow for ${tenant.siteId}/${provider}`);

    // Return authorization URL (can be used by SPA or for redirect)
    return jsonResponse({
      authUrl,
      state,
      provider,
    });
  } catch (error) {
    console.error('[OAuth] Initiation error:', error.message);
    return jsonResponse({ error: error.message }, { status: 400 });
  }
}

// ─── OAuth Callback Handler ─────────────────────────────────────────────────

/**
 * Handle OAuth callback from Google.
 * Exchanges authorization code for tokens and stores them encrypted.
 *
 * Query Parameters:
 *   - code: Authorization code from Google
 *   - state: State parameter for CSRF validation
 *   - error: (if user denied access)
 *
 * @param {Request} request
 * @param {Object} env         - Worker environment
 * @param {Object} tenant      - TenantContext instance
 *
 * @returns {Response}
 */
export async function handleOAuthCallback(request, env, tenant) {
  try {
    const url = new URL(request.url);
    const code = url.searchParams.get('code');
    const stateParam = url.searchParams.get('state');
    const error = url.searchParams.get('error');
    const errorDescription = url.searchParams.get('error_description');

    // User denied access
    if (error) {
      console.warn(`[OAuth] User denied access: ${error} — ${errorDescription}`);
      return htmlResponse(
        `
        <html>
          <body style="font-family: sans-serif; padding: 20px;">
            <h2>❌ Authorization Canceled</h2>
            <p>You denied access to Google Search Console.</p>
            <p style="color: #666; font-size: 0.9em;">${escapeHtml(errorDescription || '')}</p>
            <button onclick="window.close()">Close</button>
          </body>
        </html>
      `,
        400
      );
    }

    if (!code || !stateParam) {
      return htmlResponse('<h2>❌ Invalid callback parameters</h2>', 400);
    }

    // Validate state (CSRF protection)
    // Provider is encoded in state
    const stateKeyPrefix = `oauth-state:`;
    const kvSessions = env.KV_SESSIONS || env.KV_ANALYTICS;
    const states = await kvSessions.list({ prefix: stateKeyPrefix });

    let storedState = null;
    let provider = 'gsc';

    for (const { name } of states.keys) {
      let data;
      try {
        // Use 'json' format to auto-parse; KV.get with 'json' returns parsed object
        // If stored value is not valid JSON, KV throws; we catch and delete
        const stored = await kvSessions.get(name, 'json');
        if (!stored) {
          continue;
        }

        // Validate data is an object (not double-stringified or corrupted)
        if (typeof stored !== 'object' || stored === null) {
          console.warn(
            `[OAuth] Invalid state data type in ${name}: expected object, got ${typeof stored}`
          );
          await kvSessions
            .delete(name)
            .catch((e) =>
              console.error('[OAuth] Failed to delete corrupted state key:', e.message)
            );
          continue;
        }

        data = stored;
      } catch (parseErr) {
        // KV data corruption: JSON.parse failed or other error
        // Root cause: data is not valid JSON (e.g., double-stringified, truncated, or corrupted)
        console.warn(`[OAuth] Failed to parse state data in ${name}:`, parseErr.message);
        // Delete corrupted entry to prevent future errors
        try {
          await kvSessions.delete(name);
        } catch (delErr) {
          console.warn(`[OAuth] Failed to delete corrupted key ${name}:`, delErr.message);
        }
        continue;
      }

      if (data?.state === stateParam && data?.siteId === tenant.siteId) {
        storedState = data;
        provider = data.provider;
        await kvSessions.delete(name);
        break;
      }
    }

    if (!storedState) {
      console.error('[OAuth] State validation failed:', stateParam);
      return htmlResponse(
        '<h2>❌ Invalid or expired state parameter (CSRF check failed)</h2>',
        400
      );
    }

    // Exchange code for tokens
    const clientId = tenant.getCredential('GOOGLE_CLIENT_ID');
    const clientSecret = tenant.getCredential('GOOGLE_CLIENT_SECRET');
    const redirectUri = buildRedirectUri(env, tenant, provider);

    const tokens = await exchangeCodeForTokens({
      code,
      clientId,
      clientSecret,
      redirectUri,
    });

    // Store encrypted tokens
    const manager = new TokenManager(env, tenant.siteId, provider);
    const extractedEmail = extractEmailFromToken(tokens.id_token);
    await manager.storeTokens({
      refreshToken: tokens.refresh_token,
      accessToken: tokens.access_token,
      expiresIn: tokens.expires_in,
      scope: tokens.scope,
      userId: extractedEmail, // if available
    });

    console.log(`[OAuth] ✓ Tokens stored for ${tenant.siteId}/${provider}`);

    // ── 1. Update D1 lead records on outbound-attributed conversion ──────────
    // Tenant lifecycle is claim-scoped. Mark lead_claims converted for this
    // tenant/email pair, while keeping audit_leads synchronized for attribution.
    if (extractedEmail && storedState.outboundRef?.startsWith(OUTBOUND_TOKEN_PREFIX)) {
      try {
        const siteId = tenant?.siteId;
        const bindAudit = siteId ? [extractedEmail, siteId] : [extractedEmail];
        const writes = [];

        if (siteId) {
          writes.push(
            env.DB?.prepare(
              `UPDATE lead_claims
               SET status = 'converted',
                   converted_at = datetime('now'),
                   updated_at = datetime('now')
               WHERE site_id = ?
                 AND status != 'converted'
                 AND lead_id IN (
                   SELECT id FROM lead_sources WHERE contact_email = ?
                 )`
            )
              .bind(siteId, extractedEmail)
              .run()
          );
        }

        writes.push(
          env.DB?.prepare(
            `UPDATE audit_leads
             SET status = 'converted', converted_at = datetime('now'),
                 updated_at = datetime('now')
             WHERE email = ? AND status != 'converted'${siteId ? ' AND site_id = ?' : ''}`
          )
            .bind(...bindAudit)
            .run()
        );

        await Promise.all(writes);
        console.log(`[OAuth] ✓ D1 lead records marked converted for ${extractedEmail}`);
      } catch (dbErr) {
        console.warn('[OAuth] D1 conversion update failed (non-critical):', dbErr?.message);
      }
    }

    // ── 2. Write KV tombstone — durable receipt before fire-and-forget event ──
    // Survives marketing worker D1 downtime. The weekly DLQ replay cron scans
    // 'outbound-conv:*' keys and retries any conversion the marketing worker missed.
    if (storedState.outboundRef?.startsWith(OUTBOUND_TOKEN_PREFIX)) {
      try {
        await env.KV_ANALYTICS?.put(
          `outbound-conv:${storedState.outboundRef}`,
          JSON.stringify({
            email: extractedEmail,
            outboundRef: storedState.outboundRef,
            visitorId: storedState.visitorId || null,
            provider,
            siteId: tenant.siteId,
            convertedAt: new Date().toISOString(),
          }),
          { expirationTtl: TTL.DAYS_30 }
        );
      } catch {
        /* non-critical */
      }
    }

    // ── 3. Cross-device bridge: resolve linked visitorId from audit form ──────
    // If the prospect ran the free audit on a different device/browser, their email
    // was recorded against that browser's visitorId. We surface it here so the
    // marketing worker can stitch the complete cross-device journey.
    let linkedVisitorId = null;
    if (extractedEmail && env.KV_ANALYTICS) {
      try {
        const emailVidKey = await hashKVKey('email-vid', extractedEmail);
        linkedVisitorId = await env.KV_ANALYTICS.get(emailVidKey);
      } catch {
        /* non-critical */
      }
    }

    // ── 4. Emit conversion event if this is an outbound-attributed session ──
    // storedState may carry visitorId/outboundRef only when the oauth:state:*
    // key was written by oauth-integration.mjs (the newer flow).  Gracefully
    // ignore if those fields are absent (older oauth-state:* key format).
    if (storedState.outboundRef?.startsWith(OUTBOUND_TOKEN_PREFIX)) {
      try {
        const { emitPlatformEvent, PLATFORM_EVENTS } = await import('../platform/event-bus.mjs');
        emitPlatformEvent(
          env,
          PLATFORM_EVENTS.OUTBOUND_PROSPECT_CONVERTED,
          {
            email: extractedEmail,
            outboundRef: storedState.outboundRef,
            visitorId: storedState.visitorId || null,
            linkedVisitorId,
            provider,
            siteId: tenant.siteId,
          },
          { email: extractedEmail }
        ).catch(() => { });
      } catch {
        /* non-critical — telemetry only */
      }

      // Canonical attribution conversion persistence + credit snapshots.
      try {
        const {
          observeConversionEvent,
          computeAttributionCreditsForConversion,
        } = await import('../attribution/attribution-store.mjs');

        const conversionObserved = await observeConversionEvent(env, {
          tenantId: tenant.siteId,
          siteId: tenant.siteId,
          contactEmail: extractedEmail,
          visitorId: storedState.visitorId || linkedVisitorId || null,
          outboundRef: storedState.outboundRef,
          conversionType: 'oauth_connected',
          sourceWorker: 'visibility-analytics',
          correlationId: storedState.outboundRef,
          conversionTs: new Date().toISOString(),
          evidence: {
            provider,
            outboundRef: storedState.outboundRef,
            visitorId: storedState.visitorId || null,
            linkedVisitorId,
            returnUrl: storedState.returnUrl || null,
          },
        });

        if (conversionObserved?.ok) {
          await computeAttributionCreditsForConversion(env, {
            tenantId: tenant.siteId,
            siteId: tenant.siteId,
            conversionId: conversionObserved.conversionId,
            contactKey: conversionObserved.contactKey,
            conversionTs: conversionObserved.conversionTs,
            lookbackDays: 30,
            conversionEvidence: {
              outboundRef: storedState.outboundRef,
              provider,
            },
          });
        }
      } catch {
        /* non-critical */
      }

      // D1 funnel event — enables SQL conversion-rate queries on journey_events
      try {
        const { insertJourneyEvent, JOURNEY_EVENTS } =
          await import('../feedback/journey-tracker.mjs');
        insertJourneyEvent(env, {
          event: JOURNEY_EVENTS.OUTBOUND_CONVERTED,
          visitorId: storedState.visitorId || linkedVisitorId || null,
          email: extractedEmail || null,
          token: storedState.outboundRef || null,
          domain: tenant.siteId || null,
        }).catch(() => { });
      } catch {
        /* non-critical */
      }
    }

    // Determine response format
    const isPopup = request.headers.get('X-Requested-With') === 'XMLHttpRequest';

    if (isPopup) {
      // JSON response for AJAX/popup requests
      return jsonResponse({
        success: true,
        provider,
        returnUrl: storedState.returnUrl || '/',
      });
    } else {
      // HTML response with auto-close
      return htmlResponse(`
        <!DOCTYPE html>
        <html>
          <head>
            <style>
              body {
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
                padding: 20px;
                text-align: center;
                background: #f5f5f5;
              }
              .container {
                max-width: 400px;
                margin: 50px auto;
                background: white;
                padding: 30px;
                border-radius: 8px;
                box-shadow: 0 2px 8px rgba(0,0,0,0.1);
              }
              .success {
                color: #22c55e;
                font-size: 3em;
                margin-bottom: 10px;
              }
              button {
                margin-top: 20px;
                padding: 10px 20px;
                background: #3b82f6;
                color: white;
                border: none;
                border-radius: 4px;
                cursor: pointer;
                font-size: 1em;
              }
              button:hover { background: #2563eb; }
            </style>
          </head>
          <body>
            <div class="container">
              <div class="success">✓</div>
              <h2>Connected Successfully!</h2>
              <p>Google Search Console is now connected to your account.</p>
              <button onclick="closeOrRedirect()">Continue</button>
            </div>
            <script>
              function closeOrRedirect() {
                var returnUrl = '${escapeJsString(storedState.returnUrl || '/')}';
                if (window.opener) {
                  window.opener.postMessage({ 
                    type: 'oauth-success', 
                    provider: '${escapeJsString(provider)}',
                    returnUrl: returnUrl
                  }, window.location.origin);
                  window.close();
                } else {
                  window.location.href = returnUrl;
                }
              }
              // Auto-close after 2 seconds
              setTimeout(closeOrRedirect, 2000);
            </script>
          </body>
        </html>
      `);
    }
  } catch (error) {
    console.error('[OAuth] Callback error:', error.message);

    return htmlResponse(
      `
      <html>
        <body style="font-family: sans-serif; padding: 20px;">
          <h2>❌ Connection Failed</h2>
          <p>${escapeHtml(getOAuthErrorMessage(error))}</p>
          <p style="color: #999; font-size: 0.9em; margin-top: 20px;">
            <button onclick="history.back()">Try Again</button>
          </p>
        </body>
      </html>
    `,
      400
    );
  }
}

// ─── Token Status and Disconnect ────────────────────────────────────────────

/**
 * Get OAuth token status for current tenant.
 *
 * Query Parameters:
 *   - provider: 'gsc' (default)
 *
 * Returns: { connected: boolean, userId: string, expiresAt: number, ... }
 */
export async function handleOAuthStatus(request, env, tenant) {
  try {
    const url = new URL(request.url);
    const provider = url.searchParams.get('provider') || 'gsc';

    const manager = new TokenManager(env, tenant.siteId, provider);
    const status = await manager.getTokenStatus();

    return jsonResponse(status);
  } catch (error) {
    console.error('[OAuth] Status error:', error.message);
    return jsonResponse({ error: error.message }, { status: 500 });
  }
}

/**
 * Disconnect OAuth account (revoke and delete tokens).
 *
 * POST body:
 *   { provider: 'gsc' }
 */
export async function handleOAuthDisconnect(request, env, tenant) {
  try {
    const body = await request.json().catch(() => ({}));
    const provider = body.provider || 'gsc';

    const manager = new TokenManager(env, tenant.siteId, provider);
    const result = await manager.revokeAndDelete();

    return jsonResponse({
      disconnected: true,
      provider,
      message: result.message,
    });
  } catch (error) {
    console.error('[OAuth] Disconnect error:', error.message);
    return jsonResponse({ error: error.message }, { status: 500 });
  }
}

// ─── Helper Functions ───────────────────────────────────────────────────────

/**
 * Determine OAuth scope based on provider.
 */
function getOAuthScope(provider) {
  const scopes = {
    gsc: 'https://www.googleapis.com/auth/webmasters.readonly',
    drive: 'https://www.googleapis.com/auth/drive.readonly',
    gmail: 'https://www.googleapis.com/auth/gmail.readonly',
  };

  return scopes[provider] || scopes.gsc;
}

/**
 * Build the callback URI based on tenant context.
 *
 * Format: https://{app-domain}/api/oauth/callback?provider={provider}
 */
function buildRedirectUri(env, tenant, provider) {
  const appUrl = tenant.getAppUrl?.() || env.APP_URL || PLATFORM_DEFAULTS.appUrlFallback;
  const path = tenant.deployMode === 'saas' ? `/api/oauth/callback` : `/api/oauth/callback`;

  return `${appUrl}${path}?provider=${provider}`;
}

/**
 * Extract email from Google ID token (JWT).
 * Format: {header}.{payload}.{signature}
 * We only care about payload (email claim).
 */
function extractEmailFromToken(idToken) {
  if (!idToken) {
    return null;
  }

  try {
    const parts = idToken.split('.');
    if (parts.length !== 3) {
      return null;
    }

    // Decode payload (add padding if needed)
    let payload = parts[1];
    payload += '='.repeat((4 - (payload.length % 4)) % 4);

    const json = JSON.parse(atob(payload));
    return json.email || null;
  } catch (error) {
    console.warn('[OAuth] Failed to extract email from ID token:', error.message);
    return null;
  }
}

import { escapeHtml, escapeJsString } from '../utils/sanitize.mjs';

// ─── Response Helpers ───────────────────────────────────────────────────────

// jsonResponse imported from ../utils/api-envelope.mjs

function htmlResponse(html, status = 200) {
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    },
  });
}

export default {
  initiateOAuth,
  handleOAuthCallback,
  handleOAuthStatus,
  handleOAuthDisconnect,
};
