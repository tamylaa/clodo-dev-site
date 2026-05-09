# Engineering Insights: Building a SaaS Platform That Outgrew Its Stage

> *A candid technical audit of building production-grade infrastructure before Product-Market Fit — what we got right, what bit us, and what the AI coding revolution doesn't tell you about building real systems.*

---

## Table of Contents

1. [Blog Post 1: When Your Pre-Seed Code Has Series B Infrastructure](#blog-1-when-your-pre-seed-code-has-series-b-infrastructure)
2. [Blog Post 2: The Vibe Coding Paradox — Why AI-Assisted Development Creates a New Class of Technical Debt](#blog-2-the-vibe-coding-paradox)
3. [Blog Post 3: Known Debt Is Not Disarray — A Framework for Managing Technical Debt at Speed](#blog-3-known-debt-is-not-disarray)
4. [Blog Post 4: The KV Namespace Aliasing Incident — When "Semantic Clarity" Becomes a Blast Radius](#blog-4-the-kv-namespace-aliasing-incident)
5. [Blog Post 5: 73 Silent Catches and 228 TODOs — What Your Codebase's Vital Signs Tell You](#blog-5-73-silent-catches-and-228-todos)
6. [Blog Post 6: Technical Decisions by Growth Stage — A Practitioner's Field Guide](#blog-6-technical-decisions-by-growth-stage)

---

## Audit Snapshot (March 2026)

| Metric | Value |
|--------|-------|
| **Architecture** | 3 Cloudflare Workers (analytics, shopify-app, marketing) |
| **Total Source Code** | 98,867 lines across ~300 files |
| **Total Test Code** | 64,488 lines, 5,485 tests, 255 test files |
| **Test-to-Source Ratio** | 0.65:1 |
| **Coverage (analytics)** | 69% statements / 59% branches / 74% functions |
| **Coverage (marketing)** | 83% statements / 80% branches / 84% functions |
| **Documentation** | 28 markdown files, 8,508 lines |
| **TODO/FIXME Markers** | 228 |
| **Silent Error Catches** | 73 |
| **Hardcoded Secrets** | 0 |
| **CI/CD Workflows** | 3 (deploy, test, e2e) |

---

<a id="blog-1-when-your-pre-seed-code-has-series-b-infrastructure"></a>
## Blog Post 1: When Your Pre-Seed Code Has Series B Infrastructure

### The Conventional Wisdom Is Wrong

Every startup advisor will tell you the same thing: *"Don't over-engineer. Ship the MVP. You can fix it later."*

This advice isn't wrong. It's incomplete.

The conventional startup technical maturity curve looks like this:

```
Investment Stage    → Expected Technical Maturity
─────────────────────────────────────────────────
Pre-Seed / MVP      → Login, single DB, manual deploys, console.log debugging
Seed / PMF Hunt     → First test suite, CI pipeline, basic error tracking
Series A / Growth   → Feature flags, rate limiting, lifecycle emails, 70%+ coverage
Series B / Scale    → SLI/SLO framework, circuit breakers, event bus, PQL scoring
Series C+ / Enterprise → Multi-region, SOC2, data mesh, canary deploys
```

<!-- DIAGRAM: Timeline showing when SaaS companies typically build infrastructure at each stage -->
<!-- See: docs/diagrams/saas-technical-maturity-timeline.png -->

Most Series B companies — companies that have raised $15-40M and have 50-200 employees — are *still building* their first SLI/SLO framework in 2026. They're still debating whether to add circuit breakers. They're just starting to think about product-led growth scoring.

Our codebase at AXEO has these features. We're pre-revenue.

This creates a fascinating paradox: **we have infrastructure that companies with 10x our resources haven't built, running alongside patterns that companies at our stage should have already fixed.**

### What We Built Before Most Companies Do

Here is what a technical audit found that typically doesn't appear until Series B or later:

**SLI/SLO Framework (Typically Series B)**

Full in-memory SLI collector with per-isolate circular buffer tracking p50/p95/p99 latency, error rate, cache hit ratio, and per-service metrics. Four defined SLOs with hourly KV-persisted snapshots. Most startups at our stage use "we'll check the dashboard if something feels slow."

```javascript
// Our system tracks 4 SLOs automatically:
// 1. p95 latency < 800ms
// 2. Error rate < 1%
// 3. Availability > 99.5%
// 4. Cache hit rate > 60%
// Hourly snapshots persisted to KV for trend analysis
```

**Circuit Breakers (Typically Series B)**

Full state machine (CLOSED → OPEN → HALF_OPEN) with configurable thresholds, custom `isFailure` predicates, fallback support, metric tracking, and a global registry. This pattern prevents cascade failures when downstream services degrade — most startups learn they need it after their first outage.

**Platform Event Bus with DLQ (Typically Series B+)**

27 canonical event types organized by PLG funnel stage, KV persistence with 90-day TTL, retry with exponential backoff, dead-letter queue for failed forwards, and admin DLQ replay endpoints. This is the kind of async messaging infrastructure that companies build when they have a platform team.

**PQL (Product-Qualified Lead) Scoring (Typically Post-PMF)**

Every user action gets a weighted score: signup=10, first_analysis=20, CTA_clicked=25, converted=100, churned=-50. Users are classified as cold (<20), warm (20+), hot (50+), or PQL (80+). Cross-system identity resolution links shop domains to emails. Most SaaS companies build PLG scoring *after* proving product-market fit — building it before PMF is a bet that the product model will be self-serve.

**PLG Viral Share Loop (Typically Series A+)**

A 9-file sharing module with 5 scopes, 3 roles, 4 expiry windows, tier-gated limits, and a 6-stage funnel (created → viewed → engaged → CTA_clicked → converted → revoked). This isn't "add a share button" — this is a growth engine with full attribution tracking.

### Why This Happened

We didn't build Series B infrastructure because we were confused about our stage. We built it because **AI-assisted development changed the cost curve**.

When building a circuit breaker takes 45 minutes instead of 3 days, the ROI calculation changes. When an AI can generate a complete SLI/SLO framework with proper p99 tracking in a single session, the question shifts from "can we afford this?" to "can we afford not to?"

This is the new reality of AI-augmented engineering: **the cost of building infrastructure has collapsed, but the cost of operating it hasn't changed.** Writing a circuit breaker is now cheap. Knowing *when* it should trip, understanding the blast radius of its failure mode, and monitoring whether it's working correctly — that still requires engineering judgment.

### The Structural Mismatch

<!-- DIAGRAM: Quadrant chart showing SaaS features positioned against investment stage vs technical maturity -->
<!-- See: docs/diagrams/maturity-vs-stage-quadrant.png -->

The audit revealed a fascinating split:

| Category | Grade | Stage Equivalent |
|----------|-------|-----------------|
| Platform Architecture | A- | Series B |
| Product Engineering (PLG) | A- | Series A+ |
| Software Engineering | B+ | Late Seed |
| Data Engineering | B | Seed |
| Infrastructure / Ops | B- | Early Seed |

Read that carefully. Our *architecture* is building for scale. Our *operations* are still deploying with `npx wrangler deploy` and hoping nothing breaks. Our *product features* anticipate a PLG flywheel. Our *testing discipline* leaves 41% of branch paths unverified.

**This is not hypocrisy. This is a phase transition in progress.** The architecture decisions were made correctly — they anticipated where the product needs to go. The operational discipline hasn't caught up because the team velocity has been directed at features, not DevOps.

### The Lesson

If you're building with AI in 2026, you will almost certainly create this same asymmetry. The AI makes it trivially easy to build sophisticated infrastructure patterns. It does *not* make it easy to:

- Create staging environments and promotion workflows
- Set up canary deployments with automatic rollback
- Reach 80% branch coverage across 98,000 lines
- Audit 228 TODO markers and decide which ones matter
- Separate KV namespaces that were aliased for convenience

**Building the infrastructure is the easy part. Operating it is the hard part.** The AI can write a circuit breaker in 20 minutes. It cannot tell you that your circuit breaker's metrics reset on every isolate eviction and therefore your p99 data is lies.

---

<a id="blog-2-the-vibe-coding-paradox"></a>
## Blog Post 2: The Vibe Coding Paradox — Why AI-Assisted Development Creates a New Class of Technical Debt

### The Rise of Vibe Coding

In 2025-2026, "vibe coding" became the dominant paradigm for AI-assisted development. The term, popularized by Andrej Karpathy, describes the practice of describing what you want to an AI and letting it generate the code — surrendering to the "vibes" rather than manually writing every line.

The results are remarkable. Entire SaaS products built in weekends. Complex features shipped in hours instead of weeks. Solo developers producing output that previously required teams of five.

But every paradigm has its shadow. And vibe coding's shadow is a new class of technical debt that doesn't announce itself.

### What Vibe Coding Gets Right

Let's be fair to the paradigm. In our 98,867-line codebase, AI-assisted development produced:

- **Consistent patterns**: 88 exported functions follow the same dependency injection pattern (env as first parameter), making the entire codebase testable
- **Comprehensive coverage**: 9 lifecycle email templates, all responsive, all with HTML and plain text versions, all white-label ready
- **Zero hardcoded secrets**: Every credential flows through `wrangler secret put` — no AI-generated code leaked a token
- **Sophisticated architecture**: Circuit breakers, SLI/SLO frameworks, event bus with DLQ — patterns that are correct in both structure and implementation

The AI doesn't write *bad* code. It writes code that works. The problem is in what it optimizes for.

### The Patterns Vibe Coding Overlooks

<!-- DIAGRAM: The Vibe Coding Gap - showing what AI speed produces vs what engineering discipline requires -->
<!-- See: docs/diagrams/vibe-coding-gap.png -->

Our audit revealed a telling signature — a fingerprint of AI-assisted development that I believe generalizes beyond our codebase:

**Pattern 1: The Silent Catch Epidemic (73 instances)**

When an AI generates error handling, it optimizes for "the code doesn't crash." This produces a specific pattern:

```javascript
// What vibe coding produces:
await env.KV_ANALYTICS.put(key, data).catch(() => {});

// What engineering discipline requires:
try {
  await env.KV_ANALYTICS.put(key, data);
} catch (err) {
  console.error(`[Module] KV write failed for ${key}:`, err.message);
  // Decide: is this critical? Should we retry? Alert?
}
```

We found 73 instances of `.catch(() => {})` in production code. 50 of them were in the workers layer — the most critical part of the system. Each one is a debugging blind spot. When something fails silently, you don't get an error. You get a mystery: "why is the data inconsistent?" with no trail to follow.

The insidious thing is that *each individual catch is defensible*. "This is a non-critical metrics update." "This is a fire-and-forget event." "We don't want logging to break the response." But 73 of them? That's not defensive coding. That's a system training itself to hide its failures.

**Pattern 2: The TODO Accumulation Trap (228 markers)**

AI-generated code loves TODOs. They're the AI's way of saying "I know this isn't complete, but it works for now." Our codebase has 228 of them:

```
Workers Layer (API/routing)  ████████████████████ 85
Visualization (cockpit UI)   ██████████           42
AI/Analysis Engine           ███████              28
Billing/Subscriptions        █████                22
Data Extractors              ████                 18
Platform (events/identity)   ███                  15
Shopify App                  ███                  12
Other (oauth/i18n/utils)     █                     6
```

<!-- DIAGRAM: Pie chart showing TODO/FIXME distribution across modules -->
<!-- See: docs/diagrams/todo-distribution.png -->

228 TODOs is not alarming on its own — it shows awareness of gaps. But the distribution tells a story. 85 are in the workers layer — the code that handles every request. 42 are in visualization — the code users see. These aren't "nice-to-have" deferred items. They're the core product surface.

When you vibe-code at speed, TODOs accumulate faster than you resolve them. Each new feature adds 3-5 new TODOs while resolving zero from the existing list. Over time, this creates a *TODO inflation* where the markers lose their signal value — developers stop reading them because there are too many to be actionable.

**Pattern 3: The Coverage Illusion**

Our analytics worker shows 70% line coverage and 59% branch coverage. The marketing worker shows 83% and 80% respectively. The delta tells you something: the marketing worker was built later, with more discipline, after we learned what "good" looks like.

59% branch coverage means 41% of your conditional logic is running in production without having been tested. AI-generated code often achieves high *line* coverage because it tests the happy path thoroughly. But it systematically under-tests:

- Error paths (what happens when the API returns 500?)
- Edge cases (what if the input is empty? null? a million items?)
- Race conditions (what if two requests hit the same resource simultaneously?)
- State transitions (what if the user is in a half-migrated state?)

**Pattern 4: The Copy-Paste Contract Divergence**

Our most instructive finding: the analytics worker and Shopify worker define the same subscription plan names ("starter", "growth", "pro") with different prices ($6/$16/$30 vs $9/$24/$49), different feature sets, different trial durations (14 vs 9 days), and different data schemas.

This happens because AI helps you build each system quickly without forcing you to think about their composition. When you ask an AI to "implement a billing system for the Shopify app," it doesn't check whether an existing billing system exists in a sibling codebase. It generates a new one, often inconsistent with the original.

**Pattern 5: The Infrastructure-Operations Gap**

The most subtle pattern: AI helps you build *systems* but not *processes*. We have circuit breakers but no runbook for when they trip. We have SLI/SLO monitoring but no staging environment to validate changes before they hit prod. We have a dead-letter queue but no alerting when it fills up.

This gap exists because you can describe a circuit breaker to an AI. You cannot describe the operational maturity to run one.

### Why This Matters in 2026

The AI coding tools in 2026 — Claude, GPT-5, Gemini 2.0, Devin, Cursor — are extraordinarily capable. They can build a complete SaaS backend in a day. They routinely produce code that passes reviews, compiles correctly, and handles most edge cases.

But they optimize for a specific metric: **does the code work?** They do not optimize for: **can the team operate this code at scale?**

The distinction matters because failure modes in production are rarely "the code doesn't work." They're:

- "The code works but silently drops 2% of events under load"
- "The code works but stores 11 different data types in a single namespace"
- "The code works but 41% of its branch paths have never been exercised"
- "The code works but there's no way to roll back if it breaks in production"

These are the problems that distinguish a *working prototype* from a *production system*. And they are precisely the problems that vibe coding doesn't surface.

### The Antidote

The solution isn't to stop using AI. It's to apply AI with engineering discipline:

1. **Audit AI-generated catch blocks.** Every `.catch(() => {})` should justify its silence. If you can't explain *why* the error can be safely ignored, it shouldn't be.

2. **Track TODO velocity.** If you're adding TODOs faster than resolving them, your codebase is accumulating debt faster than shipping value. Aim for a ratio below 1.0 (resolve more than you create each sprint).

3. **Branch coverage as a gate.** Line coverage lies. Branch coverage is the honest metric. Gate CI on 75% branch coverage minimum.

4. **Shared contracts before shared infrastructure.** When the AI builds a second system, start with the types and contracts — not the implementation. `@axeo/billing-contracts` prevents two incompatible billing systems.

5. **Operations audit every 10 features.** After every 10 features landed, pause and ask: "Can we deploy these safely? Can we roll them back? Can we debug them in production?"

---

<a id="blog-3-known-debt-is-not-disarray"></a>
## Blog Post 3: Known Debt Is Not Disarray — A Framework for Managing Technical Debt at Speed

### Redefining Technical Debt

When we audited our 98,867-line codebase and found 228 TODOs, 73 silent catches, 59% branch coverage, and KV namespaces sharing a single physical bucket, the initial reaction was alarm.

But here's the insight that changed our perspective: **known debt is not disarray.** A system in disarray doesn't know it has problems. Our system *catalogs* its problems.

Every one of those 228 TODO markers is somebody saying "I know this isn't right." Every one of those 73 silent catches was a conscious (if perhaps lazy) decision. The KV aliasing has a comment that says "intentional alias for semantic clarity." The CI has `continue-on-error: true` on type-checking — someone made that choice.

The question isn't "does this system have technical debt?" Every system has technical debt. The question is: **does this system know what its debt is, and is it structured to pay it down?**

### The Technical Debt Taxonomy

Not all technical debt is equal. Here's a framework we developed during the audit:

```
Type 1: STRUCTURAL DEBT — Architectural decisions that constrain future growth
  Example: KV namespace aliasing (single namespace for 11 data types)
  Risk: Blast radius on failure = everything
  Fix: Requires infrastructure migration (not just code changes)
  Timeline: Fix before scaling past 100 concurrent users

Type 2: OPERATIONAL DEBT — Missing processes and automation
  Example: No staging environment, manual Shopify deploys, no rollback
  Risk: Every deploy is a prayer
  Fix: Requires DevOps investment (CI/CD, environments, runbooks)
  Timeline: Fix before the first production incident

Type 3: QUALITY DEBT — Testing and validation gaps
  Example: 59% branch coverage, 73 silent catches
  Risk: Unknown unknowns — bugs in paths never tested
  Fix: Incremental — add tests per sprint, audit catch blocks
  Timeline: Improve continuously, gate at 75% for new code

Type 4: CONSISTENCY DEBT — Divergent patterns across subsystems
  Example: Dual pricing models, different API envelopes, mixed extensions
  Risk: Integration bugs, confusing UX, maintenance overhead
  Fix: Extract shared contracts, standardize incrementally
  Timeline: Before any public API or third-party integration

Type 5: DOCUMENTATION DEBT — 228 TODOs, unknown operational procedures
  Example: TODO markers, missing runbooks, undocumented secrets
  Risk: Knowledge loss, onboarding friction, incident response delays
  Fix: Triage TODOs quarterly, write runbooks after incidents
  Timeline: Ongoing hygiene
```

### The Debt-Aware System

What makes our codebase *not* disarray despite its debt? Several structural markers:

**1. Defensive Boundaries**

The system validates data at every boundary — Zod schemas on API inputs, `getKVValidated()` on storage reads, auto-recovery on corruption. This means bugs in one module are less likely to cascade. The system doesn't *trust* its own data — it verifies.

**2. Operational Visibility**

The SLI/SLO framework means we *know* when p95 latency exceeds 800ms, when error rate exceeds 1%, when cache hit drops below 60%. We can't roll back automatically, but we can detect problems in near-real-time. Visibility is the prerequisite for operational maturity.

**3. Structured Error Recovery**

The event bus DLQ means failed marketing forwards don't disappear — they land in a dead-letter queue with 7-day TTL. The admin replay endpoint means we can recover. The circuit breakers mean a downstream outage doesn't cascade into an upstream outage. These are the escape hatches that prevent a bad day from becoming a catastrophic day.

**4. Self-Documenting Architecture**

28 markdown files totaling 8,508 lines. A product roadmap that explicitly declares what's built, what's not, and what's deferred. Architecture documents that describe the actual system, not the system we wish we had. This self-awareness is more valuable than the code itself.

### The Debt Paydown Strategy

Here's the framework we're using to prioritize debt paydown:

```
Severity   × Blast Radius × Fix Difficulty = Priority Score
──────────────────────────────────────────────────────────
         ┌─────────────────────────────────────────────┐
         │ KV Namespace Separation                     │
CRITICAL │ Blast: Everything  Fix: Medium  → SCORE: 9  │
         │ Action: Create separate namespaces NOW      │
         └─────────────────────────────────────────────┘

         ┌─────────────────────────────────────────────┐
         │ Event Bus Race Condition                    │
HIGH     │ Blast: Event loss  Fix: Low     → SCORE: 7  │
         │ Action: Move to append-only KV keys         │
         └─────────────────────────────────────────────┘

         ┌─────────────────────────────────────────────┐
         │ Silent Catch Audit                          │
HIGH     │ Blast: Debugging blind spots  Fix: Low      │
         │ Action: Replace with logged catches → 6     │
         └─────────────────────────────────────────────┘

         ┌─────────────────────────────────────────────┐
         │ CI Type-Check Enforcement                   │
MEDIUM   │ Blast: Type errors in prod  Fix: Trivial    │
         │ Action: Remove continue-on-error → 5        │
         └─────────────────────────────────────────────┘

         ┌─────────────────────────────────────────────┐
         │ Shopify CI/CD Pipeline                      │
MEDIUM   │ Blast: Manual deploy risk  Fix: Low         │
         │ Action: Add GitHub workflow → 5             │
         └─────────────────────────────────────────────┘
```

### The Wisdom of Deliberate Debt

Not all debt should be paid down immediately. Some is *financing the right thing*:

- **228 TODOs**: Healthy if the team reviews and triages them quarterly. Unhealthy if they're never read again.
- **73 silent catches**: Some are correctly silent (metrics telemetry in the hot path). Some need investigation. The audit tells you which.
- **No staging environment**: Acceptable during PMF exploration when deployment velocity matters more than safety. Unacceptable once you have paying customers.
- **Manual Shopify deploys**: Fine when one person does all deploys. Dangerous when the team grows.

**The mark of engineering maturity is not the absence of debt. It's the presence of a plan to manage it.**

---

<a id="blog-4-the-kv-namespace-aliasing-incident"></a>
## Blog Post 4: The KV Namespace Aliasing Incident — When "Semantic Clarity" Becomes a Blast Radius

### The Setup

Cloudflare Workers KV is a global, low-latency, eventually-consistent key-value store. When you bind KV namespaces in your `wrangler.toml`, you create named references:

```toml
[[kv_namespaces]]
binding = "KV_ANALYTICS"
id = "584cbdd8c1e247f7bef07a7e4f6545bc"

[[kv_namespaces]]
binding = "KV_CACHE"
id = "584cbdd8c1e247f7bef07a7e4f6545bc"  # Same ID!

[[kv_namespaces]]
binding = "KV_SESSIONS"
id = "584cbdd8c1e247f7bef07a7e4f6545bc"  # Same ID!
```

Notice the IDs. They're identical. Three bindings, one physical namespace.

The comment said: *"intentional alias for semantic clarity."*

The audit said: *"This is the single highest-risk infrastructure decision in the codebase."*

### What Lives in That Single Namespace

<!-- DIAGRAM: Before/after KV namespace separation showing all data types in single vs separated namespaces -->
<!-- See: docs/diagrams/kv-namespace-before-after.png -->

When we mapped every key pattern in the namespace, we found **11 distinct data categories** sharing a single bucket:

| Prefix | Purpose | Write Frequency | TTL |
|--------|---------|----------------|-----|
| `ratelimit:` | IP rate limiting counters | Every request | 60s |
| `oauth-state:` | OAuth CSRF protection | Per auth flow | 600s |
| `shop-session:` | Shopify session tokens | Per auth flow | 30 days |
| `platform:events:` | Event bus journal | Per event | 90 days |
| `identity:` | Cross-system identity maps | Per event | 180 days |
| `lead:` | PLG lead profiles | Per PQL update | 180 days |
| `dlq:` | Dead-letter queue entries | Per failure | 7 days |
| `cache:` | API response cache | Per request | 1 hour |
| `client-error:` | Client-side error log | Per error | 7 days |
| `schedule:` | Cron schedule overrides | Per config change | None |
| `feature-flag:` | Feature flag state | Per admin update | 300s |

### Why It Worked (Until It Wouldn't)

The prefix convention is a perfectly valid pattern. Keys like `ratelimit:203.0.113.1:/api/sites` and `identity:shop:test.myshopify.com` will never collide. The system worked correctly for months.

But there are three scenarios where aliasing becomes dangerous:

**Scenario 1: The Accidental `list()` Without Prefix**

KV's `list()` API accepts an optional `prefix` parameter. If any code calls `list()` without a prefix — perhaps during debugging, or in a new admin feature — it enumerates *all* key types. Rate limit counters, session tokens, lead profiles, and DLQ entries appear in the same result set. This isn't just confusing; it's a data leak across concern boundaries.

**Scenario 2: The Hot Partition**

Cloudflare KV is eventually consistent with edge caching. Under load, rate limit counters (updated every request) and session tokens (read every request) create a *hot partition* on the same namespace. If the namespace hits rate limits or experiences degraded writes, *all* data types are affected — not just rate limits. The blast radius of a performance issue in rate limiting is: everything.

**Scenario 3: The Migration Problem**

When you need to migrate one data type — say, move sessions to a dedicated namespace for compliance — you can't do it without also understanding every other key pattern in the shared namespace. You can't safely delete "old" keys without confirming they don't belong to another concern.

### The Fix: Namespace Per Concern

The fix is straightforward but requires careful migration:

1. **Create two new KV namespaces** via `wrangler kv:namespace create`:
   - `visibility-sessions` — for OAuth state, session tokens
   - `visibility-cache` — for rate limiting, response cache, client errors

2. **Update `wrangler.toml`** to point each binding to its own namespace

3. **The existing namespace continues as `KV_ANALYTICS`** for event bus, identity, leads, DLQ, schedules, feature flags

4. **No data migration needed** because all data has TTLs — old keys expire naturally

This gives us:
- **KV_ANALYTICS**: Platform data (events, identity, leads, flags) — long TTLs, low frequency
- **KV_CACHE**: Ephemeral data (rate limits, response cache, errors) — short TTLs, high frequency
- **KV_SESSIONS**: Auth data (sessions, OAuth state) — medium TTLs, security-sensitive

The blast radius of a rate limiting issue is now limited to the cache namespace. Session data can be separately monitored for compliance. Platform event data is isolated from high-frequency cache churn.

### The Larger Lesson

The comment "intentional alias for semantic clarity" reveals a common engineering mistake: **optimizing for developer convenience at the cost of operational isolation.**

Three bindings to one namespace makes the code *read* cleaner — `env.KV_SESSIONS.get()` is more descriptive than `env.KV_ANALYTICS.get('session:...')`. But it makes the *operations* more dangerous because a single point of failure affects three logical domains.

In infrastructure, convenience and isolation are often in tension. The right default is: **isolated by default, aliased only when explicitly safe.** If you're aliasing, you should be able to answer: "what happens if this namespace has a 10-second write outage?" If the answer affects more than one domain, don't alias.

---

<a id="blog-5-73-silent-catches-and-228-todos"></a>
## Blog Post 5: 73 Silent Catches and 228 TODOs — What Your Codebase's Vital Signs Tell You

### Your Codebase Has Vital Signs

Just as a doctor checks pulse, blood pressure, and temperature, a codebase has measurable vital signs that indicate its health:

| Vital Sign | Our Reading | Healthy Range | Concern Threshold |
|------------|------------|---------------|-------------------|
| **Branch Coverage** | 59% (analytics) / 80% (marketing) | > 75% | < 60% |
| **Silent Catches** | 73 | < 10 | > 30 |
| **TODO/FIXME Markers** | 228 | < 50 | > 100 |
| **console.log in Prod** | 272 | < 20 | > 50 |
| **Test-to-Source Ratio** | 0.65:1 | > 0.5:1 | < 0.3:1 |
| **Hardcoded Secrets** | 0 | 0 | > 0 |
| **CI Pipeline Coverage** | 67% (2/3 workers) | 100% | < 80% |

Three of these are in the healthy range. Four are in the concern zone. None are critical on their own. Together, they tell a story.

### The Silent Catch Story

73 `.catch(() => {})` blocks are distributed like this:

```
Workers Layer       ██████████████████████████████████████████ 50
Platform (event bus) ████                                       6
API Routes          ███                                        5  
GDPR Handlers       ███                                        4
OAuth               ██                                         2
Other               █████                                      6
```

50 of 73 — nearly 70% — are in the workers layer. These are the HTTP handlers, the middleware, the routing layer. The code that processes *every single request*.

Each silent catch creates a specific debugging anti-pattern:

```
Normal error flow:
  Error occurs → Logged → Alert fires → Developer investigates → Fix deployed

Silent catch flow:
  Error occurs → Swallowed → User sees stale/missing data → Support ticket →
  Developer investigates with no error trail → Spends 4 hours reproducing →
  Adds temporary logging → Waits for recurrence → Finally finds the issue
```

The cost ratio is roughly 10:1 — a silent failure costs 10x more engineering time to diagnose than a logged failure.

**Not all catches should log.** Some are correctly silent:

```javascript
// CORRECTLY SILENT: Navigator API might not be available in all browsers
navigator.share({...}).catch(() => {});

// CORRECTLY SILENT: Metrics telemetry should never break the response
trackMetric(env, 'forwarded').catch(() => {});

// INCORRECTLY SILENT: KV write failure might mean data loss
await env.KV_ANALYTICS.put(key, data).catch(() => {});

// INCORRECTLY SILENT: D1 query failure hides real problems  
).bind(affiliate.id).run().catch(() => {});
```

The rule of thumb: **if the failure affects user-visible state, it must be logged.** If it's purely telemetry about the system itself, silent is acceptable.

### The TODO Story

228 TODOs is a number that needs context. In a 98,867-line codebase, that's roughly 1 TODO per 434 lines of code. Industry benchmarks suggest:

- < 1 per 1000 lines: Very clean
- 1 per 500-1000 lines: Normal
- 1 per 200-500 lines: Accumulating debt
- \> 1 per 200 lines: Debt crisis

We're at 1 per 434 lines — the lower end of "accumulating debt." The concern isn't the number itself but the *trend*. If we're adding 5 TODOs per feature and resolving 1 per sprint, we'll hit 400 in three months.

### The Branch Coverage Story

Branch coverage measures something line coverage doesn't: **how many decision paths have been tested?**

```javascript
function processAnalysis(data, env) {
  if (data.gscConnected) {        // Branch 1a: GSC connected
    const gscData = fetchGSC();    
    if (gscData.error) {           // Branch 2a: GSC error
      return fallback();           // ← Often untested
    }
    return analyze(gscData);       // Branch 2b: GSC success ← Usually tested
  } else {                         // Branch 1b: No GSC ← Sometimes tested
    return analyzeBasic(data);
  }
}
```

Line coverage says "did we execute line 4?" Branch coverage says "did we test *both* the `if(data.error)` and the `else`?" When branch coverage is 59%, it means 41% of those decision points only had one path tested — usually the happy path.

The dangerous part: the untested branches are almost always the *error* paths. The paths that execute when things go wrong. The paths that matter most in production.

### The Prescription

Based on these vital signs, here's the action plan:

**For Silent Catches (73 → target < 15):**
1. Categorize each catch: "fire-and-forget telemetry" vs "data-affecting operation"
2. Replace data-affecting catches with `console.error(...)` at minimum
3. For the remaining fire-and-forget catches, add a `/* intentionally silent: reason */` comment
4. Gate: `grep -c '.catch(() => {})' src/` in CI, fail above 15

**For TODOs (228 → target < 100):**
1. Triage: resolve trivial ones, convert important ones to issues, delete stale ones
2. Add `/* @debt P1/P2/P3 */` severity annotation to remaining ones
3. Sprint discipline: resolve 10+ TODOs per sprint, add < 5 new ones
4. Quarterly review: can any be auto-resolved? Are any now irrelevant?

**For Branch Coverage (59% → target 75%):**
1. Identify the 20 files with lowest branch coverage
2. Write tests for error paths in those files first
3. Gate new PRs: branch coverage of changed files must be ≥ 75%
4. Don't chase 100% — diminishing returns past 85%

**For console.log (272 → target < 20):**
1. Replace with structured logging using severity levels
2. Gate: no `console.log` in `src/` (use `console.error`, `console.warn`, or a logger)

---

<a id="blog-6-technical-decisions-by-growth-stage"></a>
## Blog Post 6: Technical Decisions by Growth Stage — A Practitioner's Field Guide

### The Meta-Lesson

After auditing a 98,867-line multi-worker SaaS codebase against every engineering discipline we know — platform, software, data, product, infrastructure, and interaction engineering — the single most important meta-lesson is:

**Technical decisions should be stage-appropriate, not stage-aspirational.**

Building an SLI/SLO framework before you have users is *technically correct* but *operationally premature* if you don't also have the staging environment, monitoring alerts, and incident response process to act on the data it produces.

Building a PQL scoring system before product-market fit is *architecturally forward-thinking* but *strategically risky* if the scoring weights are based on assumptions rather than observed user behavior.

The optimal strategy is to build things when their *operational prerequisites* are in place, not when they become technically possible.

### The Stage-by-Stage Technical Decision Framework

<!-- DIAGRAM: Timeline showing when SaaS companies typically build infrastructure -->
<!-- See: docs/diagrams/saas-infrastructure-timeline.png -->

Based on our experience and observed patterns across SaaS companies:

#### Pre-Seed / MVP (Build to learn)

**BUILD:**
- Authentication (OAuth, session management)
- Core product feature (the one thing that solves the user's problem)
- Basic deployment (manual is fine)
- Unit tests for business logic only

**DON'T BUILD YET:**
- Feature flags, A/B testing
- Lifecycle email campaigns
- SLI/SLO monitoring
- Circuit breakers
- Event bus architecture

**WHY:** You don't know if anyone wants the product yet. Every hour spent on infrastructure is an hour not spent on user discovery. The exception: if the infrastructure *is* the product (you're building a platform).

#### Seed / PMF Hunt (Build to validate)

**BUILD:**
- CI/CD pipeline (GitHub Actions, tests on every PR)
- Error tracking (Sentry, LogRocket)
- Basic lifecycle emails (welcome, trial expiring)
- 60%+ line coverage, 50%+ branch coverage
- Staging environment (even if it's just `wrangler dev`)

**DON'T BUILD YET:**
- PQL scoring
- Dead-letter queues
- Circuit breakers
- Multi-channel notifications (WhatsApp, Slack)
- Sharing/viral features

**WHY:** You're learning what users value. You need enough quality to not lose users to bugs, and enough visibility to understand failures. You don't need resilience patterns because your traffic is too low for cascade failures to matter.

#### Series A / Growth (Build to scale)

**BUILD:**
- Feature flags with % rollout
- Rate limiting per endpoint
- Lifecycle email system (full drip campaigns)
- 70%+ line coverage, 65%+ branch coverage
- Structured logging (replace console.log)
- Basic observability (latency tracking, error rate)
- Automated deployment with rollback

**SHOULD NOW BUILD:**
- Canary deployment (deploy to 5% of traffic first)
- On-call rotation with runbooks
- Performance budgets (p95 < Xms)

**DON'T BUILD YET:**
- Event bus with DLQ (unless your architecture requires async)
- PQL scoring (unless you've proven PLG works)
- Multi-region deployment
- SOC2 compliance automation

**WHY:** You have users. You need to protect them from bad deploys (canary), understand their behavior (feature flags), and communicate value (lifecycle emails). You don't need enterprise resilience yet because your blast radius is measured in hundreds, not millions.

#### Series B / Scale (Build to sustain)

**BUILD:**
- SLI/SLO framework with alerting
- Circuit breakers for all external dependencies
- Event bus with dead-letter queue
- Identity resolution across systems
- 80%+ branch coverage
- API versioning
- CSP headers, security hardening

**SHOULD NOW BUILD:**
- PQL scoring (you now have users to score)
- Cross-system data contracts
- Compliance automation (SOC2, GDPR data mapping)
- Incident response process (postmortem template, SLA tracking)

**WHY:** You have enough traffic that failures cascade, enough users that silent data loss matters, and enough systems that cross-system consistency requires explicit contracts. This is where operability becomes as important as functionality.

#### Series C+ / Enterprise (Build to endure)

**BUILD:**
- Multi-region / edge deployment
- Self-serve provisioning with resource isolation
- Data mesh / domain ownership
- Canary deploys with automatic rollback
- Chaos engineering (GameDay exercises)
- Compliance frameworks (SOC2, ISO, HIPAA if applicable)

### Where We Land

Our codebase has:

| Feature | Our Stage | Typical Stage Built |
|---------|-----------|-------------------|
| SLI/SLO Framework | Pre-revenue | Series B |
| Circuit Breakers | Pre-revenue | Series B |
| Event Bus + DLQ | Pre-revenue | Series B |
| PQL Scoring | Pre-revenue | Post-PMF |
| Feature Flags | Pre-revenue | Series A |
| PLG Share Loop | Pre-revenue | Series A |
| Lifecycle Emails (9) | Pre-revenue | Series A |
| Rate Limiting | Pre-revenue | Series A |
| Staging Environment | ❌ Missing | Seed |
| Automated Rollback | ❌ Missing | Series A |
| 80% Branch Coverage | ❌ Missing | Series B |
| Shopify CI/CD | ❌ Missing | Seed |

We built up — extensive infrastructure that anticipates scale. We missed down — basic operational hygiene that should have been there from day one.

### The AI Factor in Technical Decision Timing

In 2025-2026, AI-assisted development has fundamentally altered the cost/benefit calculation for "when to build what." Previously, an SLI/SLO framework was a 2-week project. With AI, it's a 2-hour session. This means the time cost of building Series B infrastructure at Pre-Seed has dropped from "prohibitively expensive" to "why not?"

But "why not" has an answer: **operational load.**

Every system you build is a system you must:
- Monitor (does it work?)
- Maintain (does it still work after the next deploy?)
- Debug (why did it stop working?)
- Evolve (can it handle the next 10x of load?)

Building an SLI/SLO framework takes 2 hours with AI. Understanding its output takes 2 weeks of operational experience. Configuring its alerts takes a month of baseline data. Acting on its warnings requires an on-call culture.

**The cost of building has collapsed. The cost of operating has not.**

This is the core insight of post-vibe-coding engineering: you can build anything, but you can only operate a few things at a time. Choose the ones that matter for your current stage, and acknowledge — deliberately — the debt you're deferring.

---

## Appendix: Technical Snapshots

### Architecture Diagram (3 Workers)

```
┌──────────────────────┐     service binding     ┌──────────────────────┐
│  visibility-analytics │━━━━━━━━━━━━━━━━━━━━━━━▶│ visibility-marketing │
│  (Hono + ES modules) │                         │ (TypeScript + itty)  │
│                       │  ┌─────────────────┐   │                      │
│  Endpoints:           │  │ Event Bus       │   │  Handles:            │
│  - /api/* (cockpit)   │  │ 27 event types  │──▶│  - Drip campaigns    │
│  - /my/* (user)       │  │ DLQ + retry     │   │  - PQL updates       │
│  - /platform/*        │  │ PQL scoring     │   │  - CRM upserts       │
│  - /admin/*           │  │ Identity res.   │   │  - Affiliates        │
│                       │  └─────────────────┘   │                      │
│  Stack:               │                        │  Stack:              │
│  - KV (analytics)     │                        │  - KV (marketing)    │
│  - D1 (transactions)  │                        │  - D1 (CRM + drip)   │
│  - R2 (time-series)   │                        │                      │
└───────────┬───────────┘                        └──────────────────────┘
            │
     service binding
            │
┌───────────▼───────────┐
│    shopify-seo-app    │
│   (Vanilla JS + KV)  │
│                       │
│  Endpoints:           │
│  - /auth/* (OAuth)    │
│  - /api/* (Shopify)   │
│  - /webhooks/*        │
│  - /billing/*         │
│                       │
│  Stack:               │
│  - KV (sessions)      │
│  - KV (shop data)     │
│  - R2 (shared bucket) │
└───────────────────────┘
```

### Key Metrics from Audit

```
Source Lines Distribution:
  visualization/      28,652 lines (31%)  ████████████████
  workers/             14,458 lines (16%)  ████████
  ai/                   5,029 lines ( 5%)  ███
  extractors/           4,779 lines ( 5%)  ███
  oauth/                2,896 lines ( 3%)  ██
  analysis/             2,656 lines ( 3%)  ██
  [24 other modules]   33,214 lines (37%)  ██████████████████
```

### Files Studied During Audit

The engineering audit examined 50+ files across 7 engineering dimensions:
- Platform: wrangler.toml (×2), event-bus.mjs, circuit-breaker.mjs, sli-slo.mjs, rate-limiter.mjs
- Software: vitest.config.mjs, 12 test files, .eslintrc.json, tsconfig.json
- Data: migrations/ (×3), R2 usage patterns, KV access patterns
- Product: pricing-engine.mjs, plans.mjs, wizard.mjs, feature-flags.mjs, share-*.mjs
- Infrastructure: deploy.yml, test.yml, e2e.yml, deploy.ps1
- Interaction: api-envelope.mjs, middleware.mjs, i18n.mjs, sanitize.mjs
- Integration: router.ts, shopify-lifecycle.ts, admin-browser-proxy.mjs

---

*Published: March 2026*
*Codebase: AXEO Visibility Engine (visibility-analytics + shopify-seo-app + visibility-marketing)*
*Total lines audited: 163,355 (source + tests + documentation)*
