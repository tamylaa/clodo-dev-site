# CoreEvent Schema Policy

## Contract

CoreEvent telemetry uses additive versioning. The current runtime schema is `v1` and requires:

- `event_id` and `correlation_id` as UUIDs.
- `tenant_id` from a registered or configured tenant scope.
- `source_worker` from `visibility-marketing`, `skrip`, `matrikz`, or `visibility-analytics`.
- `timestamp`, `ingestion_timestamp`, `event_type`, `channel`, and `schema_version`.

Legacy callers may still pass numeric `schemaVersion: 1`; inbound service-bound platform events should send `schema_version: "v1"` and complete lineage fields.

## Storage

`events` is the durable tenant-scoped archive. `dlq_events` stores schema, tenant, and forwarding failures. `event_retries` records every marketing-forwarding attempt. KV event journals and KV marketing DLQ remain enabled for compatibility and short-window replay.

## Evolution Rules

- Add fields freely when consumers can ignore them.
- Do not rename or remove existing fields in-place.
- Add a new schema version when a required field, enum, or meaning changes.
- Keep dot-notation event names stable.
- Enforce tenant-scoped reads for every user-visible query.

## Autonomy Gates

Cockpit loop proof treats telemetry health as a gate before stronger autonomy:

- `closed_loop`: confidence at least 90, lineage at least 85%, low drop/schema/late rates.
- `approval_required`: confidence at least 75 with acceptable drop/schema rates and majority lineage.
- `assist_only`: confidence at least 50 with bounded drops.
- `observe_only`: default when telemetry is missing, sparse, or degraded.

These gates are advisory and fail safe: degraded telemetry lowers automation posture and adds loop-proof caveats instead of blocking read paths.