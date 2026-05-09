# Cockpit X-Ray Sprint Board

## Scope

This board converts the x-ray improvement backlog into sprint-ready execution tickets with:

- ticket IDs
- owner placeholders
- effort points
- dependencies
- done-definition per ticket

Reference backlog: [docs/COCKPIT_XRAY_IMPROVEMENT_TODOLIST.md](COCKPIT_XRAY_IMPROVEMENT_TODOLIST.md)

## Owner Key

- `PLAT-DATA` - Data processing and contracts
- `COCKPIT-FE` - Cockpit rendering and client behavior
- `AI-PLAT` - AI integration and fallback behavior
- `OBS` - Observability and release gates
- `QA` - Test architecture and regression coverage

## Priority Bands

- `P0` - Must complete to stop bad and ugly regressions
- `P1` - Hardening and trust improvements
- `P2` - Operational scale and polish

## Sprint 1: Contract and Parity Foundation (P0)

| ID | Priority | Ticket | Owner | Points | Dependencies | Done Definition |
| --- | --- | --- | --- | --- | --- | --- |
| XRAY-001 | P0 | Define canonical schema set for diagnosis, aiForecasts, ranked, sessionState, siteHealth | PLAT-DATA | 8 | None | Schema artifacts checked in; validation helpers available and documented |
| XRAY-002 | P0 | Create shared critical-field registry and alias map | PLAT-DATA | 5 | XRAY-001 | Registry is used by compute and serializers; alias usage is logged |
| XRAY-003 | P0 | Add compute-boundary schema validation before canonical object assembly | PLAT-DATA | 5 | XRAY-001 | Validation runs in non-prod and prod-safe mode; failures include field path |
| XRAY-004 | P0 | Build SSR to client parity matrix for critical fields | COCKPIT-FE | 3 | XRAY-001, XRAY-002 | Matrix committed and approved by PLAT-DATA + COCKPIT-FE |
| XRAY-005 | P0 | Add parity unit tests for buildClientDataJSON critical fields | QA | 5 | XRAY-004 | CI fails on missing required fields; failure output includes payload family |
| XRAY-006 | P0 | Add period-toggle drift tests for headline, subline, severity and key narrative fields | QA | 5 | XRAY-004 | CI fails if interaction state diverges from SSR baseline |

## Sprint 2: AI Trust and UX Integrity (P0/P1)

| ID | Priority | Ticket | Owner | Points | Dependencies | Done Definition |
| --- | --- | --- | --- | --- | --- | --- |
| XRAY-007 | P0 | Introduce AI request/response envelope version + source tags | AI-PLAT | 5 | XRAY-001 | All ai-engine entry points attach version and source metadata |
| XRAY-008 | P0 | Persist raw validated AI payload alongside normalized display payload | AI-PLAT | 8 | XRAY-007 | Raw + normalized records are both available and schema-validated |
| XRAY-009 | P0 | Implement deterministic fallback templates per AI feature and error class | AI-PLAT | 5 | XRAY-007 | Fallback outputs exist for timeout, unavailable, invalid response, stale-cache |
| XRAY-010 | P1 | Add narrative minimum-richness guards before client patch overwrite | COCKPIT-FE | 5 | XRAY-006, XRAY-009 | Client patch refuses low-quality overwrite and logs reason |
| XRAY-011 | P1 | Add UI provenance + freshness indicators for AI-influenced narrative sections | COCKPIT-FE | 8 | XRAY-008, XRAY-009 | User sees source state (AI/fallback/cache) and freshness timestamp |
| XRAY-012 | P1 | Build copy-safe fallback message library for degraded AI and stale data states | COCKPIT-FE | 3 | XRAY-009 | Library integrated in narrative and AI surfaces; no generic placeholder text remains |

## Sprint 3: Persistence and Observability Hardening (P0/P1)

| ID | Priority | Ticket | Owner | Points | Dependencies | Done Definition |
| --- | --- | --- | --- | --- | --- | --- |
| XRAY-013 | P0 | Emit boundary telemetry for produce, persist, serialize, hydrate, recompute stages | OBS | 8 | XRAY-003, XRAY-005 | Events available with payload family, boundary, and request correlation |
| XRAY-014 | P0 | Emit missing-field and schema-drift telemetry | OBS | 5 | XRAY-013 | Dashboards show top missing keys and drift incidents by boundary |
| XRAY-015 | P1 | Add persisted record provenance stamps (source, generatedAt, schemaVersion, tenantScope) | PLAT-DATA | 5 | XRAY-001, XRAY-008 | Persisted payloads include provenance fields and are queryable |
| XRAY-016 | P1 | Implement stale-data policy by payload family and route | PLAT-DATA | 5 | XRAY-015 | TTL policy documented and enforced; stale states are explicit |
| XRAY-017 | P1 | Build render replay utility from persisted snapshots for incident debugging | PLAT-DATA | 8 | XRAY-015, XRAY-016 | Team can replay snapshots through compute/render pipeline in non-prod |

