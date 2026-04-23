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
            const color = STATE_BADGE_COLOR[s.state] || '#6b7280';
            return `<tr>
        <td style="padding:4px 8px;font-family:monospace;">${esc(s.name)}</td>
        <td style="padding:4px 8px;"><span style="display:inline-block;padding:1px 6px;border-radius:3px;background:${color};color:#fff;font-size:11px;">${esc(s.state)}</span></td>
        <td style="padding:4px 8px;font-family:monospace;color:#cbd5e1;">${esc(s.reason)}</td>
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
            return `<li style="margin:2px 0;"><code style="color:#fca5a5;">${esc(i.kind)}</code>${detail ? ` — <span style="color:#cbd5e1;">${esc(detail)}</span>` : ''}</li>`;
        })
        .join('');

    return `<div id="render-diagnostics-overlay" data-role="debug" style="position:fixed;bottom:16px;right:16px;z-index:99999;max-width:480px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <details style="background:#0f172a;color:#e2e8f0;border:1px solid #334155;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,0.4);">
    <summary style="padding:10px 12px;cursor:pointer;font-weight:600;display:flex;align-items:center;gap:8px;">
      <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#10b981;"></span>
      <span>${esc(COPY.title)}</span>
      <span style="font-size:11px;color:#94a3b8;font-weight:400;">· ${esc(COPY.subtitle)}</span>
    </summary>
    <div style="padding:8px 12px 12px;max-height:60vh;overflow:auto;">
      <div style="display:flex;gap:12px;flex-wrap:wrap;font-size:12px;margin-bottom:10px;">
        <span><strong style="color:${STATE_BADGE_COLOR.render};">${counts.render}</strong> ${esc(COPY.countRender)}</span>
        <span><strong style="color:${STATE_BADGE_COLOR.empty};">${counts.empty}</strong> ${esc(COPY.countEmpty)}</span>
        <span><strong style="color:${STATE_BADGE_COLOR.locked};">${counts.locked}</strong> ${esc(COPY.countLocked)}</span>
        <span><strong style="color:${STATE_BADGE_COLOR.hidden};">${counts.hidden}</strong> ${esc(COPY.countHidden)}</span>
      </div>
      <div style="font-size:12px;font-weight:600;margin-bottom:4px;color:#94a3b8;">${esc(COPY.sections)}</div>
      ${sectionsRows ? `<table style="width:100%;border-collapse:collapse;font-size:12px;margin-bottom:10px;"><thead><tr style="color:#94a3b8;"><th style="text-align:left;padding:4px 8px;">${esc(COPY.colSection)}</th><th style="text-align:left;padding:4px 8px;">${esc(COPY.colState)}</th><th style="text-align:left;padding:4px 8px;">${esc(COPY.colReason)}</th></tr></thead><tbody>${sectionsRows}</tbody></table>` : `<div style="font-size:12px;color:#64748b;margin-bottom:10px;">${esc(COPY.noSections)}</div>`}
      <div style="font-size:12px;font-weight:600;margin-bottom:4px;color:#94a3b8;">${esc(COPY.issues)}</div>
      ${issuesRows ? `<ul style="margin:0;padding-left:18px;font-size:12px;">${issuesRows}</ul>` : `<div style="font-size:12px;color:#64748b;">${esc(COPY.noIssues)}</div>`}
    </div>
  </details>
</div>`;
}
