# Outbound UI/UX Spec
**Status:** V1 In Implementation  
**Last Updated:** 2026-05-08  
**Scope:** Tenant-facing outbound controls inside `/my` experience

---

## 1. Design Philosophy — Psychological Principles First

Before any wireframe, every surface must pass these filters:

| Principle | Application |
|---|---|
| **Low cognitive load** | Never ask the tenant to make a decision before they've seen the value. Show outcome first, then expose controls. |
| **Progressive commitment** | Start with one opt-in action. Each subsequent step should feel like a small, earned unlock — not a settings wall. |
| **Goal gradient** | Show the funnel (discovered → qualified → sent → engaged) as a live progress bar. Make partial progress feel like momentum, not incompleteness. |
| **One primary action per screen** | Every card or section has exactly one dominant CTA. Secondary actions are ghost buttons or contextual links, never competing. |
| **Anchoring** | Show what the platform has already done autonomously before asking the tenant to do anything. "We found 47 qualified prospects this week" is the anchor. Then offer the toggle. |
| **Low friction** | Default state = platform is doing the work. The tenant's job is to confirm intent, not to configure pipelines. |
| **Reversibility** | Every action must have a clear undo path. "Pause all outbound" is always one click away. |

---

## 1.5 — Architecture and IA Decisions

### Cloudflare Pages vs. SSR — Stay With the Worker

Custom outbound UI stays inside the existing Cloudflare Worker (SSR), not a new Pages project. Reasons:

- Auth is already wired — OAuth session, site_id scoping, KV config all live in the worker. A Pages project would need to duplicate or proxy all of this.
- Data layer is shared D1/KV — no network hop, no CORS surface, no cross-project binding complexity.
- The SSR render layer already handles streaming routes. Adding `/my/outbound/*` is additive, not architectural.
- The outbound surfaces we're building (funnel cards, cadence chips, pool previews) don't require heavy client-side interactivity. SSR + minimal JS is sufficient.

The only reason to split would be if outbound needed a fundamentally different runtime (WebSockets, canvas, heavy React). That is not V1, V2, or V3.

### Information Architecture — Inbound / Outbound Primary Split

The `/my` experience organizes around two primary dimensions:

```
/my
├── Inbound
│   ├── Pulse      — live site signals, GSC metrics, trend cards  (exists today as /my)
│   ├── Action     — recommendations, tasks, what to do next
│   └── Explore    — keyword gaps, opportunity discovery, content ideas
│
└── Outbound
    ├── Data       — pool state, source mode, cadence, funnel counters
    ├── Outreach   — active sends, queue, policy (activate/pause), variants
    └── Results    — engaged prospects, reply signals, conversions
```

The current `/my` dashboard is **Inbound → Pulse**. The outbound tab earns its place in the nav when Data + Outreach both have real content — not before.

**V1 does not introduce this nav split.** The outbound card is embedded in `/my/settings` until there is enough surface area to justify a dedicated route. URL structure and component contracts are designed now to make the V2 split non-breaking:

| Phase | Location | Route |
|---|---|---|
| V1 | Card inside `/my/settings` | No new route for UI |
| V2 | Dedicated route | `/my/outbound` |
| V3 | Sub-nav | `/my/outbound/data`, `/my/outbound/outreach`, `/my/outbound/results` |

API routes are versioned from V1: `GET /my/outbound/summary`, `POST /my/outbound/activate`, `POST /my/outbound/pause`. These URLs do not change across versions.

---

## 2. V1 — Minimal, Embedded, Intent-First

### Placement
Embedded as a collapsible card inside `/my/settings` — not a standalone route. This keeps V1 invisible to tenants who haven't opted in and avoids creating an empty page experience.

### What V1 Shows (and When)

**Before opt-in — the anchor state:**
```
┌─────────────────────────────────────────────────────────┐
│  Outbound Prospecting                      [Learn more] │
│                                                         │
│  We automatically discover companies researching        │
│  topics in your niche. This week we found:              │
│                                                         │
│  47 prospects  ·  12 qualified  ·  0 contacted          │
│                                                         │
│                    [ Activate Outbound → ]              │
└─────────────────────────────────────────────────────────┘
```

The funnel counters run even before opt-in. The tenant sees value before they commit. The CTA is singular and consequential.

