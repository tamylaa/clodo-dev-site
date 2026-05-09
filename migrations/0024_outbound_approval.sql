-- Migration 0024: Outbound pre-send approval toggle + approval queue
--
-- Two additions:
--
-- 1. outbound_tenant_config.require_approval (BOOLEAN, default 0)
--    When 1, the backfill sweep does NOT emit OUTBOUND_PROSPECT_ENRICHED directly.
--    Instead it writes a row to outbound_approval_queue with status='pending'.
--    The tenant reviews the queue at /my/outbound and approves/rejects each prospect.
--    Approved rows get emitted to the marketing pipeline; rejected rows are suppressed.
--
-- 2. outbound_approval_queue table
--    Staging area for prospects awaiting tenant sign-off.
--    Separate from lead_sources so approval state never mutates the core pipeline.

ALTER TABLE outbound_tenant_config
  ADD COLUMN require_approval INTEGER NOT NULL DEFAULT 0
    CHECK (require_approval IN (0, 1));

-- ── Approval queue ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS outbound_approval_queue (
  id              INTEGER  PRIMARY KEY AUTOINCREMENT,
  site_id         TEXT     NOT NULL,
  lead_source_id  INTEGER  NOT NULL,          -- FK → lead_sources.id
  domain          TEXT     NOT NULL,
  company_name    TEXT,
  contact_email   TEXT,
  contact_name    TEXT,
  contact_title   TEXT,
  score           REAL     DEFAULT 0,
  industry        TEXT,
  employee_range  TEXT,
  tech_stack      TEXT,                       -- JSON array
  status          TEXT     NOT NULL DEFAULT 'pending'
                           CHECK (status IN ('pending', 'approved', 'rejected')),
  queued_at       TEXT     NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  reviewed_at     TEXT,                       -- set on approve/reject
  emitted_at      TEXT,                       -- set once OUTBOUND_PROSPECT_ENRICHED fired
  UNIQUE(site_id, lead_source_id)             -- one pending entry per prospect per tenant
);

CREATE INDEX IF NOT EXISTS idx_approval_queue_site_status
  ON outbound_approval_queue(site_id, status);

CREATE INDEX IF NOT EXISTS idx_approval_queue_queued_at
  ON outbound_approval_queue(queued_at DESC);
