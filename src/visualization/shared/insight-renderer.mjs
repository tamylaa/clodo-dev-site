/**
 * Insight Renderer — Renders computed insights and AI recommendations as HTML cards.
 * Handles collapsible per-page task tracking with independent lifecycle management.
 */

import { escHtml } from './section-renderers.mjs';
import {
  RECOMMENDATION_STATUS,
  RECOMMENDATION_STATUS_ICONS,
  RECOMMENDATION_STATUS_LABELS,
} from '../../config/recommendation-lifecycle.mjs';

const DONE_RECOMMENDATION_STATUSES = new Set([
  RECOMMENDATION_STATUS.COMPLETED,
  RECOMMENDATION_STATUS.VERIFIED,
]);

function getRecommendationStatusBadge(status = RECOMMENDATION_STATUS.GENERATED) {
  const icon = RECOMMENDATION_STATUS_ICONS[status] || RECOMMENDATION_STATUS_ICONS.generated;
  const label = RECOMMENDATION_STATUS_LABELS[status] || RECOMMENDATION_STATUS_LABELS.generated;
  return `${icon} ${label}`;
}

/**
 * Render computed insights as HTML cards with per-page progress tracking.
 */
export function renderComputedInsights(insights, recStatusMap) {
  if (!insights?.length) {
    return '';
  }

  return insights
    .map((insight) => {
      const status = recStatusMap.get(insight.id);
      const effectiveStatus = status?.status || RECOMMENDATION_STATUS.GENERATED;
      const statusClass = `rec-status-${effectiveStatus}`;
      const statusLabel = getRecommendationStatusBadge(effectiveStatus);

      const hasPageDetails = insight.pageDetails && insight.pageDetails.length > 0;

      // Render page-specific recommendation cards with per-page lifecycle tracking
      const pageCardsHTML = hasPageDetails
        ? renderPageDetailCards(insight.pageDetails, insight.id, recStatusMap)
        : '';

      // Render generic action list (fallback when no page details)
      const genericActionsHTML =
        !hasPageDetails && insight.actions?.length
          ? `
      <div class="insight-actions">
        ${insight.actions
          .slice(0, 5)
          .map((action) => `<div class="action-step">• ${escHtml(action)}</div>`)
          .join('')}
      </div>
    `
          : '';

      // Per-page progress summary (replaces insight-level lifecycle bar when pages have individual tracking)
      let lifecycleHTML = '';
      if (hasPageDetails) {
        const pageCount = insight.pageDetails.length;
        let doneCount = 0;
        let inProgressCount = 0;
        let dismissedCount = 0;
        for (let i = 0; i < pageCount; i++) {
          const subId = `${insight.id}::page-${i}`;
          const subStatus = recStatusMap.get(subId)?.status || RECOMMENDATION_STATUS.GENERATED;
          if (DONE_RECOMMENDATION_STATUSES.has(subStatus)) {
            doneCount++;
          } else if (subStatus === RECOMMENDATION_STATUS.ACTED) {
            inProgressCount++;
          } else if (subStatus === RECOMMENDATION_STATUS.DISMISSED) {
            dismissedCount++;
          }
        }
        const remaining = pageCount - doneCount - dismissedCount;
        const allDone = doneCount === pageCount;
        const progressPct = Math.round((doneCount / pageCount) * 100);

        lifecycleHTML = `
        <div class="page-progress-summary">
          <div class="page-progress-bar-track">
            <div class="page-progress-bar-fill" style="width:${progressPct}%"></div>
          </div>
          <div class="page-progress-text">
            ${
              allDone
                ? '🎉 All pages done!'
                : `✅ ${doneCount}/${pageCount} pages completed` +
                  (inProgressCount > 0 ? ` · 🔧 ${inProgressCount} in progress` : '') +
                  (remaining > 0 ? ` · ${remaining} remaining` : '')
            }
          </div>
        </div>
      `;
      } else {
        lifecycleHTML = renderInsightLifecycleBar(insight.id, effectiveStatus, status);
      }

      return `
      <div class="insight-card severity-${insight.severity}" data-rec-status="${effectiveStatus}">
        <div class="insight-header">
          <div class="insight-title">${escHtml(insight.title)}</div>
          <div class="rec-status-badge ${statusClass}">${statusLabel}</div>
        </div>
        <div class="insight-why">${escHtml(insight.why || '')}</div>
        ${pageCardsHTML}
        ${genericActionsHTML}
        <div class="insight-evidence">${escHtml(insight.evidence || '')}</div>
        ${lifecycleHTML}
      </div>
    `;
    })
    .join('');
}

