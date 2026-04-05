## Summary

<!-- Brief description of what this PR does -->

## Checklist

### Feature Flags
- [ ] Any new feature flags default to `"false"` (safe rollout)
- [ ] Existing flag defaults unchanged unless explicitly approved
- [ ] Flag removed after migration is complete and verified

### Migrations
- [ ] Migration file has a unique, sequential version number (no duplicates)
- [ ] Migration is backward-compatible (additive only, no destructive DDL)
- [ ] `ON DELETE` behaviour specified for all new foreign keys
- [ ] Tested with `wrangler d1 migrations apply --dry-run`

### Security
- [ ] No credentials, API keys, or secrets in code or config
- [ ] Bearer-only auth on sensitive endpoints (no session fallback)
- [ ] Input validation at system boundaries

### Observability
- [ ] No stray `console.log` — use structured logger
- [ ] Financial operations emit audit events (`credit_consumed`, `credit_added`, etc.)
- [ ] Scheduled jobs log start/complete with duration

### Testing
- [ ] Unit tests added/updated for changed logic
- [ ] Integration tests pass locally (`npm test`)
- [ ] E2E impact assessed (new endpoints registered in Playwright suite if applicable)

### Deployment
- [ ] `npm run lint` passes
- [ ] `npm run format:check` passes
- [ ] `npm run type-check` passes
- [ ] Runbook updated if operational behaviour changed

### Documentation
- [ ] OpenAPI spec updated for new/modified endpoints
- [ ] ADR created for significant architectural decisions
- [ ] CLAUDE.md updated if project structure changed
