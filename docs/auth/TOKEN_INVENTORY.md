# Token Inventory & Auth Surface Analysis

_Generated: 2026-04-22_

This document catalogs every token, secret, and signing key used across the
visibility-analytics worker, the Shopify companion app, and local/dev scripts.
It is intended to be the single source of truth when debugging "works here,
breaks there" auth symptoms and to drive a consolidation/rotation plan.

## 1. Executive Summary

| Dimension | Status |
|---|---|
| Admin token path (primary + rollover) | PASS — timing-safe, rollover fully wired |
| Worker-to-worker `INTERNAL_SECRET` path | PASS — timing-safe, rollover fully wired |
| `SYSTEM_TOKEN` (documented as REQUIRED) | **DRIFT — zero consumers in `src/`** |
| `OAUTH_ENCRYPTION_KEY` classification | **DRIFT — marked RECOMMENDED, behaves as REQUIRED** |
| `MARKETING_ADMIN_TOKEN` | **DRIFT — only consumed by `scripts/admin-browser-proxy.mjs`**, falls back to `ADMIN_TOKEN` |
| `BING_WEBMASTER_API_KEY` | DRIFT — present in `.dev.vars`, no consumers |
| Webhook HMAC (Shopify/Stripe/Razorpay) | PASS — constant-time comparison |
| `TEST_KEY` (dev-only) | Uses `===`; acceptable (test endpoint only) |
| Sub-capability admin tokens (pricing/cron/insights) | **None exist** — every admin surface shares a single `ADMIN_TOKEN`; there is no `ADMIN_PRICING_TOKEN`, `ADMIN_CRON_TOKEN`, etc. |

The "something works here and breaks elsewhere" symptom is primarily driven by:

1. **Dual-name aliasing in scripts vs runtime.** Runtime reads `env.ADMIN_TOKEN` / `env.ADMIN_TOKEN_ROLLOVER`. Scripts and docs sometimes reference `ADMIN_API_TOKEN` (local alias only) and `MARKETING_ADMIN_TOKEN` (proxy script only). A user editing one and not the other sees 403 on one surface and 200 on another.
2. **Rollover window skew.** Live worker can be running with `ADMIN_TOKEN_ROLLOVER` as the only accepted value while local `.dev.vars` still has the old primary.
3. **`SYSTEM_TOKEN` ghost contract.** Documented as the marketing↔analytics link, but the code uses `INTERNAL_SECRET`. Anyone following the docs wires up the wrong secret.
4. **Feature-flag-dependent strictness** on `INTERNAL_SECRET` (`FF_STRICT_INTERNAL_AUTH`): when OFF, a hostname heuristic is trusted; when ON, only the header is. Flipping the flag per environment changes which requests pass.
5. **`OAUTH_ENCRYPTION_KEY` silently missing.** Validation only warns, so OAuth tokens can land in KV as plaintext-ish payloads that fail refresh later.

## 2. Canonical Key Name Registry

Use these names everywhere (code, docs, scripts, `.dev.vars`, `wrangler secret`).
Any other spelling is legacy and should be treated as a drift bug.

### 2.1 Admin surface
- `ADMIN_TOKEN` — primary admin bearer
- `ADMIN_TOKEN_ROLLOVER` — comma-separated list of accepted secondary tokens during rotation

### 2.2 Worker-to-worker
- `INTERNAL_SECRET` — primary internal-RPC header value
- `INTERNAL_SECRET_ROLLOVER` — rotation companion
- `AI_ENGINE_TOKEN` — outbound bearer for the `AI_ENGINE` service binding (optional; binding preferred)
- `FF_STRICT_INTERNAL_AUTH` (flag, not a secret) — forces header-only acceptance

### 2.3 Session / OAuth
- `ENCRYPTION_KEY` — PII field encryption (AES-256-GCM)
- `OAUTH_ENCRYPTION_KEY` — OAuth access/refresh token at-rest encryption
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` — Google OAuth app credentials
- `GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_KEY` — GSC service-account JSON
- `__session` — session cookie (HMAC-signed, HttpOnly, Secure)
- `remember:{id}` — quick-login KV entry (raw string — **do not JSON-serialize**)

### 2.4 Billing / Payments
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`

