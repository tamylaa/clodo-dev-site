# Data Persistence & System-of-Record Audit

**Date:** 2026-03-06  
**Scope:** Three Cloudflare Workers — `visibility-analytics`, `shopify-seo-app`, `visibility-marketing`

---

## 1. Complete Storage Inventory

### 1.1 KV Namespaces

| Worker | Binding | KV Namespace ID | Data Category | Notes |
|--------|---------|-----------------|---------------|-------|
| analytics | `KV_ANALYTICS` | `584cbdd8…` | Analytics data, sessions, user identity, event journal, lead profiles, feature usage, lifecycle reports, cockpit cache, share tokens | **Overloaded** — stores 10+ unrelated data domains |
| analytics | `KV_CACHE` | `584cbdd8…` (same as KV_ANALYTICS) | FX rate cache | Alias pointing to same namespace |
| analytics | `KV_SESSIONS` | `584cbdd8…` (same as KV_ANALYTICS) | User sessions | **Alias** — same physical namespace as KV_ANALYTICS |
| analytics | `KV_NOTIFICATIONS` | `be15eb9c…` | Notification state | Appears underused |
| analytics | `KV_HISTORY` | `817e4e6c…` | Progress history, impact records, recommendation batches, weekly missions | Historical tracking |
| analytics | `KV_ERRORS` | `360ad9c8…` | Error logs for admin dashboard | 7-day TTL |
| shopify-app | `KV_SESSIONS` | `856c46b7…` | Shop access tokens, webhook dedup, OAuth nonces | **Different** physical namespace from analytics sessions |
| shopify-app | `KV_SHOP_DATA` | `1e472aa5…` | Per-shop analytics, extractions, improvements, settings, share links, content rewrites, change logs, onboarding state, agency data | **Heavily overloaded** |
| marketing | `KV_MARKETING` | `8fae6d27…` | Daily event counters, campaign data, unsubscribe flags | |

### 1.2 D1 Databases

| Worker | Binding | Database Name | Tables |
|--------|---------|---------------|--------|
| analytics | `DB` | `visibility-analytics-db` | `credits`, `credit_balance`, `subscriptions`, `billing_events`, `email_log`, `platform_api_usage`, `affiliates`, `affiliate_clicks`, `affiliate_conversions`, `affiliate_payouts` |
| marketing | `DB` | `visibility-marketing-db` | `marketing_contacts`, `email_sequences`, `email_steps`, `email_sends`, `affiliate_notes`, `campaigns`, `payout_batches`, `payout_items`, `notification_log`, `mrr_snapshots`, `payout_events`, `share_leads`, `share_owner_stats` |
| shopify-app | — | (none) | N/A — all data in KV |

### 1.3 R2 Buckets

| Worker | Binding | Bucket | Objects Stored |
|--------|---------|--------|----------------|
| analytics | `R2_ANALYTICS` | `visibility-analytics-data` | GSC daily/queries/pages/countries/devices JSON, Bing daily/indexing JSON, Cloudflare daily/errors JSON, GSC indexing reports, Shopify snapshots, rollups (weekly/monthly/yearly), data catalogs |
| shopify-app | `R2_ANALYTICS` | `visibility-analytics-data` (same bucket) | Shared bucket with analytics worker |
| marketing | — | (commented out) | R2_ASSETS bucket is disabled |

### 1.4 Service Bindings

| From | To | Binding Name | Purpose |
|------|----|--------------|---------|
| analytics | ai-engine | `AI_ENGINE` | AI analysis calls |
| analytics | visibility-marketing | `MARKETING` | Event forwarding |
| shopify-app | visibility-analytics | `ANALYTICS_ENGINE` | Analysis delegation |
| marketing | visibility-analytics | `ANALYTICS` | Reverse binding |

### 1.5 Durable Objects & Analytics Engine

**None found** across any of the three workers.

---

## 2. TTL Audit

### 2.1 TTL Inventory (analytics worker — from `src/config/ttl.mjs`)

