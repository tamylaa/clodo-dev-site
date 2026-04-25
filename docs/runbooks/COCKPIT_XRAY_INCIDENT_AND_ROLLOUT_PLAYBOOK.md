# Cockpit X-Ray Incident and Rollout Playbook

## Purpose

Provide a single operational guide for:

1. diagnosing payload regressions and UX drift in cockpit
2. replaying suspected snapshots through compute/render boundaries
3. safely rolling out provenance and strict payload controls

## Scope

This playbook covers XRAY pipeline boundaries:

- contracts
- compute
- render/stream
- serialize
- persist
- hydrate/recompute (where available)

## Detection Triggers

Open an XRAY incident when any of the following occur:

1. AI narrative quality drops to generic copy after interaction
2. SSR looks correct but client interactions degrade fields
3. payload missing-field telemetry spikes
4. payload schema drift telemetry spikes
5. deterministic fallback rate rises sharply

## First 15 Minutes

1. Confirm scope: tenant-specific or global.
2. Pull latest telemetry snapshot for affected request path.
3. Check boundary-stage progression for gaps.
4. Verify whether issue appears on first paint or after interaction.
5. Capture a snapshot artifact for replay.

## Triage Matrix

| Symptom | Likely boundary | Primary owner |
| --- | --- | --- |
| SSR correct, client wrong | serialize or hydrate/recompute | COCKPIT-FE |
| Missing fields in both SSR and client | contracts or compute | PLAT-DATA |
| AI text generic or stale | AI persist/normalize/provenance | AI-PLAT |
| Unclear root cause | telemetry coverage gap | OBS |

## Replay Procedure

Use snapshot replay utility:

1. Capture input snapshot JSON from incident context.
2. Run `npm run replay:snapshot -- <snapshot.json> --out-html <replay.html>`.
3. Compare replay summary fields:
   - diagnosis template/severity
   - ranked count
   - AI source classification
   - payload schema version
4. Diff replay HTML against observed output to isolate boundary drift.

## Rollback Controls

Use these controls in order:

1. Disable provenance UI flags if user confusion increases.
2. Disable strict bridge behavior if serialization drops required fields.
3. Force deterministic fallback messaging if AI output quality is unstable.
4. Revert to last known-good CI gate baseline if pipeline drift persists.

## Controlled Rollout Plan

### Stage 1: Internal only

1. Enable provenance labels and strict checks for internal users.
2. Track 24h of boundary telemetry.
3. Ensure no increase in payload missing-field alerts.

### Stage 2: Canary tenant cohort

1. Enable features for small tenant cohort.
2. Compare against baseline on key metrics:
   - SSR-client parity failures
   - deterministic fallback rate
   - stale AI content exposure rate
   - support tickets referencing AI quality

### Stage 3: Broad rollout

1. Expand to 25%, 50%, 100% cohorts.
2. Hold each stage until metrics remain within threshold for 24h.

## Recommended Thresholds

| Metric | Target | Alert threshold |
| --- | --- | --- |
| SSR-client parity failures | 0 critical | >0 critical per hour |
| Payload missing-field events | low single digits | >5x baseline |
| Schema drift events | near zero | >2x baseline |
| Deterministic fallback rate | controlled and explainable | sustained >20% of AI requests |
| Stale AI display rate | low | sustained >15% |

## Communication Template

When incident is open:

1. State affected surfaces and tenant scope.
2. State whether deterministic fallback is active.
3. Provide ETA for next update.
4. Provide mitigation currently in place.

When resolved:

1. State root boundary (contracts, compute, render, serialize, persist, hydrate).
2. State fix implemented and guardrail added.
3. Link regression test and CI gate evidence.

## Post-Incident Checklist

1. Add or tighten regression tests for failed boundary.
2. Add/update telemetry fields if diagnosis took too long.
3. Update fallback copy if trust messaging was unclear.
4. Update sprint board ticket state.
