/**
 * Debug Overlay — admin/debug-only render of the telemetry snapshot.
 *
 * Surfaces what the pipeline decided for each section and what pipeline
 * issues were observed during the render. Enables rapid triage of
 * "everything disappeared" situations without server-side log spelunking.
 *
 * Visibility:
 *   - Rendered only when `shouldEnableDebug({ url, role })` returns true.
 *   - Returns empty string otherwise — zero cost for normal users.
 *
 * Design:
 *   - Pure, deterministic string output. No JS side-effects at build time.
 *   - Self-contained inline styles (no external CSS dependency) so the
 *     overlay works even when stylesheets fail.
 *   - Collapsible via a `<details>` element (no JS required).
 *   - i18n-friendly copy: plain English labels kept in one map at top.
 *
 * @module visualization/cockpit/components/debug-overlay
 */

import { esc } from '../utils/escaping.mjs';
import { getRenderTelemetry, shouldEnableDebug } from '../utils/render-telemetry.mjs';

/**
 * User-visible copy. Centralized for i18n/white-label overrides.
 */
const COPY = Object.freeze({
    title: 'Render Diagnostics',
    subtitle: 'Admin / debug view',
    sections: 'Sections',
    issues: 'Pipeline issues',
    counts: 'Counts',
    noIssues: 'No issues recorded.',
    noSections: 'No sections recorded.',
    colSection: 'Section',
    colState: 'State',
    colReason: 'Reason',
    countRender: 'Rendered',
    countEmpty: 'Empty',
    countLocked: 'Locked',
    countHidden: 'Hidden',
});

const STATE_BADGE_COLOR = Object.freeze({
    render: '#10b981',
    empty: '#f59e0b',
    locked: '#8b5cf6',
    hidden: '#6b7280',
});

const OVERLAY_STYLE = `<style>
.rd-overlay{position:fixed;bottom:16px;right:16px;z-index:99999;max-width:480px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}
.rd-overlay-panel{background:#0f172a;color:#e2e8f0;border:1px solid #334155;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,0.4)}
.rd-overlay-summary{padding:10px 12px;cursor:pointer;font-weight:600;display:flex;align-items:center;gap:8px}
.rd-overlay-dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:#10b981}
.rd-overlay-subtitle{font-size:11px;color:#94a3b8;font-weight:400}
.rd-overlay-body{padding:8px 12px 12px;max-height:60vh;overflow:auto}
.rd-overlay-counts{display:flex;gap:12px;flex-wrap:wrap;font-size:12px;margin-bottom:10px}
.rd-overlay-count-render{color:#10b981}
.rd-overlay-count-empty{color:#f59e0b}
.rd-overlay-count-locked{color:#8b5cf6}
.rd-overlay-count-hidden{color:#6b7280}
.rd-overlay-subheading{font-size:12px;font-weight:600;margin-bottom:4px;color:#94a3b8}
.rd-overlay-table{width:100%;border-collapse:collapse;font-size:12px;margin-bottom:10px}
.rd-overlay-table-head{color:#94a3b8}
.rd-overlay-cell{padding:4px 8px}
.rd-overlay-cell-left{text-align:left}
.rd-overlay-cell-mono{font-family:monospace}
.rd-overlay-reason{color:#cbd5e1}
.rd-overlay-status{display:inline-block;padding:1px 6px;border-radius:3px;color:#fff;font-size:11px}
.rd-overlay-status-render{background:#10b981}
.rd-overlay-status-empty{background:#f59e0b}
.rd-overlay-status-locked{background:#8b5cf6}
.rd-overlay-status-hidden{background:#6b7280}
.rd-overlay-status-unknown{background:#6b7280}
.rd-overlay-empty{font-size:12px;color:#64748b}
.rd-overlay-empty-spaced{margin-bottom:10px}
.rd-overlay-issues{margin:0;padding-left:18px;font-size:12px}
.rd-overlay-issue{margin:2px 0}
.rd-overlay-issue-kind{color:#fca5a5}
.rd-overlay-issue-detail{color:#cbd5e1}
</style>`;

