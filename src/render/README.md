# `src/render/` — Pure SSR boundary

**Rule**: files under this tree MUST be pure functions of their arguments.

Forbidden identifiers inside `src/render/**`:
- `env`, `ctx`, `request`, `caches`
- `fetch(`
- imports from `src/workers/`, `src/api/`, `src/materialization/`, `src/storage/`, `src/tenancy/`, `src/oauth/`

Allowed imports:
- `src/visualization/**`
- `src/i18n/**`
- `src/contracts/**`
- pure helpers from `src/utils/**`

Enforced in [.eslintrc.json](../../.eslintrc.json) via `no-restricted-imports` (WARN in P0, ERROR in P4).

See [docs/MY_EXPERIENCE_SCORECARD_AND_ROADMAP.md §8](../../docs/MY_EXPERIENCE_SCORECARD_AND_ROADMAP.md) for migration map.

## Subfolders (populated during P1–P3)

- `cockpit/` – `/my` and `/cockpit` HTML entrypoints
- `dashboard/` – legacy `/dashboard`
- `admin/` – admin dashboards
- `settings/` – user settings pages
- `marketing/` – affiliate, partner, billing, pricing, compliance
- `shared/` – loading, auth-gate, error pages
