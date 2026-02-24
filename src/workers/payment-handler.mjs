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
  PLANS, CREDIT_PACKS, CREDIT_COSTS, INTEGRATIONS, COUPONS,
  BASE_PRICES_USD, MIN_AMOUNTS, CURRENCY_CONFIG,
  getLocalPricing, validateCoupon, recordCouponUsage, applyCouponToAmount,
} from './pricing-config.mjs';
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

// ── Webhook payload validation schemas ────────────────────────────────────
const RazorpayNotesSchema = z.object({
  user_email: z.string().email(),
  purchase_type: z.enum(['trial', 'base', 'credits']),
  period: z.string().optional().default(''),
  duration_days: z.string().optional().default('0'),
  credits: z.string().optional().default('0'),
  coupon: z.string().optional().default(''),
}).passthrough();

const StripeMetadataSchema = z.object({
  user_email: z.string().email(),
  purchase_type: z.enum(['trial', 'base', 'credits']),
  period: z.string().optional().default(''),
  duration_days: z.string().optional().default('0'),
  credits: z.string().optional().default('0'),
  coupon: z.string().optional().default(''),
}).passthrough();

const CheckoutBodySchema = z.object({
  gateway: z.enum(['razorpay', 'stripe']).default('razorpay'),
  purchaseType: z.enum(['trial', 'base', 'credits']),
  period: z.string().optional(),
  pack: z.string().optional(),
  coupon: z.string().optional(),
});
// 3. RAZORPAY GATEWAY (Order-based — no Plan ID needed)
// =====================================================================

