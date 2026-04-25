/**
 * Payment Handler — Dual-gateway (Razorpay + Stripe) with innovative pricing
 *
 * PRICING MODEL (small-product-startup-optimised):
 *   Prices defined in USD only → converted at checkout via live FX + PPP.
 *   See pricing-config.mjs for the single source of truth.
 *
 * Secrets:
 *   Razorpay: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET
 *   Stripe:   STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET (optional)
 */

import {
  PLANS,
  CREDIT_PACKS,
  CREDIT_COSTS,
  INTEGRATIONS,
  COUPONS,
  BASE_PRICES_USD,
  MIN_AMOUNTS,
  CURRENCY_CONFIG,
  getLocalPricing,
  validateCoupon,
  recordCouponUsage,
  applyCouponToAmount,
} from '../workers/pricing-config.mjs';
import {
  TIERS,
  PERIODS,
  POSTPAID,
  ADDONS,
  TRIAL,
  PLAN_TIERS,
  computePrepaidPrice,
  estimatePostpaidCost,
  computeAddonCost,
  buildPricingSummary,
  migrateOldPlan,
} from '../billing/pricing-engine.mjs';
import { z } from 'zod';
import { CheckoutRequestSchema, UserEmailSchema } from '../validation/schemas.mjs';
import {
  initializeCredits as d1InitCredits,
  getCredits as d1GetCredits,
  consumeCredits as d1ConsumeCredits,
  addCredits as d1AddCredits,
  getSubscription as d1GetSubscription,
  upsertSubscription as d1UpsertSubscription,
  logBillingEvent,
} from '../database/credit-manager.mjs';
import { resolveBrand } from '@internal/cloudflare-wl-platform/brand';
import { APP_BRAND_DEFAULTS as PLATFORM_DEFAULTS } from '../config/app-brand.mjs';
import {
  PAYMENT_URLS,
  CIRCUIT_BREAKER_DEFAULTS,
  WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS,
} from '../config/api-constants.mjs';
import { TTL, TTL_MS } from '../config/ttl.mjs';
import { buildBillingPage } from '../render/marketing/billing-entry.mjs';
import { buildBillingResellerSummary } from '../tenancy/billing-reseller-service.mjs';
import {
  computePartnerInvoiceAmount,
  resolveBillingPortalDescriptor,
  resolvePartnerPricingPolicy,
} from '../config/billing-reseller.mjs';
import { createBillingAdapter } from '@internal/cloudflare-wl-platform/billing';
import { logJourneyEvent, JOURNEY_EVENTS } from '../feedback/journey-tracker.mjs';
import { jsonResp } from '../utils/api-envelope.mjs';
import { getCircuitBreaker, CircuitOpenError } from '../utils/circuit-breaker.mjs';
import { getSessionUser } from '../workers/session.mjs';
import { createLogger, toStructuredConsole } from '../platform/logger.mjs';
import { getMessage } from '../config/i18n-messages.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';

// Circuit breakers for payment gateways — prevents cascade failures during outages
const razorpayBreaker = getCircuitBreaker('razorpay-api', {
  threshold: CIRCUIT_BREAKER_DEFAULTS.FAILURE_THRESHOLD,
  resetTimeoutMs: CIRCUIT_BREAKER_DEFAULTS.RESET_TIMEOUT_MS,
});
// Stripe circuit breaker lives in src/services/billing-adapter.mjs
const log = toStructuredConsole(
  createLogger({ service: SERVICE_NAMES.PAYMENT_HANDLER, logInTest: true })
);

// ── Webhook payload validation schemas ────────────────────────────────────
const RazorpayNotesSchema = z
  .object({
    user_email: z.string().email(),
    purchase_type: z.enum(['trial', 'base', 'tier', 'credits']),
    period: z.string().optional().default(''),
    tier: z.string().optional().default(''),
    duration_days: z.string().optional().default('0'),
    credits: z.string().optional().default('0'),
    coupon: z.string().optional().default(''),
  })
  .passthrough();

const StripeMetadataSchema = z
  .object({
    user_email: z.string().email(),
    purchase_type: z.enum(['trial', 'base', 'tier', 'credits']),
    period: z.string().optional().default(''),
    tier: z.string().optional().default(''),
    duration_days: z.string().optional().default('0'),
    credits: z.string().optional().default('0'),
    coupon: z.string().optional().default(''),
  })
  .passthrough();

const CheckoutBodySchema = z.object({
  gateway: z.enum(['razorpay', 'stripe']).default('razorpay'),
  purchaseType: z.enum(['trial', 'base', 'tier', 'credits']),
  period: z.string().optional(),
  pack: z.string().optional(),
  tier: z.string().optional(),
  addons: z.array(z.string()).optional(),
  coupon: z.string().optional(),
});
// 3. RAZORPAY GATEWAY (Order-based — no Plan ID needed)
// =====================================================================

async function createRazorpayOrder(
  env,
  { email, purchaseType, itemId, period, amount, currency, couponCode, durationDays, credits, tier }
) {
  const keyId = env.RAZORPAY_KEY_ID;
  const keySecret = env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) {
    throw new Error('Razorpay is not configured.');
  }

  const auth = btoa(`${keyId}:${keySecret}`);
  const receipt = `${purchaseType}_${Date.now().toString(36)}`;

  const resp = await razorpayBreaker.execute(() =>
    fetch(`${PAYMENT_URLS.RAZORPAY_API}/orders`, {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount,
        currency: currency.toUpperCase(),
        receipt,
        notes: {
          user_email: email,
          purchase_type: purchaseType, // 'trial' | 'base' | 'tier' | 'credits'
          item_id: itemId || '', // period for base, pack for credits
          tier: tier || '',
          period: period || '',
          duration_days: String(durationDays || 0),
          credits: String(credits || 0),
          coupon: couponCode || '',
          source: 'visibility-cockpit',
        },
      }),
    })
  );

  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    log.error('[Razorpay] Order error:', JSON.stringify(err));
    throw new Error(err?.error?.description || 'Failed to create payment order');
  }

  return resp.json();
}