| Constant | Duration | Used For |
|----------|----------|----------|
| `CONSOLIDATED_DATA` | 7 days | Latest consolidated analytics, cockpit data |
| `GSC_RAW_DATA` | 7 days | Raw GSC extraction results |
| `ANALYSIS_RESULTS` | 7 days | AI intelligence, predictions, anomalies, SERP, backlinks, briefs, rewrites |
| `CONTENT_AUDIT` | 3 days | Content audit results (successful) |
| `CONTENT_AUDIT_EMPTY` | 1 day | Content audit (no results) |
| `PAGESPEED_HISTORY` | 90 days | PageSpeed historical data |
| `PROGRESS_HISTORY` | 90 days | Progress snapshots |
| `INTENT_ANALYSIS` | 90 days | Search intent analysis |
| `NOTIFICATION_HISTORY` | 14 days | Notification delivery history |
| `SESSION` | 30 days | User sessions |
| `REMEMBER_ME` | 90 days | Remember-me cookie data |
| `OAUTH_TOKEN` | 365 days | Stored OAuth tokens, user journey traces |
| `CSRF_TOKEN` | 10 min | CSRF protection |
| `OAUTH_STATE` | 10 min | OAuth flow state |
| `AI_WELCOME_RESULT` | 3 days | First-connect AI welcome |
| `AI_FORECAST` | 7 days | AI forecasts |
| `AI_USAGE_PERIOD` | 35 days | AI billing period tracking |
| `IMPACT_RECORD` | 120 days | Improvement impact tracking |
| `PROGRESS_SNAPSHOT` | 100 days | Analytics snapshots |
| `COUPON_USAGE` | 365 days | Coupon tracking, lifecycle reports |
| `AI_BACKLOG` | 365 days | AI work backlog |

### 2.2 TTL Inventory (shopify-app — from `shopify-app/src/config/constants.mjs`)

| Constant | Duration | Used For |
|----------|----------|----------|
| `NONCE` | 10 min | OAuth nonce / CSRF |
| `EXTRACTION_RUNNING` | 1 hour | In-progress extraction lock |
| `EXTRACTION_COMPLETE` | 1 day | Extraction completion status |
| `EXTRACTION_ERROR` | 1 hour | Error status (retry window) |
| `DATA_STALE` | 1 day | "Data needs refresh" flag |
| `SHOPIFY_DATA` | 30 days | Per-shop Shopify product data |
| `ANALYTICS_DATA` | 7 days | Analysis results per shop |
| `PERSISTENT` | 365 days | Settings, improvement records, billing state |
| `CHANGE_LOG` | 90 days | Webhook-driven change logs |
| `GDPR_UNINSTALL` | 60 days | Uninstall record for GDPR compliance |

### 2.3 TTL Inventory (marketing worker — from `src/constants.ts`)

| Constant | Duration | Used For |
|----------|----------|----------|
| `DAYS_30` | 30 days | General |
| `DAYS_90` | 90 days | Daily event counters |
| `YEAR_1` | 365 days | Long-term data |
| `DAYS_7` | 7 days | Short-term cache |

### 2.4 Dangerous TTLs (data loss risk)

| Risk Level | Item | TTL | Issue |
|------------|------|-----|-------|
| **CRITICAL** | `ANALYSIS_RESULTS` (latest-intelligence, latest-predictions, latest-anomalies, etc.) | **7 days** | AI analysis results are **system-of-record** data — if cron fails for >7 days, users see nothing. No R2 backup of these KV keys. |
| **CRITICAL** | `CONSOLIDATED_DATA` (latest-consolidated) | **7 days** | The primary cockpit data feed expires in a week. If extraction fails, the dashboard goes blank with no fallback. |
| **HIGH** | Event journal (`evt:{id}`) | **90 days** | Platform events used for audit trail expire after 90 days. No D1 backup of events. Total audit trail loss after 90 days. |
| **HIGH** | Identity mappings (`identity:shop:{shop}`, `identity:email:{email}`) | **365 days** | Shop↔email identity links expire. If a merchant doesn't log in for a year, identity is lost and must be re-linked. |
| **HIGH** | Lead profiles (`lead:email:{email}`) | **365 days** | PQL scores, engagement history, and PLG stage tracking expire after 1 year — impacting marketing attribution. |
| **HIGH** | Share link data (`share:{token}`) | 7–365 days | Share links expire on TTL. Access counts and access logs expire with the link — **no durable audit of who viewed what**. |
| **MEDIUM** | Daily event counters (marketing KV) | **90 days** | Install/uninstall/analysis/AI-chat daily counters expire after 90 days. No rollup to D1 for long-term analytics. |
| **MEDIUM** | Feature usage tracking (`feature-usage:{feature}:{user}`) | **No TTL** | Stored without `expirationTtl` — data persists indefinitely. Not inherently dangerous but inconsistent with other patterns. |
| **MEDIUM** | Churn dedup flag (`churned-emitted:{email}`) | **30 days** | After 30 days the churn event can be re-emitted if statuses are re-checked — potential duplicate churn events. |
| **LOW** | Error logs (`KV_ERRORS`) | **7 days** | Acceptable for operational monitoring. |
| **OK** | OAuth tokens | 365 days | Reasonable for stored refresh tokens. |
| **OK** | Sessions | 30 days | Standard session lifetime. |

