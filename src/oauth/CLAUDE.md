## What This Module Does

Handles OAuth flows (Google, Microsoft), callback routing, token encryption/storage, audit logging, and admin diagnostics. It creates/validates user sessions, writes tokens into KV, and ensures secure token lifecycle within the worker.

## Rules for Editing Here

- Never modify token expiry logic, encryption key usage, or VK key paths without updating tests and regression docs.
- Always preserve `OAUTH_ENCRYPTION_KEY` and `AI_ENGINE_TOKEN` handling as environment-only; do not hardcode secrets.
- Check `src/oauth/oauth-callback-router.mjs` for XSS safety and `escapeJsString` usage (critical path noted in XSS audit).
- Dependencies: `src/workers` routes, `src/database` user store, KV namespace bindings, `src/monitoring/error-monitor.mjs`.

## Before You Edit Checklist

- Confirm supported providers (Google/Microsoft) and required OAuth scopes in `src/oauth/google-oauth-handler.mjs`.
- Run `npm test -- --run src/oauth` (or matching vitest path) to ensure auth tests pass.
- Validate no secrets are present in code (use `scripts/check-secrets.mjs`).
- Check for race conditions with KV writes in `token-manager.mjs`.

## Tests to Run After Any Change

- `npm run test -- --run tests/e2e/oauth.spec.mjs`
- `npm run test` (full suite) for integration coverage
- `npm run lint`
- Verify test file exists: `tests/e2e/oauth.spec.mjs`
