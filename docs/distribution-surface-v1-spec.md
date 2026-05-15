# Distribution Surface V1 Spec

## Scope (Phase-Gated)

This is a vertical slice, not full platform rollout.

- Phase 1: Copilot module + deterministic scoring + AI discovery inbox using existing payload fields.
- Phase 2: Persisted registry CRUD + URL/API validation and scheduled monitoring jobs.
- Phase 3: Cross-pollination recommendations and message quality scoring loop.

## Product Objective

Turn cockpit from passive observation into an execution loop:

1. Create distribution points.
2. Monitor each point deterministically.
3. Evaluate message quality and consistency.
4. Discover non-standard opportunities non-deterministically.
5. Cross-pollinate winning messaging and track lift.

## Data Model (V1)

`distributionSurfaceRegistry[]`

Each entry:

- `id`: string (matches known category id)
- `status`: enum `not_active | partial | active`
- `pageUrlCount`: number
- `apiConnectedCount`: number
- `lastAuditedAt`: ISO string
- `updatedAt`: ISO string
- `trackedPages[]` (future phase):
  - `url`: string
  - `channel`: string
  - `apiAvailable`: boolean
  - `lastCheckedAt`: ISO string
  - `messageSummary`: string
  - `ctaSummary`: string

Suggested known ids:

- `information_presence`
- `discovery_presence`
- `visual_content_presence`
- `conversational_presence`
- `reputational_presence`
- `transactional_presence`

## Deterministic Engine (V1)

For each registry entry:

- Status rule:
  - `active`: sufficient tracked pages and freshness under threshold.
  - `partial`: at least one tracked point but missing API/freshness/completeness.
  - `not_active`: no tracked points.
- Monitoring readiness line:
  - API-connected if `apiConnectedCount > 0`
  - Crawl-only if `pageUrlCount > 0 && apiConnectedCount == 0`
  - No monitoring if both are zero.

## Non-Deterministic Engine (V1)

Use AI opportunity stream (`aiForecasts.opportunities`) as discovery inbox.

- Show top 1-3 opportunities.
- If none, show fallback prompt to discover one non-standard surface this week.
- Phase 2 adds confidence score and one-click "adopt to registry".

## UI Module Contract (Copilot)

Section: `Distribution Surface Registry`

- Six standard cards (the canonical catalog).
- Per card:
  - category name, force (`Distribution/Amplification/Qualification`)
  - channel examples
  - status badge (`Not active/Partial/Active`)
  - deterministic monitor readiness line
  - last review timestamp
- Discovery Inbox:
  - non-deterministic opportunities
  - single behavioral prompt for update + cross-pollination.

## API / Payload Contract Notes

- V1 can render safely when `distributionSurfaceRegistry` is absent.
- In absence of data, all statuses resolve to `Not active` and prompts remain actionable.
- Backward compatible with current payload schema.

## Anti-Scope-Creep Guardrails

- Do not implement crawling/orchestration in this phase.
- Do not build channel-specific analytics adapters in this phase.
- Do not add ranking/attribution model changes in this phase.
- Only ship UI shell + deterministic interpretation + AI discovery feed integration.

## Next Implementation Step

Add `/api/my/distribution-surfaces` with read/write support and validate against a zod schema before persistence.
