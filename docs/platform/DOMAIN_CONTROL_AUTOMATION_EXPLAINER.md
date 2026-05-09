# Domain Control Automation Explainer

## Purpose

This document explains what the **next engineering phase** actually means when we say:

1. **Cloudflare custom-hostname + SSL automation workflow**
2. **Branded sending-domain verification orchestration**

It is intentionally written as an engineering/operations explainer, not marketing copy.

---

## Executive summary

This work is **not just a settings form**.

It is a **control-plane system** that must coordinate:

- tenant-level configuration
- external DNS changes
- Cloudflare hostname/certificate lifecycle
- email-provider domain verification
- asynchronous status polling and retries
- cutover safety and rollback
- removal of vendor-domain leakage across UI, APIs, emails, and support surfaces

The hard part is that the system depends on **external infrastructure we do not fully control**. DNS propagation, certificate issuance, and mail-domain verification are all asynchronous and failure-prone.

> In short: this is not a UI problem. It is an **orchestration + state-management + reliability** problem.

---

## What the repo already has

The current codebase now includes the **foundation layer**:

- `src/config/domain-control.mjs`
  - normalized instance-level domain-control settings
  - domain/email status enums
- `src/tenancy/domain-control-service.mjs`
  - readiness summary
  - vendor-host leak detection
  - suggested DNS records
- `src/workers/user-settings.mjs`
  - instance-level Domain & Delivery Control UI
- `src/tenancy/tenant-api.mjs`
  - `GET /api/tenants/:id/domain-control`
  - `PUT /api/tenants/:id/domain-control`

That means the repo can now **store and reason about** the desired state.

What it does **not** yet do is actually drive Cloudflare and email-provider control planes end-to-end.

---

## What “Cloudflare custom-hostname + SSL automation” really means

The product goal is:

- customer wants `app.clientbrand.com`
- the application should serve from that hostname
- SSL should be provisioned and renewed automatically
- traffic should be safe to cut over only when validation is complete
- the customer should not need to contact us manually for every step

### Real workflow

1. **Tenant enters desired hostname**
   - Example: `app.clientbrand.com`

2. **We validate the request**
   - hostname format is valid
   - hostname is not already mapped elsewhere
   - hostname is allowed by policy/business rules

3. **We create a provider-side hostname request**
   - via Cloudflare custom-hostname / SSL-for-SaaS style API flow

4. **Cloudflare returns verification requirements**
   - CNAME/TXT/DCV records
   - validation method and status

5. **Customer or operator updates DNS**
   - usually at their authoritative DNS provider

6. **Our system polls/reconciles state**
   - pending DNS
   - verification succeeded/failed
   - certificate provisioning in progress
   - certificate active

7. **We only mark the domain ready when SSL is active**
   - not merely when the hostname is stored

8. **We switch public-facing URLs to the branded host**
   - links
   - metadata
   - redirects
   - API docs server host
   - share/signup surfaces

9. **We continue monitoring renewal and breakage**
   - certificate renewals
   - hostname misconfiguration
   - accidental DNS removal

---

## Why this is complicated

### 1) It is asynchronous and externally dependent
DNS changes do not happen inside our system.
We can request a hostname and show instructions, but we cannot force:

- the customer to add the right records
- DNS to propagate quickly
- certificate issuance to complete on a fixed schedule

### 2) “Configured” is not the same as “live”
A hostname can be:

- saved in our DB
- partially verified
- awaiting certificate issuance
- certificate active but not yet routed correctly
- routed, but still leaking vendor URLs elsewhere

That requires a real **state machine**, not a boolean.

### 3) Cutover mistakes can break login and customer trust
If we point traffic too early:

- TLS may fail
- OAuth callbacks may mismatch
- cookies may behave differently by host
- links in email/share flows may split across hostnames

### 4) Multi-tenant safety matters
We must guarantee:

- one hostname belongs to exactly one tenant
- no hostname takeover across tenants
- no collisions between wildcard and exact hostnames
- no stale hostname mappings after deactivation

### 5) “Zero vendor trace” is broader than routing
Even after the hostname works, vendor references may still appear in:

- API docs
- webhook payload metadata
- email links
- support/help links
- social preview URLs
- source comments or defaults used at runtime

---

## What “sending-domain verification orchestration” means

The product goal is:

- transactional emails come from the customer brand/domain
- authentication passes SPF/DKIM/DMARC
- domain setup is guided, trackable, and verifiable
- operators know when it is actually safe to send from the branded identity

### Real workflow

1. **Tenant/operator chooses sending domain**
   - Example: `updates.clientbrand.com`

2. **We create a provider-side authenticated domain**
   - Brevo / SendGrid / Mailgun / Resend style domain setup

3. **Provider returns required DNS records**
   - SPF
   - DKIM selectors
   - sometimes tracking / return-path records
   - DMARC recommendation may be ours, not the provider’s

4. **Customer/operator publishes the DNS records**

5. **Our system checks status repeatedly**
   - unconfigured
   - pending DNS
   - verifying
   - active
   - error

6. **We only cut over the From/Reply-To behavior when auth is healthy**

7. **We manage rollout safely**
   - bounce monitoring
   - warmup considerations
   - fallback if the branded domain breaks

---

## Why branded email is also hard

### SPF/DKIM/DMARC are different concerns
- **SPF**: who is allowed to send
- **DKIM**: who cryptographically signed the message
- **DMARC**: policy and alignment expectations

A domain is not truly “ready” just because one TXT record exists.

### Deliverability is operational, not only technical
Even if records are correct:

- new domains may have weak reputation
- sudden volume spikes can hurt delivery
- support/reply handling must still function
- misalignment can land mail in spam or quarantine

### Provider abstraction is imperfect
Each provider exposes different:

