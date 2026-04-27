/**
 * Data Freshness Indicator — Trust Signal Component
 *
 * Compact component showing data recency and refresh capability.
 * Positioned in the Pulse lede-meta area, replacing the basic
 * "Updated X ago" text with an interactive freshness indicator
 * that includes a manual refresh button.
 *
 * Renders:
 *   "Updated 2 hours ago [↻]"         — normal
 *   "Updated 3 days ago [↻] ⚠"       — stale (>48h)
 *   "Updating... ⟳"                   — refresh in progress
 *   "Updated just now ✓"              — post-refresh
 *
 * The refresh button triggers POST /dashboard/trigger-refresh
 * which runs a quick extraction + consolidation cycle.
 *
 * Pure render function — no side effects.
 * Client-side JS for the refresh action lives in ui.mjs.
 *
 * Used by: pulse-lede.mjs → lede-meta section
 */

import { esc } from '../utils/escaping.mjs';
import { TTL_MS } from '../../../config/ttl.mjs';

const MS_PER_DAY = TTL_MS.ONE_DAY;

// ═══════════════════════════════════════════════════════════════════
// PUBLIC API
// ═══════════════════════════════════════════════════════════════════

/**
 * Render the data freshness indicator.
 *
 * @param {Object} params
 * @param {string|null} params.timestamp - ISO string of last data extraction
 * @param {number|null} params.dataLagDays - Days between last GSC data point and now
 * @param {number} params.sourceCount - Number of connected data sources
 * @param {Object} [params.gscMeta] - GSC fetch metadata (_meta from gsc-fetcher)
 * @param {boolean} [params.gscMeta.complete] - Whether all GSC queries succeeded
 * @param {string[]} [params.gscMeta.missingDimensions] - Names of failed GSC queries
 * @returns {string} HTML string
 */
export function renderFreshnessIndicator({ timestamp, dataLagDays, sourceCount, gscMeta } = {}) {
  const relativeTime = _getRelativeTime(timestamp);
  const isStale = _isStale(timestamp);
  const staleClass = isStale ? ' freshness-stale' : '';

  const refreshIcon = `<svg class="freshness-refresh-icon" viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M13.65 2.35A7.96 7.96 0 0 0 8 0C3.58 0 0 3.58 0 8s3.58 8 8 8c3.73 0 6.84-2.55 7.73-6h-2.08A5.99 5.99 0 0 1 8 14c-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L9 7h7V0l-2.35 2.35z"/></svg>`;

  // Show partial data warning if GSC queries timed out
  const partialWarn =
    gscMeta && !gscMeta.complete && gscMeta.missingDimensions?.length
      ? `<span class="freshness-partial" title="Partial data: ${esc(gscMeta.missingDimensions.join(', '))} timed out">⚡</span>`
      : '';

  return (
    `<span class="freshness-indicator${staleClass}" id="freshness-indicator">` +
    `<span class="freshness-text" id="freshness-text">Updated ${esc(relativeTime)}</span>` +
    `<button class="freshness-refresh-btn" id="freshness-refresh-btn" ` +
    `data-action="triggerManualRefresh" ` +
    `title="Refresh data from all sources" ` +
    `aria-label="Refresh data">${refreshIcon}</button>` +
    `${partialWarn}` +
    `${isStale ? '<span class="freshness-warn" title="Data may be outdated">⚠</span>' : ''}` +
    `</span>`
  );
}

// ═══════════════════════════════════════════════════════════════════
// GSC DELAY NOTE
// ═══════════════════════════════════════════════════════════════════

/**
 * Render a GSC data delay disclosure note when the current period
 * includes dates within the last 3 days.
 *
 * @param {Object} params
 * @param {Object|null} params.timeContext - { startDate, endDate, days }
 * @param {string|null} params.gscEndDate - Last GSC data point date (YYYY-MM-DD)
 * @returns {string} HTML string (empty if no delay applies)
 */
