# Outbound Campaign System — Architecture & Implementation Plan

> **Status**: Phase 3 in progress — Phase 4 partially started  
> **Created**: 2026-03-09  
> **Last Updated**: 2026-03-14  
> **Workers**: `visibility-analytics`, `visibility-marketing`  
> **Estimated Effort**: ~12 dev days across 4 phases
>
> ### Progress Snapshot
> | Phase | Description | Completion |
> |-------|-------------|:----------:|
> | Phase 1 | Foundation (Analytics) | **100%** ✅ |
> | Phase 2 | Outreach Engine (Marketing) | **100%** ✅ |
> | Phase 3 | Tracking & Feedback (Both) | **75%** |
> | Phase 4 | Intelligence & Scale (Both) | **20%** |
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