- domain-creation APIs
- verification statuses
- DNS record formats
- retry semantics
- bounce/webhook behaviors

So a “generic email-auth layer” still needs provider-specific adapters.

---

## Key constraints and challenges

## 1) Platform / vendor constraints

### Cloudflare constraints
Potential constraints include:

- account/product entitlement requirements for hostname automation
- hostname-count limits or billing implications
- certificate provisioning rules and DCV requirements
- wildcard/exact hostname precedence issues
- propagation delays outside our control

### Email-provider constraints
Potential constraints include:

- domain verification APIs vary by provider
- some records are provider-generated and must be stored securely
- provider webhooks may be needed for accurate status
- some providers require warmed-up sending behavior

---

## 2) System-engineering constraints

### We need a real state model
This phase requires **persistent lifecycle state**, not just settings values.

For example:

| Area | Suggested states |
|---|---|
| App hostname | `unconfigured`, `pending_dns`, `provisioning`, `active`, `error` |
| SSL | `unconfigured`, `pending_dns`, `provisioning`, `active`, `error` |
| Email auth | `unconfigured`, `pending_dns`, `verifying`, `active`, `error` |

### We need reconciliation jobs
Because external systems change state asynchronously, we need scheduled or background reconciliation to:

- poll provider APIs
- refresh status
- detect stale/failed states
- update the tenant control plane
- generate operator alerts when something is stuck

### We need rollback rules
If a branded domain fails after cutover, the system should know:

- whether to fall back to the platform hostname
- whether to pause cutover-sensitive emails
- whether to freeze tenant changes until recovery

---

## 3) Security and compliance constraints

This surface is security-sensitive.

### Risks
- hostile hostname claims
- DNS misdirection
- certificate-validation abuse
- spoofed/branded email misuse
- tenant isolation failures

### Minimum protections
- admin-only write access
- explicit ownership/authority checks
- hostname uniqueness enforcement
- audit logs for every domain-control mutation
- encryption/separation for provider credentials
- fail-safe behavior when status is uncertain

---

## 4) Product and UX constraints

The UI must not pretend the domain is ready before it actually is.

### UX rule
Use language like:
- **Requested**
- **Awaiting DNS**
- **Certificate provisioning**
- **Ready for cutover**
- **Healthy**
- **Action required**

Do **not** use a single “connected” badge for this whole lifecycle.

### Operator expectations to set clearly
- this is not always instant
- DNS propagation can take time
- SSL can take time
- email authentication can take time
- some steps require customer-side DNS access

---

## Repo-specific challenges for this project

These are the main challenges in *this* codebase specifically:

1. **Current domain-control layer is metadata-first**
   - good foundation, but not yet provider-driven orchestration

2. **Tenancy routing exists, but hostname activation is still operational/manual**
   - `tenant-map:{hostname}` mapping exists
   - automated provisioning and validation still need to be added

3. **Vendor-domain cleanup is still broader than the control plane**
   - some defaults and fallback URLs still need to be swept over time

4. **Support/help-centre is configurable, not yet fully hosted/proxied**
   - the link can be branded, but the support surface itself still needs productization

5. **Email auth needs provider-specific adapter design**
   - the repo already supports multiple email senders, which is useful
   - but verification orchestration still needs an abstraction layer per provider

---

## Recommended architecture

## A. Control-plane model
Store per-tenant records such as:

- desired hostname
- effective hostname
- provider-side hostname ID
- domain verification method
- SSL status
- last successful verification time
- branded help-centre URL
- sending-domain ID at email provider
- email-auth status
- last checked timestamp
- error code / last error message

## B. Reconciler workers/jobs
A scheduled job should:

- query all domain-control records not yet active
- poll Cloudflare / email provider APIs
- normalize external statuses into internal states
- write updated readiness and next-step hints
- escalate stuck/error states

## C. Safe cutover rules
Public links and branded senders should only flip when:

- hostname ownership verified
- SSL active
- routing healthy
- help URL present if required by policy
- email auth active before branded From-address is enabled

---

## Suggested phased delivery

## Phase 0 — foundation ✅
Already largely in place:
- tenant config model
- readiness summary service
- settings UI
- tenant admin API
- validation and tests

## Phase 1 — provider integration
Build adapters for:
- Cloudflare custom hostname creation/status lookup
- email-provider domain creation/status lookup

## Phase 2 — reconciler + state machine
- background polling/reconciliation
- transition rules
- error handling and retries
- observability

## Phase 3 — cutover plumbing
- switch public URLs to branded host only when ready
- suppress vendor-domain fallback leaks
- ensure OAuth/cookie behavior is correct on branded host

## Phase 4 — operator hardening
- audit logs
- alerts for stuck provisioning
- rollback / pause flows
- support runbooks

---

## Success criteria

We should consider this feature truly working only when all of the following are true:

1. Tenant can request `app.clientbrand.com`
2. System provides exact DNS actions required
3. System tracks verification and SSL status automatically
4. System only marks the domain ready after certificate activation
5. Public URLs and app links switch cleanly to the branded host
6. Transactional emails can use a branded sending identity with verified auth
7. Operators can detect failures and recover without guesswork
8. No meaningful vendor-domain leakage remains in customer-facing flows

---

## Bottom line

Yes — this is complicated.

But the complexity is understandable if we frame it correctly:

- **This is a control-plane orchestration project**
- not a branding tweak
- not just a DNS form
- not just an SSL feature
- not just an email setting

It spans **routing, certificates, DNS, email authentication, state machines, and operational reliability**.

The good news is that the repo now has the right first-layer foundation. The next phase is about carefully connecting that foundation to real provider APIs and asynchronous reconciliation without creating fragile cutover behavior.
