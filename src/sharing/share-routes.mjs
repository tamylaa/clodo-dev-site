/**
 * Share API Routes — CRUD endpoints for micro-share links.
 *
 * Routes:
 *   GET    /my/shares                → list all shares for the authenticated user
 *   POST   /my/shares                → create a new share link
 *   DELETE /my/shares/:token         → revoke a share link
 *   PATCH  /my/shares/:token/pause   → pause/unpause a share link
 *
 * All routes require session auth (checked inline, consistent with /my/* pattern).
 *
 * @module sharing/share-routes
 */

import { getSessionUser } from '../workers/session.mjs';
import { checkSubscriptionStatus } from '../workers/payment-handler.mjs';
import {
  createShare,
  listShares,
  revokeShare,
  toggleSharePause,
  countActiveShares,
  validateShareInput,
} from './share-token-manager.mjs';
import {
  SHARE_SCOPES,
  SHARE_ROLES,
  SHARE_EXPIRY,
  SHARE_EXPIRY_LABELS,
  SHARE_TIER_LIMITS,
  SHARE_ROUTES,
} from './share-constants.mjs';
import {
  apiOk,
  apiBadRequest,
  apiUnauthorized,
  apiNotFound,
  apiCreated,
} from '../utils/api-envelope.mjs';
import { emitShareEvent } from './share-events.mjs';
import { resolveEffectiveTier } from '../workers/tier-gate.mjs';

// ── Route Handlers ────────────────────────────────────────────────────

/**
 * GET /my/shares — list all shares for the current user.
 * Returns shares with tier limit info for UI display.
 */
export async function handleListShares(request, env, tenant) {
  const sessionUser = await getSessionUser(request, env);
  if (!sessionUser?.email) {
    return apiUnauthorized('Authentication required', request);
  }

  const subStatus = await checkSubscriptionStatus(env, sessionUser.email);
  const tier = resolveEffectiveTier(subStatus);
  const limits = SHARE_TIER_LIMITS[tier];
  const shares = await listShares(env, sessionUser.email);

  return apiOk(
    {
      shares,
      tier,
      limits: {
        maxActiveShares: limits.maxActiveShares,
        allowedScopes: limits.allowedScopes,
        allowedRoles: limits.allowedRoles,
        brandedShares: limits.brandedShares,
        expiryOptions: Object.entries(SHARE_EXPIRY_LABELS)
          .filter(([sec]) => Number(sec) <= limits.maxExpirySec)
          .map(([sec, label]) => ({ seconds: Number(sec), label })),
      },
    },
    { request }
  );
}

/**
 * POST /my/shares — create a new share link.
 *
 * Body: { scopes: string[], role: string, label?: string, expirySec?: number }
 */
export async function handleCreateShare(request, env, tenant, ctx) {
  const sessionUser = await getSessionUser(request, env);
  if (!sessionUser?.email) {
    return apiUnauthorized('Authentication required', request);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return apiBadRequest('Invalid JSON body', request);
  }

  const { scopes, role, label, expirySec } = body;

  // Resolve tier and validate
  const subStatus = await checkSubscriptionStatus(env, sessionUser.email);
  const tier = resolveEffectiveTier(subStatus);
  const activeCount = await countActiveShares(env, sessionUser.email);

  const validation = validateShareInput({ scopes, role, label, expirySec }, tier, activeCount);

  if (!validation.valid) {
    return apiBadRequest(validation.error, request);
  }

  // Resolve brand for white-label shares
  let brand = null;
  if (SHARE_TIER_LIMITS[tier].brandedShares && tenant) {
    brand = tenant.getBranding ? tenant.getBranding() : null;
  }

  // Determine site domain from user's settings or tenant
  const settingsKey = `user-settings:${tenant?.siteId || 'default'}:${sessionUser.email}`;
  const settings = await env.KV_ANALYTICS.get(settingsKey, 'json');
  const siteDomain = settings?.siteDomain || tenant?.domain || 'site';

  const { token, record } = await createShare(env, {
    owner: sessionUser.email,
    siteId: `user:${sessionUser.email}`,
    siteDomain,
    scopes,
    role: role || SHARE_ROLES.VIEWER,
    label,
    expirySec,
    brand,
    tier,
  });

  // Emit marketing event (non-blocking)
  if (ctx?.waitUntil) {
    ctx.waitUntil(
      emitShareEvent(env, 'share.created', {
        owner: sessionUser.email,
        token,
        scopes,
        role,
        tier,
      })
    );
  }

  const shareUrl = `${new URL(request.url).origin}/s/${token}`;

  return apiCreated(
    {
      token,
      url: shareUrl,
      scopes: record.scopes,
      role: record.role,
      label: record.label,
      expiresAt: record.expiresAt,
    },
    { request }
  );
}

/**
 * DELETE /my/shares/:token — revoke a share link.
 */
export async function handleRevokeShare(request, env, tenant, ctx, token) {
  const sessionUser = await getSessionUser(request, env);
  if (!sessionUser?.email) {
    return apiUnauthorized('Authentication required', request);
  }

  const revoked = await revokeShare(env, token, sessionUser.email);
  if (!revoked) {
    return apiNotFound('Share not found or already revoked', request);
  }

  // Emit marketing event (non-blocking)
  if (ctx?.waitUntil) {
    ctx.waitUntil(
      emitShareEvent(env, 'share.revoked', {
        owner: sessionUser.email,
        token,
      })
    );
  }

  return apiOk({ revoked: true }, { request });
}

/**
 * PATCH /my/shares/:token/pause — pause or unpause a share link.
 * Body: { paused: boolean }
 */
export async function handleTogglePause(request, env, tenant, token) {
  const sessionUser = await getSessionUser(request, env);
  if (!sessionUser?.email) {
    return apiUnauthorized('Authentication required', request);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return apiBadRequest('Invalid JSON body', request);
  }

  const toggled = await toggleSharePause(env, token, sessionUser.email, Boolean(body.paused));
  if (!toggled) {
    return apiNotFound('Share not found or cannot be modified', request);
  }

  return apiOk({ paused: Boolean(body.paused) }, { request });
}
