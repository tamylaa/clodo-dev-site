/**
 * Action View Component — Mission control + step-by-step guided task flow
 * Default: Daily Mission view showing 3 prioritized tasks
 * Active: Step-by-step page-by-page task guidance
 */

import { esc, truncate } from '../utils/escaping.mjs';
import { getRankedSummary } from '../utils/data-helpers.mjs';
import { renderMissionCard } from '../utils/component-renderers.mjs';

export function buildActionView(d) {
  const { ranked, impactData, progress } = d;
  const top3 = ranked.slice(0, 3);
  const remaining = ranked.slice(3);
  const { activeCount, completedCount, readyCount } = getRankedSummary(ranked);

  // Check if there are any in-progress tasks
  const inProgressTasks = ranked.filter(p => p.status === 'acted' || p.status === 'in-progress');

  return `<!-- ═══════════════════════════════════════════════════════════════
     ACTION VIEW — Daily Mission Control
     Default: Daily Mission view (3 tasks) + expandable full list
     Active: Step-by-step guided task flow (unchanged)
     ═══════════════════════════════════════════════════════════════ -->
<main class="view view-action" id="view-action" role="tabpanel" aria-labelledby="tab-action" aria-hidden="true">
  <div class="action-empty" id="action-empty">
    <div class="action-dashboard">

      <!-- Mission Control Header -->
      <div class="mission-header">
        <h2>Action Center</h2>
        <p class="section-desc">Your daily mission to improve search visibility. Complete these high-impact tasks to drive more organic traffic.</p>
      </div>

      <!-- IN PROGRESS (only if tasks are active) -->
      ${inProgressTasks.length > 0 ? `
      <div class="mission-section">
        <h3 class="subsection-heading">🔧 In Progress</h3>
        <div class="mission-list">
          ${inProgressTasks.map(p => `
          <div class="mission-item mission-active">
            <div class="mi-status-dot mi-dot-active"></div>
            <div class="mi-body">
              <span class="mi-title">${esc(p.title)}</span>
              <span class="mi-meta">Last touched: ${p.lastTouched ? new Date(p.lastTouched).toLocaleDateString() : 'Recently'} · ${p.pageCount > 0 ? p.pageCount + ' pages' : ''}</span>
            </div>
            <button class="mi-resume" onclick="startPriority('${esc(p.id)}')">Resume →</button>
          </div>`).join('')}
        </div>
      </div>` : ''}

      <!-- TODAY'S MISSION (3 tasks by default) -->
      <div class="mission-section">
        <h3 class="subsection-heading">🎯 Today's Mission</h3>
        <p class="section-desc">Focus on these top 3 opportunities to maximize your impact.</p>
        <div class="mission-cards">
          ${top3.map((p, i) => renderMissionCard(p, i)).join('')}
        </div>
      </div>

      <!-- EXPAND CONTROL -->
      ${remaining.length > 0 ? `
      <div class="expand-control">
        <button class="expand-btn" onclick="toggleFullList()">
          ${remaining.length} more opportunities → See all
        </button>
      </div>` : ''}

      <!-- FULL LIST (collapsed by default) -->
      <div class="full-list-container" id="full-list-container" style="display: none;">
        <div class="mission-section">
          <h3 class="subsection-heading">📋 All Opportunities</h3>

          <!-- Filter Tabs -->
          <div class="filter-tabs">
            <button class="filter-tab active" data-filter="all" onclick="filterOpportunities('all')">All (${ranked.length})</button>
            <button class="filter-tab" data-filter="critical" onclick="filterOpportunities('critical')">Critical (${ranked.filter(p => p.severity === 'critical').length})</button>
            <button class="filter-tab" data-filter="high" onclick="filterOpportunities('high')">High (${ranked.filter(p => p.severity === 'high').length})</button>
            <button class="filter-tab" data-filter="medium" onclick="filterOpportunities('medium')">Medium (${ranked.filter(p => p.severity === 'medium').length})</button>
            <button class="filter-tab" data-filter="low" onclick="filterOpportunities('low')">Low (${ranked.filter(p => p.severity === 'low').length})</button>
          </div>

          <!-- Table Header -->
          <div class="fl-header">
            <div>Rank</div>
            <div>Title</div>
            <div>Impact</div>
            <div>Time</div>
            <div>Pages</div>
            <div>Action</div>
          </div>

          <!-- Table Rows -->
          <div class="full-list-table" id="full-list-table">
            ${ranked.map((p, i) => {
              const impactLabel = p.estimatedImpact >= 3 ? 'High' : p.estimatedImpact >= 2 ? 'Med' : 'Low';
              return `
              <div class="fl-row" data-severity="${p.severity}">
                <div class="fl-rank">#${i + 1}</div>
                <div class="fl-title" title="${esc(p.title)}">${esc(truncate(p.title, 50))}</div>
                <div class="fl-impact">${impactLabel}</div>
                <div class="fl-time">${esc(p.effortTime)}</div>
                <div class="fl-pages">${p.pageCount || 0}</div>
                <div class="fl-start">
                  <button onclick="startPriority('${esc(p.id)}')">Start</button>
                </div>
              </div>`;
            }).join('')}
          </div>
        </div>
      </div>

    </div>
  </div>

  <!-- Filled dynamically when user clicks Start -->
  <div class="action-flow" id="action-flow" style="display:none">
    <div class="action-header">
      <button class="back-link" onclick="exitActionView()">← Back</button>
      <div class="action-title-area">
        <h2 id="action-title"></h2>
        <span class="action-meta" id="action-meta"></span>
      </div>
    </div>
    <div class="action-progress-bar">
      <div class="action-progress-fill" id="action-progress-fill"></div>
    </div>
    <div class="action-context" id="action-context"></div>
    <div class="action-page-card" id="action-page-card">
      <!-- Rendered dynamically per page -->
    </div>
    <div class="action-nav">
      <button class="btn-secondary" id="action-skip" onclick="actionSkipPage()">Skip this page</button>
      <button class="btn-small" id="action-note" onclick="addProgressNote()">Add Note</button>
      <button class="btn-primary" id="action-done" onclick="actionDonePage()">Done → Next Page</button>
    </div>
  </div>
</main>`;
}
