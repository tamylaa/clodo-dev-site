// Barrel for src/render/ — PURE SSR boundary.
//
// Rules enforced by ESLint (`no-restricted-imports` in .eslintrc.json) and CI:
//   - No KV, no fetch, no `env`, no `ctx`, no `request` inside any file under src/render/.
//   - Files here are pure functions: (envelope, i18n, themeCtx) -> HTML string.
//   - Allowed imports: src/visualization/**, src/i18n/**, src/contracts/**, pure utils only.
//
// Target migration destinations live under:
//   render/cockpit/      - /my and /cockpit HTML
//   render/dashboard/    - legacy /dashboard HTML
//   render/admin/        - admin dashboards
//   render/settings/     - user settings HTML
//   render/marketing/    - affiliate / partner / billing / pricing / compliance pages
//   render/shared/       - loading, auth-gate, error pages
//
// See docs/MY_EXPERIENCE_SCORECARD_AND_ROADMAP.md §8 for the full migration map.
export {};