async function verifyRazorpayPayment(orderId, paymentId, signature, keySecret) {
  const body = `${orderId}|${paymentId}`;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(keySecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  const expected = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return constantTimeEqual(expected, signature);
}

async function verifyRazorpayWebhookSignature(payload, signature, secret) {
  if (!signature || !secret) {
    return false;
  }
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  const expected = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return constantTimeEqual(expected, signature);
}

async function handleRazorpayWebhook(request, env) {
  const locale = resolveRequestLocale(request);
  const payload = await request.text();
  const signature = request.headers.get('x-razorpay-signature');

  if (env.RAZORPAY_WEBHOOK_SECRET) {
    const valid = await verifyRazorpayWebhookSignature(
      payload,
      signature,
      env.RAZORPAY_WEBHOOK_SECRET
    );
    if (!valid) {
      log.warn('[RZP Webhook] Invalid signature');
      return jsonResp({ error: getMessage('INVALID_SIGNATURE', {}, locale) }, 400);
    }
  } else {
    log.error('[RZP Webhook] RAZORPAY_WEBHOOK_SECRET not configured — rejecting');
    return jsonResp({ error: getMessage('WEBHOOK_VALIDATION_NOT_CONFIGURED', {}, locale) }, 503);
  }

  let event;
  try {
    event = JSON.parse(payload);
  } catch {
    return jsonResp({ error: getMessage('INVALID_JSON', {}, locale) }, 400);
  }
  log.log(`[RZP Webhook] ${event.event}`);

  const payment = event.payload?.payment?.entity;
  const order = event.payload?.order?.entity;

  switch (event.event) {
    case 'payment.captured': {
      const notesResult = RazorpayNotesSchema.safeParse(payment?.notes);
      if (!notesResult.success) {
        log.warn('[RZP Webhook] Invalid payment notes:', notesResult.error.flatten());
        break;
      }
      const notes = notesResult.data;
      const email = notes.user_email;
      await fulfillPurchase(env, email, {
        purchaseType: notes.purchase_type,
        tier: notes.tier,
        period: notes.period,
        durationDays: parseInt(notes.duration_days || '0', 10),
        credits: parseInt(notes.credits || '0', 10),
        coupon: notes.coupon,
        gateway: 'razorpay',
        paymentId: payment.id,
        orderId: payment.order_id,
        amount: payment.amount,
        currency: payment.currency?.toUpperCase() || 'INR',
        method: payment.method,
      });
      break;
    }
    case 'payment.failed': {
      const failEmail = UserEmailSchema.safeParse(payment?.notes?.user_email);
      if (failEmail.success) {
        await logPaymentEvent(env, failEmail.data, 'payment_failed', {
          gateway: 'razorpay',
          paymentId: payment?.id,
          error: payment?.error_description,
        });
      }
      break;
    }
    case 'order.paid': {
      const orderNotesResult = RazorpayNotesSchema.safeParse(order?.notes);
      if (!orderNotesResult.success) {
        log.warn('[RZP Webhook] Invalid order notes:', orderNotesResult.error.flatten());
        break;
      }
      const notes = orderNotesResult.data;
      const email = notes.user_email;
      await fulfillPurchase(env, email, {
        purchaseType: notes.purchase_type,
        tier: notes.tier,
        period: notes.period,
        durationDays: parseInt(notes.duration_days || '0', 10),
        credits: parseInt(notes.credits || '0', 10),
        coupon: notes.coupon,
        gateway: 'razorpay',
        orderId: order.id,
        amount: order.amount_paid,
        currency: 'INR',
      });
      break;
    }
    default:
      log.log(`[RZP Webhook] Unhandled: ${event.event}`);
  }

  return jsonResp({ received: true });
}

// =====================================================================
// 4. STRIPE GATEWAY
// =====================================================================
// createStripeCheckout and createPortalSession fetch logic moved to
// src/services/billing-adapter.mjs (createStripeAdapter).

async function verifyStripeSignature(payload, signature, secret) {
  if (!signature || !secret) {
    return false;
  }
  const parts = {};
  for (const item of signature.split(',')) {
    const [k, v] = item.split('=');
    parts[k] = v;
  }
  if (!parts.t || !parts.v1) {
    return false;
  }

  const timestamp = parseInt(parts.t, 10);
  if (isNaN(timestamp)) {
    return false;
  }

  const signedPayload = `${parts.t}.${payload}`;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signedPayload));
  const expected = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  if (Math.abs(Math.floor(Date.now() / 1000) - timestamp) > WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS) {
    return false;
  }
  return constantTimeEqual(expected, parts.v1);
}

async function handleStripeWebhook(request, env) {
  const locale = resolveRequestLocale(request);
  const payload = await request.text();
  const signature = request.headers.get('stripe-signature');

  if (env.STRIPE_WEBHOOK_SECRET) {
    const valid = await verifyStripeSignature(payload, signature, env.STRIPE_WEBHOOK_SECRET);
    if (!valid) {
      log.warn('[Stripe Webhook] Invalid sig');
      return jsonResp({ error: getMessage('INVALID_SIGNATURE', {}, locale) }, 400);
    }
  } else {
    log.error('[Stripe Webhook] STRIPE_WEBHOOK_SECRET not configured — rejecting');
    return jsonResp({ error: getMessage('WEBHOOK_VALIDATION_NOT_CONFIGURED', {}, locale) }, 503);
  }

  let event;
  try {
    event = JSON.parse(payload);
  } catch {
    return jsonResp({ error: getMessage('INVALID_JSON', {}, locale) }, 400);
  }
  log.log(`[Stripe Webhook] ${event.type}`);

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;
    const metaResult = StripeMetadataSchema.safeParse(
      session.metadata?.user_email
        ? session.metadata
        : { ...session.metadata, user_email: session.customer_email }
    );
    if (!metaResult.success) {
      log.warn('[Stripe Webhook] Invalid session metadata:', metaResult.error.flatten());
      return jsonResp({ received: true });
    }
    const meta = metaResult.data;
    await fulfillPurchase(env, meta.user_email, {
      purchaseType: meta.purchase_type,
      tier: meta.tier,
      period: meta.period,
      durationDays: parseInt(meta.duration_days || '0', 10),
      credits: parseInt(meta.credits || '0', 10),
      coupon: meta.coupon,
      gateway: 'stripe',
      paymentId: session.payment_intent,
      customerId: session.customer,
      amount: session.amount_total,
      currency: session.currency?.toUpperCase() || 'USD',
    });
  }

  // Handle subscription cancellation → emit user.churned
  if (
    event.type === 'customer.subscription.deleted' ||
    event.type === 'customer.subscription.updated'
  ) {
    const subscription = event.data.object;
    const isCancelled =
      subscription.status === 'canceled' || subscription.cancel_at_period_end === true;
    if (isCancelled && subscription.metadata?.user_email) {
      const email = subscription.metadata.user_email;
      try {
        const { _emitMarketingEvent } = await import('../workers/affiliate-handler.mjs');
        const churnKey = `churned-emitted:${email}`;
        const alreadyEmitted = await env.KV_ANALYTICS.get(churnKey);
        if (!alreadyEmitted) {
          const daysActive = subscription.created
            ? Math.floor((Date.now() / 1000 - subscription.created) / 86400)
            : 0;
          _emitMarketingEvent(env, 'user.churned', {
            userId: email,
            previousPlan: subscription.metadata?.plan || subscription.plan?.id || 'unknown',
            daysActive,
            lastActivity: new Date().toISOString(),
          }).catch(() => {}); /* silent: marketing event bus */
          await env.KV_ANALYTICS.put(churnKey, new Date().toISOString(), {
            expirationTtl: TTL.SESSION,
          });
          log.log(`[Stripe Webhook] Emitted user.churned for ${email}`);
        }
      } catch (e) {
        log.warn('[Stripe Webhook] Churn emission failed:', e.message);
      }
    }
  }

  return jsonResp({ received: true });
}