**After opt-in — the active state:**
```
┌─────────────────────────────────────────────────────────┐
│  Outbound Prospecting                    ● Active  [⏸] │
│                                                         │
│  Discovered    Qualified    Sent    Engaged             │
│     124    →     38     →   14   →    3                 │
│  ████████████████████░░░░░░░░░░░░░░░░░░                 │
│                                                         │
│  Discovery sources: Default  [change]                   │
│                                                         │
│                    [ Pause all sends ]                  │
└─────────────────────────────────────────────────────────┘
```

### V1 Controls

**Discovery source:**  
Single toggle — Default sources on/off. That is it. No source picker, no custom stream. The toggle label explains itself: "Use platform-curated sources (ProductHunt, HN, Reddit, Apollo)".

**Outreach policy:**  
Two buttons, mutually exclusive, no other options:
- `[ Activate outbound ]` — platform starts sending on behalf of tenant
- `[ Pause all sends ]` — all queued sends halted, no data lost

These are state transitions, not settings. They feel like actions, not configurations.

**What V1 deliberately omits:**
- No source picker (selective is V2+)
- No custom stream upload (custom is V2+, with major infrastructure prerequisites)
- No send schedule, timing, or throttle controls
- No template editor
- No per-prospect review queue
- No A/B variant controls

### V1 Data Contract

The UI needs exactly these read API calls:
```
GET /my/outbound/summary
→ { discovered, qualified, sent, engaged, status: "active|paused|inactive", source_mode: "default|custom" }
```

And exactly two write actions:
```
POST /my/outbound/activate   { source_mode: "default" }
POST /my/outbound/pause
```

V1 is one summary endpoint + two state mutation endpoints. That's the entire surface.

---

## 3. Global Pool Tap — Shared Intelligence Stream

### The Concept

This is a third discovery mode, distinct from both default sourcing and custom upload.

The platform runs continuous, cross-tenant prospect discovery — companies being picked up from public signals globally, not scoped to any single tenant's niche. This pool accumulates over time. A tenant can tap into this shared pool rather than (or in addition to) running their own discovery pipeline.

The model:
- Platform maintains a `global_lead_pool` — cross-tenant, niche-agnostic, continuously populated by cron
- Tenant provides an optional **research prompt** — a plain-language filter ("B2B SaaS companies publishing content about API integrations")
- Platform applies that filter against the pool and presents a **preview snapshot** of matching records
- Tenant sets a **daily cadence** — how many records to pull in per day
- Records flow from global pool → tenant's `lead_sources` (with `site_id`) at that rate

This is a **data subscription**, not a discovery run. The platform is doing the work at scale; the tenant is buying controlled access to a filtered slice.

### Why This Is Architecturally Different

| Mode | Who runs discovery | Tenant control | Freshness |
|---|---|---|---|
| Default | Platform, scoped per tenant | Toggle on/off | Continuous |
| **Global Pool** | Platform, cross-tenant | Prompt filter + cadence | Snapshot + ongoing top-up |
| Custom stream | Tenant uploads | Full schema ownership | Batch |

The global pool mode has the best cost/value ratio for tenants who don't have a specific niche signal but want pipeline volume. The platform absorbs the discovery cost; the tenant gets pre-processed records at a predictable rate.

### The UX Flow

**Step 1 — Discovery mode selection (V2+ surface)**

```
How should we find your prospects?

  ○ Platform sources (default)
    We continuously discover companies from ProductHunt, HN, Reddit, and Apollo.

  ● Global intelligence pool
    Tap into our shared discovery stream. Filter it to your niche with a prompt.

  ○ Your own data
    Upload a CSV or connect an API feed. (Advanced)
```

One radio group, three options, ordered by friction (lowest first). Default is pre-selected.

**Step 2 — Prompt filter (optional, Global Pool only)**

```
┌───────────────────────────────────────────────────────────────┐
│  Describe your ideal prospect (optional)                      │
│                                                               │
│  ┌─────────────────────────────────────────────────────────┐ │
│  │ B2B SaaS companies with a blog, fewer than 100 employees │ │
│  └─────────────────────────────────────────────────────────┘ │
│                                                               │
│  Leave blank to receive a broad cross-industry sample.        │
│                                              [ Preview → ]   │
└───────────────────────────────────────────────────────────────┘
```

The prompt is a single free-text field. No dropdowns, no tag pickers, no industry selectors. The platform interprets it. This keeps cognitive load near zero for the tenant while giving the filter step genuine flexibility.

**Step 3 — Snapshot preview (before activation)**

