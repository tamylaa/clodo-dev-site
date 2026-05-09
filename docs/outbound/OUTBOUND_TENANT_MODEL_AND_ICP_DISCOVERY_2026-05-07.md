# Outbound Tenant Model and ICP Discovery

> Status: Consolidated brainstorming memo
> Date: 2026-05-07
> Purpose: Merge verified architecture facts with product strategy direction for tenant-driven outbound evolution.

---

## 1. Executive Answer

Scenario 1 is currently a hybrid:

- Tenant-scoped for data persistence and manual operator actions
- Tenant-agnostic for discovery source selection, scoring rules, target profile filters, and rotation behavior

This means the platform isolates discovered records per deployment tenant, but does not yet let each tenant configure how discovery and qualification logic behaves.

---

## 2. Verified Current-State Breakdown

Note: This memo started as brainstorming and contained a few conservative assumptions. The addendum in Section 2.4 records verified corrections from implementation review.

### 2.1 Tenant-scoped (yes)

- Prospect data isolation: discovery stores site_id, and cron derives tenant identity from env.SITE_ID (fallback default).
- Dedup behavior: pre-check filters by site_id when set.
- Manual path: manual enqueue and emit flows preserve site binding and run through enrichment/governance.

### 2.2 Tenant-agnostic (no)

- Discovery sources: enabled source list is globally defined. Source variability is mostly hardcoded.
- Source control: only runtime operator override exists via admin request payload (not tenant-stored preference).
- Scoring weights: mostly global constants, but now with tenant-scoped adaptive boosts from ICP summary and conversion summary artifacts.
- Target profile filters: global industry and tech arrays.
- Query rotation: pool definitions remain global, but cursor and rotation KV state are tenant-namespaced when `siteId` is provided.
- Enrollment threshold and compliance limits: global constants and gates.

### 2.3 Practical implication

- Dedicated deployment model: acceptable, because one tenant usually maps to one worker instance.
- True shared multi-tenant model: would cause shared discovery behavior and shared rotation state unless namespaced and config-driven.

---

## 3. Capability Matrix

| Capability | Tenant-driven now? | Mechanism today |
|---|---|---|
| Prospect data isolation | Yes | env.SITE_ID to lead_sources.site_id |
| Source selection (PH/HN/Reddit/Apollo) | No | Global enabled-source function |
| Custom source extension | No | No tenant extension layer |
| Scoring weights | Partial | Global constants + tenant ICP/conversion boost artifacts |
| Industry/tech targeting | No | Global target arrays |
| Query rotation state | Yes (state), No (pool definitions) | Tenant-scoped KV cursors with shared source pools |
| Conversion boost learning | Partial | Weekly per-deployment adjustment |
| Manual prospect injection | Yes | Admin endpoints with tenant binding |
| Compliance/send thresholds | No | Global constants |
| Sequence gate threshold | No | Hardcoded score gate |

### 2.4 Implementation Delta Addendum (2026-05-07)

Verified in code:

1. Tenant-scoped rotation and Reddit cursors are implemented in discovery rotation helpers.
2. Tenant-scoped ICP pattern artifacts are generated weekly and consumed during enrichment.
3. Enrichment scoring now applies ICP boost before conversion-rate boost.
4. Admin endpoints for suppression import, ICP read, and DLQ drain are active.

Remaining tenant-model gaps:

1. Tenant-specific source pool definitions are not yet first-class config.
2. Tenant-specific target profile arrays (industry/tech) are not yet first-class config.
3. Enrollment/compliance thresholds remain globally configured.

### 2.5 End-to-End Tenant Operating Model (Execution, Not Theory)

This section is the practical tenant run path across workers.

1. Provision tenant control-plane record in analytics.
2. Persist tenant config and credentials under tenant scope.
3. Run outbound discovery and enrichment under tenant site_id.
4. Forward tenant-scoped events to marketing with authority context.
5. Execute governed channel actions in marketing and dispatch to Skrip with tenantId.
6. Reconcile outcomes and audit governance/lineage per tenant.

### 2.6 Tenant Provisioning and State-of-Record Matrix

