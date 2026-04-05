-- Migration 0015: Add created_at to credit_balance + ON DELETE CASCADE for FKs
-- Addresses audit items C4 (created_at column) and C5 (FK cascading deletes).

-- ── C4: credit_balance.created_at ────────────────────────────────────────
ALTER TABLE credit_balance ADD COLUMN created_at INTEGER;

-- Backfill existing rows: use updated_at as best approximation
UPDATE credit_balance SET created_at = updated_at WHERE created_at IS NULL;

-- ── C5: Add ON DELETE CASCADE where parent-child relationships exist ─────
-- D1/SQLite does not support ALTER TABLE ... ADD CONSTRAINT for existing FKs.
-- New tables going forward MUST include ON DELETE CASCADE/SET NULL.
-- Existing tables are documented as accepted technical debt; application-level
-- cascade is handled in shop-lifecycle.mjs purge path and credit-manager.mjs.