/**
 * Render the lifecycle bar for an insight-level (non-page) recommendation.
 */
function renderInsightLifecycleBar(insightId, effectiveStatus, status) {
  return `
    <div class="rec-lifecycle-bar">
      ${
        effectiveStatus === RECOMMENDATION_STATUS.GENERATED ||
        effectiveStatus === RECOMMENDATION_STATUS.VIEWED
          ? `
        <button class="rec-btn rec-btn-start" onclick="recAction('start', '${insightId}', this)">🚀 Start Working</button>
        <button class="rec-btn rec-btn-dismiss" onclick="recAction('dismiss', '${insightId}', this)">⏭ Dismiss</button>
      `
          : effectiveStatus === RECOMMENDATION_STATUS.ACTED
            ? `
        <button class="rec-btn rec-btn-progress" onclick="recAddNote('${insightId}', this)">📝 Add Note</button>
        <button class="rec-btn" style="background:#ecfeff;color:#0f766e;border-color:#99f6e4" onclick="recAction('verify', '${insightId}', this)">🧪 Verify & Close</button>
        <button class="rec-btn rec-btn-complete" onclick="recAction('complete', '${insightId}', this)">✅ Mark Complete</button>
        <button class="rec-btn rec-btn-dismiss" onclick="recAction('dismiss', '${insightId}', this)">⏭ Dismiss</button>
      `
            : effectiveStatus === RECOMMENDATION_STATUS.COMPLETED
              ? `
        <button class="rec-btn" style="background:#ecfeff;color:#0f766e;border-color:#99f6e4;cursor:pointer" onclick="recAction('verify', '${insightId}', this)">🧪 Run Proof Check</button>
        <button class="rec-btn" style="background:#f0fdf4;color:#15803d;border-color:#bbf7d0;cursor:pointer" onclick="viewTimeline('${insightId}', this)">📊 View Impact</button>
        <span style="font-size: 0.8rem; color: var(--text-light);">🎯 Impact measured at 7, 14, 28 days</span>
      `
              : effectiveStatus === RECOMMENDATION_STATUS.VERIFIED
                ? `
        <button class="rec-btn" style="background:#f0fdf4;color:#15803d;border-color:#bbf7d0;cursor:pointer" onclick="viewTimeline('${insightId}', this)">📊 View Proof</button>
        <span style="font-size: 0.8rem; color: var(--text-light);">✅ Closure proof validated</span>
      `
                : effectiveStatus === RECOMMENDATION_STATUS.DISMISSED
                  ? `
        <span style="font-size: 0.8rem; color: var(--text-light);">Dismissed: ${escHtml(status?.reason || 'not specified')}</span>
      `
                  : `
        <button class="rec-btn rec-btn-start" onclick="recAction('start', '${insightId}', this)">🚀 Start Working</button>
        <button class="rec-btn rec-btn-dismiss" onclick="recAction('dismiss', '${insightId}', this)">⏭ Dismiss</button>
      `
      }
    </div>
    ${
      status?.progressNotes?.length
        ? `
      <div class="rec-progress-notes">
        <div style="font-size: 0.75rem; font-weight: 600; color: var(--text-light); margin-bottom: 0.3rem;">📝 Progress Notes</div>
        ${status.progressNotes
          .map(
            (note) => `
          <div class="rec-progress-note">
            <span class="rec-note-time">${new Date(note.timestamp).toLocaleDateString()}</span>
            <span>${escHtml(note.note)}</span>
          </div>
        `
          )
          .join('')}
      </div>
    `
        : ''
    }
  `;
}