// =====================================================================
// 5. PURCHASE FULFILMENT & STATE (KV)
// =====================================================================

/**
 * Central fulfilment: handles all purchase types.
 * Idempotent — safe to call from both webhook and client-side verify.
 */
async function fulfillPurchase(env, email, p) {
  const now = new Date();

  switch (p.purchaseType) {
    case 'trial': {
      const sub = await getSubscription(env, email);
      // Prevent double-trial (unless coupon overrides)
      if (sub?.trialUsed && !p.coupon) {
        log.log(`[Billing] Trial already used by ${email}`);
        return;
      }

      const durationDays = p.durationDays || 14;
      const expiresAt = new Date(now.getTime() + durationDays * TTL_MS.ONE_DAY);

      await saveSubscription(env, email, {
        plan: 'trial',
        status: 'active',
        gateway: p.gateway,
        activatedAt: now.toISOString(),
        expiresAt: expiresAt.toISOString(),
        durationDays,
        trialUsed: true,
        couponUsed: p.coupon || null,
        lastPayment: {
          id: p.paymentId || p.orderId,
          amount: p.amount,
          currency: p.currency,
          method: p.method,
          paidAt: now.toISOString(),
        },
        customerId: p.customerId || null,
        totalPayments: (sub?.totalPayments || 0) + 1,
        updatedAt: now.toISOString(),
      });

      try {
        const pendingTtl = Math.max(86400, durationDays * 86400);
        await env.KV_ANALYTICS.put(`user:${email}:first-connect-enrichment-pending`, '1', {
          expirationTtl: pendingTtl,
        });
      } catch {
        /* non-critical enrichment marker */
      }

      // Give bonus credits
      const bonusCredits = PLANS.trial.limits.aiCredits || 20;
      await addCredits(
        env,
        email,
        bonusCredits,
        'trial_bonus',
        `Trial activation + ${bonusCredits} credits`
      );
      if (p.coupon) {
        await recordCouponUsage(env, p.coupon, email);
      }
      log.log(
        `[Billing] Trial activated for ${email} (${durationDays}d, +${bonusCredits} credits)`
      );
      break;
    }

    case 'base': {
      const sub = await getSubscription(env, email);
      const period = PLANS.base.periods[p.period] || PLANS.base.periods.monthly;
      const durationDays = period.months * 30;

      // Stack time: if existing access hasn't expired, extend from that date
      let startFrom = now;
      if (sub?.expiresAt) {
        const existing = new Date(sub.expiresAt);
        if (existing > now) {
          startFrom = existing;
        }
      }
      const expiresAt = new Date(startFrom.getTime() + durationDays * TTL_MS.ONE_DAY);

      await saveSubscription(env, email, {
        ...sub,
        plan: 'base',
        period: p.period || 'monthly',
        status: 'active',
        gateway: p.gateway,
        activatedAt: sub?.activatedAt || now.toISOString(),
        expiresAt: expiresAt.toISOString(),
        durationDays,
        trialUsed: sub?.trialUsed || false,
        couponUsed: p.coupon || sub?.couponUsed || null,
        lastPayment: {
          id: p.paymentId || p.orderId,
          amount: p.amount,
          currency: p.currency,
          method: p.method,
          paidAt: now.toISOString(),
        },
        customerId: p.customerId || sub?.customerId || null,
        totalPayments: (sub?.totalPayments || 0) + 1,
        updatedAt: now.toISOString(),
      });
      if (p.coupon) {
        await recordCouponUsage(env, p.coupon, email);
      }
      log.log(
        `[Billing] Base plan (${p.period}) activated for ${email}, expires ${expiresAt.toISOString()}`
      );
      break;
    }

    case 'credits': {
      const packKey = p.credits
        ? Object.keys(CREDIT_PACKS).find((k) => CREDIT_PACKS[k].credits === p.credits)
        : 'starter';
      const pack = packKey ? CREDIT_PACKS[packKey] : null;
      if (!pack) {
        log.warn(
          `[Billing] Credit pack not found for credits=${p.credits}, falling back to explicit amount`
        );
      }
      let creditsToAdd = p.credits || pack?.credits;
      if (!creditsToAdd || creditsToAdd <= 0) {
        log.error(
          `[Billing] Cannot determine credits for purchase: p.credits=${p.credits}, pack=${packKey}`
        );
        break; // Don't silently default — log and skip
      }

      // Bonus credits from coupon
      let bonusCredits = 0;
      if (p.coupon) {
        const coupon = COUPONS[p.coupon.toUpperCase()];
        if (coupon?.type === 'bonus_credits') {
          bonusCredits = coupon.value;
          creditsToAdd += bonusCredits;
        }
        await recordCouponUsage(env, p.coupon, email);
      }

      await addCredits(
        env,
        email,
        creditsToAdd,
        'purchase',
        `Bought ${creditsToAdd} credits${bonusCredits ? ` + ${bonusCredits} bonus` : ''}`
      );
      await logPaymentEvent(env, email, 'credits_purchased', {
        gateway: p.gateway,
        paymentId: p.paymentId || p.orderId,
        amount: p.amount,
        currency: p.currency,
        credits: creditsToAdd,
      });
      log.log(`[Billing] ${creditsToAdd} credits added for ${email}`);
      break;
    }

    case 'tier': {
      // New tier-based subscription: starter/growth/pro × monthly/quarterly/annual
      const sub = await getSubscription(env, email);
      const tierDef = TIERS[p.tier];
      const durationDays = p.durationDays || 30;

      // Stack time: if existing access hasn't expired, extend from that date
      let startFrom = now;
      if (sub?.expiresAt) {
        const existing = new Date(sub.expiresAt);
        if (existing > now) {
          startFrom = existing;
        }
      }
      const expiresAt = new Date(startFrom.getTime() + durationDays * TTL_MS.ONE_DAY);

      await saveSubscription(env, email, {
        ...sub,
        plan: p.tier,
        tier: p.tier,
        tierName: tierDef?.name || p.tier,
        period: p.period || 'monthly',
        status: 'active',
        gateway: p.gateway,
        activatedAt: sub?.activatedAt || now.toISOString(),
        expiresAt: expiresAt.toISOString(),
        durationDays,
        trialUsed: sub?.trialUsed || false,
        couponUsed: p.coupon || sub?.couponUsed || null,
        lastPayment: {
          id: p.paymentId || p.orderId,
          amount: p.amount,
          currency: p.currency,
          method: p.method,
          paidAt: now.toISOString(),
        },
        customerId: p.customerId || sub?.customerId || null,
        totalPayments: (sub?.totalPayments || 0) + 1,
        updatedAt: now.toISOString(),
      });

      // Give tier-included credits
      const tierCredits = tierDef?.limits?.aiCredits || 0;
      if (tierCredits > 0) {
        await addCredits(
          env,
          email,
          tierCredits,
          'purchase',
          `${tierDef?.name || p.tier} tier activation + ${tierCredits} AI credits`
        );
      }

      if (p.coupon) {
        await recordCouponUsage(env, p.coupon, email);
      }
      await logPaymentEvent(env, email, 'tier_purchased', {
        gateway: p.gateway,
        paymentId: p.paymentId || p.orderId,
        amount: p.amount,
        currency: p.currency,
        tier: p.tier,
        period: p.period,
      });

      // ── Emit plan.upgraded / plan.downgraded to marketing worker ──────
      try {
        const TIER_RANK = { free: 0, starter: 1, growth: 2, pro: 3 };
        const previousPlan = sub?.plan || sub?.tier || 'free';
        const newPlan = p.tier;
        const prevRank = TIER_RANK[previousPlan] ?? 0;
        const newRank = TIER_RANK[newPlan] ?? 0;
        if (newRank > prevRank) {
          const { _emitMarketingEvent } = await import('../workers/affiliate-handler.mjs');
          _emitMarketingEvent(env, 'plan.upgraded', {
            userId: email,
            previousPlan,
            newPlan,
            amountCents: Math.round(p.amount || 0),
            gateway: p.gateway,
            period: p.period || 'monthly',
          }).catch(() => {}); /* silent: marketing event bus */
          log.log(`[Billing] Emitted plan.upgraded: ${previousPlan} → ${newPlan} for ${email}`);
        } else if (newRank < prevRank && prevRank > 0) {
          const { _emitMarketingEvent } = await import('../workers/affiliate-handler.mjs');
          _emitMarketingEvent(env, 'plan.downgraded', {
            userId: email,
            previousPlan,
            newPlan,
            amountCents: Math.round(p.amount || 0),
            gateway: p.gateway,
            period: p.period || 'monthly',
          }).catch(() => {}); /* silent: marketing event bus */
          log.log(`[Billing] Emitted plan.downgraded: ${previousPlan} → ${newPlan} for ${email}`);
        }
      } catch {
        /* plan change emission non-critical */
      }

      log.log(
        `[Billing] Tier ${p.tier} (${p.period}) activated for ${email}, expires ${expiresAt.toISOString()}`
      );
      break;
    }

    default:
      log.warn(`[Billing] Unknown purchase type: ${p.purchaseType}`);
  }

  // ── Affiliate conversion attribution (non-blocking) ─────────────────
  // Check if this user was referred by an affiliate and record the conversion.
  // p._request is set by webhook handlers when available.
  try {
    const { recordAffiliateConversion, _emitMarketingEvent } =
      await import('../workers/affiliate-handler.mjs');
    const amountCents = Math.round(p.amount || 0);
    if (amountCents > 0) {
      recordAffiliateConversion(
        env,
        email,
        {
          eventType: p.purchaseType,
          plan: p.purchaseType === 'base' ? p.period || 'monthly' : p.purchaseType,
          amountCents,
          currency: p.currency || 'USD',
        },
        p._request
      ).catch((e) => log.warn('[Billing] Affiliate attribution failed:', e.message));
    }

    // Emit user.converted event to marketing worker
    _emitMarketingEvent(env, 'user.converted', {
      userId: email,
      purchaseType: p.purchaseType,
      plan: p.purchaseType === 'base' ? p.period || 'monthly' : p.purchaseType,
      amountCents,
      gateway: p.gateway,
    }).catch(() => {}); /* silent: marketing event bus */
  } catch {
    /* affiliate module not critical */
  }
}