| Layer | Tenant state-of-record | Tenant key/column | Operational API surface |
|---|---|---|---|
| Analytics control plane | Tenant registration + config baseline | siteId | POST/GET/PUT/DELETE /api/tenants and GET /api/tenants/:id |
| Analytics control plane | Domain control and isolation posture | siteId | GET/PUT /api/tenants/:id/domain-control and GET/PUT /api/tenants/:id/isolation |
| Analytics control plane | Tenant usage and billing posture | siteId | GET /api/tenants/:id/usage and billing-reseller endpoints |
| Analytics outbound | Prospect discovery/enrichment records | lead_sources.site_id and downstream outbound tables | /admin/outbound, /admin/outbound/discover, /admin/outbound/enrich |
| Analytics governance | Decision logs and migration posture | actor/target tenant fields + governance decisions | /admin/governance/decisions, /admin/governance/slo, tenant migration endpoints |
| Analytics event bridge | Forwarded authority + tenant context | data.tenantId + authorityContext fields | Event bus forwarding to marketing service binding |
| Marketing ingestion | Governance ingress decision stream | governance_ingress_decisions.targetTenantId and actorTenantId | GET /api/admin/governance/ingress-slo and enforcement-status |
| Marketing execution | Channel execution outbox + lineage | channel_execution_outbox.tenant_id and channel_message_lineage.tenant_id | /api/admin/outbound/skrip/dispatch, /api/admin/outbound/skrip/lineage |
| Skrip dispatch | Delivery and retry circuit posture | tenantId in request headers/body and tenant-scoped breaker keys | /api/admin/outbound/skrip/diagnostics and normalized outcome webhooks |

### 2.7 Minimum Tenant Bring-Up Checklist (Per Tenant)

1. Create tenant via analytics tenancy API and verify GET /api/tenants/:id returns active.
2. Set tenant domain-control, isolation, and communications/auth identity posture.
3. Validate tenant usage endpoint and billing-reseller posture for the same siteId.
4. Execute a tenant-scoped outbound discovery + enrichment run and confirm persisted site_id.
5. Validate analytics outbound admin metrics and health under that tenant.
6. Confirm forwarded events include tenantId and authority context in marketing ingress logs.
7. Run marketer governance status and Skrip diagnostics for the same tenant.
8. Verify lineage: governance decision -> marketing action -> Skrip message/outcome.

### 2.8 Tenant Understanding Pack (What To Capture Per Tenant)

For each tenant, keep one compact record with:

1. Identity: siteId, domain, role (master/subtenant), environment.
2. Config posture: domain-control, auth identity, communications, isolation mode.
3. Data posture: outbound record counts by stage (discovered, enriched, queued, sent, replied).
4. Governance posture: ingress mode, execution mode, violation rate, duplicate suppression rate.
5. Delivery posture: outbox backlog, dispatch failure rate, dead-letter count, reconcile freshness.
6. Learning posture: ICP pattern artifact freshness and conversion-summary freshness.

This keeps tenant understanding operational and measurable, instead of architecture-only.

---

## 4. Product Insight: The ICP Timing Problem

The key strategy conclusion:

- Most tenants cannot reliably define their true ICP at onboarding.
- Early ICP input is usually a hypothesis, not validated signal.
- Asking for detailed targeting config too early pushes users to provide low-quality assumptions.

Design consequence:

- The system should learn patterns from outcomes first, then propose ICP, then let tenant confirm.
- Tenants should configure intent and business constraints, not low-level source mechanics.

---

## 4.1 ICP Signal Taxonomy

ICP is not a form to fill in. It is an emergent pattern across the full surface area of observable signals. Four primary signal domains define the space.

---

### Domain 1: Digital Footprint

Everything that can be collected or has been collected from any digital source — passive, active, or inferred.

| Signal category | Example sources | What it tells us |
|---|---|---|
| Search visibility | GSC (impressions, clicks, queries, positions) | What the prospect ranks for and wants to rank for |
| Infrastructure metadata | Cloudflare, Vercel, DNS records, SSL cert age | Deployment maturity, hosting choices, tech investment level |
| Crawlability and indexability | Robots.txt, sitemap, canonical errors, redirect chains | SEO readiness and site health awareness |
| Analytics and performance | Core Web Vitals, PageSpeed, LCP/CLS/FID | Site investment priority |
| Social and content signals | Publish dates, content cadence, blog presence | Content marketing maturity |
| Engagement traces | Email opens, clicks, report dwell time, CTA events | Interest level and intent timing |
| Event history | Any prior interaction with the platform, audit history | Warm vs cold, re-engagement potential |

**Current collection coverage:**

- GSC, crawl analysis, audit scoring, email engagement events, CTA click events are all already collected.
- Cloudflare and Vercel signals are partially inferred from headers and tech detection.

**Gap:** Most signals are not persisted at the prospect-attribute level for retrospective ICP correlation.

---

### Domain 2: Utilities

The software, services, devices, rhythms, and geographies of how a prospect operates.

