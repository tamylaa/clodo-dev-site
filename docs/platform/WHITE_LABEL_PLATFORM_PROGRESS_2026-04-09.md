# White-Label Platform Progress Snapshot — 2026-04-09

## Purpose

This document captures the current progress of the **white-label / domain-control / multi-tenancy hardening** workstream for future reference.

It should be read alongside:
- `docs/platform/DOMAIN_CONTROL_AUTOMATION_EXPLAINER.md`
- `docs/platform/MULTI_TENANCY_ISOLATION_RESEARCH_TODO.md`

---

## Executive snapshot

The platform has moved from **basic theming and hostname awareness** to a more structured **white-label control-plane foundation**.

### Completed progress
- ✅ richer white-label branding model is in place
- ✅ instance-wide branding is now separated from personal/workspace personalization
- ✅ domain-control configuration model exists
- ✅ readiness summaries and DNS guidance exist
- ✅ tenant admin APIs for domain-control state exist
- ✅ request-aware branded host handling improved in API/docs surfaces
- ✅ research documentation now captures the next infrastructure risks and tradeoffs

### Still not complete
- ❌ Cloudflare custom-hostname automation is not yet fully implemented
- ❌ SSL provisioning / renewal orchestration is not yet automated end-to-end
- ❌ branded sending-domain verification is not yet fully provider-integrated
- ❌ strict enterprise multi-tenant isolation is not yet achieved
- ❌ full self-service provisioning/offboarding remains incomplete

---

## What has been implemented so far

## 1) White-label branding foundation
The repo now has stronger instance-level branding support across customer-facing surfaces.

### Key areas already improved
- brand schema expansion
- support/help/docs URL controls
- branded email identity metadata
- public/share/email/runtime brand propagation
- instance-wide vs personal-branding governance split

### Important result
The product is materially closer to **real white-label behavior**, rather than only UI personalization.

---

## 2) Domain-control control-plane foundation
A first-class domain-control layer now exists.

### Core files
- `src/config/domain-control.mjs`
- `src/tenancy/domain-control-service.mjs`
- `src/workers/user-settings.mjs`
- `src/tenancy/tenant-api.mjs`
- `src/config/brand.mjs`
- `src/api/openapi-spec.mjs`

### Current capabilities
- normalized app hostname/origin/help/support/email-domain settings
- status tracking for:
  - domain state
  - SSL state
  - email-auth state
- DNS guidance and recommended records
- vendor-host leakage detection
- tenant admin read/write endpoints for domain-control state

### What this means
The codebase can now **store, validate, summarize, and expose** the desired white-label domain state.

It cannot yet fully **orchestrate provider workflows** automatically.

---

## 3) Multi-tenancy maturity: current reality
The platform has meaningful multi-tenant primitives, but it does **not** yet satisfy a strict enterprise multi-tenancy bar.

### What exists
- tenant resolution by hostname in `src/tenancy/tenant-context.mjs`
- tenant-scoped KV/R2 key prefixing
- per-tenant config persistence via `customer-config:{siteId}`
- durable-object-backed rate limiting
- partial lifecycle / GDPR purge handling

### What is still missing or weak
- database-native tenant isolation (RLS / separate DB or schema boundaries)
- versioned and auditable tenant config history
- stronger tenant quota/fairness controls for long-running workloads
- full self-service provisioning for custom domain + SSL + branding + roles
- full self-service offboarding including domain release and audit logs

---

## Current status by workstream

| Workstream | Status | Notes |
|---|---|---|
| White-label visual identity | **Good foundation** | Major improvements already shipped |
| Domain & URL control | **Foundation complete, automation pending** | Config + readiness layer exists; provider orchestration still needed |
| Custom hostname + SSL automation | **Not complete** | Next major engineering phase |
| Sending-domain verification | **Not complete** | Needs provider adapters + polling/reconciliation |
| Multi-tenancy & isolation | **Partial** | App-layer scoping exists; enterprise-grade isolation does not |
| Noisy-neighbour mitigation | **Mostly good** | Rate limiting exists; broader workload quotas still useful |
| Offboarding / domain release | **Partial** | GDPR purge exists; full tenant offboarding product is not complete |

