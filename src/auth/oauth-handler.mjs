/**
 * OAuth Handler Module
 *
 * Handles OAuth routes integrated into the main index-notification.mjs worker
 * Routes: /api/oauth/*, /admin/oauth/*
 *
 * Pattern: Matches other handler modules (handleAnalyticsAPI, handleActionRoutes, etc.)
 * Auth: Uses config infrastructure for credentials, not hardcoding
 * Multi-tenant: Scoped by siteId via TenantContext
 */

import {
  OAuthIntegration,
  formatOAuthSuccessResponse,
  formatOAuthErrorResponse,
} from '../oauth/oauth-integration.mjs';
import { OAuthAuditLogger } from '../oauth/audit-logger.mjs';
import { OAuthDiagnostics } from '../oauth/admin-diagnostics.mjs';
import {
  createSession,
  destroySession,
  getSessionUser,
  userSiteId,
  createRememberCookie,
  clearRememberCookie,
} from '../workers/session.mjs';
import { fulfillPurchase, getSubscription } from '../api/payment-handler.mjs';
import { logJourneyEvent, JOURNEY_EVENTS } from '../feedback/journey-tracker.mjs';
import { z } from 'zod';
import { TTL } from '../config/ttl.mjs';
import { COCKPIT_CACHE } from '../config/cockpit-cache-constants.mjs';
import { GSC_API, PAGESPEED_API, RETRY_DEFAULTS } from '../config/api-constants.mjs';
import {
  jsonResp as _sharedJsonResp,
  jsonResponse as _sharedJsonResponse,
  apiRateLimited,
} from '../utils/api-envelope.mjs';
import { acquireKvLease, releaseKvLease } from '../utils/kv-lease.mjs';
import { checkRateLimit } from '../workers/middleware.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';
import {
  buildCockpitVariantKey,
  buildConsolidatedCacheKey,
  buildFirstConnectKey,
  acquireExtractionLock,
  releaseExtractionLock,
} from '../materialization/cockpit-extraction-state.mjs';
import { getDeployMode } from '@internal/cloudflare-wl-platform/tenancy';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'oauth-handler' });

// ── Helpers: extract structured recs from AI text (mirrors admin-enrichment) ─
function _extractRecommendations(text) {
  if (!text) {
    return [];
  }
  const recs = [];
  const pushRecommendation = (raw) => {
    const cleaned = String(raw || '')
      .replace(/^[\d]+[.)]\s*|^[-*•]\s*/, '')
      .trim();
    if (cleaned.length <= 10 || cleaned.length >= 500) {
      return;
    }
    const title = cleaned
      .replace(/^\*\*(.+?)\*\*\s*[-–—:]?\s*/, '$1 — ')
      .replace(/\s*[-–—]\s*$/, '')
      .trim();
    recs.push({
      id: `ai-rec-${recs.length + 1}`,
      title: title.length > 120 ? title.slice(0, 117) + '…' : title,
      explanation: cleaned,
      priority: recs.length < 1 ? 'critical' : recs.length < 3 ? 'high' : 'medium',
      complexity: 'medium',
      timeToImplement: '30-60 min',
    });
  };

  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (/^[\d]+[.)]\s|^[-*•]\s/.test(trimmed)) {
      pushRecommendation(trimmed);
    }
  }

  if (recs.length === 0) {
    const compact = text.replace(/\s+/g, ' ').trim();
    const inlineMatches = compact.match(/\d+[.)]\s*[^]+?(?=(?:\s+\d+[.)]\s*)|$)/g) || [];
    for (const chunk of inlineMatches) {
      pushRecommendation(chunk);
      if (recs.length >= 10) {
        break;
      }
    }
  }
  return recs.slice(0, 10);
}