| Sub-domain | Signals | Source |
|---|---|---|
| Tech stack | CMS, frameworks, analytics tools, SEO tools, CDN, ad platforms | HTML/JS analysis, Wappalyzer patterns, HTTP headers |
| Tool churn | Recently removed tools, newly detected tools | Enrichment delta on re-scrape |
| Device and platform | Mobile vs desktop primary, app vs web | Browser UA patterns from form fills or audit visits |
| Geographies | Country, city, timezone | IP geolocation, GSC geo split, DNS registrar |
| Send and activity timing | When they click, when they publish, when they respond | Email send event timestamps, engagement event timing |
| Frequency patterns | Audit re-run rate, site crawl frequency, publishing cadence | Event history, content timestamp deltas |
| Integration footprint | Which third-party tools are embedded | Script detection during crawl |

**Architectural note:** Tool churn (removing ahrefs, adding a competitor tool) is already partially captured in the SEO_TOOLS detection layer. This is one of the most commercially valuable signals in the space — it indicates active re-evaluation of their current solution. The current implementation treats this as a global signal; it should become a named, configurable intent event per tenant ICP.

---

### Domain 3: Personal Dimension

The individual behind the prospect — the human context that shapes what messaging lands and when.

**Top-level breakdown:**

- Situations: what is currently happening in their life that creates openness or urgency
- Structures: the underlying frameworks through which they organize their personal world
- Experiences: what they have been through that shapes how they evaluate new things
- Expectations: what they believe they will get, and what outcome they are implicitly optimizing for

**Situations decomposed:**

| Sub-dimension | What to capture | Signal proxy |
|---|---|---|
| Triggers | The event that created the need right now | Recent launch (PH/HN), funding announcement, job change |
| Objectives | What they are trying to achieve personally | Content of their "Show HN" post, bio keywords, LinkedIn summary |
| Abilities | Their actual capability to act (time, skill, resource) | Team size, funding stage, solo founder vs team |
| Identity | How they see themselves professionally | Founder vs operator vs growth lead — inferred from role/title |
| Behaviors | How they characteristically respond | First-time vs repeat visitor, audit-runner vs passive reader |
| Motivation | Why this outcome matters to them specifically | Problem framing in their launch post, comment tone, product description language |

---

### Domain 4: Professional Dimension

The company and role context — how the prospect is situated in their organization and what that means for decision-making.

**Top-level breakdown:**

- Situations: what is happening at the company that creates urgency or constraint
- Structures: how the organization is set up (which shapes who decides and how fast)
- Experiences: prior vendor/tool history that colors their evaluation
- Expectations: what success looks like at the company level

**Situations decomposed (professional):**

| Sub-dimension | What to capture | Signal proxy |
|---|---|---|
| Triggers | Company-level forcing events | New funding, headcount growth, competitor action, site migration |
| Objectives | What the company is currently optimizing for | Product-market fit vs scale vs profitability — inferred from job postings, press |
| Abilities | Actual organizational capacity to buy and use | Employee count, funding stage, current tech spend |
| Identity | How the company positions itself | Vertical, brand tone, pricing tier |
| Behaviors | Buying and evaluation behavior patterns | Multi-touch vs single-touch, free tier vs direct paid intent |
| Motivation | Why the problem is urgent at this company now | SEO tool removal, organic traffic drop, site relaunch |

**Structures decomposed:**

| Sub-dimension | What to capture | Signal proxy |
|---|---|---|
| Philosophy | How the company thinks about growth and investment | Organic vs paid bias, PLG vs sales-led model |
| Organization | How decisions are made and by whom | Flat vs hierarchical, solo operator vs delegated team |
| Jobs | What roles exist and who is likely the champion | Presence of SEO role, marketing hire, growth function |
| Culture | Values and pace — fast-move vs deliberate | Publish frequency, tech adoption speed, product iteration rate |
| Tools | Tooling ecosystem — what they already invest in | Existing tech stack: tells you what categories they accept spending on |
| Practices | How they operate day to day | Documentation habits, content production cadence, analytics usage |

---

### Signal Quality Model

Two axes matter independently. Conflating them is where most frameworks go wrong.

**Axis 1 — Collection reliability:** how consistently can this signal be obtained across the prospect population.

**Axis 2 — ICP influence when present:** how much does this signal shift outcome prediction when it is observed.

A signal can be low reliability and high influence. Tool churn is the clearest example — you cannot observe it for every prospect, but when you can, it is one of the strongest intent indicators available. Discarding it because it is hard to collect consistently is an infrastructure-era decision that no longer applies.

| Layer | Collection reliability | ICP influence when present | Current coverage |
|---|---|---|---|
| Digital Footprint | High — passive and consistent | Medium — establishes baseline context | Partial (GSC + crawl) |
| Tech stack | High — observable on most sites | Medium-high — reveals category spend and tool philosophy | Partial (tech detection) |
| Tool churn | Low-medium — requires re-enrichment | Very high — direct intent signal | Minimal (no delta tracking yet) |
| Geography / timing | High — inferred from IP and events | Medium — shapes message timing and relevance | Partial |
| Professional triggers | Medium — depends on source scraping | High — explains why they are visible now | Partial (PH/HN launch context) |
| Professional structure | Low — inferred from proxies | Medium — shapes decision speed and champion identity | Minimal |
| Personal situations | Low — requires behavioral accumulation | High when present — explains urgency and motivation | Minimal at cold stage |
| Personal structures | Very low — longitudinal patterns only | Medium — shapes evaluation style and messaging tone | Not yet collected |

