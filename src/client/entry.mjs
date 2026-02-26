/**
 * src/client/entry.mjs — Phase 2 ESM entry point (NOT YET ACTIVE)
 *
 * ══════════════════════════════════════════════════════════════════════════
 * STATUS: SCAFFOLD — not yet wired into the SSR pipeline
 *
 * This file is the TARGET state for the esbuild migration.
 * Each module currently in ../visualization/cockpit/modules/getXxxCode()
 * will be converted to export real functions here.
 *
 * To activate in production:
 *   1. Build: node scripts/build-client.mjs --entry src/client/entry.mjs
 *   2. In cockpit-scripts.mjs: getCockpitJS() reads dist/client/cockpit.js
 *   3. Inject as <script> in cockpit-html-refactored.mjs
 *
 * See MIGRATION.md in this directory for the per-module conversion plan.
 * ══════════════════════════════════════════════════════════════════════════
 */

// Phase 2: all imports will be real ES modules (not getXxxCode() strings)
// import { initTheme } from './modules/theme.mjs';
// import { initUI } from './modules/ui.mjs';
// import { initCharts, renderMiniTrendChart } from './modules/explore-charts.mjs';
// ...etc

// Phase 2 bootstrap (replaces the getCockpitJS() IIFE)
// export function bootCockpit() {
//   const D = window.__cockpitData || {};
//   initTheme();
//   initUI();
//   initCharts(D);
//   initPeriodToggle(D);
//   ...
// }

// CURRENT STATE: Phase 1 bridge — see scripts/build-client.mjs
// The entry for Phase 1 is cockpit-scripts.mjs (string assembly approach).
