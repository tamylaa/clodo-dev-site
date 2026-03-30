-- T4-C3-2: Composite lead_sources index for filtered admin prospect lists.
--
-- Speeds up queries that filter by status and source while sorting by recency,
-- e.g. getRecentProspects(status=?, source=?) ORDER BY created_at DESC LIMIT ?.

CREATE INDEX IF NOT EXISTS idx_lead_sources_status_source_created
  ON lead_sources(status, source, created_at DESC);