async function createRazorpayOrder(env, { email, purchaseType, itemId, period, amount, currency, couponCode, durationDays, credits }) {
  const keyId = env.RAZORPAY_KEY_ID;
  const keySecret = env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) throw new Error('Razorpay is not configured.');

  const auth = btoa(`${keyId}:${keySecret}`);
  const receipt = `${purchaseType}_${Date.now().toString(36)}`;

  const resp = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { 'Authorization': `Basic ${auth}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      amount,
      currency: currency.toUpperCase(),
      receipt,
      notes: {
        user_email: email,
        purchase_type: purchaseType,     // 'trial' | 'base' | 'credits'
        item_id: itemId || '',           // period for base, pack for credits
        period: period || '',
        duration_days: String(durationDays || 0),
        credits: String(credits || 0),
        coupon: couponCode || '',
        source: 'visibility-cockpit',
      },
    }),
  });

  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    console.error('[Razorpay] Order error:', JSON.stringify(err));
    throw new Error(err?.error?.description || 'Failed to create payment order');
  }

  return resp.json();
}

async function verifyRazorpayPayment(orderId, paymentId, signature, keySecret) {
  const body = `${orderId}|${paymentId}`;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(keySecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  const expected = Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');
  return constantTimeEqual(expected, signature);
}

async function verifyRazorpayWebhookSignature(payload, signature, secret) {
  if (!signature || !secret) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  const expected = Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');
  return constantTimeEqual(expected, signature);
}

async function handleRazorpayWebhook(request, env) {
  const payload = await request.text();
  const signature = request.headers.get('x-razorpay-signature');

  if (env.RAZORPAY_WEBHOOK_SECRET) {
    const valid = await verifyRazorpayWebhookSignature(payload, signature, env.RAZORPAY_WEBHOOK_SECRET);
    if (!valid) { console.warn('[RZP Webhook] Invalid signature'); return jsonResp({ error: 'Invalid signature' }, 400); }
  }

  let event;
  try { event = JSON.parse(payload); } catch { return jsonResp({ error: 'Invalid JSON' }, 400); }
  console.log(`[RZP Webhook] ${event.event}`);

  const payment = event.payload?.payment?.entity;
  const order   = event.payload?.order?.entity;

  switch (event.event) {
    case 'payment.captured': {
      const notesResult = RazorpayNotesSchema.safeParse(payment?.notes);
      if (!notesResult.success) {
        console.warn('[RZP Webhook] Invalid payment notes:', notesResult.error.flatten());
        break;
      }
      const notes = notesResult.data;
      const email = notes.user_email;
      await fulfillPurchase(env, email, {
        purchaseType: notes.purchase_type,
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
      if (failEmail.success) await logPaymentEvent(env, failEmail.data, 'payment_failed', { gateway: 'razorpay', paymentId: payment?.id, error: payment?.error_description });
      break;
    }
    case 'order.paid': {
      const orderNotesResult = RazorpayNotesSchema.safeParse(order?.notes);
      if (!orderNotesResult.success) {
        console.warn('[RZP Webhook] Invalid order notes:', orderNotesResult.error.flatten());
        break;
      }
      const notes = orderNotesResult.data;
      const email = notes.user_email;
      await fulfillPurchase(env, email, {
        purchaseType: notes.purchase_type,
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
      console.log(`[RZP Webhook] Unhandled: ${event.event}`);
  }

  return jsonResp({ received: true });
}


// =====================================================================
// 4. STRIPE GATEWAY
// =====================================================================

async function createStripeCheckout(env, { email, amount, currency, name, description, metadata, returnUrl }) {
  const stripeKey = env.STRIPE_SECRET_KEY;
  if (!stripeKey) throw new Error('Stripe is not configured. Set STRIPE_SECRET_KEY secret.');

  const body = [
    'mode=payment',
    `customer_email=${encodeURIComponent(email)}`,
    `line_items[0][price_data][currency]=${currency}`,
    `line_items[0][price_data][unit_amount]=${amount}`,
    `line_items[0][price_data][product_data][name]=${encodeURIComponent(name)}`,
    `line_items[0][quantity]=1`,
    `success_url=${encodeURIComponent(returnUrl + '?payment=success')}`,
    `cancel_url=${encodeURIComponent(returnUrl + '?payment=cancelled')}`,
    ...Object.entries(metadata).map(([k, v]) => `metadata[${k}]=${encodeURIComponent(v)}`),
  ].join('&');

  const resp = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${stripeKey}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    console.error('[Stripe] Checkout error:', JSON.stringify(err));
    throw new Error(err?.error?.message || 'Failed to create checkout session');
  }
  return resp.json();
}

async function verifyStripeSignature(payload, signature, secret) {
  if (!signature || !secret) return false;
  const parts = {};
  for (const item of signature.split(',')) { const [k, v] = item.split('='); parts[k] = v; }
  if (!parts.t || !parts.v1) return false;

  const signedPayload = `${parts.t}.${payload}`;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signedPayload));
  const expected = Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');

  if (Math.abs(Math.floor(Date.now() / 1000) - parseInt(parts.t)) > 300) return false;
  return constantTimeEqual(expected, parts.v1);
}

async function handleStripeWebhook(request, env) {
  const payload = await request.text();
  const signature = request.headers.get('stripe-signature');

  if (env.STRIPE_WEBHOOK_SECRET) {
    const valid = await verifyStripeSignature(payload, signature, env.STRIPE_WEBHOOK_SECRET);
    if (!valid) { console.warn('[Stripe Webhook] Invalid sig'); return jsonResp({ error: 'Invalid signature' }, 400); }
  }

  let event;
  try { event = JSON.parse(payload); } catch { return jsonResp({ error: 'Invalid JSON' }, 400); }
  console.log(`[Stripe Webhook] ${event.type}`);

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;
    const metaResult = StripeMetadataSchema.safeParse(
      session.metadata?.user_email
        ? session.metadata
        : { ...session.metadata, user_email: session.customer_email }
    );
    if (!metaResult.success) {
      console.warn('[Stripe Webhook] Invalid session metadata:', metaResult.error.flatten());
      return jsonResp({ received: true });
    }
    const meta = metaResult.data;
    await fulfillPurchase(env, meta.user_email, {
      purchaseType: meta.purchase_type,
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
      if (sub?.trialUsed && !p.coupon) { console.log(`[Billing] Trial already used by ${email}`); return; }

      const durationDays = p.durationDays || 14;
      const expiresAt = new Date(now.getTime() + durationDays * 86400000);

      await saveSubscription(env, email, {
        plan: 'trial',
        status: 'active',
        gateway: p.gateway,
        activatedAt: now.toISOString(),
        expiresAt: expiresAt.toISOString(),
        durationDays,
        trialUsed: true,
        couponUsed: p.coupon || null,
        lastPayment: { id: p.paymentId || p.orderId, amount: p.amount, currency: p.currency, method: p.method, paidAt: now.toISOString() },
        customerId: p.customerId || null,
        totalPayments: (sub?.totalPayments || 0) + 1,
        updatedAt: now.toISOString(),
      });

      // Give bonus credits
      const bonusCredits = PLANS.trial.limits.aiCredits || 20;
      await addCredits(env, email, bonusCredits, 'trial_bonus', `Trial activation + ${bonusCredits} credits`);
      if (p.coupon) await recordCouponUsage(env, p.coupon, email);
      console.log(`[Billing] Trial activated for ${email} (${durationDays}d, +${bonusCredits} credits)`);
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
        if (existing > now) startFrom = existing;
      }
      const expiresAt = new Date(startFrom.getTime() + durationDays * 86400000);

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
        lastPayment: { id: p.paymentId || p.orderId, amount: p.amount, currency: p.currency, method: p.method, paidAt: now.toISOString() },
        customerId: p.customerId || sub?.customerId || null,
        totalPayments: (sub?.totalPayments || 0) + 1,
        updatedAt: now.toISOString(),
      });
      if (p.coupon) await recordCouponUsage(env, p.coupon, email);
      console.log(`[Billing] Base plan (${p.period}) activated for ${email}, expires ${expiresAt.toISOString()}`);
      break;
    }

    case 'credits': {
      const pack = CREDIT_PACKS[p.credits ? Object.keys(CREDIT_PACKS).find(k => CREDIT_PACKS[k].credits === p.credits) : 'starter'];
      let creditsToAdd = p.credits || pack?.credits || 50;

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

      await addCredits(env, email, creditsToAdd, 'purchase', `Bought ${p.credits || pack?.credits || 50} credits${bonusCredits ? ` + ${bonusCredits} bonus` : ''}`);
      await logPaymentEvent(env, email, 'credits_purchased', {
        gateway: p.gateway, paymentId: p.paymentId || p.orderId,
        amount: p.amount, currency: p.currency, credits: creditsToAdd,
      });
      console.log(`[Billing] ${creditsToAdd} credits added for ${email}`);
      break;
    }

    default:
      console.warn(`[Billing] Unknown purchase type: ${p.purchaseType}`);
  }
}

// ══ Subscription & Credits — D1-backed (ACID) ══
// These adapter functions maintain the same (env, email) signature used by
// all consumers while delegating to the D1 credit-manager for ACID guarantees.

async function getSubscription(env, email) {
  if (!env.DB) return null;
  try {
    const row = await d1GetSubscription(env.DB, email);
    if (!row) return null;
    // Reconstruct the rich shape consumers expect by merging metadata
    const meta = row.metadata ? JSON.parse(row.metadata) : {};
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
    console.error('[Billing] D1 getSubscription failed:', err.message);
    return null;
  }
}

async function saveSubscription(env, email, data) {
  if (!env.DB) return;
  const plan = data.plan || 'free';
  const creditLimit = data.creditLimit || PLANS[plan]?.limits?.aiCredits || 0;
  const activatedAt = data.activatedAt ? Math.floor(new Date(data.activatedAt).getTime() / 1000) : Math.floor(Date.now() / 1000);
  const expiresAt = data.expiresAt ? Math.floor(new Date(data.expiresAt).getTime() / 1000) : null;

  // Store extra fields in metadata JSON column
  const { plan: _p, status: _s, activatedAt: _a, expiresAt: _e, creditLimit: _cl, stripeSubscriptionId: _si, ...meta } = data;

  await d1UpsertSubscription(env.DB, email, plan, creditLimit, {
    activatedAt,
    expiresAt,
    stripeSubscriptionId: data.customerId || data.stripeSubscriptionId || null,
    metadata: meta,
  });
}

async function checkSubscriptionStatus(env, email) {
  if (!email) return { active: false, plan: 'free', subscription: null, credits: 0 };

  const sub = await getSubscription(env, email);
  const credits = await getCredits(env, email);

  if (!sub) return { active: false, plan: 'free', subscription: null, credits };

  if (sub.expiresAt) {
    const expiry = new Date(sub.expiresAt);
    const now = new Date();
    if (expiry <= now) {
      return { active: false, plan: 'expired', subscription: { ...sub, status: 'expired' }, expired: true, expiredAt: sub.expiresAt, credits };
    }
    const remainingDays = Math.ceil((expiry.getTime() - now.getTime()) / 86400000);
    return { active: true, plan: sub.plan, period: sub.period, subscription: sub, remainingDays, expiresAt: sub.expiresAt, credits };
  }

  const isActive = sub.status === 'active';
  return { active: isActive, plan: isActive ? sub.plan : 'free', subscription: sub, credits };
}

// ── Credits (D1) ──

async function getCredits(env, email) {
  if (!env.DB) return 0;
  try {
    return await d1GetCredits(env.DB, email);
  } catch (err) {
    console.error('[Billing] D1 getCredits failed:', err.message);
    return 0;
  }
}

async function addCredits(env, email, amount, reason, description) {
  if (!env.DB) return { balance: 0 };
  const validTypes = ['purchase', 'consumption', 'refund', 'adjustment', 'trial_bonus'];
  const type = validTypes.includes(reason) ? reason : 'adjustment';
  try {
    // Ensure user has a balance row
    await d1InitCredits(env.DB, email, 0).catch(() => {});
    const result = await d1AddCredits(env.DB, email, amount, type, description || reason, {});
    return { balance: result.newBalance };
  } catch (err) {
    console.error('[Billing] D1 addCredits failed:', err.message);
    return { balance: 0 };
  }
}

/**
 * Consume AI credits. Returns { allowed, remaining } shape expected by ai-gate.
 */
async function consumeCredits(env, email, operation) {
  const cost = CREDIT_COSTS[operation] || 1;
  if (!env.DB) return { allowed: false, balance: 0, cost, shortfall: cost };

  try {
    // Ensure user has a balance row
    await d1InitCredits(env.DB, email, 0).catch(() => {});
    const result = await d1ConsumeCredits(env.DB, email, cost, operation, {});
    if (!result.success) {
      return { allowed: false, balance: result.have || 0, cost, shortfall: result.need ? result.need - (result.have || 0) : cost };
    }
    return { allowed: true, balance: result.newBalance, cost };
  } catch (err) {
    console.error('[Billing] D1 consumeCredits failed:', err.message);
    return { allowed: false, balance: 0, cost, shortfall: cost };
  }
}

// ── Audit log (D1 billing_events) ──

async function logPaymentEvent(env, email, eventType, details) {
  if (!env.DB) return;
  try {
    await logBillingEvent(env.DB, email, eventType, {
      amountCents: details.amount ? Math.round(details.amount * 100) : 0,
      currency: details.currency || 'USD',
      metadata: { ...details, email },
    });
  } catch (err) {
    console.error('[Billing] D1 logPaymentEvent failed:', err.message);
  }
}


// =====================================================================
// 6. GEO DETECTION
// =====================================================================

function detectCountry(request) {
  return (request.headers.get('cf-ipcountry') || 'US').toUpperCase();
}

function detectCurrency(request) {
  return detectCountry(request) === 'IN' ? 'INR' : 'USD';
}

function getAvailableGateways(request, env) {
  const country = (request.headers.get('cf-ipcountry') || '').toUpperCase();
  const gateways = [];

  if (env.RAZORPAY_KEY_ID) {
    gateways.push({
      id: 'razorpay',
      name: country === 'IN' ? 'UPI / Cards / Netbanking' : 'Razorpay',
      icon: country === 'IN' ? '\uD83C\uDDEE\uD83C\uDDF3' : '\uD83C\uDFE6',
      desc: country === 'IN' ? 'GPay, PhonePe, Paytm, UPI, Cards, Netbanking' : 'Cards, UPI, Netbanking',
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

async function getAuthEmail(env, tenant) {
  const { OAuthIntegration } = await import('../oauth/oauth-integration.mjs');
  const oauth = new OAuthIntegration(env, tenant);
  let token;
  try { token = await oauth.getAccessToken('gsc'); } catch { token = null; }
  if (!token) return null;
  const status = await oauth.getStatus('gsc');
  return status?.userId || null;
}


/** GET /my/billing */
async function handleBillingPage(request, env, tenant) {
  const email = await getAuthEmail(env, tenant);
  if (!email) return new Response(null, { status: 302, headers: { 'Location': '/my' } });

  const countryCode = detectCountry(request);
  const pricing = await getLocalPricing(env, countryCode);
  const gateways = getAvailableGateways(request, env);
  const subStatus = await checkSubscriptionStatus(env, email);
  const siteUrl = new URL(request.url).searchParams.get('site') || '';
  const paymentResult = new URL(request.url).searchParams.get('payment') || '';
  const workerUrl = new URL(request.url).origin;

  const html = buildBillingPage({ workerUrl, email, pricing, gateways, subStatus, siteUrl, paymentResult });
  return new Response(html, { headers: { 'Content-Type': 'text/html', 'Cache-Control': 'private, no-cache' } });
}


/** POST /my/billing/checkout */
async function handleCheckout(request, env, tenant) {
  const email = await getAuthEmail(env, tenant);
  if (!email) return jsonResp({ error: 'Not authenticated' }, 401);

  let rawBody;
  try { rawBody = await request.json(); } catch { return jsonResp({ error: 'Invalid JSON body' }, 400); }
  const bodyResult = CheckoutBodySchema.safeParse(rawBody);
  if (!bodyResult.success) {
    return jsonResp({ error: 'Invalid checkout request', details: bodyResult.error.flatten().fieldErrors }, 400);
  }
  const { gateway, purchaseType, period, pack, coupon } = bodyResult.data;
  const countryCode = detectCountry(request);
  const pricing = await getLocalPricing(env, countryCode);
  const currency = pricing.currency;
  const returnUrl = `${new URL(request.url).origin}/my/billing`;

  // Resolve what's being bought
  let amount, itemName, itemDesc, durationDays = 0, credits = 0, metadata;

  if (purchaseType === 'trial') {
    amount = pricing.trial.amount;
    itemName = 'Cockpit Trial';
    itemDesc = '14-day trial + 20 AI credits';
    durationDays = 14;
    credits = 20;

    // Check if trial already used
    const sub = await getSubscription(env, email);
    if (sub?.trialUsed && !coupon) return jsonResp({ error: 'Trial already used. Choose a plan instead.' }, 400);

  } else if (purchaseType === 'base') {
    const periodConfig = PLANS.base.periods[period || 'monthly'];
    if (!periodConfig) return jsonResp({ error: 'Invalid period' }, 400);
    const pp = pricing.periods[period || 'monthly'];
    amount = pp.amount;
    durationDays = pp.days;
    itemName = `Cockpit Pro (${period || 'monthly'})`;
    itemDesc = `${pp.months} month${pp.months > 1 ? 's' : ''} cockpit access`;

  } else if (purchaseType === 'credits') {
    const cpack = CREDIT_PACKS[pack || 'starter'];
    if (!cpack) return jsonResp({ error: 'Invalid credit pack' }, 400);
    const pp = pricing.creditPacks[pack || 'starter']?.pricing;
    amount = pp.amount;
    credits = cpack.credits;
    itemName = `AI Credits - ${cpack.name}`;
    itemDesc = `${cpack.credits} AI credits`;

  } else {
    return jsonResp({ error: 'Invalid purchaseType. Use: trial, base, or credits' }, 400);
  }

  // Apply coupon
  let couponData = null;
  if (coupon) {
    const result = await validateCoupon(env, coupon, purchaseType, period);
    if (!result.valid) return jsonResp({ error: result.error }, 400);
    couponData = result.coupon;
    amount = applyCouponToAmount(couponData, amount);
    // Bonus credits handled in fulfilment
  }

  // Minimum amount check (Razorpay requires min 100 paise = ₹1, Stripe min 50 cents)
    const minAmount = MIN_AMOUNTS[currency] || 50;

  // If amount is 0 (100% coupon), fulfil directly without payment
  if (amount === 0) {
    await fulfillPurchase(env, email, {
      purchaseType, period, durationDays, credits,
      coupon: coupon?.toUpperCase(),
      gateway: 'coupon', paymentId: `coupon_${Date.now().toString(36)}`,
      amount: 0, currency,
    });
    return jsonResp({ gateway: 'coupon', fulfilled: true, message: 'Activated with coupon!' });
  }

  metadata = {
    user_email: email,
    purchase_type: purchaseType,
    period: period || '',
    duration_days: String(durationDays),
    credits: String(credits),
    coupon: coupon?.toUpperCase() || '',
  };

  try {
    if (gateway === 'razorpay') {
      const order = await createRazorpayOrder(env, { email, purchaseType, itemId: period || pack, period, amount, currency, couponCode: coupon?.toUpperCase(), durationDays, credits });
      return jsonResp({
        gateway: 'razorpay',
        orderId: order.id,
        keyId: env.RAZORPAY_KEY_ID,
        amount: order.amount,
        currency: order.currency,
        name: itemName,
        description: itemDesc,
        email,
        purchaseType, period, credits, durationDays,
      });
    } else {
      const session = await createStripeCheckout(env, { email, amount, currency: currency.toLowerCase(), name: itemName, description: itemDesc, metadata, returnUrl });
      return jsonResp({ gateway: 'stripe', checkoutUrl: session.url, sessionId: session.id });
    }
  } catch (error) {
    console.error('[Checkout] Error:', error);
    return jsonResp({ error: error.message }, 500);
  }
}


/** POST /my/billing/verify — Razorpay client-side payment verification */
async function handlePaymentVerify(request, env, tenant) {
  const email = await getAuthEmail(env, tenant);
  if (!email) return jsonResp({ error: 'Not authenticated' }, 401);

  const body = await request.json();
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature, purchaseType, period, credits, durationDays, coupon } = body;

  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return jsonResp({ error: 'Missing verification fields' }, 400);
  }

  const valid = await verifyRazorpayPayment(razorpay_order_id, razorpay_payment_id, razorpay_signature, env.RAZORPAY_KEY_SECRET);
  if (!valid) return jsonResp({ error: 'Payment verification failed' }, 400);

  // Fulfil immediately (webhook may also fire — fulfilment is idempotent via KV)
  await fulfillPurchase(env, email, {
    purchaseType, period,
    durationDays: parseInt(durationDays || '0', 10),
    credits: parseInt(credits || '0', 10),
    coupon,
    gateway: 'razorpay',
    paymentId: razorpay_payment_id,
    orderId: razorpay_order_id,
    amount: 0, // We don't know exact amount here, webhook has it
    currency: 'INR',
  });

  return jsonResp({ verified: true, purchaseType });
}


/** POST /my/billing/portal — Stripe management portal */
async function handlePortal(request, env, tenant) {
  const email = await getAuthEmail(env, tenant);
  if (!email) return jsonResp({ error: 'Not authenticated' }, 401);

  const sub = await getSubscription(env, email);
  if (!sub?.customerId || sub.gateway !== 'stripe') return jsonResp({ error: 'No Stripe payment found' }, 404);

  const stripeKey = env.STRIPE_SECRET_KEY;
  if (!stripeKey) return jsonResp({ error: 'Stripe not configured' }, 500);

  const returnUrl = `${new URL(request.url).origin}/my/billing`;
  const resp = await fetch('https://api.stripe.com/v1/billing_portal/sessions', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${stripeKey}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `customer=${sub.customerId}&return_url=${encodeURIComponent(returnUrl)}`,
  });

  if (!resp.ok) { const e = await resp.json().catch(() => ({})); return jsonResp({ error: e?.error?.message || 'Portal creation failed' }, 500); }
  const data = await resp.json();
  return jsonResp({ portalUrl: data.url });
}


/** POST /my/billing/coupon — Validate coupon (AJAX) */
async function handleCouponValidate(request, env, tenant) {
  const email = await getAuthEmail(env, tenant);
  if (!email) return jsonResp({ error: 'Not authenticated' }, 401);

  const { code, purchaseType, period } = await request.json();
  if (!code) return jsonResp({ error: 'No code provided' }, 400);

  const result = await validateCoupon(env, code.toUpperCase(), purchaseType, period);
  if (!result.valid) return jsonResp({ valid: false, error: result.error });

  const c = result.coupon;
  return jsonResp({
    valid: true,
    code: code.toUpperCase(),
    type: c.type,
    value: c.value,
    description: c.description,
    // Show what happens when applied
    effect: c.type === 'percent_off' ? `${c.value}% off` : c.type === 'bonus_credits' ? `+${c.value} bonus credits` : c.description,
  });
}


/** GET /api/billing/status — JSON subscription + credits status */
async function handleBillingStatus(request, env, tenant) {
  const email = await getAuthEmail(env, tenant);
  if (!email) return jsonResp({ error: 'Not authenticated' }, 401);

  const ss = await checkSubscriptionStatus(env, email);
  const creds = await getCredits(env, email);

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
  });
}


// =====================================================================
// 8. BILLING PAGE HTML
// =====================================================================

function buildBillingPage({ workerUrl, email, pricing, gateways, subStatus, siteUrl, paymentResult }) {
  const isActive = subStatus.active;
  const isExpired = subStatus.expired;
  const sub = subStatus.subscription;
  const credits = subStatus.credits || 0;
  const remainingDays = subStatus.remainingDays || 0;
  const sp = siteUrl ? `?site=${encodeURIComponent(siteUrl)}` : '';

  const currency = pricing.currency;
  const periods = pricing.periods;
  const trialPrice = pricing.trial;
  const currSym = pricing.currencyConfig?.symbol || '$';

  const trialUsed = sub?.trialUsed || false;

  // FX info line (only for non-USD)
  const fxInfoHtml = pricing.fxRate !== 1 ? `
    <div style="font-size:.7rem;color:var(--dim);margin-bottom:1rem;text-align:center;">
      Prices in ${currency} &bull; 1 USD = ${pricing.fxRate.toFixed(2)} ${currency} (live rate) &bull; PPP-adjusted for local affordability
    </div>` : '';

  // Payment result banner
  const bannerHtml = paymentResult === 'success'
    ? '<div class="banner success">&#x2705; Payment successful! Your access is now active.</div>'
    : paymentResult === 'cancelled'
    ? '<div class="banner warn">Payment was cancelled. You can try again anytime.</div>'
    : '';

  // Current status card
  const statusHtml = isActive ? `
    <div class="status-card active">
      <div class="status-header">
        <span class="badge badge-active">${esc(sub.plan === 'trial' ? 'TRIAL' : 'ACTIVE')}</span>
        <span class="status-plan">${esc(sub.plan === 'trial' ? '14-Day Trial' : 'Cockpit Pro')}${sub.period ? ` (${esc(sub.period)})` : ''}</span>
      </div>
      <div class="status-grid">
        <div class="stat"><span class="stat-label">Remaining</span><span class="stat-value">${remainingDays} day${remainingDays !== 1 ? 's' : ''}</span></div>
        <div class="stat"><span class="stat-label">AI Credits</span><span class="stat-value">${credits}</span></div>
        <div class="stat"><span class="stat-label">Expires</span><span class="stat-value">${sub.expiresAt ? new Date(sub.expiresAt).toLocaleDateString('en-GB', { day:'numeric', month:'short', year:'numeric' }) : '-'}</span></div>
        <div class="stat"><span class="stat-label">Paid via</span><span class="stat-value" style="text-transform:capitalize">${esc(sub.gateway || '-')}</span></div>
      </div>
    </div>` :
    isExpired ? `
    <div class="status-card expired">
      <div class="status-header">
        <span class="badge badge-expired">EXPIRED</span>
        <span class="status-plan">Access expired ${new Date(subStatus.expiredAt).toLocaleDateString('en-GB', { day:'numeric', month:'short', year:'numeric' })}</span>
      </div>
      <div class="status-grid">
        <div class="stat"><span class="stat-label">AI Credits</span><span class="stat-value">${credits} (saved)</span></div>
      </div>
    </div>` : `
    <div class="status-card free">
      <div class="status-header">
        <span class="badge badge-free">FREE</span>
        <span class="status-plan">No active plan</span>
      </div>
      ${credits > 0 ? `<div class="status-grid"><div class="stat"><span class="stat-label">AI Credits</span><span class="stat-value">${credits} (saved)</span></div></div>` : ''}
    </div>`;

  // Currency toggle
  const otherCurrency = currency === 'INR' ? 'USD' : 'INR';

  // Plan cards
  const planCardsHtml = `
    ${!trialUsed ? `
    <div class="plan-card trial-card" onclick="selectPlan('trial')">
      <div class="card-badge trial-badge">START HERE</div>
      <h3>14-Day Trial</h3>
      <div class="card-price">${esc(trialPrice.display)}</div>
      <ul class="card-features">
        <li>Full cockpit access</li>
        <li>Your own GSC data</li>
        <li>20 AI credits included</li>
        <li>No commitment</li>
      </ul>
      <div class="card-note">Coupon? Enter below for a discount</div>
    </div>` : ''}
    <div class="plan-card${!trialUsed ? '' : ' first'}" onclick="selectPlan('base','monthly')">
      <h3>Monthly</h3>
      <div class="card-price">${esc(periods.monthly.display)}<small>/mo</small></div>
      <ul class="card-features">
        <li>All cockpit features</li>
        <li>Daily data refresh</li>
        <li>Cancel anytime</li>
      </ul>
    </div>
    <div class="plan-card" onclick="selectPlan('base','quarterly')">
      <div class="card-badge save-badge">SAVE ${periods.quarterly.savedPercent}</div>
      <h3>Quarterly</h3>
      <div class="card-price">${esc(periods.quarterly.display)}<small>/3mo</small></div>
      <div class="card-per-mo">${esc(periods.quarterly.perMonth)}</div>
      <ul class="card-features">
        <li>All cockpit features</li>
        <li>Daily data refresh</li>
        <li>3-month commitment</li>
      </ul>
    </div>
    <div class="plan-card recommended" onclick="selectPlan('base','annual')">
      <div class="card-badge rec-badge">SAVE ${periods.annual.savedPercent}</div>
      <h3>Annual</h3>
      <div class="card-price">${esc(periods.annual.display)}<small>/yr</small></div>
      <div class="card-per-mo">${esc(periods.annual.perMonth)}</div>
      <ul class="card-features">
        <li>All cockpit features</li>
        <li>Daily data refresh</li>
        <li>Best value &mdash; biggest savings</li>
      </ul>
    </div>`;

  // Credit pack cards
  const creditCardsHtml = Object.entries(pricing.creditPacks).map(([key, cp]) => {
    const pp = cp.pricing;
    return `
    <div class="credit-card${cp.badge === 'BEST VALUE' ? ' recommended' : ''}" onclick="buyCredits('${cp.id}')">
      ${cp.badge ? `<div class="card-badge ${cp.badge === 'BEST VALUE' ? 'rec-badge' : 'save-badge'}">${cp.badge}</div>` : ''}
      <div class="credit-amount">${cp.credits}</div>
      <div class="credit-label">credits</div>
      <div class="credit-price">${esc(pp.display)}</div>
      <div class="credit-per">${esc(cp.perCredit)}/credit</div>
    </div>`;
  }).join('');

  // Gateway section
  const gatewayHtml = gateways.map(g => `
    <label class="gw-option${g.recommended ? ' recommended' : ''}" data-gw="${g.id}">
      <input type="radio" name="gateway" value="${g.id}" ${g.recommended ? 'checked' : ''}>
      <span class="gw-icon">${g.icon}</span>
      <div><div class="gw-name">${esc(g.name)}</div><div class="gw-desc">${esc(g.desc)}</div></div>
    </label>`).join('');

  // What credits buy
  const creditCostsHtml = Object.entries(CREDIT_COSTS).map(([op, cost]) => {
    const label = op.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    return `<div class="cost-row"><span>${esc(label)}</span><span class="cost-val">${cost} credit${cost > 1 ? 's' : ''}</span></div>`;
  }).join('');

  return `<!DOCTYPE html><html lang="en" data-theme="dark"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Billing &mdash; Visibility Cockpit</title>
<style>
:root{--bg:#0f172a;--card:#1e293b;--card2:#283548;--border:#334155;--text:#e2e8f0;--muted:#94a3b8;--dim:#64748b;--accent:#3b82f6;--glow:rgba(59,130,246,.2);--success:#10b981;--warn:#f59e0b;--danger:#ef4444;--purple:#8b5cf6;--gradient:linear-gradient(135deg,#3b82f6,#8b5cf6);}
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:var(--bg);color:var(--text);min-height:100vh}

/* Topbar */
.topbar{background:var(--card);border-bottom:1px solid var(--border);padding:0 1.5rem;height:52px;display:flex;align-items:center;justify-content:space-between;position:sticky;top:0;z-index:100}
.topbar-left{display:flex;align-items:center;gap:.6rem}
.logo{font-size:1.25rem;color:var(--accent)}.logo-text{font-weight:700;font-size:1rem}
.topbar-nav{display:flex;gap:1rem}
.topbar-nav a{color:var(--muted);text-decoration:none;font-size:.85rem;transition:color .2s}
.topbar-nav a:hover{color:var(--text)}.topbar-nav a.active{color:var(--accent);font-weight:600}

/* Layout */
.container{max-width:800px;margin:0 auto;padding:2rem 1.5rem 4rem}
h1{font-size:1.5rem;font-weight:700;margin-bottom:.3rem}
.subtitle{color:var(--muted);font-size:.9rem;margin-bottom:1.75rem}
.section-title{font-size:1.1rem;font-weight:600;margin:2rem 0 .75rem;display:flex;align-items:center;gap:.5rem}
.back-link{display:inline-flex;align-items:center;gap:.35rem;color:var(--muted);text-decoration:none;font-size:.85rem;margin-bottom:1.5rem}
.back-link:hover{color:var(--text)}

/* Banners */
.banner{padding:.85rem 1.1rem;border-radius:10px;font-size:.9rem;margin-bottom:1.25rem}
.banner.success{background:rgba(16,185,129,.1);border:1px solid rgba(16,185,129,.2);color:var(--success)}
.banner.warn{background:rgba(245,158,11,.1);border:1px solid rgba(245,158,11,.2);color:var(--warn)}

/* Status card */
.status-card{background:var(--card);border-radius:14px;padding:1.25rem 1.5rem;margin-bottom:1.5rem}
.status-card.active{border:1px solid var(--success)}.status-card.expired{border:1px solid var(--warn)}.status-card.free{border:1px solid var(--border)}
.status-header{display:flex;align-items:center;gap:.75rem;margin-bottom:.75rem}
.badge{padding:.2rem .6rem;border-radius:5px;font-size:.65rem;font-weight:700;letter-spacing:.5px}
.badge-active{background:rgba(16,185,129,.15);color:var(--success)}.badge-expired{background:rgba(245,158,11,.15);color:var(--warn)}.badge-free{background:rgba(148,163,184,.1);color:var(--muted)}
.status-plan{font-weight:600;font-size:.95rem}
.status-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:.6rem}
.stat{display:flex;flex-direction:column;gap:.15rem}
.stat-label{font-size:.65rem;text-transform:uppercase;letter-spacing:.5px;color:var(--dim)}
.stat-value{font-size:.9rem;font-weight:500}

