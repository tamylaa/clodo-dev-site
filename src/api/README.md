# `src/api/` — JSON + action HTTP handlers

Note: `src/api/v1-routes.mjs` already lives here. This README documents the
broader migration target.

Files targeted for P1 move from `src/workers/`:
- `cockpit-data-api.mjs`
- `recommendations-api.mjs`
- `dashboard-actions.mjs`
- `api.mjs`
- `payment-handler.mjs`
- `user-cockpit.mjs` handler (split; render half moves to `render/cockpit/`)
- `user-settings.mjs` handler (split; render half moves to `render/settings/`)
- `affiliate-handler.mjs` → `api/marketing/`
- `free-audit.mjs` handler → `api/marketing/`

Boundary rules: may import `materialization/`, `insights/`, `ai/`, `storage/`,
`tenancy/`, `render/` (for HTML endpoints). May NOT import `workers/`.
