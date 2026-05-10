-- Migration 0026: Globalize the prospect pool — data normalization
--
-- Context:
--   Prior to this migration, prospect rows in lead_sources carried a site_id
--   because discovery ran scoped to a single tenant (env.SITE_ID || 'default').
--   This was architecturally incorrect — pool records are global, not tenant-owned.
--
-- This migration:
--   1. Creates lead_claims rows for all existing visibility-clodo-dev prospects
--      so those tenants retain their earmarked view.
--   2. Deletes the 6 seed rows under site_id='default' (test noise, no claims needed).
--   3. Resets site_id = NULL on all remaining scoped rows — returning them to the pool.
--
-- After this migration:
--   - lead_sources.site_id is always NULL (global pool records)
--   - All tenant-specific pipeline state lives in lead_claims
--   - The site_id column on lead_sources is retained for the custom upload path
--     (discovery_mode='custom'), where a tenant uploads their own CSV and owns those rows

-- ── Step 1: Backfill claims for visibility-clodo-dev prospects ──────────────
-- Maps current lead_sources status to claim status:
--   new/enriched/qualified → reserved (still in pipeline, not yet sent)
--   rejected               → rejected (carry forward the disposition)
--   sent/engaged/converted → would carry forward, but none exist in current data

INSERT OR IGNORE INTO lead_claims (prospect_id, site_id, status, claimed_at)
SELECT
  id,
  'visibility-clodo-dev',
  CASE
    WHEN status = 'rejected'  THEN 'rejected'
    WHEN status = 'sent'      THEN 'sent'
    WHEN status = 'engaged'   THEN 'engaged'
    WHEN status = 'converted' THEN 'converted'
    ELSE 'reserved'
  END,
  COALESCE(created_at, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
FROM lead_sources
WHERE site_id = 'visibility-clodo-dev';

-- ── Step 2: Delete test seed rows under 'default' ───────────────────────────
-- These 6 rows are test noise — no claims, no enrichment, no value.
DELETE FROM lead_sources WHERE site_id = 'default';

-- ── Step 3: Return all scoped pool rows to the global pool ──────────────────
UPDATE lead_sources SET site_id = NULL WHERE site_id = 'visibility-clodo-dev';

-- ── Step 4: Drop the outbound_tenant_config 'default' row ───────────────────
-- The 'default' site_id was a fallback sentinel, not a real tenant.
-- Real tenants have explicit config rows (visibility-clodo-dev, productbees.com).
DELETE FROM outbound_tenant_config WHERE site_id = 'default';