// ══ Subscription & Credits — D1-backed (ACID) ══
// These adapter functions maintain the same (env, email) signature used by
// all consumers while delegating to the D1 credit-manager for ACID guarantees.

async function getSubscription(env, email) {
  if (!env.DB) {
    return null;
  }
  try {
    const row = await d1GetSubscription(env.DB, email);
    if (!row) {
      return null;
    }
    // Reconstruct the rich shape consumers expect by merging metadata
    let meta = {};
    try {
      meta = row.metadata ? JSON.parse(row.metadata) : {};
    } catch {
      meta = {};
    }
    return {
      plan: row.plan,
      status: row.status,
      activatedAt: row.activated_at ? new Date(row.activated_at * 1000).toISOString() : null,
      expiresAt: row.expires_at ? new Date(row.expires_at * 1000).toISOString() : null,
      creditLimit: row.credit_limit,
      stripeSubscriptionId: row.stripe_subscription_id,
      ...meta, // gateway, period, trialUsed, couponUsed, lastPayment, customerId, totalPayments, durationDays
    };
  } catch (err) {
    log.error('[Billing] D1 getSubscription failed:', err.message);
    return null;
  }
}

async function saveSubscription(env, email, data) {
  if (!env.DB) {
    return;
  }
  const plan = data.plan || PLAN_TIERS.FREE;
  const creditLimit = data.creditLimit || PLANS[plan]?.limits?.aiCredits || 0;
  const activatedAt = data.activatedAt
    ? Math.floor(new Date(data.activatedAt).getTime() / 1000)
    : Math.floor(Date.now() / 1000);
  const expiresAt = data.expiresAt ? Math.floor(new Date(data.expiresAt).getTime() / 1000) : null;

  // Store extra fields in metadata JSON column
  const {
    plan: _p,
    status: _s,
    activatedAt: _a,
    expiresAt: _e,
    creditLimit: _cl,
    stripeSubscriptionId: _si,
    ...meta
  } = data;

  await d1UpsertSubscription(env.DB, email, plan, creditLimit, {
    activatedAt,
    expiresAt,
    stripeSubscriptionId: data.customerId || data.stripeSubscriptionId || null,
    metadata: meta,
  });
}

