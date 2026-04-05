-- Migration 0016: Lead Sources (Outbound Prospect Discovery)
-- Renumbered from 0005 to avoid duplicate version with 0005_agent_keys.sql.
--
-- Stores prospects discovered from external APIs (Apollo, ProductHunt,
-- HackerNews, Reddit, GitHub) for outbound campaign targeting.
--
-- Related modules:
--   src/outbound/prospect-discovery.mjs  (writes rows via cron)
--   src/platform/event-bus.mjs           (outbound.prospect_discovered event)
--   src/workers/scheduled-handler.mjs    (discovery cron integration)
--   src/workers/index-notification.mjs   (/admin/outbound dashboard)
--
-- Data flow:
--   Cron scrape → lead_sources → emitPlatformEvent() → marketing worker
--   Marketing receives event → upserts marketing_contacts → cold email sequence

-- ── Lead Sources ─────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS lead_sources (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  source          TEXT    NOT NULL,                          -- 'apollo' | 'producthunt' | 'hackernews' | 'reddit' | 'github' | 'manual'
  source_id       TEXT,                                      -- External ID from source API (for dedup)
  domain          TEXT    NOT NULL,                          -- Company website domain (normalised, no protocol)
  company_name    TEXT,                                      -- Company name
  description     TEXT,                                      -- Company description or tagline (truncated 500 chars)
  industry        TEXT,                                      -- Industry vertical (e.g. 'SaaS', 'E-commerce', 'Agency')
  employee_range  TEXT,                                      -- '1-10' | '11-50' | '51-200' | '201-500' | '500+'
  tech_stack      TEXT,                                      -- JSON array: ['wordpress', 'react', 'shopify']
  traffic_estimate TEXT,                                     -- 'low' | 'medium' | 'high' | 'very-high'
  contact_email   TEXT,                                      -- Discovered contact email (business, never personal)
  contact_name    TEXT,                                      -- Contact person name
  contact_title   TEXT,                                      -- Contact job title (e.g. 'Marketing Manager', 'Founder')
  linkedin_url    TEXT,                                      -- Company LinkedIn URL
  source_url      TEXT,                                      -- URL where we found this prospect
  score           INTEGER NOT NULL DEFAULT 0,                -- Internal prospect quality score (0-100)
  status          TEXT    NOT NULL DEFAULT 'new',            -- 'new' | 'enriched' | 'qualified' | 'sent' | 'engaged' | 'converted' | 'rejected'
  enriched_at     TEXT,                                      -- ISO timestamp of enrichment pipeline run
  qualified_at    TEXT,                                      -- ISO timestamp of qualification pass
  sent_at         TEXT,                                      -- ISO timestamp of first outbound email
  rejected_reason TEXT,                                      -- Why rejected: 'bounced' | 'unsubscribed' | 'low_score' | 'duplicate'
  discovery_batch TEXT,                                      -- Batch ID: 'disc-{timestamp}' for tracking scraper runs
  raw_data        TEXT,                                      -- JSON: full API response for debugging (truncated 2KB)
  created_at      TEXT    NOT NULL DEFAULT (datetime('now')), -- First discovery timestamp
  updated_at      TEXT    NOT NULL DEFAULT (datetime('now'))  -- Last update timestamp
);

-- ── Indices ─────────────────────────────────────────────────────────────

-- Domain lookup (dedup across sources, enrichment matching)
CREATE INDEX IF NOT EXISTS idx_lead_sources_domain
  ON lead_sources(domain);

-- Status funnel queries: "all new leads not yet sent, ordered by score"
CREATE INDEX IF NOT EXISTS idx_lead_sources_status
  ON lead_sources(status, created_at);

-- Source breakdown for admin dashboard
CREATE INDEX IF NOT EXISTS idx_lead_sources_source
  ON lead_sources(source, created_at);

-- Score-based qualification queries
CREATE INDEX IF NOT EXISTS idx_lead_sources_score
  ON lead_sources(score DESC);

-- Prevent duplicate domain+source combinations
CREATE UNIQUE INDEX IF NOT EXISTS idx_lead_sources_domain_source
  ON lead_sources(domain, source);

-- Contact email lookup (for cross-referencing with audit_leads)
CREATE INDEX IF NOT EXISTS idx_lead_sources_email
  ON lead_sources(contact_email);

-- Batch tracking for discovery run history
CREATE INDEX IF NOT EXISTS idx_lead_sources_batch
  ON lead_sources(discovery_batch);

-- ── Discovery Run Log ───────────────────────────────────────────────────
-- Tracks individual scraper runs for admin monitoring and debugging.

CREATE TABLE IF NOT EXISTS discovery_runs (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id        TEXT    NOT NULL,                          -- 'disc-{timestamp}'
  source          TEXT    NOT NULL,                          -- Which source API was scraped
  found           INTEGER NOT NULL DEFAULT 0,                -- Total prospects found
  stored          INTEGER NOT NULL DEFAULT 0,                -- New prospects stored (after dedup)
  duplicates      INTEGER NOT NULL DEFAULT 0,                -- Skipped duplicates
  errors          INTEGER NOT NULL DEFAULT 0,                -- API errors
  error_details   TEXT,                                      -- JSON array of error messages
  duration_ms     INTEGER NOT NULL DEFAULT 0,                -- How long the scrape took
  created_at      TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_discovery_runs_batch
  ON discovery_runs(batch_id);

CREATE INDEX IF NOT EXISTS idx_discovery_runs_source
  ON discovery_runs(source, created_at);
