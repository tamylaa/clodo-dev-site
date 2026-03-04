# Visibility Analytics — Comprehensive Code Audit

**Date:** 2025-01-28  
**Scope:** Full codebase under `src/` — security, stability, data integrity  
**Methodology:** Manual code reading + automated pattern scans across all 10 audit dimensions  

---

## Summary

| Severity | Count |
|----------|-------|
| CRITICAL | 4     |
| HIGH     | 7     |
| MEDIUM   | 7     |
| LOW      | 3     |
| **Total**| **21**|

---

## BUG-1: Credit consumption has TOCTOU race — double-spend possible

**File:** `src/database/credit-manager.mjs` lines 38–82  
**Severity:** CRITICAL  
**Dimension:** DB Safety / Business Logic  

```js
// Line 49-50: read current balance
const currentRes = await db.prepare(QUERIES.getCreditBalance).bind(userId).first();
const currentBalance = currentRes?.balance ?? 0;

if (currentBalance < amount) { return { success: false, ... }; }

const newBalance = currentBalance - amount;

// Line 66-76: insert transaction record
await db.prepare(QUERIES.insertCredit).bind(...).run();

// Line 79: overwrite balance
await db.prepare(QUERIES.setCreditBalance).bind(newBalance, now, txId, userId).run();
```

**What breaks:** Three separate `await` calls with no D1 `batch()` transaction. Two concurrent requests both read `balance=100`, both pass the `< amount` check for `amount=80`, and both write `newBalance=20`. User spends 160 credits with a 100 balance. The comment says "ACID guarantees" but there is no actual transaction. D1 supports `db.batch([stmt1, stmt2, ...])` for this exact purpose.

**The same pattern exists in `addCredits()`** (lines 100–130) — concurrent credit purchases could lose writes.

**Fix:** Wrap read-check-update in `db.batch()` or use a single `UPDATE ... WHERE balance >= ?` statement that atomically rejects insufficient balance.

---

## BUG-2: `handlePaymentVerify` crashes on malformed JSON body

**File:** `src/workers/payment-handler.mjs` line 925  
**Severity:** HIGH  
**Dimension:** API Edge Cases  

```js
async function handlePaymentVerify(request, env, tenant) {
  const email = await getAuthEmail(request, env, tenant);
  if (!email) return jsonResp({ error: 'Not authenticated' }, 401);

  const body = await request.json();  // ← unguarded: throws on non-JSON body
```

**What breaks:** If a client sends a malformed POST body (empty, truncated, or non-JSON content-type), `request.json()` throws and the error propagates as a raw 500 to the user. Every other handler in the file uses either `await request.json().catch(() => ({}))` or wraps in try/catch, *except* this one and `handleCouponValidate` (line 988).

**Fix:** Add `.catch(() => ({}))` or fail fast with `{ error: 'Invalid JSON' }`.

---

## BUG-3: `minAmount` computed but never enforced — sub-minimum payments hit gateway

**File:** `src/workers/payment-handler.mjs` line 871  
**Severity:** HIGH  
**Dimension:** Business Logic  

```js
// Line 871
const minAmount = MIN_AMOUNTS[currency] || 50;

// Line 873 — only checks for exactly 0
if (amount === 0) {
  await fulfillPurchase(env, email, { ... });
  return jsonResp({ gateway: 'coupon', fulfilled: true, message: 'Activated with coupon!' });
}

// Line 884 — builds metadata and proceeds to gateway
metadata = { user_email: email, ... };
```