---

## Recommended product/architecture stance

At this stage, the safest practical strategy is a **hybrid operating model**:

### Recommended default model
- shared SaaS deployment for most tenants
- custom domains only for higher-value / higher-tier customers
- manual-first or operator-assisted onboarding while automation matures
- stronger audit/versioning before enabling aggressive self-serve control

### Why this matters
This keeps the white-label roadmap moving **without overpromising self-service automation too early**.

---

## What is directly connected vs separate

## Directly connected to domain-control automation
- self-service custom-domain provisioning
- SSL verification / activation
- branded sending-domain onboarding
- offboarding domain release

## Adjacent but separate platform work
- config revision history and auditability
- tenant workload quotas / fairness
- tenant lifecycle UX

## Mostly separate architectural work
- database-native tenant isolation
- stronger per-tier infrastructure isolation strategy

---

## Communications & notifications: recommended next workstream

This is now the next high-value white-label dimension to start.

### Current reality
There is already a **usable foundation** in the repo:
- `src/config/customer-config.schema.mjs` already includes `email` and `notifications`
- `src/notifications/user-comms.mjs` already handles welcome, drip, trial, credit, and re-engagement emails
- `src/notifications/lifecycle-emails.mjs` already applies tenant brand colors, product name, support links, and sender identity via `resolveBrand(...)`

### Why it still does not pass the strict enterprise prompt set
- onboarding/trial emails are branded, but **full per-tenant template packs** for password reset, billing, alerts, and legal/compliance comms are not yet first-class
- in-app banners, toasts, and tooltips exist, but their **copy governance and suppression rules are still mostly hardcoded**, not tenant-managed
- some event/webhook surfaces still contain platform-specific naming such as `visibility-analytics` / `Visibility Engine`, so they are **not yet fully partner-neutral**
- there is **no branded mobile push notification pipeline** today

### Recommended priority stance
- treat **communications & notifications** as the **next productized white-label workstream now**
- keep only **real tenant OIDC runtime** as a parallel must-finish auth item when enterprise SSO is actively being sold
- defer mobile push until there is an actual mobile-app surface to support

## Recommended next steps

## Priority 1 — Operational safety
- add config revision history / audit logging for tenant config mutations
- define admin/operator runbooks for provisioning and rollback
- finalize the tier policy for who gets custom-domain features

## Priority 2 — Manual-first provider integration
- add Cloudflare custom-hostname adapter
- add certificate status polling / reconciliation
- add email-provider authenticated-domain adapter
- keep the initial rollout operator-assisted

## Priority 3 — Full self-service later
- automate the provisioning workflow end-to-end
- automate offboarding and domain release
- add richer tenant quota/fairness enforcement

---

## Historical verification milestone

During the previous domain-control engineering pass, the workstream was verified with:

- focused regression suites passing
- `npm run type-check` passing
- full test run passing at that point with:
  - **313 / 313 test files passed**
  - **7244 / 7244 tests passed**

This should be treated as the last confirmed milestone for that implementation phase.

---

## Reference documents

- `docs/platform/DOMAIN_CONTROL_AUTOMATION_EXPLAINER.md` — explains why custom-hostname/SSL/email automation is inherently a control-plane problem
- `docs/platform/MULTI_TENANCY_ISOLATION_RESEARCH_TODO.md` — assesses the repo against the 5 multi-tenancy prompts and gives a concrete TODO list

---

## Bottom line

The project has made **real structural progress** on white-labeling and domain-control readiness.

However, the remaining work is now the harder part:
- provider orchestration
- asynchronous lifecycle management
- stronger tenant hardening
- safer provisioning and offboarding

That means the platform is now beyond “theming,” but not yet at **fully productized enterprise white-label automation**.