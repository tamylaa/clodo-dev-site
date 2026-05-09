/**
 * Agent View — System of Record for automated agentic actions.
 *
 * Shows:
 *   1. Pending Approval — agent-proposed fixes waiting for user review
 *   2. In Flight — actions executing or awaiting measurement
 *   3. Wins Ledger — verified impact from completed actions
 *   4. Automation Policy — controls for what agents can do automatically
 *
 * Follows the cockpit view pattern: `buildAgentView(d)` → HTML string.
 */

import { esc } from '../utils/escaping.mjs';
import { t } from '../../../i18n/index.mjs';
import { MODE_PROFILES, OPERATING_MODES } from '../../../config/visibility-modes.mjs';

// ── Helpers ──────────────────────────────────────────────────────────────

const STATUS_BADGES = {
  proposed: { label: t('agent.status.proposed'), cls: 'badge-info' },
  pending_approval: { label: t('agent.status.pending_approval'), cls: 'badge-warning' },
  auto_approved: { label: t('agent.status.auto_approved'), cls: 'badge-success' },
  approved: { label: t('agent.status.approved'), cls: 'badge-success' },
  executing: { label: t('agent.status.executing'), cls: 'badge-primary' },
  completed: { label: t('agent.status.completed'), cls: 'badge-primary' },
  measured: { label: t('agent.status.measured'), cls: 'badge-success' },
  rejected: { label: t('agent.status.rejected'), cls: 'badge-muted' },
  policy_denied: { label: t('agent.status.policy_denied'), cls: 'badge-muted' },
  failed: { label: t('agent.status.failed'), cls: 'badge-danger' },
  rolled_back: { label: t('agent.status.rolled_back'), cls: 'badge-muted' },
  expired: { label: t('agent.status.expired'), cls: 'badge-muted' },
};

const RISK_BADGES = {
  low: { label: t('agent.risk.low'), cls: 'risk-low' },
  medium: { label: t('agent.risk.medium'), cls: 'risk-medium' },
  high: { label: t('agent.risk.high'), cls: 'risk-high' },
};

const SEVERITY_DOTS = {
  critical: '#ef4444',
  high: '#f59e0b',
  medium: '#3b82f6',
  low: '#6b7280',
  info: '#9ca3af',
};

function _statusBadge(status) {
  const b = STATUS_BADGES[status] || { label: status, cls: 'badge-muted' };
  return `<span class="agent-badge ${b.cls}">${esc(b.label)}</span>`;
}

function _riskBadge(risk) {
  const b = RISK_BADGES[risk] || RISK_BADGES.medium;
  return `<span class="agent-risk ${b.cls}">${esc(b.label)}</span>`;
}

function _severityDot(severity) {
  const color = SEVERITY_DOTS[severity] || SEVERITY_DOTS.info;
  return `<span class="severity-dot" style="background:${color}" title="${esc(severity)}"></span>`;
}