**What breaks:** `minAmount` is calculated but never compared against `amount`. A coupon that brings the price to e.g. 10 paise (below Razorpay's minimum of ₹1 / 100 paise) will forward to the gateway, which rejects with an opaque API error. The user sees a 500 response instead of a friendly "amount too low" message.

**Fix:** Add `if (amount > 0 && amount < minAmount) return jsonResp({ error: \`Minimum payment is ${minAmount}\` }, 400);` after the `amount === 0` block.

---

## BUG-4: `extractGSCSummary` crashes when queries is null but dailyTotals exists

**File:** `src/consolidation/consolidator.mjs` lines 178–186, 196  
**Severity:** CRITICAL  
**Dimension:** NULL/UNDEFINED Crash  

```js
function extractGSCSummary(gsc) {
  const hasQueries = gsc.queries && gsc.queries.length > 0;
  const hasDailyTotals = gsc.dailyTotals && gsc.dailyTotals.length > 0;

  if (!hasQueries && !hasDailyTotals) return null; // only returns null if BOTH are missing

  // ... lines 150-170: all guarded with `hasQueries ? ... : fallback` ✓

  // Line 178 — NOT GUARDED:
  const highImpLowCtr = gsc.queries       // ← TypeError if gsc.queries is null/undefined
    .filter(q => q.impressions > 100 && q.ctr < 0.03)
    ...

  // Line 184 — NOT GUARDED:
  const strikingDistance = gsc.queries     // ← same crash
    .filter(q => q.position >= 4 && q.position <= 15 && q.impressions > 50)
    ...

  // Line 196 — NOT GUARDED:
  return { ..., queryCount: gsc.queries.length, ... };  // ← same crash
```

**What breaks:** If a site has `gsc.dailyTotals` (from delta merges) but `gsc.queries` is `null` or `undefined` (API returned daily data without query rows), the function does NOT return early — it falls through to line 178 and crashes. This nukes the entire consolidation pipeline for that tenant.

**Fix:** Guard all three accesses: `(gsc.queries || []).filter(...)` and `queryCount: (gsc.queries || []).length`.

---

## BUG-5: `isServiceBindingOrAdmin` allows bypass from any non-public hostname

**File:** `src/workers/middleware.mjs` lines 59–73  
**Severity:** CRITICAL  
**Dimension:** Auth/AuthZ Gap  

```js
export function isServiceBindingOrAdmin(request, env) {
  const auth = request.headers.get('Authorization');
  if (auth && verifyAdminToken(auth, env)) return true;

  const url = new URL(request.url);
  const publicHosts = [
    _BRAND_HOST,
    new URL(PLATFORM_DEFAULTS.appUrlFallback).hostname,
  ];
  if (!publicHosts.includes(url.hostname)) {
    return true;   // ← ANY request with non-matching hostname => admin access
  }

  return false;
}
```

**What breaks:** The intent is to detect Cloudflare service bindings (internal Worker-to-Worker calls that use an internal hostname). But the check trusts the *request URL hostname*. If a custom domain, load balancer, or reverse proxy forwards traffic with a hostname not in `publicHosts`, every request gets admin-level access. Any misconfigured DNS CNAME pointing to this Worker would also bypass auth.

**Fix:** Use a shared secret header for service binding auth instead of hostname inference, or at minimum make the check an allowlist of known internal hostnames.

---

## BUG-6: Stored XSS in admin legacy dashboard via recommendation title/description

**File:** `src/workers/admin-routes.mjs` lines 449–456  
**Severity:** HIGH  
**Dimension:** Rendering / XSS  

```js
recList.innerHTML = recommendations.map(rec => `
    <div class="recommendation-item">
        <div class="recommendation-header">
            <div class="recommendation-title">${rec.title || 'SEO Recommendation'}</div>
            <span class="status-badge status-${rec.status}">${rec.status}</span>
        </div>
        <div>${rec.description || 'No description available'}</div>
```

**What breaks:** Client-side JS fetches recommendation data from `/api/actions/recommendations` and interpolates `rec.title` and `rec.description` directly into `innerHTML`. If any recommendation contains HTML (from AI output, user feedback flows, or a compromised data pipeline), it executes as DOM-resident XSS in the admin's browser. Even though it's an admin view, XSS here means a malicious recommendation could steal the admin bearer token.

**Fix:** Use `textContent` instead of `innerHTML`, or escape values before interpolation.

---

## BUG-7: Credit pack lookup can resolve to `undefined` in fulfillPurchase

**File:** `src/workers/payment-handler.mjs` lines 421–422  
**Severity:** HIGH  
**Dimension:** NULL/UNDEFINED Crash  

```js
case 'credits': {
  const pack = CREDIT_PACKS[
    p.credits
      ? Object.keys(CREDIT_PACKS).find(k => CREDIT_PACKS[k].credits === p.credits)
      : 'starter'
  ];
  let creditsToAdd = p.credits || pack?.credits || 50;
```

**What breaks:** `Object.keys(CREDIT_PACKS).find(...)` returns `undefined` if no pack matches the requested credit count. `CREDIT_PACKS[undefined]` is `undefined`. Then `pack` is `undefined`, `pack?.credits` is undefined, and the fallback `50` kicks in — but the user paid for a specific credit count that doesn't match any pack. The `addCredits` call on line 435 logs "Bought 50 credits" regardless of what was actually purchased — a silent data corruption.

Additionally, if `p.credits` is 0 (falsy), it falls through to `'starter'` even when 0 credits were intended (e.g., a pure coupon bonus purchase).

**Fix:** Validate `pack` explicitly; reject if not found: `if (!pack) return console.error(...)`.

---

## BUG-8: `handleCouponValidate` crashes on malformed JSON body

**File:** `src/workers/payment-handler.mjs` lines 988–989  
**Severity:** MEDIUM  
**Dimension:** API Edge Cases  

```js
async function handleCouponValidate(request, env, tenant) {
  const email = await getAuthEmail(request, env, tenant);
  if (!email) return jsonResp({ error: 'Not authenticated' }, 401);

  const { code, purchaseType, period } = await request.json();  // ← unguarded
  if (!code) return jsonResp({ error: 'No code provided' }, 400);
```

**What breaks:** Same issue as BUG-2. Non-JSON POST body throws an unhandled exception → 500 error.

**Fix:** Wrap in try/catch or use `.catch(() => ({}))`.

---

## BUG-9: Admin affiliate upsert has misleading error on JSON parse failure

**File:** `src/workers/affiliate-handler.mjs` line 350  
**Severity:** LOW  
**Dimension:** Error Handling  

```js
async function handleAdminAffiliateUpsert(request, env, tenant) {
  try {
    const body = await request.json();
```

**What breaks:** While this one IS inside a try/catch (so no 500 crash), the catch returns a generic "Failed to save affiliate" error instead of distinguishing between JSON parse failure and D1 error. Misleading for the API consumer.

---

## BUG-10: Rate limiter has TOCTOU race — concurrent requests can exceed limit

**File:** `src/workers/middleware.mjs` lines 82–103  
**Severity:** MEDIUM  
**Dimension:** Business Logic  

```js
export async function checkRateLimit(env, key, maxRequests, windowSeconds) {
  const kvKey = `ratelimit:${key}`;
  try {
    const stored = await env.KV_ANALYTICS.get(kvKey, 'json');
    const now = Date.now();

    if (!stored || now - stored.windowStart > windowSeconds * 1000) {
      await env.KV_ANALYTICS.put(kvKey, JSON.stringify({ count: 1, windowStart: now }), ...);
      return { allowed: true };
    }

    if (stored.count >= maxRequests) {
      return { allowed: false, retryAfter };
    }

    stored.count++;
    await env.KV_ANALYTICS.put(kvKey, JSON.stringify(stored), ...);
    return { allowed: true };
  } catch {
    return { allowed: true }; // fail-open
  }
}
```

**What breaks:** KV is eventually consistent. Two concurrent requests both read `count: 4` (limit is 5), both increment to 5, both write `count: 5`. The 6th logical request is allowed. With high concurrency (e.g., AI generation abuse), this can overshoot the rate limit significantly. Also, the fail-open catch silently allows unlimited requests during KV outages.

**Fix:** Use Cloudflare Durable Objects or Workers KV atomic operations if available. At minimum, document the fail-open behavior.

---

## BUG-11: `fulfillPurchase` amount is hardcoded to 0 in `handlePaymentVerify`

**File:** `src/workers/payment-handler.mjs` lines 940–945  
**Severity:** HIGH  
**Dimension:** Business Logic  

```js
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
```

**What breaks:** `amount: 0` means the affiliate conversion attribution at the bottom of `fulfillPurchase` (lines 503–510) checks `if (amountCents > 0)` and skips affiliate commission recording entirely. The Razorpay verify endpoint is the primary client-side verification flow — the webhook may also fire, but with eventual delivery. This means affiliate commissions for Razorpay payments verified client-side are silently lost unless the webhook fires and re-invokes fulfilment.

**Fix:** Retrieve the order amount from the Razorpay order metadata or from the order creation KV cache. At minimum, pass the checkout amount forward from the client.

---

## BUG-12: Share access counter has read-modify-write race

**File:** `src/sharing/share-token-manager.mjs` lines 221–233  
**Severity:** MEDIUM  
**Dimension:** DB Safety  

```js
export async function recordShareAccess(env, token, accessInfo = {}) {
  const kv = env.KV_ANALYTICS;
  const raw = await kv.get(SHARE_KV_KEYS.token(token), 'json');
  if (!raw) return;

  raw.accessCount = (raw.accessCount || 0) + 1;
  raw.lastAccessedAt = Date.now();

  const remainingTtl = Math.max(60, Math.floor((raw.expiresAt - Date.now()) / 1000));
  await kv.put(SHARE_KV_KEYS.token(token), JSON.stringify(raw), { expirationTtl: remainingTtl });
```

**What breaks:** Classic KV read-modify-write. Under concurrent share link access (e.g., viral content), counter increments will be lost. Two readers both see `accessCount: 5`, both write `accessCount: 6`. Analytics data will undercount share usage.

---

## BUG-13: `getSubscription` silently returns null on D1 metadata JSON parse failure

**File:** `src/workers/payment-handler.mjs` lines 534–537  
**Severity:** MEDIUM  
**Dimension:** Error Handling  

```js
async function getSubscription(env, email) {
  if (!env.DB) return null;
  try {
    const row = await d1GetSubscription(env.DB, email);
    if (!row) return null;
    const meta = row.metadata ? JSON.parse(row.metadata) : {};  // ← throws on corrupt JSON
    return { plan: row.plan, status: row.status, ...meta };
  } catch (err) {
    console.error('[Billing] D1 getSubscription failed:', err.message);
    return null;  // ← "no subscription" masks corrupt data
  }
}
```

**What breaks:** If `row.metadata` contains corrupted JSON (partial write, encoding issue), `JSON.parse` throws, the catch returns `null`, and the caller treats the user as having no subscription. A paying customer with corrupted metadata silently loses access. The error log is the only indicator, but it doesn't distinguish "no subscription" from "corrupt subscription" — both look like `null`.

**Fix:** Separate the D1 query error from the JSON parse error. On JSON parse failure, return the row without metadata rather than pretending the user has no subscription.

---

## BUG-14: 18 empty `catch {}` blocks silently swallow errors

**Files:** Multiple files across the codebase  
**Severity:** MEDIUM  
**Dimension:** Error Handling  

By grep scan, at least 18 locations use `catch {}` or `catch { }` with no logging:

- `src/workers/payment-handler.mjs` (4 instances) — payment events silenced
- `src/workers/pricing-config.mjs` (2 instances) — FX cache silenced  
- `src/workers/middleware.mjs` (1 instance) — rate limit failures silenced
- `src/workers/scheduled-handler.mjs` — cron errors silenced
- `src/sharing/share-cockpit.mjs` (2 instances) — data loads silenced
- `src/workers/user-cockpit.mjs` — user data loads silenced

**What breaks:** When things go wrong in production, these blocks make debugging impossible. The most dangerous are the payment-related ones: if affiliate attribution, churn emission, or coupon recording fails, no error appears in logs. Issues could compound for weeks before anyone notices.

**Fix:** At minimum, add `console.warn` in each catch block. Critical paths (payment, billing) should log structured errors.

---

## BUG-15: Stripe webhook does not reject missing secret — accepts any payload

**File:** `src/workers/payment-handler.mjs` lines 270–280  
**Severity:** CRITICAL  
**Dimension:** Auth/AuthZ Gap  

```js
async function handleStripeWebhook(request, env) {
  const payload = await request.text();
  const signature = request.headers.get('stripe-signature');

  if (env.STRIPE_WEBHOOK_SECRET) {
    const valid = await verifyStripeSignature(payload, signature, env.STRIPE_WEBHOOK_SECRET);
    if (!valid) { console.warn('[Stripe Webhook] Invalid sig'); return jsonResp({ error: 'Invalid signature' }, 400); }
  }
  // ← if STRIPE_WEBHOOK_SECRET not set, ANY payload is accepted and processed

  let event;
  try { event = JSON.parse(payload); } catch { return jsonResp({ error: 'Invalid JSON' }, 400); }
```

**What breaks:** If `STRIPE_WEBHOOK_SECRET` is not set (misconfiguration, missing secret during deployment), the entire signature check is skipped. An attacker can send any JSON payload to the Stripe webhook endpoint and trigger arbitrary purchase fulfilment — including granting subscriptions, credits, or plan upgrades to any email address.

Contrast with the Razorpay webhook handler (line 140) which *rejects* when `RAZORPAY_WEBHOOK_SECRET` is not set. The Stripe handler silently continues.

**Fix:** Mirror the Razorpay pattern: `if (!env.STRIPE_WEBHOOK_SECRET) return jsonResp({ error: 'Webhook not configured' }, 503);`

---

## BUG-16: `isAuthorizedAPIRequest` trusts client-supplied `Origin` / `Referer` headers

**File:** `src/workers/middleware.mjs` lines 39–51  
**Severity:** HIGH  
**Dimension:** Auth/AuthZ Gap  

```js
export function isAuthorizedAPIRequest(request, env) {
  const auth = request.headers.get('Authorization');
  if (auth && verifyAdminToken(auth, env)) return true;

  const origin = request.headers.get('Origin') || '';
  const referer = request.headers.get('Referer') || '';
  const workerUrl = new URL(request.url);
  const self = workerUrl.origin;

  if (origin === self || referer.startsWith(self + '/')) return true;

  return false;
}
```

**What breaks:** `Origin` and `Referer` headers are client-controlled and trivially spoofable. Any HTTP client (curl, Postman, scripts) can set `Origin: https://your-worker.workers.dev` and gain "authorized" API access without a bearer token. This is used as a guard on `/api/*` routes. While browsers enforce CORS, non-browser clients bypass this entirely.

**Fix:** For sensitive operations, require a bearer token or session cookie rather than header-based origin checks.

---

## BUG-17: `corsHeaders` reflects arbitrary `Origin` — CORS misconfiguration

**File:** `src/workers/middleware.mjs` lines 107–115  
**Severity:** HIGH  
**Dimension:** Security  

```js
export function corsHeaders(request) {
  const origin = request.headers.get('Origin') || '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': String(TTL.CORS_MAX_AGE)
  };
}
```

**What breaks:** Every request's `Origin` header is reflected back as `Access-Control-Allow-Origin`. This means any website can make authenticated cross-origin requests to your API (if credentials mode is used). Combined with BUG-16's same-origin check, a malicious page can read API responses. Effectively equivalent to `Access-Control-Allow-Origin: *` with credentials.

**Fix:** Maintain an allowlist of permitted origins and validate against it. Reject or use `*` (without credentials) for unknown origins.

---

## BUG-18: `parseInt(days)` allows negative values for analytics queries

**File:** `src/workers/api-routes.mjs` line 308  
**Severity:** LOW  
**Dimension:** API Edge Cases  

```js
const days = parseInt(url.searchParams.get('days')) || 30;
```

**What breaks:** `?days=-100` parses to `-100`, which is truthy and doesn't trigger the `|| 30` fallback. The downstream impact tracker computes a negative time window, potentially returning all historical data or empty results depending on implementation. Not a crash, but unintended behavior.

**Fix:** `const days = Math.max(1, Math.min(365, parseInt(url.searchParams.get('days')) || 30));`

---

## BUG-19: Share owner index grows unbounded — no cleanup

**File:** `src/sharing/share-token-manager.mjs` lines 175–177  
**Severity:** MEDIUM  
**Dimension:** Performance / Data Integrity  

```js
  const indexKey = SHARE_KV_KEYS.byOwner(owner);
  const existingIndex = await kv.get(indexKey, 'json') || [];
  existingIndex.push(token);
  await kv.put(indexKey, JSON.stringify(existingIndex));
```

**What breaks:** Tokens are appended to the owner index but never removed when they expire (KV TTL deletes the token record but not the index entry). `listShares()` (line 249) tries to fetch each token — for a power user with hundreds of expired shares, this means hundreds of KV GET misses per request, wasting KV read quota and slowing the API.

**Fix:** Prune stale tokens from the index in `listShares()` (there's partial logic at line 264+ but the index is not always written back).

---

## BUG-20: `addCredits` throws while `consumeCredits` returns error — inconsistent API

**File:** `src/database/credit-manager.mjs` lines 37 vs 99  
**Severity:** LOW  
**Dimension:** Error Handling  

```js
// consumeCredits line 41:
if (amount <= 0) {
  return { success: false, reason: 'Amount must be positive' };
}

// addCredits line 99:
if (amount <= 0) {
  throw new Error('Amount must be positive');
}
```

**What breaks:** `consumeCredits` returns `{ success: false }` on input validation and catch errors, while `addCredits` throws on the same condition. Callers that expect a consistent return-value error contract (like `fulfillPurchase`) will get an unhandled exception from `addCredits` if passed a bad amount, but a graceful error from `consumeCredits`. This asymmetry makes error handling fragile.

**Fix:** Standardize both functions to either throw or return error objects.

---

## BUG-21: Coupon code `.toUpperCase()` crash if coupon is null in fulfillPurchase

**File:** `src/workers/payment-handler.mjs` line 426  
**Severity:** LOW  
**Dimension:** NULL/UNDEFINED Crash  

```js
// In fulfillPurchase credits case, line 426:
const coupon = COUPONS[p.coupon.toUpperCase()];  // ← no optional chaining
```

**What breaks:** `p.coupon.toUpperCase()` crashes if `p.coupon` is `null` or `undefined`. The `handleCheckout` function properly uses `coupon?.toUpperCase()`, but `fulfillPurchase` is also called from webhook handlers where `coupon` comes from Zod-parsed notes with `.default('')` — so it's usually an empty string, not null. However, the direct call from `handlePaymentVerify` (line 940) passes `coupon` from `body.coupon` without validation, which could be `null`.

**Fix:** Use `p.coupon?.toUpperCase()` or guard with `if (p.coupon)` before the COUPONS lookup.

---

## Appendix: Patterns Confirmed NOT Bugs

1. **`getBrand()` vs `getBranding()`** — `share-cockpit.mjs` line 199 uses `tenant?.getBrand?.()` which is the correct method name per `tenant-context.mjs` line 234. `share-management-page.mjs` line 57 defensively tries both.

2. **`constantTimeEqual` length check** — The early return on mismatched length is safe since both sides are always SHA-256 HMAC hex output (64 chars).

3. **Razorpay webhook missing-secret handling** — Correctly rejects with 503 when `RAZORPAY_WEBHOOK_SECRET` is not set (line 140).

4. **NaN guards in geo rendering, Invalid Date in action-view, sectionGate, buildClientDataJSON** — Confirmed as already fixed per the user's instructions.
