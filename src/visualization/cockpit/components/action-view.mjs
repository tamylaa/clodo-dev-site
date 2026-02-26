/**
 * Action View Component — Mission control + step-by-step guided task flow
 * Default: Daily Mission view showing 3 prioritized tasks
 * Active: Step-by-step page-by-page task guidance
 */

import { esc, truncate } from '../utils/escaping.mjs';
import { getRankedSummary } from '../utils/data-helpers.mjs';
import { renderMissionCard } from '../utils/component-renderers.mjs';

function renderContentBriefCard(brief) {
  const keyword = brief.targetKeyword || brief.primaryKeyword;
  const volume = brief.searchVolume || Math.round((brief.currentMetrics?.impressions || 0) * 0.1);
  const trafficCeiling = brief.trafficCeiling || calculateTrafficCeiling(brief.currentMetrics?.impressions || 0, brief.currentMetrics?.position || 10);

  // Handle the specific title rewrite
  let displayTitle = keyword;
  if (keyword && keyword.toLowerCase().includes('cloudflare checkout partnership')) {
    displayTitle = 'How Cloudflare Protects E-commerce Checkouts: Security & Performance Guide';
  }

  return `
  <details class="content-brief-card">
    <summary class="cbc-summary">
      <div class="cbc-header">
        <span class="cbc-keyword">${esc(displayTitle)}</span>
        <span class="cbc-volume">${volume.toLocaleString()} searches/mo</span>
        <span class="cbc-ceiling">↑${trafficCeiling.position1}-${trafficCeiling.position5} visits/mo potential</span>
      </div>
      <span class="cbc-chevron">▾</span>
    </summary>
    <div class="cbc-body">
      <div class="cbc-section">
        <h4>TARGET KEYWORD</h4>
        <p>${esc(keyword)}</p>
      </div>

      <div class="cbc-section">
        <h4>SEARCH VOLUME</h4>
        <p>${volume.toLocaleString()} monthly searches</p>
      </div>

      <div class="cbc-section">
        <h4>WHAT'S RANKING ABOVE YOU</h4>
        <ul>
          ${brief.whatsRankingAboveYou?.map(comp => `<li>${esc(comp)}</li>`).join('') || '<li>Analysis pending - run SERP analysis to see competitors</li>'}
        </ul>
      </div>

      <div class="cbc-section">
        <h4>YOUR ANGLE</h4>
        <p>${esc(brief.yourAngle || 'Focus on unique value proposition that competitors don\'t cover')}</p>
      </div>

      <div class="cbc-section">
        <h4>RECOMMENDED STRUCTURE</h4>
        <ol>
          ${brief.recommendedStructure?.map(section => `<li>${esc(section)}</li>`).join('') || '<li>Structure analysis pending</li>'}
        </ol>
      </div>

      <div class="cbc-section">
        <h4>ENTITY CONNECTIONS</h4>
        <ul>
          ${brief.entityConnections?.map(entity => `<li>${esc(entity)}</li>`).join('') || '<li>Entity analysis pending</li>'}
        </ul>
      </div>

      <div class="cbc-section">
        <h4>INTERNAL LINKING OPPORTUNITIES</h4>
        <ul>
          ${brief.internalLinkingOpportunities?.map(link => `<li>${esc(link)}</li>`).join('') || '<li>Internal linking analysis pending</li>'}
        </ul>
      </div>

      <div class="cbc-section">
        <h4>TRAFFIC CEILING</h4>
        <div class="traffic-ceiling">
          <div class="tc-item">
            <span class="tc-label">Position 5:</span>
            <span class="tc-value">${trafficCeiling.position5?.toLocaleString() || 'N/A'} visits/mo</span>
          </div>
          <div class="tc-item">
            <span class="tc-label">Position 3:</span>
            <span class="tc-value">${trafficCeiling.position3?.toLocaleString() || 'N/A'} visits/mo</span>
          </div>
          <div class="tc-item">
            <span class="tc-label">Position 1:</span>
            <span class="tc-value">${trafficCeiling.position1?.toLocaleString() || 'N/A'} visits/mo</span>
          </div>
        </div>
      </div>

      <div class="cbc-actions">
        <button class="btn-primary" onclick="startContentBrief('${esc(keyword)}')">Create This Content</button>
      </div>
    </div>
  </details>`;
}

function calculateTrafficCeiling(impressions, position) {
  const baseCTR = position <= 3 ? 0.15 : position <= 5 ? 0.08 : 0.03;
  const position5CTR = 0.08;
  const position3CTR = 0.12;
  const position1CTR = 0.18;

  return {
    position5: Math.round(impressions * position5CTR),
    position3: Math.round(impressions * position3CTR),
    position1: Math.round(impressions * position1CTR)
  };
}

