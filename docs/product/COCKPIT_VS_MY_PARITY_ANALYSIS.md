# /cockpit vs /my — 360° Parity Analysis

> Canonical reference for the parity, divergence, and sunset-readiness of the legacy `/cockpit` admin surface versus the `/my` user-facing product surface.
>
> Scope: research-only snapshot. No runtime behavior changed by this document.
> Intent: inform the sunset of `/cockpit` without losing any maturity that must be preserved on `/my`, while protecting tenancy, auth, white-label, and config boundaries.

---

## 1. Executive Summary

- **Route Registration**: `/cockpit` is admin-only (platform-key or service binding), uses public snapshot data; `/my` is user OAuth-authenticated, user-scoped GSC data. Both use an identical rendering pipeline but divergent data sources.
- **Authentication**: `/cockpit` uses service binding or admin token; `/my` uses cookie-based session (per-user email-scoped). No auth code sharing; different session models entirely.
- **Tenant Isolation**: `/cockpit` operates on admin/platform tenant; `/my` derives per-user tenant via `tenant.withSiteId(userSiteId(email))`. Prototype method preservation is critical for both.
- **Data Acquisition**: `/cockpit` loads platform-aggregated data or `PUBLIC_COCKPIT_SNAPSHOT`; `/my` fetches user's verified GSC sites, acquires access token, consolidates data, caches 4 hours. Separate OAuth paths.
- **Cache Keys**: `/cockpit` has no user-scoped caching; `/my` uses `user:{email}:latest-consolidated` with `TTL_MS.FOUR_HOURS` and variant tracking (site URL + days).
- **Contract Building**: Both call identical `buildContracts(rawData, userContext)` but with different `role` (`admin` vs `user`), `pipeline` (`admin` vs `user-oauth`), and `isAuthenticated` values — this drives section visibility (premium features locked for free-tier users).
- **Rendering**: Both paths use `streamRenderCockpit()` / `renderCockpit()`; SSR/streaming logic is identical. Difference is in data, not rendering.
- **API Materialization**: `/cockpit` does not expose a JSON API; `/my` exposes `/api/my/cockpit-data` (cookie auth, 4h cache, same computation). Admin has separate `/api/admin/users/cockpit-cache` endpoints.
- **White-Label**: Both paths read `tenantInfo` and `branding` from contracts. `/cockpit` uses admin tenant branding; `/my` uses user tenant branding. Copy surfaces must escape user-influenced fields on `/my`.
- **Tests**: Unit test suite covers shared contract logic, rendering, and helpers. E2E coverage focuses on `/my` OAuth flow, login, billing, settings. `/cockpit` is tested mainly as admin dogfood; no OAuth-specific e2e for `/cockpit`.
- **Sunset Blockers**: `/my` lacks a standalone admin diagnostics view, admin user cache inspection UI, admin warm-cache triggering UI (endpoints exist at `/api/admin/users/*`), data-health strip observability surface, and debug overlay. These must be reachable from `/my` before `/cockpit` retires.

---

## 2. Entry Point Map

| Route | Handler | Module | Auth Model | Role | Pipeline |
|-------|---------|--------|-----------|------|----------|
| `GET /cockpit` | `handleCockpit()` | [src/workers/cockpit-routes.mjs](../src/workers/cockpit-routes.mjs) | Service binding or admin token | `admin` | `admin` |
| `GET /cockpit.css` | `handleCockpitCSS()` | [src/workers/cockpit-assets.mjs](../src/workers/cockpit-assets.mjs) | Public (cache-busted) | N/A | N/A |
| `GET /cockpit.js` | `handleCockpitJS()` | [src/workers/cockpit-assets.mjs](../src/workers/cockpit-assets.mjs) | Public (cache-busted) | N/A | N/A |
| `GET /` | `handleCockpit()` (conditional) | [src/workers/cockpit-routes.mjs](../src/workers/cockpit-routes.mjs) | Service binding or admin token | `admin` | `admin` |
| `GET /my` | `handleUserCockpit()` | [src/workers/user-cockpit.mjs](../src/workers/user-cockpit.mjs) | Cookie session (`__session`) | `user` | `user-oauth` |
| `GET /my/` | `handleUserCockpit()` | [src/workers/user-cockpit.mjs](../src/workers/user-cockpit.mjs) | Cookie session (`__session`) | `user` | `user-oauth` |
| `GET /api/my/cockpit-data` | `handleCockpitDataAPI()` | [src/workers/cockpit-data-api.mjs](../src/workers/cockpit-data-api.mjs) | Cookie session (`__session`) | `user` | `user-oauth` |
| `GET /api/admin/users/cockpit-cache` | `handleAdminUserCockpitCacheList()` | [src/workers/user-cockpit.mjs](../src/workers/user-cockpit.mjs) | Admin token | `admin` | `admin` |

Routes are registered in [src/workers/index-notification.mjs](../src/workers/index-notification.mjs).

---

## 3. Dimension-by-Dimension Comparison

### 3.1 Route Registration & Entry Points

**COCKPIT**
- Mounted in [src/workers/index-notification.mjs](../src/workers/index-notification.mjs).
- Routes: `/cockpit`, `/`, `/dashboard` (fallback).
- Dispatcher checks for admin token or service binding middleware (applied earlier).
- No query-parameter schema validation specific to the admin flow.

**MY**
- Mounted in [src/workers/index-notification.mjs](../src/workers/index-notification.mjs).
- Routes: `/my`, `/my/`.
- All subroutes (`/my/settings`, `/my/billing/*`, `/my/logout`) mounted separately.
- Dispatcher enforces a session-cookie check before handler execution in [src/workers/user-cockpit.mjs](../src/workers/user-cockpit.mjs).
- Query parameters validated via `CockpitQueryParamsSchema.parse()` in [src/workers/user-cockpit.mjs](../src/workers/user-cockpit.mjs).