function _timeAgo(timestamp) {
  if (!timestamp) {
    return '';
  }
  const diff = Date.now() - timestamp;
  const mins = Math.floor(diff / 60000);
  if (mins < 60) {
    return `${mins}m ago`;
  }
  const hours = Math.floor(mins / 60);
  if (hours < 24) {
    return `${hours}h ago`;
  }
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function _originLabel(origin) {
  const key = `agent.origin.${origin}`;
  return t(key) !== key ? t(key) : origin;
}

function _impactArrow(value) {
  if (!value && value !== 0) {
    return '';
  }
  if (value > 0) {
    return `<span class="impact-positive">+${value}</span>`;
  }
  if (value < 0) {
    return `<span class="impact-negative">${value}</span>`;
  }
  return `<span class="impact-neutral">0</span>`;
}

// ── Section: Pending Approval ────────────────────────────────────────────

function _buildPendingSection(items) {
  if (!items || items.length === 0) {
    return `<div class="agent-empty">${t('agent.empty.queue')}</div>`;
  }

  const cards = items
    .map(
      (item) => `
    <div class="agent-card agent-card--pending" data-item-id="${esc(item.id)}">
      <div class="agent-card-header">
        ${_severityDot(item.severity)}
        <span class="agent-card-title">${esc(item.title)}</span>
        ${_riskBadge(item.riskLevel)}
        ${_statusBadge(item.status)}
      </div>
      <p class="agent-card-desc">${esc(item.description)}</p>
      <div class="agent-card-meta">
        <span class="agent-origin">${_originLabel(item.origin)}</span>
        <span class="agent-impact">${item.projectedImpact > 0 ? `+${item.projectedImpact} clicks/mo est.` : ''}</span>
        <span class="agent-time">${_timeAgo(item.createdAt)}</span>
      </div>
      ${item.affectedPages.length > 0
          ? `<div class="agent-pages">${item.affectedPages
            .slice(0, 3)
            .map((p) => `<code>${esc(p)}</code>`)
            .join(' ')}</div>`
          : ''
        }
      <div class="agent-card-actions">
        <button class="btn btn-approve" data-action="callFn" data-fn="agentApprove" data-arg1="${esc(item.id)}">${t('agent.action.approve')}</button>
        <button class="btn btn-reject" data-action="callFn" data-fn="agentReject" data-arg1="${esc(item.id)}">${t('agent.action.reject')}</button>
        <button class="btn btn-detail" data-action="callFn" data-fn="agentDetail" data-arg1="${esc(item.id)}">${t('agent.action.viewDetails')}</button>
      </div>
    </div>`
    )
    .join('\n');

  return `
    <div class="agent-pending-list">
      ${cards}
      ${items.length > 1 ? `<button class="btn btn-approve-all" data-action="agentApproveAll">${t('agent.action.approveAll')}</button>` : ''}
    </div>`;
}

// ── Section: In Flight ───────────────────────────────────────────────────

function _buildInFlightSection(items) {
  if (!items || items.length === 0) {
    return `<div class="agent-empty">${t('agent.empty.inFlight')}</div>`;
  }

  const cards = items
    .map(
      (item) => `
    <div class="agent-card agent-card--inflight" data-item-id="${esc(item.id)}">
      <div class="agent-card-header">
        ${_severityDot(item.severity)}
        <span class="agent-card-title">${esc(item.title)}</span>
        ${_statusBadge(item.status)}
      </div>
      <div class="agent-card-meta">
        <span class="agent-origin">${_originLabel(item.origin)}</span>
        ${item.contractId ? '<span class="agent-measuring">📊 Measuring impact…</span>' : ''}
        <span class="agent-time">${_timeAgo(item.updatedAt)}</span>
      </div>
      ${item.status === 'completed' || item.status === 'executing' ? `<div class="agent-card-actions"><button class="btn btn-rollback" data-action="callFn" data-fn="agentRollback" data-arg1="${esc(item.id)}">${t('agent.action.rollback')}</button></div>` : ''}
    </div>`
    )
    .join('\n');

  return `<div class="agent-inflight-list">${cards}</div>`;
}

// ── Section: Wins Ledger ─────────────────────────────────────────────────

function _buildWinsLedger(ledger, cumulativeImpact) {
  if (!ledger || ledger.length === 0) {
    return `<div class="agent-empty">${t('agent.empty.ledger')}</div>`;
  }

  const summaryHtml = cumulativeImpact
    ? `<div class="agent-wins-summary">
        <div class="wins-stat wins-stat--positive">
          <span class="wins-number">${cumulativeImpact.positiveCount}</span>
          <span class="wins-label">${t('agent.impact.positive')}</span>
        </div>
        <div class="wins-stat wins-stat--neutral">
          <span class="wins-number">${cumulativeImpact.neutralCount}</span>
          <span class="wins-label">${t('agent.impact.neutral')}</span>
        </div>
        <div class="wins-stat wins-stat--negative">
          <span class="wins-number">${cumulativeImpact.negativeCount}</span>
          <span class="wins-label">${t('agent.impact.negative')}</span>
        </div>
        <div class="wins-stat wins-stat--total">
          <span class="wins-number">${_impactArrow(cumulativeImpact.totalClicksGained)}</span>
          <span class="wins-label">clicks/mo total</span>
        </div>
      </div>`
    : '';

  const rows = ledger
    .slice(0, 20)
    .map(
      (entry) => `
    <tr>
      <td>${esc(entry.title || entry.agentAction)}</td>
      <td>${esc(entry.insightType || '')}</td>
      <td>${entry.outcome ? `<span class="outcome-${entry.outcome.classification}">${esc(entry.outcome.classification)}</span>` : '—'}</td>
      <td>${_impactArrow(entry.outcome?.actualDelta)}</td>
      <td>${_timeAgo(entry.completedAt)}</td>
    </tr>`
    )
    .join('\n');

  return `
    ${summaryHtml}
    <div class="agent-ledger-table-wrap">
      <table class="agent-ledger-table">
        <thead>
          <tr>
            <th>Action</th>
            <th>Type</th>
            <th>Outcome</th>
            <th>Impact</th>
            <th>When</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

// ── Section: Trust Ladder ─────────────────────────────────────────────

const TRUST_LEVELS = [
  {
    key: 'manual',
    label: 'Manual',
    icon: '\ud83d\udc41\ufe0f',
    desc: 'Show me',
    detail: 'Recommendations only. You act on them yourself.',
    threshold: 0,
  },
  {
    key: 'guided',
    label: 'Guided',
    icon: '\ud83e\uddf0',
    desc: 'Help me',
    detail: 'One-click fix buttons. Approve each action individually.',
    threshold: 1,
  },
  {
    key: 'batch',
    label: 'Batch',
    icon: '\u26a1',
    desc: 'Fix these',
    detail: 'Approve groups of similar fixes at once.',
    threshold: 5,
  },
  {
    key: 'autonomous',
    label: 'Autonomous',
    icon: '\ud83e\udd16',
    desc: 'Handle it',
    detail: 'Low-risk actions auto-execute. Weekly digest of changes.',
    threshold: 15,
  },
];

function _deriveTrustLevel(impact, policy) {
  // If policy explicitly sets approval mode, map it
  const mode = policy?.approvalMode || 'manual';
  if (mode === 'full_auto') {
    return 3;
  }
  if (mode === 'semi_auto') {
    return 2;
  }

  // Otherwise derive from success history
  const successes = impact?.positiveCount || 0;
  if (successes >= 15) {
    return 3;
  }
  if (successes >= 5) {
    return 2;
  }
  if (successes >= 1) {
    return 1;
  }
  return 0;
}

function _buildTrustLadder(impact, policy) {
  const currentLevel = _deriveTrustLevel(impact, policy);
  const successes = impact?.positiveCount || 0;
  const nextLevel = currentLevel < 3 ? TRUST_LEVELS[currentLevel + 1] : null;
  const remaining = nextLevel ? Math.max(0, nextLevel.threshold - successes) : 0;

  const stepsHtml = TRUST_LEVELS.map((level, idx) => {
    const isActive = idx === currentLevel;
    const isUnlocked = idx <= currentLevel;
    const cls = isActive
      ? 'tl-step tl-step--active'
      : isUnlocked
        ? 'tl-step tl-step--unlocked'
        : 'tl-step tl-step--locked';
    return `<div class="${cls}">
      <div class="tl-step-marker">${isUnlocked ? level.icon : '\ud83d\udd12'}</div>
      <div class="tl-step-info">
        <span class="tl-step-label">${esc(level.label)}</span>
        <span class="tl-step-desc">${esc(level.desc)}</span>
      </div>
      ${isActive ? '<span class="tl-current-badge">Current</span>' : ''}
    </div>`;
  }).join('<div class="tl-connector"></div>');

  const progressHtml = nextLevel
    ? `<div class="tl-progress">
      <span class="tl-progress-text">${remaining} more successful fix${remaining !== 1 ? 'es' : ''} to unlock <strong>${esc(nextLevel.label)}</strong></span>
      <div class="tl-progress-bar"><div class="tl-progress-fill" style="width:${Math.min(100, Math.round(((successes - TRUST_LEVELS[currentLevel].threshold) / (nextLevel.threshold - TRUST_LEVELS[currentLevel].threshold)) * 100))}%"></div></div>
    </div>`
    : `<div class="tl-progress"><span class="tl-progress-text">\u2705 Maximum trust level reached</span></div>`;

  return `<div class="trust-ladder">
    <div class="tl-steps">${stepsHtml}</div>
    ${progressHtml}
    <p class="tl-hint">${esc(TRUST_LEVELS[currentLevel].detail)}</p>
  </div>`;
}

// ── Section: Operating Mode ──────────────────────────────────────────────

const _MODE_ORDER = [
  OPERATING_MODES.ESSENTIAL,
  OPERATING_MODES.SURVIVAL,
  OPERATING_MODES.SUSTENANCE,
  OPERATING_MODES.GROWTH,
];

function _modeCopy(mode, field) {
  const key = `agent.operatingMode.mode.${mode}.${field}`;
  const resolved = t(key);
  if (resolved && resolved !== key) {
    return resolved;
  }
  const profile = MODE_PROFILES[mode];
  if (!profile) {
    return '';
  }
  return field === 'label' ? profile.label : profile.summary;
}

function _sourceCopy(source) {
  const key = `agent.operatingMode.source.${source || 'fallback'}`;
  const resolved = t(key);
  return resolved && resolved !== key ? resolved : '';
}

function _buildOperatingModeSection(meta) {
  const activeMode = meta?.operatingMode || null;
  const profile = activeMode ? MODE_PROFILES[activeMode] : null;
  if (!profile) {
    return `<div class="empty-state-card agent-op-mode-empty" role="status">
      <span class="empty-state-icon" aria-hidden="true">⚙️</span>
      <p class="empty-state-body">${esc(t('agent.section.operatingMode.desc'))}</p>
    </div>`;
  }

  const modeLabel = meta.operatingModeLabel || _modeCopy(activeMode, 'label') || profile.label;
  const modeSummary = _modeCopy(activeMode, 'summary') || profile.summary;
  const sourceLabel = _sourceCopy(meta.operatingModeSource);
  const rationale = meta.operatingModeRationale || '';

  const compareRows = _MODE_ORDER.filter((mode) => MODE_PROFILES[mode])
    .map((mode) => {
      const p = MODE_PROFILES[mode];
      const isActive = mode === activeMode;
      const label = _modeCopy(mode, 'label') || p.label;
      const summary = _modeCopy(mode, 'summary') || p.summary;
      const rowAriaLabel = isActive
        ? t('agent.operatingMode.activeRowLabel', { label })
        : '';
      const activeAttrs = isActive
        ? ` aria-current="true"${rowAriaLabel ? ` aria-label="${esc(rowAriaLabel)}"` : ''}`
        : '';
      return `
        <tr class="op-mode-row${isActive ? ' op-mode-row--active' : ''}"${activeAttrs}>
          <th scope="row" class="op-mode-cell op-mode-cell--name">
            <span class="op-mode-name">${esc(label)}</span>
            ${isActive ? `<span class="op-mode-active-pill" aria-hidden="true">${esc(t('agent.operatingMode.current'))}</span>` : ''}
          </th>
          <td class="op-mode-cell op-mode-cell--threshold">${p.minConfidence}%</td>
          <td class="op-mode-cell op-mode-cell--summary">${esc(summary)}</td>
        </tr>`;
    })
    .join('');

  const settingsAria = t('agent.operatingMode.settingsLinkAria');
  const settingsAriaAttr =
    settingsAria && settingsAria !== 'agent.operatingMode.settingsLinkAria'
      ? ` aria-label="${esc(settingsAria)}"`
      : '';

  return `
    <div class="agent-op-mode" role="group" aria-labelledby="op-mode-heading">
      <div class="op-mode-header">
        <div class="op-mode-headline">
          <span class="op-mode-badge" id="op-mode-heading">${esc(modeLabel)}</span>
          <span class="op-mode-summary">${esc(modeSummary)}</span>
        </div>
        <dl class="op-mode-meta">
          <div class="op-mode-meta-row">
            <dt>${esc(t('agent.operatingMode.confidenceThreshold'))}</dt>
            <dd><strong>${profile.minConfidence}%</strong></dd>
          </div>
          ${sourceLabel
      ? `
          <div class="op-mode-meta-row">
            <dt>${esc(t('agent.operatingMode.current'))}</dt>
            <dd title="${esc(rationale)}">${esc(sourceLabel)}</dd>
          </div>`
      : ''
    }
        </dl>
        <p class="op-mode-hint">${esc(t('agent.operatingMode.confidenceHint'))}</p>
      </div>

      <div class="op-mode-compare">
        <h4 class="op-mode-compare-title" id="op-mode-compare-title">${esc(t('agent.operatingMode.compareHeading'))}</h4>
        <table class="op-mode-table" aria-labelledby="op-mode-compare-title">
          <thead>
            <tr>
              <th scope="col">${esc(t('agent.operatingMode.compare.mode'))}</th>
              <th scope="col">${esc(t('agent.operatingMode.confidenceThreshold'))}</th>
              <th scope="col">${esc(t('agent.operatingMode.compare.focus'))}</th>
            </tr>
          </thead>
          <tbody>${compareRows}</tbody>
        </table>
      </div>

      <p class="op-mode-change-hint">
        ${esc(t('agent.operatingMode.changeHint'))}
        <a class="op-mode-settings-link" href="/my/settings"${settingsAriaAttr}>${esc(t('agent.operatingMode.openSettings'))}</a>
      </p>
    </div>`;
}

// ── Section: Automation Policy ───────────────────────────────────────────

function _buildPolicySection(policy) {
  if (!policy) {
    return `<div class="agent-policy-placeholder">
      <p>${t('agent.section.policy.desc')}</p>
      <p class="agent-muted">Automation policy will appear here once configured.</p>
    </div>`;
  }

  const approvalModeKey = `agent.approvalMode.${policy.approvalMode || 'manual'}`;
  const approvalModeLabel = t(approvalModeKey) !== approvalModeKey ? t(approvalModeKey) : 'Manual';

  return `
    <div class="agent-policy">
      <div class="policy-toggle">
        <label class="switch">
          <input type="checkbox" ${policy.enabled ? 'checked' : ''}
            data-change-action="agentTogglePolicy">
          <span class="slider"></span>
        </label>
        <span class="policy-label">${policy.enabled ? t('agent.policy.enabled') : t('agent.policy.disabled')}</span>
      </div>
      <div class="policy-grid">
        <div class="policy-item">
          <span class="policy-key">${t('agent.policy.approvalMode')}</span>
          <span class="policy-value">${esc(approvalModeLabel)}</span>
        </div>
        ${policy.quietHoursStart != null
      ? `
        <div class="policy-item">
          <span class="policy-key">${t('agent.policy.quietHours')}</span>
          <span class="policy-value">${policy.quietHoursStart}:00 — ${policy.quietHoursEnd}:00</span>
        </div>`
      : ''
    }
        ${policy.dailyLimit
      ? `
        <div class="policy-item">
          <span class="policy-key">${t('agent.policy.dailyLimit')}</span>
          <span class="policy-value">${policy.dailyLimit} actions/day</span>
        </div>`
      : ''
    }
        ${policy.cooldownMinutes
      ? `
        <div class="policy-item">
          <span class="policy-key">${t('agent.policy.cooldown')}</span>
          <span class="policy-value">${policy.cooldownMinutes} min</span>
        </div>`
      : ''
    }
      </div>
    </div>`;
}

// ── Client-side JavaScript ───────────────────────────────────────────────

function _buildAgentScript(nonceAttr = '') {
  return `
  <script${nonceAttr}>
  (function() {
    function _agentFetch(path, method, body) {
      var opts = { method: method || 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin' };
      if (body) opts.body = JSON.stringify(body);
      return fetch('/api/agent/queue/' + path, opts).then(function(r) { return r.json(); });
    }

    window.agentApprove = function(id) {
      _agentFetch(id + '/approve', 'POST').then(function(r) {
        if (r.success || r.ok) {
          var card = document.querySelector('[data-item-id="' + id + '"]');
          if (card) {
            card.classList.add('agent-card--approved');
            card.querySelector('.agent-card-actions').innerHTML =
              '<span class="agent-badge badge-success">Approved — executing</span>';
          }
        }
      });
    };

    window.agentReject = function(id) {
      _agentFetch(id + '/reject', 'POST').then(function(r) {
        if (r.success || r.ok) {
          var card = document.querySelector('[data-item-id="' + id + '"]');
          if (card) card.remove();
        }
      });
    };

    window.agentRollback = function(id) {
      if (!confirm('Rollback this action? The previous state will be restored.')) return;
      _agentFetch(id + '/rollback', 'POST').then(function(r) {
        if (r.success || r.ok) {
          var card = document.querySelector('[data-item-id="' + id + '"]');
          if (card) {
            card.classList.add('agent-card--rolledback');
            card.querySelector('.agent-card-actions').innerHTML =
              '<span class="agent-badge badge-muted">Rolled back</span>';
          }
        }
      });
    };

    window.agentApproveAll = function() {
      var cards = document.querySelectorAll('.agent-card--pending');
      cards.forEach(function(card) {
        var id = card.getAttribute('data-item-id');
        if (id) window.agentApprove(id);
      });
    };

    window.agentDetail = function(id) {
      _agentFetch(id, 'GET').then(function(r) {
        var data = r.data || r;
        var detail = document.getElementById('agent-detail-overlay');
        if (!detail) return;
        detail.innerHTML = '<div class="agent-detail-content">' +
          '<button class="agent-detail-close" data-action="closeAgentDetailOverlay">&times;</button>' +
          '<h3>' + (data.title || data.agentAction || 'Details') + '</h3>' +
          '<pre>' + JSON.stringify(data, null, 2) + '</pre>' +
          '</div>';
        detail.style.display = 'flex';
      });
    };

    window.agentTogglePolicy = function(enabled) {
      fetch('/api/v1/automation/policy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ enabled: enabled }),
      });
    };

    // Load agent data on tab activation
    window._loadAgentData = function() {
      if (window.__agentLoaded) return;
      window.__agentLoaded = true;

      fetch('/api/agent/queue?scope=active', { credentials: 'same-origin' })
        .then(function(r) { return r.json(); })
        .then(function(data) {
          if (!data) return;
          var count = (data.pendingApproval || []).length;
          var dot = document.getElementById('agent-notification-dot-footer');
          if (dot && count > 0) {
            dot.style.display = 'inline-block';
            dot.textContent = count;
          }
        })
        .catch(function() {});
    };
  })();
  </script>`;
}

// ── Styles ───────────────────────────────────────────────────────────────

function _buildAgentStyles() {
  return `
  <style>
  /* ── Agent View ─────────────────────────────── */
  .agent-view-header {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
    margin-bottom: var(--space-sm);
  }
  .agent-view-heading {
    margin: 0;
    font-size: var(--text-hero);
    line-height: var(--leading-tight, 1.25);
    color: var(--text-primary);
  }
  .agent-view-subheading {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-secondary);
  }
  .agent-section {
    margin-bottom: 0;
    background: var(--bg-card);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: var(--space-md);
    box-shadow: var(--shadow-sm);
    transition: box-shadow 0.2s;
  }
  .agent-section:hover {
    box-shadow: var(--shadow-md);
  }
  .agent-section-header {
    display: flex; align-items: center; gap: var(--space-sm);
    margin-bottom: var(--space-sm); padding-bottom: 0.6rem;
    border-bottom: 1px solid var(--border);
  }
  .agent-section-title {
    font-size: var(--text-base);
    color: var(--text-primary);
    font-weight: 600;
  }
  .agent-section-desc { font-size: var(--text-sm); color: var(--text-tertiary); }
  .agent-section-count {
    background: var(--accent); color: var(--text-inverse);
    border-radius: var(--radius-full); padding: 0.1rem 0.5rem;
    font-size: var(--text-xs); font-weight: 600;
  }

  /* Cards */
  .agent-card {
    background: var(--bg-card);
    border: 1px solid var(--border);
    border-radius: var(--radius-md); padding: var(--space-md); margin-bottom: var(--space-sm);
    transition: border-color 0.2s, box-shadow 0.2s, opacity 0.3s;
  }
  .agent-card:hover {
    box-shadow: var(--shadow-md);
    border-color: color-mix(in srgb, var(--accent) 30%, var(--border));
  }
  .agent-card--pending { border-left: 3px solid var(--sev-high); }
  .agent-card--inflight { border-left: 3px solid var(--accent); }
  .agent-card--approved { opacity: 0.7; border-left-color: var(--success); }
  .agent-card--rolledback { opacity: 0.5; }
  .agent-card-header { display: flex; align-items: center; gap: var(--space-sm); flex-wrap: wrap; }
  .agent-card-title { font-weight: 600; font-size: var(--text-base); flex: 1; min-width: 0; }
  .agent-card-desc { font-size: var(--text-sm); color: var(--text-tertiary); margin: 0.4rem 0; }
  .agent-card-meta {
    display: flex; gap: 0.75rem; font-size: var(--text-xs);
    color: var(--text-tertiary); margin: 0.4rem 0;
    flex-wrap: wrap;
  }
  .agent-card-actions { display: flex; gap: var(--space-sm); margin-top: var(--space-sm); flex-wrap: wrap; }
  .agent-pages { display: flex; gap: 0.4rem; flex-wrap: wrap; margin-top: 0.3rem; }
  .agent-pages code {
    font-size: var(--text-xs); background: var(--bg-inset);
    padding: 0.1rem 0.4rem; border-radius: var(--radius-sm);
  }

  /* Badges */
  .agent-badge {
    font-size: var(--text-xs); padding: 0.15rem 0.45rem;
    border-radius: var(--radius-sm); font-weight: 500; white-space: nowrap;
  }
  .badge-info    { background: var(--accent-bg);          color: var(--accent); }
  .badge-warning { background: var(--sev-medium-bg);       color: var(--sev-medium-text); }
  .badge-success { background: var(--success-bg);          color: color-mix(in srgb, var(--success) 70%, #000000); }
  .badge-primary { background: var(--accent-bg);           color: var(--accent); }
  .badge-danger  { background: var(--sev-critical-bg);     color: var(--sev-critical); }
  .badge-muted   { background: var(--bg-inset);            color: var(--text-tertiary); }
  /* dark-mode: text must be light enough on the dark bg variants of semantic tokens */
  [data-theme="dark"] .badge-success { color: var(--success); }
  [data-theme="dark"] .badge-warning { color: var(--sev-medium); }
  [data-theme="dark"] .badge-danger  { color: var(--sev-critical); }

  .agent-risk {
    font-size: var(--text-xs); padding: 0.1rem 0.35rem;
    border-radius: 3px; font-weight: 500;
  }
  .risk-low    { background: var(--success-bg);      color: color-mix(in srgb, var(--success) 70%, #000000); }
  .risk-medium { background: var(--sev-medium-bg);   color: var(--sev-medium-text); }
  .risk-high   { background: var(--sev-critical-bg); color: var(--sev-critical); }
  [data-theme="dark"] .risk-low    { color: var(--success); }
  [data-theme="dark"] .risk-medium { color: var(--sev-medium); }

  .severity-dot {
    width: 8px; height: 8px; border-radius: 50%;
    display: inline-block; flex-shrink: 0;
  }

  /* Buttons */
  .agent-card-actions .btn {
    font-size: var(--text-sm); padding: 0.35rem 0.8rem;
    border-radius: var(--radius-sm); border: 1px solid var(--border);
    cursor: pointer; background: var(--bg-card); color: var(--text-primary); transition: all 0.2s;
  }
  .agent-card-actions .btn:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .agent-card-actions .btn.btn-approve {
    background: var(--success);
    color: var(--text-inverse);
    border-color: var(--success);
  }
  .agent-card-actions .btn.btn-approve:hover {
    background: color-mix(in srgb, var(--success) 80%, #000000);
    border-color: color-mix(in srgb, var(--success) 80%, #000000);
  }
  .agent-card-actions .btn.btn-reject {
    background: var(--bg-card);
    color: var(--sev-critical);
    border-color: var(--sev-critical);
  }
  .agent-card-actions .btn.btn-reject:hover {
    background: var(--sev-critical-bg);
  }
  .agent-card-actions .btn.btn-rollback {
    background: var(--bg-card);
    color: var(--sev-high);
    border-color: var(--sev-high);
  }
  .agent-card-actions .btn.btn-rollback:hover {
    background: var(--sev-high-bg);
  }
  .agent-card-actions .btn.btn-detail {
    background: transparent;
    color: var(--text-tertiary);
    border-color: var(--border);
  }
  .btn-approve-all {
    width: 100%; padding: var(--space-sm); margin-top: var(--space-sm);
    background: var(--success); color: var(--text-inverse); border: none;
    border-radius: var(--radius-sm); cursor: pointer; font-weight: 600;
    transition: background 0.2s;
  }
  .btn-approve-all:hover {
    background: color-mix(in srgb, var(--success) 80%, #000000);
  }
  .btn-approve-all:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  /* Wins Ledger */
  .agent-wins-summary {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
    gap: var(--space-sm); margin-bottom: var(--space-md);
  }
  .wins-stat {
    text-align: center; padding: 0.75rem; border-radius: var(--radius-md);
    background: var(--bg-inset);
  }
  .wins-number { display: block; font-size: var(--text-hero); font-weight: 700; }
  .wins-label { font-size: var(--text-xs); color: var(--text-tertiary); }
  .wins-stat--positive .wins-number { color: var(--success); }
  .wins-stat--neutral .wins-number { color: var(--sev-medium); }
  .wins-stat--negative .wins-number { color: var(--sev-critical); }
  .impact-positive { color: var(--success); font-weight: 600; }
  .impact-negative { color: var(--sev-critical); font-weight: 600; }
  .impact-neutral { color: var(--text-tertiary); }
  .outcome-positive { color: var(--success); font-weight: 500; }
  .outcome-neutral { color: var(--sev-medium); font-weight: 500; }
  .outcome-negative { color: var(--sev-critical); font-weight: 500; }

  .agent-ledger-table {
    width: 100%; border-collapse: collapse; font-size: var(--text-sm);
    min-width: 560px;
  }
  .agent-ledger-table-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; }
  .agent-ledger-table th {
    text-align: left; padding: var(--space-sm); border-bottom: 2px solid var(--border);
    font-weight: 600; font-size: var(--text-xs); color: var(--text-tertiary);
  }
  .agent-ledger-table td {
    padding: var(--space-sm); border-bottom: 1px solid var(--border);
  }

  /* Policy */
  .agent-policy { padding: var(--space-xs) 0; }
  .policy-toggle { display: flex; align-items: center; gap: 0.75rem; margin-bottom: var(--space-md); }
  .policy-label { font-weight: 500; }
  .policy-grid { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-xs) var(--space-lg); }
  .policy-item { display: flex; flex-direction: column; }
  .policy-key { font-size: var(--text-xs); color: var(--text-tertiary); }
  .policy-value { font-weight: 500; }

  .switch { position: relative; display: inline-block; width: 42px; height: 24px; }
  .switch input { opacity: 0; width: 0; height: 0; }
  .slider {
    position: absolute; cursor: pointer; top: 0; left: 0; right: 0; bottom: 0;
    background: var(--border); border-radius: var(--radius-full); transition: 0.3s;
  }
  .slider:before {
    content: ''; position: absolute; height: 18px; width: 18px;
    left: 3px; bottom: 3px; background: var(--bg-card); border-radius: 50%; transition: 0.3s;
    box-shadow: 0 1px 3px rgba(0,0,0,0.2);
  }
  input:checked + .slider { background: var(--success); }
  input:checked + .slider:before { transform: translateX(18px); }
  .switch input:focus-visible + .slider {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  /* Empty states */
  .agent-empty {
    padding: var(--space-lg); text-align: center;
    color: var(--text-tertiary); font-size: var(--text-sm);
    background: var(--bg-inset); border-radius: var(--radius-md);
  }

  .agent-policy-placeholder {
    background: var(--bg-inset);
    border: 1px dashed var(--border);
    border-radius: var(--radius-md);
    padding: 0.9rem var(--space-md);
  }
  .agent-policy-placeholder p { margin: 0.2rem 0; }
  .agent-muted { color: var(--text-tertiary); font-size: var(--text-sm); }

  .agent-measuring {
    display: inline-flex; align-items: center; gap: 0.3rem;
    color: var(--accent); font-weight: 500;
  }

  /* Detail overlay */
  #agent-detail-overlay {
    display: none; position: fixed; top: 0; left: 0; right: 0; bottom: 0;
    background: rgba(0,0,0,0.4); z-index: 1000;
    justify-content: center; align-items: center;
  }
  .agent-detail-content {
    background: var(--bg-card); border-radius: var(--radius-lg); padding: var(--space-lg);
    max-width: 600px; width: 90%; max-height: 80vh; overflow: auto;
    position: relative; box-shadow: var(--shadow-lg);
  }
  .agent-detail-close {
    position: absolute; top: var(--space-sm); right: 0.75rem;
    background: none; border: none; font-size: 1.5rem; cursor: pointer;
    color: var(--text-tertiary);
  }
  .agent-detail-close:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    border-radius: var(--radius-sm);
  }
  .agent-detail-content pre {
    font-size: var(--text-xs); background: var(--bg-inset); padding: 0.75rem;
    border-radius: var(--radius-sm); overflow: auto; max-height: 50vh;
  }

  /* Trust Ladder */
  .trust-ladder { padding: var(--space-xs) 0; }
  .tl-steps {
    display: flex;
    flex-direction: column;
    gap: 0;
  }
  .tl-step {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.6rem 0.75rem;
    border-radius: var(--radius-md);
    transition: all 0.2s;
  }
  .tl-step--active {
    background: color-mix(in srgb, var(--accent) 8%, transparent);
    border: 1px solid color-mix(in srgb, var(--accent) 25%, transparent);
  }
  .tl-step--unlocked { opacity: 0.7; }
  .tl-step--locked { opacity: 0.35; }
  .tl-step-marker {
    font-size: 1.2rem;
    width: 32px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 50%;
    background: var(--bg-inset);
    flex-shrink: 0;
  }
  .tl-step--active .tl-step-marker {
    background: var(--accent);
    color: var(--text-inverse);
    font-size: 1rem;
  }
  .tl-step-info { display: flex; flex-direction: column; }
  .tl-step-label { font-weight: 600; font-size: var(--text-sm); }
  .tl-step-desc { font-size: var(--text-xs); color: var(--text-tertiary); }
  .tl-current-badge {
    margin-left: auto;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--accent);
    padding: 0.1rem 0.5rem;
    border-radius: var(--radius-full);
    background: color-mix(in srgb, var(--accent) 10%, transparent);
  }
  .tl-connector {
    width: 2px;
    height: 12px;
    background: var(--border);
    margin-left: 1.1rem;
  }
  .tl-progress {
    margin-top: 0.75rem;
    padding: var(--space-sm) 0.75rem;
    background: var(--bg-inset);
    border-radius: var(--radius-md);
  }
  .tl-progress-text { font-size: var(--text-sm); color: var(--text-secondary); }
  .tl-progress-bar {
    height: 6px;
    background: var(--border);
    border-radius: var(--radius-sm);
    margin-top: 0.4rem;
    overflow: hidden;
  }
  .tl-progress-fill {
    height: 100%;
    background: var(--accent);
    border-radius: var(--radius-sm);
    transition: width 0.4s ease;
  }
  .tl-hint {
    font-size: var(--text-sm);
    color: var(--text-tertiary);
    margin: var(--space-sm) 0 0;
    font-style: italic;
  }

  @media (max-width: 900px) {
    .policy-grid {
      grid-template-columns: 1fr;
      gap: var(--space-sm);
    }
    .agent-section {
      padding: 0.85rem;
    }
  }

  @media (max-width: 640px) {
    .agent-card-actions .btn,
    .btn-approve-all {
      width: 100%;
      justify-content: center;
      text-align: center;
    }
    .tl-step {
      align-items: flex-start;
    }
    .tl-current-badge {
      margin-left: 0;
      margin-top: 0.25rem;
    }
    .agent-section-header {
      flex-wrap: wrap;
      row-gap: 0.35rem;
    }
  }

  /* Operating Mode */
  .agent-op-mode {
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
  }
  .op-mode-header {
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
  }
  .op-mode-headline {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.6rem;
  }
  .op-mode-badge {
    display: inline-flex;
    align-items: center;
    padding: 0.2rem 0.55rem;
    border-radius: var(--radius-full);
    background: color-mix(in srgb, var(--accent) 12%, transparent);
    color: var(--accent);
    font-weight: 600;
    font-size: var(--text-sm);
    letter-spacing: 0.02em;
  }
  .op-mode-summary {
    font-size: var(--text-sm);
    color: var(--text-primary);
  }
  .op-mode-meta {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 0.4rem var(--space-md);
    margin: 0.25rem 0 0;
  }
  .op-mode-meta-row {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--space-sm);
    margin: 0;
  }
  .op-mode-meta-row dt {
    font-size: var(--text-xs);
    color: var(--text-tertiary);
    text-transform: uppercase;
    letter-spacing: 0.04em;
    margin: 0;
  }
  .op-mode-meta-row dd {
    margin: 0;
    font-size: var(--text-sm);
  }
  .op-mode-hint {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-tertiary);
  }
  .op-mode-compare-title {
    font-size: var(--text-xs);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-tertiary);
    margin: 0 0 0.4rem;
  }
  .op-mode-table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--text-sm);
  }
  .op-mode-table thead th {
    text-align: left;
    font-weight: 600;
    font-size: var(--text-xs);
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--text-tertiary);
    padding: 0.4rem var(--space-sm);
    border-bottom: 1px solid var(--border);
  }
  .op-mode-row td {
    padding: 0.4rem var(--space-sm);
    border-bottom: 1px solid var(--border);
    vertical-align: top;
  }
  .op-mode-row--active {
    background: color-mix(in srgb, var(--accent) 6%, transparent);
  }
  .op-mode-cell--name {
    font-weight: 600;
    white-space: nowrap;
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }
  .op-mode-active-pill {
    display: inline-flex;
    padding: 0.1rem 0.45rem;
    border-radius: var(--radius-full);
    background: var(--accent);
    color: var(--text-inverse);
    font-size: 0.68rem;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    font-weight: 600;
  }
  .op-mode-cell--threshold {
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .op-mode-cell--summary {
    color: var(--text-tertiary);
  }
  .op-mode-change-hint {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-tertiary);
  }
  .op-mode-settings-link {
    color: var(--accent);
    text-decoration: none;
    font-weight: 600;
    margin-left: 0.25rem;
    display: inline-block;
    min-height: 2.25rem;
    line-height: 2.25rem;
    padding: 0 0.35rem;
  }
  .op-mode-settings-link:hover,
  .op-mode-settings-link:focus-visible {
    text-decoration: underline;
  }
  .op-mode-settings-link:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    border-radius: var(--radius-sm);
  }
  .op-mode-compare {
    /* Give the table a horizontal scroll buffer when columns get tight
       on narrow viewports, without clipping the active-row highlight. */
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
  }
  .op-mode-table {
    min-width: 0;
  }
  @media (max-width: 640px) {
    .op-mode-table thead th:last-child,
    .op-mode-cell--summary {
      display: none;
    }
    .op-mode-table {
      font-size: var(--text-xs);
    }
    .op-mode-row td,
    .op-mode-table thead th {
      padding: 0.35rem 0.4rem;
    }
  }
  @media (max-width: 480px) {
    .op-mode-headline {
      flex-direction: column;
      align-items: flex-start;
      gap: 0.3rem;
    }
    .op-mode-meta {
      grid-template-columns: 1fr;
    }
    .op-mode-meta-row {
      justify-content: flex-start;
      gap: 0.4rem;
    }
    .op-mode-badge {
      font-size: var(--text-xs);
    }
    .op-mode-summary {
      font-size: var(--text-sm);
    }
    .op-mode-active-pill {
      font-size: 0.62rem;
    }
    .op-mode-cell--name {
      white-space: normal;
    }
  }
  </style>`;
}

// ── Main builder ─────────────────────────────────────────────────────────

/**
 * Build the Agent tab view.
 *
 * @param {object} d — cockpit data bundle
 * @param {object[]} [d.agentQueue] — active queue items
 * @param {object[]} [d.agentLedger] — wins ledger entries
 * @param {object} [d.agentCumulativeImpact] — computed cumulative impact
 * @param {object} [d.automationPolicy] — tenant automation policy
 * @returns {string} HTML
 */
export function buildAgentView(d) {
  const queue = d.agentQueue || [];
  const ledger = d.agentLedger || [];
  const impact = d.agentCumulativeImpact || null;
  const policy = d.automationPolicy || null;
  const meta = d.meta || null;
  const cspNonce = d?.cspNonce || null;
  const nonceAttr = cspNonce ? ` nonce="${esc(cspNonce)}"` : '';

  const pending = queue.filter((i) => i.status === 'pending_approval');
  const inFlight = queue.filter((i) =>
    ['auto_approved', 'approved', 'executing', 'completed'].includes(i.status)
  );

  // Compute recent wins (measured in last 7 days) for notification
  const recentWins = ledger.filter(
    (e) => e.completedAt && Date.now() - e.completedAt < 7 * 86400000
  );
  const notificationCount = pending.length + recentWins.length;

  return `
    <main class="view view-agent" id="view-agent" role="tabpanel" aria-labelledby="tab-agent" aria-hidden="true">
      ${_buildAgentStyles()}

      ${notificationCount > 0
      ? `<script${nonceAttr}>
      (function() {
        var dot = document.getElementById('agent-notification-dot-footer');
        if (dot) { dot.style.display = 'inline-block'; dot.textContent = '${notificationCount}'; }
      })();
      </script>`
      : ''
    }

      <div class="view-shell">
        <div class="agent-header agent-view-header">
          <h2 class="agent-view-heading">${t('agent.heading')}</h2>
          <p class="agent-view-subheading">${t('agent.subheading')}</p>
          <button class="mcp-connect-btn" data-action="callFn" data-fn="openMcpConfigModal" aria-label="Connect your AI agent via MCP">
            <span class="mcp-connect-icon" aria-hidden="true">&lt;&gt;</span>
            <span class="mcp-connect-label">Connect agent</span>
          </button>
        </div>

        <!-- Pending Approval -->
        <div class="agent-section">
          <div class="agent-section-header">
            <span class="agent-section-title">${t('agent.section.pendingApproval')}</span>
            ${pending.length > 0 ? `<span class="agent-section-count">${pending.length}</span>` : ''}
          </div>
          ${_buildPendingSection(pending)}
        </div>

        <!-- In Flight -->
        <div class="agent-section">
          <div class="agent-section-header">
            <span class="agent-section-title">${t('agent.section.inFlight')}</span>
            ${inFlight.length > 0 ? `<span class="agent-section-count">${inFlight.length}</span>` : ''}
          </div>
          ${_buildInFlightSection(inFlight)}
        </div>

        <!-- Wins Ledger -->
        <div class="agent-section">
          <div class="agent-section-header">
            <span class="agent-section-title">${t('agent.section.winsLedger')}</span>
            ${ledger.length > 0 ? `<span class="agent-section-count">${ledger.length}</span>` : ''}
          </div>
          ${_buildWinsLedger(ledger, impact)}
        </div>

        <!-- Trust Ladder -->
        <div class="agent-section">
          <div class="agent-section-header">
            <span class="agent-section-title">Automation Trust Level</span>
          </div>
          ${_buildTrustLadder(impact, policy)}
        </div>

        <!-- Operating Mode -->
        <div class="agent-section">
          <div class="agent-section-header">
            <span class="agent-section-title">${t('agent.section.operatingMode')}</span>
          </div>
          ${_buildOperatingModeSection(meta)}
        </div>

        <!-- Automation Policy -->
        <div class="agent-section">
          <div class="agent-section-header">
            <span class="agent-section-title">${t('agent.section.policy')}</span>
          </div>
          ${_buildPolicySection(policy)}
        </div>

        <!-- Detail overlay -->
        <div id="agent-detail-overlay"></div>

      </div>

      ${_buildAgentScript(nonceAttr)}
    </main>`;
}
