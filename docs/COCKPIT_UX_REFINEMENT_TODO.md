# Cockpit UX Refinement TODO

Goal: reduce cognitive load while preserving perceived value density by making every visible block simple, actionable, and white-label-safe.

## Phase 1: Foundations
- [x] Centralize UX thresholds and interaction timings in config constants.
- [x] Move new user-facing copy to i18n keys.
- [x] Keep copy white-label-safe and avoid vendor-locked phrasing.

## Phase 2: Pulse Actionability
- [x] Add actionable stale-data warning CTA (refresh now).
- [x] Add explicit 28-day readiness helper under period toggle.
- [x] Keep period controls visible while clarifying unlock requirements.

## Phase 3: Explore Clarity
- [x] Improve visitors empty state messaging (no silent dash-only state).
- [x] Add direct CTA when visitor source data is missing.
- [x] Replace ambiguous keyword CTA copy with explicit action-plan wording.
- [x] Reorder Explore to show value before roadmap/upsell guidance.
- [x] Tighten top intro copy while retaining context.

## Phase 4: Action Flow Usability
- [x] Improve mission tab defaults when Top Priorities is exhausted.
- [x] Add debounced search handling for smooth filtering.

## Phase 5: Header and Status Trust
- [x] Make AI offline indicator actionable with guidance.
- [x] Keep nav labels stable but add action-oriented semantics/tooltips.

## Phase 6: Hygiene and Observability
- [x] Silence deprecated full-list console noise in normal operation.
- [x] Add delegated-action telemetry hook for UI action analytics.

## Phase 7: Validation
- [x] Run targeted unit tests for changed modules.
- [x] Run targeted e2e cockpit suites.