```
┌───────────────────────────────────────────────────────────────┐
│  Your pool snapshot                                           │
│                                                               │
│  Matching records in global pool:    847                      │
│  After ICP scoring (≥60):           312                       │
│  Already in your pipeline:           18  (skipped)            │
│  Available to activate:             294                       │
│                                                               │
│  Daily cadence:   [ 10 ]  [ 25 ▼ ]  [ 50 ]  [ 100 ]         │
│                                                               │
│  At 25/day, your initial batch runs for 12 days.             │
│  Pool is refreshed weekly — you'll receive top-ups.          │
│                                                               │
│                    [ Activate this stream → ]                 │
└───────────────────────────────────────────────────────────────┘
```

Goal gradient applied: show the full funnel of what they're getting before asking for activation. The cadence selector is chip-based (not a slider or number input) — four options, one pre-selected. The consequence of the choice ("runs for 12 days") is surfaced inline to make the selection feel meaningful.

**Active state:**

```
┌───────────────────────────────────────────────────────────────┐
│  Global Pool  ●  25/day                          [Edit] [⏸]  │
│                                                               │
│  Received this batch:  150 / 294                              │
│  ████████████░░░░░░░░░░░░░░░░  51%   ~6 days remaining       │
│                                                               │
│  Next top-up: 3 days (pool refresh)                          │
└───────────────────────────────────────────────────────────────┘
```

The progress bar makes remaining capacity visible. Goal gradient: partial progress feels like momentum. "Next top-up" timestamp prevents the tenant from worrying the stream will run dry.

### Architecture Notes

**Global pool table design:**
```sql
CREATE TABLE global_lead_pool (
  id INTEGER PRIMARY KEY,
  domain TEXT NOT NULL,
  company_name TEXT,
  source TEXT,
  score INTEGER,
  tech_stack TEXT,
  enriched_at TIMESTAMP,
  pool_added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE tenant_pool_claims (
  id INTEGER PRIMARY KEY,
  site_id TEXT NOT NULL,
  lead_pool_id INTEGER REFERENCES global_lead_pool(id),
  claimed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(site_id, lead_pool_id)  -- prevents duplicate claims
);
```

**Tenant outbound config columns needed:**
- `discovery_mode`: `default | global_pool | custom`
- `pool_filter_prompt`: nullable text
- `pool_daily_cadence`: integer (10/25/50/100)
- `pool_last_cursor`: timestamp (for incremental top-up)

**Cron job logic (simplified):**
1. For each tenant with `discovery_mode = 'global_pool'` and status `active`
2. Apply `pool_filter_prompt` against `global_lead_pool` (keyword or embedding match)
3. Exclude domains already in `lead_sources` for this `site_id`
4. Exclude `lead_pool_id` entries already in `tenant_pool_claims` for this `site_id`
5. Take up to `pool_daily_cadence` records
6. Insert into `lead_sources` with `site_id`, insert claim rows
7. Update `pool_last_cursor`

**Prompt filter implementation options:**
- V1 of this feature: keyword/trigram match against `company_name`, `tech_stack`, and a `tags` column
- V2: embedding similarity — embed the tenant prompt once, cosine-compare against pre-embedded pool records
- The V1 keyword approach ships faster and is explainable; V2 is more accurate but requires an embedding pipeline

### Open Design Questions

1. **Pool exclusivity** — records are not exclusive. Multiple tenants can claim the same prospect. Rather than blocking, the platform surfaces a **competition signal**: how many other tenants are currently approaching this contact. This becomes a data point the tenant can use — a high-competition prospect is lower-effort to reach but noisier; a low-competition prospect is a quieter channel. Exact UX representation is TBD (a small badge on the snapshot preview? a column in the record list?) but the principle is transparency over restriction. The `tenant_pool_claims` table already supports counting claimants per `lead_pool_id`, so this is a query, not a schema change.

2. **Prompt quality signal** — if the tenant's prompt returns <20 matches, should the platform offer to broaden it? Or show the result honestly? Proactive suggestion helps but could feel presumptuous.

3. **Pool refresh timing** — the global pool grows as cron runs. Should top-ups be automatic (records flow in as new ones match) or tenant-triggered (tenant reviews and approves each top-up batch)? Auto is lower friction; manual is more controlled.

4. **Score floor** — the preview applies an ICP score threshold (≥60 in the example). Should the tenant be able to lower this threshold to get more volume at lower quality? This creates a settings parameter, which pushes against the "few toggles" principle. Proposed: platform sets a sensible floor, tenant cannot lower it in V1.

---

## 4. The Custom Stream Problem — Design Challenge

Custom stream (tenant uploads CSV or connects API feed) is architecturally non-trivial. This is the right framing before designing any UI for it.

