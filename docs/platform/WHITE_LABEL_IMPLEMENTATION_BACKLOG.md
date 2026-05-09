# White-Label / Domain-Control Implementation Backlog

**Date:** 2026-04-09  
**Recommended operating model:** **Hybrid** — shared SaaS by default, custom domains and branded sending domains for higher tiers, operator-assisted rollout first, full self-service later.

---

## Purpose

This is the concrete execution backlog for the white-label, domain-control, and multi-tenancy hardening program.

It turns the research and progress notes into an implementation sequence that is:

- practical
- risk-aware
- phase-gated
- easier to resume later

Related references:
- `docs/DOMAIN_CONTROL_AUTOMATION_EXPLAINER.md`
- `docs/MULTI_TENANCY_ISOLATION_RESEARCH_TODO.md`
- `docs/WHITE_LABEL_PLATFORM_PROGRESS_2026-04-09.md`

---

## Status summary

| Track | Goal | Priority | Status |
|---|---|---|---|
| A | Operating model + tier policy | Critical | Pending decision |
| B | Config audit trail and rollback safety | Critical | **Started now** |
| C | Manual-first domain automation adapters | Critical | Pending |
| D | Reconciliation + state machine | High | Pending |
| E | Safe cutover and public URL cleanup | High | Pending |
| F | Offboarding + domain release | High | Pending |
| G | Tenant isolation + quotas | High | Partial foundation only |

---

## Track A — Decide the product boundary first

### Must decide explicitly
- [ ] Confirm the **hybrid model** as the intended product shape
- [ ] Define which plans/tiers can use:
  - [ ] custom app hostname
  - [ ] branded help centre URL
  - [ ] branded sending domain
  - [ ] dedicated deployment
- [ ] Decide what is:
  - [ ] self-service
  - [ ] operator-assisted
  - [ ] enterprise-only
- [ ] Write a small support policy/runbook for manual onboarding during the transition period

### Why this is first
Without this decision, the team can overbuild infrastructure for features that should remain premium/manual.

---

## Track B — Config audit trail and operational safety

### Must-have now
- [x] add config revision persistence for tenant config changes
- [x] capture actor/source/reason metadata on config writes
- [x] expose revision history through admin retrieval APIs
- [ ] add UI/history surfacing in tenant/admin screens
- [ ] add rollback action for last known-good config revision
- [ ] add audit coverage for offboarding and domain release actions too

### Started in this implementation phase
This phase has begun with:
- `src/config/config-loader.mjs`
  - config revision logging
  - revision listing helper
- `src/tenancy/tenant-api.mjs`
  - `GET /api/tenants/:id/config-history`
  - richer audit metadata on tenant/domain-control writes
- `src/workers/user-settings.mjs`
  - actor-aware audit metadata when instance branding/domain control is published

### Why this is essential
Before domain/SSL/email control becomes more powerful, we need a traceable change history and safer recovery path.

---

## Track C — Manual-first domain automation adapters

### Cloudflare custom hostname adapter
- [ ] create provider adapter module for custom-hostname lifecycle
- [ ] create hostname request from tenant `domainControl.appHostname`
- [ ] persist provider-side hostname ID / verification method / external status
- [ ] normalize provider statuses into internal domain/SSL states
- [ ] enforce uniqueness so a hostname cannot be claimed twice

### Email authenticated-domain adapter
- [ ] create provider adapter for sending-domain verification
- [ ] request SPF/DKIM records from the provider
- [ ] persist provider-side sending-domain ID/status
- [ ] map provider statuses into `emailAuthStatus`
- [ ] keep fallback sender behavior until auth is healthy

### Goal of this phase
Operator-assisted but provider-connected onboarding — not yet full self-service.

---

## Track D — Reconciliation, polling, and state machine

- [ ] add scheduled reconciliation job for non-active domain-control records
- [ ] poll Cloudflare hostname/certificate state
- [ ] poll email-provider authenticated-domain state
- [ ] mark stuck states explicitly:
  - [ ] pending too long
  - [ ] validation failed
  - [ ] external API error
- [ ] write last-checked / last-error / retry metadata
- [ ] alert operators on repeated failures or stalled provisioning

### Success condition
The system should keep itself up to date without requiring humans to manually re-check statuses.

---

## Track E — Safe cutover and vendor-domain cleanup

- [ ] switch public URLs only when domain + SSL are truly ready
- [ ] ensure OpenAPI/docs/share/email/help links all resolve to the branded host when healthy
- [ ] keep vendor fallback hidden from customer-facing surfaces where possible
- [ ] verify OAuth callbacks/cookies/session behavior on branded hosts
- [ ] add rollback rules when branded host health degrades

### Important rule
No “ready” state should be shown unless the actual cutover path is safe.

---

## Track F — Offboarding and domain release

- [ ] add tenant export bundle for config + usage + key records
- [ ] release custom hostname mapping on offboarding
- [ ] deactivate branded sending-domain/provider state on offboarding
- [ ] add deletion grace-period UX for non-Shopify tenant flows
- [ ] capture a full offboarding audit trail
- [ ] write support runbooks for failed purge / failed domain release cases

### Why it matters
Provisioning without clean release/offboarding becomes an operational liability very quickly.

---

## Track G — Tenant isolation and noisy-neighbour hardening

### Isolation
- [ ] inventory all tenant-bearing storage surfaces
- [ ] ensure all tenant-sensitive DB records carry explicit tenant identity
- [ ] centralize tenant-aware access patterns
- [ ] add cross-tenant regression tests for accidental data exposure
- [ ] decide long-term DB isolation model:
  - [ ] stronger shared-DB boundaries
  - [ ] per-tenant DB for premium tier
  - [ ] migration path if current model becomes insufficient

### Fairness / quotas
- [ ] add per-tenant workload quotas for extraction and long-running jobs
- [ ] add queue/concurrency limits for heavy tenants
- [ ] add premium-tier prioritization where needed
- [ ] add alerts for noisy-neighbour conditions

---

## Recommended execution order

1. **Finish Track B** — audit trail, visibility, rollback safety  
2. **Start Track C** — manual-first Cloudflare + email provider adapters  
3. **Build Track D** — reconciliation and lifecycle automation  
4. **Then Track E/F** — cutover + offboarding hardening  
5. **Continue Track G** in parallel as platform hardening

---

## What should *not* be overbuilt right now

To keep scope disciplined, avoid over-investing in these before the core control plane is stable:

- [ ] fully automated self-serve onboarding for every tenant tier
- [ ] dedicated deployment per small customer
- [ ] deep enterprise-only isolation work before the commercial model is confirmed
- [ ] polished UI flows for states that are not yet backed by reliable provider orchestration

---

## Immediate next coding target

### Recommended next implementation slice
**Finish Track B properly** by adding:
- [ ] revision-history UI or admin view
- [ ] rollback-to-previous-config action
- [ ] focused regression coverage for config history filtering and rollback safety

This is the lowest-risk, highest-leverage next step before deeper provider automation.