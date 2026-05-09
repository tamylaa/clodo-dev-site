# Production-Safe Definition

> Canonical reference for what "production-safe" means in the visibility-analytics codebase.

## Core Criteria

A change is considered **production-safe** when it satisfies ALL of the following:

### 1. Feature-Flagged (Safe Rollout)

- New behaviour is gated behind a `FF_*` flag that **defaults to `"false"`** (OFF).
- The flag can be toggled via `wrangler secret put` without a code deploy.
- A one-command rollback path exists (set flag back to `"false"`).

### 2. Non-Breaking (Backward Compatible)

- Existing API response shapes are preserved. New fields may be added; existing fields are
  not renamed or removed.
- Database migrations are **additive only**: `ALTER TABLE ADD COLUMN`, `CREATE TABLE IF NOT EXISTS`.
  No `DROP`, `RENAME`, or destructive DDL.
- KV key formats are stable. If key structure changes, the old format is read-compatible.

### 3. Failure-Isolated

- A failure in the new code path does not crash the worker or block unrelated requests.
- Financial operations (credit debit, billing) **never** silently swallow errors.
  Failures return explicit error codes (`DB_ERROR`, `INSUFFICIENT_CREDITS`) and are logged.
- Durable Object unavailability falls back to D1 or returns a retryable error — never silent success.

### 4. Observable

- Structured log events are emitted for all state-changing operations.
- Scheduled jobs log `start` and `complete` with duration.
- AI calls log model, tokens, cost, and latency.
- No stray `console.log` — all logging uses the structured logger (`createLogger` / `toStructuredConsole`).

### 5. Tested

- Unit tests cover the new code path (Vitest).
- Integration tests cover the flag-on and flag-off behaviour.
- Credit-affecting changes pass the concurrency harness (`npm run test:credit-concurrency`).
- DO migrations pass the migration gate suite (`npm run test:do-migration-gate`).

### 6. Reviewed

- PR template checklist is completed (`.github/PULL_REQUEST_TEMPLATE.md`).
- CI pipeline passes: lint, format, type-check, tests, DO migration gate, integration gate.
- Migration files have unique, sequential version numbers.

## Anti-Patterns (NOT Production-Safe)

| Pattern | Why it's Unsafe |
|---------|----------------|
| Flag defaults to `"true"` on first deploy | No rollback window; all users hit new behaviour immediately |
| `console.log` for financial events | Unstructured, not queryable, drops context |
| Missing `catch` on credit debit | Silent overdraft or double-charge |
| Destructive DDL in migration | Cannot roll back without data loss |
| KV as sole authority for credits | Eventually consistent; may allow double-spend |