/**
 * Render page-specific recommendation cards within an insight.
 * Shows before/after titles, affected keywords, effort badges, copy buttons.
 * Each card is collapsible with independent lifecycle tracking.
 */
export function renderPageDetailCards(pageDetails, insightId, recStatusMap) {
  if (!pageDetails || pageDetails.length === 0) {
    return '';
  }
  insightId = insightId || 'insight';
  recStatusMap = recStatusMap || new Map();

  return `
    <div class="page-recommendations">
      ${pageDetails
        .map((pd, idx) => {
          const subId = `${insightId}::page-${idx}`;
          const subStatus = recStatusMap.get(subId)?.status || RECOMMENDATION_STATUS.GENERATED;
          const subStatusData = recStatusMap.get(subId);
          const isDone = DONE_RECOMMENDATION_STATUSES.has(subStatus);
          const isDismissed = subStatus === RECOMMENDATION_STATUS.DISMISSED;
          const isInProgress = subStatus === RECOMMENDATION_STATUS.ACTED;
          const statusIcon = isDone ? '✅' : isDismissed ? '⏭' : isInProgress ? '🔧' : '⬜';
          const doneClass = isDone ? ' page-rec-done' : isDismissed ? ' page-rec-dismissed' : '';

          const pageLink = pd.url
            ? `<a href="${escHtml(pd.url)}" target="_blank" rel="noopener" class="page-rec-url">${escHtml(pd.path || pd.url)}</a>`
            : `<span class="page-rec-url">${escHtml(pd.path || 'Unknown page')}</span>`;

          // Metrics badges
          const metricsBadges = [
            pd.position ? `<span class="metric-badge">Pos ${pd.position.toFixed(1)}</span>` : '',
            pd.impressions
              ? `<span class="metric-badge">${pd.impressions.toLocaleString()} imp</span>`
              : '',
            pd.clicks !== undefined
              ? `<span class="metric-badge ${pd.clicks === 0 ? 'metric-badge-critical' : ''}">${pd.clicks} clicks</span>`
              : '',
          ]
            .filter(Boolean)
            .join('');

          const kwCount = pd.keywords?.length || (pd.query ? 1 : 0);
          const kwSummary =
            kwCount > 0
              ? `<span class="metric-badge">🔑 ${kwCount} keyword${kwCount !== 1 ? 's' : ''}</span>`
              : '';
          const impactBadge = pd.projectedClicks
            ? `<span class="impact-estimate" style="margin-left:0">📈 +${pd.projectedClicks} clicks/mo</span>`
            : '';

          // Keywords section
          const keywordsHTML = renderKeywordsSection(pd);

          // What to do steps
          const whatToDoHTML = pd.whatToDo?.length
            ? `
          <div class="action-steps-box">
            <div class="action-steps-title">✅ What to do:</div>
            ${pd.whatToDo.map((step, i) => `<div class="action-step-item"><strong>${i + 1}.</strong> ${escHtml(step)}</div>`).join('')}
          </div>
        `
            : '';

          // Before/After comparisons
          const titleCompare = renderBeforeAfterTitle(pd);
          const descCompare = renderBeforeAfterDescription(pd);

          // Problem diagnosis
          const problemHTML =
            pd.titleProblem || pd.problem
              ? `<div class="action-reason">💡 ${escHtml(pd.titleProblem || pd.problem)}</div>`
              : '';

          // Effort badge
          const effortHTML = pd.effort
            ? `<span class="effort-badge effort-${pd.effort}">${pd.effort === 'low' ? '⚡' : pd.effort === 'medium' ? '🔧' : '🏗️'} ${escHtml(pd.effortTime || pd.effort)}</span>`
            : '';

          // Per-page lifecycle bar
          const pageLifecycleHTML = renderPageLifecycleBar(subId, subStatus, subStatusData);

          // Progress notes
          const subNotes = subStatusData?.progressNotes || [];
          const notesHTML = subNotes.length
            ? `
          <div class="rec-progress-notes">
            <div style="font-size:0.75rem;font-weight:600;color:var(--text-light);margin-bottom:0.3rem">📝 Notes</div>
            ${subNotes
              .map(
                (note) => `
              <div class="rec-progress-note">
                <span class="rec-note-time">${new Date(note.addedAt || note.timestamp).toLocaleDateString()}</span>
                <span>${escHtml(note.text || note.note)}</span>
              </div>
            `
              )
              .join('')}
          </div>
        `
            : '';

          return `
          <div class="page-rec-card${doneClass}" data-page-status="${subStatus}">
            <div class="page-rec-toggle" onclick="togglePageCard(this)">
              <div class="page-rec-toggle-left">
                <span class="page-status-icon">${statusIcon}</span>
                ${pageLink}
              </div>
              <div class="page-rec-toggle-right">
                ${metricsBadges}
                ${kwSummary}
                ${impactBadge}
                ${effortHTML}
                <span class="page-rec-chevron">▸</span>
              </div>
            </div>
            <div class="page-rec-body">
              ${keywordsHTML}
              ${whatToDoHTML}
              ${titleCompare}
              ${descCompare}
              ${problemHTML}
              ${pageLifecycleHTML}
              ${notesHTML}
            </div>
          </div>
        `;
        })
        .join('')}
    </div>
  `;
}

