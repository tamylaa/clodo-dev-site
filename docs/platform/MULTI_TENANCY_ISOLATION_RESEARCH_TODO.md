# Multi-Tenancy & Isolation Research + TODO

**Date:** 2026-04-09  
**Scope:** Assess the repo against the 5 strict multi-tenancy/isolation prompts, explain whether this is tied to domain-control automation, and outline a pragmatic implementation path.

---

## Executive answer

### Can this be handled more simply?
**Yes — if we lower the product promise.**

There are simpler workarounds:

1. **Shared deployment + shared platform hostname only**
   - easiest operationally
   - avoids custom-hostname / SSL automation almost entirely
   - but it is **not true white-labeling**

2. **Shared deployment + manual custom domain onboarding for high-tier tenants**
   - simpler than full self-serve automation
   - workable for the first 10–50 white-label customers
   - still requires DNS + SSL handling, just with more operator involvement

3. **Dedicated deployment per enterprise tenant**
   - improves isolation and custom-domain simplicity
   - but increases operational overhead and weakens self-service economics

4. **Branded email display name + reply-to only**
   - much simpler than authenticated sending-domain verification
   - but does **not** deliver full SPF/DKIM/DMARC-aligned branded sending

> So yes, there are workarounds — but they simplify the problem mainly by reducing the scope of what the product promises.

---

## Short answer on the 5 prompts

Under the **strict enterprise interpretation** of your prompts, this area still **fails overall today**.

The repo has **real building blocks**, but not enough to claim the dimension is complete:

| Prompt | Current status | Strict pass today? | Connected to domain-control automation? |
|---|---|---:|---|
| 1. DB-level tenant isolation | App-layer scoping exists; DB-native isolation does not | **No** | Mostly separate |
| 2. Tenant config independently versioned & auditable | Per-tenant config exists; revision/audit model does not | **No** | Adjacent |
| 3. Noisy-neighbour mitigation | Rate limiting exists; broader tenant quotas are partial | **Partial** | Mostly separate |
| 4. Self-service provisioning in under 5 minutes | Foundation exists; full automation is not there | **No** | **Directly connected** |
| 5. Self-service offboarding with audit log | GDPR/purge exists; full tenant offboarding is incomplete | **No** | Adjacent / partially connected |

---

## Is this connected to domain-control automation or irrespective of it?

## Directly connected
These items are strongly tied to the domain-control automation work:

### 4) New-tenant provisioning in under 5 minutes
This is the **most directly connected** item.

If the promise includes:
- custom domain
- SSL
- branding
- default roles

then provisioning becomes a domain-control orchestration problem.

### 5) Offboarding with domain release
This is **partially connected** because offboarding needs to:
- unmap the custom hostname
- release provider-side domain state
- stop branded email sending
- preserve auditability

---

## Adjacent but not the same problem

### 2) Versioned, auditable tenant config
This is not the same as domain-control automation, but it becomes **more important because of it**.

Once domains, SSL states, and email auth become lifecycle-managed, config changes must be:
- attributable
- reversible
- auditable
- versioned

### 3) Noisy-neighbour mitigation
Mostly orthogonal.
Provisioning automation should still respect quotas and background-job fairness, but this is a broader platform concern.

---

## Mostly separate

### 1) DB-level tenant isolation
This is a **core architecture decision**, not a domain-control problem.

It concerns whether a query bug or auth bug can leak one tenant’s records to another at the database/storage layer.

---

## Current repo evidence

## 1) DB-level tenant isolation
### What exists
- `src/tenancy/tenant-context.mjs`
  - uses `siteId`-prefixed KV and R2 keys in SaaS mode
  - examples: `kvKey()`, `r2Key()`, `tenant-map:{hostname}`

### What that means
The current isolation model is primarily:
- **application-layer scoping**
- key-prefix isolation in KV/R2
- hostname-to-tenant resolution in KV

### What is missing
- row-level security (RLS)
- separate schemas
- separate databases per tenant tier
- hard DB-native tenant boundaries

### Evidence
- `src/tenancy/tenant-context.mjs`
- `migrations/0001_initial.sql`
- `migrations/0012_shop_lifecycle.sql`

### Assessment
Useful foundation, but **not strict database-level isolation**.

