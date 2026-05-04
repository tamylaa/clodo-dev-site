# DLQ Replay Runbook

Purpose: deterministic, bounded replay of failed marketing forwards from visibility-analytics.

## Preconditions

- Caller must be admin or internal service binding.
- `MARKETING` binding must be configured unless running dry-run.

## Endpoint

- `POST /platform/dlq/replay`

### Request Body

```json
{
  "limit": 50,
  "dryRun": false
}
```

Rules:

- `limit` is bounded to `1..200`.
- Replay order is deterministic: keys are sorted lexicographically before replay.
- `dryRun=true` scans and audits without sending events.

## Response

```json
{
  "ok": true,
  "startedAt": "2026-05-04T12:00:00.000Z",
  "completedAt": "2026-05-04T12:00:03.100Z",
  "dryRun": false,
  "requestedLimit": 50,
  "scanned": 50,
  "replayed": 44,
  "failed": 6,
  "remainingEstimate": 6
}
```

## Audit Trail

Each replay writes an audit record to KV:

- Key: `dlq:replay:audit:{timestamp}`
- Retention: 30 days

## Recommended Procedure

1. Run dry-run first (`dryRun=true`) to inspect backlog size.
2. Replay in bounded batches (`limit=25` or `50`) until backlog is clear.
3. Verify downstream ingestion and no duplicate-triggered actions.
4. Review `/platform/health` and replay audit records.