**SHARED**
- Both live in the same Hono router.
- Both use identical static-asset routes (`/cockpit.css`, `/cockpit.js`).
- Same route-matching priority (no conflicts).

**DIVERGENCE**
- Auth middleware (service-binding vs session cookie).
- Query-parameter handling (admin has none; user validates `site`, `days`, `refresh`, `_just_oauth`).
- Subroute registration (only `/my/*` has settings, billing, logout).

**CLASSIFICATION:** DIVERGENT — both paths exist, but auth and routing differ fundamentally.

**BOUNDARY RISK:** HIGH — if `/cockpit` routes are copied to `/my` without removing admin-token checks, tenants could bypass OAuth entirely using service bindings. If session checks are removed from `/my`, user data could leak to unauthenticated visitors.

**PARITY GAP:** None — divergence is intentional and correct.

---

### 3.2 Authentication & Session Handling

**COCKPIT**
- Auth check: `isServiceBindingOrAdmin(request, env)` in [src/workers/middleware.mjs](../src/workers/middleware.mjs).
- No session object.
- No OAuth required.
- Accepts: Authorization header with admin token OR service-binding identifier.
- 401 response for non-admin requests.

**MY**
- Auth check: `getSessionUser(request, env)` inside handler in [src/workers/user-cockpit.mjs](../src/workers/user-cockpit.mjs).
- Session object: `{ email, connectedAt, ... }` from KV lookup keyed by cookie `__session`.
- OAuth required: user must have a valid access token before cockpit renders (otherwise auth-gate page).
- Accepts: Cookie `__session=<sessionId>`; resolved to email via KV `session:{sessionId}`.
- Session TTL: 30 days; remember-me cookie (`__remember`) available at 90 days.
- 302 redirect to auth-gate (not 401) for unauthenticated requests.

**SHARED**
- Both gate access at route middleware or handler entry.
- Both fall back gracefully on auth failure.

**DIVERGENCE**
- Transport: header token vs cookie session.
- State: none vs per-session KV record.
- Response on failure: 401 vs 302 auth-gate redirect.
- Session lifetime: no session vs 30-day cookie.

**CLASSIFICATION:** DIVERGENT.

**BOUNDARY RISK:** HIGH — `/cockpit` admin token could be leaked if service-binding name is guessable; `/my` cookie is vulnerable to XSS if CSP is weakened. Mixing auth models would break both.

**PARITY GAP:** `/my` lacks explicit audit logging of failed OAuth attempts; `/cockpit` has no comparable event.

---

### 3.3 Tenant Resolution

**COCKPIT**
- Tenant resolved via middleware using `resolveTenantContext(request, env, { skipConfig: false })` in [src/workers/index-notification.mjs](../src/workers/index-notification.mjs).
- Platform/admin tenant context returned.
- Tenant used to read branding, OAuth config, and load latest analytics data.
- No user-scoping of tenant KV keys.

**MY**
- Tenant resolved via middleware (same function), then **re-scoped** inside the handler.
- In [src/workers/user-cockpit.mjs](../src/workers/user-cockpit.mjs): `userTenant = tenant.withSiteId(userSiteId(sessionUser.email))`.
- User-scoped tenant: `userSiteId(email)` derives a per-user site ID (typically `user:{email}:oauth`).
- Critical: `withSiteId()` preserves the prototype chain; spreading (`{ ...tenant }`) strips the prototype and causes a `Cannot read private member #brandCache` crash.
- All KV reads after re-scoping use user-scoped prefixes.

**SHARED**
- Both use `resolveTenantContext()` for initial resolution.
- Both access tenant methods: `getOAuthConfig()`, `getBrand()`, `getAppUrl()`.

**DIVERGENCE**
- `/cockpit` never re-scopes tenant.
- `/my` **must** re-scope to avoid user-data leaks.
- Re-scoping uses `withSiteId()` (preserves prototype), not the spread operator.

**CLASSIFICATION:** DIVERGENT.

**BOUNDARY RISK:** HIGH — omitting `withSiteId()` on `/my` would cause all users to share the same KV keys, enabling cross-user data access (CRITICAL BREACH). Spreading the tenant object causes a crash.

**PARITY GAP:** `/cockpit` has no equivalent multi-tenant scoping (not needed); `/my` would break if copied without tenant re-scoping.

---

### 3.4 Data Acquisition

**COCKPIT**
- Source: `loadLatestAnalyticsData(env, tenant)` in [src/workers/api-routes.mjs](../src/workers/api-routes.mjs) OR `PUBLIC_COCKPIT_SNAPSHOT` if `usePublicSnapshot=true` in [src/workers/cockpit-routes.mjs](../src/workers/cockpit-routes.mjs).
- Data shape: platform-aggregated analytics (one global dataset or demo snapshot).
- GSC fetch: not performed (data pre-cached by cron).
- User token: not required.
- Cache: no user-scoped caching.
- Freshness: depends on cron schedule (typically 4h stale).

**MY**
- Source: user's OAuth-verified GSC sites → fetch via Google API → consolidate → cache.
- Pipeline stages in [src/workers/user-cockpit.mjs](../src/workers/user-cockpit.mjs):
  1. Get OAuth access token.
  2. List verified GSC sites.
  3. Fetch search analytics + indexing for the selected site.
  4. Consolidate multi-source data.
  5. Cache at `user:{email}:latest-consolidated` with TTL 4 hours.
- Cache check: `buildConsolidatedCacheKey(userKvPrefix)` includes variant tracking (site URL + days).
- Freshness: user can force-refresh with `?refresh=1` (rate-limited to 5/hour per user).

