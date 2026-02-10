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
  const { health, kpis, ranked, quickWins, progress, meta, siteStats, keywordTrends, verdict, findings, contentAudit, aiSummary } = d;
  const top3 = ranked.slice(0, 3);
  const rest = ranked.slice(3);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const healthExplain = health.score >= 80 ? 'Your SEO is strong — focus on maintaining position.'
    : health.score >= 65 ? 'Good foundation — a few targeted fixes will drive real gains.'
    : health.score >= 50 ? 'Room for improvement — the priorities below are your biggest levers.'
    : health.score >= 35 ? 'Several issues need attention — start with the top priority.'
    : 'Critical gaps found — fixing these will have outsized impact on traffic.';
  const trendArrow = siteStats.trafficTrend === 'increasing' ? '↑' : siteStats.trafficTrend === 'decreasing' ? '↓' : '→';
  const trendWord = siteStats.trafficTrend === 'increasing' ? 'Growing' : siteStats.trafficTrend === 'decreasing' ? 'Declining' : 'Stable';
  const trendColor = siteStats.trafficTrend === 'increasing' ? 'var(--success)' : siteStats.trafficTrend === 'decreasing' ? 'var(--sev-critical)' : 'var(--text-tertiary)';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Visibility Cockpit · ${esc(meta.siteDomain)}</title>
  <style>${getCockpitCSS()}</style>
</head>
<body>

<!-- ═══════ TOP BAR ═══════ -->
<header class="topbar">
  <div class="topbar-left">
    <span class="logo">◉</span>
    <span class="logo-text">Visibility Cockpit</span>
    <span class="site-badge" title="${esc(meta.siteUrl)}">${esc(meta.siteDomain)}</span>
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
    <button class="icon-btn" onclick="triggerContentCrawl()" title="Scan pages for SEO issues">🔍</button>
    <button class="icon-btn" onclick="triggerRefresh()" title="Pull fresh data & re-analyze">⟳</button>
    <button class="icon-btn" onclick="openExportMenu()" title="Export / Share">↗</button>
    <button class="icon-btn" onclick="toggleCockpitTheme()" title="Toggle dark mode">◐</button>
    <a href="/dashboard" class="icon-btn" title="Full dashboard (advanced)">⊞</a>
  </div>
</header>

