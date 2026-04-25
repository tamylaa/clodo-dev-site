# `src/auth/` — HTTP auth layer

Handlers for OAuth, enterprise SSO, tier-gate, ai-gate.

Files targeted for P1 move from `src/workers/`:
- `oauth-handler.mjs`
- `enterprise-sso-handler.mjs`
- `tier-gate.mjs`
- `ai-gate.mjs`
- `auth-gate-page.mjs` (split: handler stays here, HTML template moves to `render/shared/`)

Boundary rules: may import from `storage/`, `tenancy/`, `oauth/`,
`render/shared/`. May NOT import from `render/cockpit/` or `api/`.
