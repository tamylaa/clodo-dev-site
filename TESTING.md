# Testing & E2E Guide

This project includes E2E and integration tests that exercise the worker locally using `wrangler dev`.

## Local E2E (manual reliable run)

Prerequisites:
- Node 18+
- `npm ci`
- `npx wrangler` available (we recommend `wrangler@4` in CI)

Run the reliable manual E2E test:

1. npm run test:api-flow

This script starts a local `wrangler dev` instance, seeds test recommendations, runs the action flow (view → act → complete → measure), and exits with a non-zero code on failure.

Notes:
- During development you may see a warning about an older `wrangler` version; for CI stability we install `wrangler@4` in the workflow.
- The E2E test uses dev-only endpoints (`/__test/seed`, `/__test/measure`, `/__test/clear`) and respects a `TEST_KEY` if configured in the environment.

## Quick smoke tests

- npm run test:endpoints  — run quick endpoint checks against a running server
- npm run start-and-test  — start a local dev server, run smoke checks, then stop it

## CI

We recommend adding an E2E job using `npm run test:api-flow` (see `.github/workflows/e2e.yml` in this repo) which installs `wrangler@4` and runs the test in a single job.

---