---

## 2) Per-tenant config independently versioned and auditable
### What exists
- `src/config/config-loader.mjs`
  - loads/saves per-tenant config under `customer-config:{siteId}`
- `src/tenancy/tenant-api.mjs`
  - tenant CRUD and domain-control update endpoints
- `src/config/domain-control.mjs`
  - normalized instance-level domain settings

### What is missing
- config revision history
- actor attribution for changes
- before/after diff trail
- rollback support
- proper admin audit UI/log

### Assessment
Per-tenant config **exists**, but it is currently **overwrite-based**, not properly versioned/auditable.

---

## 3) Noisy-neighbour mitigation
### What exists
- `src/durables/rate-limiter-do.mjs`
  - Durable Object rate limiter
  - serializes decisions safely
- environment flags and middleware already reference rate limiting

### What is still weak/incomplete
- plan-tier compute budgets
- job concurrency caps per tenant
- heavy-tenant throttling for long-running analytics jobs
- resource fairness beyond endpoint request limiting

### Assessment
This is the **strongest of the 5 items**, but it still needs quota and workload fairness layers to fully satisfy the prompt.

---

## 4) Self-service provisioning in under 5 minutes
### What exists
- tenant registration flow:
  - `src/tenancy/tenant-api.mjs`
  - `src/tenancy/tenant-context.mjs`
- branding/domain-control config foundation:
  - `src/config/domain-control.mjs`
  - `src/tenancy/domain-control-service.mjs`
  - `src/workers/user-settings.mjs`
- readiness summaries and DNS guidance already exist

### What is missing
- Cloudflare custom-hostname API orchestration
- SSL/certificate state synchronization
- background reconciliation jobs
- default-role provisioning workflow
- one-click onboarding that reliably completes without ops intervention

### Important constraint
Even with strong automation, **true end-to-end provisioning under 5 minutes is not always guaranteed** because:
- DNS propagation is external
- certificate issuance is asynchronous
- customer-side DNS access may be slow

So the realistic promise is often:
- **“self-service request + guided onboarding in under 5 minutes”**
- not always **“fully live custom domain in under 5 minutes”**

### Assessment
This is the **closest item to the current domain-control automation work**.

---

## 5) Automated self-service offboarding with full audit log
### What exists
- Shopify GDPR/offboarding paths:
  - `shopify-app/src/gdpr/endpoints.mjs`
  - `src/platform/shop-lifecycle.mjs`
- purge logic already removes:
  - shop KV keys
  - customer KV keys
  - sessions
  - R2 data

### What is missing
- full tenant-level self-serve deletion flow outside the Shopify/GDPR path
- domain release / hostname unmapping from provider systems
- sending-domain deactivation workflow
- explicit audit log of offboarding lifecycle
- polished self-serve export/delete UX

### Assessment
There is real lifecycle work here, but it is **not yet the full offboarding product** described by the prompt.

---

## Simplification options: practical workarounds

If the goal is to reduce complexity **now**, these are the best options.

## Option A — Shared SaaS deployment only
**Description:** Everyone uses the same platform host; tenants only get branding inside the app.

**Pros**
- lowest engineering complexity
- avoids custom-domain and SSL-for-SaaS complexity
- easier support and monitoring

**Cons**
- fails true white-label expectations
- does not satisfy prompt 4
- keeps vendor-domain visibility

**Best for:** early-stage product validation

---

## Option B — Shared deployment + manual enterprise domain onboarding
**Description:** Keep one shared worker/runtime, but operator-assisted custom-domain setup for premium tenants.

**Pros**
- much simpler than full self-serve domain automation
- good bridge to product-market fit
- still enables white-label for high-value customers

**Cons**
- not self-service
- still needs internal runbooks
- scales poorly if many tenants request domains

**Best for:** first enterprise / agency customers

---

## Option C — Dedicated deployment per premium tenant
**Description:** Provision a separate worker/environment for each enterprise tenant.

**Pros**
- stronger isolation
- simpler tenant-specific configuration boundaries
- easier to reason about branded domain cutover per tenant

**Cons**
- much higher ops overhead
- weaker margins
- more deployment/config sprawl

**Best for:** high-ACV enterprise tier only

---

