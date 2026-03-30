## What This Module Does

Consolidates multi-source analytics data into unified records, applying normalization and business rules used by the dashboard and AI scoring. It is the critical data path that determines recommendation accuracy and downstream insights.

## Rules for Editing Here

- Never change normalization weights or rules without a corresponding update in the `src/analysis/` and `src/feedback/` modules and regression tests.
- Always preserve datetime rounding and timezone behavior to match existing metrics snapshots (look for `Date` logic in this module).
- Dependencies: `src/extractors`, `src/storage`, `src/database`, `src/analysis`.

## Before You Edit Checklist

- Validate the input schema expectations from upstream extractors.
- Add a regression test for any changed transformation rule.
- Run `npm run test` to confirm no behavioral drift in KPI outputs.

## Tests to Run After Any Change

- `npm run test -- --run tests/unit/multi-source-consolidation.test.mjs`
- `npm run test:e2e` optionally for end-to-end consolidation validation
- `npm run lint`
- Verify test file exists: `tests/unit/multi-source-consolidation.test.mjs`
