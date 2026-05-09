# Outbound Product Strategy, Scope, and Implementation Plan

> Status: Execution blueprint
> Date: 2026-05-07
> Context: visibility-analytics + visibility-marketing + Skrip + Matrikz, near-zero incremental budget

---

## 1. Strategy Thesis

We operate under scarcity. The objective is not architectural neatness. The objective is compounding territory gains.

Two opposing forces define execution reality:

- Ambition force: rich signal ICP, adaptive learning, individual-level relevance
- Constraint force: low budget, sparse attribution, platform limits, operational bandwidth

This creates a moving frontline. The strategy is maneuver-oriented:

1. Attack with low-cost experiments.
2. Hold only what produces measurable lift.
3. Retreat from expensive no-lift paths quickly.
4. Consolidate wins into reusable platform capabilities.

---

## 2. Product Goal and Non-Goal

### Product goal

Build a tenant-aware outbound engine that improves reply intent over time through evidence-based ICP refinement, while remaining explainable and operationally cheap.

### Non-goal (now)

- Full N=1 AI-native personalization as default
- Heavy external infra before attribution loop is closed
- Per-tenant source credential management

---

## 3. Scope Definition

### In scope (now to 6 months)

- Tenant-safe attribution closure between analytics and marketing
- Deterministic + statistical ICP loop using existing signals
- Weekly pattern summary and operator-confirmed cluster refinement
- Suppression and exclusion controls that reduce misfire risk
- Stable interface contract for Skrip and Matrikz consumption

### In scope (6 to 18 months)

- Data-derived cluster discovery beyond fixed archetypes
- Feature-importance explainability per prospect
- Unstructured signal extraction where cost-justified

### Out of scope (until lift proven)

- Real-time always-on deep inference on every prospect
- Arbitrary high-dimensional ICP authoring UI
- Expensive infra substitutions that do not improve conversion

---

## 3.1 Implementation Reality Check (As of 2026-05-07)

| Capability | Strategy target | Current state |
|---|---|---|
| Weekly tenant ICP summary artifact | Phase A / P0 | Implemented in analytics cron and persisted to tenant-scoped KV artifact keys |
| ICP-informed prospect scoring | Phase B / P1 | Implemented baseline: enrichment applies tenant ICP pattern boost plus conversion-rate boost |
| Tenant suppression import controls | Phase A / P0 | Implemented via admin suppression import endpoint |
| Tenant-scoped rotation and cursors | Phase B / P1 safety prerequisite | Implemented in discovery rotation helper with site-scoped keys |
| Governance ingress contract on marketing events | Cross-phase safety guard | Implemented with off/observe/enforce modes and policy sets |
| Reverse outbound attribution completeness (send -> open -> click -> reply) | Phase A hard prerequisite | Partially complete; event types and pipelines exist, but completeness and consistency need explicit operational SLO tracking |
| Skrip context envelope contract v1 | Phase B | Partially complete; contract intent is defined, but versioned schema hardening remains a dependency |
| Matrikz stable outbound dimensions | Phase B | Partially complete; requires explicit dimension governance/versioning to avoid report drift |

---

## 4. Battlefield Model: Attack, Counterattack, Hold

For every candidate capability:

1. Attack: implement the cheapest version that can affect outcomes.
2. Counterattack: observe failure modes (noise, complexity, latency, cost).
3. Hold or retreat: keep only if lift survives constraints.
4. Consolidate: codify into stable contracts and runbooks.

This model prevents platform attrition from speculative buildout.

---

## 5. Most Effective Approach for As-Is to To-Be

### Phase A: Win foundational territory (0 to 3 months)

Objective: make learning possible.

1. Close reverse attribution events end-to-end.
2. Persist enrichment deltas for tool-churn signal.
3. Add weekly tenant pattern summary artifact.
4. Add read-only admin insight: "what is working for this tenant now".
5. Add tenant DNC and exclusion import controls.

Why this works: no closed loop means no trustworthy learning. This is non-negotiable base territory.

### Phase B: Convert signal to action (3 to 6 months)

Objective: create operator-actionable ICP without expensive ML.

1. Create 4 to 6 named cluster proposals from weekly summaries.
2. Tenant confirm/reject/merge controls.
3. Apply confirmed cluster bias to source weighting and score thresholding.
4. Feed stable cluster labels to Matrikz.
5. Feed ranked top signals via context envelope to Skrip.

Why this works: bounded cluster count is operationally actionable and low cost.

### Phase C: Expand precision frontier (6 to 12 months)

Objective: let data choose cluster topology, keep explainability.

1. Export prospect-outcome dataset to Parquet.
2. Run offline HDBSCAN clustering weekly.
3. Compute SHAP-like feature influence and persist top drivers.
4. Replace static cluster proposals with data-derived proposals.

Why this works: external compute is introduced only after foundational loop proves value.

### Phase D: Selective deep inference (12 to 18 months)

Objective: use expensive AI only where it changes decisions.

