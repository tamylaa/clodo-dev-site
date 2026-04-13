# 48-Hour Change Review — 2026-04-10

## Scope and evidence base

This review covers the last ~48 hours of local work currently present on branch `cockpit-ssr-improvements`.

### Evidence used
- `git status`
  - branch is up to date with remote, but the current work is still **uncommitted/unpushed**
- `git diff --stat`
  - **55 tracked files changed**
  - **7,534 insertions / 533 deletions**
  - plus a substantial set of **new untracked files** (new config modules, service layers, tests, docs, migration)
- editor diagnostics
  - **no errors found**
- recent validation already run in the workspace
  - `npm run test:e2e:white-label` → **3/3 passed**
  - `npm run test:white-label; npm run type-check` → **171/171 tests passed**, type-check passed

---

## Executive assessment

The work delivered **real platform value** and materially improved the repo’s white-label maturity, billing/reseller readiness, auditability, and regression coverage.

However, the last 48 hours also introduced a **large new control-plane surface area** concentrated in a few high-impact files, especially:
- `src/workers/user-settings.mjs`
- `src/tenancy/tenant-api.mjs`
- `src/config/config-loader.mjs`
- `src/workers/session.mjs`
- `src/workers/billing-page-template.mjs`

### Bottom line
- **Value added:** high
- **Engineering leverage:** high
- **Current risk level:** **moderate-to-high until deployment hardening, commit discipline, and staged live validation are completed**

---

## What materially improved

## 1) White-label control plane moved from theming to real product infrastructure

### Real value created
The codebase now has first-class configuration and summary layers for:
- `domainControl`
- `tenantIsolation`
- `authIdentity`
- `communications`
- `billingReseller`

### Why this matters
This is not just UI theming anymore. The product now has a usable internal control plane for:
- partner-safe branding
- tenant hierarchy and data isolation posture
- enterprise auth scaffolding
- reseller billing posture
- communication policy and public-surface control

### Files driving this value
- `src/config/domain-control.mjs`
- `src/config/tenant-isolation.mjs`
- `src/config/auth-identity.mjs`
- `src/config/communications.mjs`
- `src/config/billing-reseller.mjs`
- `src/tenancy/*-service.mjs`

---

## 2) Auditability and rollback safety improved

### Real value created
`src/config/config-loader.mjs` now records config revision history with actor/source/reason metadata and supports restore/rollback workflows.

### Why this matters
This is a major operational improvement because white-label and tenant-level configuration can now be:
- traced
- reviewed
- rolled back
- surfaced in admin UX

### Strategic importance
This reduces blast radius from bad config publishes and is one of the strongest “real platform maturity” improvements in the recent work.

---

## 3) Reseller billing became a real system-of-record foundation

### Real value created
The repo now includes:
- D1-backed reseller price books
- downstream invoice export records
- JSON / CSV / PDF artifact generation
- partner-managed billing guidance surfaces

### Why this matters
This turns billing/reseller mode from a concept into something finance and operations can actually work with.

### Key files
- `migrations/0018_reseller_billing_records.sql`
- `src/database/reseller-billing-store.mjs`
- `src/tenancy/invoice-artifact-service.mjs`
- `src/tenancy/billing-reseller-service.mjs`

---

## 4) Regression coverage improved meaningfully

### Real value created
The white-label work is now backed by:
- lifecycle integration tests
- governance / rollback / auth-export tests
- browser surface E2E tests
- live smoke test scaffolding
- focused unit tests for billing, branding, session, pricing, config history, and services

### Why this matters
The new test suites already caught at least one real bug (`fxRate` handling in `billing-page-template.mjs`) and one real lifecycle issue (tenant reactivation path).

This is strong evidence that the testing investment is returning value, not just adding noise.

---

## 5) Public-surface vendor leakage is better controlled

### Real value created
Brand propagation now reaches:
- auth gate
- pricing/billing pages
- dashboard HTML
- free audit page
- support footer / cockpit banners
- request-aware OpenAPI server host
- public event naming / partner-safe communication surfaces

### Why this matters
This directly improves white-label credibility and reduces visible vendor leakage across customer-facing pages.

---

## Main shortcomings, risks, and potential failure points

## Risk 1 — Control-plane complexity is now concentrated in very large files
**Severity:** High

### Evidence
- `src/workers/user-settings.mjs` grew by roughly **2,282 lines** in the recent diff
- `src/tenancy/tenant-api.mjs` grew by roughly **1,604 lines**