**The practical implication:** the ICP model should consume all signals without pre-judging their tier. The two axes are orthogonal — never discard a signal class based on collection difficulty alone. Prioritize collection infrastructure for signals with high ICP influence first, regardless of current collection reliability.

---

## 4.2 Signal Philosophy: Non-Judgmental Treatment and N=1 Resolution

### The infrastructure-era bias

Historically, signal difficulty correlated with signal value in practice — not because hard signals were actually less important, but because hard-to-collect signals were also hard to process at scale. Organizations made the pragmatic decision to deprioritize them, and that operational shortcut gradually became received wisdom about what matters. Difficulty of collection became a proxy for importance. That is backwards, and in an AI-native system most of those constraints no longer apply.

The same bias applies to signal rarity. A founder mentioning a specific frustration in a three-year-old HN comment was historically discarded because rule-based systems could not act on it. An LLM can read it, interpret it, and weight it against other signals. The signal was always there. The capacity to use it is new.

### On ICP count

The traditional 3-to-5 ICP model is an artifact of human operational limits — what a sales team can hold in their head, what a product designer thought was tractable to configure, what a CRM dropdown could represent. It is not a property of the market.

If signals are allowed to cluster without imposing a count, the number of natural clusters will be determined by the data. One cohort might produce seven stable patterns. Another might produce twenty-two. Both are correct for their dataset. The system should surface however many coherent patterns exist — not compress them to fit a predefined taxonomy that made sense when humans had to manually operate each segment.

The number of ICPs is a finding, not a decision.

### N=1 as the logical endpoint

Every prospect is, in principle, their own ICP. Segmentation is the lossy intermediate representation used when there is insufficient signal density per individual to reason about them specifically, or when the operational cost of individual treatment was prohibitive. In an AI-native system, neither constraint is as binding as it was.

The target resolution is: given everything observable about this specific company and this specific person at this specific moment, what is the most relevant framing, message, and timing. Segment membership is a fallback for when individual signal density is too low — not a design goal.

### Scale without losing the individual

The design principle: treat every prospect as an individual first. Use segment membership only to fill gaps where individual signal is absent. Never let segment assignment override a directly observed individual signal.

Concretely: if the system has inferred that a prospect belongs to a mid-market SaaS segment, but has also directly observed that they removed their primary SEO tool last week, the direct observation overrides the segment inference for scoring and message timing purposes. The segment is context. The observed signal is evidence.

### Explainability as a non-negotiable constraint

The natural risk of high-dimensional, AI-driven ICP reasoning is opacity. If a prospect is scored and messaged based on twenty signals processed through an embedding model, the tenant operating the system cannot understand why that prospect received that treatment. That erodes trust and makes the system unauditable.

The resolution is not to reduce signal complexity. It is to maintain explainability at the individual prospect level regardless of model complexity. Every prospect should have a human-readable rationale: which signals were observed, which influenced the score, and what the system inferred from their combination. The cluster count and model internals are implementation details. The prospect-level explanation is the interface.

This is not a UX nicety. It is the mechanism by which tenants develop calibrated trust in the system's recommendations — and therefore the mechanism by which they act on them rather than ignoring them.

### Revised signal treatment rules

1. Collect everything observable — no signal class is pre-excluded based on assumed value
2. Separate collection reliability from ICP influence — they are independent axes
3. Prioritize collection infrastructure by ICP influence, not by ease of collection
4. Let cluster count emerge from data — do not impose a taxonomy on the market
5. Treat N=1 as the target resolution; segment only to fill gaps
6. Override segment inference with direct individual observation whenever both exist
7. Maintain individual-level explainability regardless of model complexity

---

## 5. Three-Phase Operating Model

### Phase 1: Wide signal collection (no explicit ICP required)

Goal:

- Maximize controlled surface area while collecting outcome telemetry.

Current alignment:

- Broad discovery and scoring already provide this behavior.

Gap:

- Outcomes are not yet systematically rejoined with prospect attributes to produce learnable patterns.

### Phase 2: Pattern surfacing (system proposes, tenant recognizes)

Goal:

- Automatically summarize what converts by attributes (industry, size, tech, source, trigger traits).

Outcome:

- Tenant confirms or rejects observed pattern, instead of drafting ICP from scratch.

Gap:

- No dedicated aggregation layer currently computes attribute-level conversion correlations for tenant use.

