# 12 Amplification Operating Model and Distribution Doctrine

## Purpose

This document defines a clarity-first operating model for product leaders who want to understand and improve adoption potential through differentiated amplification.

Primary goal: clarity, not compression.

This is a strategic operating reference, not a single-score manifesto.

## Core Thesis

In early-stage and growth-stage environments:

- Every product is unique.
- Every prospect is unique.
- Every communication should trend toward contextual uniqueness.
- Copying common market playbooks usually gives average outcomes.
- Differentiated amplification in under-crowded channels is often the highest-leverage path.

Amplification is not "do what everyone else does faster". It is "find where your product has non-obvious advantage, then scale that edge with discipline".

## Lifecycle Model (Clarity Boundaries)

### Pillars and factors

1. Discoverability = Presence + Amplification + Quality
2. Engageability = Authenticity + Credibility + Relevance
3. Investibility = Authority + Reference + Economics
4. Loyalty = Value + Experience + Delight

### Boundary rule

- Amplification owns distribution strategy quality.
- Engageability owns downstream interaction quality.
- Investibility owns economic and strategic defensibility signals.
- Loyalty owns retained value and experience compounding.

If a metric primarily describes post-exposure interaction quality, it should default to Engageability, not Amplification.

## Amplification: Strategic Definition

Amplification answers one question:

How effectively are we distributing presence across channels, audiences, and mediums with an efficient, defensible, and adaptable mix?

### What amplification includes

- Data Comprehension:
	depth and breadth of outreach data, quality of captured signals, source diversity, and data richness.
- Reach Breadth and Reach Depth:
	how widely and deeply messaging is distributed across channels and audience surfaces.
- Message Comprehensiveness:
	ability to operate short-form + long-form + personalization at scale using interaction signals and known context.

### What amplification excludes

- Deep outcome-loop health as a primary metric (belongs mostly in Engageability)
- Long-horizon retention delight (Loyalty)
- Corporate-level economic durability (Investibility)
- Execution hygiene and send-quality operations (belongs in Outreach Quality lane)

## Clarity-First Amplification Lenses

Use the three operational lenses in one operating surface.

1. Data Comprehension
2. Reach Breadth and Reach Depth
3. Message Comprehensiveness

Do not collapse strategy into one blind number.

## Channel Reach Model (Practical)

Reach is not only API count. Reach is channel mix quality across three families:

1. Traditional channels
2. Non-traditional channels
3. Owned channels

| Channel family | Typical examples | Preferred provisioning | Fallback provisioning when no API exists |
|---|---|---|---|
| Traditional | SEO, directory listings, PR, events | Native platform API or connector | Verified proof URLs + host checks + operator notes |
| Non-traditional | LinkedIn, X, YouTube, communities, marketplaces, partner loops | Channel API or outbound telemetry binding | Proof checks + campaign-level interaction logs |
| Owned | Website, email, SMS, CRM-touch sequences | First-party telemetry and event streams | Delivery logs, note evidence, and conversion funnel continuity |

### Minimum provisioning contract

When full telemetry is not available, amplification still requires a measurable contract:

1. Channel existence proof: at least one verified URL/check or explicit operator-confirmed channel hint.
2. Channel activity signal: send/delivery or interaction evidence within the active window.
3. Channel message signal: short-form, long-form, or personalized variant evidence.

This allows scoring to remain honest under partial observability instead of failing closed.

### Reach interpretation rule

- Breadth asks: how many real channels are active across the three families?
- Depth asks: how strong is evidence and interaction density per active channel?
- Mix asks: are we over-concentrated in one family or balanced across traditional, non-traditional, and owned?

If APIs are missing, fallback evidence can preserve directional confidence, but confidence should be capped until API or event telemetry is connected.

## v1 Metric Set (Practical)

| Lens | Core metric | Definition |
|---|---|---|
| Data Comprehension | Signal Coverage Ratio | Surfaces with usable outreach signal / total active surfaces |
| Data Comprehension | Source Diversity Index | Distinct trusted hosts or source families / target diversity set |
| Data Comprehension | Signal Richness Index | Surfaces with multi-signal evidence (url/api/context/interaction) / total |
| Reach Breadth/Depth | Reach Breadth Score | Active + partial distribution surfaces normalized to target |
| Reach Breadth/Depth | Reach Depth Score | Combined depth from tracked connections, pages, and interaction delivery |
| Message Comprehensiveness | Format Blend Coverage | Short + long + personalized variant readiness across channels |
| Message Comprehensiveness | Interaction-Informed Messaging Score | Extent messages use response signals (sent/engaged/converted) |

