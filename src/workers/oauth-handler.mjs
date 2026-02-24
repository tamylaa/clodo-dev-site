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

import { OAuthIntegration, formatOAuthSuccessResponse, formatOAuthErrorResponse } from '../oauth/oauth-integration.mjs';
import { OAuthAuditLogger } from '../oauth/audit-logger.mjs';
import { OAuthDiagnostics } from '../oauth/admin-diagnostics.mjs';
import { createSession, destroySession, getSessionUser, userSiteId, createRememberCookie, clearRememberCookie } from './session.mjs';
import { fulfillPurchase, getSubscription } from './payment-handler.mjs';
import { sendWelcomeEmail } from '../notifications/user-comms.mjs';
import { logJourneyEvent, JOURNEY_EVENTS } from './journey-tracker.mjs';
import { z } from 'zod';

// ── Helpers: extract structured recs from AI text (mirrors admin-enrichment) ─
function _extractRecommendations(text) {
  if (!text) return [];
  const recs = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (/^[\d]+[.)]\s|^[-*•]\s/.test(trimmed)) {
      const cleaned = trimmed.replace(/^[\d]+[.)]\s*|^[-*•]\s*/, '').trim();
      const title = cleaned.replace(/^\*\*(.+?)\*\*\s*[-–—:]?\s*/, '$1 — ').replace(/\s*[-–—]\s*$/, '').trim();
      if (cleaned.length > 10 && cleaned.length < 500) {
        recs.push({
          id: `ai-rec-${recs.length + 1}`,
          title: title.length > 120 ? title.slice(0, 117) + '…' : title,
          explanation: cleaned,
          priority: recs.length < 1 ? 'critical' : recs.length < 3 ? 'high' : 'medium',
          complexity: 'medium',
          timeToImplement: '30-60 min',
        });
      }
    }
  }
  return recs.slice(0, 10);
}

