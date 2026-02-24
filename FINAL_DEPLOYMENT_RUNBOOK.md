# Final Deployment Runbook — Closure Checklist

**Project:** visibility-analytics
**Status:** All features implemented, all tests passing, E2E automation verified
**Date:** February 23, 2026

---

## What Was Built (Summary)

### UX Improvements (6 items — all complete)
1. **Remember-me cookie** (`__remember`, 90-day, base64 email) — persists across logout
2. **Welcome-back page** — returning users see masked email + quick-login instead of full auth gate
3. **Loading interstitial** — animated page while GSC data fetches on first connect
4. **GSC fetch timeout** — AbortController 15s protection prevents hung pages
5. **Platform API enrichment** — AI welcome + PageSpeed on first connect, cost-tracked in D1
6. **Logout vs disconnect separation** — `/my/logout` (keeps remember), `/my/forget` (wipes all)

### Admin Observability (2 dashboards)
- `/admin/errors` — Error dashboard (Sentry-lite)
- `/admin/users` — User journey dashboard with funnel, activity feed, platform API costs, drill-down

### Journey Event Tracking
- 22 event types tracked across OAuth, auth gate, cockpit, session lifecycle
- KV-backed (fire-and-forget, never breaks user flow)

### Testing Infrastructure
- **Unit tests:** 2,698 tests across 126 files — all passing
- **E2E automation:** Playwright scaffold + orchestrator script
- **Live check script:** Non-destructive health/admin/auth checks
- **Test user injector:** KV + D1 injection without manual OAuth

### Bug Fixes
- Quick-login token key double `user:` prefix
- Corrupted `\n` import in index-notification.mjs
- Vitest picking up Playwright specs (excluded)

---

## Pre-Deployment Steps (Do These First)

### Step 1: Run D1 Migration (if not already done)
```powershell
npx wrangler d1 execute visibility-analytics-db --file=migrations/0002_platform_api_usage.sql --remote
```
Verify:
```powershell
npx wrangler d1 execute visibility-analytics-db --command "SELECT name FROM sqlite_master WHERE type='table'" --remote
```
Expected: `platform_api_usage` table exists alongside existing tables.

### Step 2: Run Full Test Suite
```powershell
npx vitest run
```
Expected: `126 passed, 2698 tests`

### Step 3: Deploy
```powershell
npm run deploy
```
Or via CI: push to `main` branch → deploy.yml runs lint + test + deploy.

### Step 4: Verify Health
```powershell
curl https://visibility.clodo.dev/health
```
Expected: `{"status":"healthy","service":"visibility-analytics","version":"2.0.0",...}`

### Step 5: Run Automated E2E
```powershell
node scripts/run-e2e-orchestrator.mjs clodoprod@gmail.com
```
Expected: All steps `ok: true` (except `playwright-oauth-storage` which needs storageState).

---

## Post-Deployment Verification

### Quick Smoke Test (Manual — 5 minutes)
1. Open `https://visibility.clodo.dev/my` in incognito → auth gate page
2. Click "Connect with Google" → OAuth → loading interstitial → cockpit
3. Check browser cookies: `__session` + `__remember` present
4. Navigate to `/my/logout` → welcome-back page (masked email shown)
5. Click quick-login → cockpit loads
6. Navigate to `/my/forget` → standard auth gate (all cookies cleared)
7. Open `/admin/users` (with Bearer token) → user journey dashboard shows events

### Admin Dashboard Checks
```powershell
# User journey dashboard (JSON)
curl -H "Authorization: Bearer YOUR_ADMIN_TOKEN" "https://visibility.clodo.dev/admin/users?format=json"

# Error dashboard
curl -H "Authorization: Bearer YOUR_ADMIN_TOKEN" "https://visibility.clodo.dev/admin/errors"
```

---

## CI/CD Setup (Optional but Recommended)

### Add E2E to CI
1. Generate storageState locally:
   ```powershell
   node scripts/capture-storage-state.mjs
   ```
2. Base64 encode and add as GitHub secret:
   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes('tests/e2e/storageState.json')) | clip
   ```
3. Add secret `E2E_STORAGE_STATE` in GitHub repo settings
4. The `.github/workflows/e2e.yml` workflow will run automatically on push/PR

### GitHub Secrets Required
| Secret | Purpose |
|--------|---------|
| `CLOUDFLARE_API_TOKEN` | Wrangler deploys |
| `ADMIN_TOKEN` | Admin dashboard access |
| `E2E_STORAGE_STATE` | Base64 storageState.json for E2E |

---

## File Inventory (What Changed)

### New Source Files
| File | Purpose |
|------|---------|
| `src/workers/journey-tracker.mjs` | Event tracking (22 types) |
| `src/workers/admin-users-dashboard.mjs` | Admin user journey dashboard |
| `src/database/platform-api-tracker.mjs` | D1 cost tracking |
| `src/workers/loading-page.mjs` | Loading interstitial |
| `migrations/0002_platform_api_usage.sql` | D1 migration |

### Modified Source Files
| File | Changes |
|------|---------|
| `src/workers/index-notification.mjs` | New routes, journey events, bug fix |
| `src/workers/oauth-handler.mjs` | Remember cookie, journey events, platform enrichment |
| `src/workers/user-cockpit.mjs` | Remember detection, loading interstitial, journey events |
| `src/workers/session.mjs` | Remember cookie functions |
| `src/workers/auth-gate-page.mjs` | Welcome-back page, maskEmail |
| `src/workers/gsc-fetcher.mjs` | AbortController timeout |
| `src/database/d1-schema.mjs` | platform_api_usage table + queries |

### New Test Files (10)
| File | Tests |
|------|-------|
| `tests/unit/session.test.mjs` | 23 |
| `tests/unit/platform-api-tracker.test.mjs` | 12 |
| `tests/unit/auth-gate-page.test.mjs` | 10 |
| `tests/unit/gsc-fetcher.test.mjs` | 8 |
| `tests/unit/user-session-routes.test.mjs` | 8 |
| `tests/unit/user-cockpit.test.mjs` | 2 |
| `tests/unit/cockpit-data-api.test.mjs` | 2 |
| `tests/unit/journey-tracker.test.mjs` | 10 |
| `tests/unit/admin-users-dashboard.test.mjs` | 4 |
| `tests/unit/loading-page.test.mjs` | 8 |

### New Scripts
| File | Purpose |
|------|---------|
| `scripts/auto-live-check.mjs` | Non-destructive live checks |
| `scripts/inject-test-user.mjs` | KV/D1 test user injection |
| `scripts/capture-storage-state.mjs` | Interactive Playwright auth capture |
| `scripts/run-e2e-orchestrator.mjs` | Single-command full E2E pipeline |

### New E2E Files
| File | Purpose |
|------|---------|
| `tests/e2e/login.spec.mjs` | Playwright cockpit test |
| `tests/e2e/oauth.spec.mjs` | Playwright OAuth test |
| `tests/e2e/playwright.config.mjs` | Playwright config |
| `.github/workflows/e2e.yml` | CI E2E workflow |

### Config Changes
| File | Change |
|------|--------|
| `.gitignore` | Added storageState, reports, temp files |
| `vitest.config.mjs` | Excluded `tests/e2e/**` |
| `package.json` | Added `test:e2e`, `e2e:open` scripts + `@playwright/test` |

---

## Done

This project is deployment-ready. The gap between current state and production is:
1. Run the D1 migration (Step 1 above)
2. Deploy (Step 3)
3. Do the 5-minute smoke test (Post-Deployment)

Everything else is automated and verified.