### Phase 3: ICP execution (confirmed profile drives engine behavior)

Goal:

- Use confirmed ICP to bias source priorities, query generation, scoring weights, and qualification threshold.

Constraint:

- This should happen after evidence collection, not before.

---

## 6. Architecture Gaps Blocking Learning Loop

### Gap A: Attribution return path verification

- Discovery/enrichment records and marketing engagement outcomes are split across worker/database boundaries.
- Reverse event flow is the prerequisite for tenant-level learning.
- If reverse events are incomplete, ICP inference cannot be trusted.

### Gap B: Missing ICP signal aggregation artifact

- Batch stats currently emphasize source-level metrics.
- There is no persisted tenant-level summary of converting attribute combinations.
- Without this artifact, no explainable and reviewable ICP proposal can be shown in admin.

---

## 7. Prioritized Build Sequence

### Tier 1 (highest leverage, smallest surface)

1. Verify and harden reverse attribution events
2. Add weekly tenant-level ICP signal aggregation job
3. Expose read-only admin insight view: What your best prospects look like

### Tier 2 (medium leverage, schema expansion)

1. Add tenant ICP configuration object (system-proposed, tenant-confirmed)
2. Apply ICP to scoring and source/query prioritization
3. Extend suppression controls with tenant-managed exclusions (manual DNC, competitor/customer exclusions)
4. Add import-first manual list ingestion with enrichment-on-ingest

### Tier 3 (downstream optimization)

1. Persist and expose explainable per-prospect score breakdowns
2. Compute source-performance feedback per tenant (not only per deployment)
3. Add configurable buying-trigger bonus rules per tenant

---

## 8. What Not To Build Yet

- Per-tenant source credential management as a default path
- Custom ML scoring before sufficient per-tenant sample depth
- Real-time discovery trigger orchestration before feedback loop maturity

Reason:

- These add complexity before the core learn-confirm-execute loop is operational.

---

## 9. Brainstorming Questions For Next Session

1. What minimum event contract guarantees attribution closure across workers?
2. Which top 6 attributes should be included in first ICP summary version?
3. What confidence threshold should gate ICP recommendation visibility?
4. Should ICP confirmation support versioning and rollback from day one?
5. What suppression import formats are mandatory for enterprise readiness?
6. Which admin UX pattern is better: recommendation card, report view, or guided wizard?

---

## 10. Proposed Success Criteria

- Attribution completeness: percentage of sends with attributable prospect context above target threshold
- ICP recommendation adoption: percentage of tenants that confirm a proposed ICP
- Precision lift: increase in reply/click rate after ICP confirmation
- Safety: suppression miss rate stays below agreed operational threshold
- Explainability: percentage of qualified prospects with human-readable score rationale

---

## 11. One-Sentence Direction

The defensible path is to evolve from static global outbound heuristics to a tenant-evidenced, system-proposed, and tenant-confirmed ICP loop that continuously improves discovery precision without forcing tenants to configure internals they do not yet know.

---

## 12. Devil's Advocate: Pushbacks Against the Proposed Approach

These pushbacks are grounded specifically in the current stack — Cloudflare Workers, D1, KV, Skrip, Matrikz — not generic critiques.

### 12.1 The compute model is misaligned with N=1 signal reasoning

Cloudflare Workers have hard CPU time limits. A single invocation gets 50ms CPU in the default model. N=1 reasoning across heterogeneous signal vectors — LLM inference per prospect to extract meaning from unstructured signals like HN comment tone or founder bio language — cannot happen inside the cron loop that runs discovery and enrichment today. A separate AI inference pipeline with async job queuing, result persistence, and reconciliation back to the lead row would be required. That is a significant architectural addition, not an extension of what exists. The current AI Engine binding is designed for per-request content generation, not batch prospect analysis across hundreds of rows.

### 12.2 D1 and KV are the wrong persistence primitives for heterogeneous signal storage

"Collect everything without prejudging value" implies a flexible, sparse, heterogeneous data model per prospect — effectively a document store where each record has a different shape depending on what signals were available. D1 is SQLite. It handles structured relational rows well. It handles sparse, variable-schema signal vectors poorly: you end up with either hundreds of nullable columns or a raw JSON blob that cannot be queried efficiently. KV is worse — it is optimized for simple get/put, not for the analytical queries ICP aggregation requires: give me all prospects where tech_stack contains X and tool_churn happened in last 30 days and engagement_score is above threshold. The infrastructure underneath the philosophy does not match the philosophy.

### 12.3 The attribution loop is not closed — N=1 on incomplete data is worse than segments on complete data