---

## 3. System-of-Record (SoR) Completeness Scorecard

| Lifecycle Stage | Persisted? | Storage | TTL | SoR Grade | Notes |
|----------------|-----------|---------|-----|-----------|-------|
| **User signup / app install** | ✅ Partial | D1 `subscriptions.created_at`; marketing D1 `marketing_contacts.first_seen_at`; KV daily counter | D1: ∞, KV: 90d | **B** | Signup timestamp is durable in D1. But Shopify install events are only KV counters + CRM upsert — install timestamp is in `metadata` JSON blob, not a dedicated column. |
| **User authentication events** | ⚠️ Weak | KV `journey:{email}` (user journey log); KV `session:{id}` | Journey: 365d, Session: 30d | **C-** | Login timestamps exist in journey tracker but expire after 1 year. **No D1 auth event table** — no durable audit trail of logins. Session creation timestamps lost when sessions expire. |
| **Analysis runs** | ⚠️ Volatile | KV `latest-consolidated`, `latest-intelligence`, etc.; R2 `gsc/daily/`, `bing/daily/` time-series | KV: 7d, R2: ∞ (until lifecycle purge) | **B-** | Raw extraction data is in R2 (durable). But analysis results (the value-add AI processing) are **KV-only with 7-day TTL**. No archival of AI analysis output. |
| **Plan selections / billing events** | ✅ Strong | D1 `subscriptions`, `billing_events`, `credits` | ∞ (D1) | **A** | Full ACID billing ledger in D1. Immutable `credits` table with audit trail. `billing_events` table logs every payment, refund, plan change. |
| **Feature usage (AI chat, content audits, broken links)** | ⚠️ Partial | KV `feature-usage:{feature}:{user}` (no TTL); marketing KV daily counters (90d TTL); D1 `platform_api_usage` | Mixed | **C+** | `platform_api_usage` tracks API cost per user durably. But feature-level usage counting in KV is per-feature-per-user with read-modify-write race conditions. Daily aggregate counters expire. |
| **User churn / uninstall** | ✅ Partial | D1 `subscriptions.status`; KV `shop:${shop}:uninstalled`; marketing CRM `status=churned`; event bus `user.churned` | D1: ∞, KV: 60d | **B+** | Subscription status change is durable. Uninstall timestamp kept 60 days for GDPR. But **no dedicated churn audit table** with reason, days active, etc. Churn event data flows through event bus (90-day TTL in KV). |
| **Email delivery** | ✅ Strong | D1 `email_log` (analytics); D1 `email_sends` (marketing); D1 `notification_log` | ∞ (D1) | **A-** | Email send/fail status durably logged. But **no open/click tracking** — only sent/failed/bounced status. No webhook integration for delivery confirmations. |
| **Share link creation / access** | ⚠️ Volatile | KV `share:{token}` with TTL; KV `share-access:{token}` access log; marketing D1 `share_leads`, `share_owner_stats` | KV: 7d–365d (tied to link expiry), D1: ∞ | **B-** | Share creation metadata expires with the link. Access logs expire with the link. The marketing-side `share_leads` table is durable but only tracks PLG funnel events that were forwarded via the event bus — not guaranteed delivery. |

### SoR Overall Grade: **B-**

Strong in billing/financial data (D1). Weak in behavioral telemetry — too much system-of-record data lives in KV with TTLs instead of D1.

---

## 4. Data Consistency Risks

### 4.1 CRITICAL — Non-Atomic KV Counters (Race Conditions)