**SHARED**
- Both use the same consolidation format.
- Both respect a 4-hour cache TTL.
- Both load trends, opportunities, AI results, recommendations.

**DIVERGENCE**
- `/cockpit` reads global/platform data; `/my` fetches per-user GSC.
- `/cockpit` has no OAuth; `/my` requires a valid access token.
- `/cockpit` has no user-scoped cache keys; `/my` uses `user:{email}:*`.
- `/cockpit` serves stale data from cron; `/my` can force-refresh.
- `/my` requires site selection; `/cockpit` uses a single platform site.

**CLASSIFICATION:** DIVERGENT.

**BOUNDARY RISK:** MEDIUM — if `/my` were copied to skip OAuth and use global platform data, users would see each other's sites. If `/cockpit` were changed to use per-user tokens, it would become `/my` (redundant).

**PARITY GAP:** `/cockpit` should not attempt to acquire user GSC tokens; `/my` cannot use platform-aggregated data (different entitlements per user).

---

### 3.5 Contract Building (Role & Permission Derivation)

**COCKPIT** — called in [src/workers/cockpit-routes.mjs](../src/workers/cockpit-routes.mjs):

```javascript
const { analyticsData, appState } = buildContracts(rawData, {
  role: 'admin',
  isAuthenticated: false,
  siteId: tenant?.siteId || null,
  pipeline: 'admin',
});
```

- Role `admin` → all sections render; no premium gating.
- Pipeline `admin` → uses admin-only insights.
- `isAuthenticated: false` (no session required).
- Effect: unlocks admin-only sections (`adminDiagnostics`, `adminTenantOverview`); skips plan-gating.

**MY** — called in [src/workers/user-cockpit.mjs](../src/workers/user-cockpit.mjs):

```javascript
const { analyticsData: contractData, appState } = buildContracts(analyticsData, {
  role: 'user',
  isAuthenticated: true,
  email: sessionUser.email,
  siteId: userSiteId(sessionUser.email),
  subscriptionTier: userTier || 'free',
  pipeline: 'user-oauth',
});
```

- Role `user` → admin-only sections hidden; premium sections locked for free tier.
- Pipeline `user-oauth` → user-facing insights (not admin diagnostics).
- `isAuthenticated: true`.
- `subscriptionTier`: `free | pro | enterprise` → plan-gated premium features.

**SHARED**
- Both call `buildContracts()` from [src/contracts/factory.mjs](../src/contracts/factory.mjs).
- Same derivation logic for section visibility, enrichment status, and data sources.

**DIVERGENCE**
- `role` value (`admin` vs `user`).
- `subscriptionTier` only on `/my`.
- `pipeline` value (internal signal for analytics/metrics).

**CLASSIFICATION:** DIVERGENT — role and tier configuration differ; function logic is shared.

**BOUNDARY RISK:** MEDIUM — if `/my` contracts are called with `role: 'admin'`, admin diagnostics would render to regular users. If `/cockpit` receives `subscriptionTier: 'free'`, premium features lock unnecessarily.

**PARITY GAP:** None — divergence is correct.

---

### 3.6 Computation (`computeCockpitData`)

**COCKPIT** — called optionally in [src/workers/cockpit-routes.mjs](../src/workers/cockpit-routes.mjs); receives contract-shaped `analyticsData`.

**MY** — called conditionally in [src/workers/user-cockpit.mjs](../src/workers/user-cockpit.mjs); same function, same inputs; `appState` attached to computed data before streaming.

**SHARED**
- Both use `computeCockpitData()` from [src/visualization/cockpit/cockpit-renderer.mjs](../src/visualization/cockpit/cockpit-renderer.mjs).
- Same computation logic (health scorer, KPI extractor, diagnostics engine).

**DIVERGENCE:** None.

**CLASSIFICATION:** SHARED.

**BOUNDARY RISK:** LOW — computation is stateless and deterministic.

**PARITY GAP:** None.

> Operational note: `/api/my/cockpit-data` was previously returning only a reduced envelope; the materializer now passes the full computed surface and a safe fallback for Pulse KPIs. See [src/workers/cockpit-materialization.mjs](../src/workers/cockpit-materialization.mjs).

---

### 3.7 Server-Side Rendering (SSR) & HTML Assembly

**COCKPIT** — called in [src/workers/cockpit-routes.mjs](../src/workers/cockpit-routes.mjs):

```javascript
return streamRenderCockpit(analyticsData, precomputed, {
  headers: {
    'Cache-Control': `public, max-age=${TTL.CACHE_MICRO}`,
  },
});
```

- Streaming HTML (chunked TransformStream).
- `Cache-Control: public, max-age=60` (CDN-cacheable).
- No user-scoped content.

**MY** — called in [src/workers/user-cockpit.mjs](../src/workers/user-cockpit.mjs):

```javascript
return streamRenderCockpit(contractData, precomputed, {
  headers: {
    'Cache-Control': `private, max-age=${TTL.CACHE_HOUR}`,
    ...authSecurityHeaders,
  },
});
```

- Streaming HTML (chunked TransformStream).
- `Cache-Control: private, max-age=3600` (NOT CDN-cacheable).
- Auth security headers (CSP, HSTS, X-Frame-Options, …).
- User-scoped content (must not cache publicly).

**SHARED**
- Both use `streamRenderCockpit()` from [src/visualization/cockpit/cockpit-renderer.mjs](../src/visualization/cockpit/cockpit-renderer.mjs).
- Both build HTML from [src/visualization/cockpit/cockpit-html-refactored.mjs](../src/visualization/cockpit/cockpit-html-refactored.mjs).
- Both stream via TransformStream for progressive rendering.

**DIVERGENCE**
- Cache-Control header (public vs private, TTL).
- Security headers (present on `/my` only).
- Content (admin sections on `/cockpit`, hidden on `/my`).