The reverse attribution events between marketing and analytics may not be fully functional. If they are not, the system is doing increasingly sophisticated individual modeling on half the data — the discovery and enrichment half — while the outcome half (who replied, clicked, converted) is absent or partial. A 20-cluster model trained on incomplete outcome signal will confidently produce wrong clusters. A simpler 4-cluster model with verified attribution will produce actionable ones. Complexity without data completeness amplifies noise rather than signal.

### 12.4 Cold start makes N=1 operationally irrelevant for most of the system's useful life

For a new tenant with 30 discovered prospects and 5 sends, there is no individual-level pattern to learn from. The system will operate in cold-start regime — relying on segment priors — for the majority of its operational lifetime for any new deployment. N=1 architecture is correct in principle but only becomes practically meaningful above a data density threshold that most tenants will not reach in the first 6-12 months. Building for N=1 now means building infrastructure that will be idle or meaningless for the deployments that will actually run the system in the near term.

### 12.5 Skrip and Matrikz integration contracts break under N=1 output variability

If the outbound pipeline outputs per-prospect heterogeneous context objects rather than segment-typed structured payloads, every downstream consumer must handle that variability. Skrip receiving a message dispatch needs to know template, tone, channel, timing — if that is derived from a 20-dimensional individual signal vector rather than a named segment, the integration contract between analytics and Skrip becomes unpredictable. Matrikz reporting on campaign performance needs stable categorical dimensions — a coherent funnel report cannot be built if every prospect is effectively its own category. Both downstream systems assume a bounded number of meaningful states. N=1 removes that assumption and breaks their interface contracts.

### 12.6 Tenant validation of 20+ clusters is not more useful than 4 — it is likely less

The document argues tenants should confirm system-proposed patterns rather than author ICPs. That is correct. But confirming 22 clusters requires reading 22 descriptions, understanding their differences, deciding which are real vs. noise artifacts, and determining which should drive action. The cognitive load is enormous for an operator also running a product. The practical result is either confirming everything without reading it (invalidating the exercise) or disengaging entirely. The number of actionable ICPs is constrained by the tenant's operational capacity to act differently per segment, not by the number of statistically distinguishable patterns in the data. Knowing 22 clusters exist is analytically interesting but operationally useless if you cannot run 22 meaningfully different strategies.

### 12.7 Explainability at N=1 depth has a real per-unit cost

Generating a human-readable rationale for a 20-dimensional signal combination for every prospect requires LLM inference per row. At 500 prospects per week across multiple tenants, that is material cost in both API spend and latency. The current platform has no budget model for per-prospect AI calls at that volume. The AI Engine binding exists but is designed for on-demand content generation, not batch analytical explanation generation.

### 12.8 Privacy and compliance surface area grows non-linearly with signal depth

Collecting and persisting behavioral inference, personal context signals, timing patterns, and motivation proxies at individual level triggers GDPR Article 22 on automated individual decision-making with significant consequences. The current suppression and opt-out infrastructure handles opt-out from outbound sequences. It does not handle the right to explanation, right to erasure from inferred profile data, or the documentation requirements for automated profiling. The richer the signal model, the larger the compliance surface. This is not a reason to not build it — it is a reason to scope the compliance work before the signal collection work, not after.

### 12.9 Synthesis of pushbacks

None of these pushbacks say the direction is wrong. They say the direction needs sequencing discipline. The N=1 philosophy is correct for a system at scale with closed attribution loops, sufficient per-tenant data density, and compliant infrastructure. That is not the system that exists today. Building the architecture for that end state before the foundation is proven will cost more than it returns in the near term. The 4-cluster intermediate model is not a concession to past constraints — it is the right operating mode for current data density and infrastructure maturity, with N=1 as a named destination rather than a starting assumption.

---

## 13. Ideal Infrastructure for the Full Vision

This section describes the target-state stack required to deliver N=1 signal reasoning, heterogeneous ICP clustering, and explainable individual-level outbound — independent of what Cloudflare can support today.

### 13.1 Signal Ingestion and Storage Layer

| Component | Best-fit tool | Why |
|---|---|---|
| Prospect signal store | ClickHouse or Apache Iceberg on S3 | Columnar, sparse-safe, handles high-cardinality attributes at scale, fast for aggregation queries |
| Vector store for semantic signals | Pinecone, Qdrant, or pgvector | Stores embedded representations of unstructured signals for similarity-based clustering |
| Event stream | Cloudflare Queues (within CF) / Redpanda or Kafka (outside) | Decoupled ingestion from any source at any time, with replay capability |
| Cold signal archive | R2 + Parquet | Long-term retention of raw signal payloads without burning database write capacity |

### 13.2 Signal Processing and Enrichment Layer

