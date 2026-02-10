/**
 * Cockpit HTML Template — The Visibility Cockpit experience.
 *
 * Three views in a single page:
 *   Pulse  – Health score, top 3 priorities, quick wins, progress
 *   Action – Step-by-step guided task flow with inline interactions
 *   Explore – On-demand charts and full insight list
 */

import { getCockpitCSS } from './cockpit-styles.mjs';
import { getCockpitJS } from './cockpit-scripts.mjs';

function esc(s) { return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function formatCTR(val) {
  if (!val || val === 0) return '0%';
  if (val < 0.1) return '< 0.1%';
  if (val < 1) return val.toFixed(2) + '%';
  return val.toFixed(1) + '%';
}

export function buildCockpitHTML(d) {
  const { health, kpis, ranked, quickWins, progress, meta } = d;
  const top3 = ranked.slice(0, 3);
  const rest = ranked.slice(3);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Visibility Cockpit</title>
  <style>${getCockpitCSS()}</style>
</head>
<body>

<!-- ════════════════════════════════════════════════════════════════ -->
<!-- TOP BAR                                                        -->
<!-- ════════════════════════════════════════════════════════════════ -->
<header class="topbar">
  <div class="topbar-left">
    <span class="logo">◉</span>
    <span class="logo-text">Visibility Cockpit</span>
  </div>
  <nav class="topbar-nav">
    <button class="nav-tab active" data-view="pulse" onclick="switchView('pulse')">
      <span class="nav-icon">◎</span> Pulse
    </button>
    <button class="nav-tab" data-view="action" onclick="switchView('action')">
      <span class="nav-icon">▶</span> Action
    </button>
    <button class="nav-tab" data-view="explore" onclick="switchView('explore')">
      <span class="nav-icon">◈</span> Explore
    </button>
  </nav>
  <div class="topbar-right">
    <button class="icon-btn" onclick="triggerRefresh()" title="Pull fresh data & AI recommendations">⟳</button>
    <button class="icon-btn" onclick="toggleCockpitTheme()" title="Toggle theme">◐</button>
    <a href="/dashboard" class="icon-btn" title="Open full dashboard">⊞</a>
  </div>
</header>

<!-- ════════════════════════════════════════════════════════════════ -->
<!-- PULSE VIEW                                                     -->
<!-- ════════════════════════════════════════════════════════════════ -->
<main class="view view-pulse active" id="view-pulse">

  <!-- Greeting + Health Score Row -->
  <section class="pulse-hero">
    <div class="hero-greeting">
      <h1>${greeting}.</h1>
      <p class="hero-sub">Here's your site's pulse — ${meta.timestamp}${meta.gscEndDate ? ` · Search data through ${esc(meta.gscEndDate)}` : ''}</p>
    </div>
    <div class="health-ring" data-score="${health.score}">
      <svg viewBox="0 0 120 120" class="ring-svg">
        <circle cx="60" cy="60" r="52" class="ring-bg"/>
        <circle cx="60" cy="60" r="52" class="ring-fill" style="--score: ${health.score}; stroke: ${health.ringColor}"/>
      </svg>
      <div class="ring-label">
        <span class="ring-number">${health.score}</span>
        <span class="ring-grade">${health.grade}</span>
      </div>
    </div>
  </section>

  <!-- KPI Strip -->
  <section class="kpi-strip">
    ${renderKPICard('Clicks', kpis.clicks, kpis.clicksDelta, '')}
    ${renderKPICard('Impressions', kpis.impressions?.toLocaleString(), null, '')}
    ${renderKPICard('CTR', formatCTR(kpis.ctr), kpis.ctrDelta, '')}
    ${renderKPICard('Avg Position', kpis.position ? kpis.position.toFixed(1) : '—', kpis.positionDelta, 'lower-better')}
  </section>

  <!-- Health Breakdown -->
  <section class="health-breakdown">
    ${health.breakdown.map(b => `
      <div class="hb-item">
        <div class="hb-bar-track"><div class="hb-bar-fill" style="width:${Math.round(b.score/b.max*100)}%"></div></div>
        <span class="hb-label">${esc(b.label)}</span>
        <span class="hb-score">${b.score}/${b.max}</span>
      </div>
    `).join('')}
  </section>

  <!-- Top 3 Priorities -->
  <section class="priorities">
    <h2 class="section-heading">Your Top Priorities</h2>
    ${top3.length === 0 ? '<p class="empty-state">No actionable priorities right now. Your site is in good shape! 🎉</p>' : ''}
    ${top3.map((p, i) => renderPriorityCard(p, i)).join('')}
    ${rest.length > 0 ? `<button class="show-all-btn" onclick="showAllPriorities()">Show all ${ranked.length} insights →</button>` : ''}
  </section>

  <!-- Hidden: All priorities (shown on click) -->
  <section class="priorities-all" id="priorities-all" style="display:none">
    <h2 class="section-heading">All Insights <span class="count-badge">${ranked.length}</span></h2>
    ${rest.map((p, i) => renderPriorityCard(p, i + 3)).join('')}
    <button class="show-all-btn" onclick="hideAllPriorities()">← Show top 3 only</button>
  </section>

  <!-- Quick Wins -->
  ${quickWins.length > 0 ? `
  <section class="quick-wins">
    <h2 class="section-heading">Quick Wins <span class="badge-time">under 15 min each</span></h2>
    <div class="qw-grid">
      ${quickWins.map(qw => `
        <div class="qw-card" data-severity="${qw.severity}">
          <span class="qw-path">${esc(qw.path)}</span>
          <span class="qw-task">${esc(qw.task)}</span>
          <div class="qw-footer">
            <span class="qw-time">⚡ ${esc(qw.time)}</span>
            <button class="qw-go" onclick="startQuickWin('${esc(qw.insightId)}', '${esc(qw.url)}')">Do it →</button>
          </div>
        </div>
      `).join('')}
    </div>
  </section>
  ` : ''}

  <!-- Progress -->
  <section class="progress-section">
    <h2 class="section-heading">Your Progress</h2>
    <div class="progress-bar-container">
      <div class="progress-bar-bg">
        <div class="progress-bar-fill" style="width:${progress.pct}%"></div>
      </div>
      <span class="progress-text">${progress.completed} of ${progress.total} tasks completed${progress.inProgress > 0 ? ` · ${progress.inProgress} in progress` : ''}</span>
    </div>
  </section>

</main>


<!-- ════════════════════════════════════════════════════════════════ -->
<!-- ACTION VIEW                                                    -->
<!-- ════════════════════════════════════════════════════════════════ -->
<main class="view view-action" id="view-action">
  <div class="action-empty" id="action-empty">
    <div class="action-empty-icon">▶</div>
    <h2>Ready to work?</h2>
    <p>Click <strong>"Start →"</strong> on any priority from the Pulse view to begin a guided task flow.</p>
    <button class="btn-primary" onclick="switchView('pulse')">← Back to Pulse</button>
  </div>

  <!-- Filled dynamically when user clicks Start on a priority -->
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
    <div class="action-page-card" id="action-page-card">
      <!-- Rendered dynamically per page -->
    </div>
    <div class="action-nav">
      <button class="btn-secondary" id="action-skip" onclick="actionSkipPage()">Skip</button>
      <button class="btn-primary" id="action-done" onclick="actionDonePage()">Done → Next Page</button>
    </div>
  </div>
</main>


<!-- ════════════════════════════════════════════════════════════════ -->
<!-- EXPLORE VIEW                                                   -->
<!-- ════════════════════════════════════════════════════════════════ -->
<main class="view view-explore" id="view-explore">
  <section class="explore-section">
    <h2 class="section-heading">Keyword Opportunity Map</h2>
    <p class="section-desc">Each dot is a keyword. X = impressions (visibility), Y = average position. Bottom-right = high visibility but not ranking well yet.</p>
    <div class="chart-container" id="explore-scatter"></div>
  </section>

  <section class="explore-section">
    <h2 class="section-heading">Geographic Performance</h2>
    <div class="geo-table-container" id="explore-geo"></div>
  </section>

  <section class="explore-section">
    <h2 class="section-heading">All Insights & Recommendations</h2>
    <div class="explore-filter-bar">
      <button class="filter-btn active" data-filter="all" onclick="filterExplore('all', this)">All</button>
      <button class="filter-btn" data-filter="critical" onclick="filterExplore('critical', this)">Critical</button>
      <button class="filter-btn" data-filter="high" onclick="filterExplore('high', this)">High</button>
      <button class="filter-btn" data-filter="medium" onclick="filterExplore('medium', this)">Medium</button>
      <button class="filter-btn" data-filter="low" onclick="filterExplore('low', this)">Low</button>
    </div>
    <div class="explore-insights" id="explore-insights">
      ${ranked.map((p, i) => renderExploreRow(p, i)).join('')}
    </div>
    ${ranked.length === 0 ? '<p class="empty-state">No insights yet. Run an analysis from the Pulse view.</p>' : ''}
  </section>
</main>


<!-- ════════════════════════════════════════════════════════════════ -->
<!-- INLINE NOTE MODAL (replaces browser prompt())                  -->
<!-- ════════════════════════════════════════════════════════════════ -->
<div class="modal-overlay" id="note-modal">
  <div class="modal-card">
    <h3 id="note-modal-title">Add a note</h3>
    <textarea id="note-modal-input" rows="3" placeholder="What did you do? Any observations?"></textarea>
    <div class="modal-btns">
      <button class="btn-secondary" onclick="closeNoteModal()">Cancel</button>
      <button class="btn-primary" onclick="submitNote()">Save Note</button>
    </div>
  </div>
</div>

<!-- Toast container -->
<div id="cockpit-toast" class="toast"></div>

<!-- Celebration overlay -->
<div id="celebration" class="celebration"></div>

<!-- Cockpit data payload -->
<script>
  window.__cockpitData = ${buildClientDataJSON(d)};
<\/script>
<script>${getCockpitJS()}<\/script>
</body>
</html>`;
}


// ═══════════════════════════════════════════════════════════════════
// COMPONENT RENDERERS
// ═══════════════════════════════════════════════════════════════════

function renderKPICard(label, value, delta, modifier) {
  const deltaHTML = delta != null
    ? `<span class="kpi-delta ${modifier === 'lower-better' ? (delta < 0 ? 'positive' : delta > 0 ? 'negative' : '') : (delta > 0 ? 'positive' : delta < 0 ? 'negative' : '')}">${delta > 0 ? '+' : ''}${typeof delta === 'number' ? delta.toFixed(1) : delta}%</span>`
    : '';
  return `
    <div class="kpi-card">
      <span class="kpi-value">${value}</span>
      <span class="kpi-label">${label} ${deltaHTML}</span>
    </div>`;
}

function renderPriorityCard(p, index) {
  const severityClass = p.severity === 'critical' ? 'sev-critical' : p.severity === 'high' ? 'sev-high' : p.severity === 'medium' ? 'sev-medium' : 'sev-low';
  const effortIcon = p.effort === 'low' ? '⚡' : p.effort === 'medium' ? '🔧' : '🏗️';
  const impactLabel = p.estimatedImpact >= 3 ? 'High impact' : p.estimatedImpact >= 2 ? 'Medium impact' : 'Low impact';

  return `
    <div class="priority-card ${severityClass}" data-priority-id="${esc(p.id)}" data-severity="${p.severity}">
      <div class="pc-rank">#${index + 1}</div>
      <div class="pc-body">
        <h3 class="pc-title">${esc(p.title)}</h3>
        <p class="pc-why">${esc(truncate(p.why, 160))}</p>
        <div class="pc-meta">
          <span class="pc-badge pc-impact">${impactLabel}</span>
          <span class="pc-badge pc-effort">${effortIcon} ${esc(p.effortTime)}</span>
          ${p.pageCount > 0 ? `<span class="pc-badge pc-pages">${p.pageCount} page${p.pageCount !== 1 ? 's' : ''}</span>` : ''}
        </div>
      </div>
      <button class="pc-start" onclick="startPriority('${esc(p.id)}')">Start →</button>
    </div>`;
}

function renderExploreRow(p, index) {
  const severityDot = p.severity === 'critical' ? '🔴' : p.severity === 'high' ? '🟠' : p.severity === 'medium' ? '🟡' : '🟢';
  return `
    <div class="explore-row" data-severity="${p.severity}" data-id="${esc(p.id)}">
      <span class="er-dot">${severityDot}</span>
      <span class="er-title">${esc(p.title)}</span>
      <span class="er-pages">${p.pageCount > 0 ? p.pageCount + ' pages' : ''}</span>
      <span class="er-effort">${esc(p.effortTime)}</span>
      <button class="er-start" onclick="startPriority('${esc(p.id)}')">Start →</button>
    </div>`;
}

function truncate(str, max) {
  if (!str || str.length <= max) return str || '';
  return str.substring(0, max - 1) + '…';
}

function buildClientDataJSON(d) {
  // Only send what the client JS needs (priorities, quick wins, chart data)
  const payload = {
    ranked: d.ranked.map(p => ({
      id: p.id, type: p.type, title: p.title, why: p.why, severity: p.severity,
      rank: p.rank, effort: p.effort, effortTime: p.effortTime,
      pageCount: p.pageCount, pageDetails: p.pageDetails, status: p.status,
      actions: p.actions, evidence: p.evidence, estimatedImpact: p.estimatedImpact
    })),
    quickWins: d.quickWins,
    scatter: d.scatterData,
    geo: d.geoData,
    sparklines: d.sparklineData,
    health: d.health,
    kpis: d.kpis,
    progress: d.progress,
    meta: d.meta
  };
  return JSON.stringify(payload).replace(/<\//g, '<\\/');
}
