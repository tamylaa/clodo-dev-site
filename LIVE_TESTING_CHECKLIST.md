# Live Testing Checklist — Pre-Deployment QA

**Test account:** `clodoprod@gmail.com`
**Base URL:** `https://visibility.clodo.dev`
**Date:** _______________

---

## Pre-Flight (before testing)

- [ ] Run D1 migration:
  ```
  npx wrangler d1 execute visibility-analytics-db --file=migrations/0002_platform_api_usage.sql --remote
  ```
- [ ] Deploy: `npx wrangler deploy`
- [ ] Verify health: `curl https://visibility.clodo.dev/health` → 200 + JSON with `"status": "ok"`

---

## 1. First-Time User Flow (Fresh State)

### 1a. Clean slate
- [ ] Clear ALL cookies for `visibility.clodo.dev` in browser DevTools
- [ ] Delete any existing session/remember data:
  - Open `/admin/users?format=json` (with `Authorization: Bearer <ADMIN_TOKEN>`) to see current state

### 1b. Auth gate
- [ ] Navigate to `/my` → should show **auth gate page** (not welcome-back)
- [ ] Page shows "Connect your Google Search Console" heading
- [ ] "Connect with Google" button is visible and styled
- [ ] No error messages displayed
- [ ] **Admin check:** `/admin/users` shows `auth_gate_viewed` event for the account

### 1c. OAuth connect
- [ ] Click "Connect with Google" → redirects to Google OAuth consent
- [ ] Approve permissions → redirected back
- [ ] Should see **loading interstitial** (spinning animation, "Analyzing your site..." steps)
- [ ] Loading page auto-refreshes/polls until data is ready
- [ ] Eventually lands on **cockpit** with data populated

### 1d. Cockpit verification
- [ ] Cockpit shows site URL and GSC data
- [ ] Top keywords visible
- [ ] Top pages visible
- [ ] Trend charts render (or "not enough data" message)
- [ ] No JavaScript console errors
- [ ] **Admin check:** `/admin/users` shows `oauth_completed`, `loading_page_shown`, `cockpit_loaded` events

### 1e. Cookie verification
- [ ] Browser DevTools → Application → Cookies shows:
  - `__session` cookie (HttpOnly, Secure, SameSite=Lax, ~30 day expiry)
  - `__remember` cookie (HttpOnly, Secure, SameSite=Lax, ~90 day expiry)
  - `__remember` value is base64-encoded email

---

## 2. Returning User — Session Active

- [ ] Close browser tab, reopen `/my` → lands directly on cockpit (no auth gate)
- [ ] Data loads from cache (fast) or shows loading interstitial
- [ ] **Admin check:** `cockpit_loaded` event logged

---

## 3. Logout (Session Destroy, Keep Remember)

- [ ] Navigate to `/my/logout`
- [ ] Redirected to `/my`
- [ ] Now shows **welcome-back page** (not standard auth gate)
- [ ] Welcome-back shows masked email: `c****d@gmail.com` (or similar)
- [ ] "Continue as [masked email]" quick-login button visible
- [ ] "Not you?" link visible
- [ ] **Admin check:** `session_destroyed` event logged
- [ ] **Cookie check:** `__session` is cleared, `__remember` still present

---

## 4. Quick Login (Remember Cookie Flow)

- [ ] On welcome-back page, click "Continue as [masked email]"
- [ ] Should restore session and redirect to cockpit
- [ ] Cockpit loads with data (may show loading interstitial briefly)
- [ ] **Admin check:** `quick_login` event logged
- [ ] **Cookie check:** `__session` cookie is set again

---

## 5. Forget Me (Full Cookie Wipe)

- [ ] Navigate to `/my/forget`
- [ ] Redirected to `/my`
- [ ] Now shows **standard auth gate** (not welcome-back) — remember cookie cleared
- [ ] **Admin check:** `forget_me` event logged
- [ ] **Cookie check:** Both `__session` and `__remember` are cleared

---

## 6. Re-connect After Forget

- [ ] Click "Connect with Google" again on auth gate
- [ ] Complete OAuth flow
- [ ] Should get loading interstitial → cockpit (same flow as first-time)
- [ ] Both cookies set again

---

## 7. Settings Page

- [ ] Navigate to `/my/settings`
- [ ] Page loads with current settings
- [ ] **Admin check:** `settings_viewed` event logged (if instrumented)

---

## 8. Billing Page

- [ ] Navigate to `/my/billing`
- [ ] Page loads (may show free tier or billing info)
- [ ] **Admin check:** `billing_viewed` event logged (if instrumented)

---

## 9. Admin Dashboards

### 9a. Error Dashboard
- [ ] Navigate to `/admin/errors` with `Authorization: Bearer <ADMIN_TOKEN>`
- [ ] Dashboard loads, shows recent errors (or empty state)
- [ ] Error count and categories visible

### 9b. User Journey Dashboard
- [ ] Navigate to `/admin/users` with `Authorization: Bearer <ADMIN_TOKEN>`
- [ ] Dashboard loads with HTML view
- [ ] **Stats cards** show: Total Users, First-Time Users, Repeat Users
- [ ] **User table** shows `clodoprod@gmail.com` with connection count, dates
- [ ] **Activity feed** shows recent events in chronological order
- [ ] **Event badges** are color-coded by type
- [ ] Click on user email → drill-down shows full journey timeline
- [ ] **JSON API:** `/admin/users?format=json` returns clean JSON with prospects + recentEvents

### 9c. Platform API Costs
- [ ] Dashboard shows "Platform API Costs (30d)" section
- [ ] If platform API was used during OAuth (PageSpeed, AI welcome), costs appear
- [ ] Cost breakdown shows service, calls, estimated cost

---

## 10. Edge Cases

### 10a. Expired tokens
- [ ] If GSC tokens have expired, cockpit should show reconnect prompt (not crash)

### 10b. GSC timeout
- [ ] If GSC API is slow (>15s), AbortController should abort
- [ ] User sees graceful "data unavailable" or partial results (not hung page)

### 10c. Multiple tabs
- [ ] Open cockpit in two tabs — both should work without session conflicts

### 10d. Direct URL access
- [ ] `/api/my/cockpit-data` without session → 401 JSON response
- [ ] `/my/quick-login` without remember cookie → 401

---

## 11. Cross-Browser (Optional)

- [ ] Chrome: Full flow works
- [ ] Firefox: Full flow works (check cookie SameSite behavior)
- [ ] Safari: Full flow works (check ITP/cookie restrictions)

---

## Post-Testing Cleanup

- [ ] Review `/admin/users` — full journey should show complete funnel
- [ ] Review `/admin/errors` — should be clean (no new errors from testing)
- [ ] Screenshot the admin dashboards for records
- [ ] Note any issues found: _______________________________________________

---

## Results Summary

| Test Area | Pass/Fail | Notes |
|---|---|---|
| First-time user flow | | |
| Returning user | | |
| Logout | | |
| Quick login | | |
| Forget me | | |
| Re-connect | | |
| Settings | | |
| Billing | | |
| Admin errors | | |
| Admin users | | |
| Platform costs | | |
| Edge cases | | |
