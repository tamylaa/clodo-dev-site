/**
 * AI Route Middleware
 *
 * Complex auth + credit gating logic for /api/ai/* routes.
 * Extracted so the main router stays thin.
 */

import { getSessionUser, userSiteId } from '../workers/session.mjs';
import {
  isServiceBindingOrAdmin,
  isAuthorizedAPIRequest,
  checkRateLimit,
  corsHeaders,
  withCors,
  jsonError,
} from '../workers/middleware.mjs';
import { handleAIRoutes } from '../workers/routes/api-routes.mjs';
import { checkSubscriptionStatus, consumeCredits } from '../api/payment-handler.mjs';
import { AI_LIMITS } from '../config/api-constants.mjs';
import { recordTenantUsageEvent, USAGE_EVENT_TYPE } from '../config/billing-reseller.mjs';
import { getMessage } from '../config/i18n-messages.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';
import { SB_HEADERS } from '../../shared/contracts.mjs';
import { apiPaymentRequired, apiForbidden } from '../utils/api-envelope.mjs';
import { extractShopifyPlanContext } from '../billing/shopify-plan-context.mjs';
import { requestLogger, toStructuredConsole } from '../platform/logger.mjs';
import { isBillingBypassEnabledForUser } from '../config/testing-flags.mjs';

/**
 * Full /api/ai/* handler with subscription gate, credit consumption,
 * rate limiting, and billing-warning injection.
 */