**CLASSIFICATION:** SHARED with DIVERGENT cache/security headers.

**BOUNDARY RISK:** HIGH — if `/my` uses `Cache-Control: public`, user data leaks to CDN or shared caches. If security headers are missing, XSS/clickjacking risk.

**PARITY GAP:** None — divergence is correct and critical.

---

### 3.8 Materialization & API Envelope

**COCKPIT**
- No JSON API endpoint.
- No `/api/cockpit/data` equivalent.
- Admin has no JSON materialization pathway; must use HTML render for data access.

**MY**
- JSON API: `GET /api/my/cockpit-data` in [src/workers/cockpit-data-api.mjs](../src/workers/cockpit-data-api.mjs).
- Handler performs the same auth, data acquisition, contract building, and computation as the `/my` HTML render.
- Response format: `buildUserCockpitApiPayload(input)` in [src/workers/cockpit-materialization.mjs](../src/workers/cockpit-materialization.mjs).
- Payload shape: `{ consolidatedData, aiResult, trends, recommendationBatches, tenantInfo, appState, meta, kpis, kpiTrend, periodKPIs, siteStats, diagnosis, ... }`.
- Cache: same 4-hour KV cache as the HTML path.
- Rate limiting: force-refresh (`?refresh=1`) limited to 5/hour per user.

**SHARED**
- Both use `buildContracts()` for contract derivation.
- Both share the cache layer.
- Both materialize identical data shapes (post-fix).

**DIVERGENCE**
- `/cockpit` has no JSON API; `/my` has a JSON API.
- Response format (HTML vs JSON).
- Admin diagnostics not available via API (no `/api/cockpit/diagnostics`).

**CLASSIFICATION:** MY_ONLY — JSON API only on the user path.

**BOUNDARY RISK:** MEDIUM — if an admin JSON API is added to `/cockpit` without proper auth, it leaks tenant data to the public. If `/my` JSON API loses its auth check, user data is exposed to unauthenticated callers.

**PARITY GAP:** Admin lacks an equivalent JSON API for diagnostics/monitoring (workaround: `/api/admin/users/cockpit-cache` lists keys; separate endpoints for read/warm). Recommend adding `/api/admin/diagnostics/latest` for admin JSON access before deprecating `/cockpit`.

---

### 3.9 Client Bootstrap (`window.__cockpitData`)

**COCKPIT**
- Embedded in HTML via [src/visualization/cockpit/cockpit-html-refactored.mjs](../src/visualization/cockpit/cockpit-html-refactored.mjs).
- `window.__cockpitData` contains: `{ consolidatedData, opportunities, trends, clusters, aiResult, recommendations, impactData, meta, ... }`.
- Consumed by [src/visualization/cockpit/cockpit-scripts.mjs](../src/visualization/cockpit/cockpit-scripts.mjs) and modular scripts under [src/visualization/cockpit/modules/](../src/visualization/cockpit/modules/).
- No hydration check; assumes data is present.

**MY**
- Embedded in HTML via the same module.
- Same `window.__cockpitData` structure.
- Same client module set.
- Hydration: client polls `/api/my/cockpit-data` on load if data is stale or the user requests a refresh.

**SHARED**
- Both embed data in HTML.
- Both use an identical client-side module set.
- Same `window.__cockpitData` contract.

**DIVERGENCE**
- Data freshness (admin has fixed data; user can refresh).
- Client hydration on load (user may poll `/api/my/cockpit-data` after page render).

**CLASSIFICATION:** SHARED with DIVERGENT refresh behavior.

**BOUNDARY RISK:** LOW — both embed public-safe data; no user-specific PII exposed if `window.__cockpitData` is properly escaped.

**PARITY GAP:** None.

---

### 3.10 Refresh & Loading Flow

**COCKPIT**
- No refresh mechanism.
- User sees cached data (admin must restart worker or clear KV to reload).
- [src/workers/loading-page.mjs](../src/workers/loading-page.mjs) not used.

**MY**
- `?refresh=1` forces a fresh GSC fetch (rate-limited: 5/hour per user).
- Loading page from [src/workers/loading-page.mjs](../src/workers/loading-page.mjs) serves interim HTML + polling loop.
- Polling: client calls `/api/my/cockpit-data?refresh=1` repeatedly until cache age < 60s or polling timeout.
- Timeout: 90 seconds; falls back to stale data if extraction incomplete.

**SHARED**
- Both support deferred rendering (SSR + client async load).
- Both use the same cache-check logic.

**DIVERGENCE**
- `/cockpit` has no refresh or polling; `/my` has both.
- `/cockpit` has no loading page; `/my` shows a loading state during first visit.

**CLASSIFICATION:** MY_ONLY — refresh and polling flow.

**BOUNDARY RISK:** MEDIUM — if `/cockpit` refresh is added without auth, a user could DoS platform data extraction. If the polling timeout is too short, users see stale data instead of loading; too long, UX hangs.

**PARITY GAP:** `/cockpit` should not implement refresh (admin only); `/my` refresh already implemented correctly.

---

### 3.11 First-Run & Empty State Handling

**COCKPIT**
- No first-visit logic.
- Empty-state cards render if data is missing, but no special first-run flow.
- No onboarding copy or setup banner.

**MY**
- First-visit detection in [src/contracts/factory.mjs](../src/contracts/factory.mjs): `isFirstVisit = !(hasCompletedTasks || hasRankedTasks)`.
- First-visit behavior:
  - Premium-locked sections show empty-state (not locked) with "Finish setup" CTA instead of a paywall.
  - Render banner: `buildFirstRunBanner()` in [src/workers/cockpit-ui-components.mjs](../src/workers/cockpit-ui-components.mjs) embeds onboarding copy.
  - Section gate: `sectionGate()` uses `first-visit-paywall-hidden` reason to defer premium paywall past setup.
