# Follow-Up Commit Reconciliation Plan

Date: 2026-05-04
Scope: pre-existing unstaged worktree changes not included in platform contract/replay commits.

## Objectives

- Preserve current feature momentum while reducing risk via scoped commits.
- Keep DB, backend logic, API shape, and UI changes independently reviewable.
- Require targeted tests per batch before commit.

## Current Uncommitted Scope Summary

- Docs updates and roadmap narratives.
- New D1 migrations and data stores for recommendation outcomes and snapshots.
- Agent/MCP backend additions and API surface expansion.
- Cockpit UX and styling changes for action/impact/agent workflows.
- Scheduler and API integration updates.

## Proposed Commit Batches

### Batch 1: Data Model and Stores

Files:
- migrations/0020_recommendation_outcomes.sql
- migrations/0021_site_snapshots.sql
- src/database/recommendation-outcomes-store.mjs
- src/database/site-snapshot-store.mjs

Validation:
- npm run test -- tests/unit/*outcome* tests/unit/*snapshot*
- Optional: wrangler d1 migrations apply visibility-analytics-db --local

Commit message:
- feat(data): add recommendation outcome and site snapshot persistence

### Batch 2: Agent Context and MCP Backend

Files:
- src/api/agent-context-distiller.mjs
- src/agent/mcp/mcp-server.mjs
- src/config/agent-execution-constants.mjs
- src/api/agent-routes.mjs
- src/workers/routes/api-routes.mjs
- tests/unit/mcp-server.test.mjs

Validation:
- npm run test -- tests/unit/mcp-server.test.mjs
- npm run test -- tests/unit/index-notification-coverage.test.mjs

Commit message:
- feat(agent): add distilled site summary and MCP tool routing updates

### Batch 3: Outcome Learning and Orchestration Hooks

Files:
- src/analysis/opportunity-scorer.mjs
- src/ai/analytics-orchestrator.mjs
- src/agent/orchestrator.mjs
- src/workers/scheduled-handler.mjs

Validation:
- npm run test -- tests/unit/platform-event-bus.test.mjs tests/unit/*orchestrator*
- npm run lint

Commit message:
- feat(learning): wire outcome-weighted scoring and action followups

### Batch 4: Cockpit Data APIs and Rendering Payload

Files:
- src/api/user-cockpit-handler.mjs
- src/visualization/cockpit/components/outcome-dashboard.mjs
- src/visualization/shared/agent-context-serializer.mjs

Validation:
- npm run test -- tests/unit/index-notification-coverage.test.mjs
- Manual smoke: /my cockpit response shape includes recommendationOutcomes

Commit message:
- feat(cockpit-data): expose impact payloads and agent context serialization

### Batch 5: Cockpit UI and Interaction Layer

Files:
- src/visualization/cockpit/cockpit-html-refactored.mjs
- src/visualization/cockpit/components/action-view.mjs
- src/visualization/cockpit/components/agent-view.mjs
- src/visualization/cockpit/components/header.mjs
- src/visualization/cockpit/components/modals.mjs
- src/visualization/cockpit/components/pulse-view.mjs
- src/visualization/cockpit/modules/actions.mjs
- src/visualization/cockpit/modules/ui.mjs
- src/visualization/cockpit/styles/cockpit-styles-components.mjs
- src/visualization/cockpit/styles/cockpit-styles-views.mjs
- src/render/settings/entry.mjs
- src/render/shared/auth-gate-entry.mjs
- src/assets/user-settings-client-script.mjs
- src/i18n/locales/en.mjs

Validation:
- npm run test -- tests/unit/index-notification-coverage.test.mjs
- npm run lint
- Manual UI checks on desktop/mobile for tab nav and modal flows

Commit message:
- feat(ui): deliver agent connect, impact view, and cockpit workflow refinements

### Batch 6: Documentation and Narrative Assets

Files:
- DOCUMENTATION_INDEX.md
- docs/README.md
- docs/AGENT_NATIVE_TRANSITION_ROADMAP.md
- docs/NEXT_STEPS_AND_POSITIONING.md
- docs/POSITIONING_DISCUSSION_OPTIONS.md

Validation:
- markdown lint optional
- Link sanity check in docs index

Commit message:
- docs: update roadmap, positioning, and documentation navigation

## Execution Notes

- Run each batch independently and do not combine DB migration files with broad UI changes.
- Keep deployment after Batch 2, Batch 3, and Batch 5 to reduce rollback surface.
- If any batch fails tests, pause and split further rather than force-pushing large mixed commits.