### The Challenges

**Data quality:**  
Tenant-provided data arrives in arbitrary shapes — inconsistent field names, mixed encodings, missing required fields, duplicates across batches, stale records from 3-year-old exports. There is no guaranteed schema.

**Standardization:**  
Our enrichment pipeline expects: `domain`, `company_name`, `source`, `score`. Every inbound row must be normalized to this contract before entering the prospect lifecycle. That requires field mapping, type coercion, domain normalization (strip www, trailing slash, protocol), and dedup by normalized domain key.

**Processing speed:**  
A 10,000-row CSV cannot be processed synchronously in a Cloudflare Worker. It needs: upload → queue → async batch processor → progress report → activation gate.

**Storage:**  
Raw uploads must be stored separately from processed leads. We need: raw blob → staging table → normalized leads → scored leads. Merging directly into `lead_sources` without staging risks data corruption of the main pipeline.

**Dedup across streams:**  
If a tenant uploads a domain that is already in the default discovery pool, we need merge semantics, not duplicates. This requires domain-keyed upsert with source attribution preserved.

**Quality gate:**  
Before any custom prospect goes into the send queue, it must pass the same ICP scoring pipeline as organically discovered leads. We cannot skip enrichment for uploaded records — that collapses the quality signal.

### The Smart Design Path (for V2/V3 planning)

Rather than building a naive file uploader, the right architecture is:

1. **Field mapping wizard** — schema inference from first 5 rows, drag-to-map UI, validation preview before commit
2. **Async ingestion queue** — upload triggers a Worker queue job, tenant gets a job ID and progress webhook
3. **Staging layer** — raw → normalized → scored, with a quality report before any record enters the live pipeline
4. **Activation gate** — tenant reviews quality score distribution before activating custom stream, not after
5. **Blend mode** — tenant can run default + custom simultaneously with source attribution on each prospect

This is a significant capability build. It should not be designed as a settings toggle. It deserves its own onboarding flow when it lands in V2.

---

## 5. V3 — Autonomous, Adaptive, Self-Learning

V3 is the aspirational state. The platform operates as an outbound intelligence layer, not a tool the tenant configures.

### The V3 Experience Shift

In V1, the tenant manages outbound.  
In V3, the platform manages outbound and surfaces decisions the tenant needs to ratify.

The mental model flips: instead of "here are your settings", the interface becomes "here's what we're doing — do you want to change anything?"

### V3 Surface: The Outbound Intelligence Panel

A dedicated `/my/outbound` route (not embedded in settings) with four sections:

**4.1 — ICP Signal Board**

The platform shows tenant what their best-fit prospects look like, derived from engagement data — not a form to fill in. Clusters of converted vs. bounced prospects, visualised as a non-technical heatmap. The tenant's job is to confirm or exclude a cluster, not to define ICP from scratch.

```
┌───────────────────────────────────────────────────────────────┐
│  Your Best-Fit Prospects                                      │
│                                                               │
│  High-signal clusters this month:                             │
│  ● SaaS / <50 employees / SEO-active           [✓ Include]   │
│  ● Agency / Content-heavy / No GSC connected   [✗ Exclude]   │
│  ● E-commerce / Blog-heavy / Shopify            [✓ Include]   │
│                                                               │
│  Platform recommendation: expand SaaS cluster [Apply]        │
└───────────────────────────────────────────────────────────────┘
```

**4.2 — Source Blend Manager**

Not a toggle list — a quality attribution view. Each source shows: volume contributed, qualification rate, engagement rate, cost signal. The tenant can weight sources by outcome, not by preference. Platform recommends adjustments with explanation.

```
Source          Qualified%   Engaged%   Rec.
ProductHunt      34%          12%       ↑ Increase allocation
HN               18%           6%       → Hold
Apollo           51%          21%       ↑ Increase allocation
Custom (your)    12%           3%       ↓ Review quality
```

**4.3 — Custom Stream Hub**

Full field mapping wizard, batch job status, quality reports, dedup resolution UI, blend activation. This is where the V2 custom stream infrastructure surfaces as a first-class feature, not a buried upload form.

**4.4 — Engagement Intelligence**

Reply-intent signal scoring on engaged prospects. The platform surfaces: "3 prospects showed high-intent signals this week" with suggested next actions per prospect — not a generic drip sequence manager.

**4.5 — Personalization Confidence**

Per-send AI personalization angles with confidence scores. Tenant can review why the platform chose a specific angle for a prospect and override. This surfaces explainability, which builds trust in the automation.