- Empty-state cards: [src/visualization/cockpit/components/section-state-card.mjs](../src/visualization/cockpit/components/section-state-card.mjs) renders reason-driven CTAs.
- Locked state cards: tier label + upgrade link to `/my/billing`.

**SHARED**
- Both have section-gating logic (see utils in [src/visualization/cockpit/utils/](../src/visualization/cockpit/utils/)).
- Both render empty/locked cards when data is unavailable.

**DIVERGENCE**
- `/cockpit` skips first-visit logic; `/my` implements it.
- `/cockpit` has no onboarding; `/my` shows banners + setup CTA.
- `/cockpit` shows locked state immediately; `/my` defers locked until post-first-visit.

**CLASSIFICATION:** MY_ONLY — first-visit and onboarding flow.

**BOUNDARY RISK:** MEDIUM — if `/cockpit` first-visit logic is copied to `/my` incorrectly, the first-visit flag might never clear (stranding users in setup mode). If onboarding CTAs point to `/cockpit` instead of `/my`, users get lost.

**PARITY GAP:** `/cockpit` does not need a first-run flow (admin data assumed complete); `/my` correctly implements it.

---

### 3.12 White-Label & Branding

**COCKPIT**
- Branding source: `tenant.getBrand()` in [src/workers/cockpit-routes.mjs](../src/workers/cockpit-routes.mjs).
- Branding surfaces:
  - OG title/description: `analyticsData.meta.productName` stamped in streaming renderer header.
  - CSS variables: injected via [src/visualization/cockpit/cockpit-styles.mjs](../src/visualization/cockpit/cockpit-styles.mjs) (defaults to platform brand).
  - Copy: many hardcoded English strings (audit finds 30+).
- Escape: limited (admin data only).

**MY**
- Branding source: `userTenant.getBrand()` in [src/workers/user-cockpit.mjs](../src/workers/user-cockpit.mjs).
- Same surfaces as `/cockpit`.
- Copy: user-provided data (domain, email) must be escaped via `esc()` ([src/visualization/cockpit/components/section-state-card.mjs](../src/visualization/cockpit/components/section-state-card.mjs)).
- XSS defense: `esc()` escapes HTML entities; comment terminator sequences (`--`) stripped from hidden markers.

**SHARED**
- Both read branding from tenant.
- Both inject into HTML via OG tags, CSS variables, meta tags.
- Both use `resolveBrand()` from [src/config/brand.mjs](../src/config/brand.mjs) for defaults.

**DIVERGENCE**
- Admin data trusted (no escaping); user data untrusted (must escape).
- `/cockpit` brand scope: platform; `/my` brand scope: per-user tenant (for white-label multi-tenant deployments).

**CLASSIFICATION:** SHARED with DIVERGENT trust levels.

**BOUNDARY RISK:** HIGH — if `/my` escaping is removed, XSS via domain name, email, or other user-provided fields. If `/cockpit` brand is applied globally without per-tenant override, white-label deployments render wrong branding.

**PARITY GAP:** Copy audit found 30+ hardcoded strings; wrap for i18n before white-label launch.

---

### 3.13 Config Boundaries & Feature Flags

**COCKPIT**
- No `/cockpit`-specific feature flags (inherits platform flags).
- Tier gating: admin bypasses (no plan restriction).
- Visibility modes: admin sees all; user modes (Essential/Survival/Sustenance/Growth) not applicable.

**MY**
- No user-specific feature flags (inherits platform flags like `/cockpit`).
- Tier gating: free/pro/enterprise → controls section visibility in [src/contracts/factory.mjs](../src/contracts/factory.mjs).
- Visibility modes: user selects mode; `operatingMode*` fields from config or user settings affect KPI computation and recommendation-confidence thresholds.
- Config read: `tenant.getConfig()` (same tenant method both paths use).

**SHARED**
- Both read from `env.TENANT_CONFIG` or `env.CONFIG_OVERRIDES`.
- Both inherit platform feature flags.
- Same config schema validation.

**DIVERGENCE**
- `/cockpit` has no plan-gating; `/my` has tier-locked sections.
- `/cockpit` has no operating mode; `/my` includes mode selector and confidence thresholds.
- `/my` reads user settings for mode/threshold overrides.

**CLASSIFICATION:** DIVERGENT — feature set and tier-gating differ.

**BOUNDARY RISK:** MEDIUM — if `/my` tier-gating is removed, free users see premium content (revenue leak). If operating-mode config is missing, `/my` defaults to Essential (conservative).

**PARITY GAP:** `/cockpit` has no tier-gating (correct for admin); `/my` must enforce tier-gating before rendering premium sections.

---

### 3.14 Error Handling & Resilience

**COCKPIT**
- Auth failure: 401 (middleware rejects before handler).
- Data load failure: fallback to `handleLegacyDashboard()` in [src/workers/cockpit-routes.mjs](../src/workers/cockpit-routes.mjs).
- OAuth not required, so no OAuth-specific errors.
- Compute error: graceful degrade (return partial/empty precomputed).

**MY**
- Auth failure: 302 to auth-gate page in [src/workers/user-cockpit.mjs](../src/workers/user-cockpit.mjs).
- OAuth token failure: retry via legacy repair path; if still fails, 403 Forbidden (GSC not connected).
- GSC site failure: fallback to first available site; if none verified, 404 "No verified GSC sites".
- Consolidation failure: trigger on-the-fly re-extraction or serve loading page.
- Rate limit: `checkRateLimit()` enforces 5 force-refresh/hour per user; returns 429 if exceeded.
- Compute error: same graceful degrade as `/cockpit`.

