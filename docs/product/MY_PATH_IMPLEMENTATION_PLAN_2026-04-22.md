# /my KV, Caching, and Enrichment Hardening Plan

Date: 2026-04-22
Status: Proposed
Primary scope: /my, /api/my/cockpit-data, /api/my/recommendations, /api/my/growth-plan
Companion inventory: [docs/MY_PATH_KV_INVENTORY_2026-04-22.md](docs/MY_PATH_KV_INVENTORY_2026-04-22.md)

## 1. Executive Decision

Current system quality:
- Effective: yes
- Efficient: mostly yes
- Streamlined: partially
- White-label maturity: medium (needs keyspace governance)

Decision:
- Preserve what works (cache layering, fallback resiliency, lock-based extraction).
- Hardening focus is contracts and scope governance, not a full rewrite.
- Deliver through low-disruption phases with dual-read and dual-write until parity is proven.

## 2. What Must Not Break

1. User cockpit must continue to load under partial enrichment failures.
2. Existing keys must remain readable during migration.
3. Existing data must not be dropped (before, during, after enrichment).
4. Tenant and sub-tenant isolation must tighten without service outage.
5. Recommendation quality and latency must not regress.

## 3. Guiding Architecture Principles

1. KV is a cache and distribution layer, not the sole authority for critical mutable state.
2. Explicit key contracts beat implicit conventions.
3. Read path should be deterministic, ordered, and observable.
4. Writes should be versioned and promotable, not blind overwrites.
5. Every fallback must declare quality level and provenance.

## 4. Cloudflare Best-Practice Target State

The best Cloudflare product teams typically use:

1. KV for read-mostly caches with strict key contracts and TTL policy.
2. Durable Objects for strongly consistent coordination and idempotent state transitions.
3. Queues for asynchronous enrichment and fan-out tasks.
4. D1 for queryable control-plane metadata and auditability.
5. R2 for larger historical artifacts and snapshots.
6. Workers Analytics Engine or log drains for read-path observability.

Target split for this system:
- KV_ANALYTICS: fast user and tenant cache materialization.
- KV_HISTORY: bounded historical events and rolling snapshots.
- D1: key registry metadata, migration state, parity checks, and contract audit logs.
- DO (new): per-user or per-tenant write coordinator for promotion, idempotency, and lock visibility.
- R2: long-horizon rollups and immutable snapshots.

## 5. Disruption Matrix

## 5.1 Change Classes

Low disruption:
- New registry files, telemetry, schema version fields, additional logs, passive validators.

Medium disruption:
- Dual-write, dual-read order changes, enriched metadata validation, new migration shims.

High disruption:
- Key canonicalization cutover, removing legacy fallbacks, introducing strict scope guardrails.

## 5.2 Risk by Workstream

1. Key registry and schema wrappers: low
2. Read-path observability and provenance headers: low
3. Dual-read and dual-write: medium
4. Precompute variant enforcement across all consumers: medium
5. Enrichment state machine and promotion semantics: medium-high
6. Legacy fallback removal in shared modules: high
7. DO-based write coordination: medium-high
8. Full strict isolation mode defaults for white-label: high

## 6. Full Implementation Plan

## Phase 0: Baseline and Freeze (0.5 week)

Goals:
- Establish baseline performance and correctness before migration.

Tasks:
1. Capture baseline metrics:
   - /my render latency (p50, p95)
   - /api/my/recommendations cache-hit ratio
   - enrichment success/failure rates
   - stale-read occurrences
2. Freeze key naming changes outside this plan.
3. Inventory current key writer ownership in code comments and docs.

Deliverables:
- Baseline report attached to deployment notes.

Exit criteria:
- Baseline captured for one full day cycle.

Disruption:
- Low

## Phase 1: Key Contract Registry and Write Wrappers (1 week)

Goals:
- Make key semantics explicit and centrally managed.

Tasks:
1. Create central key registry module for /my path:
   - canonical key builders
   - schema version constants
   - expected TTL per key family
   - scope type markers: user-scoped, tenant-scoped, session-scoped
2. Add write wrapper utilities:
   - enforce presence of schemaVersion and writtenAt for JSON payload keys
   - enforce expected TTL ranges
   - optional checksum/hash for large payloads
