/**
 * Alert Banner — Critical Change Alert for Pulse Tab
 *
 * Surfaces the single most critical anomaly detected by the anomaly
 * detection engine as a prominent, dismissable banner above the
 * PulseLede headline.
 *
 * Design principles:
 *   - One alert at a time (most critical only)
 *   - Dismissable with localStorage persistence
 *   - Severity-driven styling (critical / warning)
 *   - Plain English, no jargon
 *   - Links to relevant action when possible
 *
 * Used by: pulse-view.mjs
 */

import { esc } from '../utils/escaping.mjs';

/**
 * @typedef {Object} Anomaly
 * @property {string} type - 'position-drop' | 'traffic-surge' | 'ctr-collapse' | 'new-keyword' | 'contradictory'
 * @property {'critical'|'warning'|'info'} severity
 * @property {string} title - Short description
 * @property {string} description - Detailed explanation
 * @property {number} [magnitude] - Severity magnitude (higher = worse)
 * @property {string} [keyword] - Affected keyword (if applicable)
 * @property {string} [page] - Affected page (if applicable)
 */

/**
 * Render the critical alert banner.
 *
 * @param {Object} anomalyResults - Output from detectAnomalies()
 * @param {Array} anomalyResults.anomalies - Sorted array of anomalies
 * @param {Object} anomalyResults.stats - { total, critical, warning, info }
 * @returns {string} HTML string (empty if no actionable alerts)
 */
export function renderAlertBanner(anomalyResults) {
  if (!anomalyResults?.anomalies?.length) {return '';}

  // Only surface critical or warning anomalies
  const actionable = anomalyResults.anomalies.filter(
    a => a.severity === 'critical' || a.severity === 'warning'
  );

  if (actionable.length === 0) {return '';}

  // Show only the single most critical anomaly
  const alert = actionable[0];
  const alertId = _buildAlertId(alert);
  const isCritical = alert.severity === 'critical';

  // Build human-readable summary
  const summary = _humanize(alert);
  const actionLink = _buildActionLink(alert);
  const othersCount = actionable.length - 1;

  // Build diagnosis detail for contradictory signals
  const diagnosisDetail = _buildDiagnosisDetail(alert);

  return `
  <div class="alert-banner alert-banner-${alert.severity}"
       id="alert-banner"
       data-alert-id="${esc(alertId)}"
       role="alert"
       aria-live="assertive"
       style="display:none;">
    <div class="alert-banner-content">
      <span class="alert-icon">${isCritical ? '🚨' : '⚠️'}</span>
      <div class="alert-body">
        <span class="alert-title">${esc(summary.title)}</span>
        <span class="alert-detail">${esc(summary.detail)}</span>
        ${diagnosisDetail}
        ${actionLink}
        ${othersCount > 0 ? `<span class="alert-others">${othersCount} more change${othersCount !== 1 ? 's' : ''} detected</span>` : ''}
      </div>
      <button class="alert-dismiss"
              onclick="dismissAlert('${esc(alertId)}')"
              aria-label="Dismiss this alert"
              title="Dismiss">✕</button>
    </div>
  </div>`;
}

/**
 * Build a stable ID for deduplication / dismissal persistence.
 * Uses type + key metric so same anomaly doesn't re-alert after dismiss.
 */
function _buildAlertId(anomaly) {
  const key = anomaly.keyword || anomaly.page || anomaly.country || '';
  const datePart = new Date().toISOString().split('T')[0]; // daily granularity
  return `alert-${anomaly.type}-${_slugify(key)}-${datePart}`;
}

/**
 * Convert an anomaly into human-readable title + detail.
 */
function _humanize(anomaly) {
  const type = anomaly.type || 'unknown';

  switch (type) {
    case 'position-drop':
      return {
        title: anomaly.keyword
          ? `"${_truncate(anomaly.keyword, 40)}" dropped significantly in rankings`
          : 'A key ranking dropped significantly',
        detail: anomaly.description || 'One of your important keywords lost ranking positions this week. Check the Action tab for recovery steps.'
      };

    case 'traffic-surge':
      return {
        title: anomaly.page
          ? `Unexpected traffic surge on ${_truncate(anomaly.page, 40)}`
          : 'Traffic surge detected',
        detail: anomaly.description || 'An unusual traffic spike was detected. This could indicate viral content, a bot crawl, or a sudden interest shift.'
      };

    case 'ctr-collapse':
      return {
        title: anomaly.keyword
          ? `CTR collapsed for "${_truncate(anomaly.keyword, 40)}"`
          : 'Click-through rate dropped sharply',
        detail: anomaly.description || 'People are seeing your result but not clicking. A competitor may have improved their snippet or a featured snippet appeared.'
      };

    case 'new-keyword':
      return {
        title: anomaly.keyword
          ? `New keyword appearing: "${_truncate(anomaly.keyword, 40)}"`
          : 'New search visibility detected',
        detail: anomaly.description || 'You\'re appearing for new search terms. This can be an opportunity to optimize content for these queries.'
      };

    case 'contradictory':
      return {
        title: 'Contradictory signals detected',
        detail: anomaly.description || 'Your metrics are sending mixed signals — some improving while others decline. This may indicate a shifting search landscape.'
      };

    default:
      return {
        title: anomaly.title || 'Change detected',
        detail: anomaly.description || 'An unusual change was detected in your search metrics.'
      };
  }
}

/**
 * Build an action link for the anomaly, if possible.
 */
function _buildActionLink(anomaly) {
  const type = anomaly.type || '';

  if (type === 'position-drop' || type === 'ctr-collapse') {
    return `<a href="#" class="alert-action" onclick="switchView('action'); return false;">View recovery steps →</a>`;
  }
  if (type === 'traffic-surge' || type === 'new-keyword') {
    return `<a href="#" class="alert-action" onclick="switchView('explore', 'traffic-trend'); return false;">See the data →</a>`;
  }
  if (type === 'contradictory') {
    return `<a href="#" class="alert-action" onclick="switchView('explore'); return false;">Investigate →</a>`;
  }
  return '';
}

/**
 * Build expanded diagnosis detail for anomalies with possibleCauses.
 * Particularly valuable for contradictory signals where causes are non-obvious.
 */
function _buildDiagnosisDetail(anomaly) {
  const causes = anomaly.context?.possibleCauses;
  if (!causes || !Array.isArray(causes) || causes.length === 0) {return '';}

  const causeItems = causes.slice(0, 3).map(c => `<li>${esc(c)}</li>`).join('');
  return `
    <details class="alert-diagnosis">
      <summary class="alert-diagnosis-toggle">Why is this happening?</summary>
      <ul class="alert-diagnosis-list">${causeItems}</ul>
    </details>`;
}

/** Slugify a string for use in IDs */
function _slugify(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .substring(0, 40);
}

/** Truncate a string */
function _truncate(str, max) {
  if (!str || str.length <= max) {return str || '';}
  return str.substring(0, max - 1) + '…';
}
