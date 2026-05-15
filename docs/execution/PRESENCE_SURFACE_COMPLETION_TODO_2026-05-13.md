# Presence Surface Completion Todo (2026-05-13)

Purpose: finish and harden presence surface scoring and drilldown UX with clarity-first presentation, low-noise defaults, and confidence-aware scoring behavior.

## Principles Applied
- Clarity over density: show the most important status first, keep advanced options collapsible.
- Evidence-weighted scoring: verified/API-backed proof gets full credit; pending/failed proof receives reduced confidence weighting.
- Non-blocking verification: URL proof checks run asynchronously and persist when complete.
- Safe suggestions: prefill candidates are deduplicated, channel-diverse, and same-host aware.
- Fail-open UX: save immediately, then verify in background with visible status updates.

## Execution Checklist
- [x] Add verification summary data model to presence checklist payload.
- [x] Include coverage, host diversity, and confidence weight metadata for each surface.
- [x] Keep a simple next-action hint for incomplete or degraded surfaces.
- [x] Harden async URL verification with bounded concurrency.
- [x] Preserve SSRF guard and private-host protections in probe flow.
- [x] Apply confidence weighting to presence factor scoring (beyond raw status contribution).
- [x] Surface confidence weighting details in scoring components/audit notes.
- [x] Extend presence drilldown opportunities for pending-proof/confidence recovery actions.
- [x] Declutter drilldown checklist form: one primary input visible by default, additional fields collapsed.
- [x] Upgrade badge presentation: setup, verification progress, and confidence badge.
- [x] Add and update focused unit tests for scoring, drilldown payload, and opportunities.
- [x] Run focused validation suite and confirm pass.

## Acceptance Criteria
- Presence factor score reflects confidence-weighted evidence quality.
- Presence checklist payload exposes verificationSummary object with stable numeric fields.
- Distribution surface upserts queue async verification and complete without blocking response path.
- Drilldown checklist remains readable on desktop and mobile with reduced visual clutter.
- No regressions in presence/scoring/cockpit unit tests.

## Verification Run
- Command: npx vitest run tests/unit/distribution-surfaces-api.test.mjs tests/unit/scoring-audit-api.test.mjs tests/unit/scoring-engine.test.mjs tests/unit/audit-trail.test.mjs tests/unit/cockpit-html.test.mjs
- Result: 5 files passed, 144 tests passed.