**Locations:**
- [shopify-lifecycle.ts](visibility-marketing/packages/marketer/src/events/shopify-lifecycle.ts#L109-L113): Daily install/uninstall/analysis/AI-chat counters
- [api/routes.mjs](shopify-app/src/api/routes.mjs#L419): Extraction counter
- [event-bus.mjs](src/platform/event-bus.mjs#L607-L615): Health stats counter

**Pattern:**
```js
const current = parseInt(await env.KV_MARKETING.get(counterKey) ?? '0', 10);
await env.KV_MARKETING.put(counterKey, String(current + 1), { ... });
```

**Risk:** Classic read-modify-write race. Two concurrent requests read `5`, both write `6`, losing an increment. KV has **no atomic increment** operation. Under concurrent load, counters will undercount.

**Severity:** HIGH — affects marketing analytics accuracy, platform health metrics.

**Recommendation:** Use D1 `UPDATE ... SET count = count + 1` for atomic counters, or accept approximate counts and document the trade-off.

---

### 4.2 CRITICAL — KV_ANALYTICS / KV_SESSIONS / KV_CACHE Point to Same Physical Namespace

**Location:** [config/wrangler.toml](config/wrangler.toml#L11-L24)

All three bindings use ID `584cbdd8c1e247f7bef07a7e4f6545bc`. This means:
- Session keys (`session:{id}`) share namespace with analytics data keys (`latest-consolidated`), share tokens (`share:{token}`), identity mappings, event journals, etc.
- A KV `list()` call on `KV_SESSIONS` returns analytics keys and vice versa.
- Key collisions are possible if naming conventions slip (e.g., both systems use a key starting with `fx:`).

**Severity:** HIGH — operational risk, no data isolation, makes key migration or namespace-level operations (like full namespace deletion for disaster recovery) impossible without collateral damage.

---

### 4.3 HIGH — Event Bus Forwarding Has No Retry or Dead-Letter

**Location:** [event-bus.mjs](src/platform/event-bus.mjs#L267-L310)

Events forwarded to the marketing worker via service binding are fire-and-forget with a 5-second timeout:
```js
const response = await env.MARKETING.fetch(...);  // if fails → logged, not retried
forwarded = response.ok;
if (!forwarded) {
  trackMetric(env, 'fwd_failed').catch(() => {});
}
```

**Risk:** If the marketing worker is down, returns an error, or times out, the event is **permanently lost** for the marketing system. The `fwd_failed` metric increments but there is no dead-letter queue, no retry backoff, no event replay mechanism.

**Impact:** Missed email sequence enrollments, missed CRM upserts, missed affiliate attributions, inaccurate daily counters.

**Severity:** HIGH — data loss for marketing automation.

---

### 4.4 HIGH — Dual-Write Between KV and D1 for Billing State

**Location:** [payment-handler.mjs](src/workers/payment-handler.mjs#L530-L680)

Subscription data is the D1 table and is authoritative. However, there are KV flags like:
- `churned-emitted:{email}` (30-day churn dedup flag)
- `affiliate-attribution:{email}` (KV-based attribution lookup)

These KV flags influence billing logic but are not synchronized with D1 state. If KV is inconsistent (e.g., flag expires), the system re-emits events or misses attribution.

**Severity:** HIGH — potential duplicate churn events, missed affiliate attribution.

---

### 4.5 ~~HIGH — Recent Event Stream Uses Read-Modify-Write on Single KV Key~~ **FIXED**

**Location:** [event-bus.mjs](src/platform/event-bus.mjs)

~~The `platform:events:recent` key stores up to 500 events in a single JSON array.~~ **RESOLVED:** Refactored to append-only individual KV keys (`platform:evt:{timestamp}:{seq}:{id}`) with event data stored in KV metadata. `getEventJournal()` uses `KV.list({prefix})` to enumerate events in chronological order. No read-modify-write, no race condition. TTL-based auto-cleanup replaces manual array slicing.

**Severity:** ~~HIGH~~ → Resolved.

---

### 4.6 MEDIUM — Share Access Count Uses Read-Modify-Write

**Location:** [share-token-manager.mjs](src/sharing/share-token-manager.mjs#L205-L223)

`recordShareAccess()` reads the share record, increments `accessCount`, and writes it back. Concurrent viewers can cause access count undercounting — same race condition as counters above.

**Severity:** MEDIUM — affects analytics accuracy but not data integrity.

---

### 4.7 MEDIUM — Shopify App Has No D1 Database

The `shopify-seo-app` worker stores **all** data in KV (`KV_SHOP_DATA`, `KV_SESSIONS`). This includes:
- Product analysis results (7-day TTL)
- Improvement records (`PERSISTENT` = 365 days)
- Subscription billing state (`PERSISTENT` = 365 days)
- Content rewrites (7-day TTL)
- Agency dashboard data

**Risk:** All Shopify merchant data is subject to KV's eventual consistency guarantees and TTL-based expiration. There are no ACID transactions — a billing state write that partially fails can leave inconsistent state.

**Severity:** MEDIUM — acceptable for caching/derived data, concerning for improvement records and subscription state.

---

### 4.8 MEDIUM — R2 Data Shared Between Two Workers Without Coordination

Both `visibility-analytics` and `shopify-seo-app` bind to the same R2 bucket (`visibility-analytics-data`). Both can write to it. The analytics worker writes GSC/Bing/Cloudflare data; the shopify-app writes Shopify snapshots. There's no locking or coordination mechanism.

**Risk:** Low in practice (different key prefixes) but no enforcement — a code change could introduce collisions.

**Severity:** MEDIUM — architectural debt.

---

### 4.9 LOW — Journey Tracker Uses Read-Modify-Write

**Location:** [journey-tracker.mjs](src/workers/journey-tracker.mjs#L46-L70)

Both per-user and global journey event logs use the read-array→push→write pattern, vulnerable to last-write-wins under concurrency. Journey data is used for admin observability, not billing, so impact is limited.

---

## 5. Backup & Recovery Assessment

### 5.1 D1 Databases

| Aspect | Status | Notes |
|--------|--------|-------|
| Automated backups | ⚠️ **Cloudflare-managed only** | D1 has automatic Time Travel (point-in-time recovery) for 30 days on paid plans. No evidence of custom backup scripts. |
| Manual backup scripts | ❌ **None found** | No `wrangler d1 export` or `d1 backup` scripts in the repo. |
| Cross-region replication | ❌ | D1 is single-region (Cloudflare edge). |
| Schema migration tracking | ✅ | Migrations in `migrations/` folders with sequential numbering. |

### 5.2 KV Namespaces

| Aspect | Status | Notes |
|--------|--------|-------|
| Backup mechanism | ❌ **None** | No KV export/backup scripts. KV has **no built-in backup** — if a key is deleted or expires, it's gone forever. |
| Data reconstruction | ⚠️ Partial | Some KV data (consolidated analytics) can be reconstructed from R2 raw data. But identity mappings, lead profiles, and session data **cannot be reconstructed**. |
| Cross-namespace redundancy | ❌ | Data is single-copy in KV. |

### 5.3 R2 Buckets

| Aspect | Status | Notes |
|--------|--------|-------|
| Versioning | ❌ **Not enabled** | No evidence of R2 versioning configuration. Overwrites are destructive. |
| Lifecycle rules | ✅ **In code** | `data-lifecycle.mjs` implements tiered rollups: daily → weekly → monthly → yearly. Granular data is purged after rollup. |
| Backup | ❌ **None** | No cross-bucket replication or external backup. |
| Recovery time | ⚠️ | Daily data can be re-extracted from GSC/Bing (they retain ~16 months). Historical data beyond source retention is unrecoverable. |

### 5.4 Data Export

| Aspect | Status | Notes |
|--------|--------|-------|
| User-facing export | ❌ **Not found** | No evidence of a user-facing data export feature (GDPR Article 20 portability requirement). |
| Admin export | ⚠️ Partial | Admin API can read data but there's no bulk export endpoint. |
| GDPR deletion | ✅ | `GDPR_SHOP_KEYS` constant lists all shop-scoped KV keys for deletion. Marketing worker has GDPR export/delete routes. |

---

## 6. Summary of Recommendations

### Priority 1 — Critical Data Loss Risks

1. **Move analysis results to D1 or R2**: AI analysis output (intelligence, predictions, anomalies) should be archived to R2 with an index in D1. KV can remain as a read-through cache but must not be the only copy.

2. **Add dead-letter queue for event forwarding**: When marketing event forwarding fails, persist the event to a `failed_events` D1 table or KV key list for retry on next cron tick.

3. **Replace KV counters with D1 atomic increments**: All `get → parseInt → put` counter patterns should use `INSERT ... ON CONFLICT DO UPDATE SET count = count + 1` in D1.

### Priority 2 — High Architectural Risks

4. **Separate KV namespaces**: `KV_ANALYTICS`, `KV_SESSIONS`, and `KV_CACHE` must point to different physical namespaces. This is a blocking issue for operational safety.

5. **Add a D1 events table**: Create a durable `platform_events` table in the analytics D1 database to replace KV-based event journaling. Keep KV stream for real-time polling, but persist canonical events to D1.

6. **Add D1 to the Shopify app**: At minimum, billing state and improvement records should be backed by D1.

### Priority 3 — Medium-Term Improvements

7. **Implement D1 backup scripts**: Add a weekly cron job or CI step that runs `wrangler d1 export` and stores the dump in R2 or external storage.

8. **Enable R2 versioning**: For the analytics-data bucket, so rollup jobs can't accidentally destroy data.

9. **Add user data export endpoint**: For GDPR Article 20 compliance. Should export all D1 records, KV data, and R2 objects for a given user.

10. **Track email open/click events**: Currently email delivery logging only records sent/failed. Add webhook receiver for Brevo/SendGrid delivery, open, and click events.

### Priority 4 — Low / Monitoring

11. **Add TTL audit dashboards**: Surface which KV keys are approaching expiration so operators can detect data-staleness problems before users see blank dashboards.

12. **Document the R2 key namespace convention**: Prevent future collisions between workers sharing the same bucket.
