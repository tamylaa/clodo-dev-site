# Klaros No-Circular-Reference Policy

Date: 2026-05-13

## Goal

Prevent unnecessary runtime circular coupling between services while keeping the closed loop intact.

The system is intentionally loop-shaped over time, but the synchronous call graph must remain directional.

## Directional Runtime Topology

Allowed synchronous flow:

1. visibility-analytics -> visibility-marketing
2. visibility-marketing -> matrikz
3. visibility-marketing -> skrip
4. skrip -> visibility-marketing (signed outcomes)
5. visibility-marketing -> matrikz (feedback ingestion)
6. visibility-analytics reads proof snapshots from its own data plane for UI rendering

Disallowed direct runtime edges from visibility-analytics:

1. visibility-analytics -> matrikz
2. visibility-analytics -> skrip

Disallowed callback edges:

1. matrikz -> visibility-analytics (direct synchronous callback)
2. skrip -> visibility-analytics (direct synchronous callback)

## Why This Avoids Circular References

The loop remains causal and observable, but not tightly coupled:

1. Decision and learning stay canonical in matrikz.
2. Orchestration and dispatch stay canonical in visibility-marketing.
3. visibility-analytics remains a signal and proof surface, not a dispatcher.
4. Outcome and learning signals return through contracts/events, not direct same-request callbacks.

This preserves clean ownership boundaries and avoids bidirectional runtime dependencies.

## Enforced Guardrail In This Repository

This repo includes a CI gate:

- npm run ci:klaros:runtime-boundary

The gate fails if source code introduces direct visibility-analytics runtime calls to growth-agent or matrikz patterns (for example direct service binding or direct fetch URL routing).

The readiness flow runs this automatically via:

- npm run klaros:readiness

## Change Rule

If a new requirement appears to need visibility-analytics -> matrikz direct calls, implement a visibility-marketing adapter endpoint instead. Keep the adapter thin and contract-driven.