// ── Private helpers for page detail cards ─────────────────────────────────

function renderKeywordsSection(pd) {
  if (pd.keywords?.length > 1) {
    return `
      <div class="page-rec-keywords-list">
        <div class="keywords-list-title">🔑 ${pd.keywords.length} keywords ranking on this page:</div>
        ${pd.keywords
          .map(
            (k) => `
          <div class="keyword-row">
            <span class="keyword-tag">"${escHtml(k.query)}"</span>
            <span class="metric-badge">pos ${k.position != null ? k.position.toFixed(1) : '?'}</span>
            <span class="metric-badge">${k.impressions || 0} imp</span>
          </div>
        `
          )
          .join('')}
      </div>
    `;
  } else if (pd.query) {
    return `<div class="page-rec-keyword">🔑 "${escHtml(pd.query)}"</div>`;
  } else if (pd.keywords?.length === 1) {
    return `<div class="page-rec-keyword">🔑 "${escHtml(pd.keywords[0].query)}" — pos ${pd.keywords[0].position != null ? pd.keywords[0].position.toFixed(1) : '?'}, ${pd.keywords[0].impressions || 0} imp</div>`;
  }
  return '';
}

function renderBeforeAfterTitle(pd) {
  if (!pd.currentTitle && !pd.suggestedTitle) {
    return '';
  }
  return `
    <div class="before-after">
      ${
        pd.currentTitle
          ? `
        <div class="before-box">
          <div class="ba-label">Current Title</div>
          <div class="ba-text">${escHtml(pd.currentTitle)}</div>
          <button class="copy-btn" onclick="copyText('${escHtml(pd.currentTitle).replace(/'/g, "\\'")}', this)">📋</button>
        </div>
      `
          : `
        <div class="before-box">
          <div class="ba-label">Current Title</div>
          <div class="ba-text" style="opacity:0.6;font-style:italic">Not yet scanned — click "🔍 Scan My Pages" above to see your actual title</div>
        </div>
      `
      }
      ${
        pd.suggestedTitle
          ? `
        <div class="after-box">
          <div class="ba-label">${pd.currentTitle ? '✨ Suggested Title' : '✨ Suggested Title (template — scan pages for a tailored rewrite)'}</div>
          <div class="ba-text">${escHtml(pd.suggestedTitle)}</div>
          <button class="copy-btn" onclick="copyText('${escHtml(pd.suggestedTitle).replace(/'/g, "\\'")}', this)">📋 Copy</button>
        </div>
      `
          : ''
      }
    </div>
  `;
}