async function checkSubscriptionStatus(env, email) {
  if (!email) {
    return { active: false, plan: PLAN_TIERS.FREE, subscription: null, credits: 0 };
  }

  const sub = await getSubscription(env, email);
  const credits = await getCredits(env, email);

  if (!sub) {
    return { active: false, plan: PLAN_TIERS.FREE, subscription: null, credits };
  }

  if (sub.expiresAt) {
    const expiry = new Date(sub.expiresAt);
    const now = new Date();
    const GRACE_PERIOD_DAYS = 7;
    const graceEnd = new Date(expiry.getTime() + GRACE_PERIOD_DAYS * TTL_MS.ONE_DAY);
    const inGracePeriod = expiry <= now && now < graceEnd;

    if (now >= graceEnd) {
      // Emit user.churned once per expiry (dedup via KV flag)
      try {
        const churnKey = `churned-emitted:${email}`;
        const alreadyEmitted = await env.KV_ANALYTICS.get(churnKey);
        if (!alreadyEmitted) {
          const { _emitMarketingEvent } = await import('../workers/affiliate-handler.mjs');
          const daysActive = sub.activatedAt
            ? Math.floor((expiry.getTime() - new Date(sub.activatedAt).getTime()) / TTL_MS.ONE_DAY)
            : 0;
          _emitMarketingEvent(env, 'user.churned', {
            userId: email,
            previousPlan: sub.plan,
            daysActive,
            lastActivity: sub.expiresAt,
          }).catch(() => {}); /* silent: marketing event bus */
          // Set flag for 30 days — won't re-emit on every status check
          await env.KV_ANALYTICS.put(churnKey, new Date().toISOString(), {
            expirationTtl: TTL.SESSION,
          });
        }
      } catch {
        /* churn emission non-critical */
      }
      return {
        active: false,
        plan: 'expired',
        subscription: { ...sub, status: 'expired' },
        expired: true,
        expiredAt: sub.expiresAt,
        credits,
      };
    }

    if (inGracePeriod) {
      const graceDaysLeft = Math.ceil((graceEnd.getTime() - now.getTime()) / TTL_MS.ONE_DAY);
      return {
        active: true,
        plan: sub.plan,
        period: sub.period,
        subscription: { ...sub, status: 'grace_period' },
        gracePeriod: true,
        graceDaysLeft,
        expiresAt: sub.expiresAt,
        graceEndsAt: graceEnd.toISOString(),
        credits,
      };
    }

    const remainingDays = Math.ceil((expiry.getTime() - now.getTime()) / TTL_MS.ONE_DAY);
    return {
      active: true,
      plan: sub.plan,
      period: sub.period,
      subscription: sub,
      remainingDays,
      expiresAt: sub.expiresAt,
      credits,
    };
  }

  const isActive = sub.status === 'active';
  return {
    active: isActive,
    plan: isActive ? sub.plan : PLAN_TIERS.FREE,
    subscription: sub,
    credits,
  };
}

// ── Credits (D1) ──

async function getCredits(env, email) {
  if (!env.DB) {
    return 0;
  }
  try {
    return await d1GetCredits(env.DB, email);
  } catch (err) {
    log.error('[Billing] D1 getCredits failed:', err.message);
    return 0;
  }
}

async function addCredits(env, email, amount, reason, description) {
  if (!env.DB) {
    return { balance: 0 };
  }
  const validTypes = ['purchase', 'consumption', 'refund', 'adjustment', 'trial_bonus'];
  const type = validTypes.includes(reason) ? reason : 'adjustment';
  try {
    // Ensure user has a balance row
    await d1InitCredits(env.DB, email, 0).catch((e) =>
      log.error('[Billing] D1 credit init failed:', e.message)
    );
    const result = await d1AddCredits(env.DB, email, amount, type, description || reason, {});
    return { balance: result.newBalance };
  } catch (err) {
    log.error('[Billing] D1 addCredits failed:', err.message);
    return { balance: 0 };
  }
}

/**
 * Consume AI credits. Returns { allowed, remaining } shape expected by ai-gate.
 */
async function consumeCredits(env, email, operation, opts = {}) {
  const cost = CREDIT_COSTS[operation] || 1;
  if (!env.DB) {
    return { allowed: false, balance: 0, cost, shortfall: cost };
  }

  try {
    // Ensure user has a balance row
    await d1InitCredits(env.DB, email, 0).catch((e) =>
      log.error('[Billing] D1 credit init failed:', e.message)
    );
    const requestId =
      typeof opts?.requestId === 'string' && opts.requestId.trim() ? opts.requestId.trim() : null;
    const idempotencyKey =
      typeof opts?.idempotencyKey === 'string' && opts.idempotencyKey.trim()
        ? opts.idempotencyKey.trim()
        : requestId;
    const metadata = {
      ...(requestId ? { requestId } : {}),
      ...(idempotencyKey ? { idempotencyKey } : {}),
    };

    const result = await d1ConsumeCredits(env.DB, email, cost, operation, metadata, env);
    if (!result.success) {
      return {
        allowed: false,
        balance: result.have || 0,
        cost,
        shortfall: result.need ? result.need - (result.have || 0) : cost,
      };
    }
    return { allowed: true, balance: result.newBalance, cost };
  } catch (err) {
    log.error('[Billing] D1 consumeCredits failed:', err.message);
    return { allowed: false, balance: 0, cost, shortfall: cost };
  }
}

// ── Audit log (D1 billing_events) ──

async function logPaymentEvent(env, email, eventType, details) {
  if (!env.DB) {
    return;
  }
  try {
    await logBillingEvent(env.DB, email, eventType, {
      amountCents: Math.round(details.amount || 0),
      currency: details.currency || 'USD',
      metadata: { ...details, email },
    });
  } catch (err) {
    log.error('[Billing] D1 logPaymentEvent failed:', err.message);
  }
}

// =====================================================================
// 6. GEO DETECTION
// =====================================================================

function detectCountry(request) {
  return (request.headers.get('cf-ipcountry') || 'US').toUpperCase();
}

function resolvePricingContext(request) {
  const url = new URL(request.url);
  const normalize = (value) => {
    if (typeof value !== 'string') {
      return null;
    }
    const cleaned = value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '');
    return cleaned || null;
  };

  return {
    stage: normalize(url.searchParams.get('stage') || request.headers.get('x-pricing-stage')),
    segment: normalize(url.searchParams.get('segment') || request.headers.get('x-pricing-segment')),
  };
}

function detectCurrency(request) {
  return detectCountry(request) === 'IN' ? 'INR' : 'USD';
}

function resolveRequestLocale(request) {
  return request?.headers?.get('accept-language')?.split(',')?.[0]?.trim()?.slice(0, 2) || 'en';
}

function getAvailableGateways(request, env) {
  const country = (request.headers.get('cf-ipcountry') || '').toUpperCase();
  const gateways = [];

  if (env.RAZORPAY_KEY_ID) {
    gateways.push({
      id: 'razorpay',
      name: country === 'IN' ? 'UPI / Cards / Netbanking' : 'Razorpay',
      icon: country === 'IN' ? '\uD83C\uDDEE\uD83C\uDDF3' : '\uD83C\uDFE6',
      desc:
        country === 'IN'
          ? 'GPay, PhonePe, Paytm, UPI, Cards, Netbanking'
          : 'Cards, UPI, Netbanking',
      recommended: country === 'IN',
    });
  }
  if (env.STRIPE_SECRET_KEY) {
    gateways.push({
      id: 'stripe',
      name: 'Credit / Debit Card',
      icon: '\uD83D\uDCB3',
      desc: 'Visa, MasterCard, Amex, Apple Pay, Google Pay',
      recommended: country !== 'IN',
    });
  }
  return gateways;
}

// =====================================================================
// 7. ROUTE HANDLERS
// =====================================================================

/**
 * Resolve the authenticated user's email for billing operations.
 * Prefers session-based auth (cookie → KV), falls back to OAuth token status.
 * @param {Request} request - HTTP request (for session cookie)
 * @param {Object} env - Worker env
 * @param {Object} tenant - Tenant context
 * @returns {Promise<string|null>} - User email or null
 */