Execution quality metrics such as send reliability, suppression hygiene, cadence compliance,
and queue quality should be tracked under Outreach Quality rather than amplification score.

## Field-Backed Measurement Map (May 2026)

This section translates strategy language into product contracts.

### Evidence terms in plain language

1. API connection count: how many authenticated data integrations are connected for a distribution surface.
2. Proof URL: a public URL that shows the channel or profile exists.
3. Proof verification: whether the system was able to fetch and validate that proof URL (pending, verified, failed).

Important: these three inputs primarily describe channel provisioning and channel existence.
They do not, by themselves, prove audience understanding or message quality.

### Translation rule for Data Comprehensiveness

Current v1 Data Comprehensiveness is best interpreted as instrumentation completeness plus signal quality,
not full market understanding.

In plain terms: v1 answers "how much trustworthy operating data do we have to make decisions?"
It does not fully answer "do we deeply understand audience segments, spend efficiency, and causal fit?"

### Data Comprehensiveness (v1): measured vs inferred vs missing

| Class | What it measures | How computed | Current source |
|---|---|---|---|
| Measured | Source block readiness | available telemetry blocks / 5 | visibility-analytics + visibility-marketing bindings |
| Measured | Signal coverage ratio | surfaces with usable evidence / active surfaces | distribution surface registry |
| Measured | Source diversity index | unique trusted hosts / diversity target | proof URL and proof check hosts |
| Measured | Signal richness index | surfaces with 2+ evidence families / active surfaces | registry evidence families |
| Measured | Enrichment continuity | qualified / discovered baseline | outbound funnel counts |
| Inferred | Channel semantic relevance | host and channel hint classification | host rules + channel hints |
| Inferred | Message format readiness | short, long, personalized hints from notes/context | notes + channel hints |
| Missing | Audience segment-fit coverage | no stable segment matrix in score | not yet in amplification context |
| Missing | Sample adequacy enforcement | no hard minimum sample gates by lens | not yet enforced |
| Missing | Spend-normalized data quality | no CPQR and marginal lift weighting in lens score | tracked outside v1 amplification |

### Reach (v1): measured vs inferred vs missing

| Class | What it measures | How computed | Current source |
|---|---|---|---|
| Measured | Reach breadth | active channel footprint across families | registry status and channel families |
| Measured | Reach depth | evidence + interaction density per channel | api counts, proof checks, funnel and marketing interactions |
| Measured | Provisioning coverage | provisioned channels / total channels | api and verified evidence signals |
| Inferred | Family assignment quality | traditional vs non-traditional vs owned mapping | channel hint and host mapping rules |
| Missing | Full cross-channel event parity | interaction taxonomy is still strongest on email events | push and whatsapp parity not complete |

### Message Comprehensiveness (v1): measured vs inferred vs missing

| Class | What it measures | How computed | Current source |
|---|---|---|---|
| Measured | Interaction-informed messaging | open, click, reply plus funnel engagement quality | visibility-marketing totals + outbound funnel |
| Measured | Outcome learning ratio | improved outcomes / total outcomes | recommendation outcomes store |
| Inferred | Message library coverage | inferred from channel message signals when explicit inventory is absent | notes, hints, template markers |
| Missing | Unified message inventory by channel | no first-class cross-channel message catalog in amplification context | admin variant data not yet integrated |
| Missing | Subject and body attribution in lens score | variant performance exists but not wired into amplification context | outbound variants endpoint is separate |

### Measurement Readiness (implemented)

Readiness coverage is computed as the share of available source blocks:

1. outboundStats
2. loopProof
3. recommendationOutcomes
4. impactData
5. marketingMetrics

sourceCoverageRatio = availableBlocks / 5

This prevents overconfident interpretation when cross-worker telemetry is missing.

### Capability Requirements to Match Product Promise

If the user-facing promise is "we provide a real, not inflated amplification assessment",
the product needs these capabilities.

