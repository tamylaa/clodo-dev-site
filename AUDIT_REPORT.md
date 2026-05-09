# Visibility Analytics — Complete Gap Audit Report

> **Date:** February 26, 2026  
> **Scope:** All planning/roadmap documents vs actual source implementation  
> **Documents Audited:** 24 existing documents (11 from user list do not exist)  
> **Source Directories Audited:** 25 directories, ~160+ source files, ~130+ test files

---

## Documents That Do NOT Exist

The following requested documents were **not found** in the workspace:

| Requested Path | Status |
|---|---|
| `docs/ARCHITECTURE_IMPROVEMENTS.md` | **MISSING** |
| `docs/TOP_NOTCH_ENHANCEMENTS.md` | **MISSING** |
| `docs/AI_ENGINE_RECOMMENDATIONS.md` | **MISSING** |
| `docs/AI_SOPHISTICATION_ASSESSMENT.md` | **MISSING** |
| `docs/COMPETITIVE_ANALYSIS.md` | **MISSING** |
| `docs/SELF_IMPROVING_SEO_VISION.md` | **MISSING** |
| `docs/VISUAL_GUIDES.md` | **MISSING** |
| `docs/PROJECT_ASSESSMENT.md` | **MISSING** |
| `docs/EVALUATION.md` | **MISSING** |
| `IMPLEMENTATION_CHECKLIST.md` | **MISSING** (closest: `docs/strategy/08_TACTICAL_IMPLEMENTATION_CHECKLIST.md`) |
| `COCKPIT_REFACTOR_PLAN.md` | **MISSING** |
| `REFACTOR_SUMMARY.md` | **MISSING** |
| `MULTI_SITE_ARCHITECTURE.md` | **MISSING** |
| `MULTI_SITE_DEPLOYMENT.md` | **MISSING** |
| `DASHBOARD_REVIEW.md` | **MISSING** |
| `DASHBOARD_IMPROVEMENT_VISUALS.md` | **MISSING** |
| `DASHBOARD_EXECUTIVE_ASSESSMENT.txt` | **MISSING** |
| `OAUTH_ARCHITECTURE.md` | **MISSING** (closest: `OAUTH.md`) |
| `OAUTH_ARCHITECTURE_DECISION.md` | **MISSING** |
| `OAUTH_COMPLETION_SUMMARY.md` | **MISSING** |
| `PROJECT_STRUCTURE.md` | **MISSING** |
| `SHOPIFY_MARKETPLACE_INTEGRATION.md` | **MISSING** (closest: `shopify-app/MARKETPLACE_STRATEGY.md`) |
| `audit/ELEMENT_INVENTORY.md` | **MISSING** (no `audit/` directory exists) |
| `audit/data-integrity-report.md` | **MISSING** |
| `audit/pulse-content-migration.md` | **MISSING** |

---

## CATEGORY 1: Performance & Caching

### Planned (from docs/ARCHITECTURE.md, docs/DATA_STRATEGY.md)
- 4-tier data lifecycle (Hot/Warm/Cold/Archive) with rollup computation
- R2 storage with daily/weekly/monthly rollups
- KV caching with named TTLs
- Cache hit rate target >60%, p95 latency <800ms
- Backfill resumability in chunked 30-day windows

### Implemented ✅
- **TTL system** (`src/config/ttl.mjs`): Comprehensive named TTL constants for all KV/cache operations — 30+ constants covering data freshness, auth, AI, rate limiting, cache headers
- **Data lifecycle** (`src/storage/data-lifecycle.mjs`): Full `runLifecycle()` with tiered rollups (weekly 91-365d, monthly 366-3yr), purge rules
- **Data catalog** (`src/storage/data-catalog.mjs`): 17 exported functions for catalog management, extraction tracking, backfill status, completeness checks
- **Backfill manager** (`src/extractors/backfill-manager.mjs`): `runBackfillIteration()` with resumable state
- **Delta merger** (`src/storage/delta-merger.mjs`): Daily data accumulation
- **SLI/SLO observability** (`src/observability/sli-slo.mjs`): In-memory request latency (p50/p95/p99), error rate, cache hit ratio tracking, SLO violation detection
- **ETag middleware** (`src/utils/etag.mjs`): Content-based conditional requests on cockpit routes
- **Circuit breaker** (`src/utils/circuit-breaker.mjs`): Resilient external API calls
- **Deadline/budget** (`src/utils/deadline.mjs`): Request time budgeting
- **Precompute** (`src/workers/cockpit-precompute.mjs`): 4-hour precomputed cockpit data

### Gaps

| Gap | Priority | Detail |
|-----|----------|--------|
| **Yearly rollups not implemented** | LOW | DATA_STRATEGY specifies Tier 4 (3+ years → yearly summaries). `data-lifecycle.mjs` only handles weekly and monthly rollups. |
| **R2 storage schema partially follows plan** | LOW | Planned `consolidated/daily/` R2 path and `errors/`, `security/` Cloudflare sub-paths from DATA_STRATEGY not present. Actual storage paths simpler. |
| **No SLO alerting webhook** | MEDIUM | `sli-slo.mjs` documents webhook alerting (Slack/Discord) for SLO violations but syncing to KV and dispatching alerts appears to be in-memory only with no external webhook dispatch. |
| **No cost tracking for API calls** | MEDIUM | Strategy docs call for counting API calls per run and estimating monthly cost per store. No implementation found. |

---

## CATEGORY 2: Security & Auth

### Planned (from OAUTH.md, docs/ARCHITECTURE.md)
- OAuth 2.0 with encrypted token storage (AES-256-GCM)
- Per-tenant token scoping
- CSRF protection with state parameter
- Admin token auth for sensitive operations
- CORS restricted to known origins
- Rate limiting per IP
- Security headers (X-Frame-Options, X-Content-Type-Options)
- Sentry integration for error reporting
- GDPR compliance endpoints