function _extractHeadline(text) {
  if (!text) return null;
  const first = text.split('\n').filter(l => l.trim())[0];
  return first?.replace(/^[#*\-\s]+/, '').replace(/\*+$/, '').trim().slice(0, 200) || null;
}

// ── Request body schemas for OAuth endpoints ───────────────────────────────
const OAuthProviderBody = z.object({
  provider: z.enum(['gsc', 'google', 'bing']).default('gsc'),
}).passthrough();

const AdminDisconnectBody = z.object({
  provider: z.enum(['gsc', 'google', 'bing']).default('gsc'),
  reason: z.string().max(200).default('admin-disconnect'),
}).passthrough();

/**
 * Main OAuth request handler
 * Routes: /api/oauth/*, /admin/oauth/*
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
 * Handler: Initiate OAuth flow
 */
async function handleOAuthInitiate(request, env, tenant) {
  try {
    const url = new URL(request.url);
    const provider = url.searchParams.get('provider') || 'gsc';
    const returnUrl = url.searchParams.get('returnUrl') || '/';
    // Use the actual request origin so redirect_uri matches the domain the user is on
    const appUrl = url.origin;

    const oauth = new OAuthIntegration(env, tenant);
    const result = await oauth.initiate({ provider, returnUrl, appUrl });

    // Log audit event
    try {
      const auditLogger = new OAuthAuditLogger(env, tenant.siteId);
      await auditLogger.log({
        action: 'initiate',
        provider,
        details: { returnUrl }
      });
    } catch (logError) {
      console.warn('[OAuth] Audit logging failed:', logError.message);
    }

    return jsonSuccess(result);
  } catch (error) {
    console.error('[OAuth] Initiation error:', error.message);
    return jsonError(error.message, 500, request);
  }
}

/**
 * Handler: Process OAuth callback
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
      // User denied access
      try {
        const auditLogger = new OAuthAuditLogger(env, tenant.siteId);
        await auditLogger.log({
          action: 'error',
          errorMessage: `${error}: ${errorDescription}`
        });
      } catch {}

      const errorResp = formatOAuthErrorResponse(
        { code: error, message: errorDescription || 'User denied access' },
        { format: preferJson ? 'json' : 'html', status: 400 }
      );

      if (preferJson) {
        return jsonSuccess(errorResp.json, 400);
      }
      return new Response(errorResp.html, {
        status: errorResp.status,
        headers: { 'Content-Type': 'text/html; charset=utf-8' }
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
        headers: { 'Content-Type': 'text/html; charset=utf-8' }
      });
    }

    // Process callback — pass appUrl so redirect_uri matches initiate
    const result = await oauth.handleCallback({ code, state, appUrl: callbackAppUrl });

    if (!result.success) {
      try {
        const auditLogger = new OAuthAuditLogger(env, tenant.siteId);
        await auditLogger.log({
          action: 'error',
          errorMessage: result.error
        });
      } catch {}

      const errorResp = formatOAuthErrorResponse(
        { code: result.error, message: result.errorDescription },
        { format: preferJson ? 'json' : 'html', status: 400 }
      );

      if (preferJson) {
        return jsonSuccess(errorResp.json, 400);
      }
      return new Response(errorResp.html, {
        status: errorResp.status,
        headers: { 'Content-Type': 'text/html; charset=utf-8' }
      });
    }

    // Log success
    try {
      const auditLogger = new OAuthAuditLogger(env, tenant.siteId);
      await auditLogger.log({
        action: 'exchange',
        provider: result.provider,
        userId: result.userId,
        statusCode: 200
      });
    } catch {}

    const response = formatOAuthSuccessResponse(result, { format: preferJson ? 'json' : 'html' });

    // ── Per-user session: copy tokens to user-scoped key & set session cookie ──
    let cookieHeader = null;
    let rememberCookieHeader = null;
    const email = result.userId && result.userId !== 'Connected' ? result.userId : null;
    if (email) {
      try {
        // Write user-scoped tokens directly from in-memory bundle.
        // Previously this re-read from KV, which could return stale/revoked
        // tokens due to KV eventual consistency on disconnect→reconnect.
        const tokenBundle = result.tokenBundle;
        if (tokenBundle) {
          await env.KV_ANALYTICS.put(
            `user:${email}:oauth:${result.provider}:tokens`,
            tokenBundle,
            { expirationTtl: 365 * 24 * 60 * 60 }
          );
        } else {
          // Fallback: copy from site-scoped key (should not happen)
          const siteTokens = await env.KV_ANALYTICS.get(`${tenant.siteId}:oauth:${result.provider}:tokens`);
          if (siteTokens) {
            await env.KV_ANALYTICS.put(
              `user:${email}:oauth:${result.provider}:tokens`,
              siteTokens,
              { expirationTtl: 365 * 24 * 60 * 60 }
            );
          }
        }
        // Create session cookie + remember-me cookie
        const session = await createSession(env, email, request);
        cookieHeader = session.cookieHeader;
        rememberCookieHeader = createRememberCookie(email, request);
        logJourneyEvent(env, email, JOURNEY_EVENTS.OAUTH_COMPLETED, { detail: result.provider || 'gsc' }).catch(() => {});
      } catch (sessionErr) {
        console.warn('[OAuth] Session creation failed:', sessionErr.message);
        logJourneyEvent(env, email, JOURNEY_EVENTS.OAUTH_FAILED, { error: sessionErr.message }).catch(() => {});
      }

      // ── Capture as prospect for email outreach ──────────────────────
      try {
        const prospectKey = `prospect:${email}`;
        const existing = await env.KV_ANALYTICS.get(prospectKey, 'json');
        const prospect = {
          email,
          provider: result.provider || 'gsc',
          firstConnectedAt: existing?.firstConnectedAt || new Date().toISOString(),
          lastConnectedAt: new Date().toISOString(),
          connectionCount: (existing?.connectionCount || 0) + 1,
          source: 'oauth-gsc'
        };
        await env.KV_ANALYTICS.put(prospectKey, JSON.stringify(prospect), {
          expirationTtl: 365 * 24 * 60 * 60
        });
        // Append to prospect list for batch operations
        let prospectList = [];
        try {
          const raw = await env.KV_ANALYTICS.get('prospects:all', 'json');
          if (Array.isArray(raw)) prospectList = raw;
        } catch {}
        if (!prospectList.includes(email)) {
          prospectList.push(email);
          await env.KV_ANALYTICS.put('prospects:all', JSON.stringify(prospectList), {
            expirationTtl: 365 * 24 * 60 * 60
          });
        }
        console.log(`[OAuth] \u2713 Prospect captured: ${email} (connection #${prospect.connectionCount})`);
      } catch (prospectErr) {
        console.warn('[OAuth] Prospect capture failed (non-fatal):', prospectErr.message);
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
          console.log(`[OAuth] ✓ Auto-trial activated for ${email}`);
        } else {
          console.log(`[OAuth] Skipping auto-trial for ${email} (trialUsed=${existingSub.trialUsed}, plan=${existingSub.plan})`);
        }
      } catch (trialErr) {
        console.warn('[OAuth] Auto-trial activation failed (non-fatal):', trialErr.message);
      }

      // ── Send welcome email (first connection only) ─────────────────
      try {
        const prospect = await env.KV_ANALYTICS.get(`prospect:${email}`, 'json');
        if (prospect && prospect.connectionCount <= 1) {
          // Fire-and-forget: don't block the OAuth response
          sendWelcomeEmail(env, email, { credits: 20, trialActivated: true })
            .catch(err => console.warn('[OAuth] Welcome email failed (non-fatal):', err.message));
        }
      } catch (emailErr) {
        console.warn('[OAuth] Welcome email check failed (non-fatal):', emailErr.message);
      }

      // ── Immediate data extraction: populate cockpit on first connect ──
      // Without this, user sees an empty cockpit for up to 24h until next cron.
      // Uses 'refresh-only' workflow (~30s) to extract GSC data + consolidate.
      // Also runs platform-paid AI enrichment + PageSpeed so the first cockpit
      // visit shows a fully populated dashboard, not empty sections.
      if (ctx && ctx.waitUntil) {
        ctx.waitUntil((async () => {
          try {
            const { createAnalyticsOrchestrator } = await import('../ai/analytics-orchestrator.mjs');
            const orchestrator = createAnalyticsOrchestrator(env, tenant.config, tenant);
            const siteUrl = tenant.getSiteUrl();
            console.log(`[OAuth] Starting immediate data extraction for ${tenant.siteId} (${siteUrl})`);
            await orchestrator.executeWorkflow('refresh-only', { siteUrl });
            console.log(`[OAuth] ✓ Immediate data extraction complete for ${tenant.siteId}`);
          } catch (extractErr) {
            console.warn('[OAuth] Immediate extraction failed (non-fatal):', extractErr.message);
          }
        })());

        // ── Platform-paid first-connect enrichment ────────────────────
        // Use company API keys to generate AI insights + PageSpeed data
        // so the cockpit is fully populated on the user's first visit.
        let isFirstConnect = false;
        try {
          const prospectData = await env.KV_ANALYTICS.get(`prospect:${email}`, 'json');
          isFirstConnect = prospectData?.connectionCount <= 1;
        } catch (prospectReadErr) {
          console.warn('[OAuth] Prospect read for enrichment failed (non-fatal):', prospectReadErr.message);
        }
        if (isFirstConnect) {
          ctx.waitUntil((async () => {
            try {
              const { logPlatformApiUsage, isWithinPlatformBudget } = await import('../database/platform-api-tracker.mjs');
              if (!env.DB || !(await isWithinPlatformBudget(env.DB, email))) return;

              const userKvPrefix = `user:${email}`;

              // 1. Platform AI enrichment — generate initial insights headline
              try {
                const { createAiEngineClient } = await import('../ai/ai-engine-client.mjs');
                const aiEngine = createAiEngineClient(env);
                if (aiEngine?.enabled) {
                  // Wait a few seconds for GSC data to land in KV
                  await new Promise(r => setTimeout(r, 8000));
                  const cached = await env.KV_ANALYTICS.get(`${userKvPrefix}:latest-consolidated`, 'json');
                  if (cached?.data) {
                    const summary = cached.data.summary || cached.data.gscSummary || {};
                    const topQueries = (cached.data.queries || cached.data.topQueries || []).slice(0, 15);
                    const prompt = `Welcome analysis for a new user. Their site has ${summary.totalClicks || 0} clicks, ` +
                      `${summary.totalImpressions || 0} impressions, avg position ${(summary.avgPosition || 0).toFixed(1)} ` +
                      `over 90 days. Top keywords: ${topQueries.map(q => q.query).join(', ')}. ` +
                      `Provide: 1) A warm, encouraging one-sentence headline. 2) Top 3 quick wins. 3) One thing they're doing well.`;
                    const aiResponse = await aiEngine.converse(prompt, { role: 'seo-analyst' });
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
                        { expirationTtl: 86400 * 3 }
                      );
                      await logPlatformApiUsage(env.DB, email, 'ai_welcome', aiResponse.model || 'unknown', {
                        tokensUsed: aiResponse.tokensUsed || 500,
                        costEstimateUsd: 0.005,
                        context: 'first_connect'
                      });
                      console.log(`[OAuth] ✓ Platform AI welcome enrichment complete for ${email}`);
                    }
                  }
                }
              } catch (aiErr) {
                console.warn('[OAuth] Platform AI enrichment failed (non-fatal):', aiErr.message);
              }

              // 2. Platform PageSpeed test — use company PAGESPEED_API_KEY
              try {
                if (env.PAGESPEED_API_KEY) {
                  const siteUrl = tenant.getSiteUrl();
                  const domain = siteUrl.replace(/^(sc-domain:|https?:\/\/)/, '').replace(/\/$/, '');
                  const testUrl = `https://${domain}`;
                  const psiUrl = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(testUrl)}&strategy=mobile&key=${env.PAGESPEED_API_KEY}`;
                  const psiResp = await fetch(psiUrl);
                  if (psiResp.ok) {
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
                      `user:${email}:latest-pagespeed`,
                      JSON.stringify(pageSpeedResult),
                      { expirationTtl: 86400 * 7 }
                    );
                    await logPlatformApiUsage(env.DB, email, 'pagespeed', 'pagespeed', {
                      tokensUsed: 0,
                      costEstimateUsd: 0,
                      context: 'first_connect'
                    });
                    console.log(`[OAuth] ✓ Platform PageSpeed test complete for ${email}: perf=${pageSpeedResult.scores.performance}`);
                  }
                }
              } catch (psiErr) {
                console.warn('[OAuth] Platform PageSpeed test failed (non-fatal):', psiErr.message);
              }
            } catch (enrichErr) {
              console.warn('[OAuth] First-connect enrichment failed (non-fatal):', enrichErr.message);
            }
          })());
        }
      }
    }

    if (preferJson) {
      const jsonResp = jsonSuccess(response.json);
      if (cookieHeader) jsonResp.headers.append('Set-Cookie', cookieHeader);
      if (rememberCookieHeader) jsonResp.headers.append('Set-Cookie', rememberCookieHeader);
      return jsonResp;
    }

    const htmlResp = new Response(response.html, {
      status: response.status,
      headers: { 'Content-Type': 'text/html; charset=utf-8' }
    });
    if (cookieHeader) htmlResp.headers.append('Set-Cookie', cookieHeader);
    if (rememberCookieHeader) htmlResp.headers.append('Set-Cookie', rememberCookieHeader);
    return htmlResp;
  } catch (error) {
    console.error('[OAuth] Callback error:', error.message);

    try {
      const auditLogger = new OAuthAuditLogger(env, tenant.siteId);
      await auditLogger.log({
        action: 'error',
        errorMessage: error.message
      });
    } catch {}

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
      headers: { 'Content-Type': 'text/html; charset=utf-8' }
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
    const effectiveTenant = sessionUser
      ? { ...tenant, siteId: userSiteId(sessionUser.email) }
      : tenant;

    const oauth = new OAuthIntegration(env, effectiveTenant);
    const status = await oauth.getStatus(provider);

    return jsonSuccess(status);
  } catch (error) {
    console.error('[OAuth] Status error:', error.message);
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
    } catch {}

    const provider = body.provider || 'gsc';

    // Check for per-user session — disconnect user-scoped tokens too
    const sessionUser = await getSessionUser(request, env);
    let clearCookieHeader = null;

    if (sessionUser) {
      // Disconnect user-scoped tokens
      const userTenant = { ...tenant, siteId: userSiteId(sessionUser.email) };
      const userOauth = new OAuthIntegration(env, userTenant);
      try { await userOauth.disconnect(provider); } catch {}

      // Destroy session
      try {
        clearCookieHeader = await destroySession(request, env);
      } catch {}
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
        statusCode: 200
      });
    } catch {}

    const resp = jsonSuccess({ success: true, ...result });
    // Clear both session AND remember cookie on full disconnect
    if (clearCookieHeader) resp.headers.append('Set-Cookie', clearCookieHeader);
    resp.headers.append('Set-Cookie', clearRememberCookie());
    return resp;
  } catch (error) {
    console.error('[OAuth] Disconnect error:', error.message);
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
    const effectiveTenant = sessionUser
      ? { ...tenant, siteId: userSiteId(sessionUser.email) }
      : tenant;

    const oauth = new OAuthIntegration(env, effectiveTenant);
    const accessToken = await oauth.getAccessToken('gsc');

    if (!accessToken) {
      return jsonError('Not authenticated — connect your Google account first', 401, request);
    }

    // Call GSC Sites API to list verified sites
    const response = await fetch('https://www.googleapis.com/webmasters/v3/sites', {
      headers: { 'Authorization': `Bearer ${accessToken}` }
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('[OAuth] GSC Sites API error:', response.status, errorText);
      return jsonError(`Failed to fetch sites: ${response.status}`, response.status, request);
    }

    const data = await response.json();
    const sites = (data.siteEntry || []).map(entry => ({
      siteUrl: entry.siteUrl,
      permissionLevel: entry.permissionLevel
    }));

    return jsonSuccess({ sites });
  } catch (error) {
    console.error('[OAuth] GSC Sites error:', error.message);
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
    const effectiveTenant = sessionUser
      ? { ...tenant, siteId: userSiteId(sessionUser.email) }
      : tenant;

    const oauth = new OAuthIntegration(env, effectiveTenant);
    const accessToken = await oauth.getAccessToken('gsc');

    if (!accessToken) {
      return jsonError('Not authenticated — connect your Google account first', 401, request);
    }

    // Calculate date range (GSC data has ~3 day delay)
    const endDate = new Date();
    endDate.setDate(endDate.getDate() - 3);
    const startDate = new Date(endDate);
    startDate.setDate(startDate.getDate() - days);

    const startStr = startDate.toISOString().split('T')[0];
    const endStr = endDate.toISOString().split('T')[0];

    // Run 4 essential queries in parallel (lightweight for user-facing dashboard)
    const gscQuery = async (dimensions, rowLimit = 1000) => {
      const response = await fetch(
        'https://www.googleapis.com/webmasters/v3/sites/' +
          encodeURIComponent(siteUrl) + '/searchAnalytics/query',
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            startDate: startStr,
            endDate: endStr,
            dimensions,
            rowLimit
          })
        }
      );

      if (!response.ok) {
        const errorText = await response.text();
        console.warn(`[GSC] Query ${dimensions.join('×')} failed: ${response.status}`);
        return [];
      }

      const data = await response.json();
      return data.rows || [];
    };

    const [queryRows, pageRows, dailyRows, deviceRows] = await Promise.allSettled([
      gscQuery(['query'], 50),          // Top 50 queries
      gscQuery(['page'], 50),           // Top 50 pages
      gscQuery(['date'], 500),          // Daily totals
      gscQuery(['device'], 10)          // Device breakdown
    ]);

    const unwrap = (result) => result.status === 'fulfilled' ? result.value : [];

    // Parse query rows
    const queries = unwrap(queryRows).map(row => ({
      query: row.keys[0],
      clicks: row.clicks,
      impressions: row.impressions,
      ctr: Math.round(row.ctr * 10000) / 100,
      position: Math.round(row.position * 10) / 10
    }));

    // Parse page rows
    const pages = unwrap(pageRows).map(row => ({
      page: row.keys[0],
      clicks: row.clicks,
      impressions: row.impressions,
      ctr: Math.round(row.ctr * 10000) / 100,
      position: Math.round(row.position * 10) / 10
    }));

    // Parse daily rows — sort by date
    const daily = unwrap(dailyRows)
      .map(row => ({
        date: row.keys[0],
        clicks: row.clicks,
        impressions: row.impressions,
        ctr: Math.round(row.ctr * 10000) / 100,
        position: Math.round(row.position * 10) / 10
      }))
      .sort((a, b) => a.date.localeCompare(b.date));

    // Parse device rows
    const devices = unwrap(deviceRows).map(row => ({
      device: row.keys[0],
      clicks: row.clicks,
      impressions: row.impressions,
      ctr: Math.round(row.ctr * 10000) / 100,
      position: Math.round(row.position * 10) / 10
    }));

    // Compute totals
    const totals = daily.reduce((acc, d) => ({
      clicks: acc.clicks + d.clicks,
      impressions: acc.impressions + d.impressions
    }), { clicks: 0, impressions: 0 });

    totals.ctr = totals.impressions > 0
      ? Math.round((totals.clicks / totals.impressions) * 10000) / 100
      : 0;
    totals.position = queries.length > 0
      ? Math.round(queries.reduce((sum, q) => sum + q.position, 0) / queries.length * 10) / 10
      : 0;

    return jsonSuccess({
      siteUrl,
      period: { startDate: startStr, endDate: endStr, days },
      totals,
      queries,
      pages,
      daily,
      devices,
      fetchedAt: new Date().toISOString()
    });
  } catch (error) {
    console.error('[OAuth] GSC Data error:', error.message);
    if (error.message?.includes('No tokens found') || error.message?.includes('decrypt')) {
      return jsonError('Not authenticated — connect your Google account first', 401, request);
    }
    return jsonError(error.message, 500, request);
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
        } catch {}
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
        } catch {}
        const provider = body.provider || 'gsc';
        const reason = body.reason || 'admin-disconnect';
        const result = await diagnostics.adminDisconnect(provider, reason);
        return jsonSuccess(result);
      }
    }

    return jsonError('Admin OAuth route not found', 404, request);
  } catch (error) {
    console.error('[OAuth Admin] Error:', error.message);
    return jsonError(error.message, 500, request);
  }
}

// ─────────────────────────────────────────────────────────────────────
// Response Helpers
// ─────────────────────────────────────────────────────────────────────

function jsonSuccess(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-cache, no-store, must-revalidate'
    }
  });
}

function jsonError(message, status = 500, request) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-cache, no-store, must-revalidate'
    }
  });
}
