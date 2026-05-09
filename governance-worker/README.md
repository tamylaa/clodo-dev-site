# visibility-governance

Standalone governance control-plane worker scaffold hosted temporarily inside visibility-analytics at governance-worker/.

## What this provides
- Policy registry CRUD
- Authority graph APIs
- Decision APIs for outbound/enrollment/simulation
- Replay endpoints
- Cache invalidation endpoint
- Health and readiness endpoints
- Signed decision token issue and verify
- D1 schema migrations and baseline tests

## Local usage
1. Configure D1 and KV IDs in config/wrangler.toml.
2. Set secrets:
   - INTERNAL_SECRET
   - GOVERNANCE_SIGNING_PRIVATE_KEY
3. Apply D1 migrations from migrations/.
4. Run worker:
   - npm run dev

## Auth
All non-health endpoints require x-internal-secret header matching INTERNAL_SECRET.

## Modes
- off
- observe
- enforce

## Notes
This folder is designed to be moved into its own repository later with minimal path changes.