function _extractHeadline(text) {
  if (!text) {
    return null;
  }
  const first = text.split('\n').filter((l) => l.trim())[0];
  return (
    first
      ?.replace(/^[#*\-\s]+/, '')
      .replace(/\*+$/, '')
      .trim()
      .slice(0, 200) || null
  );
}

// ── Request body schemas for OAuth endpoints ───────────────────────────────
const OAuthProviderBody = z
  .object({
    provider: z.enum(['gsc', 'google', 'bing']).default('gsc'),
  })
  .passthrough();
const AdminDisconnectBody = z
  .object({
    provider: z.enum(['gsc', 'google', 'bing']).default('gsc'),
    reason: z.string().max(200).default('admin-disconnect'),
  })
  .passthrough();

/**
 * Main OAuth request handler - router for all OAuth endpoints.
 *
 * Routes: /api/oauth/*, /admin/oauth/*
 *
 * @param {Request} request                - Incoming HTTP request
 * @param {Object} env                     - Cloudflare Worker env bindings
 * @param {KVNamespace} env.KV_ANALYTICS   - Main KV namespace
 * @param {KVNamespace} [env.KV_SESSIONS]  - Session KV (falls back to KV_ANALYTICS)
 * @param {import('../tenancy/tenant-context.mjs').TenantContext} tenant
 *   Site-scoped tenant context with OAuth config lookup methods
 * @param {boolean} [isAdmin=false]        - Whether request is from admin route
 * @param {import('hono').Context|null} [ctx=null] - Hono context (for waitUntil)
 * @returns {Promise<Response>}
 */
export async function handleOAuthRoutes(request, env, tenant, isAdmin = false, ctx = null) {
  const url = new URL(request.url);
  const pathname = url.pathname;
  const method = request.method;

  // ── Public OAuth Endpoints ─────────────────────────────────────────

  // Initiate OAuth flow
  if (method === 'GET' && pathname === '/api/oauth/google/initiate') {
    return handleOAuthInitiate(request, env, tenant);
  }

  // Handle OAuth callback
  if ((method === 'GET' || method === 'POST') && pathname === '/api/oauth/google/callback') {
    return handleOAuthCallback(request, env, tenant, ctx);
  }

  // Check OAuth status
  if (method === 'GET' && pathname === '/api/oauth/google/status') {
    return handleOAuthStatus(request, env, tenant);
  }

  // Disconnect OAuth account
  if (method === 'POST' && pathname === '/api/oauth/google/disconnect') {
    return handleOAuthDisconnect(request, env, tenant);
  }

  // List user's verified GSC sites
  if (method === 'GET' && pathname === '/api/oauth/google/sites') {
    return handleGSCSites(request, env, tenant);
  }

  // Fetch GSC search analytics data for a site
  if (method === 'GET' && pathname === '/api/oauth/google/gsc-data') {
    return handleGSCData(request, env, tenant);
  }

  // ── API-key-based platform connection (no Google OAuth needed) ──
  if (method === 'POST' && pathname === '/api/oauth/apikey-connect') {
    return handleApiKeyConnect(request, env, tenant);
  }

  // ── Admin OAuth Endpoints (requires auth) ──────────────────────────

  if (!isAdmin) {
    return jsonError('Unauthorized — admin access required', 403, request);
  }

  if (method === 'GET' && pathname === '/admin/oauth/diagnostics') {
    return handleOAuthDiagnosticsEndpoint(request, env, tenant);
  }

  if (method === 'GET' && pathname === '/admin/oauth/config') {
    return handleOAuthDiagnosticsEndpoint(request, env, tenant);
  }

  if (method === 'GET' && pathname === '/admin/oauth/tokens') {
    return handleOAuthDiagnosticsEndpoint(request, env, tenant);
  }

  if (method === 'GET' && pathname === '/admin/oauth/audit') {
    return handleOAuthDiagnosticsEndpoint(request, env, tenant);
  }

  if (method === 'GET' && pathname === '/admin/oauth/errors') {
    return handleOAuthDiagnosticsEndpoint(request, env, tenant);
  }

  if (method === 'POST' && pathname === '/admin/oauth/refresh') {
    return handleOAuthDiagnosticsEndpoint(request, env, tenant);
  }

  if (method === 'POST' && pathname === '/admin/oauth/disconnect') {
    return handleOAuthDiagnosticsEndpoint(request, env, tenant);
  }

  return jsonError('OAuth route not found', 404, request);
}

// ─────────────────────────────────────────────────────────────────────
// Handler Functions
// ─────────────────────────────────────────────────────────────────────

/**
 * Initiate the OAuth authorization code flow.
 *
 * For browser navigations (Accept: text/html), returns an HTML page with
 * `<meta http-equiv="refresh">` auto-redirect to Google's consent screen,
 * instead of raw JSON. This was Bug #4 — clicking the reconnect link in the
 * browser showed a JSON blob instead of redirecting.
 *
 * @param {Request} request                - Incoming HTTP request
 * @param {Object} env                     - Worker env bindings
 * @param {import('../tenancy/tenant-context.mjs').TenantContext} tenant
 * @returns {Promise<Response>} JSON `{authUrl, state}` or HTML auto-redirect
 */
async function handleOAuthInitiate(request, env, tenant) {
  try {
    const url = new URL(request.url);
    const provider = url.searchParams.get('provider') || 'gsc';
    const returnUrl = url.searchParams.get('returnUrl') || '/';
    // Use the actual request origin so redirect_uri matches the domain the user is on
    const appUrl = url.origin;

    // Read attribution signals so they survive the Google OAuth round-trip
    const { readAttribution } = await import('../shared/attribution.mjs');
    const attr = readAttribution(request);

    const oauth = new OAuthIntegration(env, tenant);
    const result = await oauth.initiate({
      provider,
      returnUrl,
      appUrl,
      visitorId: attr.visitorId,
      outboundRef: attr.outboundRef,
    });

    // Log audit event
    try {
      const auditLogger = new OAuthAuditLogger(env, tenant.siteId);
      await auditLogger.log({
        action: 'initiate',
        provider,
        details: { returnUrl },
      });
    } catch (logError) {
      logger.warn('[OAuth] Audit logging failed:', logError.message);
    }

    logJourneyEvent(env, 'anonymous', JOURNEY_EVENTS.OAUTH_STARTED, { detail: provider }).catch(
      () => { }
    ); /* silent: telemetry */

    // If the request is a direct browser navigation (Accept: text/html),
    // return an HTML page that auto-redirects to Google instead of raw JSON.
    // This handles the case where a reconnect <a href> link is clicked directly.
    const acceptHeader = request.headers.get('Accept') || '';
    if (acceptHeader.includes('text/html') && !acceptHeader.includes('application/json')) {
      const safeUrl = result.authUrl.replace(/"/g, '&quot;').replace(/</g, '&lt;');
      const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><meta http-equiv="refresh" content="0;url=${safeUrl}"><title>Redirecting to Google…</title></head><body style="font-family:system-ui;background:#0c0f17;color:#e8ecf4;display:flex;align-items:center;justify-content:center;min-height:100vh;"><p>Redirecting to Google… <a href="${safeUrl}" style="color:#3b82f6;">Click here</a> if not redirected.</p></body></html>`;
      return new Response(html, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }

    return jsonSuccess(result);
  } catch (error) {
    logger.error('[OAuth] Initiation error:', error.message);
    return jsonError('OAuth initiation failed', 500, request);
  }
}

/**
 * Process the OAuth callback from Google after user consent.
 *
 * Key safety checks:
 * 1. If `result.userId` is null/"Connected" (email extraction failed),
 *    returns an explicit error instead of silently creating a broken session (Bug #5).
 * 2. Copies encrypted token bundle to user-scoped KV key
 *    (`user:{email}:oauth:{provider}:tokens`) for per-user isolation.
 * 3. Creates session cookie + optional remember-me cookie.
 *
 * @param {Request} request                - Incoming HTTP request (contains ?code=&state=)
 * @param {Object} env                     - Worker env bindings
 * @param {import('../tenancy/tenant-context.mjs').TenantContext} tenant
 * @param {import('hono').Context|null} [ctx=null] - Hono context
 * @returns {Promise<Response>} Success HTML/JSON with Set-Cookie, or error response
 */
async function handleOAuthCallback(request, env, tenant, ctx = null) {
  try {
    const url = new URL(request.url);
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    const error = url.searchParams.get('error');
    const errorDescription = url.searchParams.get('error_description');

    const oauth = new OAuthIntegration(env, tenant);
    // Use request origin so redirect_uri matches the one used in initiate
    const callbackAppUrl = url.origin;

    // Check if client prefers JSON (XMLHttpRequest or Accept header)
    const preferJson =
      request.headers.get('X-Requested-With') === 'XMLHttpRequest' ||
      request.headers.get('Accept')?.includes('application/json');

    if (error) {
      // User denied access or Google returned an error
      logJourneyEvent(env, 'anonymous', JOURNEY_EVENTS.OAUTH_FAILED, { detail: error }).catch(
        () => { }
      ); /* silent: telemetry */
      try {
        const auditLogger = new OAuthAuditLogger(env, tenant.siteId);
        await auditLogger.log({
          action: 'error',
          errorMessage: `${error}: ${errorDescription}`,
        });
      } catch (e) {
        logger.warn('[OAuth] Non-critical error:', e.message || e);
      }

      const errorResp = formatOAuthErrorResponse(
        { code: error, message: errorDescription || 'User denied access' },
        { format: preferJson ? 'json' : 'html', status: 400 }
      );

      if (preferJson) {
        return jsonSuccess(errorResp.json, 400);
      }
      return new Response(errorResp.html, {
        status: errorResp.status,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }

    if (!code || !state) {
      const errorResp = formatOAuthErrorResponse(
        { code: 'invalid_params', message: 'Missing code or state' },
        { format: preferJson ? 'json' : 'html', status: 400 }
      );

      if (preferJson) {
        return jsonSuccess(errorResp.json, 400);
      }
      return new Response(errorResp.html, {
        status: errorResp.status,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }

    // Process callback — pass appUrl so redirect_uri matches initiate
    const result = await oauth.handleCallback({ code, state, appUrl: callbackAppUrl });

    if (!result.success) {
      logJourneyEvent(env, 'anonymous', JOURNEY_EVENTS.OAUTH_FAILED, {
        detail: result.error || 'exchange_failed',
      }).catch(() => { }); /* silent: telemetry */
      try {
        const auditLogger = new OAuthAuditLogger(env, tenant.siteId);
        await auditLogger.log({
          action: 'error',
          errorMessage: result.error,
        });
      } catch (e) {
        logger.warn('[OAuth] Non-critical error:', e.message || e);
      }

      const errorResp = formatOAuthErrorResponse(
        { code: result.error, message: result.errorDescription },
        { format: preferJson ? 'json' : 'html', status: 400 }
      );

      if (preferJson) {
        return jsonSuccess(errorResp.json, 400);
      }
      return new Response(errorResp.html, {
        status: errorResp.status,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }

    // Log success
    try {
      const auditLogger = new OAuthAuditLogger(env, tenant.siteId);
      await auditLogger.log({
        action: 'exchange',
        provider: result.provider,
        userId: result.userId,
        statusCode: 200,
      });
    } catch (e) {
      logger.warn('[OAuth] Non-critical error:', e.message || e);
    }

    const response = formatOAuthSuccessResponse(result, { format: preferJson ? 'json' : 'html' });

    // ── Per-user session: copy tokens to user-scoped key & set session cookie ──
    let cookieHeader = null;
    let rememberCookieHeader = null;
    let shareAttributionClearCookie = null;
    const email = result.userId && result.userId !== 'Connected' ? result.userId : null;
    if (!email) {
      // Email extraction from ID token failed — this means the session and
      // user-scoped tokens cannot be created. Rather than silently showing
      // "success" and then failing at cockpit load, show a clear error.
      logger.error(
        `[OAuth] Email extraction failed. userId=${result.userId}, provider=${result.provider}`
      );
      logJourneyEvent(env, 'anonymous', JOURNEY_EVENTS.OAUTH_FAILED, {
        detail: 'email_extraction_failed',
      }).catch(() => { }); /* silent: telemetry */
      const errorResp = formatOAuthErrorResponse(
        {
          code: 'email_extraction_failed',
          message:
            'Could not retrieve your email from Google. Please try connecting again — ensure you grant email permission when prompted.',
        },
        { format: preferJson ? 'json' : 'html', status: 400 }
      );
      if (preferJson) {
        return jsonSuccess(errorResp.json, 400);
      }
      return new Response(errorResp.html, {
        status: errorResp.status,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }
    // email is guaranteed non-null beyond this point
    {
      try {
        // Write user-scoped tokens directly from in-memory bundle.
        // Previously this re-read from KV, which could return stale/revoked
        // tokens due to KV eventual consistency on disconnect→reconnect.
        const tokenBundle = result.tokenBundle;
        if (tokenBundle) {
          await env.KV_ANALYTICS.put(`user:${email}:oauth:${result.provider}:tokens`, tokenBundle, {
            expirationTtl: TTL.OAUTH_TOKEN,
          });
        } else {
          // Fallback: copy from site-scoped key (should not happen)
          const siteTokens = await env.KV_ANALYTICS.get(
            `${tenant.siteId}:oauth:${result.provider}:tokens`
          );
          if (siteTokens) {
            await env.KV_ANALYTICS.put(
              `user:${email}:oauth:${result.provider}:tokens`,
              siteTokens,
              { expirationTtl: TTL.OAUTH_TOKEN }
            );
          }
        }
        // Create session cookie + remember-me cookie
        const session = await createSession(env, email, request, {
          siteId: tenant?.siteId,
          authIdentity: tenant?.config?.authIdentity,
        });
        cookieHeader = session.cookieHeader;
        rememberCookieHeader = await createRememberCookie(env, email, request, {
          siteId: tenant?.siteId,
          authIdentity: tenant?.config?.authIdentity,
        });
        // Chain sequentially — both calls do KV read-modify-write on the same
        // `journey:{email}` key. Firing them simultaneously causes a race where
        // both read the same (empty) array and the last writer silently drops the
        // first event. Awaiting SESSION_CREATED before starting OAUTH_COMPLETED
        // ensures both events are recorded.
        logJourneyEvent(env, email, JOURNEY_EVENTS.SESSION_CREATED, {
          detail: result.provider || 'gsc',
        })
          .then(() =>
            logJourneyEvent(env, email, JOURNEY_EVENTS.OAUTH_COMPLETED, {
              detail: result.provider || 'gsc',
            })
          )
          .catch(() => { }); /* silent: telemetry chain */
        // Emit user.signup event to marketing worker (with share attribution if applicable)
        try {
          const { _emitMarketingEvent } = await import('./affiliate-handler.mjs');
          const { getShareAttribution, clearShareAttributionCookie, emitShareEvent } =
            await import('../sharing/share-events.mjs');

          // Check for share-attributed signup (__share_ref cookie set by CTA click)
          const shareToken = getShareAttribution(request);

          _emitMarketingEvent(env, 'user.signup', {
            userId: email,
            provider: result.provider || 'google',
            referrer: request.headers.get('Referer') || '',
            shareAttribution: shareToken || null,
          }).catch(() => { }); /* silent: marketing event bus */

          // If signup was attributed to a share link, emit share.converted
          if (shareToken) {
            emitShareEvent(env, 'share.converted', {
              shareToken,
              newUserId: email,
              provider: result.provider || 'google',
            }).catch(() => { }); /* silent: marketing event bus */
            // Clear the attribution cookie (one-time attribution)
            shareAttributionClearCookie = clearShareAttributionCookie();
          }
        } catch (_) {
          /* marketing/share emission is non-critical */
        }
      } catch (sessionErr) {
        logger.warn('[OAuth] Session creation failed:', sessionErr.message);
        logJourneyEvent(env, email, JOURNEY_EVENTS.OAUTH_FAILED, {
          error: sessionErr.message,
        }).catch(() => { }); /* silent: telemetry */
      }

      // ── Auto-activate free trial for first-time users ──────────────
      try {
        const existingSub = await getSubscription(env, email);
        if (!existingSub || (!existingSub.trialUsed && existingSub.plan !== 'base')) {
          await fulfillPurchase(env, email, {
            purchaseType: 'trial',
            durationDays: 14,
            gateway: 'auto',
            paymentId: `auto-trial-${Date.now()}`,
            amount: 0,
            currency: 'USD',
            method: 'auto',
            coupon: 'FREETRIAL',
          });
          logger.info(`[OAuth] ✓ Auto-trial activated for ${email}`);
        } else {
          logger.info(
            `[OAuth] Skipping auto-trial for ${email} (trialUsed=${existingSub.trialUsed}, plan=${existingSub.plan})`
          );
        }
      } catch (trialErr) {
        logger.warn('[OAuth] Auto-trial activation failed (non-fatal):', trialErr.message);
      }

      // ── Immediate data extraction: populate cockpit on first connect ──
      // Without this, user sees an empty cockpit for up to 24h until next cron.
      // Uses 'refresh-only' workflow (~30s) to extract GSC data + consolidate.
      // Also runs platform-paid AI enrichment + PageSpeed so the first cockpit
      // visit shows a fully populated dashboard, not empty sections.
      if (ctx && ctx.waitUntil) {
        const userKvPrefix = `user:${email}`;
        if (getDeployMode(env) !== 'saas') {
          const callbackSiteUrl = tenant.getSiteUrl();
          const callbackVariantKey = buildCockpitVariantKey(callbackSiteUrl, 90);

          const extractionLock = await acquireExtractionLock(
            env,
            userKvPrefix,
            callbackVariantKey,
            {
              source: 'oauth-callback-refresh-only',
              siteUrl: callbackSiteUrl,
              days: 90,
            }
          );
          if (extractionLock.acquired) {
            ctx.waitUntil(
              (async () => {
                try {
                  const { createAnalyticsOrchestrator } =
                    await import('../ai/analytics-orchestrator.mjs');
                  const orchestrator = createAnalyticsOrchestrator(env, tenant.config, tenant);
                  logger.info(
                    `[OAuth] Starting immediate data extraction for ${tenant.siteId} (${callbackSiteUrl})`
                  );
                  await orchestrator.executeWorkflow('refresh-only', { siteUrl: callbackSiteUrl });
                  logger.info(`[OAuth] ✓ Immediate data extraction complete for ${tenant.siteId}`);
                } catch (extractErr) {
                  logger.warn(
                    '[OAuth] Immediate extraction failed (non-fatal):',
                    extractErr.message
                  );
                } finally {
                  await releaseExtractionLock(
                    env,
                    userKvPrefix,
                    callbackVariantKey,
                    extractionLock.token
                  );
                }
              })()
            );
          } else {
            logger.info(`[OAuth] Skipping immediate extraction; lock already active for ${email}`);
          }
        } else {
          logger.info('[OAuth] Skipping host-tenant immediate extraction in saas mode');
        }

        // ── Platform-paid first-connect enrichment ────────────────────
        // Use company API keys to generate AI insights + PageSpeed data
        // so the cockpit is fully populated on the user's first visit.
        const firstConnectDoneKey = buildFirstConnectKey(
          userKvPrefix,
          COCKPIT_CACHE.FIRST_CONNECT_DONE_SUFFIX
        );
        const firstConnectTsKey = buildFirstConnectKey(
          userKvPrefix,
          COCKPIT_CACHE.FIRST_CONNECT_TS_SUFFIX
        );
        const firstConnectPendingKey = buildFirstConnectKey(
          userKvPrefix,
          COCKPIT_CACHE.FIRST_CONNECT_PENDING_SUFFIX
        );
        const firstConnectStatusKey = buildFirstConnectKey(
          userKvPrefix,
          COCKPIT_CACHE.FIRST_CONNECT_STATUS_SUFFIX
        );
        const firstConnectLockKey = buildFirstConnectKey(
          userKvPrefix,
          COCKPIT_CACHE.FIRST_CONNECT_LOCK_SUFFIX
        );
        let shouldRunFirstConnectEnrichment = false;
        try {
          const doneMarker = await env.KV_ANALYTICS.get(firstConnectDoneKey);
          shouldRunFirstConnectEnrichment = doneMarker !== '1';
        } catch (e) {
          logger.warn('[OAuth] Non-critical error:', e.message || e);
        }
        if (shouldRunFirstConnectEnrichment) {
          const firstConnectLock = await acquireKvLease(env.KV_ANALYTICS, firstConnectLockKey, {
            ttlSeconds: COCKPIT_CACHE.FIRST_CONNECT_LOCK_TTL_SECONDS,
            failOpen: true,
            metadata: { source: 'oauth-first-connect', user: email },
          });

          if (firstConnectLock.acquired) {
            ctx.waitUntil(
              (async () => {
                const status = {
                  attemptedAt: new Date().toISOString(),
                  updatedAt: null,
                  completed: false,
                  reason: null,
                  ai: { status: 'pending', reason: null },
                  pageSpeed: { status: 'pending', reason: null },
                };

                try {
                  let budgetAllowed = false;
                  let logPlatformApiUsage = null;
                  try {
                    const budgetModule = await import('../database/platform-api-tracker.mjs');
                    logPlatformApiUsage = budgetModule.logPlatformApiUsage;
                    if (env.DB) {
                      budgetAllowed = await budgetModule.isWithinPlatformBudget(env.DB, email);
                    }
                  } catch (budgetErr) {
                    status.reason = 'budget_check_failed';
                    logger.warn('[OAuth] Budget check failed (non-fatal):', budgetErr.message);
                  }

                  if (!env.DB || !budgetAllowed) {
                    status.reason = status.reason || 'budget_unavailable';
                    status.ai = { status: 'skipped', reason: status.reason };
                    status.pageSpeed = { status: 'skipped', reason: status.reason };
                  } else {
                    const consolidatedCacheKey = buildConsolidatedCacheKey(userKvPrefix);

                    // 1. Platform AI enrichment — generate initial insights headline
                    try {
                      const { createAiEngineClient } = await import('../ai/ai-engine-client.mjs');
                      const aiEngine = createAiEngineClient(env);
                      if (aiEngine?.enabled) {
                        // Poll KV for GSC data with exponential backoff instead of blind delay.
                        let cached = null;
                        const delays = RETRY_DEFAULTS.AI_POLLING_DELAYS;
                        for (const delay of delays) {
                          await new Promise((r) => setTimeout(r, delay));
                          cached = await env.KV_ANALYTICS.get(consolidatedCacheKey, 'json');
                          if (cached?.data) {
                            break;
                          }
                        }

                        if (cached?.data) {
                          const summary = cached.data.summary || cached.data.gscSummary || {};
                          const topQueries = (
                            cached.data.queries ||
                            cached.data.topQueries ||
                            []
                          ).slice(0, 15);
                          const prompt =
                            `Welcome analysis for a new user. Their site has ${summary.totalClicks || 0} clicks, ` +
                            `${summary.totalImpressions || 0} impressions, avg position ${(summary.avgPosition || 0).toFixed(1)} ` +
                            `over 90 days. Top keywords: ${topQueries.map((q) => q.query).join(', ')}. ` +
                            `Provide: 1) A warm, encouraging one-sentence headline. 2) Top 3 quick wins. 3) One thing they're doing well.`;
                          const aiResponse = await aiEngine.converse(prompt, {
                            role: 'seo-analyst',
                          });

                          if (aiResponse?.response) {
                            await env.KV_ANALYTICS.put(
                              `${userKvPrefix}:latest-ai-result`,
                              JSON.stringify({
                                timestamp: new Date().toISOString(),
                                response: aiResponse.response,
                                source: 'platform-welcome',
                                model: aiResponse.model || 'platform-ai',
                                summary: _extractHeadline(aiResponse.response),
                                recommendations: _extractRecommendations(aiResponse.response),
                              }),
                              { expirationTtl: TTL.AI_WELCOME_RESULT }
                            );

                            if (logPlatformApiUsage) {
                              await logPlatformApiUsage(
                                env.DB,
                                email,
                                'ai_welcome',
                                aiResponse.model || 'unknown',
                                {
                                  tokensUsed: aiResponse.tokensUsed || 500,
                                  costEstimateUsd: 0.005,
                                  context: 'first_connect',
                                }
                              );
                            }

                            status.ai = { status: 'completed', reason: null };
                            logger.info(
                              `[OAuth] ✓ Platform AI welcome enrichment complete for ${email}`
                            );
                          } else {
                            status.ai = { status: 'failed', reason: 'empty_ai_response' };
                          }
                        } else {
                          status.ai = { status: 'failed', reason: 'consolidated_missing' };
                        }
                      } else {
                        status.ai = { status: 'skipped', reason: 'ai_engine_disabled' };
                      }
                    } catch (aiErr) {
                      status.ai = { status: 'failed', reason: aiErr.message || 'ai_error' };
                      logger.warn(
                        '[OAuth] Platform AI enrichment failed (non-fatal):',
                        aiErr.message
                      );
                    }

                    // 2. Platform PageSpeed test — use company PAGESPEED_API_KEY
                    try {
                      if (env.PAGESPEED_API_KEY) {
                        const siteUrl = tenant.getSiteUrl();
                        const domain = siteUrl
                          .replace(/^(sc-domain:|https?:\/\/)/, '')
                          .replace(/\/$/, '');
                        const testUrl = `https://${domain}`;
                        const psiUrl = `${PAGESPEED_API.BASE_URL}?url=${encodeURIComponent(testUrl)}&strategy=mobile&key=${env.PAGESPEED_API_KEY}`;
                        const psiResp = await fetch(psiUrl);

                        if (!psiResp.ok) {
                          status.pageSpeed = {
                            status: 'failed',
                            reason: `pagespeed_http_${psiResp.status}`,
                          };
                        } else {
                          const psiData = await psiResp.json();
                          const lhr = psiData.lighthouseResult || {};
                          const cats = lhr.categories || {};
                          const pageSpeedResult = {
                            timestamp: new Date().toISOString(),
                            url: testUrl,
                            strategy: 'mobile',
                            scores: {
                              performance: Math.round((cats.performance?.score || 0) * 100),
                              accessibility: Math.round((cats.accessibility?.score || 0) * 100),
                              bestPractices: Math.round((cats['best-practices']?.score || 0) * 100),
                              seo: Math.round((cats.seo?.score || 0) * 100),
                            },
                            cwv: {
                              lcp: lhr.audits?.['largest-contentful-paint']?.numericValue,
                              fid: lhr.audits?.['max-potential-fid']?.numericValue,
                              cls: lhr.audits?.['cumulative-layout-shift']?.numericValue,
                              ttfb: lhr.audits?.['server-response-time']?.numericValue,
                            },
                            source: 'platform-first-connect',
                          };

                          await env.KV_ANALYTICS.put(
                            `${userKvPrefix}:latest-pagespeed`,
                            JSON.stringify(pageSpeedResult),
                            { expirationTtl: TTL.PAGESPEED_RESULT }
                          );

                          if (logPlatformApiUsage) {
                            await logPlatformApiUsage(env.DB, email, 'pagespeed', 'pagespeed', {
                              tokensUsed: 0,
                              costEstimateUsd: 0,
                              context: 'first_connect',
                            });
                          }

                          status.pageSpeed = { status: 'completed', reason: null };
                          logger.info(
                            `[OAuth] ✓ Platform PageSpeed test complete for ${email}: perf=${pageSpeedResult.scores.performance}`
                          );
                        }
                      } else {
                        status.pageSpeed = { status: 'skipped', reason: 'pagespeed_key_missing' };
                      }
                    } catch (psiErr) {
                      status.pageSpeed = {
                        status: 'failed',
                        reason: psiErr.message || 'pagespeed_error',
                      };
                      logger.warn(
                        '[OAuth] Platform PageSpeed test failed (non-fatal):',
                        psiErr.message
                      );
                    }
                  }
                } catch (enrichErr) {
                  status.reason = status.reason || 'unexpected_error';
                  logger.warn(
                    '[OAuth] First-connect enrichment failed (non-fatal):',
                    enrichErr.message
                  );
                } finally {
                  const aiDone = status.ai.status === 'completed' || status.ai.status === 'skipped';
                  const pageSpeedDone =
                    status.pageSpeed.status === 'completed' ||
                    status.pageSpeed.status === 'skipped';
                  status.completed = aiDone && pageSpeedDone && !status.reason;
                  status.updatedAt = new Date().toISOString();

                  if (status.completed) {
                    const markerTimestamp = new Date().toISOString();
                    await env.KV_ANALYTICS.put(firstConnectDoneKey, '1', {
                      expirationTtl: TTL.OAUTH_TOKEN,
                    });
                    await env.KV_ANALYTICS.put(firstConnectTsKey, markerTimestamp, {
                      expirationTtl: TTL.OAUTH_TOKEN,
                    });
                    try {
                      await env.KV_ANALYTICS.delete(firstConnectPendingKey);
                    } catch {
                      /* non-critical cleanup */
                    }
                  } else {
                    await env.KV_ANALYTICS.put(firstConnectPendingKey, '1', {
                      expirationTtl: TTL.OAUTH_TOKEN,
                    });
                  }

                  await env.KV_ANALYTICS.put(firstConnectStatusKey, JSON.stringify(status), {
                    expirationTtl: TTL.OAUTH_TOKEN,
                  });

                  await releaseKvLease(
                    env.KV_ANALYTICS,
                    firstConnectLockKey,
                    firstConnectLock.token
                  );
                }
              })()
            );
          } else {
            logger.info(`[OAuth] First-connect enrichment already in-flight for ${email}`);
          }
        }
      }
    }

    if (preferJson) {
      const jsonResp = jsonSuccess(response.json);
      if (cookieHeader) {
        jsonResp.headers.append('Set-Cookie', cookieHeader);
      }
      if (rememberCookieHeader) {
        jsonResp.headers.append('Set-Cookie', rememberCookieHeader);
      }
      if (shareAttributionClearCookie) {
        jsonResp.headers.append('Set-Cookie', shareAttributionClearCookie);
      }
      return jsonResp;
    }

    const htmlResp = new Response(response.html, {
      status: response.status,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
    if (cookieHeader) {
      htmlResp.headers.append('Set-Cookie', cookieHeader);
    }
    if (rememberCookieHeader) {
      htmlResp.headers.append('Set-Cookie', rememberCookieHeader);
    }
    if (shareAttributionClearCookie) {
      htmlResp.headers.append('Set-Cookie', shareAttributionClearCookie);
    }
    return htmlResp;
  } catch (error) {
    logger.error('[OAuth] Callback error:', error.message);

    try {
      const auditLogger = new OAuthAuditLogger(env, tenant.siteId);
      await auditLogger.log({
        action: 'error',
        errorMessage: error.message,
      });
    } catch (e) {
      logger.warn('[OAuth] Non-critical error:', e.message || e);
    }

    const preferJson =
      request.headers.get('X-Requested-With') === 'XMLHttpRequest' ||
      request.headers.get('Accept')?.includes('application/json');

    if (preferJson) {
      return jsonError(error.message, 400, request);
    }

    const errorResp = formatOAuthErrorResponse(
      { code: 'callback_error', message: error.message },
      { format: 'html', status: 400 }
    );
    return new Response(errorResp.html, {
      status: errorResp.status,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  }
}

/**
 * Handler: Get OAuth status
 */
async function handleOAuthStatus(request, env, tenant) {
  try {
    const url = new URL(request.url);
    const provider = url.searchParams.get('provider') || 'gsc';

    // Check for per-user session first — use user-scoped tokens if available
    const sessionUser = await getSessionUser(request, env);
    const effectiveTenant =
      sessionUser && tenant?.withSiteId ? tenant.withSiteId(userSiteId(sessionUser.email)) : tenant;

    const oauth = new OAuthIntegration(env, effectiveTenant);
    const status = await oauth.getStatus(provider);

    return jsonSuccess(status);
  } catch (error) {
    logger.error('[OAuth] Status error:', error.message);
    return jsonSuccess({ connected: false, error: error.message }, 500);
  }
}

/**
 * Handler: Disconnect OAuth account
 */
async function handleOAuthDisconnect(request, env, tenant) {
  try {
    let body = {};
    try {
      const raw = await request.json();
      const parsed = OAuthProviderBody.safeParse(raw);
      body = parsed.success ? parsed.data : {};
    } catch (e) {
      logger.warn('[OAuth] Non-critical error:', e.message || e);
    }

    const provider = body.provider || 'gsc';

    // Check for per-user session — disconnect user-scoped tokens too
    const sessionUser = await getSessionUser(request, env);
    let clearCookieHeader = null;

    if (sessionUser) {
      // Disconnect user-scoped tokens
      const userTenant = tenant?.withSiteId
        ? tenant.withSiteId(userSiteId(sessionUser.email))
        : tenant;
      const userOauth = new OAuthIntegration(env, userTenant);
      try {
        await userOauth.disconnect(provider);
      } catch (e) {
        logger.warn('[OAuth] Non-critical error:', e.message || e);
      }

      // Destroy session
      try {
        clearCookieHeader = await destroySession(request, env);
      } catch (e) {
        logger.warn('[OAuth] Non-critical error:', e.message || e);
      }
    }

    // Also disconnect site-scoped tokens (backwards compat / admin)
    const oauth = new OAuthIntegration(env, tenant);
    const result = await oauth.disconnect(provider);

    // Log audit event
    try {
      const auditLogger = new OAuthAuditLogger(env, tenant.siteId);
      await auditLogger.log({
        action: 'revoke',
        provider,
        statusCode: 200,
      });
    } catch (e) {
      logger.warn('[OAuth] Non-critical error:', e.message || e);
    }

    logJourneyEvent(env, sessionUser?.email || 'anonymous', JOURNEY_EVENTS.DISCONNECT, {
      detail: provider,
    }).catch(() => { }); /* silent: telemetry */

    const resp = jsonSuccess({ success: true, ...result });
    // Clear both session AND remember cookie on full disconnect
    if (clearCookieHeader) {
      resp.headers.append('Set-Cookie', clearCookieHeader);
    }
    resp.headers.append('Set-Cookie', clearRememberCookie());
    return resp;
  } catch (error) {
    logger.error('[OAuth] Disconnect error:', error.message);
    return jsonError(error.message, 500, request);
  }
}

/**
 * Handler: List user's verified Google Search Console sites
 */
async function handleGSCSites(request, env, tenant) {
  try {
    // Use user-scoped tokens if session exists
    const sessionUser = await getSessionUser(request, env);
    const effectiveTenant =
      sessionUser && tenant?.withSiteId ? tenant.withSiteId(userSiteId(sessionUser.email)) : tenant;

    const oauth = new OAuthIntegration(env, effectiveTenant);
    const accessToken = await oauth.getAccessToken('gsc');

    if (!accessToken) {
      return jsonError('Not authenticated — connect your Google account first', 401, request);
    }

    // Call GSC Sites API to list verified sites
    const response = await fetch(GSC_API.BASE_URL, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!response.ok) {
      const errorText = await response.text();
      logger.error('[OAuth] GSC Sites API error:', response.status, errorText);
      return jsonError(`Failed to fetch sites: ${response.status}`, response.status, request);
    }

    const data = await response.json();
    const sites = (data.siteEntry || []).map((entry) => ({
      siteUrl: entry.siteUrl,
      permissionLevel: entry.permissionLevel,
    }));

    return jsonSuccess({ sites });
  } catch (error) {
    logger.error('[OAuth] GSC Sites error:', error.message);
    if (error.message?.includes('No tokens found') || error.message?.includes('decrypt')) {
      return jsonError('Not authenticated — connect your Google account first', 401, request);
    }
    return jsonError(error.message, 500, request);
  }
}

/**
 * Handler: Fetch GSC search analytics data for a specific site
 * Query params: siteUrl (required), days (default: 28)
 */
async function handleGSCData(request, env, tenant) {
  try {
    const url = new URL(request.url);
    const siteUrl = url.searchParams.get('siteUrl');
    const days = parseInt(url.searchParams.get('days') || '28', 10);

    if (!siteUrl) {
      return jsonError('Missing required parameter: siteUrl', 400, request);
    }

    // Use user-scoped tokens if session exists
    const sessionUser = await getSessionUser(request, env);
    const effectiveTenant =
      sessionUser && tenant?.withSiteId ? tenant.withSiteId(userSiteId(sessionUser.email)) : tenant;

    const oauth = new OAuthIntegration(env, effectiveTenant);
    const accessToken = await oauth.getAccessToken('gsc');

    if (!accessToken) {
      return jsonError('Not authenticated — connect your Google account first', 401, request);
    }

    const { fetchGSCData } = await import('../extractors/gsc-fetcher.mjs');
    const consolidated = await fetchGSCData(siteUrl, accessToken, days, env);

    const gsc = consolidated?.gsc || {};
    const summary = consolidated?.summary || consolidated?.gscSummary || {};

    const queries = (gsc.queries || []).map((row) => ({
      query: row.query,
      clicks: row.clicks || 0,
      impressions: row.impressions || 0,
      ctr: Math.round((row.ctr || 0) * 10000) / 100,
      position: Math.round((row.position || 0) * 10) / 10,
    }));

    const pages = (gsc.pages || []).map((row) => ({
      page: row.page,
      clicks: row.clicks || 0,
      impressions: row.impressions || 0,
      ctr: Math.round((row.ctr || 0) * 10000) / 100,
      position: Math.round((row.position || 0) * 10) / 10,
    }));

    const daily = (gsc.dailyTotals || [])
      .map((row) => ({
        date: row.date,
        clicks: row.clicks || 0,
        impressions: row.impressions || 0,
        ctr: Math.round((row.ctr || 0) * 10000) / 100,
        position: Math.round((row.position || 0) * 10) / 10,
      }))
      .sort((a, b) => a.date.localeCompare(b.date));

    const byDevice = new Map();
    for (const row of gsc.queryDeviceMap || []) {
      const device = row.device || 'unknown';
      const prev = byDevice.get(device) || {
        device,
        clicks: 0,
        impressions: 0,
        posWeighted: 0,
      };
      prev.clicks += row.clicks || 0;
      prev.impressions += row.impressions || 0;
      prev.posWeighted += (row.position || 0) * (row.impressions || 0);
      byDevice.set(device, prev);
    }

    const devices = [...byDevice.values()].map((row) => ({
      device: row.device,
      clicks: row.clicks,
      impressions: row.impressions,
      ctr: row.impressions > 0 ? Math.round((row.clicks / row.impressions) * 10000) / 100 : 0,
      position: row.impressions > 0 ? Math.round((row.posWeighted / row.impressions) * 10) / 10 : 0,
    }));

    const totalClicks = summary.totalClicks || daily.reduce((sum, row) => sum + row.clicks, 0);
    const totalImpressions =
      summary.totalImpressions || daily.reduce((sum, row) => sum + row.impressions, 0);
    const period = gsc.period || {
      startDate: null,
      endDate: null,
    };

    return jsonSuccess({
      siteUrl,
      period: {
        startDate: period.startDate,
        endDate: period.endDate,
        days,
      },
      totals: {
        clicks: totalClicks,
        impressions: totalImpressions,
        ctr: totalImpressions > 0 ? Math.round((totalClicks / totalImpressions) * 10000) / 100 : 0,
        position: Math.round((summary.avgPosition || 0) * 10) / 10,
      },
      queries,
      pages,
      daily,
      devices,
      fetchedAt: new Date().toISOString(),
      meta: gsc._meta || null,
    });
  } catch (error) {
    logger.error('[OAuth] GSC Data error:', error.message);
    if (error.message?.includes('No tokens found') || error.message?.includes('decrypt')) {
      return jsonError('Not authenticated — connect your Google account first', 401, request);
    }
    return jsonError(error.message, 500, request);
  }
}

/**
 * Handler: API-key-based platform connection (Cloudflare, Bing, etc.)
 * Creates a session and stores platform credentials without requiring Google OAuth.
 *
 * POST /api/oauth/apikey-connect
 * Body: { platform: 'cloudflare'|'bing'|..., credentials: { ... }, email?: string }
 */
async function handleApiKeyConnect(request, env, tenant) {
  try {
    // ── CSRF protection: reject cross-origin requests ────────────────
    const origin = request.headers.get('Origin') || '';
    const appUrl = env.APP_URL || '';
    if (origin && appUrl && !origin.startsWith(appUrl.replace(/\/$/, ''))) {
      return jsonError('Cross-origin request rejected', 403, request);
    }
    // Also accept X-Requested-With header as CSRF mitigation
    const xrw = request.headers.get('X-Requested-With');
    if (!origin && !xrw) {
      return jsonError('Missing origin or X-Requested-With header', 403, request);
    }

    // ── Rate limiting: 10 attempts per 60 seconds per IP ────────────
    const clientIp =
      request.headers.get('CF-Connecting-IP') ||
      request.headers.get('X-Forwarded-For') ||
      'unknown';
    const rateCheck = await checkRateLimit(env, `apikey-connect:${clientIp}`, 10, 60);
    if (!rateCheck.allowed) {
      return apiRateLimited(rateCheck.retryAfter || 60, request, {
        message: 'Too many connection attempts. Try again later.',
      });
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonError('Invalid JSON body', 400, request);
    }
    const { platform, credentials, email } = body;

    if (!platform || !credentials || typeof credentials !== 'object') {
      return jsonError('Missing platform or credentials', 400, request);
    }

    // Validate platform-specific credentials
    const requiredFields = {
      cloudflare: ['cloudflareToken', 'cloudflareZoneId'],
      bing: ['bingApiKey'],
      vercel: ['vercelToken', 'vercelProjectId'],
      netlify: ['netlifyToken', 'netlifySiteId'],
    };

    const required = requiredFields[platform];
    if (!required) {
      return jsonError(`Unsupported platform: ${platform}`, 400, request);
    }

    for (const field of required) {
      if (
        !credentials[field] ||
        typeof credentials[field] !== 'string' ||
        !credentials[field].trim()
      ) {
        return jsonError(`Missing required field: ${field}`, 400, request);
      }
    }

    // Validate credentials by attempting a lightweight API call
    try {
      const { createPlatformRegistry } = await import('../platforms/registry.mjs');
      const registry = createPlatformRegistry();
      const adapter = await registry.getAdapter(platform);
      if (adapter?.validate) {
        const validation = await adapter.validate(credentials);
        if (validation && !validation.valid) {
          return jsonError(
            'Credential validation failed. Please verify your API key and try again.',
            422,
            request
          );
        }
      }
    } catch (validationErr) {
      return jsonError(
        'Credential validation failed. Please verify your API key and try again.',
        422,
        request
      );
    }

    // Check if user already has a session
    const { getSessionUser, createSession, userSiteId } = await import('../workers/session.mjs');
    let sessionUser = await getSessionUser(request, env);
    let cookieHeader = null;

    if (!sessionUser) {
      // For API-key-only users, we need an email to create a session.
      // Generate a placeholder email from the platform credentials if none provided.
      const userEmail = email || `${platform}-user-${crypto.randomUUID().slice(0, 8)}@apikey.local`;
      const session = await createSession(env, userEmail, request, {
        siteId: tenant?.siteId,
        authIdentity: tenant?.config?.authIdentity,
      });
      cookieHeader = session.cookieHeader;
      sessionUser = { email: userEmail, sessionId: session.sessionId };
    }

    // Store credentials in user settings
    const settingsKey = `user-settings:${tenant.siteId}:${sessionUser.email}`;
    let userSettings = {};
    try {
      const raw = await env.KV_ANALYTICS.get(settingsKey, 'json');
      if (raw) {
        userSettings = raw;
      }
    } catch {
      /* fresh settings */
    }

    // Merge new credentials
    Object.assign(userSettings, credentials);
    userSettings.connectedAt = userSettings.connectedAt || new Date().toISOString();
    userSettings[`${platform}ConnectedAt`] = new Date().toISOString();

    await env.KV_ANALYTICS.put(settingsKey, JSON.stringify(userSettings), {
      expirationTtl: TTL.OAUTH_TOKEN, // 1 year
    });

    // Log audit event
    try {
      const auditLogger = new OAuthAuditLogger(env, tenant.siteId);
      await auditLogger.log({
        action: 'apikey-connect',
        provider: platform,
        userId: sessionUser.email,
        details: { fields: Object.keys(credentials) },
      });
    } catch {
      /* non-critical */
    }

    const responseHeaders = { 'Content-Type': 'application/json' };
    if (cookieHeader) {
      responseHeaders['Set-Cookie'] = cookieHeader;
    }

    return new Response(
      JSON.stringify({
        success: true,
        email: sessionUser.email,
        platform,
        redirectUrl: '/my',
      }),
      { status: 200, headers: responseHeaders }
    );
  } catch (error) {
    logger.error('[OAuth] API-key connect error:', error.message);
    // Never expose internal error details to the client
    return jsonError(
      'Connection failed. Please check your credentials and try again.',
      500,
      request
    );
  }
}

/**
 * Handler: Admin diagnostics endpoint
 */
async function handleOAuthDiagnosticsEndpoint(request, env, tenant) {
  try {
    const diagnostics = new OAuthDiagnostics(env, tenant.siteId);
    const pathname = new URL(request.url).pathname;

    if (pathname === '/admin/oauth/diagnostics') {
      const report = await diagnostics.runFullDiagnostics();
      return jsonSuccess(report);
    }

    if (pathname === '/admin/oauth/config') {
      const config = await diagnostics.getConfiguration();
      return jsonSuccess(config);
    }

    if (pathname === '/admin/oauth/tokens') {
      const stats = await diagnostics.getTokenStats();
      return jsonSuccess(stats);
    }

    if (pathname === '/admin/oauth/audit') {
      const audit = await diagnostics.getAuditSummary();
      return jsonSuccess(audit);
    }

    if (pathname === '/admin/oauth/errors') {
      const errors = await diagnostics.getRecentErrors();
      return jsonSuccess(errors);
    }

    if (request.method === 'POST') {
      if (pathname === '/admin/oauth/refresh') {
        let body = {};
        try {
          const raw = await request.json();
          const parsed = OAuthProviderBody.safeParse(raw);
          body = parsed.success ? parsed.data : {};
        } catch (e) {
          logger.warn('[OAuth] Non-critical error:', e.message || e);
        }
        const provider = body.provider || 'gsc';
        const result = await diagnostics.forceTokenRefresh(provider);
        return jsonSuccess(result);
      }

      if (pathname === '/admin/oauth/disconnect') {
        let body = {};
        try {
          const raw = await request.json();
          const parsed = AdminDisconnectBody.safeParse(raw);
          body = parsed.success ? parsed.data : {};
        } catch (e) {
          logger.warn('[OAuth] Non-critical error:', e.message || e);
        }
        const provider = body.provider || 'gsc';
        const reason = body.reason || 'admin-disconnect';
        const result = await diagnostics.adminDisconnect(provider, reason);
        return jsonSuccess(result);
      }
    }

    return jsonError('Admin OAuth route not found', 404, request);
  } catch (error) {
    logger.error('[OAuth Admin] Error:', error.message);
    return jsonError(error.message, 500, request);
  }
}

// ─────────────────────────────────────────────────────────────────────
// Response Helpers
// ─────────────────────────────────────────────────────────────────────

function jsonSuccess(data, status = 200) {
  return _sharedJsonResponse(data, { status });
}

function jsonError(message, status = 500, _request) {
  return _sharedJsonResponse({ error: message }, { status });
}