async function getAuthEmail(request, env, tenant) {
  // Primary: session cookie (consistent with all /my/* routes)
  const sessionUser = await getSessionUser(request, env);
  if (sessionUser?.email) {
    return sessionUser.email;
  }

  // Fallback: OAuth token status (for edge cases where session expired but tokens exist)
  try {
    const { OAuthIntegration } = await import('../oauth/oauth-integration.mjs');
    const oauth = new OAuthIntegration(env, tenant);
    let token;
    try {
      token = await oauth.getAccessToken('gsc');
    } catch {
      token = null;
    }
    if (!token) {
      return null;
    }
    const status = await oauth.getStatus('gsc');
    return status?.userId || null;
  } catch {
    return null;
  }
}

/** GET /my/billing */
async function handleBillingPage(request, env, tenant) {
  const email = await getAuthEmail(request, env, tenant);
  if (!email) {
    return new Response(null, { status: 302, headers: { Location: '/my' } });
  }

  const countryCode = detectCountry(request);
  const pricingContext = resolvePricingContext(request);
  const pricing = await getLocalPricing(env, countryCode, pricingContext);
  const gateways = getAvailableGateways(request, env);
  const subStatus = await checkSubscriptionStatus(env, email);
  const siteUrl = new URL(request.url).searchParams.get('site') || '';
  const paymentResult = new URL(request.url).searchParams.get('payment') || '';
  const workerUrl = new URL(request.url).origin;
  const brand = resolveBrand(env, tenant);
  const billingResellerSummary = buildBillingResellerSummary(
    tenant?.config?.billingReseller || {},
    brand,
    null
  );

  logJourneyEvent(env, email, JOURNEY_EVENTS.BILLING_VIEWED, { page: '/my/billing' }).catch(
    () => {}
  ); /* silent: telemetry */

  const html = buildBillingPage({
    workerUrl,
    email,
    pricing,
    gateways,
    subStatus,
    siteUrl,
    paymentResult,
    brand,
    billingResellerSummary,
  });
  return new Response(html, {
    headers: { 'Content-Type': 'text/html', 'Cache-Control': 'private, no-cache' },
  });
}

/**
 * GET /pricing — Public pricing page (no auth required).
 * Reuses buildBillingPage with public-mode defaults: no email, no
 * subscription status, CTA buttons link to /my (sign-up flow).
 */
async function handlePricingPage(request, env, tenant) {
  const countryCode = detectCountry(request);
  const pricingContext = resolvePricingContext(request);
  const pricing = await getLocalPricing(env, countryCode, pricingContext);
  const workerUrl = new URL(request.url).origin;

  // In public mode, show both gateways as available (visitor hasn't chosen yet)
  const gateways = getAvailableGateways(request, env);
  const brand = resolveBrand(env, tenant);
  const billingResellerSummary = buildBillingResellerSummary(
    tenant?.config?.billingReseller || {},
    brand,
    null
  );

  const html = buildBillingPage({
    workerUrl,
    email: null, // No auth — public visitor
    pricing,
    gateways,
    subStatus: null, // No subscription info
    siteUrl: '',
    paymentResult: '',
    isPublic: true, // Signal to template for public-mode adjustments
    brand,
    billingResellerSummary,
  });
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html',
      'Cache-Control': 'public, max-age=300', // Cache for 5 minutes (pricing rarely changes)
    },
  });
}

