-- Migration 0030: Canonical attribution model for Data Health explainability
--
-- Adds normalized entities for touchpoints, conversion events, and computed
-- attribution credits. This is the foundation for deterministic, tenant-scoped
-- Data Health improvement attribution.

CREATE TABLE IF NOT EXISTS contact_attribution_touches (
  touch_id          TEXT    NOT NULL PRIMARY KEY,
  tenant_id         TEXT    NOT NULL,
  site_id           TEXT,
  contact_key       TEXT    NOT NULL,
  visitor_id        TEXT,
  outbound_ref      TEXT,
  correlation_id    TEXT,
  channel           TEXT    NOT NULL,
  source            TEXT,
  medium            TEXT,
  campaign          TEXT,
  content           TEXT,
  referrer          TEXT,
  country           TEXT,
  touch_ts          TEXT    NOT NULL,
  confidence_score  REAL    NOT NULL DEFAULT 0,
  evidence_json     TEXT    NOT NULL DEFAULT '{}',
  created_at        TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_attr_touches_tenant_touch_ts
  ON contact_attribution_touches(tenant_id, touch_ts DESC);

CREATE INDEX IF NOT EXISTS idx_attr_touches_tenant_contact_touch_ts
  ON contact_attribution_touches(tenant_id, contact_key, touch_ts DESC);

CREATE INDEX IF NOT EXISTS idx_attr_touches_tenant_channel_touch_ts
  ON contact_attribution_touches(tenant_id, channel, touch_ts DESC);

CREATE INDEX IF NOT EXISTS idx_attr_touches_tenant_correlation
  ON contact_attribution_touches(tenant_id, correlation_id, touch_ts DESC);

CREATE TABLE IF NOT EXISTS contact_conversion_events (
  conversion_id       TEXT    NOT NULL PRIMARY KEY,
  tenant_id           TEXT    NOT NULL,
  site_id             TEXT,
  contact_key         TEXT    NOT NULL,
  conversion_type     TEXT    NOT NULL,
  conversion_value    REAL,
  conversion_currency TEXT,
  conversion_ts       TEXT    NOT NULL,
  source_worker       TEXT,
  correlation_id      TEXT,
  evidence_json       TEXT    NOT NULL DEFAULT '{}',
  created_at          TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_attr_conversions_tenant_conversion_ts
  ON contact_conversion_events(tenant_id, conversion_ts DESC);

CREATE INDEX IF NOT EXISTS idx_attr_conversions_tenant_contact_conversion_ts
  ON contact_conversion_events(tenant_id, contact_key, conversion_ts DESC);

CREATE INDEX IF NOT EXISTS idx_attr_conversions_tenant_type_conversion_ts
  ON contact_conversion_events(tenant_id, conversion_type, conversion_ts DESC);

CREATE INDEX IF NOT EXISTS idx_attr_conversions_tenant_correlation
  ON contact_conversion_events(tenant_id, correlation_id, conversion_ts DESC);

CREATE TABLE IF NOT EXISTS attribution_credit_snapshots (
  id                   TEXT    NOT NULL PRIMARY KEY,
  tenant_id            TEXT    NOT NULL,
  site_id              TEXT,
  conversion_id        TEXT    NOT NULL,
  touch_id             TEXT    NOT NULL,
  model_name           TEXT    NOT NULL,
  lookback_days        INTEGER NOT NULL DEFAULT 30,
  decay_policy         TEXT,
  credit_weight        REAL    NOT NULL,
  attribution_strength TEXT,
  evidence_json        TEXT    NOT NULL DEFAULT '{}',
  computed_at          TEXT    NOT NULL,
  created_at           TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  FOREIGN KEY (conversion_id) REFERENCES contact_conversion_events(conversion_id),
  FOREIGN KEY (touch_id) REFERENCES contact_attribution_touches(touch_id)
);

CREATE INDEX IF NOT EXISTS idx_attr_credits_tenant_computed_at
  ON attribution_credit_snapshots(tenant_id, computed_at DESC);

CREATE INDEX IF NOT EXISTS idx_attr_credits_tenant_conversion
  ON attribution_credit_snapshots(tenant_id, conversion_id, computed_at DESC);

CREATE INDEX IF NOT EXISTS idx_attr_credits_tenant_touch
  ON attribution_credit_snapshots(tenant_id, touch_id, computed_at DESC);

CREATE INDEX IF NOT EXISTS idx_attr_credits_tenant_model
  ON attribution_credit_snapshots(tenant_id, model_name, computed_at DESC);