## Option D — Hybrid model (**recommended**) 
**Description:**
- default tenants stay on shared SaaS infra
- enterprise tenants can add custom domains
- some provisioning remains operator-assisted until automation matures

**Why this is the best compromise**
It reduces immediate complexity **without blocking** the long-term white-label roadmap.

---

## Recommended comprehensive TODO list

## Track A — Decide the tenancy model first
- [ ] Pick the target operating model:
  - shared SaaS only
  - hybrid shared + enterprise white-label
  - dedicated enterprise deployments
- [ ] Define which customer tiers are allowed:
  - custom domain
  - branded sending domain
  - dedicated infra
- [ ] Write a clear support policy for manual vs automated onboarding

**Reason:** this choice determines how much complexity is actually necessary.

---

## Track B — Hard tenant isolation
- [ ] Inventory all tenant-bearing tables and KV namespaces
- [ ] Require `siteId` / tenant identity in all persistent records
- [ ] Centralize all tenant-scoped DB access behind shared helpers
- [ ] Add cross-tenant regression tests that intentionally try to read another tenant’s data
- [ ] Decide long-term DB isolation strategy:
  - D1-per-tenant for premium customers, or
  - move sensitive multi-tenant data to a DB with row-level security

**Priority:** High  
**Connection to domain-control:** Low / separate

---

## Track C — Versioned and auditable tenant config
- [ ] Add a `config_revisions` history model (D1 or append-only KV log)
- [ ] On every `saveConfig`, store:
  - actor
  - timestamp
  - request ID
  - before/after snapshot or diff
  - change reason/source
- [ ] Add rollback support for bad config publishes
- [ ] Add admin audit views for branding/domain/integration changes

**Priority:** High  
**Connection to domain-control:** Medium / adjacent

---

## Track D — Expand noisy-neighbour protections
- [x] Endpoint request rate limiting exists
- [ ] Add per-tenant workload quotas for:
  - extraction runs
  - AI usage
  - queue depth
  - background job concurrency
- [ ] Add priority/fairness for premium tenants
- [ ] Add alerts for abusive or overloaded tenants
- [ ] Add backpressure rules so one tenant cannot starve shared queues

**Priority:** Medium-High  
**Connection to domain-control:** Low, except provisioning jobs should also respect quotas

---

## Track E — Complete self-service provisioning
- [ ] Add Cloudflare custom-hostname adapter
- [ ] Add SSL/certificate status polling + reconciliation
- [ ] Add email-provider authenticated-domain adapter
- [ ] Provision default tenant roles and bootstrap settings on registration
- [ ] Build a guided onboarding flow that shows:
  - required DNS records
  - current status
  - next action
  - fallback path if verification stalls
- [ ] Define an SLA for “requested”, “pending DNS”, and “ready” states

**Priority:** Very High  
**Connection to domain-control:** **Direct/core**

---

## Track F — Make offboarding real and safe
- [ ] Add a tenant export bundle for config + usage + key records
- [ ] Add custom-domain release / hostname unmapping workflow
- [ ] Revoke sending-domain/provider bindings on delete
- [ ] Add account deletion confirmation and grace-period UX
- [ ] Add a complete offboarding audit log
- [ ] Add support/operator runbook for failed deletion or domain-release states

**Priority:** High  
**Connection to domain-control:** Medium-High

---

## Track G — Recommended near-term sequence

If the team wants the **least risky path**, do this in order:

1. **Choose the hybrid model**
   - shared SaaS for most tenants
   - custom domains only for higher tiers

2. **Add config audit/version history**
   - needed before domain automation becomes powerful

3. **Add quota/fairness controls**
   - protect the shared environment first

4. **Implement manual-first domain automation adapters**
   - operator-assisted, but provider-connected

5. **Later upgrade to full self-service automation**
   - once the control plane is stable

---

## Final recommendation

The best practical reading is:

- **Domain-control automation is only one slice of multi-tenancy maturity**
- it is **directly relevant** to prompt 4 and **partly relevant** to prompt 5
- but prompts 1, 2, and 3 require **separate platform work**

So these items are **not irrespective of domain control**, but they are **not the same project either**.

> Recommended strategy: treat **domain-control automation** as one workstream inside a broader **multi-tenant hardening program**.
