# Outbound Campaign System — Architecture & Implementation Plan

> **Status**: Phase 3 complete — Phase 4 active implementation (reconciled with code)  
> **Created**: 2026-03-09  
> **Last Updated**: 2026-05-07  
> **Workers**: `visibility-analytics`, `visibility-marketing`  
> **Estimated Effort**: ~12 dev days across 4 phases
>
> ### Progress Snapshot
> | Phase | Description | Completion |
> |-------|-------------|:----------:|
> | Phase 1 | Foundation (Analytics) | **100%** ✅ |
> | Phase 2 | Outreach Engine (Marketing) | **100%** ✅ |
> | Phase 3 | Tracking & Feedback (Both) | **100%** ✅ |
> | Phase 4 | Intelligence & Scale (Both) | **Active (core paths live, ecosystem dependencies open)** |
>
> ### Recent Additions (undocumented in original plan)
> | Feature | Location | Notes |
> |---------|----------|-------|
> | Prospect Report System | `src/outbound/prospect-report.mjs` | Pre-generated audit pages for email CTAs |
> | Outbound Tracking (reverse) | `src/outbound/outbound-tracking.mjs` | Marketing → Analytics delivery events |
> | Brevo Webhook Handler | `src/routes/webhooks.ts` | Full deliverability tracking + 3-strike soft bounce |
> | Non-deterministic Sends | `src/lib/email.ts` | Greeting, subject, closing, send-time variations |
> | Business Hours Gate | `src/lib/email.ts` | Mon–Fri 08–18 UTC only for cold outreach |
> | Auto-pause on Metrics | `src/lib/email.ts` | Bounce/complaint rate threshold monitoring |
> | Report Engagement Tracking | `index-notification.mjs` | Dwell time via sendBeacon + PQL scoring |
> | Admin Outbound Health | `index-notification.mjs` | `/admin/outbound/health` — delivery metrics API |
> | White-Label Branding | `constants.ts` + `prospect-report.mjs` | BRAND_* env overrides |
> | Compliance Constants | `constants.ts` | Centralised thresholds, KV prefixes, messages |
> | Explainable Scoring v2 | `src/outbound/prospect-scoring.mjs` | Versioned component-level scorecards for discovery + enrichment |
> | AI Personalization Hook | `src/outbound/personalization-hook.mjs` | AI-first hooks with timeout and deterministic fallback |
> | Manual Prospect Import | `src/outbound/prospect-import.mjs` | CSV/JSON import pipeline with dry-run, validation, dedupe |
> | Variant Winners + Attribution | `packages/marketer/src/routes/admin/metrics.ts` | A/B winner rollups and campaign attribution metrics |

### Implementation Reconciliation (As of 2026-05-07)

This section supersedes older status assumptions in this document where code has moved ahead.

| Area | Current state | Evidence path |
|------|---------------|---------------|
| Weekly ICP artifact generation | Implemented in analytics cron | `src/workers/scheduled-handler.mjs` (`_computeIcpPatternSummary`) |
| ICP artifact persistence keying | Implemented with tenant-scoped outbound prefix | `src/config/outbound-constants.mjs` (`ICP_PATTERN_KV_PREFIX`) |
| Enrichment-time ICP scoring boost | Implemented before conversion-rate boost | `src/outbound/prospect-enrichment.mjs`, `src/outbound/prospect-scoring.mjs` |
| Admin ICP read endpoint | Implemented | `src/workers/index-notification.mjs` (`GET /admin/outbound/icp/pattern`) |
| Suppression import endpoint | Implemented | `src/workers/index-notification.mjs` (`POST /admin/outbound/suppression/import`) |
| DLQ drain endpoint | Implemented | `src/workers/index-notification.mjs` (`POST /admin/outbound/dlq/drain`) |
| Rotation and cursor tenant namespacing | Implemented | `src/outbound/discovery-rotation.mjs` (`siteId`-scoped keys) |
| Analytics -> Marketing authority envelope fields | Partially implemented: analytics forwards `_authorityDecisionId`, `_authorityDecisionToken`, and `data.authorityContext`; marketing ingress reads the top-level `authorityContext` shape — the canonical contract alignment is still pending (see dependency register) | `src/platform/event-bus.mjs`; `governance-worker/docs/IMPLEMENTATION_REPORT.md` |
| Marketing governance ingress policy checks | Implemented (off/observe/enforce + source policy) | `visibility-marketing/packages/marketer/src/lib/governance-ingress.ts` |
| Marketing service binding back to analytics | Implemented | `visibility-marketing/packages/marketer/wrangler.toml` (`[[services]] ANALYTICS`) |

### Pending Issues and Dependencies (Outreach Ecosystem)