**SHARED**
- Both catch render errors and fall back gracefully.
- Both log errors via `logger`.

**DIVERGENCE**
- Auth-error response (401 vs 302).
- OAuth-specific error paths (none on `/cockpit`).
- Rate limiting (only on `/my` refresh).
- Fallback behavior (dashboard vs loading page).

**CLASSIFICATION:** DIVERGENT.

**BOUNDARY RISK:** HIGH — if `/my` auth errors return 401 instead of an auth-gate redirect, UX breaks (users see JSON instead of login page). If rate limiting is removed, force-refresh abuse exhausts GSC API quota.

**PARITY GAP:** `/cockpit` should not implement OAuth error handling (no OAuth). `/my` error handling is correct.

---

### 3.15 Observability & Telemetry

**COCKPIT**
- Logging via [src/platform/logger.mjs](../src/platform/logger.mjs) with `service='CORE'`, `component='cockpit-routes'`.
- No telemetry (stateless, no user tracking).
- No admin diagnostics view.
- Cron status: global status visible in admin dashboard (no per-render diagnostics).

**MY**
- Logging via the same logger with `component='user-cockpit'`.
- `createRenderTelemetry()` collector ([src/workers/user-cockpit.mjs](../src/workers/user-cockpit.mjs)) attached to render snapshot; `seedPipelineIssues()` populates with extractor/detector status.
- `persistRenderDiagnostics()` writes a 10-entry ring buffer to KV at `render-diagnostics:{email}` with 7-day TTL.
- Admin access: `/api/admin/users/cockpit-cache`, `/api/admin/users/{email}/consolidated`, `/api/admin/users/{email}/warm`.
- Data-health strip: `sectionGate()` records section reason (e.g., `gsc-not-connected`, `enrichment-idle`, `plan-locked`) in telemetry.

**SHARED**
- Both use the same logger infrastructure.
- Both emit render telemetry (if collector attached).

**DIVERGENCE**
- `/cockpit` has no per-render diagnostics; `/my` stores a ring buffer.
- `/cockpit` has no admin observability endpoints; `/my` has `/api/admin/users/*`.
- `/cockpit` has no data-health tracking; `/my` tracks section reasons.

**CLASSIFICATION:** MY_ONLY — per-render diagnostics and observability endpoints.

**BOUNDARY RISK:** MEDIUM — if `/cockpit` diagnostics endpoints are added without admin auth, they leak platform data. If `/my` diagnostics KV keys collide with other user data, cross-user leak.

**PARITY GAP:** `/cockpit` lacks equivalent admin observability; add `/api/admin/diagnostics/latest` before sunset.

---

### 3.16 Security

**COCKPIT**
- Auth: service binding or admin token (single gate).
- Session: none.
- CSRF: N/A.
- XSS: data is platform-safe (no user input).
- Rate limiting: N/A on `/cockpit`.
- Headers: standard security headers (CSP, HSTS, X-Frame-Options) applied globally.
- Demo data: `PUBLIC_COCKPIT_SNAPSHOT` is intentional (safe demo data).

**MY**
- Auth: cookie session + email scoping (per-user gate).
- Session: 30-day TTL; cookie HttpOnly + Secure + SameSite=Lax.
- CSRF: state parameter in OAuth flow (10-minute TTL).
- XSS: user data escaped via `esc()`; comment terminators stripped.
- Rate limiting: force-refresh limited to 5/hour per user; API mutations rate-limited via Durable Objects.
- Headers: same security-header set + `Cache-Control: private` to prevent CDN caching.
- PII: email stored in session KV; OAuth tokens stored in user-scoped keys.

**SHARED**
- Both use the same security-header set.
- Both gate access before rendering.
- Both log auth events.

**DIVERGENCE**
- Auth model (token vs session).
- Rate limiting (none vs enforced).
- CSRF protection (N/A vs OAuth state).
- Data trust level (platform-safe vs user-provided).

**CLASSIFICATION:** DIVERGENT.

**BOUNDARY RISK:** CRITICAL — if session auth is removed from `/my`, user data is exposed to unauthenticated requests. If rate limiting is removed, API abuse. If XSS escaping is removed, code injection via domain/email. If `Cache-Control: public` is set on `/my`, user data is cached in CDN.

**PARITY GAP:** None — security divergence is correct.

---

### 3.17 Testing Coverage

**COCKPIT**
- Unit tests: `/cockpit` rendering covered in Playwright e2e (`cockpit-visual-360.spec.mjs`).
- E2E: [tests/e2e/cockpit-full.spec.mjs](../tests/e2e/cockpit-full.spec.mjs), [tests/e2e/cockpit-visual-360.spec.mjs](../tests/e2e/cockpit-visual-360.spec.mjs) test admin cockpit visuals, tab switching, data rendering.
- Gaps: no OAuth tests (N/A); no admin-token auth tests.

**MY**
- Unit tests: [tests/unit/user-cockpit.test.mjs](../tests/unit/user-cockpit.test.mjs) — session logic, tenant derivation, data acquisition, contract building.
- API tests: [tests/unit/cockpit-data-api.test.mjs](../tests/unit/cockpit-data-api.test.mjs) — response shape, auth, cache, rate limiting.
- E2E: [tests/e2e/login.spec.mjs](../tests/e2e/login.spec.mjs), [tests/e2e/oauth.spec.mjs](../tests/e2e/oauth.spec.mjs).
- Integration: white-label tests under [tests/integration/](../tests/integration/).
- Coverage: session management, OAuth token flow, first-visit flow, premium tier gating, refresh flow.
- Gaps: user refresh timeout behavior not fully tested; rate limiting not explicitly tested.