| Component | Best-fit tool | Why |
|---|---|---|
| Batch enrichment jobs | Modal or Inngest | Durable serverless workflows with retries, parallelism, and timeout-safe long-running enrichment |
| Stream processing | Cloudflare Queues (within CF) or Kafka Streams (outside) | Real-time trigger detection: tool churn, launch detection, engagement spikes |
| LLM inference for unstructured signals | OpenAI Batch API / Anthropic Batch / self-hosted Mistral | Per-prospect content analysis: founder bio, launch post, HN comment tone |
| Embedding generation | OpenAI text-embedding-3-small or equivalent | Convert prospect text signals to vectors for similarity-based ICP clustering |

### 13.3 ICP Clustering and Learning Layer

| Component | Best-fit tool | Why |
|---|---|---|
| Clustering engine | Python + scikit-learn HDBSCAN | HDBSCAN discovers cluster count from data density rather than requiring it as input — matches "number of ICPs is a finding" principle |
| Cluster naming | LLM prompt over cluster centroid attributes | Generates human-readable cluster descriptions for tenant review without manual labeling |
| Attribution join | dbt Core on ClickHouse or Postgres | Transforms raw signal tables + engagement outcome tables into unified prospect-attribute-outcome model |
| Feature importance | SHAP values over gradient boosted model | Explains which attributes drove cluster assignment or score — technical mechanism behind per-prospect explainability |

### 13.4 Orchestration and Scheduling

| Component | Best-fit tool | Why |
|---|---|---|
| Workflow orchestration | Temporal or Inngest | Durable execution with retry, timeout, and state persistence across multi-step workflows |
| Job scheduling | Cloudflare Cron Triggers (current) → Inngest scheduled functions (beyond CF) | CF crons sufficient for simple hourly batch; Inngest adds reliability and branching for complex workflows |

### 13.5 Downstream Integration Interfaces

| Consumer | Interface approach |
|---|---|
| Skrip dispatch | Structured context envelope: segment_id + top 5 ranked signals + inferred message parameters. Skrip reads the envelope; it does not need to understand the model internals. |
| Matrikz reporting | Materialized segment labels written back to prospect row on cluster confirmation. Matrikz always reads named dimensions, never raw vectors. |
| API versioning | Explicit schema versions on outbound event payloads so downstream consumers evolve independently of the ICP model |

### 13.6 Compliance Infrastructure

| Requirement | Mechanism |
|---|---|
| Right to explanation | Per-prospect SHAP-derived explanation persisted and queryable by email address |
| Right to erasure | Prospect signal store keyed on erasable identifier; cascade delete on suppression add |
| Automated profiling documentation | Audit log of model version and signals that produced each classification decision |
| Consent and purpose limitation | Signal collection scoped to declared purpose; no cross-purpose signal reuse without re-consent |

---

## 14. Efficient Model: What the Approach Can Actually Deliver

The efficient operating model is a three-tier engine. Each tier is independently useful. None requires the next to function.

### Tier A — Deterministic fast path (runs today, extends easily)

Structured signals from discovery and enrichment: tech stack, employee range, industry, source, launch recency, contact availability, GSC footprint. Rule-based scoring with explainable weight components. Qualified / unqualified gate and rough cluster assignment from a small number of predefined archetypes.

Delivers: reliable baseline qualification, low false-negative rate, fast per-prospect decisions.

### Tier B — Statistical mid path (requires attribution loop closure and aggregation layer)

Attribution-joined analysis of which attribute combinations correlate with engagement outcomes. Cluster assignments updated weekly. Source weights adjusted based on per-cluster conversion rates. Tenant confirmation of top clusters. Scoring weights shift dynamically based on confirmed ICP.

Delivers: improving precision over time, self-calibrating without tenant configuration, measurable lift in reply and click rates post ICP confirmation.

### Tier C — AI-augmented deep path (requires vector store, LLM batch inference, embedding layer)

Unstructured signal extraction: launch post framing, HN comment tone, founder bio language, product description keywords. Embedding and semantic clustering alongside structured features. Per-prospect LLM-generated explanation. N=1 message parameter inference for Skrip dispatch.

Delivers: intent-timing precision, individual-level relevance, explainability at full depth, defense against commoditization.

---

## 15. Progressive As-Is to To-Be Roadmap

### Stage 0 — Current state

- Deterministic discovery and scoring with global constants
- Tenant isolation by data but not by behavior
- Attribution loop possibly incomplete
- No ICP aggregation layer
- No cluster proposals surfaced to tenant

### Stage 1 — Close the foundation (within Cloudflare, no new infra)

Target: 0 to 3 months

1. Verify reverse attribution event flow end-to-end; fix any gaps
2. Persist enrichment deltas to detect tool churn across re-enrichment runs
3. Add weekly ICP signal aggregation cron: compute attribute × outcome correlation summary per tenant, write to KV
4. Expose read-only admin view: "What your best prospects look like so far"
5. Add tenant DNC and exclusion import via admin endpoint