export function renderGscDelayNote({ timeContext, gscEndDate } = {}) {
  if (!timeContext?.days) {
    return '';
  }

  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);

  // GSC data is typically 2-3 days behind
  const GSC_DELAY_DAYS = 3;
  const periodEnd = timeContext.endDate || todayStr;
  const periodEndDate = new Date(periodEnd + 'T00:00:00Z');
  const delayBoundary = new Date(now.getTime() - GSC_DELAY_DAYS * MS_PER_DAY);

  // Only show if the period end is more recent than the delay boundary
  if (periodEndDate <= delayBoundary) {
    return '';
  }

  // Compute the incomplete date range
  const delayStart = new Date(delayBoundary.getTime() + MS_PER_DAY); // day after boundary
  const delayStartStr = _formatShortDate(delayStart);
  const delayEndStr = _formatShortDate(now);

  // If we have the actual gscEndDate, use it for more precise messaging
  const lastDataStr = gscEndDate ? _formatShortDate(new Date(gscEndDate + 'T00:00:00Z')) : null;

  const noteText = lastDataStr
    ? `GSC data through ${lastDataStr} — ${delayStartStr}–${delayEndStr} still processing (this is normal)`
    : `GSC data for ${delayStartStr}–${delayEndStr} is still processing — numbers may be incomplete`;

  return (
    `<div class="gsc-delay-note">` +
    `<svg class="gsc-delay-icon" viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 4v4.5l3 1.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg> ` +
    `<span class="gsc-delay-text">${noteText}</span>` +
    `</div>`
  );
}

// ═══════════════════════════════════════════════════════════════════
// FIRST-VISIT BANNER
// ═══════════════════════════════════════════════════════════════════

/**
 * Render a simple, dismissable first-visit orientation banner.
 *
 * Shown once — dismissed by clicking "Got it" or completing any
 * weekly mission task. Persisted via localStorage + optional KV.
 * The banner is NOT a spotlight/tour — it's a single-sentence
 * orientation that respects the user's intelligence.
 *
 * @returns {string} HTML string (always returned; JS handles visibility)
 */
export function renderFirstVisitBanner() {
  return (
    `<div class="first-visit-banner" id="first-visit-banner" style="display:none">` +
    `<span class="first-visit-text">` +
    `<strong>New here?</strong> This dashboard runs automatically. ` +
    `Start with Pulse for the headline, use the mission card for your first fix, and let Explore fill in as the next sync lands.` +
    `</span>` +
    `<button class="first-visit-dismiss" data-action="dismissFirstVisitBanner" ` +
    `aria-label="Dismiss introduction">Got it</button>` +
    `</div>`
  );
}

// ═══════════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════════

/**
 * Compute relative time string from an ISO timestamp.
 * Matches the existing getRelativeTime in cockpit-html-refactored.mjs.
 */
function _getRelativeTime(timestamp) {
  if (!timestamp) {
    return 'recently';
  }
  const now = new Date();
  const then = new Date(timestamp);
  if (isNaN(then.getTime())) {
    return 'recently';
  }
  const diffMs = now - then;
  if (diffMs < 0) {
    return 'just now';
  }

  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / TTL_MS.ONE_HOUR);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMins < 1) {
    return 'just now';
  }
  if (diffMins < 60) {
    return `${diffMins} minute${diffMins !== 1 ? 's' : ''} ago`;
  }
  if (diffHours < 24) {
    return `${diffHours} hour${diffHours !== 1 ? 's' : ''} ago`;
  }
  if (diffDays === 1) {
    return '1 day ago';
  }
  return `${diffDays} day${diffDays !== 1 ? 's' : ''} ago`;
}

/**
 * Check if data is stale (>48 hours since last extraction).
 */
function _isStale(timestamp) {
  if (!timestamp) {
    return true;
  }
  const diffMs = Date.now() - new Date(timestamp).getTime();
  if (Number.isNaN(diffMs)) {
    return true;
  }
  return diffMs > TTL_MS.FORTY_EIGHT_HOURS;
}

/**
 * Format a Date object as a short date: "Feb 16".
 */
function _formatShortDate(date) {
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return `${months[date.getUTCMonth()]} ${date.getUTCDate()}`;
}