**SHARED**
- Both rely on renderer tests ([src/visualization/cockpit/cockpit-renderer.mjs](../src/visualization/cockpit/cockpit-renderer.mjs)).
- Both rely on contract tests ([src/contracts/factory.mjs](../src/contracts/factory.mjs)).
- Both rely on shared component tests.

**DIVERGENCE**
- `/cockpit` lacks OAuth tests (not applicable).
- `/my` has OAuth and session-specific tests.
- `/my` has first-visit and tier-gating tests.
- `/cockpit` has no refresh/polling tests.

**CLASSIFICATION:** DIVERGENT — test focus differs by path.

**BOUNDARY RISK:** MEDIUM — gaps in rate-limiting tests, session-expiry edge cases, and OAuth-token-refresh logic increase regression risk for `/my`.

**PARITY GAP:** Add unit tests for session expiry + silent refresh, OAuth-token repair path, force-refresh rate-limit enforcement, tier-gate transitions (free → pro).

---

## 4. Capability Matrix

| Capability | /cockpit | /my | Classification | Boundary Risk | Parity Gap | Suggested Fix Scope |
|---|---|---|---|---|---|---|
| Route entry point | `GET /cockpit` | `GET /my` | DIVERGENT | HIGH | None | N/A |
| Authentication | Service binding / admin token | Cookie session (email-scoped) | DIVERGENT | CRITICAL | None | N/A |
| Tenant resolution | Platform admin tenant | Per-user tenant (`withSiteId`) | DIVERGENT | HIGH | None | N/A |
| Data acquisition | Platform-aggregated / snapshot | Per-user GSC fetch + consolidate | DIVERGENT | HIGH | None | N/A |
| OAuth token management | Not required | Per-user token | MY_ONLY | MEDIUM | N/A | N/A |
| Cache keys | None | `user:{email}:latest-consolidated` | MY_ONLY | MEDIUM | Admin lacks cache visibility UI | Surface existing `/api/admin/users/cockpit-cache` |
| Cache TTL | ~4h via cron | 4h user-scoped KV | SHARED | LOW | None | N/A |
| Session management | None | 30-day HttpOnly cookie + KV | MY_ONLY | HIGH | None | N/A |
| Contract role | `admin` | `user` | DIVERGENT | MEDIUM | None | N/A |
| Tier gating | None | free/pro/enterprise | DIVERGENT | HIGH | None | N/A |
| First-visit detection | None | `isFirstVisit` + banner | MY_ONLY | MEDIUM | None | N/A |
| Empty-state cards | Basic | Reason-driven CTAs | SHARED++ | LOW | None | N/A |
| Locked-state cards | None | Yes with upgrade link | MY_ONLY | LOW | None | N/A |
| Computation | Yes | Yes | SHARED | LOW | None | N/A |
| SSR | `streamRenderCockpit()` | `streamRenderCockpit()` | SHARED | LOW | None | N/A |
| Cache-Control header | public/60s | private/3600s | DIVERGENT | CRITICAL | None | N/A |
| JSON API | None | `/api/my/cockpit-data` | MY_ONLY | HIGH | Admin lacks JSON API | Add `/api/admin/diagnostics/latest` |
| Refresh mechanism | None | `?refresh=1` (rate-limited) | MY_ONLY | MEDIUM | None | N/A |
| Polling on load | None | Yes (90s timeout) | MY_ONLY | MEDIUM | None | N/A |
| Rate limiting | None | 5 force-refresh/hour | MY_ONLY | HIGH | None | N/A |
| Client bootstrap | Yes | Yes | SHARED | LOW | None | N/A |
| Client modules | Shared | Shared | SHARED | LOW | None | N/A |
| White-label branding | `tenant.getBrand()` | `userTenant.getBrand()` | SHARED | MEDIUM | 30+ hardcoded strings | Wrap in `t()` |
| XSS escaping | Platform data (trusted) | User data escaped | DIVERGENT | HIGH | None | N/A |
| Admin diagnostics view | None | None | COCKPIT_ONLY | HIGH | Neither has a UI | Add JSON endpoint first; UI later |
| Admin cache inspection | None | `/api/admin/users/cockpit-cache` | MY_ONLY | MEDIUM | UI missing | Runbook + optional UI |
| Admin cache warm | None | `/api/admin/users/{email}/warm` | MY_ONLY | MEDIUM | UI missing | Runbook |
| Data-health telemetry | None | Per-render ring buffer | MY_ONLY | MEDIUM | Admin can't read it | `/api/admin/diagnostics/latest` |
| CSRF protection | N/A | OAuth state (10m TTL) | MY_ONLY | MEDIUM | None | N/A |
| Session cookie policy | N/A | HttpOnly + Secure + SameSite=Lax | MY_ONLY | HIGH | None | N/A |
| PII handling | None | Email in session KV; tokens encrypted | MY_ONLY | HIGH | None | N/A |
| Error fallback (auth) | 401 | 302 to auth-gate | DIVERGENT | MEDIUM | None | N/A |
| Error fallback (data) | `handleLegacyDashboard()` | `serveLoadingPage()` | DIVERGENT | LOW | None | N/A |
| Observability (logging) | `logger` | `logger` | SHARED | LOW | None | N/A |
| E2E coverage | Admin visual + tabs | OAuth + login + billing | SHARED+MY focus | MEDIUM | Admin-on-`/my` not covered | Add admin-on-`/my` e2e |

---

## 5. Sunset Readiness Checklist for /cockpit