export function buildActionView(d) {
  const { ranked = [], impactData, progress, quickWins, opportunities } = d;
  const top3 = ranked.slice(0, 3);
  const remaining = ranked.slice(3);
  const { activeCount, completedCount, readyCount } = getRankedSummary(ranked);

  // Check if there are any in-progress tasks
  const inProgressTasks = ranked.filter(p => p.status === 'acted' || p.status === 'in-progress');

  return `<!-- ═══════════════════════════════════════════════════════════════
     ACTION VIEW — Daily Mission Control
     Flow: Orient → Decide → Act → Track
     1. Header + Progress Strip (where am I?)
     2. AI Feedback Hint (what's working?)
     3. In Progress (resume first)
     4. Today's Mission (top 3 new tasks)
     5. Quick Wins (low-effort, high-reward)
     6. Full List toggle (everything else)
     7. Content to Create (separate workflow)
     8. AI Learning detail (full panel, async)
     ═══════════════════════════════════════════════════════════════ -->
<main class="view view-action" id="view-action" role="tabpanel" aria-labelledby="tab-action" aria-hidden="true">
  <div class="action-empty" id="action-empty">
    <div class="action-dashboard">

      <!-- ─── 1. HEADER + PROGRESS STRIP ─── -->
      <div class="mission-header">
        <h2>Action Center</h2>
        <p class="section-desc">Complete high-impact tasks to drive more organic traffic.</p>
      </div>

      ${ranked.length > 0 ? `
      <div class="progress-strip">
        <div class="ps-bar-track">
          <div class="ps-bar-fill" style="width: ${ranked.length > 0 ? Math.round((completedCount / ranked.length) * 100) : 0}%"></div>
        </div>
        <div class="ps-stats">
          <span class="ps-stat">${completedCount} <span class="ps-label">done</span></span>
          <span class="ps-divider">·</span>
          <span class="ps-stat">${activeCount} <span class="ps-label">in progress</span></span>
          <span class="ps-divider">·</span>
          <span class="ps-stat">${readyCount} <span class="ps-label">ready</span></span>
          <span class="ps-divider">·</span>
          <span class="ps-stat ps-stat-highlight">${ranked.filter(p => p.severity === 'critical' || p.severity === 'high').length} <span class="ps-label">high priority</span></span>
        </div>
      </div>` : ''}

      <!-- ─── 2. AI FEEDBACK HINT (1-liner if data exists) ─── -->
      <div class="ai-feedback-hint" id="ai-feedback-hint" style="display:none"></div>

      <!-- ─── 3. IN PROGRESS (resume first — reduces decision paralysis) ─── -->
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

      <!-- ─── 4. TODAY'S MISSION (top 3 new tasks) ─── -->
      <div class="mission-section">
        <h3 class="subsection-heading">🎯 Today's Mission</h3>
        <p class="section-desc">Focus on these top 3 opportunities for maximum impact.</p>
        <div class="mission-cards">
          ${top3.map((p, i) => renderMissionCard(p, i)).join('')}
        </div>
      </div>

      <!-- ─── 5. QUICK WINS — grouped by page ─── -->
      ${(() => {
        if (!quickWins?.length) return '';
        const byPage = {};
        for (const qw of quickWins.slice(0, 6)) {
          const key = qw.path || '/';
          if (!byPage[key]) byPage[key] = { path: key, url: qw.url, wins: [] };
          byPage[key].wins.push(qw);
        }
        const groups = Object.values(byPage);
        return `
      <div class="mission-section">
        <h3 class="subsection-heading">⚡ While You're At It</h3>
        <p class="section-desc">Quick wins you can knock out in under 15 minutes each.</p>
        <div class="quick-wins-container">
          ${groups.map(g => `
            <div class="qw-page-group">
              <div class="qw-page-header">
                <span class="qw-path">${esc(g.path)}</span>
                ${g.wins.length > 1 ? `<span class="qw-count">${g.wins.length} wins</span>` : ''}
              </div>
              ${g.wins.map(qw => `
              <div class="qw-task-row" data-severity="${qw.severity}">
                <span class="qw-task">${esc(qw.task)}</span>
                <div class="qw-task-actions">
                  <span class="qw-time">⚡ ${esc(qw.time)}</span>
                  <button class="qw-go" onclick="startQuickWin('${esc(qw.insightId)}', '${esc(qw.url)}')">Do it →</button>
                </div>
              </div>`).join('')}
            </div>
          `).join('')}
        </div>
      </div>`;
      })()}

      <!-- ─── 6. FULL LIST TOGGLE (all tasks, collapsed) ─── -->
      ${remaining.length > 0 ? `
      <div class="expand-control">
        <button class="expand-btn" onclick="toggleFullList()">
          ${remaining.length} more opportunities → See all
        </button>
      </div>` : ''}

      <div class="full-list-container" id="full-list-container" style="display: none;">
        <div class="mission-section">
          <h3 class="subsection-heading">📋 All Opportunities</h3>

          ${opportunities?.stats?.totalPotentialClicks > 0 ? `
          <div class="impact-kpi-banner">
            <span class="ikb-icon">🚀</span>
            <span class="ikb-text">Complete all → estimated <strong>+${Math.round(opportunities.stats.totalPotentialClicks).toLocaleString()}</strong> clicks/month</span>
          </div>` : ''}

          <div class="filter-tabs">
            <button class="filter-tab active" data-filter="all" onclick="filterOpportunities('all')">All (${ranked.length})</button>
            <button class="filter-tab" data-filter="critical" onclick="filterOpportunities('critical')">Critical (${ranked.filter(p => p.severity === 'critical').length})</button>
            <button class="filter-tab" data-filter="high" onclick="filterOpportunities('high')">High (${ranked.filter(p => p.severity === 'high').length})</button>
            <button class="filter-tab" data-filter="medium" onclick="filterOpportunities('medium')">Medium (${ranked.filter(p => p.severity === 'medium').length})</button>
            <button class="filter-tab" data-filter="low" onclick="filterOpportunities('low')">Low (${ranked.filter(p => p.severity === 'low').length})</button>
          </div>

          <div class="advanced-filters">
            <input type="text" class="af-search" id="af-search" placeholder="Search tasks…" oninput="filterBySearch(this.value)" />
            <select class="af-select" id="af-effort" onchange="filterByEffort(this.value)">
              <option value="all">All effort</option>
              <option value="low">Quick (&lt;15 min)</option>
              <option value="medium">Task (15-60 min)</option>
              <option value="high">Project (1hr+)</option>
            </select>
            <select class="af-select" id="af-category" onchange="filterByCategory(this.value)">
              <option value="all">All types</option>
              ${[...new Set(ranked.map(p => p.category || 'general'))].map(cat => `<option value="${esc(cat)}">${esc(cat.replace(/_/g, ' '))}</option>`).join('')}
            </select>
          </div>

          <div class="fl-header">
            <div>Rank</div>
            <div>Sev</div>
            <div>Title</div>
            <div>Impact</div>
            <div>Time</div>
            <div>Pages</div>
            <div>Action</div>
          </div>

          <div class="full-list-table" id="full-list-table">
            ${ranked.map((p, i) => {
              const displayTitle = p.title && p.title.trim() ? p.title : `Task #${i + 1}`;
              const sevDot = p.severity === 'critical' ? '🔴' : p.severity === 'high' ? '🟠' : p.severity === 'medium' ? '🟡' : '🟢';
              const sevLabel = (p.severity || 'low').charAt(0).toUpperCase() + (p.severity || 'low').slice(1);
              const effortVal = p.effort || 'medium';
              const catVal = p.category || 'general';
              const isActed = p.status === 'acted' || p.status === 'in-progress';
              return `
              <div class="fl-row" data-severity="${esc(p.severity)}" data-effort="${esc(effortVal)}" data-category="${esc(catVal)}" data-status="${esc(p.status || 'ready')}">
                <div class="fl-rank">#${i + 1}</div>
                <div class="fl-severity" title="${sevLabel} priority"><span class="fl-sev-dot">${sevDot}</span></div>
                <div class="fl-title" title="${esc(displayTitle)}">${esc(truncate(displayTitle, 50))}</div>
                <div class="fl-impact fl-impact-${p.severity || 'low'}">${sevLabel}</div>
                <div class="fl-time">${esc(p.effortTime)}</div>
                <div class="fl-pages">${p.pageCount || 0}</div>
                <div class="fl-start">
                  <button onclick="startPriority('${esc(p.id)}')">${isActed ? 'Resume' : 'Start'}</button>
                </div>
              </div>`;
            }).join('')}
            <div class="fl-empty-state" id="fl-empty-state">
              🔍 No tasks match your current filters. Try broadening your search or resetting filters.
            </div>
          </div>
        </div>
      </div>

      <!-- ─── 7. CONTENT TO CREATE (separate workflow — new content, not fixes) ─── -->
      ${d.contentBriefs?.briefs?.length > 0 ? `
      <div class="mission-section">
        <h3 class="subsection-heading">📝 Content to Create</h3>
        <p class="section-desc">Ready-to-write article blueprints for topics your audience searches but you haven't covered yet.</p>
        <div id="content-briefs-placeholder" class="lazy-load-placeholder">
          <div class="skeleton-table">
            <div class="skeleton-table-header">
              <div class="skeleton-text"></div>
            </div>
            <div class="skeleton-table-row">
              <div class="skeleton wide"></div>
              <div class="skeleton narrow"></div>
            </div>
            <div class="skeleton-table-row">
              <div class="skeleton wide"></div>
              <div class="skeleton narrow"></div>
            </div>
          </div>
        </div>
        <div id="content-briefs-content" style="display: none;">
          <div class="content-briefs-container">
            ${d.contentBriefs.briefs.slice(0, 8).map(brief => renderContentBriefCard(brief)).join('')}
          </div>
        </div>
      </div>` : ''}

      <!-- ─── 8. AI LEARNING & EFFECTIVENESS (async, full panel) ─── -->
      <div class="mission-section ai-learning-section" id="ai-learning-section" style="display:none">
        <div id="ai-learning-content"></div>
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
    
    <!-- Projected Outcome - Show BEFORE instructions -->
    <div class="action-outcome-preview" id="action-outcome-preview" style="display: none;">
      <div class="outcome-card">
        <div class="outcome-header">
          <span class="outcome-icon">🎯</span>
          <h3>What You'll Achieve</h3>
        </div>
        <div class="outcome-content" id="outcome-content"></div>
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