3. Add read wrapper utilities:
   - parse + shape guard
   - provenance extraction
   - error classification: parse_error, schema_mismatch, stale, missing

Deliverables:
- New key contract module
- Read/write wrappers integrated into /my, cockpit-data-api, recommendations-api

Exit criteria:
- All /my writes pass through wrapper utilities.

Disruption:
- Low

## Phase 2: Observability and Provenance (0.5-1 week)

Goals:
- Make read decisions explainable in production.

Tasks:
1. Add structured metadata to key payloads:
   - schemaVersion
   - variantKey (if applicable)
   - source
   - computedAt
   - extractedAt (when relevant)
2. Add response debug metadata in non-sensitive headers/log fields:
   - source tier used (precompute, ranked cache, consolidated+compute)
   - quality tier (full, recomputed, degraded)
3. Add counters:
   - cache_hit_precompute
   - cache_hit_ranked
   - cache_miss_compute
   - fallback_used
   - schema_mismatch

Deliverables:
- Dashboards and alerts for fallback overuse and schema mismatch spikes.

Exit criteria:
- Operators can explain every recommendation response source path.

Disruption:
- Low

## Phase 3: Dual-Read and Dual-Write Migration Framework (1-1.5 weeks)

Goals:
- Migrate safely without losing or orphaning existing data.

Tasks:
1. Introduce canonical v2 key families where needed.
2. Writers perform dual-write:
   - write v2 canonical key
   - write legacy key (temporary)
3. Readers use ordered dual-read:
   - read v2 first
   - fallback to legacy
   - compute only if both miss
4. Record parity metrics:
   - v2_exists
   - legacy_exists
   - payload_equivalent

Deliverables:
- Migration feature flag set for per-endpoint control.

Exit criteria:
- >99% parity over observation window.

Disruption:
- Medium

## Phase 4: Enrichment State Machine and Promotion Semantics (1 week)

Goals:
- Prevent partial writes from becoming user-visible corruption.

Tasks:
1. Add explicit enrichment state key per scope:
   - none, running, ready, degraded, failed
2. During enrichment:
   - write to inflight keys only
   - validate payload contract
   - atomically promote to latest on success
3. Preserve last-known-good snapshot:
   - last-good key for consolidated and precompute artifacts
4. Add promotion guardrails:
   - do not overwrite latest with empty payloads unless explicit invalidation reason

Deliverables:
- State transitions documented and instrumented.

Exit criteria:
- No observed blanking regressions from partial enrichment failures.

Disruption:
- Medium-high

## Phase 5: Scope Isolation Hardening for White-Label (1-2 weeks)

Goals:
- Eliminate accidental cross-tenant reads and key collisions.

Tasks:
1. Standardize key scope model:
   - tenant scope + user scope composition rules
2. Add strict scope validator in read wrappers:
   - reject unscoped fallback when strict mode enabled
3. Gate legacy unscoped fallback with kill-switch and sunset date.
4. Add same-email cross-tenant test cases.

Deliverables:
- Isolation mode policy document and defaults per deployment mode.

Exit criteria:
- No cross-tenant data retrieval in strict test suite.

Disruption:
- High (controlled via flags)

## Phase 6: Precompute and Recommendation Path Determinism (0.5-1 week)

Goals:
- Ensure all recommendation consumers respect variant and freshness contracts.

Tasks:
1. Enforce variant-aware precompute key usage for all read paths.
2. Require precompute compatibility checks before serving cached ranked payload.
3. Add explicit degraded response marker when fallback compute is used.
4. Keep ranked short-cache but include source and variant metadata.

Deliverables:
- Deterministic recommendation source ordering documented in code and docs.

Exit criteria:
- No mismatched site/days recommendations served from precompute cache.

Disruption:
- Medium

## Phase 7: DO Coordination for Writes (optional but recommended, 1-2 weeks)

Goals:
- Improve consistency and idempotency for high-contention write paths.

Tasks:
1. Introduce a lightweight DO coordinator keyed by scope.
2. Route promotion and critical cache writes via coordinator:
   - extraction lock visibility
   - idempotent promotion
   - monotonic version checks
3. Keep existing KV leases as fallback until DO path stabilizes.

Deliverables:
- DO-backed promotion path with rollback switch.

Exit criteria:
- Reduced race-induced anomalies under load testing.

