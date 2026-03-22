## Purpose
This repository implements visibility analytics and recommendation services for Cloudflare Workers, serving growth and operations teams. It aggregates SEO and site performance signals to automate recommendations and reporting.

## Repo Map
- `src/` — core application code: Cloudflare Worker endpoints, routing, and business logic.
- `config/` — deployment/runtime config and wrangler settings for workers.
- `scripts/` — utility scripts for local validation, client build, API tests, and service setup.
- `tests/` — end-to-end tests (Playwright) and related orchestration artifacts.
- `.claude/` — Claude agent helper docs and hooks.
- `.vscode/` — local workspace settings and recommended extensions (non-committed in most environments).
- `docs/` — architecture, ADRs, runbooks, and support docs.
- `migrations/` — DB/migration SQL; high-risk for data model changes.
- `backups/` — generated backup artifacts (ignored by git).
- `public/` — static dashboard/builder pages.

## Rules
- Test runner: `vitest` (`npm test`, `npx playwright` for e2e). Use `npm run test:watch` for local dev loops.
- Formatter: `prettier --write "src/**/*.{js,mjs,ts,tsx,json,md}"`; check with `npm run format:check`.
- Linter: `eslint src/` with rules in `.eslintrc.json` (no var, prefer const, eqeqeq, curly, no-implicit-coercion/eval).
- Import style: ES modules, `type: module` in package.json.
- Node version: >=18.
- Codespace preferences: `.vscode/settings.json` sets `editor.formatOnSave`, `editor.codeActionsOnSave.source.fixAll(eslint)`, and Claude context includes root vocabulary + docs + `src/**/CLAUDE.md`.
- .gitignore key business: never commit `node_modules`, secrets, build outputs (`dist`, `build`, `.wrangler`), test outputs, credentials, `google secrets/`, `.vscode/`, and generated reports.
- Safeguard: avoid committing any credentials or keys; `.gitignore` explicitly says `NEVER commit these`.

## Commands
`npm run setup` — initialize project and install dependencies.
`npm run dev` / `npm run dev:wrangler` — start Cloudflare Wrangler local dev server.
`npm run start-and-test` — startup+test flow (project-specific script).
`npm run test:endpoints` — manual endpoint script.
`npm run test:api-flow` — manual API flow test script.
`npm run validate` / `npm run validate:env` / `npm run validate:no-trigger` — local validation commands.
`npm run deploy` — deploy with Wrangler using `config/wrangler.toml`.
`npm test` — run `vitest` tests.
`npm run test:watch` — run tests in watch mode.
`npm run test:ui` — start Vitest UI runner.
`npm run test:e2e` / `npm run e2e:open` / `npm run e2e:chart` / `npm run e2e:chart:ci` — Playwright and CI e2e suites.
`npm run build:client` / `npm run build:client:dev` / `npm run build:client:analyze` — client bundle builds.
`npm run extract` / `npm run analyze` — CLI tooling under `src/cli`.
`npm run setup:gsc` — setup Google service account flow.
`npm run lint` — run ESLint on source.
`npm run format` — run Prettier formatting.
`npm run format:check` — verify formatting.
`npm run type-check` — run TypeScript type check with `tsc --noEmit`.