### Concern
These files are now carrying too many responsibilities:
- input validation
- permission checks
- UI generation
- rollout guidance
- rollback surfaces
- domain automation hooks
- communications and auth controls
- billing configuration orchestration

### Failure mode
Future changes may cause:
- hidden regressions across unrelated concerns
- harder reviewability
- permission drift
- increased maintenance cost

### Recommendation
Refactor next into smaller modules:
- `settings-branding-view`
- `settings-domain-control-view`
- `settings-auth-view`
- `settings-communications-view`
- tenant route handlers by subdomain concern

---

## Risk 2 — White-label custom JS/CSS is powerful but creates a deliberate code-injection surface
**Severity:** High

### Evidence
`src/config/brand.mjs` now supports:
- `customCss`
- `customJs`
- runtime injection via `brandCSSOverrides(...)` and `brandScriptOverrides(...)`

### Concern
This is intentional for white-label flexibility, but it also means a compromised tenant config or unsafe admin action can inject arbitrary JS into public/customer-facing pages.

### Failure mode
- broken customer login/billing pages
- data leakage or session abuse
- CSP bypass-by-design for tenant-managed script content
- hard-to-debug production incidents caused by customer-provided scripts

### Recommendation
- keep this feature **owner-only / admin-only**
- add an explicit “dangerous advanced mode” gate
- consider allowlisting CSS-only by default and requiring a stricter review path for JS
- add event logging whenever custom JS is enabled/changed

---

## Risk 3 — Config size and audit-history growth can become an operational problem
**Severity:** High

### Evidence
The settings flow now supports uploaded assets/data URIs for:
- logo
- favicon
- OG image
- font files

and `config-loader` stores revision snapshots with `before` and `after` payloads.

### Concern
Large data URI assets + full snapshot history can inflate KV payload size quickly.

### Failure mode
- KV write latency increases
- revision history becomes expensive/noisy
- rollback snapshots become large and slow to load
- limits may eventually be hit for heavy branded tenants

### Recommendation
- move uploaded assets to `R2` instead of embedding them in config blobs
- keep config revisions as metadata + changed paths by default
- store full snapshots only for bounded rollback windows or only when small

---

## Risk 4 — Auth/session flexibility increases the chance of tenant-specific login breakage
**Severity:** High

### Evidence
`src/workers/session.mjs` now supports tenant-configured:
- cookie domain
- `SameSite`
- secure-only behavior
- auth audit events

### Concern
This is the right direction, but cookie/domain misconfiguration is one of the fastest ways to break sign-in flows on branded hosts.

### Failure mode
- login loops
- callback/session mismatch across subdomains
- remember-me breakage
- cross-host logout anomalies

### Recommendation
- add a safe validation rule: if `SameSite=None`, enforce `Secure`
- add a preflight self-test for auth cookie policy on branded domains
- gate risky cookie settings behind stronger warnings

---

## Risk 5 — Owner-access expansion increases control-plane exposure
**Severity:** Medium-High

### Evidence
`src/workers/index-notification.mjs` and `src/tenancy/tenant-api.mjs` now allow authenticated owner/session-based access to tenant-management routes, not just admin token flows.

### Concern
This is valuable for self-service, but it broadens the mutation surface.

### Failure mode
- owner detection mistakes lead to unexpected write access
- compromised owner sessions gain powerful config mutation ability
- policy inconsistencies between admin-token and owner-session flows

### Recommendation
- log every mutation with actor and route scope
- add explicit permission test coverage for every new sub-route
- review the owner resolution logic against all deploy modes

---

## Risk 6 — Provider automation is still only partially real
**Severity:** Medium-High

### Evidence
`src/tenancy/domain-automation-service.mjs` adds live reconciliation hooks, but the docs and code both indicate the orchestration layer is still incomplete.

### Concern
The product now has a stronger control plane, but some of the hardest operational parts remain incomplete:
- full Cloudflare custom-hostname automation
- SSL lifecycle orchestration
- provider-specific branded email auth lifecycle
- cutover + rollback safety

### Failure mode
- UI indicates readiness that ops still must finish manually
- DNS/certificate state becomes stale or misleading
- tenant onboarding gets stuck in partial states

### Recommendation
Keep positioning this as:
- **manual-first / operator-assisted automation**, not full self-serve automation yet.

---

## Risk 7 — Reseller invoice artifacts are operationally useful but not yet finance/compliance-grade
**Severity:** Medium