1. Batch infer unstructured signals for only high-uncertainty prospects.
2. Embed and unify with structured features.
3. Increase personalization depth for high-intent cohorts only.

Why this works: cost aligned with marginal outcome gain, not blanket inference.

---

## 6. Efficient Operating Model

Three-tier model; all tiers coexist.

### Tier 1: Deterministic Core

- Inputs: structured discovery and enrichment signals
- Output: qualification gate + baseline score + baseline cluster
- Cost profile: lowest
- Reliability: highest

### Tier 2: Statistical Adaptation

- Inputs: attribution-joined outcomes + weekly correlations
- Output: tenant-specific cluster priors, source bias adjustments
- Cost profile: low to medium
- Reliability: medium-high when attribution completeness is high

### Tier 3: AI Selective Enhancement

- Inputs: sparse high-value unstructured signals
- Output: disambiguation, better timing, improved messaging context
- Cost profile: medium to high
- Reliability: high only when used selectively with fallback paths

Key rule: Tier 3 never blocks Tier 1 and Tier 2 execution.

---

## 7. Integration Contract Strategy (Skrip and Matrikz)

### Skrip contract

Send a stable envelope, not raw model internals:

- tenant_id
- prospect_id
- cluster_label
- top_signals (ranked list)
- message_parameters (tone, timing window, CTA style)
- explanation_summary (short rationale)

### Matrikz contract

Track stable dimensions only:

- cluster_label
- source
- qualification_band
- intent_band
- outcome_stage

Never expose volatile embedding-space internals as reporting dimensions.

---

## 8. Prioritized Backlog

### P0 (do now)

1. Verify and harden reverse event emissions.
2. Weekly tenant summary job.
3. Tool-churn delta persistence.
4. Admin read-only ICP insight view.
5. Tenant suppression import path.

### P1 (after P0 proves lift)

1. Cluster confirmation workflow.
2. Score/source bias from confirmed clusters.
3. Skrip context envelope v1.
4. Matrikz dimension sync v1.

### P2 (only if P1 metrics are positive)

1. Offline clustering pipeline.
2. Feature influence explanations.
3. Selective LLM batch inference for uncertain cases.

### Dependency Register (Execution-Critical)

| Item | Dependency type | Blocker level | Primary owner | Validation gate |
|---|---|---|---|---|
| Governance envelope parity between analytics emitter and marketing ingress | Cross-worker contract | High | Analytics + Marketing | Shared fixture tests must pass for canonical `authorityContext` shape and legacy fallbacks |
| Governance enforce-mode rollout safety | Operational rollout | High | Marketing | Canary plan with action-scoped enforce list; no false-blocks on approved actions |
| Attribution closure quality | Data completeness | High | Marketing + Analytics | Tenant-level completeness threshold (sent/open/click/reply chain) met before promoting advanced scoring |
| Skrip envelope versioning | External interface | Medium | Marketing + Skrip | v1 schema published and backward-compat policy documented |
| Matrikz dimension governance | External analytics contract | Medium | Analytics + Matrikz | Dimension dictionary version pinning and migration log published |
| Suppression integrity operations | Compliance/safety | Medium | Ops + Marketing | Weekly suppression integrity check and incident playbook verified |

---

## 9. Metrics and Guardrails

### North-star outcome metric

- Qualified-reply rate lift relative to baseline per tenant

### Core operational metrics

- Attribution completeness
- Suppression miss rate
- Time-to-action after insight surfacing
- Cost per additional positive-intent response
- Keep/kill ratio of new signal classes

### Guardrails

- If attribution completeness drops below threshold, freeze model complexity upgrades.
- If suppression miss rate exceeds threshold, prioritize safety fixes over growth features.
- If new signal class does not show lift within two cycles, retire it.

---

## 10. Budget-Constrained Tooling Path

### Stay in Cloudflare first

- Workers + D1 + KV + R2 + Cron + Queues
- Add only lightweight schema and aggregation changes

### Add external tools only at inflection points

- First external step: cheap offline batch compute (for weekly clustering)
- Next: columnar analytics if query pressure exceeds D1 practicality
- Later: vector store and batch LLM only for selective use cases

Rule: no external tool enters unless tied to a measurable bottleneck or measurable conversion lift.

---

## 11. Delivery Plan by Milestone

### Milestone M1

- Closed attribution loop
- Weekly summary artifact live
- First tenant insight view live

### Milestone M2

- Tenant-confirmed clusters drive scoring
- Skrip and Matrikz contracts stabilized

### Milestone M3

- Offline data-derived clustering in production
- Explainability summary per prospect available

### Milestone M4

- Selective deep inference on uncertain/high-value cohorts
- Measurable lift sustained with controlled cost profile

---

## 12. Final Position

The most effective path is progressive realism:

- behave as if N=1 is the destination,
- execute as if budget and data are scarce,
- and only promote complexity when the previous layer has captured and held measurable territory.