/* Plan cards */
.plan-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:1rem;margin-bottom:1.5rem}
@media(max-width:600px){.plan-grid{grid-template-columns:1fr 1fr}}
.plan-card{background:var(--card);border:2px solid var(--border);border-radius:14px;padding:1.25rem;cursor:pointer;transition:all .2s;position:relative;text-align:center}
.plan-card:hover,.plan-card.selected{border-color:var(--accent);box-shadow:0 0 24px var(--glow)}
.plan-card.recommended{border-color:var(--purple)}
.plan-card.recommended:hover,.plan-card.recommended.selected{border-color:var(--accent)}
.plan-card h3{font-size:.95rem;margin-bottom:.5rem;font-weight:600}
.card-price{font-size:1.75rem;font-weight:800;margin-bottom:.15rem}
.card-price small{font-size:.8rem;font-weight:400;color:var(--muted)}
.card-per-mo{font-size:.8rem;color:var(--success);font-weight:500;margin-bottom:.5rem}
.card-features{list-style:none;text-align:left;margin-top:.75rem}
.card-features li{font-size:.78rem;color:var(--muted);padding:.2rem 0;display:flex;gap:.4rem}
.card-features li::before{content:'\\2713';color:var(--success);font-weight:700;flex-shrink:0}
.card-note{font-size:.7rem;color:var(--dim);margin-top:.5rem;font-style:italic}
.card-badge{position:absolute;top:-.55rem;right:.75rem;font-size:.6rem;font-weight:700;letter-spacing:.5px;padding:.15rem .5rem;border-radius:4px}
.trial-badge{background:var(--accent);color:#fff}.save-badge{background:var(--success);color:#fff}.rec-badge{background:var(--purple);color:#fff}

/* Credit cards */
.credit-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:1rem;margin-bottom:1.5rem}
@media(max-width:600px){.credit-grid{grid-template-columns:1fr 1fr 1fr}}
.credit-card{background:var(--card);border:2px solid var(--border);border-radius:14px;padding:1.25rem .75rem;text-align:center;cursor:pointer;transition:all .2s;position:relative}
.credit-card:hover{border-color:var(--accent);box-shadow:0 0 20px var(--glow)}
.credit-card.recommended{border-color:var(--purple)}
.credit-amount{font-size:2rem;font-weight:800;color:var(--accent)}
.credit-label{font-size:.7rem;color:var(--muted);text-transform:uppercase;letter-spacing:1px;margin-bottom:.5rem}
.credit-price{font-size:1.1rem;font-weight:700;margin-bottom:.15rem}
.credit-per{font-size:.7rem;color:var(--dim)}

