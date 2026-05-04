/**
 * Outcome Dashboard Component — Agent-led growth impact tracker
 *
 * Renders the "Impact" cockpit view from recommendation_outcomes D1 data.
 * Groups outcomes by rec_type, shows success rates per category.
 */

import { esc } from '../utils/escaping.mjs';

// ── Helpers ───────────────────────────────────────────────────────────────────

function _pct(numerator, denominator) {
    if (!denominator) return 0;
    return Math.round((numerator / denominator) * 100);
}

function _outcomeBar(improved, flat, declined, pending) {
    const total = improved + flat + declined + pending;
    if (!total) return '';
    const iPct = _pct(improved, total);
    const fPct = _pct(flat, total);
    const dPct = _pct(declined, total);
    const pPct = Math.max(0, 100 - iPct - fPct - dPct);
    return `<div class="oib-bar" role="img" aria-label="${iPct}% improved, ${fPct}% flat, ${dPct}% declined, ${pPct}% pending">
    ${iPct > 0 ? `<span class="oib-improved" style="width:${iPct}%"></span>` : ''}
    ${fPct > 0 ? `<span class="oib-flat" style="width:${fPct}%"></span>` : ''}
    ${dPct > 0 ? `<span class="oib-declined" style="width:${dPct}%"></span>` : ''}
    ${pPct > 0 ? `<span class="oib-pending" style="width:${pPct}%"></span>` : ''}
  </div>`;
}

function _categoryLabel(key) {
    const MAP = {
        title: 'Page Title',
        meta_description: 'Meta Description',
        heading: 'Heading (H1/H2)',
        content: 'Content Quality',
        internal_link: 'Internal Linking',
        schema: 'Structured Data',
        page_speed: 'Page Speed',
        image_alt: 'Image Alt Text',
        canonical: 'Canonical Tag',
        other: 'Other',
    };
    return MAP[key] || key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function _renderCategoryRows(byCategory) {
    const entries = Object.entries(byCategory || {});
    if (!entries.length) return '';
    return entries
        .map(([key, counts]) => {
            const { improved = 0, flat = 0, declined = 0, pending = 0 } = counts;
            const total = improved + flat + declined + pending;
            const pctImproved = _pct(improved, total);
            return `<tr class="oid-row">
        <td class="oid-type">${esc(_categoryLabel(key))}</td>
        <td class="oid-count">${esc(String(total))}</td>
        <td class="oid-rate oid-rate--improved">${esc(String(pctImproved))}%</td>
        <td class="oid-bar-cell">${_outcomeBar(improved, flat, declined, pending)}</td>
        <td class="oid-pending">${esc(String(pending))}</td>
      </tr>`;
        })
        .join('');
}

function _renderEmptyState() {
    return `<div class="oid-empty">
    <div class="oid-empty-icon" aria-hidden="true">◈</div>
    <h3 class="oid-empty-title">No outcome data yet</h3>
    <p class="oid-empty-desc">
      Once your agent acts on recommendations and the follow-up window passes (7 days),
      impact results appear here so you can see what's working.
    </p>
  </div>`;
}

function _renderSummaryKPIs(summary) {
    const { total = 0, improved = 0, flat = 0, declined = 0, pending = 0 } = summary;
    const pctImproved = _pct(improved, total - pending);
    const resolved = total - pending;
    return `<div class="oid-kpi-strip">
    <div class="oid-kpi">
      <span class="oid-kpi-value">${esc(String(total))}</span>
      <span class="oid-kpi-label">Recommendations acted on</span>
    </div>
    <div class="oid-kpi oid-kpi--highlight">
      <span class="oid-kpi-value">${esc(String(pctImproved))}%</span>
      <span class="oid-kpi-label">Success rate</span>
    </div>
    <div class="oid-kpi">
      <span class="oid-kpi-value">${esc(String(improved))}</span>
      <span class="oid-kpi-label">Improved</span>
    </div>
    <div class="oid-kpi">
      <span class="oid-kpi-value">${esc(String(pending))}</span>
      <span class="oid-kpi-label">Awaiting measurement</span>
    </div>
    <div class="oid-kpi">
      <span class="oid-kpi-value">${esc(String(declined))}</span>
      <span class="oid-kpi-label">Declined</span>
    </div>
  </div>`;
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Build the Outcome Impact dashboard view section.
 *
 * @param {object} d — cockpit data object
 * @returns {string} HTML string for the impact view panel
 */
export function buildOutcomeDashboard(d) {
    const summary = d.recommendationOutcomes || null;
    const hasData = summary && (summary.total || 0) > 0;

    const kpis = hasData ? _renderSummaryKPIs(summary) : '';
    const categoryRows = hasData ? _renderCategoryRows(summary.byCategory) : '';
    const legendRow = hasData
        ? `<div class="oid-legend">
        <span class="oid-legend-dot oid-legend-dot--improved"></span><span>Improved</span>
        <span class="oid-legend-dot oid-legend-dot--flat"></span><span>Flat</span>
        <span class="oid-legend-dot oid-legend-dot--declined"></span><span>Declined</span>
        <span class="oid-legend-dot oid-legend-dot--pending"></span><span>Pending</span>
      </div>`
        : '';

    return `<!-- ═══════════════════════════════════════════════════════════════
     OUTCOME DASHBOARD — Agent-led growth impact tracker
     Shows recommendation outcome rates by category once agent has acted.
     ═══════════════════════════════════════════════════════════════ -->
<section class="view view-impact" id="view-impact" role="tabpanel" aria-labelledby="tab-impact">
  <div class="view-shell">
    <div class="oid-container">
      <div class="oid-header">
        <h2 class="oid-title">Agent Impact</h2>
        <p class="oid-subtitle">
          How your agent's recommendations performed — ranked by success rate.
        </p>
      </div>

      ${hasData ? kpis : _renderEmptyState()}

      ${hasData ? `
      <div class="oid-table-wrap">
        ${legendRow}
        <table class="oid-table" aria-label="Recommendation outcomes by category">
          <thead>
            <tr>
              <th class="oid-th" scope="col">Type</th>
              <th class="oid-th" scope="col">Total</th>
              <th class="oid-th" scope="col">% Improved</th>
              <th class="oid-th" scope="col">Result breakdown</th>
              <th class="oid-th" scope="col">Pending</th>
            </tr>
          </thead>
          <tbody>
            ${categoryRows}
          </tbody>
        </table>
      </div>
      ` : ''}

      <div class="oid-footer">
        <p class="oid-note">
          Results measured 7–30 days after implementation using Google Search Console impressions
          and click-through rate signals.
        </p>
      </div>
    </div>
  </div>
</section>`;
}
