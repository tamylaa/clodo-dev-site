/**
 * Share Marketing Events — PLG (Product-Led Growth) & PQL (Product-Qualified Lead) signals.
 *
 * Emits progressive lead qualification signals to the marketing worker
 * via service binding. The marketing worker uses these to drive
 * automated outreach, drip sequences, and conversion attribution.
 *
 * PLG Funnel Stages (mapped to events):
 *   1. AWARENESS  → share.created   — owner creates a share link
 *   2. ACTIVATION → share.viewed    — recipient opens the link
 *   3. ENGAGEMENT → share.engaged   — recipient stays 30s+ or scrolls/interacts
 *   4. INTENT     → share.cta_clicked — recipient clicks "Start Free" CTA
 *   5. CONVERSION → share.converted — recipient signs up via OAuth (attributed)
 *   6. LIFECYCLE  → share.revoked   — owner revokes a link (churn signal for recipient)
 *
 * PQL Score Components (computed by marketing worker from these events):
 *   - Repeat views of same share link (+10 per view after first)
 *   - Engagement signal (+25 for 30s dwell)
 *   - Multiple scopes viewed (+15 for each unique scope)
 *   - CTA click (+40)
 *   - Time-on-page buckets (30s, 60s, 120s, 300s)
 *   - Cross-share activity (same recipient views multiple shares from different owners)
 *
 * @module sharing/share-events
 */

import { SHARE_EVENTS } from './share-constants.mjs';

/** Timeout for marketing service binding calls (ms). */
const SERVICE_BINDING_TIMEOUT = 5000;

/**
 * Emit a share lifecycle event to the marketing worker.
 * Non-blocking — callers should use ctx.waitUntil().
 *
 * @param {object} env - Worker env (may have MARKETING binding)
 * @param {string} eventType - One of SHARE_EVENTS values
 * @param {object} payload - Event-specific data
 * @returns {Promise<void>}
 */
export async function emitShareEvent(env, eventType, payload) {
  // Compute PQL score hint for events that carry engagement signals.
  // The marketing worker owns the definitive scoring model — this is a hint.
  const pqlHint = computePQLHint(eventType, payload);

  // Delegate to unified platform event bus first (persists + identity + PQL)
  try {
    const { emitPlatformEvent } = await import('../platform/event-bus.mjs');
    const identity = {
      email: payload.email || payload.recipientEmail || null,
      shop: null,
      node: 'visibility-analytics',
    };
    await emitPlatformEvent(
      env,
      eventType,
      {
        ...payload,
        category: 'share',
        plgStage: PLG_STAGE_MAP[eventType] || 'unknown',
        pqlScoreHint: pqlHint,
      },
      identity
    );
    return; // event bus handles MARKETING forwarding
  } catch (e) {
    console.warn('[ShareEvents] Platform event bus failed, falling back:', e.message);
  }

  // Legacy fallback: direct service binding
  if (env.MARKETING) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), SERVICE_BINDING_TIMEOUT);
    try {
      const response = await env.MARKETING.fetch(
        new Request('https://internal/events', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(env.INTERNAL_SECRET ? { 'X-Internal-Secret': env.INTERNAL_SECRET } : {}),
            'cf-worker': 'visibility-analytics',
          },
          body: JSON.stringify({
            event: eventType,
            source: 'visibility-analytics',
            timestamp: new Date().toISOString(),
            data: {
              ...payload,
              category: 'share',
              plgStage: PLG_STAGE_MAP[eventType] || 'unknown',
              pqlScoreHint: pqlHint,
            },
          }),
        }),
        { signal: controller.signal }
      );
      clearTimeout(timeoutId);
      if (!response.ok) {
        console.warn(`[ShareEvents] Event emission failed: ${response.status}`);
      }
    } catch (e) {
      clearTimeout(timeoutId);
      console.warn('[ShareEvents] Service binding call failed:', e.message);
    }
    return;
  }
  // No marketing binding — log for debugging
  console.log(
    `[ShareEvents] Event (no binding): ${eventType} plg=${PLG_STAGE_MAP[eventType] || '?'} pql=${pqlHint}`,
    JSON.stringify(payload).slice(0, 200)
  );
}

// ── PLG Stage Mapping ─────────────────────────────────────────────────

const PLG_STAGE_MAP = Object.freeze({
  [SHARE_EVENTS.CREATED]: 'awareness',
  [SHARE_EVENTS.VIEWED]: 'activation',
  [SHARE_EVENTS.ENGAGED]: 'engagement',
  [SHARE_EVENTS.CTA_CLICKED]: 'intent',
  [SHARE_EVENTS.CONVERTED]: 'conversion',
  [SHARE_EVENTS.REVOKED]: 'lifecycle',
});

// ── PQL Score Hints ───────────────────────────────────────────────────

/** Compute a PQL score hint to include in the event payload. */
function computePQLHint(eventType, payload) {
  switch (eventType) {
    case SHARE_EVENTS.VIEWED:
      // First view = baseline; repeat views indicated by accessCount
      return (payload.accessCount || 1) > 1 ? 15 : 5;
    case SHARE_EVENTS.ENGAGED:
      // 30s dwell = moderate signal; longer = stronger
      return payload.dwellSeconds >= 120 ? 35 : 25;
    case SHARE_EVENTS.CTA_CLICKED:
      return 40;
    case SHARE_EVENTS.CONVERTED:
      return 100; // max signal — actual signup
    case SHARE_EVENTS.CREATED:
      return 0; // owner action, not recipient PQL
    default:
      return 0;
  }
}

/**
 * Handle POST /api/share-cta — track CTA interactions from share recipients.
 * Called by inline JS in the share CTA banner.
 *
 * Also stores a share-attribution cookie hint in the response so that
 * the OAuth handler can attribute the signup to this share link.
 *
 * @param {Request} request
 * @param {object} env
 * @param {object} ctx
 * @returns {Promise<Response>}
 */
export async function handleShareCTATracking(request, env, ctx) {
  try {
    let body;
    try {
      body = await request.json();
    } catch {
      return new Response(JSON.stringify({ ok: false }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const { token, event, dwellSeconds } = body;

    const eventType = event === 'engaged' ? SHARE_EVENTS.ENGAGED : SHARE_EVENTS.CTA_CLICKED;

    if (ctx?.waitUntil) {
      ctx.waitUntil(
        emitShareEvent(env, eventType, {
          token,
          dwellSeconds: dwellSeconds || 0,
        })
      );
    }

    // For CTA clicks, set a share-attribution cookie so OAuth can track the source
    const headers = { 'Content-Type': 'application/json' };
    if (eventType === SHARE_EVENTS.CTA_CLICKED && token) {
      // 7-day attribution window
      headers['Set-Cookie'] =
        `__share_ref=${token}; Path=/; Max-Age=${7 * 24 * 3600}; SameSite=Lax; Secure; HttpOnly`;
    }

    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers,
    });
  } catch {
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}

/**
 * Extract share attribution token from a request's cookies.
 * Used by oauth-handler.mjs to attribute signups to share links.
 *
 * @param {Request} request
 * @returns {string|null} Share token or null
 */
export function getShareAttribution(request) {
  const cookie = request.headers.get('Cookie') || '';
  const match = cookie.match(/(?:^|;\s*)__share_ref=([^\s;]+)/);
  return match ? match[1] : null;
}

/**
 * Create a Set-Cookie header to clear the share attribution cookie.
 * Called after successful attribution recording.
 *
 * @returns {string}
 */
export function clearShareAttributionCookie() {
  return '__share_ref=; Path=/; Max-Age=0; SameSite=Lax; Secure; HttpOnly';
}