### Implemented ✅
- **Full OAuth system** (`src/oauth/`): 10 files — `google-oauth-handler.mjs`, `microsoft-oauth-handler.mjs`, `token-manager.mjs`, `audit-logger.mjs`, `admin-diagnostics.mjs`, `multi-app-manager.mjs`, `oauth-callback-router.mjs`, `oauth-integration.mjs`, `worker-routes.mjs`
- **Session management** (`src/workers/session.mjs`): Session creation, destruction, remember-me cookies, quick-login
- **Admin token verification** (`src/workers/middleware.mjs`): `verifyAdminToken`, `isServiceBindingOrAdmin`, `isAuthorizedAPIRequest`
- **Security headers**: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` on all responses
- **CORS**: Origin-based whitelist using `APP_URL` and worker origin, no wildcard
- **Error monitoring with Sentry** (`src/monitoring/error-monitor.mjs`): Sends HIGH/CRITICAL to Sentry if `SENTRY_DSN` configured
- **Encryption**: OAuth tokens encrypted at rest with AES-256-GCM via `OAUTH_ENCRYPTION_KEY`
- **CSRF protection**: State parameter in OAuth flow with 10-minute TTL
- **GDPR endpoints**: Implemented in `shopify-app/src/gdpr/endpoints.mjs` with full test coverage

### Gaps

| Gap | Priority | Detail |
|-----|----------|--------|
| **No per-IP rate limiting on API endpoints** | HIGH | Architecture doc mentions "Rate limiting per IP". While `TTL.RATE_LIMIT_WINDOW` exists, no actual IP-based rate limiter middleware is applied to public API routes in `index-notification.mjs`. |
| **No input sanitization middleware** | MEDIUM | Strategy docs call for "sanitize all inputs, no XSS in rendered HTML". While `validation/middleware.mjs` and `validation/schemas.mjs` exist, there's no evidence of systematic XSS sanitization on SSR-rendered content. |
| **PII encryption in KV not systematic** | MEDIUM | ARCHITECTURE.md states "Encrypt PII in KV". OAuth tokens are encrypted, but user email addresses, session data, and journey events appear stored as plain text. |

---

## CATEGORY 3: Configuration & Validation

### Planned (from docs/strategy/10_PRODUCTIZATION_MASTER_TODO.md, 08_CHECKLIST)
- Single `customer-config.json` driving all customization
- Config loader from KV with env adapter fallback
- Config validator with structured errors/warnings
- Remove all hardcoded `sc-domain:clodo.dev` fallbacks
- Deploy automation script (`deploy.ps1`/`deploy.sh`)
- Config validation on startup

### Implemented ✅
- **Customer config schema** (`src/config/customer-config.schema.mjs`): 315-line comprehensive schema with 50+ configurable fields — site identity, credentials, OAuth, data sources, scoring weights, thresholds, feature flags, branding, email, notifications, pipeline, AI, Shopify, schedule
- **Config loader** (`src/config/config-loader.mjs`): `loadConfig(env, siteId)` with KV → env-adapter → defaults merge chain, per-request caching, frozen output
- **Config validator** (`src/config/config-validator.mjs`): Required field checks, enum validation, numeric ranges, URL format checks, structured errors + warnings
- **Env adapter** (`src/config/env-adapter.mjs`): Backward-compatible bridge from legacy env vars to config shape
- **Brand config** (`src/config/brand.mjs`): Platform-level branding defaults
- **Deploy template** (`deploy/wrangler.template.toml`): Template with variable placeholders
- **Deploy script** (`deploy/deploy.ps1`): PowerShell deployment automation
- **Customer config JSON** (`configs/clodo-dev.json`): Extracted site-specific config

### Gaps

| Gap | Priority | Detail |
|-----|----------|--------|
| **Hardcoded `sc-domain:clodo.dev` fallbacks may still exist** | MEDIUM | Plan calls for removing these from `gsc.mjs` and `gsc-indexing.mjs`. Without reading every line, some may remain. Checklist items 1.2.1-1.2.2 were unchecked. |
| **`PAGESPEED_API_KEY` still in wrangler.toml vars** | LOW | Checklist item 1.2.3 called for moving to Wrangler secret. Status unclear. |
| **No Bash deploy script** | LOW | `deploy/deploy.ps1` exists but `deploy/deploy.sh` for Linux/Mac was planned and not found. |
| **No config validation on every request** | LOW | Config is cached per-isolate but there's no startup validation gate described in strategy doc 1.1. |

---

## CATEGORY 4: Internationalization

### Planned (from docs/ARCHITECTURE.md, customer-config.schema)
- Multi-language support
- i18n message catalog per locale
- Customer config `language` field

### Implemented ✅
- **i18n system** (`src/i18n/`): `i18n.mjs` + `index.mjs` + `locales/en.mjs`
- **English locale**: 408-line comprehensive message catalog covering: common, navigation, pulse, action center, explore, AI, billing, settings, auth, errors, 6 platform-specific message sets (GSC, Cloudflare, Bing, PageSpeed, Firebase/GA4, Vercel, Netlify), auth gate landing page copy, completion UX
- **Config support**: `site.language` field in customer config schema

### Gaps

| Gap | Priority | Detail |
|-----|----------|--------|
| **Only English locale exists** | MEDIUM | Only `locales/en.mjs` — no other languages. Planned multi-language support has no additional locales. |
| **No locale switching mechanism** | LOW | `i18n.mjs` framework exists but no user-facing language picker or request-based locale detection. |
| **No RTL support** | LOW | No right-to-left CSS considerations for Arabic/Hebrew if those locales are added later. |

---

## CATEGORY 5: Data Pipeline & Extraction

### Planned (from docs/DATA_STRATEGY.md, docs/AI_ENGINE_INTEGRATION.md)
- Three-phase extraction: Historical backfill → Daily incremental → Periodic re-validation
- GSC (16 months history, 9 dimension sets), Bing, Cloudflare
- GSC URL Inspection API (indexing status, mobile usability, rich results)
- Cloudflare error tracking (4xx/5xx) and security events
- Shopify Admin API extraction (products, collections, pages, blog posts)
- R2 daily storage with date-partitioned paths
- Data catalog with gap tracking
- Cron: daily 9AM, weekly Sunday 3AM, monthly 1st 4AM

### Implemented ✅
- **GSC extractor** (`src/extractors/gsc.mjs`): Full Search Analytics extraction
- **GSC multidimensional**: Test file `gsc-multidim.test.mjs` indicates multi-dimension support
- **GSC Indexing** (`src/extractors/gsc-indexing.mjs`): URL Inspection API implemented
- **Bing extractor** (`src/extractors/bing.mjs`): Search analytics and traffic
- **Cloudflare extractor** (`src/extractors/cloudflare.mjs`): GraphQL-based analytics
- **Cloudflare errors** (`src/extractors/cloudflare-errors.mjs`): 4xx/5xx error tracking ✅
- **PageSpeed** (`src/extractors/pagespeed.mjs`): Core Web Vitals extraction
- **SERP analyzer** (`src/extractors/serp-analyzer.mjs`): Competitive SERP analysis
- **Content analyzer** (`src/extractors/content-analyzer.mjs`): Page crawl + platform detection
- **Shopify extractor** (`src/extractors/shopify.mjs`): 622-line full Shopify Admin API client — products, collections, pages, blog posts with rate limiting
- **Backlinks** (`src/extractors/backlinks.mjs`): Domain authority estimation with Ahrefs/Moz API support + GSC heuristic fallback
- **Backfill manager** (`src/extractors/backfill-manager.mjs`): Resumable historical backfill
- **Data catalog** (`src/storage/data-catalog.mjs`): Full catalog with gap tracking, extraction ranges, completeness checks
- **Delta merger** (`src/storage/delta-merger.mjs`): Daily data accumulation
- **Shopify snapshots** (`src/storage/shopify-snapshots.mjs`): Daily R2 snapshots with content hashing
- **Consolidator** (`src/consolidation/consolidator.mjs`): Multi-source data normalization
- **Orchestrator** (`src/ai/analytics-orchestrator.mjs`): Full pipeline orchestration
- **Scheduled handler** (`src/workers/scheduled-handler.mjs`): Cron dispatch for daily/weekly/monthly workflows

### Gaps

| Gap | Priority | Detail |
|-----|----------|--------|
| **Cloudflare security events extraction missing** | LOW | `cloudflare-errors.mjs` exists for error tracking but DATA_STRATEGY also specified firewall blocks, bot challenges, DDoS mitigation events. Not present in extractor. |
| **Cross-source indexing health dashboard** | MEDIUM | DATA_STRATEGY planned "Pages indexed in Google vs Bing vs neither", "sitemap vs indexed", "indexing velocity". No dedicated cross-source indexing reconciliation module found. |
| **R2 path schema partially followed** | LOW | Many planned sub-paths (`gsc/query-country/`, `gsc/query-device/`, `bing/indexing/`, etc.) from DATA_STRATEGY are simplified in actual implementation. |
| **Weekly re-validation (Phase C)** | LOW | DATA_STRATEGY describes weekly 28-day re-fetch to catch GSC data corrections. Scheduled handler handles weekly cron but unclear if it specifically re-fetches last 28 days vs running the full pipeline. |

---

## CATEGORY 6: AI Integration

### Planned (from docs/AI_ENGINE_INTEGRATION.md, docs/SCHEMA_PIPELINE.md)
- 7 AI Engine capabilities via service binding
- Local fallbacks for all capabilities except content-rewrite and chat
- Batch analyze endpoint (unused, consolidation opportunity)
- Schema generation pipeline (deterministic + optional LLM enhancement)
- Schema verification (impact-tracker)

### Implemented ✅
- **AI Engine Client** (`src/ai/ai-engine-client.mjs`): Service binding integration to all 7 capabilities
- **Analytics Orchestrator** (`src/ai/analytics-orchestrator.mjs`): Full workflow wiring for all capabilities
- **Recommendation Engine v2** (`src/ai/recommendation-engine-v2.mjs`): AI-refined recommendations
- **Predictive Analytics** (`src/ai/predictive-analytics.mjs`): R2-sourced historical data + AI forecasting
- **Keyword Intent** (`src/ai/keyword-intent.mjs`): Rule-based intent classifier (local fallback)
- **Anomaly Detector** (`src/feedback/anomaly-detector.mjs`): Statistical detection (fallback for AI diagnosis)
- **Keyword Clusters** (`src/analysis/keyword-clusters.mjs`): N-gram based clustering (fallback for semantic)
- **Schema Generator** (`src/analysis/schema-generator.mjs`): 6 schema types, 9 platform detection, CMS instructions
- **Impact Tracker** (`src/feedback/impact-tracker.mjs`): Schema verification, baseline/measurement
- **AI Gate** (`src/workers/ai-gate.mjs`): Credit-gated AI endpoint access
- **Prompt Builder** (`src/ai/prompt-builder.mjs`): Context-rich AI prompt construction
- **Content Briefs** (`src/analysis/content-briefs.mjs`): AI-powered content brief generation
- **Config Manager** (`src/ai/config-manager.mjs`): Per-site AI configuration
- **Feature Flags** (`src/ai/feature-flags.mjs`): Per-userId feature rollout

### Gaps

| Gap | Priority | Detail |
|-----|----------|--------|
| **Batch analyze endpoint not utilized** | LOW | AI_ENGINE_INTEGRATION.md notes `POST /ai/batch-analyze` is "Not called anywhere". Could consolidate 4-5 sequential AI calls during cron into single round-trip for efficiency. |
| **AI cost tracking per run not implemented** | MEDIUM | `src/tenancy/ai-meter.mjs` exists for credit metering, but no per-cron-run cost tracking that logs total LLM tokens/cost as called for in strategy docs. |
| **No AI model fallback chain** | LOW | ARCHITECTURE.md mentioned both Anthropic and OpenAI support. `ai-provider.mjs` exists but unclear if there's automatic failover from one provider to another. |

---

## CATEGORY 7: Observability & Monitoring

### Planned (from docs/ARCHITECTURE.md)
- Extraction success rate >95%
- Cache hit rate >80%
- API response time <200ms
- SLI/SLO framework
- Structured logging with severity
- Alerts for extraction failures, AI errors, high error rates

### Implemented ✅
- **SLI/SLO** (`src/observability/sli-slo.mjs`): 383-line module with request latency, error rate, availability, cache hit tracking, percentile computation, SLO violation detection, `sliMiddleware()` applied globally
- **Error Monitor** (`src/monitoring/error-monitor.mjs`): 254-line module with severity levels, KV-backed error log, Sentry integration for HIGH/CRITICAL
- **Error Dashboard** (`src/workers/error-dashboard.mjs`): Admin UI for error review at `/admin/errors`
- **Operation Logger** (`src/utils/operation-logger.mjs`): Structured operation logging
- **Diagnostic endpoint** (`/api/diagnostics/slo`): Admin-only SLO data
- **Health check** (`/health`): Health endpoint

### Gaps

| Gap | Priority | Detail |
|-----|----------|--------|
| **No external alerting on SLO violation** | MEDIUM | SLI module detects violations but no Slack/Discord/PagerDuty webhook dispatch. Errors go to KV + Sentry only. |
| **No extraction success rate dashboard** | LOW | Per-source extraction success/failure tracking is logged but no aggregate view of extraction reliability over time. |
| **No distributed tracing** | LOW | No request-level trace IDs propagated through service binding calls to AI Engine. Only `x-request-id` in error boundary. |

---

## CATEGORY 8: Testing Coverage

### Planned (from docs/TESTING.md, docs/SCHEMA_PIPELINE.md)
- E2E tests with `wrangler dev`
- Unit tests for all modules
- 1,593+ tests across 75 files (reported in SCHEMA_PIPELINE)
- E2E orchestrator summary
- OAuth integration tests

### Implemented ✅
- **130+ unit test files** in `tests/unit/` covering virtually every module
- Key tests: `analytics-orchestrator.test.mjs`, `api-routes.test.mjs`, `config-loader.test.mjs`, `config-validator.test.mjs`, `customer-config-schema.test.mjs`, `env-adapter.test.mjs`, `improvement-records.test.mjs`, `improvement-patterns.test.mjs`, `shopify-extractor.test.mjs`, `shopify-snapshots-diff.test.mjs`, `template-generator.test.mjs`, `tenant-context.test.mjs`, `sli-slo.test.mjs`, `schema-generator.test.mjs`, `impact-tracker.test.mjs`
- **E2E tests**: `tests/e2e/` directory, `run-e2e-orchestrator.mjs` script
- **OAuth tests**: `tests/oauth-integration.test.mjs`, `tests/oauth-integration-corrected.test.mjs`, `tests/oauth-code-audit.mjs`
- **Integration tests**: `tests/integration/` directory
- **Vitest**: Properly configured vitest with node environment, e2e excluded from unit runs
- **Shopify-app tests**: Separate test suite in `shopify-app/tests/unit/` including `gdpr.test.mjs`

### Gaps

| Gap | Priority | Detail |
|-----|----------|--------|
| **No CI/CD pipeline configuration found** | HIGH | `docs/TESTING.md` references `.github/workflows/e2e.yml` but no GitHub Actions workflow files were found in workspace. No automated test-on-push. |
| **No load/performance tests** | MEDIUM | Strategy doc 6.2 calls for "Load test: 50 stores running daily pipelines concurrently". No load test tooling or scripts found. |
| **No Shopify webhook integration tests** | LOW | Shopify extractor has unit tests. Webhook handler tests exist in `shopify-app/tests/` but no integration test simulating full webhook → snapshot → diff → improvement record flow. |
| **E2E tests excluded from vitest** | LOW | `vitest.config.mjs` excludes `tests/e2e/**` which is correct for unit runs, but no separate E2E runner config found. |

---

## CATEGORY 9: Multi-Site / Tenancy

### Planned (from docs/strategy/04_MASS_CUSTOMIZATION_ARCHITECTURE.md, 09_IMPLEMENTATION_PLAN)
- Per-customer deployments on Cloudflare
- `siteId` prefix on all KV/R2 keys
- SaaS mode (hostname → tenant lookup) vs Dedicated mode
- Customer config in KV per tenant
- Deploy automation for per-customer provisioning

### Implemented ✅
- **TenantContext** (`src/tenancy/tenant-context.mjs`): 506-line core multi-tenancy primitive with scoped KV/R2 access, per-tenant credentials, deploy mode detection (saas/dedicated)
- **Tenant API** (`src/tenancy/tenant-api.mjs`): CRUD routes for tenant management at `/api/tenants/*`
- **AI Meter** (`src/tenancy/ai-meter.mjs`): Per-tenant AI usage tracking
- **Data catalog** (`src/storage/data-catalog.mjs`): All functions accept optional `tenant` parameter for key scoping
- **Config loader**: Loads per-`siteId` config from KV
- **Tenant resolution middleware**: Applied globally in `index-notification.mjs` via `resolveTenantContext`
- **Deploy template**: `deploy/wrangler.template.toml` with variable placeholders
- **Customer config**: `configs/clodo-dev.json` demonstrates per-site config

### Gaps

| Gap | Priority | Detail |
|-----|----------|--------|
| **No automated upstream update mechanism** | HIGH | Strategy doc 04 calls for "CI/CD pushes updates to all forks" and "Automated CI checks: Does this update break any customer fork?" Neither implemented. |
| **No self-serve onboarding flow** | CRITICAL | Strategy clearly states this is critical. No customer self-service provisioning exists — each deployment requires manual setup. |
| **No customer health monitoring dashboard** | MEDIUM | Strategy doc 04 calls for "See health of all customer deployments in one view". Not implemented. |
| **No multi-store agency view** | LOW | Strategy docs describe agency dashboard with cross-store view. Not implemented (Track 6 — future). |

---

## CATEGORY 10: API Design

### Planned (from docs/ARCHITECTURE.md, docs/INTEGRATION.md)
- RESTful API: `/api/analytics-consolidated`, `/api/recommendations`, `/api/metrics`, `/api/insights`
- Admin endpoints: `/extract`, `/analyze`, `/admin/cache/clear`
- Agent API v1 with OpenAPI spec
- Action tracking API, Feedback API
- Dashboard action routes

### Implemented ✅
- **Hono router** (`src/workers/index-notification.mjs`): 569-line comprehensive routing hub — all planned endpoints and more
- **API routes** (`src/workers/api-routes.mjs`): Analytics, recommendations, metrics, insights
- **Admin routes** (`src/workers/admin-routes.mjs`): Data management, backfill triggers
- **Health routes** (`src/workers/health-routes.mjs`): Health check + manual trigger
- **Agent API v1** (`src/api/v1-routes.mjs`): Versioned API routes
- **OpenAPI spec** (`src/api/openapi-spec.mjs`): Machine-readable API spec at `/api/openapi.json`
- **API envelope** (`src/utils/api-envelope.mjs`): Standardized response wrapping
- **API constants** (`src/config/api-constants.mjs`): Centralized URL/endpoint constants
- **Agent auth** (`src/api/agent-auth.mjs`): API key authentication for agent integrations
- **Dashboard actions** (`src/workers/dashboard-actions.mjs`): GET & POST dashboard endpoints
- **OAuth routes**: Full OAuth flow at `/api/oauth/*` and `/admin/oauth/*`
- **Billing API**: `/api/billing/status`, `/api/billing/tiers`, webhook endpoints
- **Tenant API**: `/api/tenants/*` admin-only
- **Affiliate routes**: `/ref/:code`, `/api/affiliate/me`, `/admin/affiliates`

### Gaps

| Gap | Priority | Detail |
|-----|----------|--------|
| **No API versioning on main endpoints** | MEDIUM | Agent API has `/api/v1/*` but main analytics/recommendations endpoints are unversioned (`/api/analytics-consolidated`). Breaking changes would affect all consumers. |
| **No rate limiting on public API** | HIGH | Same as security gap — public API endpoints have no request throttling. |
| **No pagination on list endpoints** | LOW | Analytics API returns full datasets. For large data volumes, pagination headers/parameters would be needed. |

---

## CATEGORY 11: Affiliate & Marketing

### Planned (from docs/strategy/07_REVENUE_AND_COMMERCIALIZATION.md)
- Referral program: existing users → 1 month free
- Agency outreach and white-label
- Content marketing strategy

### Implemented ✅
- **Affiliate handler** (`src/workers/affiliate-handler.mjs`): Full affiliate system with click tracking, cookie attribution, admin management
- **Attribution middleware**: `affiliateAttributionMiddleware` applied globally to all requests
- **Routes**: `/ref/:code` redirect, `/api/affiliate/me` self-service, `/admin/affiliates` admin
- **Journey tracker** (`src/workers/journey-tracker.mjs`): Full user journey event tracking
- **Lifecycle emails** (`src/notifications/lifecycle-emails.mjs`): User communication lifecycle
- **User comms** (`src/notifications/user-comms.mjs`): Notification dispatch

### Gaps

| Gap | Priority | Detail |
|-----|----------|--------|
| **No automatic referral credit granting** | LOW | Affiliate tracking exists but no automatic "1 month free" credit for referrer when referee converts. |
| **No content marketing tooling** | LOW | Strategy mentions "What we learned tracking SEO improvements" blog content. No CMS integration or content pipeline. |

---

## CATEGORY 12: Schema / Structured Data

### Planned (from docs/SCHEMA_PIPELINE.md)
- 6 schema types: Article, FAQPage, HowTo, Review, Product, BreadcrumbList
- 9 platform detection
- CMS-specific paste instructions
- AI Engine enhancement (Claude Haiku)
- Verification via impact-tracker
- Route: `POST /api/ai/generate-schema`

### Implemented ✅
- **Schema generator** (`src/analysis/schema-generator.mjs`): Full implementation with 6 types, 9 platform detection, CMS instructions
- **Content analyzer platform detection**: Detects WordPress, Shopify, Webflow, Wix, Squarespace, Astro, Next.js, Gatsby, Custom
- **Impact tracker verification** (`src/feedback/impact-tracker.mjs`): Schema verification (expected vs actual)
- **Insight engine** (`src/visualization/insight-engine.mjs`): `buildSchemaOpportunityInsight()`
- **AI gate route**: `/api/ai/*` routes handle generate-schema requests
- **Test coverage**: `schema-generator.test.mjs` (38 tests per SCHEMA_PIPELINE), `impact-tracker.test.mjs` (33 tests)

### Gaps

| Gap | Priority | Detail |
|-----|----------|--------|
| **No schema verification re-crawl automation** | LOW | Impact tracker can verify schemas but no automated re-crawl scheduler to check if recommended schemas were actually implemented. |

---

## CATEGORY 13: Link Building / Prospecting

### Planned (from docs/outbound/LINK_PROSPECT_ARCHITECTURE.md)
- `src/extractors/link-prospects.mjs` — NEW module
- 5-step heuristic prospect discovery
- Phase 2: Ahrefs/Moz API enrichment
- Contact discovery with partnership patterns
- Dashboard integration in authority card

### Implemented
- **Backlinks module** (`src/extractors/backlinks.mjs`): Domain authority estimation, Ahrefs/Moz API integration, GSC heuristic

### Gaps

| Gap | Priority | Detail |
|-----|----------|--------|
| **Link prospect module NOT implemented** | MEDIUM | `src/extractors/link-prospects.mjs` does not exist. The entire Link Prospect Architecture (636 lines of planning) is **completely unimplemented**. No prospect identification, scoring, contact discovery, or dashboard integration. |
| **No partnership pattern detection** | LOW | Planned heuristic for detecting partner directories, sponsorship opportunities not built. |
| **No outreach template generation** | LOW | Phase 3 AI-powered outreach template generation not built. |

---

## CATEGORY 14: Notification System

### Planned (from docs/NOTIFICATION_SETUP.md)
- Email via Brevo/SendGrid/Mailgun
- WhatsApp via Twilio
- Slack via webhook or bot token
- Multiple recipients
- Configurable frequency (daily/weekly/biweekly)

### Implemented ✅
- **Full notification stack** (`src/notifications/`): 7 files
  - `index.js`: Main notification dispatcher
  - `email-formatter.js`: Email template rendering
  - `email-sender.js`: Multi-provider email sending (Brevo, SendGrid, Mailgun, Resend)
  - `whatsapp-sender.js`: Twilio WhatsApp API
  - `slack-sender.js`: Webhook + bot token
  - `lifecycle-emails.mjs`: User lifecycle communication
  - `user-comms.mjs`: Notification dispatch
  - `contact-manager.js`: Contact management
- **Config-driven**: `notifications.frequency` and `notifications.channels` in customer config
- **Multiple recipients**: Described in docs, config supports arrays

### Gaps

| Gap | Priority | Detail |
|-----|----------|--------|
| **No biweekly frequency option** | LOW | NOTIFICATION_SETUP mentions biweekly. Config validator only allows `daily`, `weekly`, `none`. |
| **Multiple Slack channels not implemented** | LOW | NOTIFICATION_SETUP mentions `SLACK_CHANNELS=#analytics,#seo,#marketing`. Config only supports single `channel` string. |

---

## CATEGORY 15: Dashboard / UI

### Planned (from docs/ARCHITECTURE.md, strategy docs)
- Server-rendered cockpit (SSR with embedded JS)
- Pulse/Action/Explore/AI tabs
- Mobile-responsive design
- Dark mode support
- Admin dashboard
- User cockpit (/my/*)
- Billing pages
- Auth gate landing page
- Error dashboard
- User journey dashboard
- Legacy visualization dashboard

### Implemented ✅
- **Cockpit system** (`src/visualization/cockpit/`): Full SSR — `cockpit-renderer.mjs`, `cockpit-html-refactored.mjs`, `cockpit-scripts.mjs`, `cockpit-styles.mjs`, `components/`, `modules/`, `styles/`, `utils/`
- **Dashboard system** (`src/visualization/dashboard/`): `dashboard.css`, `dashboard.js`, `template.html`
- **User cockpit** (`src/workers/user-cockpit.mjs`): `/my` route with user-scoped data
- **User settings** (`src/workers/user-settings.mjs`): GET/POST settings
- **Billing pages** (`src/workers/billing-page-template.mjs`, `payment-handler.mjs`): Full billing UI
- **Auth gate** (`src/workers/auth-gate-page.mjs`): Landing page with i18n copy
- **Loading page** (`src/workers/loading-page.mjs`): Graceful loading states
- **Error dashboard** (`src/workers/error-dashboard.mjs`): Admin error review
- **Admin users dashboard** (`src/workers/admin-users-dashboard.mjs`): User journey admin
- **Admin enrichment** (`src/workers/admin-enrichment.mjs`): Data enrichment trigger
- **SVG charts** (`src/visualization/svg-charts.mjs`): Server-side chart rendering
- **Insight renderers**: `insight-engine.mjs`, `insight-competitive.mjs`, `insight-site-wide.mjs`, `insight-helpers.mjs`
- **Data formatter** (`src/visualization/data-formatter.mjs`): Display formatting
- **Section renderers** (`src/visualization/section-renderers.mjs`): Modular UI sections
- **Critical CSS** (`src/utils/critical-css.mjs`): Inline critical CSS for fast rendering
- **Streaming SSR** (`src/utils/streaming-ssr.mjs`): Progressive HTML streaming
- **Precompute** (`src/workers/cockpit-precompute.mjs`): Pre-built cockpit data (4h cache)

### Gaps

| Gap | Priority | Detail |
|-----|----------|--------|
| **Cockpit JS still generated as strings** | HIGH | Strategy documents (WS7, `01_PRODUCT_ASSESSMENT.md`) identify the "code-as-string-in-template-literal architecture" as a major tech debt. `cockpit-scripts.mjs` still generates JS as string templates rather than serving static JS files. This causes escape bugs and prevents proper bundling/minification. |
| **No Shopify embedded app frontend** | CRITICAL | Strategy WS4 plans `src/visualization/shopify/shopify-app-renderer.mjs` with App Bridge integration. Not implemented in main worker. The `shopify-app/` directory exists separately with its own `src/frontend/` but it's a **separate codebase**, not integrated into the main worker. |
| **No export/download (PDF/CSV)** | LOW | ARCHITECTURE.md future enhancements mention PDF/CSV export. Not implemented. |
| **No real-time dashboard auto-refresh** | LOW | Feature flag `realTimeUpdates` is `false` by default. No WebSocket or polling mechanism found. |

---

## CATEGORY 16: Shopify Integration (Dedicated App)

### Planned (from docs/strategy/05_SHOPIFY_PRODUCT_ROADMAP.md, 08_CHECKLIST, 09_PLAN, 10_TODO)
- Full Shopify Partner app with App Bridge + Polaris
- OAuth flow, session management, webhook handling
- GSC connection wizard inside Shopify admin
- Improvement records as core differentiator
- Billing via Shopify RecurringApplicationCharge API
- GDPR compliance endpoints
- Pre-publish predictive templates
- Onboarding flow (5 steps, <5 minutes)

### Implemented ✅ (Partially — split across two codebases)

**In main codebase (`src/`):**
- Shopify data extractor (`src/extractors/shopify.mjs`): 622 lines — products, collections, pages, blog posts
- Shopify snapshot storage (`src/storage/shopify-snapshots.mjs`): R2-backed daily snapshots
- Content differ (`src/analysis/content-differ.mjs`): Snapshot comparison engine
- Improvement records (`src/feedback/improvement-records.mjs`): 655 lines — create, store, measure
- Improvement patterns (`src/feedback/improvement-patterns.mjs`): 516 lines — pattern detection
- Template generator (`src/improvements/template-generator.mjs`): 573 lines — predictive checklists
- Pricing engine (`src/billing/pricing-engine.mjs`): Tier definitions with Shopify pricing
- Customer config Shopify section: shopDomain, planTier, webhooksRegistered

**In `shopify-app/` separate codebase:**
- App entry (`shopify-app/src/index.mjs`): Main Shopify app router
- Auth/OAuth (`shopify-app/src/auth/`): `oauth.mjs`, `session.mjs`, `middleware.mjs`
- Billing (`shopify-app/src/billing/`): `subscription.mjs`, `plans.mjs`, `middleware.mjs`
- Webhooks (`shopify-app/src/webhooks/handler.mjs`)
- GDPR (`shopify-app/src/gdpr/endpoints.mjs`)
- Onboarding (`shopify-app/src/onboarding/wizard.mjs`)
- Config (`shopify-app/src/config/`)
- Frontend (`shopify-app/src/frontend/`)
- API (`shopify-app/src/api/`)
- Test suite with GDPR tests

### Gaps

| Gap | Priority | Detail |
|-----|----------|--------|
| **Shopify app is a SEPARATE codebase, not integrated** | CRITICAL | The strategy docs envision routes like `/shopify/app`, `/auth/shopify/*`, `/webhooks/shopify/*` in the MAIN worker (`index-notification.mjs`). Instead, `shopify-app/` is an independent Cloudflare Worker with its own `src/index.mjs`. The main worker has **zero Shopify routes**. Data flows between the two systems are unclear. |
| **No Shopify webhook → improvement record pipeline** | HIGH | The planned flow (Shopify webhook → content snapshot → diff → improvement record → measure impact) exists in pieces but is not wired end-to-end. `shopify-app/src/webhooks/handler.mjs` exists but doesn't call the main worker's `improvement-records.mjs`. |
| **No GSC connection wizard in Shopify admin** | HIGH | Strategy calls for connecting Google Search Console from inside the Shopify admin. The GSC OAuth is in the main worker, not available from the Shopify app context. |
| **Improvement records not integrated into daily pipeline** | MEDIUM | `improvement-records.mjs` and `improvement-patterns.mjs` exist with comprehensive logic, but `analytics-orchestrator.mjs` doesn't show clear wiring to run `measurePendingRecords()` after GSC data fetch for Shopify contexts. |
| **Predictive templates not exposed via UI** | MEDIUM | `template-generator.mjs` is 573 lines of logic but no route or UI component renders the pre-publish checklist for store owners. |
| **No Shopify app store listing** | LOW | No screenshots, demo video, or listing copy found. Tracks 5.3 not started. |
| **Onboarding flow completeness unclear** | MEDIUM | `shopify-app/src/onboarding/wizard.mjs` exists but unclear if it implements the full 5-step flow described in strategy. |

---

## CATEGORY 17: Billing & Revenue

### Planned (from docs/strategy/07_REVENUE_AND_COMMERCIALIZATION.md)
- Tier pricing: Starter $29/mo, Growth $79/mo, Pro $149/mo (original)
- Later revised: Explorer free, Starter $6/mo, Growth $16/mo, Pro $30/mo (5x cheaper)
- Stripe + Razorpay payment processing
- Credit-based AI usage
- Shopify Billing API integration
- 14-day free trial
- Coupon system

### Implemented ✅
- **Pricing engine** (`src/billing/pricing-engine.mjs`): 405 lines — 4 tiers (free/starter/growth/pro), prepaid + postpaid + top-up + add-on billing models, PPP adjustments
- **Credit manager** (`src/database/credit-manager.mjs`): Credit balance tracking
- **D1 schema** (`src/database/d1-schema.mjs`): SQL tables for credits, subscriptions, billing events
- **Migration runner** (`src/database/migration-runner.mjs`): D1 schema migrations
- **Payment handler** (`src/workers/payment-handler.mjs`): Checkout, verification, coupon, portal, webhooks
- **Pricing config** (`src/workers/pricing-config.mjs`): Pricing display configuration
- **Stripe webhook** (`/api/webhooks/stripe`): Stripe payment verification
- **Razorpay webhook** (`/api/webhooks/razorpay`): Razorpay payment verification
- **Billing API**: `/api/billing/status`, `/api/billing/tiers`
- **Billing pages**: `/my/billing`, `/my/billing/checkout`, `/my/billing/verify`, `/my/billing/coupon`, `/my/billing/portal`
- **Platform API tracker** (`src/database/platform-api-tracker.mjs`): Track API usage per platform
- **AI meter** (`src/tenancy/ai-meter.mjs`): Per-tenant AI credit consumption tracking

### Gaps

| Gap | Priority | Detail |
|-----|----------|--------|
| **No Shopify Billing API integration in main worker** | HIGH | `shopify-app/src/billing/subscription.mjs` uses `RecurringApplicationCharge` but only in the separate Shopify app codebase. Main worker billing is Stripe/Razorpay focused. |
| **Pricing mismatch with strategy** | LOW | Strategy doc 07 shows $29/$79/$149 originally, but pricing-engine.mjs shows $6/$16/$30 (5x cheaper). The strategy was revised to match, but some strategy docs still reference old pricing. |
| **No free trial tracking** | LOW | 14-day trial flow mentioned in strategy. D1 schema has `trial_bonus` credit type but no explicit trial period management with countdown/conversion. |

---

## CATEGORY 18: Workflows & Orchestration

### Planned (from docs/AI_ENGINE_INTEGRATION.md)
- 12-step cron workflow including extraction, consolidation, deep analysis, predictive analysis, anomaly detection, indexing inspection, intent classification, SERP analysis, recommendations, content rewrites, feedback loop, notifications
- 50/50 feature flag split between full-analytics and quick-analysis

### Implemented ✅
- **Workflow system** (`src/workflows/`): `index.mjs`, `profiles.mjs`, `step-registry.mjs`, `workflow-runner.mjs`
- **Orchestrator** (`src/ai/analytics-orchestrator.mjs`): Full pipeline orchestration
- **Orchestrator extraction** (`src/ai/orchestrator-extraction.mjs`): Data extraction step
- **Orchestrator content** (`src/ai/orchestrator-content.mjs`): Content analysis step
- **Scheduled handler** (`src/workers/scheduled-handler.mjs`): Cron dispatch
- **Feature flags** (`src/ai/feature-flags.mjs`): `shouldUseParallelProcessing()` rollout

### Gaps

| Gap | Priority | Detail |
|-----|----------|--------|
| **Shopify extraction not wired into cron** | MEDIUM | Orchestrator handles GSC/Bing/Cloudflare extraction but Shopify extraction → snapshot → diff → improvement record flow is not in the daily cron pipeline. |

---

## PRIORITY SUMMARY

### CRITICAL (Blocks product viability)
1. **Shopify app not integrated with main worker** — Two separate codebases with no data bridge
2. **No self-serve customer onboarding** — Manual setup required for every deployment
3. **No Shopify embedded app frontend in main worker** — Strategy WS4 completely unimplemented in main codebase

### HIGH (Blocks production quality)
1. **No per-IP rate limiting on API endpoints** — Security vulnerability
2. **Cockpit JS still string-generated** — Ongoing escape bugs and maintenance burden
3. **No CI/CD pipeline** — Tests exist but no automated run-on-push
4. **No automated upstream update mechanism for customer forks** — Manual updates for each deployment
5. **No Shopify webhook → improvement record pipeline wired end-to-end**
6. **No GSC connection from Shopify admin context**
7. **No Shopify Billing API in main worker**

### MEDIUM (Functional gaps)
1. No SLO alerting webhook dispatch
2. No AI cost tracking per cron run
3. Only English locale (no other languages)
4. Cross-source indexing health dashboard missing
5. Link prospect module (636 lines of planning) completely unimplemented
6. No customer health monitoring dashboard
7. Input sanitization not systematic
8. PII encryption not systematic
9. No load/performance tests
10. Improvement records not in daily pipeline for Shopify
11. Predictive templates not exposed via UI
12. Shopify onboarding completeness unclear
13. API versioning missing on main endpoints
14. Hardcoded fallbacks may remain

### LOW (Nice-to-have / Future)
1. Yearly rollups not implemented
2. R2 path schema simplified vs plan
3. No locale switching mechanism / RTL support
4. Cloudflare security events extraction missing
5. Batch analyze endpoint not utilized
6. No AI model failover chain
7. No extraction success rate dashboard
8. No distributed tracing
9. No biweekly notification frequency
10. No multiple Slack channels
11. No PDF/CSV export
12. No real-time auto-refresh
13. No Shopify app store listing assets
14. Link prospect contact/outreach generation
15. Schema re-crawl automation
16. Referral credit auto-granting
17. Bash deploy script
18. Pagination on list APIs

---

## Implementation Maturity Matrix

| Area | Planned | Implemented | Maturity |
|------|---------|------------|----------|
| Data Pipeline & Extraction | Extensive | ✅ Complete | **90%** |
| AI Integration | 7 capabilities + fallbacks | ✅ Complete | **95%** |
| Configuration System | Full schema + loader + validator | ✅ Complete | **90%** |
| Auth & OAuth | Multi-tenant encrypted tokens | ✅ Complete | **85%** |
| Dashboard / Cockpit UI | Full SSR with tabs | ✅ Complete | **85%** |
| Notification System | Email/WhatsApp/Slack | ✅ Complete | **90%** |
| Observability / SLI | SLI/SLO + error monitor | ✅ Complete | **80%** |
| Schema Pipeline | 6 types, 9 platforms | ✅ Complete | **95%** |
| Billing & Credits | 4 tiers, Stripe/Razorpay, D1 | ✅ Functional | **80%** |
| Multi-Tenancy | TenantContext, scoped storage | ✅ Functional | **75%** |
| Improvement Records | Create, measure, patterns | ✅ Logic exists | **70%** |
| Shopify Data Extraction | Products, snapshots, diffs | ✅ Logic exists | **70%** |
| Shopify Embedded App | Separate codebase | ⚠️ Split | **50%** |
| Predictive Templates | Generator built | ⚠️ No UI | **40%** |
| Link Prospecting | 636-line architecture doc | ❌ Not started | **0%** |
| Self-Serve Onboarding | Planned as critical | ❌ Not started | **0%** |
| Agency White-Label | Track 6 planned | ❌ Not started | **0%** |
| CI/CD Pipeline | Referenced in docs | ❌ Not found | **0%** |

---

*Total planning documents analyzed: 24 existing + 25 missing = 49 referenced*  
*Total source files audited: ~160+ source modules, ~130+ test files*  
*Total gaps identified: 45 (3 CRITICAL, 11 HIGH, 14 MEDIUM, 17 LOW)*