### 2.5 Shopify companion app
- `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`

### 2.6 External data / providers
- `CLOUDFLARE_API_TOKEN`
- `AHREFS_API_TOKEN`
- `PAGESPEED_API_KEY`
- `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `AZURE_OPENAI_API_KEY`
- `EMAIL_API_KEY` (fallback: `BREVO_API_KEY`, `SENDGRID_API_KEY`)

### 2.7 Compliance / misc
- `COMPLIANCE_AUDIT_WEBHOOK_TOKEN` — bearer for outbound compliance webhook
- `TEST_KEY` — dev-only header token for `x-test-key`

### 2.8 Known legacy / drift names (DO NOT use)
- `ADMIN_API_TOKEN` — local script alias only; runtime never reads it
- `MARKETING_ADMIN_TOKEN` / `MARKETING_ADMIN_TOKEN_ROLLOVER` — only `scripts/admin-browser-proxy.mjs` consumes these; they fall back to `ADMIN_TOKEN`
- `SYSTEM_TOKEN` / `SYSTEM_TOKEN_ROLLOVER` — documented in [SECRETS_MANAGEMENT.md](../SECRETS_MANAGEMENT.md) but no runtime consumer
- `BING_WEBMASTER_API_KEY` — stored but no consumer in `src/`
- `CRON_SECRET`, `CRON_TOKEN`, `WORKER_TOKEN`, `X-Admin-Token` header — searched, not found; do not introduce without adding a central validator

## 3. Full Inventory Table

Legend — Transport: how the token travels on the wire. Comparison: how it is
verified. Rollover: whether a `_ROLLOVER` companion is honored at verify time.

| Key | Source | Primary consumer | Validator | Transport | Rollover |
|---|---|---|---|---|---|
| `ADMIN_TOKEN` | wrangler secret / `config/.dev.vars` | `src/workers/middleware.mjs` `verifyAdminToken()`, `src/api/agent-auth.mjs` `resolveAgentIdentity()` | `_timingSafeEqual` via `_hasMatchingToken` | `Authorization: Bearer <token>` | Yes (`ADMIN_TOKEN_ROLLOVER`) |
| `ADMIN_TOKEN_ROLLOVER` | wrangler secret | same as above | same | n/a (server-side only) | n/a |
| `INTERNAL_SECRET` | wrangler secret | `src/workers/middleware.mjs` `isServiceBindingOrAdmin()`; outbound: `src/ai/ai-engine-client.mjs`, `src/platform/event-bus.mjs`, `src/platform/shop-lifecycle.mjs`, +10 sites | `_timingSafeEqual` | `X-Internal-Secret` | Yes (`INTERNAL_SECRET_ROLLOVER`) |
| `INTERNAL_SECRET_ROLLOVER` | wrangler secret | same | same | n/a | n/a |
| `AI_ENGINE_TOKEN` | wrangler secret | `src/ai/ai-engine-client.mjs` | Remote side validates | `Authorization: Bearer` | No |
| `ENCRYPTION_KEY` | wrangler secret | `src/utils/pii-safe.mjs`, `shopify-app/src/auth/oauth.mjs` | AES-256-GCM | n/a (at rest) | No |
| `OAUTH_ENCRYPTION_KEY` | wrangler secret | `src/oauth/token-manager.mjs` | AES-256-GCM | n/a (at rest) | No |
| `GOOGLE_CLIENT_ID` / `_SECRET` | wrangler secret | `src/oauth/token-manager.mjs`, `src/extractors/gsc.mjs` | Google OAuth flow | Form body / header | No |
| `GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_KEY` | wrangler secret | `src/extractors/gsc.mjs`, `src/extractors/gsc-indexing.mjs` | JWT sign | Bearer to Google | No |
| `SHOPIFY_API_KEY` | `shopify-app` wrangler secret | `shopify-app/src/auth/**` | OAuth / session-token HMAC | Multiple | No |
| `SHOPIFY_API_SECRET` | `shopify-app` wrangler secret | `shopify-app/src/auth/**`, `shopify-app/src/webhooks/handler.mjs`, `shopify-app/src/gdpr/endpoints.mjs` | `constantTimeEqual` on HMAC-SHA256 | `X-Shopify-Hmac-Sha256` | No |
| `STRIPE_SECRET_KEY` | wrangler secret | `src/workers/payment-handler.mjs` | Remote | `Authorization: Bearer` | No |
| `STRIPE_WEBHOOK_SECRET` | wrangler secret | `src/workers/payment-handler.mjs` | `constantTimeEqual` on HMAC | `Stripe-Signature` | No |
| `RAZORPAY_KEY_ID/_SECRET` | wrangler secret | `src/workers/payment-handler.mjs` | Basic auth | `Authorization: Basic` | No |
| `RAZORPAY_WEBHOOK_SECRET` | wrangler secret | `src/workers/payment-handler.mjs` | `constantTimeEqual` on HMAC | `X-Razorpay-Signature` | No |
| `EMAIL_API_KEY` (+ Brevo/SendGrid variants) | wrangler secret | `src/notifications/**` | Remote | Bearer | No |
| `CLOUDFLARE_API_TOKEN` | wrangler secret | `src/extractors/cloudflare*.mjs` | Remote | Bearer | No |
| `AHREFS_API_TOKEN` | wrangler secret | `src/extractors/backlinks.mjs` | Remote | Bearer | No |
| `PAGESPEED_API_KEY` | wrangler secret | `src/ai/orchestrator-content.mjs` | Remote | Query param | No |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `AZURE_OPENAI_API_KEY` | wrangler secret | `src/ai/ai-provider.mjs` | Remote | Bearer | No |
| `COMPLIANCE_AUDIT_WEBHOOK_TOKEN` | wrangler secret | `src/workers/scheduled-handler.mjs` | Remote | Bearer | No |
| `TEST_KEY` | wrangler secret (dev only) | `src/workers/middleware.mjs` `verifyTestKey()` | `===` (dev only) | `x-test-key` | No |

## 4. Admin Token Deep Dive

### 4.1 The single-token model

There is **one** admin authority: `ADMIN_TOKEN` (+ its rollover siblings).
Every admin/cockpit/cron surface resolves through the same validator:

- `verifyAdminToken(token, env)` — `src/workers/middleware.mjs`
- `isAuthorizedAPIRequest(request, env)` — wraps the above for the public API gateway
- `isServiceBindingOrAdmin(request, env)` — admin path for worker-to-worker; also accepts `INTERNAL_SECRET`
- `resolveAgentIdentity()` in `src/api/agent-auth.mjs` — emits `authMethod='admin_token'`, `email='__admin__'`

Every `/admin/*` route in `src/workers/index-notification.mjs` gates on
`isServiceBindingOrAdmin()`. No route defines its own ad-hoc check, and there
are **no sub-capability admin tokens** (no `ADMIN_PRICING_TOKEN`,
`ADMIN_CRON_TOKEN`, `ADMIN_INSIGHTS_TOKEN`, `ADMIN_GSC_TOKEN`, etc.).

### 4.2 Rollover mechanics

- Candidates are parsed from `ADMIN_TOKEN` **and** comma-separated
  `ADMIN_TOKEN_ROLLOVER` via `_parseTokenCandidates()`.
- Comparison loops through every candidate without early exit
  (`_hasMatchingToken`) to avoid timing leaks.
- Confirmed behavior: if the live worker's primary has rotated, the old value
  is still accepted via `ADMIN_TOKEN_ROLLOVER` until the rollover is cleared.

### 4.3 Common failure modes

| Symptom | Root cause | Fix |
|---|---|---|
| 403 on `/admin/cron-status` locally, 200 in prod | Local `.dev.vars` has stale `ADMIN_TOKEN`; prod still accepts it via rollover | Align `config/.dev.vars` or use the rollover value |
| Proxy (`localhost:9090`) works, direct call 403 | `scripts/admin-browser-proxy.mjs` auto-tries both primary and rollover; direct caller only sent primary | Use the proxy, or pass the rollover token explicitly |
| Script reads `ADMIN_API_TOKEN` | Local alias only; runtime ignores it | Rename to `ADMIN_TOKEN` / `ADMIN_TOKEN_ROLLOVER` |
| Cockpit loads, `/admin/run-insights` 403 | Session cookie present but request went through gateway path that requires bearer | Send `Authorization: Bearer <ADMIN_TOKEN>` on POSTs |

## 5. Worker-to-Worker Token Deep Dive

### 5.1 `INTERNAL_SECRET` (the real contract)

Inbound path — `isServiceBindingOrAdmin()` in `src/workers/middleware.mjs`:

1. Accept `Authorization: Bearer <ADMIN_TOKEN|ROLLOVER>` (same as admin path).
2. Accept localhost in dev.
3. If `FF_STRICT_INTERNAL_AUTH` is ON: **only** accept `X-Internal-Secret` (timing-safe).
4. Else: accept `X-Internal-Secret`, fall back to a cf-worker hostname heuristic (legacy).

Outbound path — 13+ call sites attach `X-Internal-Secret: env.INTERNAL_SECRET`
when available, notably:

- `src/ai/ai-engine-client.mjs` (AI engine)
- `src/platform/event-bus.mjs` (marketing/events)
- `src/platform/shop-lifecycle.mjs` (Shopify companion)

Rollover via `INTERNAL_SECRET_ROLLOVER` is honored the same way as the admin
rollover.

### 5.2 `SYSTEM_TOKEN` — ghost contract

[SECRETS_MANAGEMENT.md](../SECRETS_MANAGEMENT.md) lists `SYSTEM_TOKEN` (and a
rollover) as REQUIRED for "inter-service calls (analytics ↔ marketing)". Grep
across `src/`, `shopify-app/`, and tests returns **zero references**. Every
inter-service call uses `INTERNAL_SECRET`.

Action: either implement `SYSTEM_TOKEN` consumption (not recommended — duplicates
`INTERNAL_SECRET`) or remove it from the documented required list and add a
migration note.

### 5.3 `MARKETING_ADMIN_TOKEN` — proxy-only

Defined and parsed only in `scripts/admin-browser-proxy.mjs`. The candidate list
already falls back to `ADMIN_TOKEN`, so in practice this key never adds
functionality. It is a footgun for anyone reading the proxy script and assuming
the marketing worker accepts a distinct token.

Action: document explicitly as "proxy-only alias of ADMIN_TOKEN" or remove.

### 5.4 `AI_ENGINE_TOKEN`

Attached as outbound bearer when calling the `AI_ENGINE` service binding. If
missing while `INTERNAL_SECRET` is present, service-binding health reports
`degraded` with `connectionMethod=service-binding` and AI endpoints silently
401 from the app's perspective. This is a well-known local parity issue
(already captured in `/memories/repo/runtime-knowledge.md`).

## 6. Session & OAuth Tokens

| Item | Where | Transport / Storage |
|---|---|---|
| `__session` | `src/workers/session.mjs` | HttpOnly, Secure cookie; HMAC-signed. Cookie domain + SameSite honor per-tenant `auth-identity` policy. |
| `remember:{id}` | KV `KV_SESSIONS` | **Raw string** — writing JSON breaks `/my/quick-login` |
| OAuth access/refresh tokens | D1 via `src/oauth/token-manager.mjs` | AES-256-GCM using `OAUTH_ENCRYPTION_KEY` |
| `user:{email}:selected-site` | KV | Raw string (same pitfall as `remember:`) |
| OAuth state / nonce | In-memory or short-lived KV | Per-flow randoms, not user-facing secrets |

## 7. Detected Drift & Bugs

1. **`SYSTEM_TOKEN` unused.** Remove from docs or implement. (`SECRETS_MANAGEMENT.md`)
2. **`OAUTH_ENCRYPTION_KEY` classification.** Move from `RECOMMENDED_SECRETS` to `REQUIRED_SECRETS` in `src/workers/middleware.mjs`. Missing key should fail startup, not warn.
3. **`GOOGLE_CLIENT_SECRET` classification.** Same issue — OAuth cannot run without it; shouldn't be only RECOMMENDED.
4. **`MARKETING_ADMIN_TOKEN` in script only.** Rename or delete to avoid mis-training readers.
5. **`ADMIN_API_TOKEN` alias** in scripts/docs. Canonicalize to `ADMIN_TOKEN`.
6. **`BING_WEBMASTER_API_KEY`** present in `.dev.vars` with no consumers — remove or wire up.
7. **`FF_STRICT_INTERNAL_AUTH` asymmetry.** When OFF, hostname heuristic is trusted; when ON, only header. Document a per-env target state and move all envs to ON.
8. **`TEST_KEY` `===`.** Acceptable for dev-only, but the header is still registered on production workers via `wrangler.toml`; guard `verifyTestKey` to no-op outside dev or drop `TEST_KEY` from prod config.

## 8. Recommended Consolidation Actions

Priority 1 (security correctness):

- Promote `OAUTH_ENCRYPTION_KEY` (and `GOOGLE_CLIENT_SECRET` for envs where OAuth is on) to `REQUIRED_SECRETS`.
- Remove or implement `SYSTEM_TOKEN`. If implementing, make it an alias pass-through to `INTERNAL_SECRET` for one release then delete.
- Gate `verifyTestKey` behind `ENVIRONMENT !== 'production'`.

Priority 2 (operator clarity):

- Add a `docs/AUTH_CONTRACT.md` (or fold into this file) that is the *only* place describing which header each token type uses.
- Rename/retire `MARKETING_ADMIN_TOKEN`, `ADMIN_API_TOKEN`, `BING_WEBMASTER_API_KEY`.
- Update `SECRETS_MANAGEMENT.md` to reflect the true runtime contract (delete `SYSTEM_TOKEN`, add `INTERNAL_SECRET` + `OAUTH_ENCRYPTION_KEY` to REQUIRED).

Priority 3 (ops):

- Rotation runbook step: verify both primary and rollover secrets are deployed to *every* worker (analytics, marketing, shopify-app, ai-engine) before clearing rollover on any of them.
- Add a smoke test that asserts `/admin/cron-status` answers 200 with primary AND (when set) rollover.
- Add a smoke test that asserts an outbound worker-to-worker call carries `X-Internal-Secret` and fails-closed when `FF_STRICT_INTERNAL_AUTH=1`.

## 9. Quick-Reference Cheatsheet

Debugging "admin 403":

1. Which worker replied? `analytics` / `marketing` / `shopify-app`.
2. Which header did the client send? Must be `Authorization: Bearer`.
3. Is the token the live worker's current `ADMIN_TOKEN` or a value in `ADMIN_TOKEN_ROLLOVER`? Try both.
4. Are you going through `localhost:9090` proxy or direct? Proxy auto-retries rollover.
5. Is `config/.dev.vars` aligned with the live worker? (Rotation window.)

Debugging "worker-to-worker 401":

1. Does the caller set `X-Internal-Secret`? (Grep for the call site.)
2. Does the target worker have `INTERNAL_SECRET` bound? (`wrangler secret list`.)
3. Is `FF_STRICT_INTERNAL_AUTH` consistent between workers? (If ON in target and caller omits the header, 401.)
4. Rollover: is the caller sending the *new* value while the target still has only the *old* (or vice versa)?
5. For AI engine specifically: is `AI_ENGINE_TOKEN` also set?

Debugging "OAuth breaks after restart":

1. Is `OAUTH_ENCRYPTION_KEY` deployed? (Currently only RECOMMENDED — check presence manually.)
2. Is `GOOGLE_CLIENT_SECRET` deployed?
3. Was `remember:{id}` written as JSON instead of raw string?