Disruption:
- Medium-high

## Phase 8: Legacy Removal and Final Cutover (0.5-1 week)

Goals:
- Complete migration and remove temporary complexity.

Tasks:
1. Stop legacy writes after parity threshold sustained.
2. Monitor legacy reads for full TTL horizon.
3. Remove legacy read branches and dead keys.
4. Run final cleanup and document key lifecycle.

Deliverables:
- Final architecture runbook and migration closure report.

Exit criteria:
- No legacy key hits over agreed observation window.

Disruption:
- High (done last, with rollback plan)

## 7. Before, During, After Enrichment Safeguards

Before:
1. Validate input scope and contract version.
2. Read latest and last-good snapshots.
3. Set state to running with correlation ID.

During:
1. Write inflight payloads only.
2. Run schema and semantic validation checks.
3. Track stage completion and partial failures.

After:
1. Promote inflight to latest only if valid.
2. Update last-good on successful promotion.
3. Set state to ready or degraded with reason code.

## 8. Testing and Verification Plan

## 8.1 Contract Tests

1. Every key family has schema validation tests.
2. Backward compatibility tests for legacy payload shapes.
3. TTL policy tests for expected expiration behavior.

## 8.2 Flow Tests

1. /my first-load no-cache path.
2. /my cached path with precompute hit.
3. /api/my/recommendations full source order tests.
4. Enrichment failure and recovery without blanking.

## 8.3 Isolation Tests

1. Same email across two tenants never shares data.
2. Strict mode blocks unscoped fallback.
3. Master/sub-tenant behavior matches policy controls.

## 8.4 Chaos/Failure Tests

1. Simulate KV stale reads and partial writes.
2. Simulate AI enrichment timeout and lock contention.
3. Validate last-good rollback serving behavior.

## 9. Rollout Strategy and Feature Flags

Flags:
1. kv_contract_enforced
2. kv_dual_write_enabled
3. kv_dual_read_v2_first
4. enrichment_state_machine_enabled
5. strict_scope_guard_enabled
6. precompute_variant_strict_enabled
7. do_promotion_enabled
8. legacy_fallback_allowed

Rollout order:
1. Enable telemetry first.
2. Enable wrappers in shadow mode.
3. Enable dual-write.
4. Enable dual-read v2-first.
5. Enable enrichment state machine.
6. Enable strict scope guard per tenant cohort.
7. Enable DO coordinator for pilot tenants.
8. Disable legacy fallback and remove dead branches.

## 10. Rollback and Data Safety

Rollback principles:
1. Every phase has a kill switch.
2. Legacy reads remain until cutover confidence is sustained.
3. last-good snapshots allow serving continuity.

Rollback triggers:
1. schema_mismatch spike
2. fallback_used spike
3. p95 latency regression beyond threshold
4. recommendation completeness regression
5. any cross-tenant leakage signal

Rollback actions:
1. revert read order to legacy-first
2. disable strict scope guard for affected cohort
3. disable new writer path and retain dual-write
4. serve last-good snapshots while incident is triaged

## 11. Definition of Done

System is considered hardened when:
1. 100% /my key writes use registry + wrappers.
2. 100% /my read decisions are source-attributed.
3. Variant correctness is enforced for precompute consumers.
4. Enrichment state machine protects against partial overwrite.
5. Strict isolation tests pass for white-label scenarios.
6. Legacy read path removal is completed after safe window.

## 12. Suggested Sequencing and Duration

Estimated timeline:
- Phase 0-2: 2 weeks
- Phase 3-4: 2 to 2.5 weeks
- Phase 5-6: 2 weeks
- Phase 7-8: 1.5 to 3 weeks (depending on DO adoption)

Total:
- 7.5 to 9.5 weeks for full hardening without disruption shortcuts.

## 13. Immediate Next Actions (Week 1)

1. Approve this plan and disruption envelope.
2. Implement Phase 1 key registry and wrappers in /my handlers only.
3. Add Phase 2 provenance metrics and dashboards.
4. Start shadow-mode dual-read instrumentation before any cutover.

## 14. Final Recommendation

Do not pursue a rewrite.
Pursue disciplined, feature-flagged hardening with parity telemetry and staged cutover.

This path protects what works today while removing the exact risks that will hurt long-term white-label scale.
