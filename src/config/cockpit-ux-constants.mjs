/**
 * Cockpit UX constants
 * Centralized thresholds and interaction timings for cockpit UI behavior.
 */

export const COCKPIT_UX = {
    staleDataWarningDays: 7,
    minDaysFor28dView: 16,
    missionSearchDebounceMs: 200,
    showDeprecatedFullListWarning: false,
    // HTTP health thresholds — when to surface error/cache signals
    httpErrorRateThreshold: 0.05,   // show alert if 4xx rate > 5%
    cacheLowThreshold: 0.20,        // show cache warning if hit rate < 20%
    // Capability score thresholds — weak / moderate / strong
    capScoreWeakThreshold: 40,
    capScoreStrongThreshold: 70,
    // Keyword opportunity display cap in Action view
    kwOppDisplayLimit: 6,
    // Indexing coverage — warn when fewer than this fraction of pages are indexed
    indexingCoverageWarningThreshold: 0.85,
    // Site health — show summary strip below this composite score (0–100)
    siteHealthWeakThreshold: 50,
};
