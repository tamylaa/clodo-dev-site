# Visibility-Marketing Codebase — Complete Research Report

> **Generated**: 2025-01-28  
> **Source**: `D:\coding\clodo-dev-site\visibility-marketing`  
> **Purpose**: Full inventory of every route, event, binding, component, token, and integration point.

---

## Table of Contents

1. [Monorepo Overview](#1-monorepo-overview)
2. [Marketer Package](#2-marketer-package-packagesmarketer)
3. [Analytics Package](#3-analytics-package-packagesanalytics)
4. [Design System Package](#4-design-system-package-packagesdesign-system)
5. [Cross-Cutting Infrastructure](#5-cross-cutting-infrastructure)
6. [CI/CD Pipeline](#6-cicd-pipeline)
7. [Implementation Status Matrix](#7-implementation-status-matrix)
8. [Integration Points with visibility-analytics](#8-integration-points-with-visibility-analytics)
9. [Key Architectural Findings](#9-key-architectural-findings)

---

## 1. Monorepo Overview

| Item | Value |
|------|-------|
| Package manager | pnpm (workspaces) |
| Workspace config | `packages: ['packages/*']` |
| Runtime | Cloudflare Workers |
| Language | TypeScript 5.3+ |
| Build | Vite 5.x |
| Test | Vitest |
| Module system | ESM (`"type": "module"`) |
| Target | ES2020 |
| Module resolution | Bundler |
| JSX | react-jsx |

### Packages

| Package | npm name | Purpose | Status |
|---------|----------|---------|--------|
| `packages/marketer` | `@visibility/marketer` | Event-driven growth worker: affiliates, CRM, email, payouts, PLG share funnel, Shopify lifecycle | **Production-grade** (~5000+ lines) |
| `packages/analytics` | `@visibility/analytics` | Dashboard/report rendering worker | **Scaffold/stub** (hardcoded HTML, no real DB queries) |
| `packages/design-system` | `@visibility/design-system` | Shared React components + design tokens + SVG charts + narrative engine | **Fully implemented** |

### Root `package.json` Scripts

| Script | Command |
|--------|---------|
| `dev` | `pnpm -r --parallel run dev` |
| `build` | `pnpm -r run build` |
| `typecheck` | `pnpm -r run typecheck` |
| `test` | `pnpm -r run test` |
| `deploy` | `pnpm -r run deploy` |
| `clean` | `pnpm -r run clean` |

---

## 2. Marketer Package (`packages/marketer`)

### 2.1 Identity

| Field | Value |
|-------|-------|
| Worker name | `visibility-marketing` |
| Version | `1.0.0` |
| Prod URL | `https://visibility-marketing.wetechfounders.workers.dev` |
| Entry point | `src/index.ts` |
| Brand | AXEO (`FROM_NAME=AXEO`) |

### 2.2 Bindings

| Binding type | Name | Target | ID |
|-------------|------|--------|----|
| **D1** | `DB` | `visibility-marketing-db` | `00bb447b-f813-4f00-929b-b709f64f8872` |
| **KV** | `KV_MARKETING` | — | `8fae6d27403d4ca5be5f901097464901` |
| **R2** | `R2_ASSETS` | *(commented out — optional)* | — |
| **Service Binding** | `ANALYTICS` | `visibility-analytics` (Fetcher) | — |

### 2.3 Environment Variables

| Variable | Default / Notes |
|----------|----------------|
| `FROM_EMAIL` | `product@clodo.dev` |
| `FROM_NAME` | `AXEO` |
| `ENVIRONMENT` | — |
| `ADMIN_TOKEN` | Secret |
| `EMAIL_API_KEY` | Secret |
| `EMAIL_PROVIDER` | `brevo` or `sendgrid` |
| `SLACK_WEBHOOK_URL` | Optional |
| `DISCORD_WEBHOOK_URL` | Optional |
| `ALLOWED_ORIGIN` | CORS |
| `PAYOUT_PROVIDER` | `stub` / `razorpay` / `stripe` |
| `RAZORPAY_KEY_ID` | Secret |
| `RAZORPAY_KEY_SECRET` | Secret |
| `STRIPE_SECRET_KEY` | Secret |

### 2.4 Cron Triggers

| Schedule | Handler | Purpose |
|----------|---------|---------|
| `*/5 * * * *` | `scheduled()` → `processDueEmails(env)` | Process pending email sequences every 5 minutes |

### 2.5 Complete HTTP Route Table

| # | Method | Path | Handler Function | Auth | Rate Limited |
|---|--------|------|-----------------|------|-------------|
| 1 | `POST` | `/events` | `routeEvent` | Service binding (`cf-worker` header) | No |
| 2 | `GET` | `/health` | `handleHealthCheck` | None | No |
| 3 | `GET` | `/api/health` | `handleDetailedHealth` | Admin | No |
| 4 | `GET` | `/r/:slug` | `handleReferralRedirect` | None | No |
| 5 | `GET` | `/api/affiliate/portal` | `handleAffiliatePortal` | code+email query params | No |
| 6 | `GET` | `/api/affiliate/stats` | `handleAffiliateStats` | code+email query params | No |
| 7 | `POST` | `/api/affiliate/apply` | `handleAffiliateApply` | None | **Yes** (5/hour) |
| 8 | `POST` | `/api/affiliate/approve` | `handleAffiliateApprove` | Admin | No |
| 9 | `GET` | `/api/affiliate/applications` | `handleListApplications` | Admin | No |
| 10 | `PUT` | `/api/affiliate/:code/payout-details` | `handleSetAffiliatePayoutDetails` | Admin | No |
| 11 | `GET` | `/api/affiliate/:code/payout-details` | `handleGetAffiliatePayoutDetails` | Admin | No |
| 12 | `POST` | `/api/campaigns` | `handleCreateCampaign` | Admin | No |
| 13 | `GET` | `/api/campaigns` | `handleListCampaigns` | Admin | No |
| 14 | `GET` | `/api/campaigns/:slug` | `handleGetCampaign` | None | No |
| 15 | `PUT` | `/api/campaigns/:slug` | `handleUpdateCampaign` | Admin | No |
| 16 | `POST` | `/api/payouts/batch` | `handleCreatePayoutBatch` | Admin | No |
| 17 | `POST` | `/api/payouts/batch/:id/process` | `handleProcessPayoutBatch` | Admin | No |
| 18 | `GET` | `/api/payouts` | `handleListPayoutBatches` | Admin | No |
| 19 | `GET` | `/api/payouts/:id` | `handleGetPayoutBatch` | Admin | No |
| 20 | `GET` | `/api/affiliate/gdpr/export` | `handleGdprExport` | code+email | **Yes** (3/hour) |
| 21 | `DELETE` | `/api/affiliate/gdpr/delete` | `handleGdprDelete` | code+email | **Yes** (1/hour) |
| 22 | `POST` | `/api/unsubscribe` | `handleUnsubscribe` | None | **Yes** (10/hour) |
| 23 | `GET` | `/api/admin/dashboard` | `handleAdminDashboard` | Admin | No |
| 24 | `GET` | `/api/admin/mrr` | `handleMrrHistory` | Admin | No |
| 25 | `GET` | `/api/admin/emails/sequences` | `handleListSequences` | Admin | No |
| 26 | `GET` | `/api/admin/emails/sends` | `handleListEmailSends` | Admin | No |
| 27 | `POST` | `/api/admin/emails/process` | `handleProcessEmails` | Admin | No |
| 28 | `GET` | `/api/admin/contacts` | `handleListContacts` | Admin | No |
| 29 | `GET` | `/api/admin/notifications` | `handleListNotifications` | Admin | No |
| 30 | `GET` | `/api/admin/shares` | `handleListShareLeads` | Admin | No |
| 31 | `GET` | `/api/admin/share-owners` | `handleListShareOwners` | Admin | No |
| 32 | `GET` | `/api/admin/pql-leads` | `handleListPQLLeads` | Admin | No |
| 33 | `GET` | `/` | (inline) JSON `{ worker, version, status }` | None | No |
| — | `OPTIONS` | `*` | `corsPreflightResponse` | None | No |

**Total: 33 routes + CORS preflight**

### 2.6 Complete Event Type Table

| # | Event Type Constant | Event String | Handler Function | Status | Side Effects |
|---|-------------------|-------------|-----------------|--------|-------------|
| 1 | `AFFILIATE_CONVERSION` | `affiliate.conversion` | `handleAffiliateConversion` | **Fully implemented** | 8: record conversion, calculate commission, update tier, check milestone, upsert contact, enroll email, notify Slack/Discord, forward to analytics |
| 2 | `USER_CONVERTED` | `user.converted` | `handleUserConverted` | **Fully implemented** | 8: mark as customer, cancel win-back, upsert contact, credit affiliate, update MRR, enroll email, notify, log |
| 3 | `USER_SIGNUP` | `user.signup` | `handleUserSignup` | **Fully implemented** | 6: upsert contact, enroll emails, track KV, generate share token, init share stats, notify |
| 4 | `USER_CHURNED` | `user.churned` | `handleUserChurned` | **Fully implemented** | 5: mark churned, update MRR, cancel emails, enroll win-back, notify |
| 5 | `USER_MILESTONE` | `user.milestone` | `handleUserMilestone` | **Fully implemented** | 4: record milestone, check achievement, notify, add affiliate note |
| 6 | `AFFILIATE_CLICK` | `affiliate.click` | `handleAffiliateClick` | **Fully implemented** | 3: record click in KV, update daily counter, forward to analytics |
| 7 | `INSIGHT_GENERATED` | `insight.generated` | `handleFutureEvent` | **Stub** | Logged only |
| 8 | `APP_INSTALLED` | `user.app_installed` | `handleAppInstalled` | **Fully implemented** | 4: upsert contact, enroll onboarding emails, track install counter, notify |
| 9 | `APP_UNINSTALLED` | `user.app_uninstalled` | `handleAppUninstalled` | **Fully implemented** | 4: cancel emails, mark as churned, track uninstall counter, notify |
| 10 | `ANALYSIS_COMPLETED` | `analysis.completed` | `handleAnalysisCompleted` | **Lightweight** | KV counter increment only |
| 11 | `FIRST_ANALYSIS` | `user.first_analysis` | `handleFirstAnalysis` | **Fully implemented** | 3: update contact tags, enroll sequence, notify |
| 12 | `AI_CHAT_USED` | `ai.chat_used` | `handleAIChatUsed` | **Lightweight** | KV counter increment only |
| 13 | `PLAN_UPGRADED` | `plan.upgraded` | `handleFutureEvent` | **Stub** | Logged only |
| 14 | `PLAN_DOWNGRADED` | `plan.downgraded` | `handleFutureEvent` | **Stub** | Logged only |
| 15 | `SHARE_CREATED` | `share.created` | `handleShareCreated` | **Fully implemented** | Create share_leads row, init share_owner_stats, notify |
| 16 | `SHARE_VIEWED` | `share.viewed` | `handleShareViewed` | **Fully implemented** | Increment view counters on both lead and owner stats |
| 17 | `SHARE_ENGAGED` | `share.engaged` | `handleShareEngaged` | **Fully implemented** | Increment engagement counters, update PQL score |
| 18 | `SHARE_CTA_CLICKED` | `share.cta_clicked` | `handleShareCTAClicked` | **Fully implemented** | Increment CTA counters, update PQL score, enroll dropout recovery email |
| 19 | `SHARE_CONVERTED` | `share.converted` | `handleShareConverted` | **Fully implemented** | Mark lead converted, increment owner conversion counter, notify, enroll celebration email |
| 20 | `SHARE_REVOKED` | `share.revoked` | `handleShareRevoked` | **Fully implemented** | Mark lead revoked, cancel pending emails |

**Total: 20 event types (14 fully implemented, 2 lightweight, 2 stubs, 2 future)**

### 2.7 Event Envelope Schema

```typescript
interface EventEnvelope<T> {
  event: KnownEventType;
  data: T;
  timestamp: string;   // ISO 8601
  source: string;       // e.g. "visibility-analytics"
  idempotencyKey?: string;
}
```

### 2.8 Database Schema (D1 — `visibility-marketing-db`)

#### Migration `0001_init.sql`

| Table | Columns | Purpose |
|-------|---------|---------|
| `marketing_contacts` | id, email, email_hash, name, source, referral_code, is_customer, is_churned, mrr_cents, tags, share_token, created_at, updated_at | CRM contact store |
| `email_sequences` | id, slug, name, trigger_event, description, active, created_at | Email drip sequences |
| `email_steps` | id, sequence_id (FK), step_order, subject, body_template, delay_hours, created_at | Steps in sequence |
| `email_sends` | id, contact_id (FK), sequence_id (FK), step_id (FK), status (pending/sent/cancelled), scheduled_at, sent_at, error, created_at | Execution log |
| `affiliate_notes` | id, affiliate_code, note_type, note_text, metadata, created_at | Affiliate activity log |
| `campaigns` | id, slug (UNIQUE), name, type, status (draft/active/paused/completed), config, stats, created_at, updated_at | Campaign management |
| `payout_batches` | id, status (draft/processing/completed/failed), total_cents, item_count, notes, created_at, processed_at | Payout batches |
| `payout_items` | id, batch_id (FK), affiliate_code, amount_cents, status (pending/success/failed), payout_ref, error, created_at | Payout line items |
| `notification_log` | id, channel (slack/discord), event_type, message, success, error, created_at | Notification audit |
| `mrr_snapshots` | id, date (UNIQUE), total_mrr_cents, customer_count, new_customers, churned_customers, created_at | MRR history |

**Seed data**: 4 email sequences ("Post-Purchase Onboarding", "Affiliate Commission", "Welcome Sequence", "Win-Back") with 12 total steps.

#### Migration `0002_payout_events.sql`

| Table | Columns | Purpose |
|-------|---------|---------|
| `payout_events` | id, batch_id, item_id, event_type, provider, provider_ref, status, details, created_at | Payout audit log |

#### Migration `0003_share_leads.sql`

| Table | Columns | Purpose |
|-------|---------|---------|
| `share_leads` | id, owner_email, owner_email_hash, share_token, lead_email, lead_email_hash, source_url, status (active/converted/revoked), views, engagements, cta_clicks, pql_score, converted_at, created_at, updated_at | PLG share funnel leads |
| `share_owner_stats` | id, owner_email_hash, share_token, total_shares, total_views, total_engagements, total_cta_clicks, total_conversions, pql_score_sum, created_at, updated_at | Owner-level aggregate stats |

**Seed data**: 3 share email sequences ("Share Lead Warm Followup", "Share CTA Dropout Recovery", "Share Conversion Celebration") with 3 total steps.

### 2.9 KV Key Prefixes

| Prefix | Purpose |
|--------|---------|
| `click:` | Affiliate click tracking |
| `daily:` | Daily counters |
| `rate:` | Rate limiting windows |
| `seq:enrolled:` | Sequence enrollment dedup |
| `aff:tier:` | Tier upgrade history |
| `aff:milestone:` | Earnings milestone history |
| `aff:detail:` | Affiliate payout details storage |
| `user:signup:` | Signup event dedup |
| `user:converted:` | Conversion event dedup |
| `campaign:stats:` | Campaign stats counters |
| `share:pql:` | PQL score cache |
| `installs:` | App install counter |
| `uninstalls:` | App uninstall counter |
| `analysis:` | Analysis counter |
| `ai_chat:` | AI chat usage counter |

### 2.10 Commission Tiers

| Tier | Rate | Min Conversions |
|------|------|----------------|
| Starter | 20% | 0 |
| Silver | 25% | 10 |
| Gold | 30% | 50 |
| Platinum | 35% | 200 |

### 2.11 Earnings Milestones

$100, $500, $1,000, $5,000

### 2.12 Email System

#### Providers
- **Brevo** (default): HTTPS API `api.brevo.com/v3/smtp/email`
- **SendGrid**: HTTPS API `api.sendgrid.com/v3/mail/send`

#### Built-in HTML Templates (in `email.ts`)
1. Welcome email
2. Post-purchase onboarding
3. Affiliate commission notification
4. Win-back sequence
5. Tier upgrade congratulation
6. Milestone achievement
7. Share lead warm followup
8. Share CTA dropout recovery
9. Share conversion celebration
10. Generic template with CTA button

#### Default Sequences (in `types.ts` — `DEFAULT_SEQUENCES`)
1. Post-Purchase Onboarding (trigger: `user.converted`)
2. Affiliate Commission (trigger: `affiliate.conversion`)
3. Welcome Sequence (trigger: `user.signup`)
4. Win-Back (trigger: `user.churned`)
5. Share Lead Warm Followup (trigger: `share.cta_clicked`)
6. Share CTA Dropout (trigger: `share.cta_clicked`)
7. Share Conversion Celebration (trigger: `share.converted`)

### 2.13 Payout System

| Provider | Class | Transport | Status |
|----------|-------|-----------|--------|
| `stub` | `StubPayoutProvider` | In-memory (dev) | Implemented |
| `razorpay` | `RazorpayPayoutProvider` | Razorpay X2B API, UPI/bank payouts (India) | Implemented |
| `stripe` | `StripePayoutProvider` | Stripe Transfers API (global) | Implemented |

Features: retry with exponential backoff, HMAC-SHA256 for Razorpay, payout event audit logging.

### 2.14 Notification System

| Channel | Method | Functions |
|---------|--------|-----------|
| **Slack** | Webhook POST | `notifyNewAffiliate`, `notifyConversion`, `notifyMilestone`, `notifyChurn`, `notifySignup`, `notifyTierUpgrade`, `notifyShareConversion` |
| **Discord** | Webhook POST | Same 7 functions (dual-channel) |

All notifications logged to `notification_log` table.

### 2.15 Analytics Client (Service Binding)

Functions in `analytics-client.ts` for calling the `ANALYTICS` service binding:

| Function | Method | Path | Purpose |
|----------|--------|------|---------|
| `healthCheck` | `GET` | `/health` | Check analytics worker health |
| `createAffiliate` | `POST` | `/api/affiliates` | Create affiliate in shared DB |
| `listAffiliates` | `GET` | `/api/affiliates` | List affiliates |
| `getAffiliateByCode` | `GET` | `/api/affiliates/:code` | Get single affiliate |
| `forwardClickEvent` | `POST` | `/api/events/click` | Forward click events |

### 2.16 Lib Modules Summary

| Module | File | Key Exports |
|--------|------|-------------|
| Database | `db.ts` | `query`, `queryOne`, `execute`, `batch`, `now`, `hashEmail`, `formatCents`, `todayKey` |
| Response | `response.ts` | `ok`, `created`, `badRequest`, `unauthorized`, `notFound`, `serverError`, `tooManyRequests`, `corsPreflightResponse`, `isAdmin` |
| Email | `email.ts` | `enrollInSequences`, `processDueEmails`, `cancelPendingEmails`, `sendEmail`, `renderTemplate` |
| CRM | `crm.ts` | `upsertContact`, `getContact`, `getContactByShareToken`, `markAsCustomer`, `markAsChurned`, `updateMrrSnapshot`, `getLatestMrrSnapshot`, `getMrrHistory` |
| Notifications | `notifications.ts` | 7 notify functions + `logNotification` |
| Commission | `commission-tiers.ts` | `getTierForConversions`, `checkTierUpgrade`, `tierLabel`, `recordTierUpgrade`, `checkEarningsMilestone` |
| Analytics Client | `analytics-client.ts` | `healthCheck`, `createAffiliate`, `listAffiliates`, `getAffiliateByCode`, `forwardClickEvent` |
| Payout Provider | `payout-provider.ts` | `StubPayoutProvider`, `RazorpayPayoutProvider`, `StripePayoutProvider`, `getPayoutProvider` |
| Rate Limit | `rate-limit.ts` | `checkRateLimit` (KV-based sliding window) |

### 2.17 Tests

| Category | Directory | Files |
|----------|-----------|-------|
| Unit | `tests/unit/` | 22 files: `admin.test.ts`, `affiliate-click.test.ts`, `affiliate-conversion.test.ts`, `affiliate-payout-setup.test.ts`, `affiliate-portal.test.ts`, `analytics-client.test.ts`, `campaigns.test.ts`, `commission-tiers.test.ts`, `constants.test.ts`, `crm.test.ts`, `db.test.ts`, `email.test.ts`, `gdpr.test.ts`, `health.test.ts`, `notifications.test.ts`, `payout-provider.test.ts`, `payouts.test.ts`, `response.test.ts`, `share-events.test.ts`, `user-churned.test.ts`, `user-milestone.test.ts`, `user-signup.test.ts` |
| Integration | `tests/integration/` | 2 files: `api-routes.test.ts`, `event-router.test.ts` |
| Smoke | `tests/smoke.mjs` | 1 file: HTTP endpoint smoke tests (Node.js, no framework) |
| Helpers | `tests/helpers.ts` | 1 file: Test utilities |

**Total: 26 test files** (22 unit + 2 integration + 1 smoke + 1 helper)

### 2.18 Scripts

| Script | File | Purpose |
|--------|------|---------|
| Activate | `scripts/activate.mjs` | Worker activation helper |
| Deploy | `scripts/deploy.ps1` | PowerShell deployment script |
| Setup secrets | `scripts/setup-secrets.ps1` | Configure Cloudflare secrets |
| Validate local | `scripts/validate-local.ps1` | Local dev validation |

---

## 3. Analytics Package (`packages/analytics`)

### 3.1 Identity

| Field | Value |
|-------|-------|
| Worker name | `visibility-analytics` (wrangler.toml) |
| npm name | `@visibility/analytics` |
| Entry point | `src/index.ts` |
| Router | `itty-router` |
| Status | **Scaffold — almost entirely hardcoded/stub** |

### 3.2 Bindings

| Binding type | Name | Target | ID |
|-------------|------|--------|----|
| **D1** | `VISIBILITY_DB` | — | `visibility-db-id` (placeholder) |
| **KV** | `ANALYTICS_CACHE` | — | `analytics-cache-id` (placeholder) |

**No service bindings. No R2. Both IDs are placeholders — not connected to real resources.**

### 3.3 Complete HTTP Route Table

| # | Method | Path | Handler | Status |
|---|--------|------|---------|--------|
| 1 | `GET` | `/health` | inline | Static JSON `{ status: "ok" }` |
| 2 | `GET` | `/` | inline | Static 302 redirect stub |
| 3 | `GET` | `/pulse` | `renderPulsePage` | Static HTML — hardcoded metrics |
| 4 | `GET` | `/pulse/:date` | `renderPulsePage` | Static HTML — hardcoded metrics |
| 5 | `GET` | `/action` | `renderActionPage` | Static HTML — hardcoded action items |
| 6 | `GET` | `/explore` | `renderExplorePage` | Static HTML — hardcoded explore cards |
| 7 | `GET` | `/ai` | `renderAIPage` | Static HTML — hardcoded chat UI |
| 8 | `GET` | `/internal/report-data/:domain` | inline | Hardcoded mock metrics JSON |
| 9 | `GET` | `/api/auth/me` | inline | Hardcoded mock user JSON |
| 10 | `GET` | `/api/sites` | inline | Hardcoded mock sites array |

**Total: 10 routes. All return static/hardcoded content. No authentication, no real DB queries.**

### 3.4 Lib Modules

| Module | File | Exports | Status |
|--------|------|---------|--------|
| Database | `lib/db.ts` | `Database` class: `getUser`, `getUserSites`, `getSiteMetrics`, `updateSiteHealthScore` | Implemented but unused (routes use hardcoded data) |
| Cache | `lib/cache.ts` | `CacheManager` class: `get`, `set`, `delete`, `exists` | Implemented but unused |
| Render | `lib/render.ts` | `renderToHTML` (stub SSR wrapper), `createErrorHTML` | Used by route stubs |

### 3.5 Database Schema (D1 — shared `VISIBILITY_DB`)

#### Migration `0001_init.sql`

| Table | Columns | Purpose |
|-------|---------|---------|
| `users` | id, email, name, plan, created_at | User accounts |
| `sites` | id, user_id (FK), domain, gsc_connected, bing_connected, cf_connected, health_score, created_at | Connected sites |
| `gsc_data` | id, site_id (FK), date, query, page, clicks, impressions, position, ctr | Google Search Console data |
| `bing_data` | id, site_id (FK), date, query, page, clicks, impressions, position | Bing Webmaster data |
| `cloudflare_data` | id, site_id (FK), date, requests, page_views, unique_visitors, bandwidth | CF Analytics data |
| `conversions` | id, site_id (FK), date, source, medium, conversions, revenue | Conversion tracking |
| `affiliates` | id, code (UNIQUE), email, name, tier, total_conversions, total_earnings_cents, status, created_at | Affiliate records |
| `email_campaigns` | id, name, type, status, recipient_count, sent_count, open_count, click_count, created_at | Email campaigns |

**Note**: This schema overlaps with what the marketer uses. In practice, the marketer has its OWN separate D1 database with its own schema. This "shared" schema appears to be from the original architecture docs but is NOT used by either worker in production.

### 3.6 Dependencies

| Dependency | Version |
|------------|---------|
| `@visibility/design-system` | workspace |
| `@tamyla/clodo-framework` | `^2.0.0` |
| `itty-router` | `^5.0.0` |
| `react` | `^18.2.0` |
| `react-dom` | `^18.2.0` |
| `@cloudflare/workers-types` | `^4.0.0` (dev) |
| `typescript` | `^5.3.0` (dev) |
| `vitest` | `^2.0.0` (dev) |
| `wrangler` | `^3.0.0` (dev) |

---

## 4. Design System Package (`packages/design-system`)

### 4.1 Identity

| Field | Value |
|-------|-------|
| npm name | `@visibility/design-system` |
| Version | `1.0.0` |
| Module type | ESM |
| UI framework | React 18 |
| Styling | CSS Modules + Tailwind-style utility classes |

### 4.2 Package Exports

| Export path | File |
|-------------|------|
| `./tokens` | `src/tokens/index.ts` |
| `./components` | `src/components/index.tsx` |
| `./styles` | `src/styles/index.css` |

### 4.3 Components — Complete Inventory

#### Base Components

| Component | File | Props Interface | Variants | Features |
|-----------|------|----------------|----------|----------|
| **Button** | `Button.tsx` | `ButtonProps` | `primary`, `secondary`, `ghost`, `danger` | Sizes: sm/md/lg, `fullWidth`, `isLoading` (spinner), `forwardRef` |
| **Card** | `Card.tsx` | `CardProps` | — | `title`, `subtitle`, `actions` slot, `compact` mode, `forwardRef` |
| **MetricCard** | `MetricCard.tsx` | `MetricCardProps` | — | `label`, `value`, `delta`, `trend` (up/down/neutral with arrows + colors), `subtitle`, `icon`, wraps `Card` |
| **Badge** | `Badge.tsx` | `BadgeProps` | `info`, `success`, `warning`, `danger`, `default` | Sizes: sm/md/lg, `forwardRef` |
| **Input** | `Input.tsx` | `InputProps` | — | `label`, `error` state, `helperText`, sizes: sm/md/lg, auto-generated IDs, `forwardRef` |
| **Alert** | `Alert.tsx` | `AlertProps` | `info`, `success`, `warning`, `danger` | `title`, `onDismiss`, emoji icons per variant, `forwardRef` |

#### Enhanced Card Components (from visibility-analytics patterns)

| Component | File | Props Interface | Pattern |
|-----------|------|----------------|---------|
| **ExpandableCard** | `EnhancedCard.tsx` | `ExpandableCardProps` | Progressive disclosure via `<details>`. Shows icon + title + hook in collapsed state, body + "So what?" insight in expanded state. CSS-animated chevron. |
| **EmptyStateCard** | `EnhancedCard.tsx` | `EmptyStateCardProps` | Wraps `ExpandableCard`. Icon + heading (what's missing) + body (why it matters) + CTA button (how to fix). |
| **InsightCard** | `EnhancedCard.tsx` | `InsightCardProps` | Convenience wrapper around `ExpandableCard` with summary emphasis. |
| **CardGrid** | `EnhancedCard.tsx` | — | CSS grid layout for card collections (columns prop). |

#### Trust Signal Components (from visibility-analytics patterns)

| Component | File | Props Interface | Pattern |
|-----------|------|----------------|---------|
| **FreshnessIndicator** | `TrustSignals.tsx` | `FreshnessIndicatorProps` | Shows "Updated X ago [↻]". States: fresh, stale (>48h, amber warning ⚠), refreshing (animated), post-refresh. Async `onRefresh` callback. |
| **DataDelayNote** | `TrustSignals.tsx` | `DataDelayNoteProps` | GSC data delay disclosure (3-day lag). Only renders when delay applies. Shows date ranges: "GSC data through Feb 10 — Feb 11–13 still processing". |
| **FirstVisitBanner** | `TrustSignals.tsx` | `FirstVisitBannerProps` | Gradient banner for new users. Single sentence orientation. "Got it" dismiss button. `visible` + `onDismiss` props. |

**Total: 13 components** (6 base + 4 enhanced cards + 3 trust signals)

### 4.4 Design Tokens — Complete Inventory

#### Colors (`tokens/colors.ts`)

| Token path | Value | Purpose |
|------------|-------|---------|
| `brand.primary` | `#2563eb` | Primary blue |
| `brand.secondary` | `#7c3aed` | Purple accent |
| `brand.accent` | `#f59e0b` | Amber accent |
| `status.critical` | `#dc2626` | 🔴 Error/critical |
| `status.warning` | `#f59e0b` | 🟠 Warning |
| `status.success` | `#16a34a` | 🟢 Success |
| `status.info` | `#3b82f6` | 🔵 Info |
| `neutral.50` – `neutral.900` | Zinc scale | 10-step neutral palette |
| `background` | `#ffffff` | Page background |
| `surface` | `#fafafa` | Card surface |
| `border` | `#e4e4e7` | Default border |
| `text.primary` | `#18181b` | Primary text |
| `text.secondary` | `#52525b` | Secondary text |
| `text.tertiary` | `#71717a` | Muted text |

#### Typography (`tokens/typography.ts`)

| Token path | Values |
|------------|--------|
| `fontFamily.sans` | `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif` |
| `fontFamily.mono` | `"Fira Code", "Courier New", monospace` |
| `fontSize` | `xs` (12px), `sm` (14px), `base` (16px), `lg` (18px), `xl` (20px), `2xl` (24px), `3xl` (30px), `4xl` (36px) |
| `fontWeight` | `normal` (400), `medium` (500), `semibold` (600), `bold` (700) |
| `lineHeight` | `tight` (1.25), `normal` (1.5), `relaxed` (1.75), `loose` (2) |

#### Spacing (`tokens/spacing.ts`)

| Token | Value |
|-------|-------|
| `0` – `24` | 0 to 6rem (4px base unit: 0, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96px) |
| `borderRadius` | `sm` (6px), `md` (8px), `lg` (12px), `xl` (16px), `full` (9999px) |
| `shadows` | `sm`, `md`, `lg`, `xl` (rgba-based) |
| `transitions` | `fast` (150ms), `normal` (200ms), `slow` (300ms) |

#### Breakpoints (`tokens/breakpoints.ts`)

| Token | Value |
|-------|-------|
| `sm` | `640px` |
| `md` | `768px` |
| `lg` | `1024px` |
| `xl` | `1280px` |
| `2xl` | `1536px` |

### 4.5 Utilities — Complete Inventory

#### SVG Charts (`utils/svgCharts.ts`)

All chart functions generate pure SVG strings — no dependencies, email-safe, can be inserted via `dangerouslySetInnerHTML`.

| Function | Input Type | Output | Purpose |
|----------|-----------|--------|---------|
| `renderScatterPlot` | `ScatterPlotData` + options | SVG string | Keyword opportunity quadrant map (Quick Wins / Harvest / Long Shots / Maintain) |
| `renderSparklines` | `Sparkline[]` + options | SVG string | Vertical stack of labeled sparklines with position trends |
| `renderBarChart` | `BarChartData` + options | SVG string | Grouped bar chart with multiple datasets |
| `renderDonutChart` | `{ label, value, color }[]` + options | SVG string | Donut chart for distributions |

**Exported types**: `ScatterPoint`, `ScatterPlotData`, `Sparkline`, `BarChartData`

#### Narrative Engine (`utils/narrativeEngine.ts`)

| Export | Type | Purpose |
|--------|------|---------|
| `NarrativeEngine` | Class | Template registry + priority-based narrative generation |
| `createNarrativeEngine` | Factory function | Creates engine pre-loaded with built-in templates |
| `BUILT_IN_TEMPLATES` | Array (5 templates) | Default narrative templates |
| `NarrativeContext` | Interface | Context object (pk + diagnosis + timeContext + sessionState) |
| `NarrativeTemplate` | Interface | Template object (id + priority + match() + render()) |

**Built-in Templates**:

| ID | Priority | Trigger Condition | Narrative |
|----|----------|-------------------|-----------|
| `indexing-impression-drop` | 100 | Impressions –15%+ AND position improved AND indexing diagnosis | "Impressions dropped but rankings improved — indexing issue" |
| `ctr-opportunity-page1` | 90 | 10+ page-1 keywords AND >50% zero-click rate | "Ranking well but titles/descriptions need work" |
| `single-keyword-loss` | 85 | Top keyword dropped from ≤10 to >20 | "Key keyword lost — investigate this page" |
| `broad-improvement` | 80 | Impressions +10%, clicks +5%, position improved 5+ | "Strong week across the board — keep momentum" |
| `stable-untapped` | 50 | Stable metrics AND potential >100 visitors | "Steady week — near-miss keywords are your opportunity" |

### 4.6 CSS Files

| File | Purpose |
|------|---------|
| `styles/index.css` | Global CSS reset, utility classes (`.visually-hidden`), focus styles, animations (`fadeIn`, `slideInUp`, `spin`, `pulse`), responsive typography, print styles |
| `components/EnhancedCard.module.css` | CSS Module for ExpandableCard family: card layout, summary row, chevron rotation, "So what?" callout box, empty state styling, card grid |
| `components/TrustSignals.module.css` | CSS Module for trust signals: freshness indicator (normal/stale), refresh button animation, GSC delay note, first-visit banner gradient |
| `components/css.d.ts` | TypeScript declarations for `.module.css` imports |

### 4.7 Integration Docs

| Document | Purpose |
|----------|---------|
| `INTEGRATION_MARKETER.md` | 608 lines. Usage patterns for marketer: public reports with narrative, feature showcases, onboarding flows, affiliate portals, email templates |
| `INTEGRATION_ANALYTICS.md` | 496 lines. Usage patterns for analytics: dashboard headers with trust signals, pulse view with progressive disclosure, explore view with scatter plots, AI view |
| `LEARNINGS_FROM_VISIBILITY_ANALYTICS.md` | 548 lines. Direct pattern mapping from visibility-analytics to design system. Documents 6 pattern extractions: progressive disclosure, empty states, freshness indicator, data delay note, SVG charts, narrative engine |
| `ARCHITECTURAL_PATTERNS.md` | Design system architectural decisions |
| `COMPONENT_API.md` | Detailed component API reference |
| `IMPLEMENTATION_COMPLETE.md` | Implementation completion checklist |
| `IMPLEMENTATION_INDEX.md` | Index of implementation artifacts |

---

## 5. Cross-Cutting Infrastructure

### 5.1 Root `tsconfig.json`

```json
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "isolatedModules": true
  },
  "include": ["packages/*/src/**/*"],
  "exclude": ["node_modules", "dist"]
}
```

### 5.2 Root `.env.example`

```env
ADMIN_TOKEN=your-admin-token
EMAIL_API_KEY=your-email-api-key
EMAIL_PROVIDER=brevo
SLACK_WEBHOOK_URL=https://hooks.slack.com/...
DISCORD_WEBHOOK_URL=https://discord.com/api/webhooks/...
PAYOUT_PROVIDER=stub
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
STRIPE_SECRET_KEY=
ALLOWED_ORIGIN=http://localhost:3000
```

---

## 6. CI/CD Pipeline

### GitHub Actions Workflow: `ci-marketing.yml`

**Triggers**: push/PR to `main`/`master` on `packages/marketer/**` changes, or `workflow_dispatch`.

| Job # | Name | Depends On | Steps |
|-------|------|------------|-------|
| 1 | **TypeScript** | — | Checkout → Node 20 + pnpm 10 → Install → `pnpm run typecheck` |
| 2 | **Unit Tests** | — | Same setup → `pnpm run test:unit` |
| 3 | **Integration Tests** | — | Same setup → `pnpm run test:integration` |
| 4 | **Build** | 1, 2, 3 | Same setup → `pnpm run build` → Upload `dist/` artifact |
| 5 | **Endpoint Smoke Tests** | 4 | Download artifact → Apply D1 migrations → Start `wrangler dev` → `node tests/smoke.mjs` |
| 6 | **Deploy to Cloudflare** | 4, 5 | Only on `main`/`master`. Download artifact → Apply prod D1 migrations → `wrangler deploy` → Post-deploy health check |

**Concurrency**: `deploy-marketing-production` (no cancel-in-progress).

---

## 7. Implementation Status Matrix

| Feature Area | Marketer | Analytics | Design System |
|-------------|----------|-----------|---------------|
| HTTP routing | ✅ 33 routes, manual router | ⚠️ 10 routes, all stubs | N/A |
| Authentication | ✅ Admin token + affiliate code+email | ❌ None | N/A |
| Database (D1) | ✅ 3 migrations, 12 tables, real queries | ⚠️ 1 migration, 8 tables, unused | N/A |
| KV storage | ✅ 15+ key prefixes, real usage | ⚠️ Bound but unused | N/A |
| Service bindings | ✅ Calls analytics worker | ❌ None defined | N/A |
| Event handling | ✅ 20 event types (14 full, 2 light, 4 stub) | ❌ No event handling | N/A |
| Email system | ✅ Brevo + SendGrid, 10+ templates, 7 sequences | ❌ None | N/A |
| Payout system | ✅ 3 providers (Stub, Razorpay, Stripe) | ❌ None | N/A |
| CRM | ✅ Full contact management | ❌ None | N/A |
| Notifications | ✅ Slack + Discord webhooks | ❌ None | N/A |
| GDPR | ✅ Export + delete endpoints | ❌ None | N/A |
| Affiliate system | ✅ Apply, approve, portal, stats, tiers, milestones | ❌ None | N/A |
| Campaign system | ✅ CRUD, slug-based | ❌ None | N/A |
| Share/PLG funnel | ✅ 6 event types, PQL scoring, owner stats | ❌ None | N/A |
| Shopify lifecycle | ✅ Install/uninstall handlers | ❌ None | N/A |
| Components | N/A | ⚠️ Imports design system but doesn't use | ✅ 13 React components |
| Design tokens | N/A | ⚠️ Listed in deps | ✅ Colors, typography, spacing, breakpoints |
| SVG charts | N/A | ⚠️ Not used | ✅ 4 chart types |
| Narrative engine | N/A | ⚠️ Not used | ✅ Engine + 5 templates |
| Testing | ✅ 26 test files | ❌ None visible | ❌ None visible |
| CI/CD | ✅ 6-job pipeline with smoke tests | ❌ No workflow | ❌ No workflow |

---

## 8. Integration Points with visibility-analytics

### 8.1 Service Binding: Marketer → Analytics

The marketer worker has a **service binding** named `ANALYTICS` pointing to `visibility-analytics`. It uses this via `analytics-client.ts` to:

1. Forward affiliate click events (`POST /api/events/click`)
2. Create affiliate records in the shared DB (`POST /api/affiliates`)
3. List/get affiliates (`GET /api/affiliates`, `GET /api/affiliates/:code`)
4. Health check (`GET /health`)

**Direction**: One-way. Marketer calls analytics. Analytics does NOT call marketer.

### 8.2 Event Contract

The visibility-analytics worker is expected to emit events to the marketer's `POST /events` endpoint with `EventEnvelope<T>` payloads. The marketer validates the `cf-worker` header for service binding authentication.

**Expected event sources**: The analytics worker should emit events like `user.signup`, `user.converted`, `user.churned`, `affiliate.click`, `analysis.completed`, `user.first_analysis`, `ai.chat_used`, `user.app_installed`, `user.app_uninstalled`, `share.*` events.

### 8.3 Shared Database Concept vs Reality

- **Original architecture docs** describe a "shared D1 database" model where both workers use `VISIBILITY_DB`.
- **Actual implementation**: The marketer uses its **own** D1 database (`visibility-marketing-db`, ID `00bb447b-...`) with its own separate schema (12 tables across 3 migrations).
- The analytics worker's `wrangler.toml` still has placeholder IDs (`visibility-db-id`, `analytics-cache-id`) — it's not connected to any real database.
- The analytics migration `0001_init.sql` includes an `affiliates` table that conceptually overlaps with what the marketer manages through its own tables + KV.

### 8.4 Design System Dependency

Both workers list `@visibility/design-system` as a workspace dependency:
- **Analytics**: Listed in `package.json` as dependency, but design system components are **not actually used** in any route handler (all routes return hardcoded HTML strings).
- **Marketer**: Not explicitly imported in current source code, but integration docs describe extensive planned usage for public reports, feature showcases, onboarding flows, and email templates.

### 8.5 Pattern Extraction

The `LEARNINGS_FROM_VISIBILITY_ANALYTICS.md` document explicitly maps 6 design patterns extracted from the `visibility-analytics` codebase into the design system:

| Pattern | Source in visibility-analytics | Design System Component |
|---------|-------------------------------|------------------------|
| Progressive disclosure | `cockpit/components/card-library.mjs` | `ExpandableCard` |
| Empty states | `cockpit/components/card-library.mjs` | `EmptyStateCard` |
| Freshness indicator | `cockpit/components/trust-signals.mjs` | `FreshnessIndicator` |
| Data delay note | `cockpit/components/trust-signals.mjs` | `DataDelayNote` |
| SVG charts | `src/visualization/svg-charts.mjs` | `renderScatterPlot`, `renderSparklines`, `renderBarChart`, `renderDonutChart` |
| Narrative engine | `cockpit/components/narrative-templates.mjs` | `NarrativeEngine`, `createNarrativeEngine` |

---

## 9. Key Architectural Findings

### 9.1 Marketer is Production-Grade, Analytics is a Scaffold

The marketer package contains ~5000+ lines of production-quality code with comprehensive error handling, rate limiting, GDPR compliance, multi-provider payouts, dual-channel notifications, and a 26-file test suite with CI/CD pipeline. The analytics package is a thin scaffold with hardcoded responses and no real functionality.

### 9.2 Database Architecture Diverged from Plan

The original architecture documents describe a shared D1 database model. The actual implementation uses separate databases — the marketer has its own fully-realized D1 database with 12 tables, while the analytics worker's database bindings are placeholders.

### 9.3 No Public-Facing Pages

Despite the original architecture docs describing landing pages, pricing pages, public reports (`/report/:domain`), and a widget (`/widget.js`), the marketer worker is purely an **API backend**. It serves JSON responses only (no HTML). The analytics worker renders HTML pages but they're all hardcoded stubs.

### 9.4 The Share/PLG Funnel is Novel

The marketer implements a complete Product-Led Growth share funnel (6 events: created → viewed → engaged → CTA clicked → converted → revoked) with PQL scoring, owner statistics, and automated email sequences. This is not present in any visibility-analytics code.

### 9.5 Shopify Lifecycle is New

The `user.app_installed` and `user.app_uninstalled` event handlers with Shopify-specific logic are new to the marketing worker and indicate a Shopify app integration path not present in the original visibility-analytics codebase.

### 9.6 Design System is a Bridge

The design system package was explicitly designed to extract patterns from the visibility-analytics codebase (vanilla JS template strings) and provide them as typed React components for use in both workers. It's the integration bridge between the two codebases, though neither worker currently uses it in production routes.

---

*End of report. Every route, event type, binding, component, token, and integration point has been documented.*