/* Credit costs table */
.costs-table{display:grid;grid-template-columns:1fr auto;gap:.2rem .75rem;background:var(--card);border:1px solid var(--border);border-radius:10px;padding:1rem 1.25rem;margin:1rem 0 1.5rem;font-size:.8rem}
.cost-row{display:contents}.cost-row span:first-child{color:var(--muted)}.cost-val{color:var(--accent);font-weight:600;text-align:right}

/* Coupon */
.coupon-row{display:flex;gap:.5rem;margin-bottom:1.5rem}
.coupon-input{flex:1;background:var(--card2);border:1px solid var(--border);border-radius:8px;padding:.6rem .85rem;color:var(--text);font-size:.85rem;font-family:inherit;text-transform:uppercase;letter-spacing:1px}
.coupon-input::placeholder{text-transform:none;letter-spacing:0}
.coupon-input:focus{outline:none;border-color:var(--accent)}
.coupon-result{font-size:.8rem;margin-bottom:1rem;padding:.5rem .85rem;border-radius:6px}
.coupon-result.valid{background:rgba(16,185,129,.1);color:var(--success)}
.coupon-result.invalid{background:rgba(239,68,68,.1);color:var(--danger)}

/* Gateway */
.gw-options{display:flex;gap:.75rem;flex-wrap:wrap;margin-bottom:1.5rem}
.gw-option{display:flex;align-items:center;gap:.65rem;padding:.85rem 1rem;background:var(--card);border:2px solid var(--border);border-radius:10px;cursor:pointer;flex:1;min-width:200px;transition:all .2s}
.gw-option:hover,.gw-option.recommended{border-color:var(--accent)}
.gw-option input{accent-color:var(--accent)}
.gw-icon{font-size:1.5rem}.gw-name{font-weight:600;font-size:.85rem}.gw-desc{font-size:.7rem;color:var(--dim)}