/** POST /my/billing/checkout */
async function handleCheckout(request, env, tenant) {
  const locale = resolveRequestLocale(request);
  const email = await getAuthEmail(request, env, tenant);
  if (!email) {
    return jsonResp({ error: getMessage('NOT_AUTHENTICATED', {}, locale) }, 401);
  }

  let rawBody;
  try {
    rawBody = await request.json();
  } catch {
    return jsonResp({ error: getMessage('INVALID_JSON_BODY', {}, locale) }, 400);
  }
  const bodyResult = CheckoutBodySchema.safeParse(rawBody);
  if (!bodyResult.success) {
    return jsonResp(
      {
        error: getMessage('INVALID_CHECKOUT_REQUEST', {}, locale),
        details: bodyResult.error.flatten().fieldErrors,
      },
      400
    );
  }
  const { gateway, purchaseType, period, pack, tier, addons, coupon } = bodyResult.data;
  const countryCode = detectCountry(request);
  const pricingContext = resolvePricingContext(request);
  const pricing = await getLocalPricing(env, countryCode, pricingContext);
  const currency = pricing.currency;
  const returnUrl = `${new URL(request.url).origin}/my/billing`;
  const brand = resolveBrand(env, tenant);
  const billingResellerConfig = tenant?.config?.billingReseller || {};
  const partnerPricingPolicy = resolvePartnerPricingPolicy(billingResellerConfig, brand);
  const productName = brand.productName || PLATFORM_DEFAULTS.productName;

  // Resolve what's being bought
  let amount,
    itemName,
    itemDesc,
    durationDays = 0,
    credits = 0;

  if (purchaseType === 'trial') {
    amount = pricing.trial.amount;
    itemName = getMessage('CHECKOUT_ITEM_TRIAL', { productName }, locale);
    itemDesc = getMessage('CHECKOUT_DESC_TRIAL', { days: 14, credits: 20 }, locale);
    durationDays = 14;
    credits = 20;

    // Check if trial already used
    const sub = await getSubscription(env, email);
    if (sub?.trialUsed && !coupon) {
      return jsonResp({ error: getMessage('TRIAL_ALREADY_USED', {}, locale) }, 400);
    }
  } else if (purchaseType === 'tier') {
    // New tier-based purchase: starter/growth/pro × monthly/quarterly/annual
    const selectedTier = tier || PLAN_TIERS.STARTER;
    const selectedPeriod = period || 'monthly';
    const tierPricing = pricing.tiers?.[selectedTier]?.prices?.[selectedPeriod];
    if (!tierPricing) {
      return jsonResp(
        {
          error: getMessage(
            'INVALID_TIER_OR_PERIOD',
            { tier: selectedTier, period: selectedPeriod },
            locale
          ),
        },
        400
      );
    }
    if (selectedTier === PLAN_TIERS.FREE) {
      return jsonResp({ error: getMessage('FREE_TIER_NO_PAYMENT', {}, locale) }, 400);
    }

    amount = tierPricing.amount;
    durationDays = tierPricing.days;
    const tierName = pricing.tiers[selectedTier].name || selectedTier;
    itemName = `${tierName} (${selectedPeriod})`;
    itemDesc = `${tierPricing.months} month${tierPricing.months > 1 ? 's' : ''} ${tierName} access`;
  } else if (purchaseType === 'base') {
    // Legacy base plan purchase (backward compat)
    const periodConfig = PLANS.base.periods[period || 'monthly'];
    if (!periodConfig) {
      return jsonResp({ error: getMessage('INVALID_PERIOD', {}, locale) }, 400);
    }
    const pp = pricing.periods[period || 'monthly'];
    amount = pp.amount;
    durationDays = pp.days;
    itemName = getMessage(
      'CHECKOUT_ITEM_BASE',
      { productName, period: period || 'monthly' },
      locale
    );
    itemDesc = getMessage('CHECKOUT_DESC_BASE', { months: pp.months }, locale);
  } else if (purchaseType === 'credits') {
    const cpack = CREDIT_PACKS[pack || PLAN_TIERS.STARTER];
    if (!cpack) {
      return jsonResp({ error: getMessage('INVALID_CREDIT_PACK', {}, locale) }, 400);
    }
    const pp = pricing.creditPacks[pack || PLAN_TIERS.STARTER]?.pricing;
    amount = pp.amount;
    credits = cpack.credits;
    itemName = `AI Credits - ${cpack.name}`;
    itemDesc = `${cpack.credits} AI credits`;
  } else {
    return jsonResp({ error: getMessage('INVALID_PURCHASE_TYPE', {}, locale) }, 400);
  }

  // Apply coupon
  let couponData = null;
  if (coupon) {
    const result = await validateCoupon(env, coupon, purchaseType, period);
    if (!result.valid) {
      return jsonResp({ error: result.error }, 400);
    }
    couponData = result.coupon;
    amount = applyCouponToAmount(couponData, amount);
    // Bonus credits handled in fulfilment
  }

  // Minimum amount check (Razorpay requires min 100 paise = ₹1, Stripe min 50 cents)
  const minAmount = MIN_AMOUNTS[currency] || 50;

  // If amount is 0 (100% coupon), fulfil directly without payment
  if (amount === 0) {
    await fulfillPurchase(env, email, {
      purchaseType,
      tier,
      period,
      durationDays,
      credits,
      coupon: coupon?.toUpperCase(),
      gateway: 'coupon',
      paymentId: `coupon_${Date.now().toString(36)}`,
      amount: 0,
      currency,
    });
    return jsonResp({
      gateway: 'coupon',
      fulfilled: true,
      message: getMessage('ACTIVATED_WITH_COUPON', {}, locale),
    });
  }

  // Reject sub-minimum amounts (coupon discount too large but not 100%)
  if (amount > 0 && amount < minAmount) {
    return jsonResp(
      {
        error: getMessage('AMOUNT_BELOW_MINIMUM', { amount, minimum: minAmount, currency }, locale),
      },
      400
    );
  }

  const partnerPricingActuals = {
    seats: partnerPricingPolicy.seatCount || 1,
    usage: {
      aiCalls: purchaseType === 'credits' ? credits : 0,
      totalUnits: purchaseType === 'credits' ? credits : 1,
    },
  };
  const partnerInvoiceQuote = computePartnerInvoiceAmount(
    partnerPricingPolicy,
    partnerPricingActuals
  );

  // Persist partner-facing quote line items for billing audit/reconciliation in D1.
  await logPaymentEvent(env, email, 'partner_pricing_quote', {
    amount,
    currency,
    purchaseType,
    pricingModel: partnerPricingPolicy.pricingModel,
    quoteSubtotalCents: partnerInvoiceQuote.subtotalCents,
    quoteLineItems: partnerInvoiceQuote.lineItems,
  }).catch(() => {
    // Non-fatal: checkout must proceed even when audit logging fails.
  });

  const metadata = {
    user_email: email,
    purchase_type: purchaseType,
    tier: tier || '',
    period: period || '',
    duration_days: String(durationDays),
    credits: String(credits),
    coupon: coupon?.toUpperCase() || '',
  };

  const billing = createBillingAdapter(env);

  try {
    if (gateway === 'razorpay') {
      const order = await createRazorpayOrder(env, {
        email,
        purchaseType,
        itemId: tier || period || pack,
        period,
        amount,
        currency,
        couponCode: coupon?.toUpperCase(),
        durationDays,
        credits,
        tier,
      });
      return jsonResp({
        gateway: 'razorpay',
        orderId: order.id,
        keyId: env.RAZORPAY_KEY_ID,
        amount: order.amount,
        currency: order.currency,
        name: itemName,
        description: itemDesc,
        email,
        purchaseType,
        tier,
        period,
        credits,
        durationDays,
      });
    } else {
      const session = await billing.createCheckoutSession({
        email,
        amount,
        currency: currency.toLowerCase(),
        name: itemName,
        description: itemDesc,
        metadata,
        returnUrl,
      });
      return jsonResp({ gateway: 'stripe', checkoutUrl: session.url, sessionId: session.id });
    }
  } catch (error) {
    if (error instanceof CircuitOpenError) {
      log.warn('[Checkout] Payment gateway circuit open:', error.circuitName);
      return jsonResp({ error: getMessage('PAYMENT_TEMPORARILY_UNAVAILABLE', {}, locale) }, 503);
    }
    log.error('[Checkout] Error:', error);
    return jsonResp({ error: error.message }, 500);
  }
}

