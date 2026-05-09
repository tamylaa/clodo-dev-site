# Outbound Tenant Certification Report

**Date:** 2026-05-08  
**DB:** visibility-analytics-db (remote D1)  
**Scope:** All rows in `outbound_tenant_config`  
**Method:** Direct D1 query + authenticated API verification against `https://visibility.clodo.dev`

---

## Tenant Matrix

| site_id | config status | discovery_mode | require_approval | activated_at | leads (total) | leads (qualified) | leads (sent) | queue pending | queue approved | queue rejected | assessment |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `default` | active | default | 0 | 2026-05-08 05:52:27 | 6 | 0 | 0 | 0 | 0 | 0 | ⚠️ Residual — see note |
| `productbees.com` | active | default | 0 | 2026-05-08 13:40:15 | 0 | 0 | 0 | 0 | 0 | 0 | ✅ Provisioned — fresh tenant |
| `visibility-clodo-dev` | active | default | 0 | 2026-05-08 05:52:27 | 6344 | 5376 | 0 | 0 | 1 | 1 | ✅ Certified |

---

## Per-Tenant Detail

### `visibility-clodo-dev` — ✅ Certified

**Config:**
- Status: `active`
- Discovery mode: `default`
- Require approval: `0` (auto-send enabled)
- Activated: 2026-05-08 05:52:27

**Lead funnel:**
- Total leads: 6,344
- Qualified: 5,376 (84.7%)
- Sent: 0 (outbound sweep has not yet run post-alignment)
- New (unscored): 483

**Approval queue (historical from approval-flow test):**
- Pending: 0 ✅
- Approved: 1 (test verification row)
- Rejected: 1 (test verification row)

**API verification (authenticated session):**
- `GET /my/outbound/summary` → `200 {status:"active", require_approval:0, discovered:954, qualified:5376, sent:0, pending_approvals:0}`
- `GET /my/outbound/pending` → `200 {items:[], total:0}`
- E2E visual regression: ✅ passed (outbound-settings-visual.spec.mjs, strict session refresh)

---

### `productbees.com` — ✅ Provisioned (fresh tenant)

**User:** `kilakarai.mohammed@gmail.com`  
**GSC property:** `sc-domain:productbees.com`  
**First connected:** 2026-04-23  
**Permission level:** `siteOwner`

**Config (as of 2026-05-08 13:40:15):**
- Status: `active`
- Discovery mode: `default`
- Require approval: `0` (auto-send)
- Activated: 2026-05-08 13:40:15

**Lead funnel:**
- Total leads: 0 (no GSC data extracted yet for this tenant)
- Qualified: 0
- Sent: 0

**KV tenant-map:**
- `tenant-map:productbees.com` → `productbees.com` ✅ written 2026-05-08

**Assessment:**  
This is a fresh tenant. The user `kilakarai.mohammed@gmail.com` connected their GSC account on 2026-04-23 and has valid OAuth tokens (no refresh failures). The `tenant-map` KV entry was missing and has been written. The `outbound_tenant_config` row has been provisioned. No `lead_sources` data exists yet — this is expected; the scheduled cron extraction job will populate funnel data on its next run after GSC data is ingested for this domain.

**Action needed:** None blocking. Monitor for first GSC extraction run to confirm `lead_sources` rows are written under `site_id = 'productbees.com'`.

---

### `default` — ⚠️ Residual config row

**Config:**
- Status: `active`
- Discovery mode: `default`
- Require approval: `0`

**Lead funnel:**
- Total: 6 rows — all `new` status, not yet scored
- Qualified: 0
- Sent: 0

**Assessment:**  
This row is a legacy fallback seed from the original `scripts/align-outbound-tenant-siteid.mjs` run. It was not removed because the schema migration seeded it. The 6 `new` leads under `default` are not connected to any authenticated tenant session (no real user resolves to `site_id = 'default'` in production). They will not be swept or emitted because the cron sweep query is tenant-scoped to the resolving session `site_id`.

**Action needed:** None blocking. If desired, a cleanup can remove the 6 orphaned `lead_sources` rows and deactivate the `default` config row:

```sql
-- Safe cleanup (no active user maps to default)
UPDATE outbound_tenant_config SET status = 'inactive' WHERE site_id = 'default';
DELETE FROM lead_sources WHERE site_id = 'default';
```

Run with:
```powershell
npx wrangler d1 execute visibility-analytics-db --remote --config config/wrangler.toml --command "UPDATE outbound_tenant_config SET status = 'inactive' WHERE site_id = 'default'"
npx wrangler d1 execute visibility-analytics-db --remote --config config/wrangler.toml --command "DELETE FROM lead_sources WHERE site_id = 'default'"
```

---

## KV Tenant Discovery

KV namespace `584cbdd8c1e247f7bef07a7e4f6545bc` (analytics) contains these tenant-map keys:

| KV key | value | notes |
|---|---|---|
| `tenant-map:app.probe.example.com` | (probe fixture) | not a live customer |
| `tenant-map:productbees.com` | `productbees.com` | written 2026-05-08 |
| `tenant-map:visibility.clodo.dev` | `visibility-clodo-dev` | primary certified tenant |

Two real production tenants are registered: `visibility-clodo-dev` and `productbees.com`.

---

## Summary

| Dimension | Result |
|---|---|
| Connected tenants (real) | 2 (`visibility-clodo-dev`, `productbees.com`) |
| Tenant alignment complete | ✅ Yes (all leads and config under correct site_id) |
| Approval queue pending | ✅ 0 |
| Auto-send mode | ✅ `require_approval = 0` |
| Visual regression (outbound card) | ✅ Passing |
| Approval-mode flow tested | ✅ Verified via API and visual baseline |
| Production state | ✅ Restored (no test toggles active) |
| Residual `default` config | ⚠️ Non-blocking — cleanup SQL provided above |

---

## Related files

- [scripts/align-outbound-tenant-siteid.mjs](../../scripts/align-outbound-tenant-siteid.mjs) — alignment tool
- [tests/e2e/global-setup.mjs](../../tests/e2e/global-setup.mjs) — strict auth harness
- [tests/e2e/outbound-settings-visual.spec.mjs](../../tests/e2e/outbound-settings-visual.spec.mjs) — visual regression
- [tests/e2e/outbound-approval-pending-visual.spec.mjs](../../tests/e2e/outbound-approval-pending-visual.spec.mjs) — approval state baseline
- [src/api/user-outbound-handler.mjs](../../src/api/user-outbound-handler.mjs) — API handlers
- [src/outbound/outbound-funnel-query.mjs](../../src/outbound/outbound-funnel-query.mjs) — D1 data layer
- [src/workers/scheduled-handler.mjs](../../src/workers/scheduled-handler.mjs) — cron sweep gating
