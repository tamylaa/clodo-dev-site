## What This Module Does

Contains the pricing engine and billing logic for plans/credits, minimum amounts, and integration points with payment providers (Stripe/Razorpay via external script duties). It computes invoice amounts and handles currency/sanity checks.

## Rules for Editing Here

- Never change minimum amount validation without adding explicit checks for Razorpay minimum unit enforcement (see audit bug in `AUDIT_REPORT_2025-01-28.md`).
- Always keep `price-per-point` and credit calculations consistent with `src/platforms` and `src/tenancy` guard rails.
- Dependencies: `src/platform/` metering, `src/workers` billing endpoints, `migrations/` billing schema.

## Before You Edit Checklist

- Read payment-edge issue in `AUDIT_REPORT_2025-01-28.md` about `minAmount` enforcement.
- Validate approximate total calculation with sample data before pushing.
- Ensure any feature flag behavior is covered by `src/ai/feature-flags.mjs` if relevant.

## Tests to Run After Any Change

- `npm test -- --run tests/unit/pricing-engine.test.mjs`
- `npm run lint`
- `npm run test:e2e` (billing path in e2e suite)
- Verify test file exists: `tests/unit/pricing-engine.test.mjs`