<!-- ═══════ PULSE VIEW ═══════ -->
<main class="view view-pulse active" id="view-pulse">

  <!-- Hero: Greeting + Site context + Health -->
  <section class="pulse-hero">
    <div class="hero-greeting">
      <h1>${greeting}.</h1>
      <p class="hero-sub">
        Here's how <strong>${esc(meta.siteDomain)}</strong> is performing in search.
      </p>
      <div class="hero-meta">
        <span class="meta-chip" title="Data sources: Google Search Console, Bing Webmaster, Cloudflare Analytics">
          ${meta.sourceCount} data source${meta.sourceCount !== 1 ? 's' : ''}
        </span>
        <span class="meta-chip" title="Date range of search data">${meta.dateRange ? esc(meta.dateRange) : esc(meta.timestamp)}</span>
        <span class="meta-chip" title="Traffic trend direction" style="color:${trendColor}">
          ${trendArrow} ${trendWord}
        </span>
      </div>
    </div>
    <div class="health-ring-area">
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
      <p class="health-explain">${healthExplain}</p>
    </div>
  </section>

  <!-- KPI Strip with context -->
  <section class="kpi-strip">
    ${renderKPICard('Clicks', kpis.clicks, null, '', kpis.clicks === 0 ? 'No search clicks yet — CTR optimization is key' : kpis.clicks < 50 ? 'Low clicks — focus on CTR and ranking improvements' : 'Clicks from search results')}
    ${renderKPICard('Impressions', kpis.impressions?.toLocaleString() || '0', null, '', kpis.impressions > 1000 ? 'Your pages appeared in ' + kpis.impressions.toLocaleString() + ' searches' : 'How often your pages appear in search')}
    ${renderKPICard('CTR', formatCTR(kpis.ctr), null, '', kpis.ctr === 0 ? "Users see you but aren't clicking \u2014 titles/descriptions need work" : kpis.ctr < 2 ? 'Below avg (2-5%) \u2014 improve titles and meta descriptions' : kpis.ctr >= 5 ? 'Above average \u2014 strong click-through' : 'Industry average is 2-5%')}
    ${renderKPICard('Avg Position', kpis.position ? kpis.position.toFixed(1) : '—', null, 'lower-better', kpis.position <= 10 ? 'Page 1 average — great visibility' : kpis.position <= 20 ? 'Page 1-2 average — close to top results' : kpis.position <= 50 ? 'Pages 2-5 — most clicks go to page 1 results' : 'Deep in results — content quality and backlinks needed')}
  </section>

  <!-- Health breakdown with labels -->
  <section class="health-breakdown">
    <h3 class="subsection-heading">Health Score Breakdown <span class="help-text">each dimension scored out of 25</span></h3>
    ${health.breakdown.map(b => `
      <div class="hb-item">
        <div class="hb-bar-track"><div class="hb-bar-fill ${b.score < b.max * 0.4 ? 'hb-bar-warn' : ''}" style="width:${Math.round(b.score/b.max*100)}%"></div></div>
        <span class="hb-label">${esc(b.label)}</span>
        <span class="hb-score">${b.score}/${b.max}</span>
      </div>
    `).join('')}
  </section>

  <!-- Keyword Trends Summary -->
  <section class="keyword-trends">
    <h3 class="subsection-heading">Keyword Trends <span class="help-text">${keywordTrends.total} tracked keywords</span></h3>
    <div class="kt-chips">
      <span class="kt-chip kt-improving">↑ ${keywordTrends.improving} improving</span>
      <span class="kt-chip kt-stable">→ ${keywordTrends.stable} stable</span>
      <span class="kt-chip kt-declining">↓ ${keywordTrends.declining} declining</span>
    </div>
    ${siteStats.topQueries.length > 0 ? `
    <div class="top-keywords">
      <span class="tk-label">Top keywords:</span>
      ${siteStats.topQueries.map(q => `<span class="tk-kw">${esc(q.query || q)}</span>`).join('')}
    </div>` : ''}
    ${siteStats.strikingDistance.length > 0 ? `
    <div class="top-keywords striking">
      <span class="tk-label">🎯 Almost page 1:</span>
      ${siteStats.strikingDistance.slice(0, 3).map(q => `<span class="tk-kw">${esc(q.query || q)} <small>pos ${(q.position || 0).toFixed(0)}</small></span>`).join('')}
    </div>` : ''}
  </section>

  <!-- Top 3 Priorities -->
  <section class="priorities">
    <h2 class="section-heading">
      Your Top Priorities
      <span class="help-text">${ranked.length} total — ranked by impact, severity & effort</span>
    </h2>
    ${top3.length === 0 ? '<div class="empty-state-card"><span class="empty-icon">🎉</span><p>No actionable priorities right now. Your site is in good shape!</p></div>' : ''}
    ${top3.map((p, i) => renderPriorityCard(p, i)).join('')}
    ${rest.length > 0 ? `<button class="show-all-btn" onclick="showAllPriorities()">Show all ${ranked.length} insights →</button>` : ''}
  </section>

  <!-- Hidden: All priorities -->
  <section class="priorities-all" id="priorities-all" style="display:none">
    <h2 class="section-heading">All Insights <span class="count-badge">${ranked.length}</span></h2>
    ${rest.map((p, i) => renderPriorityCard(p, i + 3)).join('')}
    <button class="show-all-btn" onclick="hideAllPriorities()">← Show top 3 only</button>
  </section>

  <!-- Quick Wins -->
  ${quickWins.length > 0 ? `
  <section class="quick-wins">
    <h2 class="section-heading">Quick Wins <span class="badge-time">⚡ under 15 min each</span></h2>
    <p class="section-desc">Small changes that can improve your search presence right away. Click "Do it" to get step-by-step instructions.</p>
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

  <!-- Site Overview (mini stats) -->
  <section class="site-overview">
    <h3 class="subsection-heading">Site Overview</h3>
    <div class="so-grid">
      <div class="so-stat"><span class="so-value">${siteStats.totalPages}</span><span class="so-label">Pages indexed</span></div>
      <div class="so-stat"><span class="so-value">${siteStats.totalQueries}</span><span class="so-label">Keywords tracked</span></div>
      <div class="so-stat"><span class="so-value">${(d.geoData?.rows || []).length}</span><span class="so-label">Countries reached</span></div>
      ${siteStats.cfVisitors > 0 ? `<div class="so-stat"><span class="so-value">${siteStats.cfVisitors.toLocaleString()}</span><span class="so-label">Site visitors</span></div>` : ''}
    </div>
  </section>

  <!-- Progress -->
  <section class="progress-section">
    <h2 class="section-heading">Your Progress</h2>
    <div class="progress-bar-container">
      <div class="progress-bar-bg">
        <div class="progress-bar-fill" style="width:${progress.pct}%"></div>
      </div>
      <span class="progress-text">${progress.completed} of ${progress.total} tasks completed${progress.inProgress > 0 ? ' \u00b7 ' + progress.inProgress + ' in progress' : ''}${progress.dismissed > 0 ? ' \u00b7 ' + progress.dismissed + ' dismissed' : ''}${progress.pct === 0 ? ' \u2014 click \u201cStart \u2192\u201d on any priority to begin' : ''}</span>
    </div>
    <div class="progress-actions">
      <button class="btn-small" onclick="loadLifecycleSummary()">View Lifecycle Funnel</button>
    </div>
  </section>

  <!-- Lifecycle Funnel (loaded on demand) -->
  <section class="lifecycle-section" id="lifecycle-section" style="display:none">
    <h3 class="subsection-heading">Recommendation Lifecycle</h3>
    <div id="lifecycle-content"></div>
  </section>

  <!-- Executive Summary -->
  ${verdict ? `
  <section class="exec-summary-section">
    <h3 class="subsection-heading">Executive Summary</h3>
    <div class="exec-verdict">${verdict}</div>
    ${findings?.length ? `
    <div class="exec-findings">
      ${findings.map(f => `
        <div class="exec-finding">
          <span class="exec-finding-icon">${f.icon || '\u2022'}</span>
          <div><strong>${esc(f.title || '')}</strong><br><span class="exec-finding-detail">${f.detail || ''}</span></div>
        </div>
      `).join('')}
    </div>` : ''}
  </section>` : ''}

  <!-- Content Audit Summary -->
  ${contentAudit?.pages?.length ? `
  <section class="content-audit-section">
    <h3 class="subsection-heading">Content Audit <span class="help-text">${contentAudit.pages.length} pages scanned</span></h3>
    <div class="ca-grid">
      ${contentAudit.pages.slice(0, 5).map(p => {
        const score = p.seoScore || p.score || 0;
        const color = score >= 80 ? 'var(--success)' : score >= 50 ? 'var(--sev-medium)' : 'var(--sev-critical)';
        const path = (p.url || '').replace(new RegExp('^https?://[^/]+'), '') || '/';
        return `<div class="ca-card"><span class="ca-score" style="color:${color}">${score}</span><span class="ca-path">${esc(path)}</span></div>`;
      }).join('')}
    </div>
    ${contentAudit.pages.length > 5 ? '<p class="help-text">Showing top 5 of ' + contentAudit.pages.length + ' pages</p>' : ''}
  </section>` : `
  <section class="content-audit-section">
    <h3 class="subsection-heading">Content Audit</h3>
    <div class="empty-state-card"><p>No pages scanned yet.</p><button class="btn-small" onclick="triggerContentCrawl()">Scan My Pages</button></div>
  </section>`}

  <!-- Data source footer -->
  <footer class="pulse-footer">
    <span>Data: Google Search Console${meta.gscEndDate ? ' (through ' + esc(meta.gscEndDate) + ' — Google has a 2-3 day processing delay, this is normal)' : ''}, Bing Webmaster Tools, Cloudflare Analytics</span>
    <span>·</span>
    <span>Last analyzed: ${esc(meta.timestamp)}</span>
  </footer>

</main>


<!-- ═══════ ACTION VIEW ═══════ -->
<main class="view view-action" id="view-action">
  <div class="action-empty" id="action-empty">
    <div class="action-empty-content">
      <div class="action-empty-icon">▶</div>
      <h2>Ready to improve your search visibility?</h2>
      <p>Pick any priority and get step-by-step guidance for each page that needs work.</p>
      <div class="action-quick-picks">
        <p class="aqp-label">Quick start — pick one:</p>
        ${top3.slice(0, 3).map((p, i) => `
          <button class="aqp-btn" onclick="startPriority('${esc(p.id)}')">
            <span class="aqp-num">#${i+1}</span>
            <span class="aqp-text">${esc(truncate(p.title, 60))}</span>
            <span class="aqp-arrow">→</span>
          </button>
        `).join('')}
      </div>
      <button class="btn-secondary" onclick="switchView('pulse')" style="margin-top:var(--space-lg)">← Back to Pulse</button>
    </div>
  </div>

  <!-- Filled dynamically when user clicks Start -->
  <div class="action-flow" id="action-flow" style="display:none">
    <div class="action-header">
      <button class="back-link" onclick="exitActionView()">← Back to Pulse</button>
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
      <button class="btn-secondary" id="action-skip" onclick="actionSkipPage()">Skip this page</button>      <button class="btn-small" id="action-note" onclick="addProgressNote()">Add Note</button>      <button class="btn-primary" id="action-done" onclick="actionDonePage()">Done → Next Page</button>
    </div>
  </div>
</main>


<!-- ═══════ EXPLORE VIEW ═══════ -->
<main class="view view-explore" id="view-explore">

  <section class="explore-header">
    <h2>Deep Dive: ${esc(meta.siteDomain)}</h2>
    <p class="section-desc">Explore all your search data, keyword trends, geographic reach, and every insight we've found. Use filters to focus on what matters most.</p>
  </section>

  <!-- Keyword sparklines -->
  <section class="explore-section">
    <h2 class="section-heading">Keyword Ranking Trends</h2>
    <p class="section-desc">How your top keywords are performing over time. Green = improving position, Red = losing position.</p>
    <div class="sparkline-container" id="explore-sparklines"></div>
  </section>

  <section class="explore-section">
    <h2 class="section-heading">Keyword Opportunity Map</h2>
    <p class="section-desc">Each dot is a keyword. X = impressions (how often you appear), Y = position (where you rank). <strong>Bottom-right quadrant = high visibility but poor ranking</strong> — these are your biggest opportunities.</p>
    <div class="chart-legend">
      <span class="legend-item"><span class="legend-dot" style="background:var(--success)"></span> Top 3</span>
      <span class="legend-item"><span class="legend-dot" style="background:var(--sev-medium)"></span> Page 1 (4-10)</span>
      <span class="legend-item"><span class="legend-dot" style="background:var(--sev-high)"></span> Page 2 (11-20)</span>
      <span class="legend-item"><span class="legend-dot" style="background:var(--sev-critical)"></span> Page 3+ (20+)</span>
    </div>
    <div class="chart-container" id="explore-scatter"></div>
  </section>

  <section class="explore-section">
    <h2 class="section-heading">Geographic Reach <span class="help-text">${(d.geoData?.rows || []).length} countries</span></h2>
    <p class="section-desc">Where your search traffic comes from. CTR of 0% means users see your listing but don't click — your titles and descriptions may not resonate in that market.</p>
    <div class="geo-table-container" id="explore-geo"></div>
  </section>

  <section class="explore-section">
    <h2 class="section-heading">All Insights & Recommendations <span class="count-badge">${ranked.length}</span></h2>
    <p class="section-desc">Every actionable finding from our analysis. Click "Start →" on any row to get page-by-page instructions.</p>
    <div class="explore-filter-bar">
      <button class="filter-btn active" data-filter="all" onclick="filterExplore('all', this)">All (${ranked.length})</button>
      <button class="filter-btn" data-filter="critical" onclick="filterExplore('critical', this)">Critical</button>
      <button class="filter-btn" data-filter="high" onclick="filterExplore('high', this)">High</button>
      <button class="filter-btn" data-filter="medium" onclick="filterExplore('medium', this)">Medium</button>
      <button class="filter-btn" data-filter="low" onclick="filterExplore('low', this)">Low</button>
    </div>
    <div class="explore-insights" id="explore-insights">
      ${ranked.map((p, i) => renderExploreRow(p, i)).join('')}
    </div>
    ${ranked.length === 0 ? '<p class="empty-state">No insights yet — click ⟳ in the top bar to run an analysis.</p>' : ''}
  </section>
</main>


<!-- ═══════ NOTE MODAL ═══════ -->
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

<!-- Toast -->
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

<!-- Data payload -->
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

function renderKPICard(label, value, delta, modifier, context) {
  const deltaHTML = delta != null
    ? `<span class="kpi-delta ${modifier === 'lower-better' ? (delta < 0 ? 'positive' : delta > 0 ? 'negative' : '') : (delta > 0 ? 'positive' : delta < 0 ? 'negative' : '')}">${delta > 0 ? '+' : ''}${typeof delta === 'number' ? delta.toFixed(1) : delta}%</span>`
    : '';
  return `
    <div class="kpi-card" ${context ? `title="${esc(context)}"` : ''}>
      <span class="kpi-value">${value}</span>
      <span class="kpi-label">${label} ${deltaHTML}</span>
      ${context ? `<span class="kpi-context">${esc(context)}</span>` : ''}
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
  const statusLabel = p.status === 'completed' ? '\u2705' : p.status === 'acted' ? '\ud83d\udfe6' : p.status === 'dismissed' ? '\u274c' : '';
  return `
    <div class="explore-row" data-severity="${p.severity}" data-status="${p.status || 'not-started'}" data-id="${esc(p.id)}">
      <span class="er-dot">${severityDot}</span>
      <span class="er-title">${esc(p.title)}</span>
      <span class="er-status">${statusLabel}</span>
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
    meta: d.meta,
    siteStats: d.siteStats || {},
    keywordTrends: d.keywordTrends || {},
    verdict: d.verdict || null,
    aiSummary: d.aiSummary || null
  };
  return JSON.stringify(payload).replace(/<\//g, '<\\/');
}