### V3 Outreach Policy

Still minimal controls, but richer:
- `[ Autonomous ]` — platform sends on schedule, tenant reviews reports
- `[ Supervised ]` — platform queues, tenant approves batches
- `[ Paused ]` — no sends, pipeline accumulates

Three states, still one primary action per view.

---

## 6. Migration Path: V1 → V2 → V3

```
V1 (now)
├── Default sources toggle
├── Activate / Pause buttons
├── Read-only funnel counters
└── Embedded in /my/settings

V2 (next quarter)
├── Global pool tap mode (prompt filter + cadence selector + snapshot preview)
├── Selective source picker (curated list)
├── Custom stream wizard (field mapping + staging + quality gate)
├── /my/outbound as dedicated route
├── Per-batch review queue (supervised mode)
└── Basic ICP profile derived from converted leads

V3 (6-12 months)
├── ICP cluster UI with confirmation/exclusion
├── Source quality attribution + blend manager
├── Engagement heatmap + reply-intent signals
├── Personalization confidence scoring
├── Autonomous / Supervised / Paused policy states
└── Full custom stream hub with dedup, merge, quality reports
```

The critical discipline: **do not build V2 controls inside V1's UI**. Each version has its own surface contract. V1's simplicity is its value — adding a source picker to V1 would violate the progressive commitment principle before trust is established.

---

## 7. Open Brainstorm Items

These are unresolved design questions for further discussion:

1. **Custom stream ingestion queue** — Cloudflare Queue vs. D1 batch insert vs. R2 blob + async Worker. What's the right primitive for multi-thousand-row async processing at the edge?

2. **Dedup merge semantics** — when a custom stream domain matches a default-discovery domain, which record wins? Source attribution needs to be preserved for quality reporting. Proposed: upsert by normalized domain key, append source tag array.

3. **Quality gate activation UX** — should the tenant see a quality score distribution before activating a custom batch? Or a simpler "X of Y records will enter the pipeline" summary? The former is more transparent but adds a step. The latter reduces friction but hides signal.

4. **Supervised mode granularity** — does supervised approval happen at batch level (approve 50 sends at once) or prospect level (approve each one)? Batch level is lower friction but less control. Prospect level is more transparent but creates a review burden.

5. **ICP cluster display** — should clusters be platform-named (e.g., "SaaS Founder") or shown as raw attribute buckets (e.g., "Tech stack: React, team size: 10-50")? Named clusters are more legible but require a classification model. Attribute buckets are honest but cognitively heavier.

6. **Outreach pause granularity** — V1 has "pause all". Should V2 support "pause this source only" or "pause this prospect segment"? This directly affects the button count rule — expanding pause granularity risks creating a settings wall.

---

## 8. Implementation Dependencies (V1 Readiness Check)

Before V1 can ship, these must exist:

| Dependency | Status |
|---|---|
| `lead_sources.site_id` scoping | ✅ Migration 0019 shipped |
| Prospect funnel counters by site_id | ⬜ Needs query in outbound-tracking.mjs |
| `/my/outbound/summary` endpoint | ⬜ Not yet in user-cockpit-handler.mjs |
| `/my/outbound/activate` + `/pause` endpoints | ⬜ Needs new route + D1 write |
| `discovery_mode` column on tenant outbound config | ⬜ Needs migration |
| Outbound card component in /my SSR | ⬜ Needs render layer addition |
| Email send step (marketing worker) | ⬜ Deliberate gap — event bus handoff exists |

**Additional dependencies for Global Pool Tap (V2):**

| Dependency | Status |
|---|---|
| `global_lead_pool` table | ⬜ New table, needs migration |
| `tenant_pool_claims` table | ⬜ New table, needs migration |
| `pool_filter_prompt`, `pool_daily_cadence`, `pool_last_cursor` on tenant config | ⬜ Needs migration |
| Global pool population cron (cross-tenant discovery run) | ⬜ New cron job or fork of existing |
| Prompt-to-filter logic (keyword match, V1) | ⬜ Needs implementation |
| Pool-tap cron (claim N records per tenant per day) | ⬜ Needs implementation |
| Snapshot preview endpoint (`/my/outbound/pool-preview`) | ⬜ Not yet in user-cockpit-handler.mjs |

V1 UI is 2-3 days of render + API work once the funnel query and policy columns exist. The global pool tap is a larger V2 build — the main prerequisite is deciding on pool exclusivity semantics (see Open Brainstorm Item #1 above) before writing the claim table schema.