| # | Item | Why | Where | Effort | Risk |
|---|------|-----|-------|--------|------|
| 1 | Admin JSON API (`/api/admin/diagnostics/latest`) | Admins need JSON access to cockpit data for monitoring/reporting (only HTML `/cockpit` today). | New: `src/workers/admin-diagnostics-api.mjs` | M | MED |
| 2 | Document existing admin cache endpoints | Operators must know `/api/admin/users/cockpit-cache` and friends exist for migration. | [src/workers/user-cockpit.mjs](../src/workers/user-cockpit.mjs) + new `docs/COCKPIT_SUNSET_RUNBOOK.md` | S | LOW |
| 3 | Document cache warm endpoint | Replace admin KV-clear/warm workflow. | Existing `handleAdminUserCockpitWarm()` + runbook | S | LOW |
| 4 | Admin diagnostics render UI (optional) | Render `render-diagnostics:{email}` ring buffer for admins. | New: admin diagnostics UI or extend `/my/settings` | L | MED |
| 5 | Rate-limit admin force-refresh (optional) | Protect GSC quota. | [src/workers/cockpit-data-api.mjs](../src/workers/cockpit-data-api.mjs) | S | LOW |
| 6 | Migrate `/cockpit` demo data expectations to `/my` | Clarify admin-demo vs user-demo fallback story. | Public snapshot routing audit | M | MED |
| 7 | Optional 301 `/cockpit` → `/my?admin=1` | Preserve bookmarks/links for service-binding callers. | [src/workers/index-notification.mjs](../src/workers/index-notification.mjs) | S | MED |
| 8 | Sunset timeline + operator runbook | Smooth migration; no surprises. | `docs/COCKPIT_DEPRECATION_NOTICE.md` | S | LOW |
| 9 | E2E coverage for admin surfaces on `/my` | Admin-on-`/my` must be proven before `/cockpit` retires. | `tests/e2e/admin-on-my.spec.mjs` | M | HIGH |
| 10 | Audit external `/api/cockpit/*` consumers | Safely retire legacy surface. | Grep + optional deprecation header | S | MED |

---

## 6. Cross-cutting Risks

### 6.1 Tenancy Leaks
- `/my` must always re-scope tenant with `tenant.withSiteId(userSiteId(email))`; never spread.
- All KV writes on `/my` must carry `user:` prefix.
- Mitigation: add a unit test proving cross-user reads return 404 / miss.

### 6.2 Auth Bypasses & Demo-Mode Hazards
- `/cockpit` with `PUBLIC_COCKPIT_SNAPSHOT` intentionally serves demo data.
- Mitigation: unit test proving `usePublicSnapshot=true` always returns snapshot, never live data; audit admin token check in middleware.

### 6.3 White-Label / Copy Leakage
- 30+ hardcoded English strings remain.
- Mitigation: wrap all user-facing copy in `t(keyPath, defaults, locale)` and extend [src/i18n/locales/en.mjs](../src/i18n/locales/en.mjs).

### 6.4 Config / Feature-Flag Divergence
- `subscriptionTier` gating is `/my`-only; `operatingMode*` is `/my`-only.
- Mitigation: document intentional divergence; unit-test section derivation across role values.

### 6.5 Data-Shape Drift (SSR Embed vs API Refresh)
- `/api/my/cockpit-data` response schema must match the `window.__cockpitData` SSR embed.
- Mitigation: single materializer used by both paths; schema-equality test between API response and SSR embed.

### 6.6 Rate-Limit Tier Mapping
- `/api/my/cockpit-data` enforces per-user rate limits regardless of caller identity.
- If admin needs unlimited refresh, use `/api/admin/users/{email}/warm`.

### 6.7 CSP & XSS Injection
- Maintain strict CSP; keep `esc()` on all user inputs; sanitize AI-generated recommendation copy if rendered as HTML.

---

## 7. Recommended Next Actions

### Short-Term (S)
1. Document existing admin endpoints in a runbook (`docs/COCKPIT_SUNSET_RUNBOOK.md`).
2. Add a unit test for session scoping (two users, same data, no cross-read).
3. Audit i18n keys and produce an inventory of hardcoded copy.

### Medium-Term (M)
4. Implement `/api/admin/diagnostics/latest` returning the latest per-render diagnostics.
5. Wrap user-facing copy in `t()` and extend the English locale.
6. Add e2e tests for admin features on `/my` (admin-tier surfaces must render correctly).

### Long-Term (L)
7. Announce `/cockpit` deprecation timeline (suggested: 90 days) with operator runbook.
8. Implement `/cockpit` → `/my?admin=1` redirect for service-binding callers.
9. Audit and retire legacy `/api/cockpit/*` endpoints (if any consumers exist).

---

## Conclusion

`/cockpit` and `/my` are architecturally divergent **by design**:

- **Auth:** admin token / service binding vs OAuth + session cookie.
- **Data:** platform-aggregated admin data vs per-user GSC data.
- **Tenancy:** none vs per-user email-scoped KV keys.
- **Tier gating:** unrestricted admin vs subscription-locked user.
- **Refresh:** none vs user-initiated (rate-limited).
- **API:** HTML-only vs `/api/my/cockpit-data`.
- **Rendering:** identical (both use `streamRenderCockpit()`).

**Parity gaps are small and intentional**:
1. Admin lacks a JSON API (`/api/admin/diagnostics/latest` recommended).
2. Copy not fully i18n-wrapped in either path.
3. Admin diagnostics UI missing on both paths (deferred).

**Before `/cockpit` sunset**:
- Ship `/api/admin/diagnostics/latest`.
- Document existing `/api/admin/users/*` endpoints.
- Add e2e coverage for admin features on `/my`.
- Complete i18n wrapping of hardcoded strings.
- Publish a deprecation timeline and operator runbook.

**Bottom line:** `/my` is production-ready and feature-complete for user cockpit delivery. `/cockpit` remains stable as admin dogfood but lacks observability endpoints needed for production operation. Once the sunset checklist above lands, `/cockpit` can be retired without loss of maturity.
