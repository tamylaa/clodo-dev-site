# Billing and Event Contract Notes — 2026-04-10

## Platform event contract
Source: `src/platform/event-bus.mjs`

- `PLATFORM_EVENTS` contains the **canonical internal event names** used for persistence, replay, scoring, and analytics joins.
- External/public labels may be remapped through `resolvePublicEventName()` in the communications layer.
- **Guideline:** avoid in-place renames for existing event types; add a new versioned event name when semantics change.

## Downstream invoice artifact contract
Source: `src/tenancy/invoice-artifact-service.mjs`

- The service generates downloadable `json`, `csv`, and lightweight `pdf` artifacts for reseller invoice exports.
- These artifacts are intended for **partner reconciliation, review, and operational handoff**.
- They should be treated as **export artifacts**, not as a guaranteed substitute for jurisdiction-specific tax/compliance invoicing unless a downstream finance system validates and enriches them.

## Follow-up recommendation
- If compliance-grade invoicing becomes a release requirement, route export generation through a dedicated finance/compliance adapter and keep the current artifact bundle as the operator-friendly preview/download layer.