/**
 * Build the debug overlay HTML for a given cockpit data object.
 *
 * @param {object} d - Cockpit data object.
 * @param {object} [ctx] - Debug-gating context.
 * @param {string} [ctx.url] - Request URL.
 * @param {string} [ctx.role] - Auth role.
 * @param {boolean} [ctx.force] - Force render regardless of gating.
 * @returns {string} HTML string (empty if debug disabled or no telemetry).
 */
export function buildDebugOverlay(d, ctx = {}) {
    const force = ctx.force === true;
    if (!force && !shouldEnableDebug(ctx)) {
        return '';
    }

    const telemetry = getRenderTelemetry(d);
    if (!telemetry) {
        return '';
    }

    const snap = telemetry.snapshot();
    const counts = snap.counts || { render: 0, empty: 0, locked: 0, hidden: 0 };

    const sectionsRows = (snap.sections || [])
        .map((s) => {
            const stateClass = ['render', 'empty', 'locked', 'hidden'].includes(s.state)
                ? `rd-overlay-status-${s.state}`
                : 'rd-overlay-status-unknown';
            return `<tr>
      <td class="rd-overlay-cell rd-overlay-cell-mono">${esc(s.name)}</td>
      <td class="rd-overlay-cell"><span class="rd-overlay-status ${stateClass}">${esc(s.state)}</span></td>
      <td class="rd-overlay-cell rd-overlay-cell-mono rd-overlay-reason">${esc(s.reason)}</td>
      </tr>`;
        })
        .join('');

    const issuesRows = (snap.issues || [])
        .map((i) => {
            const detail = i.detail
                ? typeof i.detail === 'object'
                    ? JSON.stringify(i.detail)
                    : String(i.detail)
                : '';
            return `<li class="rd-overlay-issue"><code class="rd-overlay-issue-kind">${esc(i.kind)}</code>${detail ? ` — <span class="rd-overlay-issue-detail">${esc(detail)}</span>` : ''}</li>`;
        })
        .join('');

    return `${OVERLAY_STYLE}<div id="render-diagnostics-overlay" data-role="debug" class="rd-overlay">
  <details class="rd-overlay-panel">
    <summary class="rd-overlay-summary">
      <span class="rd-overlay-dot"></span>
      <span>${esc(COPY.title)}</span>
      <span class="rd-overlay-subtitle">· ${esc(COPY.subtitle)}</span>
    </summary>
    <div class="rd-overlay-body">
      <div class="rd-overlay-counts">
        <span><strong class="rd-overlay-count-render">${counts.render}</strong> ${esc(COPY.countRender)}</span>
        <span><strong class="rd-overlay-count-empty">${counts.empty}</strong> ${esc(COPY.countEmpty)}</span>
        <span><strong class="rd-overlay-count-locked">${counts.locked}</strong> ${esc(COPY.countLocked)}</span>
        <span><strong class="rd-overlay-count-hidden">${counts.hidden}</strong> ${esc(COPY.countHidden)}</span>
      </div>
      <div class="rd-overlay-subheading">${esc(COPY.sections)}</div>
      ${sectionsRows ? `<table class="rd-overlay-table"><thead><tr class="rd-overlay-table-head"><th class="rd-overlay-cell rd-overlay-cell-left">${esc(COPY.colSection)}</th><th class="rd-overlay-cell rd-overlay-cell-left">${esc(COPY.colState)}</th><th class="rd-overlay-cell rd-overlay-cell-left">${esc(COPY.colReason)}</th></tr></thead><tbody>${sectionsRows}</tbody></table>` : `<div class="rd-overlay-empty rd-overlay-empty-spaced">${esc(COPY.noSections)}</div>`}
      <div class="rd-overlay-subheading">${esc(COPY.issues)}</div>
      ${issuesRows ? `<ul class="rd-overlay-issues">${issuesRows}</ul>` : `<div class="rd-overlay-empty">${esc(COPY.noIssues)}</div>`}
    </div>
  </details>
</div>`;
}