Infrastructure additions: none beyond current CF stack.
Outcome: attribution loop closed, first ICP signal artifact exists, tenant has first feedback loop.

### Stage 2 — Structured clustering and confirmation (within Cloudflare, minor schema additions)

Target: 3 to 6 months

1. Derive 4-to-6 named clusters from weekly aggregation output using rule-based centroid logic (no ML yet)
2. Expose cluster descriptions in admin with confirm / reject / merge controls
3. Apply confirmed cluster membership to scoring weight adjustment at enrichment time
4. Namespace KV rotation cursors and compliance constants per tenant
5. Add import-first CSV ingestion with enrichment-on-ingest pipeline

Infrastructure additions: D1 schema for confirmed_icp_clusters table; KV namespace partitioning.
Outcome: tenant-confirmed ICP drives scoring; behavior is tenant-configurable without source-level configuration.

### Stage 3 — Statistical learning and attribution depth (first external tooling introduced)

Target: 6 to 12 months

1. Export weekly prospect + outcome joint dataset to R2 in Parquet format
2. Run HDBSCAN clustering offline (Python on Modal or equivalent) over exported data
3. Write cluster assignments and SHAP feature importance scores back to D1 prospect rows
4. Update admin ICP view with data-derived clusters replacing rule-based centroids
5. Begin per-cluster conversion rate tracking in Matrikz

Infrastructure additions: Modal or equivalent; R2 Parquet export pipeline; SHAP explanation column on lead_sources.
Outcome: cluster count is data-determined; feature importance drives explainability; Matrikz has stable named dimensions.

### Stage 4 — Unstructured signal extraction (LLM batch inference introduced)

Target: 12 to 18 months

1. Add LLM batch inference job over prospect launch post, bio, and description text at enrichment time
2. Extract structured intent signals: problem framing, tool dissatisfaction language, urgency markers
3. Embed extracted signals alongside structured features for unified clustering
4. Add vector store (pgvector on Postgres or Qdrant) for similarity-based prospect lookup
5. Pass top-ranked individual signals to Skrip dispatch context envelope

Infrastructure additions: vector store; LLM batch API budget; embedding pipeline.
Outcome: unstructured signals contribute to ICP clustering; Skrip personalizes at individual signal level.

### Stage 5 — N=1 operating mode (full vision)

Target: 18 months plus

1. Per-prospect explanation persisted and surfaced in admin detail view
2. Skrip receives full individual signal context envelope; message parameters fully inferred
3. Attribution completeness monitored as operational metric with alerting
4. Compliance audit log for every classification decision
5. Cluster count monitored for stability; automatic recompute on cohort shift detection

Infrastructure additions: compliance audit table; Temporal or Inngest for durable workflow orchestration; GDPR erasure cascade.
Outcome: N=1 resolution in operation; system is defensible, explainable, compliant, and self-improving.

---

## 16. Tool Inventory Beyond Cloudflare

| Need | Tool options | Stage introduced |
|---|---|---|
| Offline batch compute | Modal, AWS Lambda, Inngest | Stage 3 |
| Columnar analytics store | ClickHouse (self-hosted or Cloud) | Stage 3 |
| Vector store | pgvector on Postgres, Qdrant, Pinecone | Stage 4 |
| Workflow orchestration | Inngest (lightest), Temporal (most durable) | Stage 3-4 |
| LLM batch inference | OpenAI Batch API, Anthropic Batch, self-hosted Mistral | Stage 4 |
| Embedding generation | OpenAI text-embedding-3-small or equivalent | Stage 4 |
| Data transformation | dbt Core on ClickHouse or Postgres | Stage 3 |
| Reporting dimensions feed | Matrikz custom dimension API | Stage 2 |
| Compliance audit | Postgres append-only audit table or D1 with write-only role | Stage 3 |
| Feature importance | SHAP (Python library, runs in offline batch) | Stage 3 |
| Clustering | scikit-learn HDBSCAN + UMAP (Python, offline batch) | Stage 3 |

**Indicative cost per stage (single-tenant production deployment):**

| Stage | Monthly cost range | Primary cost driver |
|---|---|---|
| Stage 1 | $0 incremental | Pure CF, no additions |
| Stage 2 | $0 to $20 | Minor D1 schema additions |
| Stage 3 | $50 to $200 | Modal compute + R2 storage + ClickHouse free tier |
| Stage 4 | $200 to $800 | LLM batch inference + vector store + embedding |
| Stage 5 | $500 to $2,000 | Inference frequency multiplied by prospect volume |

Multi-tenant SaaS at scale shifts the unit economics — cost distributes across a larger revenue base, but inference budgets require explicit per-tenant allocation.