function renderBeforeAfterDescription(pd) {
  if (!pd.currentDescription && !pd.suggestedDescription) {
    return '';
  }
  return `
    <div class="before-after" style="margin-top:0.5rem">
      ${
        pd.currentDescription
          ? `
        <div class="before-box">
          <div class="ba-label">Current Description</div>
          <div class="ba-text" style="font-size:0.85rem">${escHtml(pd.currentDescription.substring(0, 160))}</div>
        </div>
      `
          : `
        <div class="before-box">
          <div class="ba-label">Meta Description</div>
          <div class="ba-text" style="opacity:0.6;font-style:italic">${escHtml(pd.descProblem || 'Not set — scan pages to check')}</div>
        </div>
      `
      }
      ${
        pd.suggestedDescription
          ? `
        <div class="after-box">
          <div class="ba-label">${pd.currentDescription ? '✨ Suggested Description' : '✨ Description Template'}</div>
          <div class="ba-text" style="font-size:0.85rem">${escHtml(pd.suggestedDescription.substring(0, 160))}</div>
          <button class="copy-btn" onclick="copyText('${escHtml(pd.suggestedDescription).replace(/'/g, "\\'")}', this)">📋 Copy</button>
        </div>
      `
          : ''
      }
    </div>
  `;
}

function renderPageLifecycleBar(subId, subStatus, subStatusData) {
  const subIdEsc = subId.replace(/'/g, "\\'");

  if (subStatus === RECOMMENDATION_STATUS.GENERATED || subStatus === RECOMMENDATION_STATUS.VIEWED) {
    return `
      <div class="rec-lifecycle-bar">
        <button class="rec-btn rec-btn-start" onclick="recAction('start', '${subIdEsc}', this)">🚀 Start Working</button>
        <button class="rec-btn rec-btn-dismiss" onclick="recAction('dismiss', '${subIdEsc}', this)">⏭ Skip This Page</button>
      </div>`;
  } else if (subStatus === RECOMMENDATION_STATUS.ACTED) {
    return `
      <div class="rec-lifecycle-bar">
        <button class="rec-btn rec-btn-progress" onclick="recAddNote('${subIdEsc}', this)">📝 Add Note</button>
        <button class="rec-btn rec-btn-complete" onclick="recAction('complete', '${subIdEsc}', this)">✅ Mark Done</button>
        <button class="rec-btn rec-btn-dismiss" onclick="recAction('dismiss', '${subIdEsc}', this)">⏭ Skip</button>
      </div>`;
  } else if (subStatus === RECOMMENDATION_STATUS.COMPLETED) {
    return `
      <div class="rec-lifecycle-bar">
        <span style="font-size:0.85rem;color:#15803d">✅ Completed — impact will be measured automatically</span>
      </div>`;
  } else if (subStatus === RECOMMENDATION_STATUS.VERIFIED) {
    return `
      <div class="rec-lifecycle-bar">
        <span style="font-size:0.85rem;color:#15803d">✅ Proof verified — closure validated</span>
      </div>`;
  } else if (subStatus === RECOMMENDATION_STATUS.DISMISSED) {
    return `
      <div class="rec-lifecycle-bar">
        <span style="font-size:0.85rem;color:var(--text-light)">⏭ Skipped: ${escHtml(subStatusData?.reason || '')}</span>
        <button class="rec-btn rec-btn-start" onclick="recAction('start', '${subIdEsc}', this)" style="margin-left:auto">↩ Reopen</button>
      </div>`;
  }
  return '';
}

/**
 * Render AI-generated recommendations as HTML cards.
 */
export function renderAIRecommendations(recommendations, recStatusMap) {
  if (!recommendations?.length) {
    return '';
  }

  return recommendations
    .map((rec) => {
      const status = recStatusMap.get(rec.id);
      const effectiveStatus = status?.status || RECOMMENDATION_STATUS.GENERATED;
      const statusClass = `rec-status-${effectiveStatus}`;
      const statusLabel = getRecommendationStatusBadge(effectiveStatus);

      // Try to render page-specific details if the AI returned them
      const affectedPages = rec.affectedPages || [];
      const affectedKeywords = rec.affectedKeywords || [];
      const specificChange = rec.specificChange || '';

      // Build page detail cards from AI recommendation data
      let pageCardsHTML = '';
      if (affectedPages.length > 0 || specificChange) {
        const pageDetails = affectedPages.slice(0, 3).map((pageUrl) => {
          const pagePath =
            typeof pageUrl === 'string' ? pageUrl.replace(/^https?:\/\/[^/]+/, '') || pageUrl : '';
          return {
            url: typeof pageUrl === 'string' ? pageUrl : '',
            path: pagePath,
            query: affectedKeywords[0] || null,
            currentTitle: null,
            suggestedTitle: null,
            impressions: rec.currentMetrics?.impressions || 0,
            position: rec.currentMetrics?.position || 0,
            clicks: rec.currentMetrics?.clicks || 0,
            projectedClicks: rec.projectedImpact?.projectedValue
              ? Math.round(
                  rec.projectedImpact.projectedValue * (rec.currentMetrics?.impressions || 0)
                )
              : 0,
            problem: rec.description || '',
            effort: rec.complexity || 'medium',
            effortTime: rec.timeToImplement || '',
          };
        });

        if (pageDetails.length > 0) {
          pageCardsHTML = renderPageDetailCards(pageDetails, rec.id, recStatusMap);
        }
      }

      // Specific change callout
      const specificChangeHTML = specificChange
        ? `
      <div class="action-reason" style="background:#eff6ff;padding:.75rem 1rem;border-radius:6px;border-left:3px solid var(--accent);margin:.5rem 0">
        <strong>🎯 Specific change:</strong> ${escHtml(specificChange)}
      </div>
    `
        : '';

      // Evidence callout
      const evidenceHTML = rec.evidence
        ? `
      <div class="insight-evidence">📊 ${escHtml(rec.evidence)}</div>
    `
        : '';

      return `
      <div class="insight-card severity-${rec.priority === 'critical' ? 'critical' : rec.priority === 'high' ? 'high' : rec.priority === 'medium' ? 'medium' : 'low'}" data-rec-status="${effectiveStatus}">
        <div class="insight-header">
          <div class="insight-title">${escHtml(rec.title || rec.recommendation)}</div>
          <div class="rec-status-badge ${statusClass}">${statusLabel}</div>
        </div>
        <div class="insight-why">${escHtml(rec.description || rec.rationale || rec.explanation || '')}</div>
        ${specificChangeHTML}
        ${pageCardsHTML}
        ${
          !pageCardsHTML && rec.implementation_steps?.length
            ? `
          <div class="insight-actions">
            ${rec.implementation_steps
              .slice(0, 4)
              .map((step) => `<div class="action-step">• ${escHtml(step)}</div>`)
              .join('')}
          </div>
        `
            : ''
        }
        ${evidenceHTML}
        ${
          rec.projectedImpact?.metric
            ? `
          <div class="page-rec-footer" style="margin-top:.5rem">
            <span class="impact-estimate">📈 ${escHtml(rec.projectedImpact.metric)}: ${rec.projectedImpact.currentValue || 0} → ${rec.projectedImpact.projectedValue || '?'}</span>
            ${rec.complexity ? `<span class="effort-badge effort-${rec.complexity === 'low' ? 'low' : rec.complexity === 'high' ? 'high' : 'medium'}">${rec.complexity === 'low' ? '⚡' : rec.complexity === 'high' ? '🏗️' : '🔧'} ${escHtml(rec.timeToImplement || rec.complexity)}</span>` : ''}
          </div>
        `
            : ''
        }
        <div class="rec-lifecycle-bar">
          ${
            effectiveStatus === RECOMMENDATION_STATUS.GENERATED ||
            effectiveStatus === RECOMMENDATION_STATUS.VIEWED
              ? `
            <button class="rec-btn rec-btn-start" onclick="recAction('start', '${rec.id}', this)">🚀 Start Working</button>
            <button class="rec-btn rec-btn-dismiss" onclick="recAction('dismiss', '${rec.id}', this)">⏭ Dismiss</button>
          `
              : effectiveStatus === RECOMMENDATION_STATUS.ACTED
                ? `
            <button class="rec-btn rec-btn-progress" onclick="recAddNote('${rec.id}', this)">📝 Add Note</button>
            <button class="rec-btn" style="background:#ecfeff;color:#0f766e;border-color:#99f6e4" onclick="recAction('verify', '${rec.id}', this)">🧪 Verify & Close</button>
            <button class="rec-btn rec-btn-complete" onclick="recAction('complete', '${rec.id}', this)">✅ Mark Complete</button>
            <button class="rec-btn rec-btn-dismiss" onclick="recAction('dismiss', '${rec.id}', this)">⏭ Dismiss</button>
          `
                : effectiveStatus === RECOMMENDATION_STATUS.COMPLETED
                  ? `
            <button class="rec-btn" style="background:#ecfeff;color:#0f766e;border-color:#99f6e4;cursor:pointer" onclick="recAction('verify', '${rec.id}', this)">🧪 Run Proof Check</button>
            <button class="rec-btn" style="background:#f0fdf4;color:#15803d;border-color:#bbf7d0;cursor:pointer" onclick="viewTimeline('${rec.id}', this)">📊 View Impact</button>
            <span style="font-size: 0.8rem; color: var(--text-light);">🎯 Impact measured at 7, 14, 28 days</span>
          `
                  : effectiveStatus === RECOMMENDATION_STATUS.VERIFIED
                    ? `
            <button class="rec-btn" style="background:#f0fdf4;color:#15803d;border-color:#bbf7d0;cursor:pointer" onclick="viewTimeline('${rec.id}', this)">📊 View Proof</button>
            <span style="font-size: 0.8rem; color: var(--text-light);">✅ Closure proof validated</span>
          `
                    : effectiveStatus === RECOMMENDATION_STATUS.DISMISSED
                      ? `
            <span style="font-size: 0.8rem; color: var(--text-light);">Dismissed: ${escHtml(status?.reason || 'not specified')}</span>
          `
                      : `
            <button class="rec-btn rec-btn-start" onclick="recAction('start', '${rec.id}', this)">🚀 Start Working</button>
            <button class="rec-btn rec-btn-dismiss" onclick="recAction('dismiss', '${rec.id}', this)">⏭ Dismiss</button>
          `
          }
        </div>
        ${
          status?.progressNotes?.length
            ? `
          <div class="rec-progress-notes">
            <div style="font-size: 0.75rem; font-weight: 600; color: var(--text-light); margin-bottom: 0.3rem;">📝 Progress Notes</div>
            ${status.progressNotes
              .map(
                (note) => `
              <div class="rec-progress-note">
                <span class="rec-note-time">${new Date(note.timestamp).toLocaleDateString()}</span>
                <span>${escHtml(note.note)}</span>
              </div>
            `
              )
              .join('')}
          </div>
        `
            : ''
        }
      </div>
    `;
    })
    .join('');
}
