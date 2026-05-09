# Cockpit X-Ray Improvement Todo List

## Goal

Move current bad and ugly failure modes into best-state behavior across payload quality, UX consistency, determinism, AI enrichment safety, and persistence transparency.

Sprint board: [docs/COCKPIT_XRAY_SPRINT_BOARD.md](COCKPIT_XRAY_SPRINT_BOARD.md)
Incident and rollout playbook: [docs/runbooks/COCKPIT_XRAY_INCIDENT_AND_ROLLOUT_PLAYBOOK.md](runbooks/COCKPIT_XRAY_INCIDENT_AND_ROLLOUT_PLAYBOOK.md)

## Success Definition

- No critical payload family regresses between SSR first paint and client interactions.
- AI-enriched content is transparent, fresh, and safely degradable.
- Field-level provenance is available for debugging and trust UX.
- Boundary tests catch field drop, naming drift, and recompute drift before deployment.

## Workstream 1: Canonical Payload Contract Hardening

Priority: P0

- [ ] Define canonical payload schemas for diagnosis, aiForecasts, ranked, sessionState, siteHealth.
- [ ] Add a shared payload field registry and remove parallel ad-hoc field naming.
- [ ] Introduce strict mapping helpers for any field rename, with deprecation warnings.
- [ ] Add schema validation at compute boundary before render object assembly.
- [ ] Add schema validation at client bridge output before serialization.

Exit criteria:

- One canonical field source of truth exists for critical families.
- No unresolved field aliases remain in cockpit rendering path.

## Workstream 2: SSR to Client Parity and Drift Elimination

Priority: P0

- [ ] Build an SSR versus client payload parity matrix for critical fields.
- [ ] Mark each critical field as SSR-required, client-required, or SSR-only by design.
- [ ] Add automated parity tests asserting required fields survive buildClientDataJSON.
- [ ] Add period-toggle parity tests ensuring no summary/severity drift after switch.
- [ ] Add failure messages that identify producer, bridge, and consumer boundaries.

Exit criteria:

- Required fields are parity-tested and enforced.
- Known period toggle copy drift paths are covered by tests.

## Workstream 3: AI Round-Trip Reliability and Trust Safety

Priority: P0

- [ ] Define AI request and response envelopes with explicit version and source tags.
- [ ] Preserve raw validated AI response alongside normalized display payload.
- [ ] Add deterministic fallback output templates per AI feature and error category.
- [ ] Add freshness metadata and staleness handling for persisted AI summaries.
- [ ] Add UI provenance labels for AI-derived sections and fallback states.

Exit criteria:

- AI content can always degrade to clear deterministic messaging.
- UI can indicate whether content is AI-derived, deterministic fallback, or stale cache.

## Workstream 4: Persistence Provenance and Replayability

Priority: P1

- [ ] Add provenance stamps to persisted records: source, generatedAt, schemaVersion, tenantScope.
- [ ] Add read-path consistency checks between tenant-scoped KV and render inputs.
- [ ] Add stale-data policy with explicit TTL behavior by payload family.
- [ ] Add replay tooling for boundary debugging from persisted snapshots.
- [ ] Add runbook for cache invalidation and forced refresh during incident response.

Exit criteria:

- Any rendered value can be traced to compute, AI, or persisted source.
- Teams can replay suspected bad payloads through the same render path.

## Workstream 5: UX Integrity for Narrative Surfaces

Priority: P1

- [ ] Create a narrative integrity checklist for headline, subline, severity, lede, and action copy.
- [ ] Prevent compressed fallback copy from replacing richer SSR text unless explicitly required.
- [ ] Add minimum richness checks for narrative strings before client patch operations.
- [ ] Add user-facing confidence and recency hints where narrative is AI-influenced.
- [ ] Add copy-safe fallback language library for outage and stale-data states.

Exit criteria:

- Pulse narrative maintains quality across first paint and subsequent interactions.
- Degraded states stay clear, human, and trust-safe.

## Workstream 6: Observability and Guardrails

Priority: P0

- [ ] Emit boundary telemetry events for produce, persist, serialize, hydrate, recompute.
- [ ] Emit missing-field telemetry with payload family, field key, and boundary stage.
- [ ] Emit schema-drift telemetry for renamed and unknown fields.
- [ ] Create dashboards for SSR-client parity failures and AI fallback frequency.
- [ ] Add pre-release quality gates that fail on parity regressions.

Exit criteria:

- Payload drop points are visible without ad-hoc log digging.
- Release process blocks known regression classes automatically.

## Workstream 7: Test Strategy Upgrade

Priority: P0

- [ ] Expand unit tests for all critical payload family producers and consumers.
- [ ] Add integration tests for full compute-to-SSR-to-client handoff.
- [ ] Add contract tests for AI envelopes and normalization paths.
- [ ] Add golden snapshot tests for narrative surfaces across period modes.
- [ ] Add chaos tests for AI unavailability, stale cache, and partial payloads.

Exit criteria:

- Critical user-facing payload paths are test-covered end-to-end.
- High-risk regressions fail in CI before reaching users.

## Workstream 8: Rollout and Risk Control

Priority: P1

- [ ] Release parity and provenance features behind flags.
- [ ] Gradually enable for internal users, then a controlled tenant cohort.
- [ ] Compare baseline and rollout metrics for narrative quality and incident volume.
- [ ] Keep a rollback switch for stricter client bridge if drift is detected.
- [ ] Publish operational playbook for support and engineering handoff.

Exit criteria:

- Improvements ship safely with measurable UX gains.
- Rollback and incident handling are documented and tested.

## Best Good Bad Ugly Conversion Map

### Best

Target state:

- Deterministic truth model is canonical.
- AI enrichment is additive, validated, and transparent.
- SSR and client interactions stay behaviorally aligned.

### Good

Current strengths to retain:

- Layered architecture and AI contract validation.
- Existing non-fatal fallback behavior and tenant-scoped persistence patterns.

### Bad

Current pain to eliminate:

- SSR-to-client payload thinning on critical fields.
- Client recompute overwrite of richer SSR narrative.
- Field-name drift across producers and consumers.

### Ugly

Current trust risks to neutralize:

- Opaque AI provenance and stale-summary ambiguity.
- Irreversible semantic compression of AI and narrative payloads.
- Poor explainability of where value came from and why it changed.

## 30-60-90 Execution Slice

### First 30 days

- [ ] Complete payload schemas and field registry for critical families.
- [ ] Add SSR-client parity tests and period-toggle drift tests.
- [ ] Add boundary telemetry for missing fields.

### By 60 days

- [ ] Add AI provenance and freshness indicators in UI.
- [ ] Preserve raw plus normalized AI payload storage paths.
- [ ] Deploy parity gates in CI for core cockpit flows.

### By 90 days

- [ ] Roll out replay tooling and incident runbook.
- [ ] Complete chaos and integration coverage for AI and persistence degradation.
- [ ] Reach target SLO for parity failures and narrative regression rate.

## Suggested Ownership Model

- Platform data processing owner: canonical schemas, compute boundary validation.
- Cockpit presentation owner: SSR-client parity, narrative integrity, client recompute safety.
- AI platform owner: envelope contracts, fallback templates, provenance strategy.
- Observability owner: boundary telemetry, dashboards, alerting and gates.
- QA owner: contract, integration, and regression suites.
