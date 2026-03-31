# Security & Compliance Audit — Domains D4–D7

**Project:** visibility-analytics (Cloudflare Workers)  
**Scope:** D4 — PII in Logs/Storage · D5 — Public Endpoint Security · D6 — Secrets Exposure · D7 — GDPR/Delete Completeness  
**Audit method:** Static read-only code review  
**Prior sessions:** D1–D3 (auth, CORS, input validation) completed separately  

---

## Severity Legend

| Label | Meaning |
|---|---|
| **CRITICAL** | Active compliance violation or exploitable with no mitigating control |
| **HIGH** | Material security or compliance gap; must be fixed before next production deploy |
| **MEDIUM** | Defense-in-depth gap; should be fixed in the near term |
| **LOW** | Code quality / hygiene issue; fix opportunistically |
| **CONTROL** | Positive finding — verified mitigating control |

---

## D4 — PII Exposure in Logs and Storage

### D4-01 · HIGH · Plaintext email addresses in production log stream

**Finding:** `src/notifications/user-comms.mjs` emits user email addresses into `console.log()` at seven locations. In Cloudflare Workers, `console.log` output is forwarded to Workers Tail / Logpush destinations, which may include third-party SIEM tools, audit buckets, or developer consoles with broader access than the production KV store.

**Evidence:**
- [src/notifications/user-comms.mjs](src/notifications/user-comms.mjs#L143) `console.log('[UserComms] Welcome email already sent to ${email}')`
- [src/notifications/user-comms.mjs](src/notifications/user-comms.mjs#L171) `console.log('[UserComms] ✓ Welcome email sent to ${email}')`
- [src/notifications/user-comms.mjs](src/notifications/user-comms.mjs#L383) `console.log('[UserComms] ✓ ${stage.id} email sent to ${email}')`
- [src/notifications/user-comms.mjs](src/notifications/user-comms.mjs#L431) `console.log('[UserComms] ✓ Trial expiring (${threshold}d) email sent to ${email}')`
- [src/notifications/user-comms.mjs](src/notifications/user-comms.mjs#L472) `console.log('[UserComms] ✓ Plan expired email sent to ${email}')`
- [src/notifications/user-comms.mjs](src/notifications/user-comms.mjs#L512) `console.log('[UserComms] ✓ Credit low email sent to ${email}')`
- [src/notifications/user-comms.mjs](src/notifications/user-comms.mjs#L558) `console.log('[UserComms] ✓ Re-engagement email sent to ${email}')`

**Risk:** GDPR Article 5(1)(f) — integrity and confidentiality. Email addresses in log streams constitute uncontrolled personal data transfer; log retention policies rarely align with data minimisation requirements.

**Recommendation:** Replace the email with a truncated identifier in all log messages. The existing `maskEmail()` utility in `src/sharing/share-cockpit.mjs` (or equivalent in a shared utils module) should be used. Example:

```js
// Before
console.log(`[UserComms] ✓ Welcome email sent to ${email}`);
// After
console.log(`[UserComms] ✓ Welcome email sent to ${maskEmail(email)}`);
```

---

### D4-02 · HIGH · Raw email address as KV key in event bus (lead capture)

**Finding:** `src/platform/event-bus.mjs` line 536 constructs a KV key using the plaintext email address: `` `lead:email:${identity.email}` ``. KV keys are visible in the Cloudflare dashboard, billing logs, and any KV list operation, without the encryption that protects the stored _value_.

**Evidence:**
- [src/platform/event-bus.mjs](src/platform/event-bus.mjs#L536) `return \`lead:email:${identity.email}\``
- [src/platform/event-bus.mjs](src/platform/event-bus.mjs#L294) `identity: { email: identity.email || null, ... }` stored in every event record
- [src/platform/event-bus.mjs](src/platform/event-bus.mjs#L316) `env.KV_ANALYTICS.put('evt:${eventId}', JSON.stringify(event), ...)` — event object with `identity.email`

**Contrast:** `src/workers/free-audit.mjs` correctly uses `hashKVKey('prospect', email)` and `encryptObjectPII()` when storing prospect data. The event bus should follow the same pattern.

**Risk:** KV key enumeration leaks a full list of email addresses with no decryption step. Additionally, event records persisted to KV include plaintext email in the JSON body.

**Recommendation:**
1. Replace `` `lead:email:${identity.email}` `` with `` `lead:email:${await hashEmail(identity.email)}` `` (import `hashEmail` from `src/shared/pii-safe.mjs`).
2. Either omit `identity.email` from the stored event body, or encrypt it with `encryptPII(email, env.ENCRYPTION_KEY)` before storage.

---

### D4-03 · HIGH · Silent plaintext fallback when `ENCRYPTION_KEY` is absent (`pii-safe.mjs`)

**Finding:** `src/shared/pii-safe.mjs` line 56 silently returns the plaintext value when `encryptionKey` is falsy:

```js
if (!encryptionKey) return plaintext || '';
```

No log warning is emitted to signal that encryption is being bypassed. `OAUTH_ENCRYPTION_KEY` is listed in `RECOMMENDED_SECRETS` (not `REQUIRED_SECRETS`) in `src/workers/middleware.mjs` line 229, so this path is reachable in any environment where the secret is not deployed.

**Evidence:**
- [src/shared/pii-safe.mjs](src/shared/pii-safe.mjs#L56) silent fallback to plaintext
- [src/workers/middleware.mjs](src/workers/middleware.mjs#L229) `RECOMMENDED_SECRETS = ['OAUTH_ENCRYPTION_KEY', ...]` — only warns
- [shopify-app/src/auth/oauth.mjs](shopify-app/src/auth/oauth.mjs#L127-L129) silent catch: `"pii-safe not available in shopify context — store plaintext"` → `KV_SHOP_DATA.put('shop-email:${shop}', safeEmail)` with plaintext fallback

**Risk:** A misconfigured or newly-cloned environment silently degrades to storing PII in plaintext across all callers of `encryptPII()`. The `shopify-app/oauth.mjs` case goes further — it catches the import failure entirely and stores plaintext without any observable signal.

**Recommendation:**
1. Elevate `OAUTH_ENCRYPTION_KEY` (and the shared `ENCRYPTION_KEY`) to `REQUIRED_SECRETS` or emit a `console.warn` from the fallback path of `encryptPII()`.
2. In `shopify-app/src/auth/oauth.mjs`, replace the silent catch with: `console.warn('[oauth] PII encryption unavailable — shop-email stored plaintext')` at minimum, or refactor the module to accept the encryption key as a parameter rather than using a dynamic import.

---

### D4-04 · MEDIUM · `__remember` cookie stores base64-encoded email (not encrypted)

**Finding:** `src/workers/session.mjs` line 169 stores the user email as `btoa(email)` in the `__remember` cookie with a 90-day lifetime. Base64 is trivially reversible; it provides zero confidentiality.

**Evidence:**
- [src/workers/session.mjs](src/workers/session.mjs#L165) `createRememberCookie(email)` → `btoa(email)` stored in `__remember`
- [src/workers/session.mjs](src/workers/session.mjs#L188) `getRememberedEmail()` → `atob(match[1])` to recover email
- Cookie is read by the `quick-login` route in `src/workers/index-notification.mjs` line 486

**Mitigating context:** The cookie is `HttpOnly`, `Secure`, and `SameSite=Lax` — it is not accessible to JavaScript and is only sent over HTTPS. The primary risk is in server-side log leakage of the raw cookie header or a worker bug that echoes headers.

**Risk:** The email is recoverable by anyone with access to the raw HTTP request (e.g., reverse proxies, Workers Tail with header logging, Cloudflare Access logs). GDPR Article 25 (privacy by design) applies.

**Recommendation:** Store a HMAC of the email (keyed with `ADMIN_TOKEN` or a dedicated cookie-signing key) rather than the raw value, or replace the remember-me flow with a short-lived, opaque lookup token stored in KV.

---

### D4-05 · LOW · Customer ID in GDPR webhook debug logs

**Finding:** `shopify-app/src/gdpr/endpoints.mjs` lines 69 and 93 log the Shopify `customer.id` in `console.log()`. While `customer.id` alone is an opaque Shopify identifier (not a direct personal identifier), it is a pseudonymous reference that could be combined with API calls to recover full customer data.

**Evidence:**
- [shopify-app/src/gdpr/endpoints.mjs](shopify-app/src/gdpr/endpoints.mjs#L69) `console.log([gdpr] Customer data request from ${shop}, customer: ${payload.customer?.id})`
- [shopify-app/src/gdpr/endpoints.mjs](shopify-app/src/gdpr/endpoints.mjs#L93) `console.log([gdpr] Customer redact from ${shop}, customer: ${payload.customer?.id})`

**Recommendation:** Replace with `console.log('[gdpr] Customer redact received', { shop })` — omit the customer ID from log output.

---

### D4-CONTROL · Positive controls verified

- `src/workers/free-audit.mjs` uses `hashKVKey('prospect', email)` and `encryptObjectPII(prospect, env.ENCRYPTION_KEY)` — correct PII-safe storage pattern.
- `src/shared/pii-safe.mjs` `hashEmail()` uses SHA-256 with normalized input — suitable deterministic identifier for KV key lookups.
- Session cookie in `src/workers/session.mjs`: `HttpOnly`, `Secure`, `SameSite=Lax` — correct browser-transport controls.
- `src/platform/logger.mjs` is present; if it implements `redactObject()` it provides some structured-log sanitisation.
- OAuth tokens at rest: AES-256-GCM with random 96-bit IV in `src/oauth/token-manager.mjs`.

---

## D5 — Public Endpoint Security

### D5-01 · MEDIUM · SSRF bypass via open redirect in `contact-extractor.mjs`

**Finding:** `src/enrichment/contact-extractor.mjs` lines 185 and 635 use `redirect: 'follow'` when fetching pages from the audited site, with no SSRF re-validation of the final destination URL after redirects are followed.

**Evidence:**
- [src/enrichment/contact-extractor.mjs](src/enrichment/contact-extractor.mjs#L185) `fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(CONTACT_FETCH_TIMEOUT) })`
- [src/enrichment/contact-extractor.mjs](src/enrichment/contact-extractor.mjs#L635) second `redirect: 'follow'` fetch
- [src/workers/free-audit.mjs](src/workers/free-audit.mjs#L83) `isPrivateOrReserved()` — validates the _original_ user-supplied URL only

**Attack path:** Attacker submits `https://attacker.example/` for audit. That server returns a 301 redirect to `http://169.254.169.254/latest/meta-data/`. The Workers runtime follows the redirect; `isPrivateOrReserved()` is never re-evaluated. In Cloudflare Workers the runtime sandbox limits direct access to AWS-style metadata endpoints, but internal service URLs or other Workers via `service://` could be reachable depending on routing config.

**Risk:** Partial SSRF. Severity is mitigated by the Cloudflare sandbox isolation but the control gap is real and should be closed.

**Recommendation:** After each redirect, re-validate the destination hostname before following:
```js
const resp = await fetch(url, { redirect: 'manual', signal: ... });
if (resp.status >= 300 && resp.status < 400) {
  const location = resp.headers.get('location');
  const dest = new URL(location, url);
  if (isPrivateOrReserved(dest.hostname)) throw new Error('SSRF guard: redirect to private host');
  // follow manually
}
```
Alternatively use `redirect: 'manual'` and follow only safe redirects.

---

### D5-02 · LOW · Free-audit SSRF guard is applied but redirect still followed

**Finding:** `src/workers/free-audit.mjs` correctly calls `isPrivateOrReserved()` on the user-supplied URL (lines 259/275) but then passes `redirect: 'follow'` to its own fetch at line 312. This is a separate call from `contact-extractor.mjs` but has the same conceptual gap.

**Evidence:**
- [src/workers/free-audit.mjs](src/workers/free-audit.mjs#L259) SSRF guard on input
- [src/workers/free-audit.mjs](src/workers/free-audit.mjs#L312) `redirect: 'follow'` on the crawl fetch

**Recommendation:** Same as D5-01 — validate redirect destinations before following.

---

### D5-CONTROL · Positive controls verified

- `src/workers/free-audit.mjs` `isPrivateOrReserved(hostname)` (line 83): comprehensive — covers RFC1918 ranges, loopback, link-local, metadata ranges, `.local` / `.internal` TLDs.
- Rate limiting: `checkAuditRateLimit()` called at lines 279–280 before any external fetch.
- 10-second timeout on all external requests (`AbortSignal.timeout(10_000)`).
- GDPR webhook endpoints: HMAC-SHA256 verified with `verifyWebhookHmac(rawBody, hmac, env.SHOPIFY_API_SECRET)` before any processing ([shopify-app/src/gdpr/endpoints.mjs](shopify-app/src/gdpr/endpoints.mjs#L36)).
- CSRF protection on OAuth `initiate()`: 256-bit random state, 10-min TTL, single-use deletion.
- Open-redirect guard in OAuth: `rawReturnUrl.startsWith('/') && !rawReturnUrl.startsWith('//')`.

---

## D6 — Secrets Exposure Surfaces

### D6-01 · HIGH · `ENCRYPTION_KEY` / `OAUTH_ENCRYPTION_KEY` demoted to "recommended" — silent degradation

**Finding:** `src/workers/middleware.mjs` classifies `OAUTH_ENCRYPTION_KEY`, `GOOGLE_CLIENT_ID`, and `GOOGLE_CLIENT_SECRET` as `RECOMMENDED_SECRETS` (line 229). The `validateRequiredSecrets(env)` function logs a warning when they are absent but does _not_ throw or return a non-2xx response. If `ENCRYPTION_KEY` is unset, `pii-safe.mjs` silently stores PII as plaintext across all callers (see D4-03).

**Evidence:**
- [src/workers/middleware.mjs](src/workers/middleware.mjs#L226) `REQUIRED_SECRETS = ['ADMIN_TOKEN']`
- [src/workers/middleware.mjs](src/workers/middleware.mjs#L229) `RECOMMENDED_SECRETS = ['OAUTH_ENCRYPTION_KEY', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET']`
- [src/shared/pii-safe.mjs](src/shared/pii-safe.mjs#L56) `if (!encryptionKey) return plaintext || ''`

**Risk:** The gap between `REQUIRED` and `RECOMMENDED` allows a production deployment to run without PII encryption across all KV stores. No operator alert is generated at the time PII is written.

**Recommendation:**
1. Move `ENCRYPTION_KEY` (used for PII field encryption in KV) and `OAUTH_ENCRYPTION_KEY` (used for OAuth token encryption) to `REQUIRED_SECRETS`.
2. If a soft-start behaviour is needed for `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` (OAuth not always configured), keep those as `RECOMMENDED` but emit a `console.error` from `encryptPII()` when the fallback path is hit.

---

### D6-02 · LOW · `FF_STRICT_INTERNAL_AUTH = "false"` in development environment

**Finding:** `config/wrangler.toml` line 223 sets `FF_STRICT_INTERNAL_AUTH = "false"` in the `[env.development]` block. When this flag is off, `isServiceBindingOrAdmin()` in `src/workers/middleware.mjs` accepts requests bearing a `cf-worker` header from known worker hostnames and also trusts requests from `localhost` / `127.0.0.1` without secret verification.

**Evidence:**
- [config/wrangler.toml](config/wrangler.toml#L223) `FF_STRICT_INTERNAL_AUTH = "false"` (development only)
- [src/workers/middleware.mjs](src/workers/middleware.mjs#L191) `cf-worker` header check
- [src/workers/middleware.mjs](src/workers/middleware.mjs#L203) localhost trust

**Risk:** Low in isolation — this only affects the dev environment. However, if a developer accidentally tests against a production dataset through a local proxy, internal routes are unauthenticated. The `cf-worker` header is also trivially spoofable in any non-Cloudflare context.

**Recommendation:** Document the expected dev-only scope of this flag in `wrangler.toml` and ensure `FF_STRICT_INTERNAL_AUTH = "true"` is confirmed on all production/staging environments (currently true per wrangler.toml lines 127/198 for main/production — correct).

---

### D6-CONTROL · Positive controls verified

- All secrets (`ADMIN_TOKEN`, `SHOPIFY_API_SECRET`, `OAUTH_ENCRYPTION_KEY`, etc.) are managed as Wrangler `[secrets]`, not committed in `[vars]` or source code; `.gitignore` explicitly excludes `google secrets/` and credential files.
- `verifyAdminToken()` uses `crypto.subtle` timing-safe comparison with rollover token support.
- AES-256-GCM for OAuth tokens at rest with hard-fail (`throw`) if `OAUTH_ENCRYPTION_KEY` missing in `token-manager.mjs`.
- Agent API keys stored as SHA-256 hashes in D1 table `agent_api_keys` — plaintext key never persisted.
- `revokeAndDelete()` revokes refresh token with Google API _and_ deletes all three KV entries (`:tokens`, `:metadata`, `:refresh-state`) atomically.

---

## D7 — GDPR / Data Deletion Completeness

### D7-01 · CRITICAL · Full GDPR lifecycle machinery disabled in all environments

**Finding:** `config/wrangler.toml` sets `FF_UNINSTALL_POLICY_ENFORCE = "false"` in every environment block — default (line 127), production (line 198), and development (line 235). This flag gates the entire lifecycle state machine:

- `shopify-app/src/webhooks/handler.mjs` `handleAppUninstalled()`: when `FF=OFF`, only writes a 60-day-TTL KV marker (`uninstalled:${shop}`). No automation pause, no grace-period scheduling, no lifecycle state transition.
- `src/workers/scheduled-handler.mjs` `runScheduledPurgeCheck()`: never called (`if (FF_UNINSTALL_POLICY_ENFORCE=ON)` gate).
- `shopify-app/src/gdpr/endpoints.mjs` `handleShopRedact()`: falls through to legacy manual delete loop (limited key set, no R2 cleanup via lifecycle).
- `src/api/v1-routes.mjs` `GET /shop/lifecycle`: returns 404 (gated by same flag) — no observability into lifecycle state.

**Evidence:**
- [config/wrangler.toml](config/wrangler.toml#L127) `FF_UNINSTALL_POLICY_ENFORCE = "false"` (default)
- [config/wrangler.toml](config/wrangler.toml#L198) `FF_UNINSTALL_POLICY_ENFORCE = "false"` (production)
- [config/wrangler.toml](config/wrangler.toml#L235) `FF_UNINSTALL_POLICY_ENFORCE = "false"` (development)
- [shopify-app/src/webhooks/handler.mjs](shopify-app/src/webhooks/handler.mjs#L179) legacy vs. policy-enforced uninstall branch
- [src/workers/scheduled-handler.mjs](src/workers/scheduled-handler.mjs#L220) `runScheduledPurgeCheck` behind flag

**Risk:** Shopify's Partner Program Agreement requires that shop data is deleted within 48 hours of receiving the `shop/redact` GDPR webhook. The legacy `handleShopRedact()` path does perform _some_ KV deletion but it relies on a partial, manually-maintained key list rather than the comprehensive `_purgeShopKv()` in `ShopLifecycle`. If any key suffix is missing from the legacy list, data is silently retained beyond the compliance deadline.

Additionally, without the lifecycle state machine, there is no audit trail of shops that have completed purge vs. those still pending — creating a compliance observability gap.

**Recommendation:**
1. **Immediate**: Enable `FF_UNINSTALL_POLICY_ENFORCE = "true"` in the `[env.production]` block of `wrangler.toml`. The full `ShopLifecycle` path is implemented and tested.
2. Audit the legacy `handleShopRedact()` key-deletion loop against the `GDPR_SHOP_KEYS` array (28 suffixes) in `shopify-app/src/config/constants.mjs` to verify no keys are missed while the flag is off.
3. Re-enable the `GET /api/v1/shop/lifecycle` route (remove the `_requireUninstallLifecycleGate` guard or make it return current legacy state when flag is off) to restore operational observability.

---

### D7-02 · HIGH · `scheduledPurgeCheck()` marks shops `PENDING_PURGE` but never deletes data

**Finding:** `src/platform/shop-lifecycle.mjs` `scheduledPurgeCheck()` (line 583) transitions shops from `UNINSTALLED` to `PENDING_PURGE` state after the 30-day grace period. It does _not_ call `_purgeShopKv()` or `onGDPRRequest('shop/redact')`. The actual data deletion depends entirely on Shopify delivering the `shop/redact` webhook.

**Evidence:**
- [src/platform/shop-lifecycle.mjs](src/platform/shop-lifecycle.mjs#L583) `scheduledPurgeCheck()` — state transition only
- [src/platform/shop-lifecycle.mjs](src/platform/shop-lifecycle.mjs#L311) `_purgeShopKv()` — full deletion (not called from scheduled check)
- [src/platform/shop-lifecycle.mjs](src/platform/shop-lifecycle.mjs#L451) `onGDPRRequest('shop/redact')` — full purge entry point

**Risk:** If Shopify fails to deliver the `shop/redact` webhook (a documented possibility — Shopify retries for 48h then stops), shops remain in `PENDING_PURGE` state indefinitely with data intact. There is no self-healing purge path.

**Recommendation:** In `scheduledPurgeCheck()`, for shops that have been in `PENDING_PURGE` longer than a configurable threshold (e.g., 3 days), call `_purgeShopKv()` directly as a self-healing fallback. Log the event for compliance audit purposes.

---

### D7-03 · MEDIUM · `customers/redact` handler performs metadata-only update, no data check

**Finding:** `src/platform/shop-lifecycle.mjs` line 486 handles the `customers/redact` GDPR webhook by updating metadata only, explicitly noting that "no customer-level data is stored." This is the correct response _if_ the assumption holds.

**Evidence:**
- [src/platform/shop-lifecycle.mjs](src/platform/shop-lifecycle.mjs#L486) `customers/redact` branch — metadata update only

**Risk:** If future development stores customer-level data (e.g., in a new D1 table or KV namespace), this handler will silently become non-compliant. There is no assertion or test verifying the "no customer data" assumption.

**Recommendation:** Add a comment and a test covering this assumption explicitly (e.g., `// GDPR: app stores no customer-level records; if this changes, this handler must be updated`). Consider a lightweight registry pattern where new data stores register themselves with the GDPR deletion handler at module load time.

---

### D7-04 · LOW · `GET /api/v1/shop/lifecycle` returns 404 in all environments — no lifecycle observability

**Finding:** `src/api/v1-routes.mjs` gates `GET /shop/lifecycle` behind `_requireUninstallLifecycleGate` which returns 404 when `FF_UNINSTALL_POLICY_ENFORCE=OFF`. Since the flag is off in all environments, operators have no API surface to inspect the current lifecycle state of any shop.

**Evidence:**
- [src/api/v1-routes.mjs](src/api/v1-routes.mjs#L625) `GET /shop/lifecycle` behind lifecycle gate

**Recommendation:** Decouple the read route from the enforcement flag. Allow `GET /shop/lifecycle` to return current state (even if the state transitions are managed by the legacy path) to restore operational visibility.

---

### D7-CONTROL · Positive controls verified

- `_purgeShopKv()` in `shop-lifecycle.mjs` deletes all `shop:${shopId}:*` KV keys, subscription, session, and R2 objects via bulk delete — comprehensive when triggered.
- `GDPR_SHOP_KEYS` in `shopify-app/src/config/constants.mjs`: 28 key suffixes covering analytics, sessions, config, billing, and owner data — thorough enumeration.
- All GDPR webhooks (shop/redact, customers/redact, customers/data_request) are HMAC-SHA256 verified before any processing.
- `revokeAndDelete()` in `token-manager.mjs` revokes Google OAuth tokens live before KV deletion — prevents orphaned access grants.
- `customers/data_request` correctly exports a full KV snapshot for the data subject access request path.

---

## Summary Table

| ID | Domain | Severity | File | Status |
|---|---|---|---|---|
| D4-01 | PII Logging | HIGH | `src/notifications/user-comms.mjs:143,171,383,431,472,512,558` | Open |
| D4-02 | PII in KV key | HIGH | `src/platform/event-bus.mjs:536` | Open |
| D4-03 | Silent PII encryption fallback | HIGH | `src/shared/pii-safe.mjs:56`, `shopify-app/src/auth/oauth.mjs:127` | Open |
| D4-04 | btoa cookie (reversible email) | MEDIUM | `src/workers/session.mjs:165` | Open |
| D4-05 | Customer ID in GDPR logs | LOW | `shopify-app/src/gdpr/endpoints.mjs:69,93` | Open |
| D5-01 | SSRF via redirect (contact-extractor) | MEDIUM | `src/enrichment/contact-extractor.mjs:185,635` | Open |
| D5-02 | SSRF via redirect (free-audit fetch) | LOW | `src/workers/free-audit.mjs:312` | Open |
| D6-01 | ENCRYPTION_KEY only "recommended" | HIGH | `src/workers/middleware.mjs:229` | Open |
| D6-02 | FF_STRICT_INTERNAL_AUTH=false in dev | LOW | `config/wrangler.toml:223` | Open |
| D7-01 | GDPR lifecycle disabled in all envs | CRITICAL | `config/wrangler.toml:127,198,235` | Open |
| D7-02 | scheduledPurgeCheck doesn't purge | HIGH | `src/platform/shop-lifecycle.mjs:583` | Open |
| D7-03 | customers/redact assumption untested | MEDIUM | `src/platform/shop-lifecycle.mjs:486` | Open |
| D7-04 | Lifecycle route returns 404 everywhere | LOW | `src/api/v1-routes.mjs:625` | Open |

---

## Recommended Fix Priority

**Immediate (before next production deploy):**
1. **D7-01** — Enable `FF_UNINSTALL_POLICY_ENFORCE = "true"` in `[env.production]` (wrangler.toml).
2. **D6-01** — Move `ENCRYPTION_KEY` to `REQUIRED_SECRETS`; emit `console.error` from fallback path.
3. **D4-01** — Mask email in all `user-comms.mjs` log statements.
4. **D4-02** — Hash the KV key in `event-bus.mjs` lead capture path.

**Near-term (next sprint):**
5. **D7-02** — Add self-healing purge fallback in `scheduledPurgeCheck()`.
6. **D4-03** — Add warning in `shopify-app/src/auth/oauth.mjs` silent catch; fix `pii-safe.mjs` fallback.
7. **D5-01** — Validate redirect destinations in `contact-extractor.mjs` before following.
8. **D4-04** — Replace `btoa(email)` in `__remember` cookie with HMAC-signed opaque token.

**Backlog:**
9. **D5-02** — Harden `free-audit.mjs` redirect chain.
10. **D7-03** — Add test assertion for "no customer data" assumption.
11. **D7-04** — Decouple `GET /shop/lifecycle` read route from enforcement flag.
12. **D4-05** — Remove customer ID from GDPR webhook debug logs.
13. **D6-02** — Add comment to `wrangler.toml` documenting dev-only scope of permissive flag.
