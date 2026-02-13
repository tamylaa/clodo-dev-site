/**
 * Action View Component — Mission control + step-by-step guided task flow
 * Default: Dashboard showing active, completed, and ready priorities
 * Active: Step-by-step page-by-page task guidance
 */

import { esc, truncate } from '../utils/escaping.mjs';
import { getRankedSummary } from '../utils/data-helpers.mjs';

export function buildActionView(d) {
  const { ranked, impactData, progress } = d;
  const top3 = ranked.slice(0, 3);
  const rest = ranked.slice(3);
  const { activeCount, completedCount, readyCount } = getRankedSummary(ranked);

  return `<!-- ═══════════════════════════════════════════════════════════════
     ACTION VIEW — Mission Control
     Default: Dashboard showing active, completed, and ready priorities
     Active: Step-by-step guided task flow (unchanged)
     ═══════════════════════════════════════════════════════════════ -->
<main class="view view-action" id="view-action" role="tabpanel" aria-labelledby="tab-action" aria-hidden="true">
  <div class="action-empty" id="action-empty">
    <div class="action-dashboard">

      <!-- Mission Control Header -->
      <div class="mission-header">
        <h2>Your Improvement Cycle</h2>
        <p class="section-desc">Each task you complete teaches the system what works for your audience. Active work gets measured, wins get celebrated, and patterns get applied to future recommendations.</p>
      </div>

      <!-- Mission Stats -->
      <div class="mission-stats">
        <div class="ms-card ${activeCount > 0 ? 'ms-active' : ''}">
          <span class="ms-value">${activeCount}</span>
          <span class="ms-label">In Progress</span>
        </div>
        <div class="ms-card ms-done">
          <span class="ms-value">${completedCount}</span>
          <span class="ms-label">Completed</span>
        </div>
        <div class="ms-card">
          <span class="ms-value">${readyCount}</span>
          <span class="ms-label">Ready</span>
        </div>
        <div class="ms-card">
          <span class="ms-value">${progress.pct}%</span>
          <span class="ms-label">Overall</span>
        </div>
      </div>

      ${ranked.filter(p => p.status === 'acted' || p.status === 'in-progress').length > 0 ? `
      <!-- Active Missions -->
      <div class="mission-section">
        <h3 class="subsection-heading">🔧 In Progress</h3>
        <div class="mission-list">
          ${ranked.filter(p => p.status === 'acted' || p.status === 'in-progress').map(p => `
          <div class="mission-item mission-active">
            <div class="mi-status-dot mi-dot-active"></div>
            <div class="mi-body">
              <span class="mi-title">${esc(p.title)}</span>
              <span class="mi-meta">${p.pageCount > 0 ? p.pageCount + ' pages' : ''} · ${esc(p.effortTime)}</span>
            </div>
            <button class="mi-resume" onclick="startPriority('${esc(p.id)}')">Resume →</button>
          </div>`).join('')}
        </div>
      </div>` : ''}

      ${impactData?.recentWins?.length ? `
      <!-- Recent Wins -->
      <div class="mission-section">
        <h3 class="subsection-heading">✅ Recent Wins</h3>
        <div class="mission-wins">
          ${impactData.recentWins.slice(0, 3).map(w => `
          <div class="mission-win">
            <span class="mw-icon">✅</span>
            <span class="mw-text">${esc(w.narrative || w.title)}</span>
          </div>`).join('')}
        </div>
      </div>` : ''}

      <!-- Impact Ledger — every action → measured result -->
      ${impactData?.overall?.total > 0 ? `
      <div class="mission-section">
        <h3 class="subsection-heading">📊 Impact Ledger</h3>
        <p class="section-desc">Every action you completed → what the data shows after 7, 14, and 28 days.</p>
        <div class="impact-ledger">
          ${[...(impactData.recentWins || []), ...(impactData.recentFailures || [])].sort((a, b) => new Date(b.measuredAt || 0) - new Date(a.measuredAt || 0)).slice(0, 8).map(entry => `
          <div class="il-entry ${entry.success !== false ? 'il-success' : 'il-failure'}">
            <span class="il-icon">${entry.success !== false ? '✅' : '⚠️'}</span>
            <div class="il-body">
              <div class="il-narrative">${esc(entry.narrative || entry.title)}</div>
              <div class="il-meta">
                <span class="il-category-badge">${esc((entry.category || 'general').replace(/_/g, ' '))}</span>
                ${entry.measuredAt ? `<span>${new Date(entry.measuredAt).toLocaleDateString()}</span>` : ''}
              </div>
            </div>
          </div>`).join('')}
        </div>
      </div>` : `
      <div class="mission-section">
        <div class="impact-pending-note">
          <span class="ipn-icon">📐</span>
          <span>Complete a recommendation to start the measurement cycle. Impact is automatically tracked at 7, 14, and 28 days — you'll see results right here.</span>
        </div>
      </div>`}

      <!-- Ready to Start -->
      <div class="mission-section">
        <h3 class="subsection-heading">🎯 Ready to Start</h3>
        <p class="section-desc">Pick any priority to get step-by-step guidance for each page.</p>
        <div class="mission-list">
          ${top3.map((p, i) => `
          <div class="mission-item">
            <div class="mi-rank">#${i+1}</div>
            <div class="mi-body">
              <span class="mi-title">${esc(truncate(p.title, 60))}</span>
              <span class="mi-meta">
                <span class="mi-severity mi-sev-${p.severity}">${p.severity}</span>
                · ${esc(p.effortTime)}${p.pageCount > 0 ? ' · ' + p.pageCount + ' pages' : ''}
              </span>
            </div>
            <button class="mi-start" onclick="startPriority('${esc(p.id)}')">Start →</button>
          </div>`).join('')}
        </div>
        ${rest.length > 0 ? `
        <details class="mission-more">
          <summary class="show-all-btn">Show all ${ranked.length} priorities</summary>
          <div class="mission-list" style="margin-top:var(--space-sm)">
            ${rest.slice(0, 10).map((p, i) => `
            <div class="mission-item">
              <div class="mi-rank">#${i+4}</div>
              <div class="mi-body">
                <span class="mi-title">${esc(truncate(p.title, 60))}</span>
                <span class="mi-meta">
                  <span class="mi-severity mi-sev-${p.severity}">${p.severity}</span>
                  · ${esc(p.effortTime)}
                </span>
              </div>
              <button class="mi-start" onclick="startPriority('${esc(p.id)}')">Start →</button>
            </div>`).join('')}
          </div>
        </details>` : ''}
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
