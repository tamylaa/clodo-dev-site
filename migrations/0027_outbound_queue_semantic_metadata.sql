-- Migration 0027: durable metadata for human steering semantics on approval queue
--
-- Adds nullable fields to preserve semantic intent for override/escalate/context/edit
-- operations when queue_id is provided from cockpit controls.

ALTER TABLE outbound_approval_queue ADD COLUMN overridden_at TEXT;
ALTER TABLE outbound_approval_queue ADD COLUMN overridden_by TEXT;
ALTER TABLE outbound_approval_queue ADD COLUMN override_reason TEXT;

ALTER TABLE outbound_approval_queue ADD COLUMN escalated_at TEXT;
ALTER TABLE outbound_approval_queue ADD COLUMN escalated_by TEXT;
ALTER TABLE outbound_approval_queue ADD COLUMN escalation_reason TEXT;

ALTER TABLE outbound_approval_queue ADD COLUMN human_context TEXT;
ALTER TABLE outbound_approval_queue ADD COLUMN context_updated_at TEXT;
ALTER TABLE outbound_approval_queue ADD COLUMN context_updated_by TEXT;

ALTER TABLE outbound_approval_queue ADD COLUMN custom_subject TEXT;
ALTER TABLE outbound_approval_queue ADD COLUMN send_delay_hours INTEGER;
ALTER TABLE outbound_approval_queue ADD COLUMN reviewer_notes TEXT;
ALTER TABLE outbound_approval_queue ADD COLUMN edited_at TEXT;
ALTER TABLE outbound_approval_queue ADD COLUMN edited_by TEXT;

CREATE INDEX IF NOT EXISTS idx_approval_queue_escalated
  ON outbound_approval_queue(site_id, escalated_at DESC);