| Dependency | Current risk | Owner | Mitigation / next validation |
|------------|--------------|-------|------------------------------|
| Authority token contract parity across workers | Medium: ingress supports canonical context shape with `source`/`allowed`; analytics currently forwards decision id/token/hash and canonical envelope but source/allowed semantics must stay aligned to avoid enforce-mode surprises | Analytics + Marketing | Add a shared contract test fixture for governance envelope parsing and enforce in CI |
| Governance mode rollout from observe -> enforce | Medium: policy checks exist, but production safety depends on explicit mode, action allowlists, and tenant-target requirements | Marketing | Stage rollout by action type; validate with canary tenants before broad enforce |
| Attribution closure for outbound engagement outcomes | Medium-high: open/click events exist in analytics taxonomy, but ecosystem value depends on complete and trusted reverse emission coverage from marketer delivery/webhooks | Marketing + Analytics | Add completeness dashboard: sent vs opened vs clicked vs reply attribution rate by tenant |
| Skrip context envelope stabilization | Medium: strategy expects stable top-signals envelope; drift risk if payload evolves ad hoc | Marketing + Skrip | Freeze v1 schema (cluster_label, top_signals, message_parameters) and add versioned payload tests |
| Matrikz dimension stability | Medium: strategy expects consistent dimensions; changing cluster/qualification names can break trendlines | Analytics + Matrikz | Version dimension map and publish migration notes before renaming dimensions |
| Suppression/compliance operational controls | Low-medium: import path exists, but operating discipline (SLA, audit checks, periodic validation) determines safety | Ops + Marketing | Add weekly suppression integrity audit and alerting on miss rate |

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [Current Architecture Snapshot](#2-current-architecture-snapshot)
3. [System Placement Decision](#3-system-placement-decision)
4. [Cross-Worker Communication Map](#4-cross-worker-communication-map)
5. [Data Persistence Strategy](#5-data-persistence-strategy)
6. [Trigger Model Design](#6-trigger-model-design)
7. [Full Funnel Flow](#7-full-funnel-flow)
8. [New Components Specification](#8-new-components-specification)
9. [Admin Monitoring Design](#9-admin-monitoring-design)
10. [Phased Implementation Plan](#10-phased-implementation-plan)
11. [Migration Scripts](#11-migration-scripts)
12. [Legal & Compliance](#12-legal--compliance)
13. [Risk Matrix](#13-risk-matrix)

---

## 1. Executive Summary

The outbound campaign system extends the existing visibility platform to proactively discover, qualify, and engage potential users — closing the gap between "wait for them to find us" and "go find who needs us."

**Core insight**: The architecture already has 90% of the plumbing. Both workers have mutual service bindings, a battle-tested event bus with retry/DLQ, PQL scoring, CRM lifecycle management, and email delivery via Brevo. What's missing is the *discovery engine* (finding prospects) and *outbound sequence logic* (cold email patterns vs. inbound drip patterns).

**Key decision**: No new workers. Analytics discovers and enriches. Marketing reaches out and nurtures. The event bus carries data between them.

---

## 2. Current Architecture Snapshot

### 2.1 visibility-analytics (`visibility.clodo.dev`)

| Resource | Binding | ID |
|----------|---------|-----|
| D1 Database | `DB` | `visibility-analytics-db` (`c9961325-7a22-4aaf-80cc-a9c7522f6934`) |
| KV: Event Journal + Identity | `KV_ANALYTICS` | `584cbdd8c1e247f7bef07a7e4f6545bc` |
| KV: Rate Limiting + Cache | `KV_CACHE` | `0944c6e24e4c4f8ab8d795c283e1c5bf` |
| KV: Notifications | `KV_NOTIFICATIONS` | `be15eb9c71fd49d0a08c7a5bb9aa4032` |
| KV: Pipeline History | `KV_HISTORY` | `817e4e6cfc304fcb8c168390386c765a` |
| KV: Error Tracking | `KV_ERRORS` | `360ad9c875e749cea2b16e26b6946a5c` |
| KV: Sessions + OAuth | `KV_SESSIONS` | `5ffd5be95a7344a5ba6a2e3b320dc232` |
| R2: Time-Series Data | `R2_ANALYTICS` | `visibility-analytics-data` |
| Service: AI Engine | `AI_ENGINE` | `ai-engine` |
| Service: Marketing | `MARKETING` | `visibility-marketing` |

**Crons** (three-tier):
- `0 * * * *` — Hourly: tenant pipeline (GSC extraction, analysis, insights)
- `0 3 * * 7` — Weekly: lifecycle rollups, re-validation
- `0 4 1 * *` — Monthly: deep cleanup, archive

**D1 Tables** (analytics):
- `audit_leads` — Free audit visitor tracking (url, domain, email, score, grade, status, topics)
- `audit_rerun_history` — Re-audit delta tracking
- `subscriptions` — Billing state
- `affiliates` — Affiliate program

**Key Modules**:
- `src/platform/event-bus.mjs` — Unified event emission (31 event types, KV persistence, PQL scoring, identity resolution, marketing forwarding with retry+DLQ)
- `src/workers/free-audit.mjs` — Free audit engine (11-signal scoring, contact extraction, topic extraction, 3-tier info ladder)
- `src/workers/scheduled-handler.mjs` — Cron orchestrator (per-tenant pipeline, trial detection)
- `src/workers/auth-gate-page.mjs` — Landing page with integrated inline audit form

### 2.2 visibility-marketing (separate repo)

| Resource | Binding | ID |
|----------|---------|-----|
| D1 Database | `DB_MARKETING` | `visibility-marketing-db` (`00bb447b-...`) |
| KV | `KV_MARKETING` | `8fae6d27...` |
| Service: Analytics | `ANALYTICS` | `visibility-analytics` |

**Crons**:
- `*/5 * * * *` — Every 5 min: `processDueEmails()` (check email_sends for due messages, deliver via Brevo)

**D1 Tables** (marketing — 16 tables):
- `marketing_contacts` — CRM (email, name, status: lead→trial→customer→churned, pql_score, lifecycle timestamps)
- `email_sequences` — Sequence definitions (name, trigger_event, status)
- `email_steps` — Sequence steps (subject, template, delay_hours, position)
- `email_sends` — Individual email delivery records (contact_id, step_id, status: pending→sent→failed, scheduled_at, sent_at)
- `campaigns` — Campaign definitions
- `notification_log` — N/A
- `mrr_snapshots` — Revenue tracking
- `affiliate_notes`, `payout_batches`, `payout_items`, `payout_events` — Affiliate program
- `share_leads`, `share_owner_stats` — Share/referral tracking

**Email Engine**:
- 15 built-in templates (welcome, trial-started, trial-expiring, insight-digest, milestone, winback, etc.)
- Brevo delivery via `sendEmail()` function
- Sequence lifecycle: `enrollInSequences()` → cron `processDueEmails()` → `cancelPendingEmails()`
- **Current limitation**: Engine is designed for *trigger-based inbound drip*, NOT outbound cold campaigns. Missing: prospect list management, send throttling/warmup, bounce handling, reply detection, sequence branching, A/B testing.

**Event Handling**:
- Receives events via `POST /events` from analytics service binding
- Auth: requires `cf-worker` header + `source === 'visibility-analytics'`
- 22 event types handled across 6 handler files (user-signup, affiliate-conversion, shopify-lifecycle, share-events, plan-lifecycle, trial-expiring)
- All handlers run via `ctx.waitUntil()` (non-blocking)

**CRM Lifecycle**: `lead` → `trial` → `customer` → `churned`

**PQL Scoring**: cold(<20) → warm(20+) → hot(50+) → pql(80+) → converted(100)

**Admin Routes**:
- `/api/admin/dashboard` — Overall metrics
- `/api/admin/mrr` — MRR snapshots
- `/api/admin/contacts` — CRM view
- `/api/admin/emails/sequences` — Sequence config
- `/api/admin/emails/sends` — Delivery log
- `/api/admin/pql-leads` — PQL pipeline
- `/api/admin/shares` — Share analytics
- `/api/admin/notifications` — Notification log

---

## 3. System Placement Decision

### Decision: Extend Both Existing Workers (No New Worker)

| Option | Verdict | Reasoning |
|--------|---------|-----------|
| New dedicated worker | **Rejected** | Adds 3rd D1, 3rd service binding mesh, 3rd deployment pipeline for functionality that IS marketing |
| Analytics only | **Rejected** | Analytics is the data/event engine. Adding email delivery blurs the boundary. |
| Marketing only | **Rejected** | Marketing doesn't own data collection, can't scrape external APIs efficiently from its cron. |
| **Split across both** | **Accepted** | Each worker does what it's best at. Clean separation of concerns. |

### Responsibility Split

```
visibility-analytics (Data Engine):
├── NEW: Prospect discovery cron (scrapes Apollo/PH/HN/Reddit)
├── NEW: D1 table: lead_sources (raw prospect data)
├── NEW: Enrichment pipeline (domain → tech stack, traffic estimates)
├── NEW: emitPlatformEvent('outbound.prospect_discovered')
├── NEW: Admin endpoint: /admin/outbound (prospect pipeline view)
├── EXISTING: free-audit.mjs runs audits → audit_leads
├── EXISTING: Event bus with PQL scoring + identity resolution
└── EXISTING: emits audit.completed, lead.captured events

visibility-marketing (Outreach Engine):
├── NEW: Handles 'outbound.prospect_discovered' → upserts marketing_contacts
├── NEW: Outbound sequence engine (cold email templates, throttling, warmup)
├── NEW: Bounce/reply detection webhook handler
├── NEW: Campaign management CRUD (create, pause, A/B test)
├── NEW: Admin endpoints: /api/admin/campaigns/*
├── EXISTING: processDueEmails() cron every 5 min
├── EXISTING: CRM with lifecycle stages
├── EXISTING: Brevo email delivery
└── EXISTING: PQL-based lead promotion
```

**Why this works**: Analytics already scrapes external sources (GSC API, PageSpeed API, content crawls). It already has the cron infrastructure for batch processing. Marketing already has the email engine, CRM, and sequence management. We add capabilities each worker naturally extends, not foreign responsibilities.

---

## 4. Cross-Worker Communication Map

### 4.1 Service Bindings (Bidirectional)

```
visibility-analytics                    visibility-marketing
┌──────────────────┐                   ┌──────────────────┐
│ env.MARKETING ────────────────────→  │ POST /events     │
│  .fetch()        │                   │ (event consumer) │
│                  │                   │                  │
│ Various admin    │  ←────────────────── env.ANALYTICS   │
│ endpoints        │                   │  .fetch()        │
└──────────────────┘                   └──────────────────┘
```

**Analytics → Marketing** (`env.MARKETING.fetch()`):
- Endpoint: `POST https://internal/events`
- Auth: `cf-worker: visibility-analytics` header + `source: 'visibility-analytics'` in body
- Retry: 2 attempts, exponential backoff (200ms, 600ms), 5s timeout
- DLQ: Failed events persisted at `dlq:marketing:{eventId}` (7-day TTL)
- Admin replay: `POST /platform/dlq/replay`

**Marketing → Analytics** (`env.ANALYTICS.fetch()`):
- Auth: `Authorization: Bearer {ADMIN_TOKEN}`
- Operations: `healthCheck()`, `createAffiliate()`, `listAffiliates()`, `getAffiliateByCode()`, `forwardClickEvent()`

### 4.2 Events Currently Flowing (31 types)

| Category | Events | PQL Weights |
|----------|--------|-------------|
| Acquisition | `user.signup` (+10), `user.app_installed` (+15), `affiliate.click` (0), `audit.completed` (+5), `lead.captured` (+15) | Low-medium |
| Activation | `user.onboarded` (+10), `user.first_analysis` (+20), `share.viewed` (+5), `trial.invited` (0) | Medium |
| Engagement | `analysis.completed` (+5), `ai.chat_used` (+10), `content.audit_run` (+8), `share.engaged` (+15), `insight.generated` (+8), `audit.rerun` (+8) | Medium |
| Intent | `share.cta_clicked` (+25) | High |
| Conversion | `user.converted` (+100), `affiliate.conversion` (0), `share.converted` (+40), `plan.upgraded` (+30) | Very high |
| Retention | `user.milestone` (+5), `digest.sent` (0), `trial.expiring` (0) | Low |
| Churn | `user.churned` (-50), `plan.downgraded` (0), `user.app_uninstalled` (-30) | Negative |
| Lifecycle | `share.created` (0), `share.revoked` (0) | None |

### 4.3 New Events for Outbound System

| Event | Direction | PQL Weight | Purpose |
|-------|-----------|-----------|---------|
| `outbound.prospect_discovered` | analytics → marketing | 0 | Raw prospect data from scraping |
| `outbound.prospect_enriched` | analytics → marketing | 0 | Enrichment data attached to prospect |
| `outbound.email_sent` | marketing → analytics | 0 | Delivery tracking |
| `outbound.email_opened` | marketing → analytics | +3 | Engagement signal |
| `outbound.email_clicked` | marketing → analytics | +10 | Intent signal |
| `outbound.email_replied` | marketing → analytics | +25 | High intent |
| `outbound.email_bounced` | marketing → analytics | -5 | Cleanup signal |
| `outbound.unsubscribed` | marketing → analytics | -10 | Opt-out signal |

### 4.4 Data Flow Diagram

```
┌─────────────────────────────────────────────────────────────────────┐
│                      visibility-analytics                          │
│                                                                     │
│  ┌─── Cron Hourly ───────────────────────────────────────────┐     │
│  │                                                            │     │
│  │  Tenant Pipeline (existing):                               │     │
│  │    GSC extraction → analysis → insights                    │     │
│  │    → emitPlatformEvent(analysis.completed, insight.*)      │     │
│  │                                                            │     │
│  │  Prospect Discovery (NEW):                                 │     │
│  │    Apollo/PH/HN APIs → D1 lead_sources                    │     │
│  │    → emitPlatformEvent('outbound.prospect_discovered')     │     │
│  │                                                            │     │
│  │  Enrichment Pipeline (NEW):                                │     │
│  │    lead_sources WHERE enriched=0 → tech stack + traffic    │     │
│  │    → emitPlatformEvent('outbound.prospect_enriched')       │     │
│  │                                                            │     │
│  └────────────────────────────────────────────────────────────┘     │
│                                                                     │
│  ┌─── User-Triggered ────────────────────────────────────────┐     │
│  │  GET /audit?url= → free-audit.mjs                         │     │
│  │    → D1: audit_leads (score, grade, topics)                │     │
│  │    → emitPlatformEvent('audit.completed')                  │     │
│  │  POST /api/audit/confirm → email capture                   │     │
│  │    → emitPlatformEvent('lead.captured')                    │     │
│  └────────────────────────────────────────────────────────────┘     │
│                                                                     │
│  Storage:                                                           │
│  ├─ D1: audit_leads, lead_sources (NEW), audit_rerun_history       │
│  ├─ KV: evt:{id} (journal), lead:{email} (PQL), identity:* (map)  │
│  └─ KV: dlq:marketing:* (dead letter queue)                       │
│                                                                     │
│  Admin Endpoints:                                                   │
│  ├─ /platform/events/journal  — Event stream (cursor-based)        │
│  ├─ /platform/lead?email=     — Lead PQL profile                   │
│  ├─ /platform/dlq             — Failed forwards                    │
│  ├─ /platform/health          — Event bus health                   │
│  ├─ /admin/outbound           — Prospect pipeline (NEW)            │
│  └─ /admin/users              — User journey timeline              │
└──────────────────────┬──────────────────────────────────────────────┘
                       │
                       │  POST /events (service binding)
                       │  cf-worker: visibility-analytics
                       │  { event, source, timestamp, data }
                       │
                       │  Retry: 2x, backoff 200ms/600ms
                       │  DLQ: KV dlq:marketing:{id} (7-day)
                       ▼
┌─────────────────────────────────────────────────────────────────────┐
│                      visibility-marketing                          │
│                                                                     │
│  ┌─── Event Router (router.ts) ──────────────────────────────┐     │
│  │  switch(event.event):                                      │     │
│  │    'outbound.prospect_discovered'                          │     │
│  │      → upsertContact(email, status: 'prospect')    (NEW)  │     │
│  │      → enrollInSequence('cold-outreach-v1')        (NEW)  │     │
│  │    'audit.completed'                                       │     │
│  │      → updateContactPQL(+5)                       (EXISTS)│     │
│  │    'lead.captured'                                         │     │
│  │      → upsertContact(email, status: 'lead')      (EXISTS) │     │
│  │      → enrollInSequence('nurture-drip')           (EXISTS) │     │
│  │    'user.signup'                                           │     │
│  │      → upsertContact(status: 'trial')             (EXISTS)│     │
│  │    ... 22 existing handlers + 2 new                        │     │
│  └────────────────────────────────────────────────────────────┘     │
│                                                                     │
│  ┌─── Cron */5 * * * * ─────────────────────────────────────┐      │
│  │  processDueEmails(env, 100):                              │      │
│  │    SELECT * FROM email_sends WHERE status='pending'       │      │
│  │      AND scheduled_at <= NOW                              │      │
│  │    → sendEmail() via Brevo                                │      │
│  │    → UPDATE email_sends SET status='sent'                 │      │
│  │                                                            │     │
│  │  NEW: Throttle outbound sends:                             │     │
│  │    Max 50/hour for cold emails (warmup: 10→20→50 ramp)    │     │
│  │    Skip if domain reputation < threshold                   │     │
│  └────────────────────────────────────────────────────────────┘     │
│                                                                     │
│  Storage:                                                           │
│  ├─ D1: marketing_contacts, email_sequences, email_steps,          │
│  │       email_sends, campaigns, outbound_campaigns (NEW)          │
│  └─ KV: send throttle counters, warmup state                      │
│                                                                     │
│  Admin Endpoints:                                                   │
│  ├─ /api/admin/dashboard      — Overall metrics            (EXISTS)│
│  ├─ /api/admin/contacts       — CRM view                   (EXISTS)│
│  ├─ /api/admin/pql-leads      — PQL pipeline               (EXISTS)│
│  ├─ /api/admin/campaigns      — Campaign management          (NEW) │
│  ├─ /api/admin/campaigns/:id  — Campaign detail              (NEW) │
│  └─ /api/admin/outbound/health— Delivery health             (NEW)  │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 5. Data Persistence Strategy

### 5.1 Principle: Each Worker Owns Its Domain Data

Analytics NEVER writes to marketing's D1. Marketing NEVER writes to analytics' D1. The event bus is the ONLY bridge.

### 5.2 Analytics D1 — New `lead_sources` Table

```sql
CREATE TABLE IF NOT EXISTS lead_sources (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  source        TEXT NOT NULL,           -- 'apollo' | 'producthunt' | 'hackernews' | 'reddit' | 'github' | 'manual'
  source_id     TEXT,                    -- External ID from source API
  domain        TEXT NOT NULL,           -- Company website domain
  company_name  TEXT,                    -- Company name
  description   TEXT,                    -- Company description or tagline
  industry      TEXT,                    -- Industry vertical
  employee_range TEXT,                   -- '1-10' | '11-50' | '51-200' etc.
  tech_stack    TEXT,                    -- JSON array of detected technologies
  traffic_estimate TEXT,                 -- 'low' | 'medium' | 'high' | 'very-high'
  contact_email TEXT,                    -- Discovered contact email
  contact_name  TEXT,                    -- Contact person name
  contact_title TEXT,                    -- Contact job title
  linkedin_url  TEXT,                    -- Company LinkedIn URL
  source_url    TEXT,                    -- URL where we found this prospect
  score         INTEGER DEFAULT 0,      -- Internal prospect quality score (0-100)
  status        TEXT NOT NULL DEFAULT 'new', -- 'new' | 'enriched' | 'qualified' | 'sent' | 'engaged' | 'converted' | 'rejected'
  enriched_at   TEXT,                    -- When enrichment ran
  qualified_at  TEXT,                    -- When prospect passed qualification
  sent_at       TEXT,                    -- When first outbound email was sent
  discovery_batch TEXT,                  -- Batch ID for tracking scraper runs
  raw_data      TEXT,                    -- JSON: full API response for debugging
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_lead_sources_domain ON lead_sources(domain);
CREATE INDEX IF NOT EXISTS idx_lead_sources_status ON lead_sources(status, created_at);
CREATE INDEX IF NOT EXISTS idx_lead_sources_source ON lead_sources(source, created_at);
CREATE INDEX IF NOT EXISTS idx_lead_sources_score ON lead_sources(score DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_lead_sources_domain_source ON lead_sources(domain, source);
```

### 5.3 Marketing D1 — New `outbound_campaigns` Table

```sql
CREATE TABLE IF NOT EXISTS outbound_campaigns (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,              -- Campaign name
  slug          TEXT NOT NULL UNIQUE,       -- URL-safe identifier
  sequence_id   INTEGER REFERENCES email_sequences(id),
  source_filter TEXT,                       -- JSON: { sources: [], min_score: N }
  status        TEXT NOT NULL DEFAULT 'draft', -- 'draft' | 'active' | 'paused' | 'completed'
  daily_limit   INTEGER DEFAULT 50,         -- Max sends per day
  warmup_day    INTEGER DEFAULT 0,          -- Current warmup day (ramps daily_limit)
  total_sent    INTEGER DEFAULT 0,
  total_opened  INTEGER DEFAULT 0,
  total_clicked INTEGER DEFAULT 0,
  total_replied INTEGER DEFAULT 0,
  total_bounced INTEGER DEFAULT 0,
  total_unsub   INTEGER DEFAULT 0,
  started_at    TEXT,
  paused_at     TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
```

### 5.4 KV Namespace Usage

| Key Pattern | Namespace | TTL | Purpose |
|-------------|-----------|-----|---------|
| `evt:{eventId}` | KV_ANALYTICS | 90 days | Individual event persistence |
| `platform:evt:{ts}:{seq}:{id}` | KV_ANALYTICS | 90 days | Recent event stream (metadata-only) |
| `lead:email:{email}` | KV_ANALYTICS | 1 year | PQL lead profile |
| `identity:shop:{domain}` | KV_ANALYTICS | 1 year | Shop → email mapping |
| `identity:email:{email}` | KV_ANALYTICS | 1 year | Email → shops mapping |
| `dlq:marketing:{eventId}` | KV_ANALYTICS | 7 days | Dead-letter queue |
| `platform:event-bus:health` | KV_ANALYTICS | 30 days | Event bus health counters |
| `outbound:discovery:last` | KV_ANALYTICS | 30 days | Last discovery cron run metadata |
| `outbound:discovery:batch:{id}` | KV_ANALYTICS | 30 days | Discovery batch results |
| `outbound:throttle:{hour}` | KV_MARKETING | 1 hour | Hourly send counter |
| `outbound:warmup:{campaign}` | KV_MARKETING | 90 days | Campaign warmup state |
| `outbound:bounce:{domain}` | KV_MARKETING | 30 days | Domain bounce rate |

### 5.5 Cross-Worker Data Flow

```
                Analytics D1                         Marketing D1
                ┌──────────┐                         ┌──────────┐
Scraper ──────→ │lead_     │                         │marketing_│
                │sources   │──event bus─────────────→│contacts  │
                │          │  (prospect_discovered)  │          │
                └──────────┘                         └──────────┘
                                                          │
Audit req ────→ ┌──────────┐                              │
                │audit_    │──event bus─────────────→ upsert/update
                │leads     │  (audit.completed)           │
                └──────────┘  (lead.captured)             ▼
                                                     ┌──────────┐
                                                     │email_    │
                                                     │sequences │
                                                     │email_    │
                                                     │sends     │
                                                     └────┬─────┘
                                                          │
                                                   Brevo ◄┘
                                                     │
                                              opens/clicks/bounces
                                                     │
                Marketing KV ◄────────── webhook ────┘
                (throttle, warmup)
                     │
                     └──── event bus (reverse) ──→ Analytics KV
                           (outbound.email_*)      (PQL update)
```

---

## 6. Trigger Model Design

### 6.1 Cron-Driven (Automated Discovery + Delivery)

| Cron | Worker | Function | New/Existing |
|------|--------|----------|--------------|
| `0 * * * *` | Analytics | Prospect discovery (scrape APIs) | **NEW** — added to existing hourly cron |
| `0 * * * *` | Analytics | Enrichment pipeline (batch-score unscored leads) | **NEW** — added to existing hourly cron |
| `0 * * * *` | Analytics | Re-audit leads with stale scores (>30 days) | EXISTS |
| `*/5 * * * *` | Marketing | `processDueEmails()` — now includes outbound sequences | EXTEND |
| `0 3 * * 7` | Analytics | Weekly prospect cleanup (dedupe, score refresh) | **NEW** — added to weekly cron |

### 6.2 Event-Driven (Automatic Reactions)

| Trigger Event | Handler | Action |
|---------------|---------|--------|
| `outbound.prospect_discovered` | Marketing router | Upsert contact (status: 'prospect'), enroll in cold sequence |
| `outbound.prospect_enriched` | Marketing router | Update contact with enrichment data, recalculate PQL |
| `audit.completed` | Marketing router | Update contact PQL (+5), track audit engagement |
| `lead.captured` | Marketing router | Promote to 'lead', enroll in nurture sequence |
| `user.signup` | Marketing router | Promote to 'trial', start onboarding drip |
| `user.converted` | Marketing router | Promote to 'customer', cancel prospect sequences |
| PQL crosses threshold | Event bus | Segment promotion (cold→warm→hot→pql) |

### 6.3 Admin-Triggered (Manual Controls)

| Action | Endpoint | Worker |
|--------|----------|--------|
| Start campaign | `POST /api/admin/campaigns/:id/start` | Marketing |
| Pause campaign | `POST /api/admin/campaigns/:id/pause` | Marketing |
| Resume campaign | `POST /api/admin/campaigns/:id/resume` | Marketing |
| Import prospect list | `POST /admin/outbound/import` | Analytics |
| Force re-audit a lead | `POST /admin/outbound/reaudit` | Analytics |
| Override PQL score | `POST /platform/lead/override` | Analytics |
| Replay DLQ | `POST /platform/dlq/replay` | Analytics |

### 6.4 AI-Triggered (Future)

The `AI_ENGINE` service binding already exists in wrangler.toml. Future capabilities:
- AI personalises email subject/body per prospect's tech stack and pain points
- AI adjusts send timing based on engagement patterns
- AI escalates high-intent leads to human sales (Slack notification)

---

## 7. Full Funnel Flow

```
STAGE     │ TRIGGER                │ WORKER    │ WHAT HAPPENS                                        │ EVENTS EMITTED
──────────┼────────────────────────┼───────────┼─────────────────────────────────────────────────────┼───────────────────────
          │                        │           │                                                     │
DISCOVERY │ Hourly cron            │ Analytics │ Scrape Apollo/PH/HN → D1 lead_sources              │ outbound.prospect_discovered
          │                        │           │ Score & filter (min 50 relevance)                   │
          │                        │           │                                                     │
ENRICH    │ Hourly cron            │ Analytics │ lead_sources WHERE enriched_at IS NULL              │ outbound.prospect_enriched
          │                        │           │ → tech stack detect, traffic estimate, domain audit  │
          │                        │           │                                                     │
QUALIFY   │ Event-driven           │ Marketing │ Receives prospect_discovered event                   │ (internal)
          │                        │           │ → upserts marketing_contacts (status: 'prospect')   │
          │                        │           │ → auto-enroll in cold-outreach-v1 sequence           │
          │                        │           │                                                     │
OUTREACH  │ */5 cron               │ Marketing │ processDueEmails() picks up pending cold sends       │ outbound.email_sent
          │                        │           │ → Brevo delivers email with audit CTA link           │
          │                        │           │ → "Free SEO audit for {domain}" → /audit?url=        │
          │                        │           │                                                     │
ENGAGE    │ User clicks email link │ Analytics │ GET /audit?url={domain}                              │ audit.completed (+5 PQL)
          │                        │           │ → 11-signal audit, score/grade, topics               │
          │                        │           │ → Results page: L1 free + L2/L3 blurred + OAuth CTA  │
          │                        │           │                                                     │
CAPTURE   │ User submits email     │ Analytics │ POST /api/audit/confirm                              │ lead.captured (+15 PQL)
          │                        │           │ → UPSERT audit_leads, emit event                     │
          │                        │           │ Marketing: promote to 'lead', nurture drip            │
          │                        │           │                                                     │
ACTIVATE  │ Nurture email CTA      │ Analytics │ User clicks "Connect Google Search Console"          │ user.signup (+10 PQL)
          │                        │           │ → Google OAuth flow                                  │
          │                        │           │ Marketing: promote to 'trial', onboarding drip        │
          │                        │           │                                                     │
ENGAGE    │ Hourly cron            │ Analytics │ GSC data → daily analysis → insights generated       │ analysis.completed (+5)
          │                        │           │ Marketing: value-delivery emails with insights        │ insight.generated (+8)
          │                        │           │                                                     │
CONVERT   │ Upgrade CTA            │ Analytics │ User upgrades plan                                   │ plan.upgraded (+30)
          │                        │           │ Marketing: markAsCustomer(), cancel trial sequences   │ user.converted (+100)
          │                        │           │                                                     │
RETAIN    │ Weekly cron            │ Both      │ Weekly digest, milestone tracking                    │ digest.sent, user.milestone
          │                        │           │ At-risk detection → winback sequence                  │ trial.expiring
          │                        │           │                                                     │
WINBACK   │ Churn detected         │ Marketing │ user.churned → enroll in winback sequence            │ user.churned (-50)
          │                        │           │ 30/60/90 day re-engagement emails                    │
```

---

## 8. New Components Specification

### 8.1 Analytics: Prospect Discovery Module

**File**: `src/outbound/prospect-discovery.mjs`

```
Responsibilities:
├── discoverFromApollo(env, config)      — Apollo.io People API (free: 10k/month)
├── discoverFromProductHunt(env, config)  — Product Hunt API (launched products)
├── discoverFromHackerNews(env, config)   — HN Algolia API (Show HN, launched)
├── discoverFromReddit(env, config)       — Reddit API (r/SaaS, r/startups)
├── _scoreProspect(prospect)             — Internal quality scoring (0-100)
├── _deduplicateByDomain(prospects)      — Prevent duplicate domains
└── runDiscovery(env)                    — Orchestrator called by cron
```

**Scoring criteria** (0-100):
- Has website with real content (+20)
- SaaS/tech company (+15)
- 1-200 employees (+10, sweet spot)
- Has contact email (+15)
- Recently launched/active (+10)
- Domain not already in audit_leads (+10)
- Has blog or content section (+10)
- Uses SEO-relevant tech stack (+10)

### 8.2 Analytics: Outbound Constants

**File**: `src/config/outbound-constants.mjs`

```javascript
export const OUTBOUND_SOURCES = Object.freeze({
  APOLLO: 'apollo',
  PRODUCT_HUNT: 'producthunt', 
  HACKER_NEWS: 'hackernews',
  REDDIT: 'reddit',
  GITHUB: 'github',
  MANUAL: 'manual',
});

export const PROSPECT_STATUS = Object.freeze({
  NEW: 'new',
  ENRICHED: 'enriched',
  QUALIFIED: 'qualified',
  SENT: 'sent',         // first outbound email sent
  ENGAGED: 'engaged',   // opened/clicked
  CONVERTED: 'converted', // became a lead/trial/customer
  REJECTED: 'rejected',   // unsubscribed or bounced
});

export const DISCOVERY_LIMITS = Object.freeze({
  APOLLO_DAILY: 300,      // Apollo free: 10k/month ≈ 333/day, leave margin
  PH_DAILY: 50,           // Product Hunt: rate limited
  HN_DAILY: 100,          // HN Algolia: generous limits
  REDDIT_DAILY: 50,       // Reddit: moderate limits
  MAX_PER_BATCH: 200,     // Max prospects per cron run
  MIN_SCORE: 40,          // Don't store below this
});

export const OUTBOUND_EVENTS = Object.freeze({
  PROSPECT_DISCOVERED: 'outbound.prospect_discovered',
  PROSPECT_ENRICHED: 'outbound.prospect_enriched',
  EMAIL_SENT: 'outbound.email_sent',
  EMAIL_OPENED: 'outbound.email_opened',
  EMAIL_CLICKED: 'outbound.email_clicked',
  EMAIL_REPLIED: 'outbound.email_replied',
  EMAIL_BOUNCED: 'outbound.email_bounced',
  UNSUBSCRIBED: 'outbound.unsubscribed',
});

export const WARMUP_SCHEDULE = Object.freeze([
  { day: 1, dailyLimit: 10 },
  { day: 3, dailyLimit: 20 },
  { day: 7, dailyLimit: 35 },
  { day: 14, dailyLimit: 50 },
  { day: 21, dailyLimit: 75 },
  { day: 30, dailyLimit: 100 },
]);
```

### 8.3 Marketing: Outbound Event Handlers

**New handlers** in marketing router:

| Event | Handler | Actions |
|-------|---------|---------|
| `outbound.prospect_discovered` | `handleProspectDiscovered()` | Upsert contact with `source: 'outbound'`, status: `'prospect'`, enroll in cold sequence |
| `outbound.prospect_enriched` | `handleProspectEnriched()` | Update contact metadata, recalculate sequence eligibility |

### 8.4 Marketing: Outbound Sequence Templates

**Cold outreach sequence** (3-email, 7 days):

| Step | Delay | Subject Template | CTA |
|------|-------|-----------------|-----|
| 1 | 0h | "Quick SEO check for {company_name}" | → /audit?url={domain} |
| 2 | 72h | "Your free visibility score is ready" | → /audit?url={domain} |
| 3 | 168h | "Last chance: free SEO diagnostic for {domain}" | → /audit?url={domain} |

### 8.5 Analytics: Admin Outbound Endpoint

**Route**: `GET /admin/outbound` (admin-token protected)

```json
{
  "pipeline": {
    "total": 847,
    "bySource": { "apollo": 612, "producthunt": 142, "hackernews": 93 },
    "byStatus": { "new": 133, "enriched": 412, "qualified": 203, "sent": 67, "engaged": 32 },
    "avgScore": 68
  },
  "lastDiscovery": {
    "batch": "disc-1741456800000",
    "ran": "2026-03-09T04:00:00Z",
    "found": 47,
    "stored": 41,
    "duplicates": 6,
    "durationMs": 12340
  },
  "recentProspects": [...]
}
```

---

## 9. Admin Monitoring Design

### 9.1 Existing Admin Infrastructure (Already Built)

**Analytics admin** (`visibility.clodo.dev`):

| Route | Purpose | Auth |
|-------|---------|------|
| `GET /platform/events/journal` | Full event stream, cursor-based | Admin token |
| `GET /platform/lead?email=X` | Individual lead PQL + event history | Admin token |
| `GET /platform/health` | Event bus health metrics | Admin token |
| `GET /platform/dlq` | Failed event forwards | Admin token |
| `POST /platform/dlq/replay` | Replay all DLQ events | Admin token |
| `GET /admin/insights` | Insight generation logs | Admin token |
| `GET /admin/errors` | Error dashboard + clear | Admin token |
| `GET /admin/users` | User journey timeline | Admin token |
| `POST /admin/enrich` | Trigger enrichment | Admin token |
| `GET /admin/affiliates` | Affiliate management | Admin token |
| `GET /admin/shares` | Cross-user share visibility | Admin token |
| `GET /admin/migrations` | D1 migration status | Admin token |
| `GET /admin/cron-status` | Pipeline execution history | Admin token |

**Marketing admin**:

| Route | Purpose | Auth |
|-------|---------|------|
| `GET /api/admin/dashboard` | Overall marketing metrics | Admin token |
| `GET /api/admin/mrr` | MRR snapshots | Admin token |
| `GET /api/admin/contacts` | Full CRM view | Admin token |
| `GET /api/admin/emails/sequences` | Sequence configuration | Admin token |
| `GET /api/admin/emails/sends` | Email delivery log | Admin token |
| `GET /api/admin/pql-leads` | PQL pipeline (cold→warm→hot→pql) | Admin token |
| `GET /api/admin/shares` | Share analytics | Admin token |
| `GET /api/admin/notifications` | Notification log | Admin token |

### 9.2 New Admin Endpoints

**Analytics (NEW)**:

| Route | Purpose | Response |
|-------|---------|----------|
| `GET /admin/outbound` | Prospect pipeline dashboard | Source breakdown, status funnel, recent discoveries |
| `GET /admin/outbound/batches` | Discovery batch history | Per-batch yield, duration, errors |
| `POST /admin/outbound/import` | Manual prospect upload | CSV/JSON prospect list import |
| `POST /admin/outbound/reaudit` | Force re-audit a lead | Trigger audit for specific domain |

**Marketing (NEW)**:

| Route | Purpose | Response |
|-------|---------|----------|
| `GET /api/admin/campaigns` | List all outbound campaigns | Name, status, sent/opened/clicked/replied counts |
| `GET /api/admin/campaigns/:id` | Campaign detail | Full stats, sequence steps, enrolled contacts |
| `POST /api/admin/campaigns` | Create campaign | Name, sequence, source filter, daily limit |
| `POST /api/admin/campaigns/:id/start` | Activate campaign | Begin sending |
| `POST /api/admin/campaigns/:id/pause` | Pause campaign | Stop new sends |
| `GET /api/admin/outbound/health` | Delivery health | Bounce rate, complaint rate, warmup status |

### 9.3 Unified Admin View

The admin dashboard at `cockpit-oauth-protected.html` or a new dedicated page can query both workers:

```
┌─────────────────────────────────────────────────────────────────────┐
│ OUTBOUND CAMPAIGN MONITOR                                          │
│                                                                     │
│ ┌─── DISCOVERY ──────┐ ┌─── OUTREACH ──────┐ ┌─── CONVERSION ────┐│
│ │ Prospects: 847      │ │ Emails sent: 423  │ │ Audits run: 156   ││
│ │ ├─ Apollo: 612      │ │ Opens: 178 (42%)  │ │ Leads: 89 (57%)   ││
│ │ ├─ PH: 142          │ │ Clicks: 67 (16%)  │ │ Trials: 34 (38%)  ││
│ │ └─ HN: 93           │ │ Replies: 12 (3%)  │ │ Converted: 8 (24%)││
│ │ Enriched: 714/847   │ │ Bounced: 31 (7%)  │ │ MRR: $672         ││
│ │ Score >70: 203      │ │ Unsubs: 8 (2%)    │ │                   ││
│ └─────────────────────┘ └─────────────────────┘ └─────────────────┘│
│                                                                     │
│ ┌─── PQL PIPELINE ───────────────────────────────────────────────┐ │
│ │ cold (412) ──→ warm (289) ──→ hot (103) ──→ pql (43) ──→ ✓(8) │ │
│ │  ████████████   ██████████     ██████        ████          ██   │ │
│ └─────────────────────────────────────────────────────────────────┘ │
│                                                                     │
│ ┌─── ACTIVE CAMPAIGNS ─────────────────────────────────────────────┐│
│ │ cold-outreach-v1   │ Active │ Day 14 │ 423 sent │ 42% open │ 16%││
│ │ audit-followup-v1  │ Active │ Day 7  │ 89 sent  │ 51% open │ 23%││
│ │ re-engage-v2       │ Paused │ Day 30 │ 156 sent │ 38% open │ 12%││
│ └─────────────────────────────────────────────────────────────────┘ │
│                                                                     │
│ ┌─── EVENT BUS HEALTH ─────────────────────────────────────────────┐│
│ │ Emitted: 14,392 │ Forwarded: 14,381 (99.9%) │ DLQ: 0 pending   ││
│ └─────────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 10. Phased Implementation Plan

### Phase 1: Foundation (Days 1-3) — Analytics Worker ✅
> **Goal**: Data layer + discovery pipeline + new events. No emails sent yet.
> **Status**: COMPLETE — All items implemented and tested. 248 files / 6323 tests GREEN.

| # | Task | File(s) | Status |
|---|------|---------|--------|
| 1.1 | D1 migration: `lead_sources` table | `migrations/0005_lead_sources.sql` | ✅ Done |
| 1.2 | Outbound constants module | `src/config/outbound-constants.mjs` (229 lines) | ✅ Done |
| 1.3 | Add outbound events to event bus | `src/platform/event-bus.mjs` (8 events) | ✅ Done |
| 1.4 | Add outbound events to shared contracts | `shared/contracts.mjs` | ✅ Done |
| 1.5 | Prospect discovery module | `src/outbound/prospect-discovery.mjs` (1061 lines) | ✅ Done |
| 1.6 | Integrate discovery into scheduled handler | `src/workers/scheduled-handler.mjs` (runDiscovery + enrichBatch) | ✅ Done |
| 1.7 | Admin outbound endpoint | 3 routes via `admin-outbound-dashboard.mjs` | ✅ Done |
| 1.8 | Tests for all Phase 1 modules | `tests/unit/outbound-constants.test.mjs`, `prospect-discovery.test.mjs`, `prospect-enrichment.test.mjs` | ✅ Done |

### Phase 2: Outreach Engine (Days 4-7) — Marketing Worker ✅
> **Goal**: Cold email sequences via Brevo, warmup, throttling.
> **Status**: COMPLETE — All 7 items implemented, tested, deployed. 30 files / 466 tests GREEN.

| # | Task | File(s) | Status |
|---|------|---------|--------|
| 2.1 | D1 migration: `outbound_campaigns` table | `migrations/0005_outbound_campaigns.sql` | ✅ Done |
| 2.2 | Outbound event handlers in router | `src/events/outbound-events.ts` (201 lines, 18 tests) | ✅ Done |
| 2.3 | Cold outreach email templates (3-step) | `src/lib/email.ts` BUILT_IN_TEMPLATES (3 templates) | ✅ Done |
| 2.4 | Extend `processDueEmails()` with throttling | `src/lib/email.ts` (warmup + domain gap) | ✅ Done |
| 2.5 | Campaign CRUD admin endpoints | `src/routes/admin.ts` (5 endpoints, 22 tests) | ✅ Done |
| 2.6 | Warmup scheduler | `src/lib/warmup.ts` (230 lines, 33 tests) | ✅ Done |
| 2.7 | Tests for all Phase 2 modules | `tests/unit/` (warmup + campaign-admin + outbound-events) | ✅ Done |

**Deliverable**: Prospects from Phase 1 automatically get cold emails. Admin can create/start/pause campaigns. Send volume ramps via warmup.

### Phase 3: Tracking & Feedback (Days 8-10) — Both Workers
> **Goal**: Close the feedback loop with open/click/bounce/reply tracking.
> **Status**: 75% complete — webhook handler, reverse events, auto-pause, and tests done. A/B testing & reply tracking remaining.

| # | Task | File(s) | Status |
|---|------|---------|--------|
| 3.1 | Brevo webhook handler (opens, clicks, bounces, complaints) | `src/routes/webhooks.ts` (marketing) | ✅ Done |
| 3.2 | Emit `outbound.email_*` events back to analytics | `src/routes/webhooks.ts` → `emitTrackingEvent()` | ✅ Done |
| 3.3 | Handle reverse outbound events in analytics | `src/outbound/outbound-tracking.mjs` (analytics) | ✅ Done |
| 3.4 | Update admin dashboards with delivery metrics | `/admin/outbound/health` (analytics) | ✅ Done |
| 3.5 | Auto-pause on high bounce rate (>5%) | `src/lib/email.ts` (marketing) | ✅ Done |
| 3.6 | Unsubscribe endpoint | `src/routes/gdpr.ts` (marketing) | ✅ Done |
| 3.7 | Tests and integration validation | `webhooks.test.ts`, `outbound-tracking.test.mjs` | ✅ Done |

**Deliverable**: Full tracking visible in admin. Bounces auto-clean contacts. High bounce rate auto-pauses campaigns. Unsubscribe link in every email.

### Phase 4: Intelligence & Scale (Days 11-12) — Both Workers
> **Goal**: Enrichment, A/B testing, AI personalisation hooks.
> **Status**: 4.1 done (enrichment pipeline), 4.3 partially done (non-deterministic subject/greeting/closing variations). Rest not started.

| # | Task | File(s) | Status |
|---|------|---------|--------|
| 4.1 | Enrichment pipeline (tech stack detection, traffic estimation) | `src/outbound/prospect-enrichment.mjs` (analytics, 600 lines) | ✅ Done |
| 4.2 | Prospect scoring refinement (ML-ready signals) | `src/outbound/prospect-scoring.mjs` (analytics) | ⬜ |
| 4.3 | A/B testing framework for cold email subject lines | `src/lib/email.ts` — SUBJECT_VARIANTS, GREETING_PREFIXES, CLOSING_LINES | 🟡 Partial |
| 4.4 | AI personalisation hook (env.AI_ENGINE integration) | Analytics | ⬜ |
| 4.5 | Manual prospect import (CSV upload) | `src/workers/index-notification.mjs` | ⬜ |
| 4.6 | End-to-end integration tests | Both | ⬜ |

**Deliverable**: Enriched prospects score higher, AI-personalised emails, A/B test subject lines, manual import for curated lists.

---

## 11. Migration Scripts

### 11.1 Analytics D1: `migrations/0005_lead_sources.sql`

See Section 5.2 for full schema. Apply with:
```bash
npx wrangler d1 execute visibility-analytics-db --file migrations/0005_lead_sources.sql -c config/wrangler.toml
```

### 11.2 Marketing D1: `outbound_campaigns`

Marketing worker applies its own migration. See Section 5.3 for schema.

---

## 12. Legal & Compliance

### 12.1 CAN-SPAM Compliance (Required)
- Physical postal address in every email footer
- Clear "Unsubscribe" link (one-click)
- Accurate "From" and "Subject" headers
- Honor opt-out within 10 business days (we do it instantly)
- No deceptive subject lines

### 12.2 GDPR Compliance (For EU Prospects)
- Legitimate interest basis (B2B marketing to professional email addresses)
- Right to erasure: unsubscribe → delete from marketing_contacts
- Data minimisation: only store necessary fields
- No personal data beyond business context

### 12.3 Email Best Practices
- Never send to personal emails (only business domains)
- Max 3 emails per cold sequence (don't spam)
- Auto-remove on bounce or complaint
- Warmup new sending domains gradually
- Monitor bounce rate (<5%), complaint rate (<0.1%)

### 12.4 API Terms of Service
- **Apollo.io**: Free tier allows 10k company records/month. Email enrichment credits separate.
- **Product Hunt API**: Fair use, rate-limited. No bulk scraping.
- **HN Algolia API**: Open, generous rate limits.
- **Reddit API**: Requires registered app. Rate limited to 60 req/min.

---

## 13. Risk Matrix

| Risk | Impact | Likelihood | Mitigation |
|------|--------|-----------|------------|
| Brevo domain gets blacklisted | High | Low | Warmup schedule, auto-pause on bounce >5%, dedicated sending domain |
| Apollo API changes/blocks free tier | Medium | Medium | Multiple sources, manual import fallback, cache results in D1 |
| Cold emails marked as spam | High | Medium | Small volumes, relevant targeting, personalisation, unsubscribe |
| Cross-worker event loss | Medium | Low | DLQ with 7-day retention + admin replay endpoint |
| D1 row limits (free tier: 5M rows) | Low | Low | Cleanup stale prospects >90 days in monthly cron |
| Over-sending to same domain | Medium | Medium | Unique index on (domain, source), dedup check before send |
| GDPR complaint | High | Low | Business emails only, instant unsubscribe, data minimisation |

---

## Appendix A: Integration Endpoint Inventory

### Existing (No Changes Needed)

| Endpoint | Worker | Purpose |
|----------|--------|---------|
| `POST /events` | Marketing | Receives all platform events (22 types + 2 new) |
| `POST /platform/events` | Analytics | External event emission |
| `GET /platform/events/journal` | Analytics | Cursor-based event replay |
| `GET /platform/lead` | Analytics | Lead PQL profile + history |
| `POST /platform/identity/link` | Analytics | Identity linking |
| `GET /platform/identity/resolve` | Analytics | Identity resolution |
| `POST /api/audit/confirm` | Analytics | Lead capture |
| `GET /audit?url=` | Analytics | Run audit |
| `POST /platform/dlq/replay` | Analytics | Replay failed events |
| `GET /admin/users` | Analytics | User journey |
| `GET /api/admin/contacts` | Marketing | CRM contacts |
| `GET /api/admin/pql-leads` | Marketing | PQL pipeline |
| `GET /api/admin/dashboard` | Marketing | Marketing dashboard |
| `GET /api/admin/emails/sends` | Marketing | Email delivery log |

### New (To Be Built)

| Endpoint | Worker | Phase | Purpose |
|----------|--------|-------|---------|
| `GET /admin/outbound` | Analytics | 1 | Prospect pipeline |
| `GET /admin/outbound/batches` | Analytics | 1 | Discovery batch history |
| `POST /admin/outbound/import` | Analytics | 4 | Manual import |
| `POST /admin/outbound/reaudit` | Analytics | 4 | Force re-audit |
| `GET /api/admin/campaigns` | Marketing | 2 | Campaign list |
| `GET /api/admin/campaigns/:id` | Marketing | 2 | Campaign detail |
| `POST /api/admin/campaigns` | Marketing | 2 | Create campaign |
| `POST /api/admin/campaigns/:id/start` | Marketing | 2 | Start campaign |
| `POST /api/admin/campaigns/:id/pause` | Marketing | 2 | Pause campaign |
| `GET /api/admin/outbound/health` | Marketing | 3 | Delivery health |
| `POST /webhooks/brevo` | Marketing | 3 | Tracking webhook |
| `GET /unsubscribe/:token` | Marketing | 3 | Unsubscribe |

---

## Appendix B: File Map (What Changes Where)

### Analytics Worker (`visibility-analytics`)

| File | Action | Phase |
|------|--------|-------|
| `migrations/0005_lead_sources.sql` | **CREATE** | 1 |
| `src/config/outbound-constants.mjs` | **CREATE** | 1 |
| `src/outbound/prospect-discovery.mjs` | **CREATE** | 1 |
| `src/outbound/enrichment.mjs` | **CREATE** | 4 |
| `src/outbound/prospect-scoring.mjs` | **CREATE** | 4 |
| `src/platform/event-bus.mjs` | **MODIFY** — add 8 new PLATFORM_EVENTS + PLG stages + PQL weights | 1 |
| `shared/contracts.mjs` | **MODIFY** — add OUTBOUND_EVENTS to SHARED_EVENTS | 1 |
| `src/workers/scheduled-handler.mjs` | **MODIFY** — add discovery cron call | 1 |
| `src/workers/index-notification.mjs` | **MODIFY** — add /admin/outbound routes | 1 |
| `src/config/ttl.mjs` | **MODIFY** — add outbound TTL values | 1 |
| `tests/outbound/prospect-discovery.test.mjs` | **CREATE** | 1 |
| `tests/outbound/outbound-constants.test.mjs` | **CREATE** | 1 |

### Marketing Worker (`visibility-marketing`)

| File | Action | Phase |
|------|--------|-------|
| `migrations/XXXX_outbound_campaigns.sql` | **CREATE** | 2 |
| `src/events/outbound-events.ts` | **CREATE** | 2 |
| `src/events/outbound-tracking.ts` | **CREATE** | 3 |
| `src/emails/templates/cold-outreach.ts` | **CREATE** | 2 |
| `src/lib/warmup.ts` | **CREATE** | 2 |
| `src/routes/admin/campaigns.ts` | **CREATE** | 2 |
| `src/routes/webhooks/brevo.ts` | **CREATE** | 3 |
| `src/events/router.ts` | **MODIFY** — add outbound event handlers | 2 |
| `src/lib/email-engine.ts` | **MODIFY** — add throttling logic | 2 |

---

*Document generated from deep architecture research across both workers, including full analysis of service bindings, event bus implementation, D1 schemas, KV namespace usage, cron structure, and admin endpoint inventory.*

---

## Appendix C: Production Reality Check (2026-05-06)

This appendix documents where the current design can break in real production behavior, including asynchronous race conditions, schedule drift, event replay edge cases, and cross-system contract mismatches.

### C.1 Validated Assumptions vs Reality

| Assumption | Reality Observed | Risk |
|-----------|------------------|------|
| Discovery emits prospect discovered events to marketing in near real-time. | Discovery intentionally does not emit discovery events to save KV writes; enrichment is the main emission point. | Funnel observability gap and delayed CRM population under enrichment failures. |
| Event forwarding failures are always recoverable quickly. | Failed forwards go to DLQ, but replay runs weekly only from analytics cron. | Multi-day lag can accumulate if marketing outages happen early in week. |
| Outcome webhooks from Skrip include enrollment events by default. | Marketing Skrip webhook validates a strict lineage-oriented payload shape (eventId, campaignId, stepId, messageId, etc.). | Enrollment callback payload mismatch can cause push enrollment signals to be dropped unless transformed. |
| Identity is stable across all workers. | Canonical ID is used across systems, but push subscribe/enroll paths and channel identity upserts rely on different route surfaces and metadata assumptions. | Mis-attribution, duplicate contact/channel rows, weak cross-channel lineage. |
| Cron cadence is simple and deterministic. | Analytics cron contains tenant loops plus discovery, enrichment, backfill, DLQ replay, OAuth sweep, and stats aggregation with mixed hourly/weekly behaviors. | Long tail jobs can starve high-priority paths under bursty data volume. |

### C.2 Breaking Points Under Unpredictable Behavior

#### 1) Timestamp Skew Rejections on Event Ingress

- Marketing event router rejects stale/skewed timestamps outside strict max skew window.
- If any upstream queueing, retry delay, or clock skew exceeds window, valid events get hard-rejected.
- Real-world trigger: partial regional latency, temporary isolate stalls, long backoff chains.
- Blast radius: missed CRM updates, missing lifecycle progression, suppressed campaign automation.

#### 2) Weekly DLQ Replay Creates Recovery Latency

- Analytics writes failed forwarded events to DLQ, but replay is currently in the weekly branch.
- A mid-week outage can leave events unreplayed for days.
- Real-world trigger: 1-2 hour downstream outage during outbound wave.
- Blast radius: backlog growth, stale campaign decisions, inconsistent attribution windows.

#### 3) Enrollment Callback Contract Drift

- Skrip push enrollment callback emits compact payload for enrollment status.
- Marketing webhook endpoint processes structured Skrip outcome lineage payload.
- Without a compatibility adapter, enrollment events may fail validation and never update channel state.
- Blast radius: user accepts push, but marketing still treats contact as not push-enabled.

#### 4) Backfill Sweep and Main Enrichment Compete for the Same Targets

- Enrichment emits qualified events; scheduled backfill also re-emits qualified-but-unflagged rows.
- Idempotency uses KV flags and dedupe behavior, but partial failures can still create repeated processing pressure.
- Real-world trigger: intermittent forwarding success (alternating 200/500 responses).
- Blast radius: repeated retries, noisy metrics, elevated subrequest and KV write consumption.

#### 5) Multi-Task Cron Contention in a Single Invocation

- Analytics cron does tenant workflows plus outbound discovery/enrichment/backfill, and weekly adds more heavy jobs.
- Under large tenant counts or source spikes, long-running tasks can exceed comfortable execution envelopes.
- Blast radius: incomplete cycles, stale data windows, delayed retries.

#### 6) External Source Quality Drift and False Positives

- Discovery uses keyless/public feeds and heuristic domain extraction.
- Dynamic redirect changes, malformed feeds, and parked-domain probes can produce low-quality prospects.
- Blast radius: invalid outreach, sender reputation decay, campaign metric pollution.

### C.3 Loop Risks (Feedback Loops That Can Hurt)

| Loop | Failure Mode | Observable Symptom |
|------|--------------|--------------------|
| Source conversion loop (weekly source score multiplier) | Sparse/biased conversion data over-weights one source too early. | Discovery narrows to one channel, lead diversity collapses. |
| Re-emission loop (qualified backfill) | Forward failures keep flags unset, causing repeated re-emit attempts. | Same prospect appears repeatedly in dispatch diagnostics. |
| Agent stale-action review loop (marketing cron) | Re-evaluation proposes new actions before previous instrumentation stabilizes. | Action queue churn with low outcome confidence. |
| Bounce/complaint auto-pause loop | Domain reputation dip pauses campaigns broadly without nuanced recovery lane. | Sudden send cliff and slow restart after transient incidents. |

### C.4 Architectural Lacunae (Current Gaps)

1. Enrollment event contract is not explicitly standardized end-to-end between Skrip enrollment callbacks and marketing webhook ingestion.
2. Recovery objective is not time-bounded for DLQ replay; weekly replay is operationally coarse for growth systems.
3. Critical paths share one cron invocation lane; workload partitioning is limited.
4. Discovery-to-enrichment observability is not fully stage-complete when discovery events are intentionally not emitted.
5. Event-time policy is strict, but there is no documented degraded-mode path for delayed yet valid events.

### C.5 Production Hardening Priorities

#### P0 (Immediate)

1. Add a dedicated enrollment webhook contract in marketing for push_subscription_enrolled payloads (or normalize in Skrip before callback).
2. Move DLQ replay from weekly-only to hourly bounded replay with strict per-run cap.
3. Add explicit metric: rejected_by_timestamp_skew with source/correlation sampling.
4. Add one idempotency surface shared across enrichment emit + backfill sweep (single durable event ledger row per prospect event type).

#### P1 (Near-Term)

1. Split analytics cron into prioritized lanes (core tenant extraction lane, outbound lane, maintenance lane) with independent cutoffs.
2. Add source-quality guardrails: parked-domain classifier, disposable-domain suppression, and per-source quarantine threshold.
3. Add replay SLO: 95% of DLQ events replayed within 2 hours.

#### P2 (Structural)

1. Introduce a canonical cross-worker event contract registry for payload schemas and version negotiation.
2. Add event-time tolerance policy with quarantine queue for delayed-but-authentic events.
3. Add deterministic integration simulations for adversarial behavior: duplicate clicks, delayed webhook delivery, out-of-order outcomes, token expiration races.

### C.6 Drill Scenarios to Validate Before Scale

1. Marketing outage drill (60 minutes): verify DLQ growth, replay pace, and recovery lag.
2. Timestamp skew drill (+/- 10 minutes): verify rejection behavior and operational alerting.
3. Enrollment contract drill: confirm push opt-in updates contact channel state in marketing.
4. Duplicate/out-of-order event drill: confirm idempotent lineage and no double promotion in CRM.
5. High-volume discovery drill: validate enrichment backlog handling and no starvation of tenant analytics.

### C.7 Go/No-Go Criteria for Full Rollout

- Go only if enrollment callback compatibility is proven with live webhook payload samples.
- Go only if DLQ replay is moved to sub-daily cadence and measured with alertable SLO.
- Go only if timestamp rejection metrics are visible and actionable in ops dashboards.
- Go only if a 24-hour synthetic run shows no runaway re-emission loop and stable reputation metrics.

---

## Appendix D: Functional Operating Model (Multi-Tenant, UX, Control, Agentic)

This appendix answers the product-facing question: "Is this baked in functionally for white-label multi-tenant operations, and how does it behave for users/operators across workers?"

### D.1 Deployment Model: Single vs Multiple Deployments

Current practical model in this codebase is:

1. One deployment per environment (dev/staging/prod), not one deployment per tenant by default.
2. Multiple tenants are resolved at runtime via tenant context and site scoping.
3. White-label domains/branding are layered on top of shared runtime, with optional higher-touch onboarding for custom domain flows.

Implication:

- Multi-tenant behavior is primarily runtime-scoped in one shared deployment.
- Dedicated per-tenant deployment is possible as an enterprise operating mode, but not the baked default product path.

### D.2 How Cron Works in Multi-Tenant Mode (Functional View)

Current behavior:

1. Cron starts once per schedule window for the deployment.
2. It lists all tenants and runs tenant-specific analytics/orchestration per tenant context.
3. It then runs outbound discovery/enrichment/backfill paths that are currently mixed into the same execution lane.

What this means functionally:

- Tenant analytics workflows are looped with tenant context, so each tenant gets scheduled processing.
- Outbound pipeline currently behaves closer to a shared prospect engine with partial tenant scoping capability rather than fully isolated per-tenant pipeline by default.

### D.3 Is Prospect Pipeline Isolation "Baked In"?

Partially, not fully productized yet.

What exists:

1. `site_id` support exists in schema and indexing for outbound tables.
2. Tenant context primitives exist and are used in major scheduled tenant loops.
3. Admin outbound operations exist for operator intervention (discover/enrich/emit, metrics, prospect views).

What is not fully baked as a strict product guarantee:

1. Default hourly discovery path is not clearly enforced as tenant-by-tenant prospect segmentation in the same way as analytics extraction.
2. Shared discovery plus tenant loop in one cron lane can create behavior where isolation is technically possible but operationally ambiguous.
3. UX does not yet present a first-class "tenant owns this pipeline budget and source strategy" control model.

### D.4 Functional Maturity Across Worker Services

#### 1) Visibility Analytics (operator + tenant intelligence)

Where we are:

1. Strong on tenant-aware analytics execution and cron orchestration.
2. Outbound pipeline available with admin controls and reporting hooks.
3. White-label/domain-control foundation present but not fully self-serve automated end-to-end.

Functional gap:

1. Outbound pipeline needs clearer tenant ownership semantics in UX and policy (who can run, pause, segment, and budget by tenant/sub-tenant).

#### 2) Visibility Marketing (campaign UX + controls)

Where we are:

1. Strong admin control surfaces: campaigns, starts/pauses, health, diagnostics, channel attempts.
2. Good event ingestion and CRM progression patterns.
3. Cron-driven email + Skrip outbox/reconcile already operational.

Functional gap:

1. Enrollment and channel attribution flows need a unified user-facing state model ("invited", "clicked", "push-enabled", "engaged", "converted") presented clearly per tenant/sub-tenant.

#### 3) Skrip (channel transport + enrollment)

Where we are:

1. Strong transport and subscription mechanics.
2. Enrollment bridge supports low-friction push onboarding.

Functional gap:

1. Cross-worker enrollment outcome normalization must be guaranteed so user acceptance actions always show up as state transitions in marketing/analytics UX.

#### 4) Matrikz / Growth-Agent (agentic recommendation layer)

Where we are:

1. Good action recommendation and outcome feedback primitives.
2. Agentic review/attribution/stale-action routines exist in cron and admin surfaces.

Functional gap:

1. Tenant-facing "why this action was taken" explainability and override workflow is still mostly admin/operator-centric.

### D.5 User Experience and Enablement: Current State

From a tenant admin perspective today:

1. You can operate campaigns, monitor health, and trigger remediations.
2. You can configure substantial white-label and domain-control settings.
3. You can leverage agentic actions with approvals/overrides in admin lanes.

From a sub-tenant/user perspective today:

1. Experience is improving but still uneven in ownership boundaries and clarity.
2. There is no fully unified journey dashboard that ties analytics insight → outreach action → channel onboarding → business outcome per tenant hierarchy.

### D.6 Functional Issues to Resolve First (Non-Technical Framing)

Priority should be product behavior and control, not internals.

#### Functional Priority F1: Tenant Ownership Model

Define and ship explicit product semantics for:

1. Master tenant vs sub-tenant outbound data ownership.
2. Whether prospect pools are shared, inherited, or strictly partitioned.
3. Who can override policy and who can only request actions.

Acceptance criteria:

1. Every prospect record has visible ownership lineage in UI.
2. Every campaign run shows tenant/sub-tenant authority context.

#### Functional Priority F2: Workflow Clarity

Ship one canonical workflow across services:

1. Discover
2. Qualify
3. Contact
4. Enrollment
5. Engage
6. Convert
7. Learn

Acceptance criteria:

1. Same funnel statuses in analytics, marketing, and agentic dashboards.
2. No channel action can appear without a traceable previous stage.

#### Functional Priority F3: User Control and Safety

Expose tenant controls for:

1. Pause/resume automation by tenant and by sub-tenant.
2. Source-level enable/disable and daily caps.
3. Consent/communication policy profile per tenant.

Acceptance criteria:

1. Tenant admin can stop outbound safely in under 1 minute.
2. Resume flow includes dry-run preview and scope confirmation.

#### Functional Priority F4: Agentic Intervention UX

Move from hidden automation to supervised automation:

1. Show why an action was proposed.
2. Show confidence and expected outcome.
3. Require approval for high-impact sends until tenant trust level is earned.

Acceptance criteria:

1. Agent decisions are explainable in plain language.
2. Operator overrides are reflected in future recommendations.

### D.7 Where We Are and Where We Are Going

Current position:

1. Strong platform plumbing and real white-label foundations.
2. Partially productized multi-tenant outbound behavior.
3. Operator-centric controls are stronger than end-tenant clarity.

Next stage (productized cross-worker operating model):

1. Make tenant ownership explicit everywhere.
2. Normalize one funnel/status language across all workers.
3. Elevate user control and supervised agentic workflows as first-class product features.

Bottom line:

Your question is exactly right. The main risk now is less "can the system run" and more "can each tenant clearly understand, control, and trust what the system is doing across services." That is the next maturity milestone.

---

## Appendix E: Evidence Dossier for Tenant-Authority Blind Spot

Purpose: provide direct code evidence for the statement that tenant authority exists in configuration/control-plane, but is not yet first-class enforced across autonomous outbound execution paths.

### E.1 What Is Already Implemented (Strong Evidence)

1. Tenant hierarchy and isolation fields are explicitly modeled in configuration defaults.
2. Tenant role semantics include standalone/master/subtenant with master/subtenant linkage fields.
3. Isolation and cross-tenant learning controls are present (strict isolation, benchmarking, consent mode).
4. Tenant isolation is normalized and summarized via dedicated service modules.
5. Tenant API endpoints exist for reading/updating tenant isolation settings.

Code evidence:

- `src/config/customer-config.schema.mjs` contains `tenantIsolation.organizationId`, `tenantRole`, `masterTenantId`, `subtenantIds`, `dataIsolationMode`, `crossTenantLearningMode`, `allowBenchmarking`, `requireExplicitConsent`.
- `src/config/tenant-isolation.mjs` normalizes tenant hierarchy and privacy policy.
- `src/tenancy/tenant-isolation-service.mjs` computes hierarchy/privacy/learning summary and risk flags.
- `src/tenancy/tenant-api.mjs` and `src/tenancy/tenant-api-control-plane.mjs` expose isolation control-plane routes.

Conclusion from this evidence:

- The platform absolutely has non-trivial tenant authority/isolation modeling. That part of your pushback is correct.

### E.2 Where the Blind Spot Appears (Direct Proof)

The blind spot is not "no tenant model exists".

The blind spot is: autonomous outbound execution does not consistently enforce authority context derived from that model (master/subtenant policy) before acting.

#### Proof A: Scheduled outbound execution is invoked without explicit tenant authority scope

- In scheduler, tenant analytics loop is explicit per tenant (`listAllTenants` + `resolveTenantContextForSite`).
- In the same scheduled flow, outbound discovery and enrichment are called as global operations:
  - `runDiscovery(env)`
  - `enrichBatch(env, { batchSize })`

This demonstrates that outbound autonomy path is not using the same per-tenant authority envelope by default in this invocation path.

#### Proof B: Discovery supports `siteId` scoping, but defaults to null

- `src/outbound/prospect-discovery.mjs` reads `const siteId = options.siteId || null`.
- It applies `AND site_id = ?` only when `siteId` exists.
- `_storeProspect(...)` persists `site_id` from this optional value.

Meaning:

- Tenant scoping capability exists.
- But if caller omits `siteId`, records are stored without scoped authority assignment.

#### Proof C: Outbound tracking updates by contact email without tenant filter

- `src/outbound/outbound-tracking.mjs` uses queries like:
  - `SELECT status FROM lead_sources WHERE contact_email = ? LIMIT 1`
  - `UPDATE lead_sources ... WHERE contact_email = ?`

Meaning:

- Authority boundary is not enforced at this update boundary when duplicate emails exist across tenant trees.

#### Proof D: Admin outbound actions are authorized as admin/service, not tenant-hierarchy authority

- `src/render/admin/outbound-entry.mjs` gates handlers via `isServiceBindingOrAdmin(...)`.
- Middleware auth in `src/workers/middleware.mjs` validates admin/internal caller identity.
- It does not evaluate tenant hierarchy authority fields (`tenantRole`, `masterTenantId`, `subtenantIds`) before outbound actions.

Meaning:

- Caller authentication is present.
- Action authority in a master/subtenant hierarchy is not first-class enforced at these action edges.

### E.3 Why This Is a Lacuna (Not a Contradiction)

There is no contradiction between:

1. "We have a lot of tenant authority code" and
2. "There is still a tenant authority blind spot in autonomous outbound"

Both are true simultaneously because:

1. The model exists and is configurable.
2. The autonomous action paths do not consistently consume that model as a mandatory decision gate.

### E.4 Immediate Functional Fix Pattern (Authority-as-Execution-Contract)

To close this gap, require every autonomous outbound action to carry and pass an authority contract:

1. `actorTenantId`
2. `targetTenantId`
3. `authorityMode` (`master_delegated`, `subtenant_self`, `operator_override`)
4. `policyVersion`
5. `consentMode`
6. `approvedBy` / `autoApprovedByPolicy`

Enforcement rule:

1. If any field is missing or mismatched with tenant hierarchy policy, deny action and log explicit authority error.

### E.5 Final Position

Your assessment that the codebase already includes significant tenant authority work is correct and validated.

The critical assessment remains valid as well:

- the missing piece is not modeling, but execution-time authority enforcement on autonomous outbound paths.

### E.6 Traceable File References (Proof Anchors)

Authority model exists:

1. `src/config/customer-config.schema.mjs:315-323` — tenant isolation defaults include hierarchy + consent controls.
2. `src/config/tenant-isolation.mjs:64-85` — canonical normalization for hierarchy and privacy policy.
3. `src/tenancy/tenant-isolation-service.mjs:22-85` — summary/risk computation for operator visibility.

Tenant-aware scheduler loop exists:

1. `src/workers/scheduled-handler.mjs:513` — tenant list resolution.
2. `src/workers/scheduled-handler.mjs:541` — per-tenant context resolution.

Outbound autonomy gap appears here:

1. `src/workers/scheduled-handler.mjs:670` — discovery invoked without explicit site/authority scope.
2. `src/workers/scheduled-handler.mjs:685` — enrichment invoked without explicit site/authority scope.
3. `src/outbound/prospect-discovery.mjs:148-153` — site scoping is optional (`options.siteId || null`).
4. `src/outbound/prospect-discovery.mjs:881-910` — lead_sources stores nullable `site_id` from optional scope.
5. `src/outbound/outbound-tracking.mjs:157-213` — lifecycle updates keyed by contact email, no site filter.
6. `src/render/admin/outbound-entry.mjs:76,208,224,262` — outbound actions guarded by admin/service auth gate only.
7. `src/workers/middleware.mjs:258` — auth gate verifies caller identity, not master/subtenant authority semantics.

---

## Appendix F: Best-of-Breed Tenancy Practices vs Current State

This section maps industry-proven multi-tenant governance patterns to the current worker mesh and highlights concrete deficiencies.

### F.1 How best-of-breed tenancy platforms handle governance

Common patterns used by leading multi-tenant SaaS platforms:

1. Explicit policy decision point (PDP) for every sensitive action.
2. Policy enforcement point (PEP) in every service endpoint and async worker path.
3. Immutable authority context attached to events/jobs (actor, target tenant, policy version, approval mode).
4. Tenant-scoped idempotency keys for all cross-service side effects.
5. Strong lineage/audit chain for who authorized what, when, and why.
6. Deny-by-default when tenant scope is missing/ambiguous.
7. Separate authn from authz from tenancy policy resolution.
8. Background jobs run with tenant partitions and fairness quotas.
9. Cross-tenant analytics permitted only via explicit policy + anonymization mode.
10. Governance controls are product features (UI + APIs), not hidden operator scripts.

### F.2 Current deficiencies against those patterns

1. Tenancy policy model exists, but authority context is not mandatory on all outbound autonomous actions.
2. Scheduler mixes tenant loop and global outbound execution lanes.
3. Some outbound updates operate by contact email without mandatory tenant filter.
4. Event envelopes include tenant hints but not a full immutable authority contract.
5. Admin/service auth gates validate caller identity but not hierarchy authority semantics for each action.
6. Cross-worker governance is distributed, but no single policy authority service governs all pearls uniformly.

### F.3 Additional concrete proof points

1. Outbound discovery supports optional `siteId` scoping, not mandatory: `src/outbound/prospect-discovery.mjs:148-153`.
2. Prospect writes persist nullable `site_id` when scope missing: `src/outbound/prospect-discovery.mjs:881-910`.
3. Outbound tracking lifecycle updates rely on `contact_email` predicate: `src/outbound/outbound-tracking.mjs:157-213`.
4. Marketing event router enforces source/timestamp/replay checks but not tenant-hierarchy authority checks at envelope gate: `visibility-marketing/packages/marketer/src/events/router.ts:73-156`.
5. Analytics marketing envelope forwards rich metadata but no required authority tuple (`actorTenantId/targetTenantId/policyVersion/approvalMode`): `src/platform/event-bus.mjs:402-417`.

---

## Appendix G: Governance Architecture Decision for Worker Mesh

Question: should tenant governance be a separate worker or embedded in each worker?

Decision: use a hybrid model.

1. Create a dedicated Governance Worker as central PDP and policy registry.
2. Keep lightweight PEP enforcement in each worker endpoint/cron/consumer.
3. Require all autonomous actions to call governance decision API (or local signed cache) before side effects.

Why not only separate worker:

1. Pure centralization increases latency and outage blast radius.
2. Some decisions must be enforced at local boundary even if PDP unavailable.

Why not only embedded logic:

1. Policy drift across workers is inevitable.
2. Auditability and consistency degrade as services evolve.

Target model for string-of-pearls consistency:

1. Governance Worker = source of truth for policy definitions, authority graph, and decision logs.
2. Per-worker PEP = mandatory local check + fail-closed fallback for sensitive actions.
3. Authority contract = required envelope carried across all events/queues/webhooks.

---

## Appendix H: Top 100 Implementation Actions (Progressive Resolution Program)

Execution intent: these actions are ordered to progressively close governance gaps while preserving current momentum.

### H.1 Governance foundation (1-10)

1. Define canonical authority contract schema v1.
2. Add actorTenantId as required for autonomous actions.
3. Add targetTenantId as required for autonomous actions.
4. Add authorityMode enum (master_delegated, subtenant_self, operator_override).
5. Add policyVersion in every decision envelope.
6. Add consentMode in every decision envelope.
7. Add decisionId as immutable correlation key.
8. Add approvedBy or autoApprovedByPolicy field.
9. Add denyReason taxonomy for blocked actions.
10. Publish governance contract ADR and versioning policy.

### H.2 Governance worker and policy control-plane (11-20)

11. Create Governance Worker service skeleton.
12. Implement policy registry CRUD for tenant hierarchy.
13. Implement authority graph API (master-subtenant relationships).
14. Implement decision endpoint for outbound actions.
15. Implement decision endpoint for channel enrollment actions.
16. Implement policy simulation endpoint for dry-run decisions.
17. Implement signed decision token output for downstream workers.
18. Implement decision replay endpoint for audits.
19. Add policy cache invalidation endpoint.
20. Add governance health and readiness endpoints.

### H.3 Worker enforcement integration (21-30)

21. Add PEP middleware in analytics for outbound scheduler actions.
22. Add PEP middleware in analytics admin outbound actions.
23. Add PEP middleware in marketing event ingestion paths.
24. Add PEP middleware in marketing outbound dispatch and reconcile paths.
25. Add PEP middleware in skrip enrollment and subscribe paths.
26. Block side effects when authority contract missing.
27. Block side effects when decision token invalid.
28. Block side effects when policyVersion stale.
29. Add explicit fail-closed mode for sensitive actions.
30. Add emergency fail-open allowlist for incident mitigation only.

### H.4 Outbound pipeline hardening (31-40)

31. Make discovery `siteId` mandatory in autonomous scheduler mode.
32. Partition discovery runs by tenant scope key.
33. Partition enrichment queues by tenant scope key.
34. Add tenant-scoped dedup keys for domain source pairs.
35. Add tenant filter to outbound tracking status updates.
36. Add tenant filter to engagement timestamp updates.
37. Add tenant filter to rejection updates.
38. Add tenant-aware unique index strategy for contact identity.
39. Add tenant-aware replay for failed outbound events.
40. Add per-tenant outbound throughput caps.

### H.5 Event contract and lineage (41-50)

41. Extend analytics marketingEnvelope with authority contract block.
42. Extend marketing event schema validation for authority contract.
43. Extend skrip webhook payload normalization with authority contract.
44. Add source-of-truth decisionId to lineage tables.
45. Add authority hash to event journal entries.
46. Add immutable event signing across worker boundaries.
47. Add schema compatibility tests for event versions.
48. Add out-of-order event handling by decisionId.
49. Add duplicate suppression by tenant + decisionId + action type.
50. Add end-to-end lineage query endpoint for auditors.

### H.6 Scheduler partitioning and fairness (51-60)

51. Split scheduler into tenant analytics lane.
52. Split scheduler into outbound lane.
53. Split scheduler into maintenance lane.
54. Add per-lane execution budget and timeout policy.
55. Add per-tenant work-queue fairness.
56. Add starvation detection for delayed tenants.
57. Add backlog depth alerts per tenant lane.
58. Add adaptive concurrency by tenant plan tier.
59. Add isolation guard to prevent cross-tenant batch merges.
60. Add tenant-level pause/resume scheduler controls.

### H.7 UX and operator control (61-70)

61. Add tenant ownership column on all outbound dashboards.
62. Add master/subtenant authority badge on action rows.
63. Add "why allowed" decision panel for each action.
64. Add "why denied" panel with remediations.
65. Add tenant kill switch UI with sub-tenant granularity.
66. Add one-click dry-run preview before activation.
67. Add authority override workflow with dual approval.
68. Add policy version changelog in admin UI.
69. Add tenant-scoped campaign visibility filters by default.
70. Add explicit consent posture visualization per tenant.

### H.8 Compliance and auditability (71-80)

71. Add tamper-evident governance decision log table.
72. Add immutable append-only audit export stream.
73. Add retention policy for governance decisions.
74. Add per-tenant evidence bundle export endpoint.
75. Add policy violation incident record schema.
76. Add mandatory reason code for operator overrides.
77. Add signed audit snapshots for compliance checkpoints.
78. Add automated mismatch detector between config and runtime decisions.
79. Add segregation-of-duties controls for policy editing vs execution.
80. Add quarterly governance attestation workflow.

### H.9 Testing and resilience (81-90)

81. Add contract tests for authority schema across workers.
82. Add integration tests for master-subtenant allow/deny matrix.
83. Add chaos tests for governance worker outage.
84. Add fallback tests for signed decision cache expiry.
85. Add replay tests for out-of-order webhook arrivals.
86. Add duplicate event storm tests per tenant scope.
87. Add timestamp skew scenario tests with governance checks.
88. Add red-team tests for unauthorized cross-tenant attempts.
89. Add load tests with 100+ tenant scheduler partitions.
90. Add canary policy rollout tests with rollback drills.

### H.10 Rollout and operating model (91-100)

91. Launch governance contract in observe-only mode.
92. Measure deny-rate and false-deny baseline for two weeks.
93. Enable enforcement for high-risk actions first.
94. Enable enforcement for all autonomous outbound actions.
95. Enable enforcement for all webhook-driven status transitions.
96. Publish tenant governance runbook for operators.
97. Publish tenant governance runbook for partner admins.
98. Define SLO: decision latency and enforcement success.
99. Define SLO: cross-tenant violation rate target = zero.
100. Perform executive go/no-go review with evidence dashboard before full rollout.

---

## Appendix I: Concrete Decisions Taken in This Plan

1. Governance will be hybrid: central Governance Worker PDP plus embedded PEP in each worker.
2. Authority contract will be mandatory for all autonomous outbound actions.
3. Scheduler will be partitioned into lanes to preserve tenant fairness and governance clarity.
4. Tenant hierarchy policy will move from configuration-only to execution-enforced authority.
5. Rollout will be progressive: observe-only, then high-risk enforcement, then full enforcement.

---

## Appendix J: Implementation Milestone Status (Phase 1)

Status date: 2026-05-06 (updated)

Completed:
- Added canonical authority contract module at `src/governance/authority-contract.mjs`.
- Added progressive enforcement modes (`off`, `observe`, `enforce`) via `OUTBOUND_AUTHORITY_ENFORCEMENT_MODE`.
- Integrated authority contract construction + evaluation into autonomous scheduler backfill emission (`_sweepQualifiedUnemitted`).
- Integrated authority contract construction + evaluation into qualified enrichment emission path.
- Added tenant-scoped event identity propagation for autonomous outbound emits (`tenantId` in identity/options).
- Added payload-level authority audit context (`authorityContract`, `authorityValidation`) for downstream forensics.
- Added tenant-scoped DB predicates in outbound tracking state transitions when tenant context is available in webhook payloads.
- Added `generateDecisionId()` and auto-generation of immutable `decisionId` in every `buildAuthorityContract()` call.
- Added KV-based centralized decision log (`src/governance/decision-log.mjs`): daily buckets, 8-day TTL, 500/day cap, non-fatal writes.
- Decision logging wired into scheduler backfill sweep (`logAuthorityDecision(env, authority, 'backfill_sweep')`).
- Decision logging wired into enrichment qualified emit path (`logAuthorityDecision(env, authority, 'enrichment_emit')`).
- Added marketing ingress authority observation layer (`_observeIngressAuthority`) in `outbound-tracking.mjs`.
  - Absent authority context (Brevo webhook): observed_violation logged, request always allowed.
  - Forwarded invalid contract in observe mode: observed_violation logged, request allowed.
  - Forwarded invalid contract in enforce mode: 403 returned.
  - Forwarded valid contract: passed logged, request allowed.
- Added comprehensive unit test suite: `authority-contract.test.mjs` (39 tests), `decision-log.test.mjs` (17 tests), `authority-enforcement.test.mjs` (10 tests).

Open:
- Add D1 `governance_decisions` table (migration 0022) for persistent, queryable governance audit history (current KV-only log is ephemeral after 8 days).
- Dual-write governance decisions to D1 + KV for long-term operator forensics.
- Make discovery `siteId` mandatory in autonomous scheduler mode (H.4 #31) — currently nullable, no enforcement on autonomous runs.
- Backfill authority decision IDs for deterministic traceability across worker mesh.
- Authority contract validation in marketing worker event ingress (requires cross-repo work in visibility-marketing).
- Add migration-safe dual-write strategy for any future strict-not-null tenant columns.

Completed (session 2026-05-06 continuation):
- Added D1 `governance_decisions` table via migration `0022_governance_decisions.sql` with indexes for SLO dashboards, tenant forensics, and chronological scans.
- Added `src/governance/governance-decisions-store.mjs`: `persistGovernanceDecision`, `queryGovernanceDecisions`, `summarizeGovernanceDecisions` — full D1 CRUD with non-fatal error handling.
- Wired D1 dual-write into `logAuthorityDecision` via lazy import of governance-decisions-store — both KV (fast, ephemeral) and D1 (durable, queryable) now written on every authority evaluation.
- Made discovery `siteId` mandatory in autonomous scheduler mode: resolves `env.SITE_ID || 'default'`, evaluates authority contract, logs to `discovery_sweep`, and passes tenant scope to `runDiscovery(env, { siteId })` — all autonomously-stored prospects now have a non-null `site_id`.
- Added authority gate for discovery path in scheduler (PEP inline, consistent with backfill and enrichment patterns).
- Added deterministic decision-id backfill utility in `decision-log.mjs`: `backfillAuthorityDecisionIds(env, { daysBack, dryRun, persistD1 })`.
- Added governance operator endpoints in `admin-routes.mjs`:
  - `GET /admin/governance/decisions` (D1-backed decision stream query)
  - `GET /admin/governance/slo` (governance outcome/rate summary)
  - `POST /admin/governance/backfill-decision-ids` (historical KV patch + D1 persist)
- Added migration-safe tenant-column rollout helpers in `src/governance/tenant-siteid-backfill.mjs`:
  - `getMissingSiteIdCounts(env)`
  - `backfillMissingSiteIds(env, { siteId, dryRun })`
- Added tenant migration admin endpoints:
  - `GET /admin/governance/tenant-migration-status`
  - `POST /admin/governance/tenant-migration-backfill`
- Added governance admin test coverage: `tests/unit/admin-routes-governance.test.mjs`.
- Added cockpit governance SLO telemetry surface in Pulse view using server-side summary hydration from analytics pipeline.
- Added authority hash propagation in platform event lineage (`event-bus.mjs` provenance + event journal metadata).
- Added duplicate suppression by tenant + decisionId + actionType in platform event emission path.
- Added end-to-end lineage query endpoint for auditors: `GET /admin/governance/lineage?decisionId=...` returning decision stream + correlated platform events timeline.

Remaining open:
- Align analytics -> marketing event envelope with the contract marketing actually validates (`authorityContext`), rather than only forwarding `_authorityDecisionId`, `_authorityDecisionToken`, and payload-level governance metadata.
- Add central governance-worker caller integration in visibility-marketing for enrollment and other state-changing actions (`enroll_sequence`, `send_via_skrip`, campaign start/pause, contact pause, and subscribe flows).
- Add signed decision-token verification and stale-policy enforcement in visibility-marketing after direct governance-worker calls are introduced.
