/**
 * Content audit crawl limits tuned for Cloudflare Worker subrequest budgets.
 *
 * These limits apply to cockpit auto-crawl paths where extraction + analysis
 * already consume subrequests in the same invocation.
 */

export const CONTENT_AUDIT_LIMITS = Object.freeze({
  // Used by hourly cron and dashboard trigger-analysis auto-crawl.
  AUTO_CRAWL_MAX_PAGES: 3,
  AUTO_CRAWL_CONCURRENCY: 1,

  // Used by explicit /dashboard/crawl-content route.
  DASHBOARD_CRAWL_MAX_PAGES: 8,
  DASHBOARD_CRAWL_CONCURRENCY: 2,
});
