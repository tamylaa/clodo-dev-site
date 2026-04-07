-- Migration 0017: Journey Events — SQL-queryable funnel analytics
--
-- Provides a D1/SQLite-backed event log that enables cross-user funnel queries
-- the KV-based journey tracker cannot answer (e.g., "what % of report viewers
-- completed the audit confirm step?").
--
-- KV journey tracker (journey-tracker.mjs) continues to serve per-user history
-- and admin real-time stream. This table handles GROUP BY / COUNT analytics.
--
-- Related modules:
--   src/workers/journey-tracker.mjs  (insertJourneyEvent writes rows)
--   src/outbound/prospect-report.mjs (report_viewed event at /report/:token)
--   src/workers/free-audit.mjs       (lead_captured event at /api/audit/confirm)
--   src/oauth/oauth-callback-router.mjs (outbound_converted at OAuth callback)
--   src/workers/admin-outbound-dashboard.mjs (funnel stats queries)
--
-- All writes are fire-and-forget via waitUntil — zero request-path latency.

CREATE TABLE IF NOT EXISTS journey_events (
  id          TEXT NOT NULL PRIMARY KEY,            -- crypto.randomUUID()
  visitor_id  TEXT,                                 -- _vid cookie (stable, anonymous)
  email       TEXT,                                 -- known email (post lead_captured)
  event       TEXT NOT NULL,                        -- e.g. 'outbound_report_viewed'
  token       TEXT,                                 -- report token (or_xxx) if applicable
  domain      TEXT,                                 -- prospect domain
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Funnel step aggregation: COUNT(event) GROUP BY event
CREATE INDEX IF NOT EXISTS idx_journey_events_event
  ON journey_events(event, created_at);

-- Unique visitor funnel: COUNT(DISTINCT visitor_id) per event
CREATE INDEX IF NOT EXISTS idx_journey_events_visitor
  ON journey_events(visitor_id, created_at);

-- Per-user journey lookup
CREATE INDEX IF NOT EXISTS idx_journey_events_email
  ON journey_events(email, created_at);

-- Time-window queries
CREATE INDEX IF NOT EXISTS idx_journey_events_created_at
  ON journey_events(created_at);