/* Buttons */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:.5rem;padding:.7rem 1.5rem;border-radius:10px;font-size:.9rem;font-weight:600;cursor:pointer;transition:all .2s;border:none;font-family:inherit}
.btn:disabled{opacity:.5;cursor:not-allowed}
.btn-gradient{background:var(--gradient);color:#fff;width:100%;padding:.85rem}.btn-gradient:hover:not(:disabled){box-shadow:0 5px 25px var(--glow);transform:translateY(-1px)}
.btn-outline{background:transparent;color:var(--accent);border:1px solid var(--accent);padding:.55rem 1rem;font-size:.8rem}
.btn-outline:hover{background:rgba(59,130,246,.1)}

/* Currency toggle */
.currency-toggle{display:flex;gap:.5rem;align-items:center;margin-bottom:1.25rem;font-size:.8rem}
.currency-toggle label{display:flex;align-items:center;gap:.25rem;color:var(--muted);cursor:pointer}
.currency-toggle input{accent-color:var(--accent)}

/* Loading */
.overlay{display:none;position:fixed;inset:0;background:rgba(15,23,42,.85);z-index:1000;align-items:center;justify-content:center;flex-direction:column;gap:1rem}
.overlay.show{display:flex}
.spinner{width:40px;height:40px;border:3px solid var(--border);border-top-color:var(--accent);border-radius:50%;animation:spin .8s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.overlay-text{color:var(--muted);font-size:.85rem}

.secure-note{display:flex;align-items:center;gap:.5rem;color:var(--dim);font-size:.75rem;margin-top:.75rem;justify-content:center}
</style>
</head><body>

<header class="topbar">
  <div class="topbar-left"><span class="logo">&#x25C9;</span><span class="logo-text">Visibility Cockpit</span></div>
  <nav class="topbar-nav">
    <a href="${workerUrl}/my${sp}">Cockpit</a>
    <a href="${workerUrl}/my/settings${sp}">Settings</a>
    <a href="${workerUrl}/my/billing${sp}" class="active">Billing</a>
  </nav>
</header>

<div class="container">
  <a href="${workerUrl}/my${sp}" class="back-link">&larr; Back to Cockpit</a>

  ${bannerHtml}

  <h1>Billing &amp; Access</h1>
  <p class="subtitle">Simple pay-as-you-go pricing. No surprises, no lock-in.</p>

  ${statusHtml}

  <!-- ═══ COCKPIT ACCESS ═══ -->
  <div class="section-title">&#x1F680; Cockpit Access</div>
  <p style="color:var(--muted);font-size:.85rem;margin-bottom:1rem">
    ${isActive ? 'Extend your access or switch plans. Time stacks &mdash; buy again to extend.'
     : isExpired ? 'Your access expired. Reactivate below to pick up where you left off.'
     : 'Get started with a trial or pick a plan. Your AI credits are saved even if access expires.'}
  </p>

  <div class="currency-toggle">
    <span style="color:var(--dim)">Currency: <strong style="color:var(--text)">${currency}</strong></span>
    ${pricing.fxRate !== 1 ? `<span style="color:var(--dim);">&bull; live rate: 1 USD = ${pricing.fxRate.toFixed(2)} ${currency}</span>` : ''}
  </div>
  ${fxInfoHtml}

  <div class="plan-grid" id="plan-grid">
    ${planCardsHtml}
  </div>

  <!-- Coupon -->
  <div class="coupon-row">
    <input class="coupon-input" id="coupon-input" type="text" placeholder="Have a coupon code?" maxlength="20">
    <button class="btn btn-outline" onclick="applyCoupon()">Apply</button>
  </div>
  <div id="coupon-result"></div>

  <!-- ═══ AI CREDITS ═══ -->
  <div class="section-title">&#x1F9E0; AI Credits <span style="font-size:.75rem;color:var(--dim);font-weight:400">&mdash; you have <strong style="color:var(--accent)">${credits}</strong> credits</span></div>
  <p style="color:var(--muted);font-size:.85rem;margin-bottom:1rem">
    Credits power AI features: chat, content rewrites, forecasts. Buy what you need. Credits never expire.
  </p>

  <div class="credit-grid" id="credit-grid">
    ${creditCardsHtml}
  </div>

  <!-- What credits cost -->
  <details style="margin-bottom:1rem">
    <summary style="color:var(--muted);font-size:.8rem;cursor:pointer">What do credits cost per operation?</summary>
    <div class="costs-table">${creditCostsHtml}</div>
  </details>

  <!-- ═══ PAY ═══ -->
  <div class="section-title" id="pay-section">&#x1F4B3; Pay with</div>
  <div class="gw-options">${gatewayHtml}</div>

  <button class="btn btn-gradient" id="pay-btn" onclick="pay()" disabled>
    Select a plan or credit pack above
  </button>

  <div class="secure-note">&#x1F512; Payments processed securely. We never store card details.</div>
</div>

<div class="overlay" id="overlay">
  <div class="spinner"></div>
  <div class="overlay-text" id="overlay-text">Preparing checkout...</div>
</div>

<script>
var state = {
  purchaseType: null,  // 'trial' | 'base' | 'credits'
  period: null,        // 'monthly' | 'quarterly' | 'annual'
  pack: null,          // 'starter' | 'growth' | 'pro'
  coupon: null,
};

function selectPlan(type, period) {
  state.purchaseType = type;
  state.period = period || null;
  state.pack = null;
  // Visual selection
  document.querySelectorAll('.plan-card').forEach(function(el) { el.classList.remove('selected'); });
  document.querySelectorAll('.credit-card').forEach(function(el) { el.classList.remove('selected'); });
  event.currentTarget.classList.add('selected');
  updatePayButton();
}

function buyCredits(packId) {
  state.purchaseType = 'credits';
  state.pack = packId;
  state.period = null;
  document.querySelectorAll('.plan-card').forEach(function(el) { el.classList.remove('selected'); });
  document.querySelectorAll('.credit-card').forEach(function(el) { el.classList.remove('selected'); });
  event.currentTarget.classList.add('selected');
  updatePayButton();
}

function updatePayButton() {
  var btn = document.getElementById('pay-btn');
  btn.disabled = false;
  if (state.purchaseType === 'trial') btn.textContent = 'Start Trial ${esc(trialPrice.display)}';
  else if (state.purchaseType === 'base') btn.textContent = 'Subscribe ' + (state.period || 'monthly');
  else if (state.purchaseType === 'credits') btn.textContent = 'Buy ' + state.pack + ' credits';
  // Scroll to payment section
  document.getElementById('pay-section').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function applyCoupon() {
  var code = document.getElementById('coupon-input').value.trim();
  if (!code) return;
  var el = document.getElementById('coupon-result');
  try {
    var resp = await fetch('${workerUrl}/my/billing/coupon', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: code, purchaseType: state.purchaseType || 'base', period: state.period })
    });
    var data = await resp.json();
    if (data.valid) {
      state.coupon = code.toUpperCase();
      el.className = 'coupon-result valid';
      el.textContent = '\\u2713 ' + data.description + ' \\u2014 ' + data.effect;
    } else {
      state.coupon = null;
      el.className = 'coupon-result invalid';
      el.textContent = data.error;
    }
  } catch (e) {
    el.className = 'coupon-result invalid';
    el.textContent = 'Error validating coupon';
  }
}