## Sprint 4: Release Gates and Rollout Safety (P1/P2)

| ID | Priority | Ticket | Owner | Points | Dependencies | Done Definition |
| --- | --- | --- | --- | --- | --- | --- |
| XRAY-018 | P1 | Add CI quality gates for parity regressions and drift thresholds | OBS | 5 | XRAY-005, XRAY-006, XRAY-014 | Release blocks when thresholds are exceeded |
| XRAY-019 | P1 | Add feature flags for provenance UI and strict bridge mode rollout | COCKPIT-FE | 3 | XRAY-011, XRAY-018 | Flags support staged rollout and immediate rollback |
| XRAY-020 | P2 | Run controlled tenant rollout with baseline versus post metrics | OBS | 5 | XRAY-019 | Improvement report published with pass/fail criteria |
| XRAY-021 | P2 | Publish support and incident playbook for x-ray payload failures | QA | 3 | XRAY-017, XRAY-020 | Playbook approved and linked in operations docs |

## Cross-Ticket Done Criteria

- Tests added where behavior changes.
- No silent fallback that hides provenance.
- All new fields documented in canonical schemas.
- Telemetry includes payload family and boundary stage.
- Rollback path documented for each release-facing feature.

## Initial Assignment Template

Use this starter mapping when creating tickets in your tracker:

1. `PLAT-DATA`: XRAY-001, XRAY-002, XRAY-003, XRAY-015, XRAY-016, XRAY-017
2. `COCKPIT-FE`: XRAY-004, XRAY-010, XRAY-011, XRAY-012, XRAY-019
3. `AI-PLAT`: XRAY-007, XRAY-008, XRAY-009
4. `OBS`: XRAY-013, XRAY-014, XRAY-018, XRAY-020
5. `QA`: XRAY-005, XRAY-006, XRAY-021

## Suggested Sequencing

1. Complete XRAY-001 through XRAY-006 before shipping new narrative behavior.
2. Complete XRAY-007 through XRAY-012 before expanding AI-driven UX surfaces.
3. Complete XRAY-013 through XRAY-018 before broad rollout.
4. Complete XRAY-019 through XRAY-021 for scale and operational safety.

## Implementation Status Snapshot

Completed in current implementation pass:

1. XRAY-001: Canonical schema set introduced in `payload-contracts.mjs` for critical families.
2. XRAY-003: Compute-boundary canonical payload normalization and missing-family capture added.
3. XRAY-005: Client bridge parity assertions implemented via required field checks + tests.
4. XRAY-006: Existing period-toggle summary sync coverage preserved and validated in targeted run.
5. XRAY-007: AI envelope metadata added on forecast/chat round-trip payloads.
6. XRAY-008: User AI enrichment now persists raw response plus normalized summary/recommendations in a stable read shape.
7. XRAY-011: AI view now renders provenance/freshness chips for forecast/briefing surfaces.
8. XRAY-014: Payload missing-field and schema-drift telemetry issue kinds added and emitted at client bridge boundary.
9. XRAY-009: Deterministic fallback templates now persist actionable AI fallback payloads when enrichment fails.
10. XRAY-013: Boundary-stage telemetry markers added across contracts, compute, render/stream, and serialization stages.
11. XRAY-017: Snapshot replay utility added via `scripts/replay-cockpit-snapshot.mjs`.
12. XRAY-018: CI x-ray gate script added and wired into `.github/workflows/test.yml`.
13. XRAY-021: Incident and rollout playbook added at `docs/runbooks/COCKPIT_XRAY_INCIDENT_AND_ROLLOUT_PLAYBOOK.md`.

Partially completed in current pass:

1. XRAY-002: Shared critical field registry added for payload families; deprecation mapping not yet implemented.
2. XRAY-010: Narrative trust/safety improved for AI sections via provenance labeling, but minimum-richness guarding is not yet fully centralized for all client patch paths.
3. XRAY-013: Stage telemetry exists for contracts/compute/render/stream/serialize; persist/hydrate/recompute checkpoints still need full structured coverage.
4. XRAY-016: Stale policy introduced for AI result family with freshness normalization; broader family-by-family policy enforcement still pending.
5. XRAY-015: Provenance stamps added for user AI result and AI status records; remaining persisted families still need stamping.

Not yet started in code:

1. XRAY-012
2. XRAY-019 and XRAY-020