### Evidence
`src/tenancy/invoice-artifact-service.mjs` now generates JSON/CSV/PDF artifacts.

### Concern
The PDF is lightweight and useful for ops, but it should not yet be treated as a tax/compliance-grade invoice engine.

### Failure mode
- downstream teams over-trust generated PDFs as legal invoices
- insufficient metadata for tax jurisdiction, numbering, or accounting audit

### Recommendation
Document clearly that current artifacts are:
- **operational invoice exports**, not full accounting/tax compliance documents.

---

## Risk 8 — Event naming changes can create downstream compatibility drift
**Severity:** Medium

### Evidence
`src/platform/event-bus.mjs` now emits partner-safe `publicEvent` naming in addition to canonical event names.

### Concern
This is good for white-labeling, but downstream consumers may diverge if some use canonical names and others use public names.

### Failure mode
- reporting mismatches
- webhook consumer confusion
- analytics pipelines mapping the wrong event dimension

### Recommendation
Publish a single event-contract note that defines:
- canonical internal event name
- partner-safe public event name
- when each should be used

---

## Risk 9 — Email sending is better branded, but deliverability still needs guardrails
**Severity:** Medium

### Evidence
`src/notifications/email-sender.js` now propagates `replyTo`, and branding/control-plane work influences sender identity.

### Concern
Fallback sender behavior still risks poor deliverability if a verified sender identity is not configured.

### Failure mode
- provider rejection
- DMARC/SPF misalignment
- poor inbox placement

### Recommendation
- fail more explicitly when a verified branded sender is required but missing
- avoid weak fallback sender logic for production-grade tenant email

---

## Risk 10 — Live smoke coverage exists, but it is not yet a deployment gate
**Severity:** Medium

### Evidence
- `tests/e2e/white-label-live-smoke.spec.mjs`
- `docs/WHITE_LABEL_LIVE_SMOKE_RUNBOOK.md`

### Concern
The suite is valuable, but it is opt-in and skipped by default.

### Failure mode
- staging deploys can still regress if the smoke suite is not actually run with env vars

### Recommendation
Make the live smoke suite part of staging promotion or deployment verification once credentials and envs are ready.

---

## Unknowns and unaddressed areas still worth tracking

These are not necessarily defects, but they remain open operational unknowns:

1. **Migration rollout status**
   - `migrations/0018_reseller_billing_records.sql` exists, but production application status must be confirmed.

2. **Live tenant validation has not yet been run against a real branded staging host with credentials**
   - the smoke suite scaffolding is ready, but real proof still depends on staged execution.

3. **Full enterprise SSO execution is not complete**
   - policy/config is present, but full runtime OIDC/SAML onboarding remains unfinished.

4. **Role definitions exist before full enforcement maturity**
   - the RBAC model is stronger, but complete permission enforcement across all protected surfaces should still be treated as in-progress.

5. **Offboarding / domain release remains incomplete**
   - provisioning improved faster than de-provisioning.

6. **No clean commit checkpoint yet for this workstream**
   - this makes future rollback/review harder than it should be.

---

## Recommended next actions

## Immediate (next 1–2 sessions)
- [ ] create a clean commit checkpoint for the white-label control-plane work
- [ ] run `test:e2e:white-label:live` against an actual staging environment
- [ ] split `user-settings.mjs` into smaller view/handler modules
- [ ] move branding asset uploads out of config blobs and into `R2`
- [ ] add stronger warnings/gating around `customJs`

## Near-term hardening
- [ ] wire live smoke into staging deploy validation
- [ ] add explicit auth-cookie self-check coverage for branded subdomain flows
- [ ] document event naming contract for canonical vs partner-safe events
- [ ] document invoice artifacts as operational exports, not compliance-grade invoices

## Strategic follow-through
- [ ] finish provider-backed domain automation
- [ ] finish enterprise SSO runtime execution paths
- [ ] complete offboarding/domain release lifecycle
- [ ] continue tenant-isolation and workload fairness hardening

---

## Final verdict

The last 48 hours delivered **substantial real value**:
- stronger white-label product maturity
- real reseller billing infrastructure
- better audit and rollback safety
- meaningfully better regression coverage
- reduced customer-facing vendor leakage

But the work also increased the repo’s **control-plane complexity and blast radius**.

The most important discipline now is:
1. **modularize the large files**
2. **promote live smoke validation into the release path**
3. **treat custom JS + large config snapshots as explicit risk areas**
4. **checkpoint the work cleanly in git before the next large expansion**
