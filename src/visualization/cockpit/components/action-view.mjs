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
  const { ranked, impactData, progress, quickWins } = d;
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

      <!-- WHILE YOU'RE AT IT (Quick Wins) -->
      ${quickWins?.length > 0 ? `
      <div class="mission-section">
        <h3 class="subsection-heading">⚡ While You're At It</h3>
        <p class="section-desc">Quick wins you can knock out in under 15 minutes each.</p>
        <div class="quick-wins-container">
          ${quickWins.slice(0, 3).map(qw => `
            <div class="qw-card" data-severity="${qw.severity}">
              <div class="qw-header">
                <span class="qw-path">${esc(qw.path)}</span>
                <span class="qw-time">⚡ ${esc(qw.time)}</span>
              </div>
              <span class="qw-task">${esc(qw.task)}</span>
              <button class="qw-go" onclick="startQuickWin('${esc(qw.insightId)}', '${esc(qw.url)}')">Do it →</button>
            </div>
          `).join('')}
        </div>
      </div>` : ''}

      <!-- CONTENT TO CREATE (briefs for new content) -->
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
              const displayTitle = p.title && p.title.trim() ? p.title : `Task #${i + 1}`;
              return `
              <div class="fl-row" data-severity="${p.severity}">
                <div class="fl-rank">#${i + 1}</div>
                <div class="fl-title" title="${esc(displayTitle)}">${esc(truncate(displayTitle, 50))}</div>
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