async function pay() {
  if (!state.purchaseType) return;
  var gateway = document.querySelector('input[name=gateway]:checked')?.value || 'razorpay';
  var overlay = document.getElementById('overlay');
  overlay.classList.add('show');
  document.getElementById('overlay-text').textContent = 'Creating payment...';

  try {
    var resp = await fetch('${workerUrl}/my/billing/checkout', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gateway: gateway,
        purchaseType: state.purchaseType,
        period: state.period,
        pack: state.pack,
        coupon: state.coupon
      })
    });
    if (!resp.ok) { var e = await resp.json(); throw new Error(e.error || 'Checkout failed'); }
    var data = await resp.json();

    // Coupon gave 100% off — already fulfilled
    if (data.fulfilled) { window.location.href = '${workerUrl}/my/billing?payment=success'; return; }

    if (data.gateway === 'stripe' && data.checkoutUrl) {
      window.location.href = data.checkoutUrl;
    } else if (data.gateway === 'razorpay') {
      openRazorpay(data);
    }
  } catch (e) { overlay.classList.remove('show'); alert(e.message); }
}

function openRazorpay(data) {
  var overlay = document.getElementById('overlay');
  function launch() {
    overlay.classList.remove('show');
    var rzp = new Razorpay({
      key: data.keyId, order_id: data.orderId, amount: data.amount, currency: data.currency,
      name: data.name, description: data.description,
      prefill: { email: data.email },
      theme: { color: '#3b82f6' },
      handler: function(response) {
        overlay.classList.add('show');
        document.getElementById('overlay-text').textContent = 'Verifying payment...';
        fetch('${workerUrl}/my/billing/verify', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            razorpay_order_id: response.razorpay_order_id,
            razorpay_payment_id: response.razorpay_payment_id,
            razorpay_signature: response.razorpay_signature,
            purchaseType: data.purchaseType,
            period: data.period,
            credits: data.credits,
            durationDays: data.durationDays,
            coupon: state.coupon
          })
        }).then(function(r) { return r.json(); }).then(function(res) {
          if (res.verified) { window.location.href = '${workerUrl}/my/billing?payment=success'; }
          else { alert('Verification failed. If you were charged, contact support.'); overlay.classList.remove('show'); }
        }).catch(function(e) { alert(e.message); overlay.classList.remove('show'); });
      },
      modal: { ondismiss: function() { overlay.classList.remove('show'); } }
    });
    rzp.open();
  }
  if (typeof Razorpay === 'undefined') {
    var s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js'; s.onload = launch; document.body.appendChild(s);
  } else { launch(); }
}
</script>
</body></html>`;
}


// =====================================================================
// 9. HELPERS
// =====================================================================

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

function jsonResp(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

function esc(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }


// =====================================================================
// 10. EXPORTS
// =====================================================================

export {
  PLANS,
  CREDIT_PACKS,
  CREDIT_COSTS,
  INTEGRATIONS,
  handleBillingPage,
  handleCheckout,
  handlePaymentVerify,
  handleCouponValidate,
  handlePortal,
  handleStripeWebhook,
  handleRazorpayWebhook,
  handleBillingStatus,
  checkSubscriptionStatus,
  getCredits,
  consumeCredits,
  addCredits,
  getLocalPricing,
  fulfillPurchase,
  getSubscription,
  saveSubscription,
};
