# Storage Consistency Model

> Last updated: 2025-01-28

## Overview

This document describes the consistency guarantees and storage layering used by
the visibility-analytics platform across its three primary persistence backends:
**Cloudflare D1** (SQL), **KV** (key-value), and **Durable Objects** (DO).

## Storage Tiers

| Backend | Consistency | Durability | Latency | Use Case |
|---------|------------|------------|---------|----------|
| D1 (SQLite) | Strong (per-DB) | High | ~5-20ms | Source of truth: credits, subscriptions, billing events, user settings |
| KV | Eventually consistent | High | ~1-5ms | Caches, session tokens, telemetry, execution history |
| Durable Objects | Strong (per-DO) | High | ~5-15ms | Rate limiting, credit ledger (shadow/enforce), share state |

## Consistency Guarantees

### D1 (Source of Truth)

- **Transaction model**: D1 provides SQLite ACID semantics within a single database.
  `db.batch()` executes atomically.
- **Credit operations**: `ATOMIC_CONSUME_SQL` (FF_CREDIT_ATOMIC_SQL) uses a conditional
  `UPDATE ... WHERE balance >= :min RETURNING balance` to prevent overdraft without
  a separate read+write round-trip.
- **Cross-table consistency**: Maintained via application-level batch operations (not DB FKs
  with CASCADE, as D1/SQLite ALTER TABLE limitations prevent adding FKs post-creation).

### KV (Best-Effort Cache)

- **Read-after-write**: KV writes are **eventually consistent** globally. A write followed
  by an immediate read in a different region may return stale data.
- **TTL-based expiry**: All KV entries use explicit `expirationTtl` to prevent unbounded growth.
- **Usage pattern**: KV is never the sole authority for financial data. Credit balances,
  subscriptions, and billing events are always read from D1.

### Durable Objects (Strongly Consistent Co-Processors)

- **Per-object strong consistency**: Each DO instance provides serialised access.
  Concurrent requests to the same DO are queued and processed one at a time.
- **Shadow → Enforce migration**: DOs start in shadow mode (read-only comparison with D1)
  and graduate to enforce mode (DO becomes the authority) after drift is verified to be zero.
- **Failure isolation**: If a DO is unavailable, the system falls back to D1 (for credit
  operations) or returns a retryable error (for rate limiting when FF_RATE_LIMIT_FAIL_CLOSED=true).

## Write Path Decision Tree

```
Credit Debit Request
  ├─ FF_DO_CREDIT_LEDGER_ENFORCE=true  → DO is authority  (strong consistency)
  ├─ FF_DO_CREDIT_LEDGER_SHADOW=true   → D1 primary + async DO shadow  (eventual comparison)
  └─ Neither                           → D1 only (FF_CREDIT_ATOMIC_SQL governs SQL path)
```

## Recovery & Reconciliation

- **Credit reconciliation** (`FF_CREDIT_RECONCILE_ENFORCE`): Scheduled cron compares
  `credit_balance.balance` against `SUM(credits.amount)` and auto-corrects drift.
- **Shadow comparison log**: `shadow_comparisons` table records D1-vs-DO results for
  post-hoc analysis.
- **Financial events**: All credit mutations emit structured `credit_consumed`,
  `credit_added`, and `credit_drift_detected` log events for audit trails.