| Capability | Why it is required | Current state | Required next step |
|---|---|---|---|
| Measured vs inferred vs missing labels per metric | Users must know what is observed versus estimated | Partial in diagnostics, not consistently explicit in every view | Add explicit badges and legend in all amplification surfaces |
| Confidence caps tied to missing telemetry | Prevent overclaim under partial observability | Partial confidence model exists | Enforce hard caps when key blocks or channel telemetry are missing |
| Cross-channel interaction event parity | Reach and message quality should not be email-only by default | Email telemetry is strongest today | Add normalized push and whatsapp interaction event contracts |
| First-class message inventory model | Message comprehensiveness requires concrete inventory, not only hints | Variant reporting exists separately | Feed variant and channel inventory into amplification context |
| Segment-fit and sample adequacy controls | Data comprehensiveness needs audience and evidence sufficiency | Not fully implemented | Add segment coverage matrix and minimum sample gates |
| Spend-normalized efficiency layer | Strategic allocation needs cost-aware evidence | Outside v1 amplification score | Add CPQR and marginal lift into amplification decision panel |

### Known Gaps (explicitly not in amplification v1 score)

1. Channel spend-normalized CPQR and marginal lift per spend in user cockpit.
2. Stable segment-fit matrix with sample sufficiency enforcement.
3. Full subject and body variant attribution wired into amplification scoring context.
4. Complete push and whatsapp interaction parity in the shared telemetry taxonomy.

## Distribution Doctrine (Differentiated Amplification)

### Why crowd-theory strategies fail in practice

- They converge many competitors on the same channels.
- Rising CAC and declining attention quality compress outcomes.
- Generic messaging in saturated mediums weakens signal quality.

### Strategic posture

1. Experiment broadly enough to discover non-obvious edges.
2. Detect channels where competition is low and opportunity is high.
3. Commit quickly once evidence crosses confidence threshold.
4. Keep a rolling exploration budget to discover new edges.

## Unknown Unknowns: Operating Rules

Unknown unknowns are expected, not exceptional.

1. Allocate an exploration tax: 10% to 20% of amplification capacity.
2. Run short bounded probes (7 to 21 days) with strict stop rules.
3. Log weak signals, anomalies, and contradictory findings.
4. Promote promising anomalies to formal tests quickly.
5. Kill low-signal channels fast to preserve focus.

### Probe kill criteria (default)

- No measurable qualified reach lift after minimum sample window
- CPQR above threshold for 2 consecutive windows
- Confidence fails to improve despite additional data

## Decision Confidence Layer

Signal confidence must modulate strategic decisions.

Use a confidence composite with explicit components:

- Coverage
- Freshness
- Attribution integrity
- Sample adequacy
- Marking precision

### Decision thresholds

- Directional decision: confidence >= 0.45
- Reallocation decision: confidence >= 0.65
- Large strategic shift: confidence >= 0.80

## Team Cadence (Product Leader View)

### Weekly

1. Identify one primary bottleneck lens.
2. Choose one scale action, one reallocation action, one stop action.
3. Review confidence before budget movement.

### Monthly

1. Re-evaluate target channel family set.
2. Re-price channel economics and crowding assumptions.
3. Retire stale strategies and refresh test backlog.

## Product Stack Alignment (Current Capability Fit)

### Visibility Analytics

- Aggregates and renders amplification lenses.
- Surfaces confidence and trend context.

### Visibility Marketing

- Orchestrates dispatch, channel staging, and lineage.
- Supplies channel-level execution telemetry.

### Skrip

- Executes channel sends and emits normalized outcomes.
- Supplies event-level delivery and interaction signals.

### Matrikz

- Decisioning and learning authority.
- Provides correlation-safe action/outcome attribution inputs.

## Dashboard Design Rule

One operating surface, multiple clear lenses, one decision at a time.

Recommended block order:

1. Now: current posture by lens
2. Why: top positive and negative drivers
3. Where: channel family x audience fit map
4. Efficiency: CPQR and marginal lift trend
5. Movement: what changed this period
6. Next move: one scale, one reallocate, one stop

## Anti-Patterns to Avoid

1. Single-score tunnel vision
2. Treating missing data as failure
3. Expanding channels without fit evidence
4. Keeping crowded channels due to habit
5. Delayed reallocation after clear evidence

## Summary

Amplification quality is a strategic search problem under uncertainty.

Winning teams do not copy crowded wisdom by default. They run disciplined differentiated experiments, discover under-priced channels, and scale contextual advantage with explicit confidence controls.
