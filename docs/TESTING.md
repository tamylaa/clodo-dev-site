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

Notes on payloads:
- Test endpoints expect valid JSON bodies when `Content-Type: application/json` is set. Malformed JSON will return a 400 response with an `Invalid JSON` error and a `raw` field containing the received payload (when readable).
- In some development runtimes the `clear` endpoint may not surface malformed request bodies consistently; the E2E scripts tolerate either a 400 for malformed `POST /__test/clear` or a 200 when the clear succeeds without a readable body.

## Quick smoke tests

- npm run test:endpoints  — run quick endpoint checks against a running server
- npm run start-and-test  — start a local dev server, run smoke checks, then stop it

## CI

We recommend adding an E2E job using `npm run test:api-flow` (see `.github/workflows/e2e.yml` in this repo) which installs `wrangler@4` and runs the test in a single job.

## D1 Harness Fallback (Windows)

- Some corporate Windows machines block `workerd.exe` via Application Control policy.
- Credit/policy D1 test harnesses now auto-fallback to in-memory Node SQLite when Miniflare cannot spawn workerd.
- You can force fallback mode explicitly with `TEST_D1_USE_NODE_SQLITE=true`.

---