/** POST /my/billing/verify — Razorpay client-side payment verification */
async function handlePaymentVerify(request, env, tenant) {
  const locale = resolveRequestLocale(request);
  const email = await getAuthEmail(request, env, tenant);
  if (!email) {
    return jsonResp({ error: getMessage('NOT_AUTHENTICATED', {}, locale) }, 401);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResp({ error: getMessage('INVALID_JSON_BODY', {}, locale) }, 400);
  }
  const {
    razorpay_order_id,
    razorpay_payment_id,
    razorpay_signature,
    purchaseType,
    period,
    credits,
    durationDays,
    coupon,
  } = body;

  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return jsonResp({ error: getMessage('MISSING_VERIFICATION_FIELDS', {}, locale) }, 400);
  }

  const valid = await verifyRazorpayPayment(
    razorpay_order_id,
    razorpay_payment_id,
    razorpay_signature,
    env.RAZORPAY_KEY_SECRET
  );
  if (!valid) {
    return jsonResp({ error: getMessage('PAYMENT_VERIFICATION_FAILED', {}, locale) }, 400);
  }

  // Fetch authoritative amount from the Razorpay order (never trust client-provided amount)
  let orderAmount = 0;
  let orderCurrency = 'INR';
  try {
    const auth = btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`);
    const orderResp = await fetch(`${PAYMENT_URLS.RAZORPAY_API}/orders/${razorpay_order_id}`, {
      headers: { Authorization: `Basic ${auth}` },
    });
    if (orderResp.ok) {
      const orderData = await orderResp.json();
      orderAmount = orderData.amount || 0;
      orderCurrency = orderData.currency || 'INR';
    }
  } catch {
    /* order fetch failed — proceed with 0, webhook will correct */
  }

  // Fulfil immediately (webhook may also fire — fulfilment is idempotent via KV)
  await fulfillPurchase(env, email, {
    purchaseType,
    period,
    durationDays: parseInt(durationDays || '0', 10),
    credits: parseInt(credits || '0', 10),
    coupon,
    gateway: 'razorpay',
    paymentId: razorpay_payment_id,
    orderId: razorpay_order_id,
    amount: orderAmount,
    currency: orderCurrency,
  });

  return jsonResp({ verified: true, purchaseType });
}

/** POST /my/billing/portal — Stripe management portal */
async function handlePortal(request, env, tenant) {
  const locale = resolveRequestLocale(request);
  const email = await getAuthEmail(request, env, tenant);
  if (!email) {
    return jsonResp({ error: getMessage('NOT_AUTHENTICATED', {}, locale) }, 401);
  }

  const brand = resolveBrand(env, tenant);
  const billingPortalDescriptor = resolveBillingPortalDescriptor(
    tenant?.config?.billingReseller || {},
    brand
  );

  if (billingPortalDescriptor.portalMode === 'external') {
    if (!billingPortalDescriptor.ready) {
      const supportEmail = billingPortalDescriptor.supportEmail || brand.supportEmail || '';
      const supportHint = supportEmail ? ` Contact ${supportEmail}.` : '';
      return jsonResp({ error: `Portal configuration incomplete.${supportHint}`.trim() }, 409);
    }
    return jsonResp({
      portalUrl: billingPortalDescriptor.portalUrl,
      mode: 'external',
      supportEmail: billingPortalDescriptor.supportEmail || null,
    });
  }

  if (billingPortalDescriptor.portalMode === 'manual') {
    const supportEmail = billingPortalDescriptor.supportEmail || brand.supportEmail || '';
    const supportHint = supportEmail ? ` Contact ${supportEmail}.` : '';
    return jsonResp({ error: `Portal configuration incomplete.${supportHint}`.trim() }, 409);
  }

  const sub = await getSubscription(env, email);
  if (!sub?.customerId || sub.gateway !== 'stripe') {
    return jsonResp({ error: getMessage('NO_STRIPE_PAYMENT_FOUND', {}, locale) }, 404);
  }

  const stripeKey = env.STRIPE_SECRET_KEY;
  if (!stripeKey) {
    return jsonResp({ error: getMessage('STRIPE_NOT_CONFIGURED', {}, locale) }, 500);
  }

  const billing = createBillingAdapter(env);
  const returnUrl = `${new URL(request.url).origin}/my/billing`;
  let data;
  try {
    data = await billing.createPortalSession({ customerId: sub.customerId, returnUrl });
  } catch (error) {
    return jsonResp(
      { error: error.message || getMessage('PORTAL_CREATION_FAILED', {}, locale) },
      500
    );
  }
  return jsonResp({ portalUrl: data.url });
}

/** POST /my/billing/coupon — Validate coupon (AJAX) */
async function handleCouponValidate(request, env, tenant) {
  const locale = resolveRequestLocale(request);
  const email = await getAuthEmail(request, env, tenant);
  if (!email) {
    return jsonResp({ error: getMessage('NOT_AUTHENTICATED', {}, locale) }, 401);
  }

  let couponBody;
  try {
    couponBody = await request.json();
  } catch {
    return jsonResp({ error: getMessage('INVALID_JSON_BODY', {}, locale) }, 400);
  }
  const { code, purchaseType, period } = couponBody;
  if (!code) {
    return jsonResp({ error: getMessage('NO_CODE_PROVIDED', {}, locale) }, 400);
  }

  const result = await validateCoupon(env, code.toUpperCase(), purchaseType, period);
  if (!result.valid) {
    return jsonResp({ valid: false, error: result.error });
  }

  const c = result.coupon;
  return jsonResp({
    valid: true,
    code: code.toUpperCase(),
    type: c.type,
    value: c.value,
    description: c.description,
    // Show what happens when applied
    effect:
      c.type === 'percent_off'
        ? `${c.value}% off`
        : c.type === 'bonus_credits'
          ? `+${c.value} bonus credits`
          : c.description,
  });
}

/** GET /api/billing/status — JSON subscription + credits status */
async function handleBillingStatus(request, env, tenant) {
  const locale = resolveRequestLocale(request);
  const email = await getAuthEmail(request, env, tenant);
  if (!email) {
    return jsonResp({ error: getMessage('NOT_AUTHENTICATED', {}, locale) }, 401);
  }

  const ss = await checkSubscriptionStatus(env, email);
  const creds = await getCredits(env, email);

  // Map current plan to new tier model
  const migrated = migrateOldPlan(ss.plan, ss.period || 'monthly');

  return jsonResp({
    email,
    plan: ss.plan,
    period: ss.period || null,
    active: ss.active,
    gateway: ss.subscription?.gateway || null,
    remainingDays: ss.remainingDays || 0,
    expiresAt: ss.expiresAt || null,
    expired: ss.expired || false,
    credits: {
      balance: creds?.balance || 0,
      totalPurchased: creds?.totalPurchased || 0,
      totalUsed: creds?.totalUsed || 0,
      lastTopUp: creds?.lastTopUp || null,
    },
    trialUsed: ss.subscription?.trialUsed || false,
    // New tier model overlay
    tier: {
      id: migrated.tier,
      name: TIERS[migrated.tier]?.name || 'Explorer',
      billingModel: migrated.billingModel,
      limits: TIERS[migrated.tier]?.limits || TIERS.free.limits,
    },
  });
}

/**
 * GET /api/billing/tiers — Return available tiers, add-ons, and pricing.
 * Used by the billing page to render the new tier-based pricing UI.
 */
async function handleTierInfo(request, env, tenant) {
  const tiers = Object.entries(TIERS).map(([id, t]) => ({
    id,
    name: t.name,
    tagline: t.tagline,
    monthlyUSD: t.monthlyUSD,
    badge: t.badge || null,
    limits: t.limits,
    prepaid: {
      monthly: computePrepaidPrice(id, 'monthly'),
      quarterly: computePrepaidPrice(id, 'quarterly'),
      annual: computePrepaidPrice(id, 'annual'),
    },
  }));

  const postpaid = {
    baseFees: POSTPAID.baseFee,
    unitPrices: POSTPAID.unitPrices,
    spendCaps: POSTPAID.spendCaps,
  };

  const addons = {
    integrations: Object.values(ADDONS.integrations),
    features: Object.values(ADDONS.features),
    bundles: Object.values(ADDONS.bundles),
  };

  const trial = TRIAL;

  return jsonResp({ tiers, postpaid, addons, trial });
}

// =====================================================================
// 9. HELPERS
// =====================================================================

function constantTimeEqual(a, b) {
  if (a.length !== b.length) {
    return false;
  }
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

// jsonResp imported from ../utils/api-envelope.mjs

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// =====================================================================
// 10. EXPORTS
// =====================================================================

export {
  PLANS,
  CREDIT_PACKS,
  CREDIT_COSTS,
  INTEGRATIONS,
  TIERS,
  ADDONS,
  handleBillingPage,
  handlePricingPage,
  handleCheckout,
  handlePaymentVerify,
  handleCouponValidate,
  handlePortal,
  handleStripeWebhook,
  handleRazorpayWebhook,
  handleBillingStatus,
  handleTierInfo,
  checkSubscriptionStatus,
  getCredits,
  consumeCredits,
  addCredits,
  getLocalPricing,
  fulfillPurchase,
  getSubscription,
  saveSubscription,
};
