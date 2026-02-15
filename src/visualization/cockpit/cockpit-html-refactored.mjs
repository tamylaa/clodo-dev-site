/**
 * Cockpit HTML Template — The Visibility Cockpit experience.
 * 
 * REFACTORED for modularity:
 * - Separated concerns (utils, components, views)
 * - Each view is a self-contained module
 * - Shared utilities for formatting, rendering, escaping
 * - Maintains all original functionality without any capability loss
 * 
 * Information architecture: Progressive disclosure ("onion peeling")
 *   Layer 1 (always visible): Health, KPIs, narrative, priorities, quick wins, progress
 *   Layer 2 (expand on demand): Deeper data sections with smart summaries
 * 
 * Four views:
 *   Pulse   – Glanceable overview with expandable depth
 *   Action  – Mission control + step-by-step guided task flow
 *   Explore – Data laboratory with card-based discovery
 *   AI      – Chat, rewrites, forecasts
 */

import { getCockpitCSS } from './cockpit-styles.mjs';
import { getCockpitJS } from './cockpit-scripts.mjs';
import { buildHeader } from './components/header.mjs';
import { buildPulseView } from './components/pulse-view.mjs';
import { buildActionView } from './components/action-view.mjs';
import { buildExploreView } from './components/explore-view.mjs';
import { buildAIView } from './components/ai-view.mjs';
import { buildClinicalsNoteModal, buildAccessibilityDIV } from './components/modals.mjs';
import { buildClientDataJSON } from './utils/data-helpers.mjs';

export function buildCockpitHTML(d) {
  const jsonData = buildClientDataJSON(d);
  const jsCode = getCockpitJS();
  const title = d.meta?.siteDomain || 'Analytics';
  
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Visibility Cockpit · ` + title + `</title>
  <style>` + getCockpitCSS() + `</style>
</head>
<body>

` + buildAccessibilityDIV() + `

` + buildHeader(d.meta, d.aiEngineStatus) + `

` + buildPulseView(d) + `

` + buildActionView(d) + `

` + buildExploreView(d) + `

` + buildAIView(d) + `

` + buildClinicalsNoteModal() + `

<!-- Toast notifications -->
<div id="cockpit-toast" class="toast"></div>

<!-- Export menu -->
<div class="export-menu" id="export-menu" style="display:none">
  <button onclick="exportPrint()">🖨️ Print / PDF</button>
  <button onclick="exportJSON()">📋 Export JSON</button>
  <button onclick="shareURL()">🔗 Copy Share Link</button>
  <button onclick="closeExportMenu()">Cancel</button>
</div>

<!-- Celebration -->
<div id="celebration" class="celebration"></div>

<script>
window.__cockpitData = ` + jsonData + `;
</script>
<script>
` + jsCode + `
</script>

</body>
</html>`;
}