export async function handleAIRequest(request, env, tenant) {
  const locale =
    request.headers.get('accept-language')?.split(',')?.[0]?.trim()?.slice(0, 2) || 'en';
  const log = toStructuredConsole(requestLogger(request, env, { service: SERVICE_NAMES.AI_GATE }));
  const url = new URL(request.url);
  const method = request.method;
  const isServiceCall = isServiceBindingOrAdmin(request, env);

  // ── Shopify service-binding calls: extract plan context, skip D1 billing ──
  if (isServiceCall) {
    const planCtx = extractShopifyPlanContext(request);
    if (planCtx) {
      request._shopifyPlanContext = planCtx;
      log.info(`[AI Gate] Shopify service call: shop=${planCtx.shop}, plan=${planCtx.planId}`);

      // Apply per-plan rate limit for AI chat (keyed by shop domain)
      if (method === 'POST' && url.pathname === '/api/ai/chat') {
        const shopKey = planCtx.shop || 'unknown-shop';
        const limit = planCtx.limits.aiChatPerHour;
        const rl = await checkRateLimit(env, `shopify-ai-chat:${shopKey}`, limit, 3600);
        if (!rl.allowed) {
          return jsonError(
            getMessage('RATE_LIMITED_RETRY', { seconds: rl.retryAfter }, locale),
            429,
            request
          );
        }
      }
    }
  }

  // ── Subscription + credit gate for user-cockpit AI requests ──────
  const referer = request.headers.get('referer') || '';
  const isUserCockpitRequest = referer.includes('/my');

  if (isUserCockpitRequest && !isServiceCall) {
    try {
      const sessionUser = await getSessionUser(request, env);
      const userEmail = sessionUser?.email || '';
      const billingBypassEnabled = isBillingBypassEnabledForUser(env, userEmail);
      const subStatus = await checkSubscriptionStatus(env, userEmail);

      // Attach user's own AI API key if configured
      try {
        const siteId = userSiteId(userEmail);
        const userSettings = await env.KV_ANALYTICS.get(
          `user-settings:${siteId}:${userEmail}`,
          'json'
        );
        if (userSettings?.aiApiKey) {
          request._userAiApiKey = userSettings.aiApiKey;
        }
      } catch (_err) {
        void _err;
      } /* silent: credit status is non-critical for basic AI access */

      if (!billingBypassEnabled) {
        // Check 1: active subscription or trial
        if (!subStatus.active) {
          return withCors(
            apiPaymentRequired(
              getMessage('ACTIVE_PLAN_REQUIRED_AI', {}, locale),
              `${url.origin}/my/billing`,
              request
            ),
            request
          );
        }

        // Check 2: consume AI credits
        const operation = url.pathname.includes('forecast')
          ? 'seo_forecast'
          : url.pathname.includes('rewrite')
            ? 'content_rewrite'
            : url.pathname.includes('analysis') || url.pathname.includes('analyze')
              ? 'deep_analysis'
              : 'ai_chat';
        const requestId =
          request.headers.get('x-request-id') ||
          request.headers.get('cf-ray') ||
          `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const creditResult = await consumeCredits(env, userEmail, operation, {
          requestId,
          idempotencyKey: `ai:${userEmail}:${operation}:${requestId}`,
        });
        if (!creditResult.allowed) {
          return withCors(
            new Response(
              JSON.stringify({
                ok: false,
                error: getMessage('INSUFFICIENT_AI_CREDITS', {}, locale),
                data: null,
                meta: {
                  code: 'PAYMENT_REQUIRED',
                  balance: creditResult.balance,
                  cost: creditResult.cost,
                  topUpUrl: `${url.origin}/my/billing`,
                  upgradeUrl: `${url.origin}/my/billing`,
                },
              }),
              { status: 402, headers: { 'Content-Type': 'application/json' } }
            ),
            request
          );
        }

        const usageSiteId = tenant?.siteId || userSiteId(userEmail) || '';
        if (usageSiteId) {
          await recordTenantUsageEvent(env, usageSiteId, {
            type: USAGE_EVENT_TYPE.AI_CALL,
            quantity: 1,
            meta: {
              operation,
              source: 'cockpit',
              requestId,
            },
          }).catch(() => {
            // Non-fatal: request should not fail if metering write fails.
          });
          request._usageMeteringSiteId = usageSiteId;
        }

        // Attach credit/plan warnings as request context
        const warnings = [];
        if (creditResult.balance <= 5 && creditResult.balance > 0) {
          warnings.push(`low_credits:${creditResult.balance}`);
        } else if (creditResult.balance === 0) {
          warnings.push('zero_credits');
        }
        if (subStatus.remainingDays && subStatus.remainingDays <= 3) {
          warnings.push(`expiring_soon:${subStatus.remainingDays}`);
        }
        if (warnings.length > 0) {
          request._billingWarnings = {
            warnings,
            balance: creditResult.balance,
            cost: creditResult.cost,
            remainingDays: subStatus.remainingDays || null,
            topUpUrl: `${url.origin}/my/billing`,
          };
        }
      }
    } catch (e) {
      log.warn('[AI Gate] Check failed:', e.message);
    }
  }

  // ── Auth check for POST requests ─────────────────────────────────
  if (method === 'POST') {
    if (!isServiceCall && !(await isAuthorizedAPIRequest(request, env))) {
      return jsonError(getMessage('UNAUTHORIZED_BEARER_OR_DASHBOARD', {}, locale), 401, request);
    }
    // Rate limit AI generation endpoints (5/hour per caller)
    if (
      url.pathname === '/api/ai/generate-forecasts' ||
      url.pathname === '/api/ai/generate-rewrites'
    ) {
      const shopId =
        request.headers.get(SB_HEADERS.SHOP_DOMAIN) || request.headers.get('X-Shop') || 'global';
      const rl = await checkRateLimit(
        env,
        `ai-generate:${shopId}`,
        AI_LIMITS.RATE.MAX_GENERATION_PER_HOUR,
        3600
      );
      if (!rl.allowed) {
        return jsonError(
          getMessage('RATE_LIMITED_RETRY', { seconds: rl.retryAfter }, locale),
          429,
          request
        );
      }
    }
  }

  // ── Emit ai.chat_used for cockpit AI requests (non-blocking) ────
  if (isUserCockpitRequest && !isServiceCall) {
    try {
      const { emitPlatformEvent } = await import('../platform/event-bus.mjs');
      const sessionUser = request._sessionUser || (await getSessionUser(request, env));
      emitPlatformEvent(
        env,
        'ai.chat_used',
        {
          operation: url.pathname.split('/').pop() || 'chat',
          source: 'cockpit',
        },
        {
          email: sessionUser?.email || undefined,
          node: 'visibility-cockpit',
        }
      ).catch(() => { }); /* silent: engagement tracking */
    } catch {
      /* event emission non-critical */
    }
  }

  // ── Delegate to AI route handler ─────────────────────────────────
  const aiCallStart = Date.now();
  const aiResponse = withCors(await handleAIRoutes(request, env, tenant), request);
  const aiCallDurationMs = Date.now() - aiCallStart;
  const tokensUsed = Number(aiResponse.headers?.get('X-AI-Tokens')) || 0;

  if ((request._usageMeteringSiteId || tenant?.siteId) && tokensUsed > 0) {
    await recordTenantUsageEvent(env, request._usageMeteringSiteId || tenant?.siteId, {
      type: USAGE_EVENT_TYPE.TOKEN_CONSUMED,
      quantity: tokensUsed,
      meta: {
        operation: url.pathname.split('/').pop() || 'chat',
        source: 'cockpit',
      },
    }).catch(() => {
      // Non-fatal: token metering write should not block AI responses.
    });
  }

  // ── Structured AI call telemetry ──────────────────────────────────
  log.log('[AI Gate] call completed', {
    event: 'ai.call_completed',
    pathname: url.pathname,
    method,
    model: aiResponse.headers?.get('X-AI-Model') || 'unknown',
    tokensUsed: tokensUsed || null,
    cost: request._billingWarnings?.cost ?? null,
    durationMs: aiCallDurationMs,
    status: aiResponse.status,
    shopId:
      request.headers.get(SB_HEADERS.SHOP_DOMAIN) || request.headers.get('X-Shop') || 'global',
  });

  // Inject billing warnings into response headers
  if (request._billingWarnings) {
    const bw = request._billingWarnings;
    const newResp = new Response(aiResponse.body, aiResponse);
    newResp.headers.set('X-Credit-Balance', String(bw.balance));
    newResp.headers.set('X-Credit-Cost', String(bw.cost));
    if (bw.warnings.length > 0) {
      newResp.headers.set('X-Billing-Warning', bw.warnings.join(','));
    }
    if (bw.remainingDays !== null) {
      newResp.headers.set('X-Plan-Remaining-Days', String(bw.remainingDays));
    }
    newResp.headers.set('X-TopUp-Url', bw.topUpUrl);
    return newResp;
  }

  return aiResponse;
}
