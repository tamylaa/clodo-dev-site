# Deployment — Visibility Analytics

> Complete deployment guide: from zero to production on Cloudflare Workers.

---

## Prerequisites

| Requirement | Why |
|---|---|
| **Cloudflare account** (Workers Paid plan, $5/mo) | Hosts KV, D1, R2, Workers, cron triggers |
| **Node.js 18+** | Build tools and Wrangler CLI |
| **A domain on Cloudflare** (proxied, orange cloud) | Custom domain routing |
| **Google Cloud project** | OAuth login + Google Search Console data |
| **Email provider account** (Brevo free tier works) | Notification emails |
| **At least one AI API key** (Anthropic recommended) | AI-powered analysis |

Optional (enable when ready):
- Razorpay / Stripe accounts → paid credits
- Twilio → WhatsApp notifications
- Sentry account → error alerting

---

## Step 1 — Clone & Install

```bash
git clone <your-repo-url>
cd visibility-analytics
npm install
```

Verify:
```bash
npm test             # should pass all tests
```

---

## Step 2 — Log into Cloudflare

```bash
npx wrangler login
# Opens browser → authorize → done
```

---

## Step 3 — Create Cloudflare Infrastructure

Run these commands and **save every ID** that gets printed:

```bash
# KV Namespaces (5)
npx wrangler kv namespace create KV_ANALYTICS
npx wrangler kv namespace create KV_CACHE
npx wrangler kv namespace create KV_NOTIFICATIONS
npx wrangler kv namespace create KV_HISTORY
npx wrangler kv namespace create KV_ERRORS

# R2 Bucket (1)
npx wrangler r2 bucket create visibility-analytics-data

# D1 Database (1)
npx wrangler d1 create visibility-analytics-db
```

---

## Step 4 — Update `config/wrangler.toml`

Replace every `id = "..."` with the IDs from Step 3:

```toml
[[kv_namespaces]]
binding = "KV_ANALYTICS"
id = "YOUR_KV_ANALYTICS_ID"

[[kv_namespaces]]
binding = "KV_CACHE"
id = "YOUR_KV_CACHE_ID"

[[kv_namespaces]]
binding = "KV_NOTIFICATIONS"
id = "YOUR_KV_NOTIFICATIONS_ID"

[[kv_namespaces]]
binding = "KV_HISTORY"
id = "YOUR_KV_HISTORY_ID"

[[kv_namespaces]]
binding = "KV_ERRORS"
id = "YOUR_KV_ERRORS_ID"

[[d1_databases]]
binding = "DB"
database_name = "visibility-analytics-db"
database_id = "YOUR_D1_DATABASE_ID"
```

Also update:
```toml
[vars]
SITE_URL = "sc-domain:yourdomain.com"
APP_URL  = "https://visibility.yourdomain.com"

routes = [
  { pattern = "visibility.yourdomain.com/*", zone_name = "yourdomain.com" }
]
```

---

## Step 5 — Run D1 Migrations

```bash
npx wrangler d1 execute visibility-analytics-db --file=migrations/0001_initial.sql --remote
npx wrangler d1 execute visibility-analytics-db --file=migrations/0002_platform_api_usage.sql --remote
```

Verify:
```bash
npx wrangler d1 execute visibility-analytics-db \
  --command "SELECT name FROM sqlite_master WHERE type='table'" --remote
```

---

## Step 6 — Set Secrets

Each command prompts you to paste the value interactively.

### Required

```bash
# Admin access
npx wrangler secret put ADMIN_TOKEN -c config/wrangler.toml

# Google OAuth
npx wrangler secret put GOOGLE_CLIENT_ID -c config/wrangler.toml
npx wrangler secret put GOOGLE_CLIENT_SECRET -c config/wrangler.toml

# Encryption key for OAuth tokens (exactly 32 hex characters)
npx wrangler secret put OAUTH_ENCRYPTION_KEY -c config/wrangler.toml
# Generate: node -e "console.log(require('crypto').randomBytes(16).toString('hex'))"

# Email
npx wrangler secret put EMAIL_API_KEY -c config/wrangler.toml
npx wrangler secret put WEBMASTER_EMAIL -c config/wrangler.toml
```

### Google Search Console (pick one)

**Method A — Service Account (recommended):**
```bash
npx wrangler secret put GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_KEY -c config/wrangler.toml
# Paste entire JSON key file content
```

**Method B — OAuth Refresh Token:**
```bash
npx wrangler secret put GOOGLE_SEARCH_CONSOLE_CLIENT_ID -c config/wrangler.toml
npx wrangler secret put GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET -c config/wrangler.toml
npx wrangler secret put GOOGLE_SEARCH_CONSOLE_REFRESH_TOKEN -c config/wrangler.toml
# Generate: node scripts/get-gsc-refresh-token.mjs
```

### AI Provider (at least one)

```bash
npx wrangler secret put ANTHROPIC_API_KEY -c config/wrangler.toml
# OR
npx wrangler secret put OPENAI_API_KEY -c config/wrangler.toml
```

### Payment (optional)

```bash
# Razorpay
npx wrangler secret put RAZORPAY_KEY_ID -c config/wrangler.toml
npx wrangler secret put RAZORPAY_KEY_SECRET -c config/wrangler.toml
npx wrangler secret put RAZORPAY_WEBHOOK_SECRET -c config/wrangler.toml

# Stripe
npx wrangler secret put STRIPE_SECRET_KEY -c config/wrangler.toml
npx wrangler secret put STRIPE_WEBHOOK_SECRET -c config/wrangler.toml
npx wrangler secret put STRIPE_PRICE_ID_USD -c config/wrangler.toml
```

### Error Monitoring (optional)

```bash
npx wrangler secret put SENTRY_DSN -c config/wrangler.toml
# Get DSN from sentry.io → project settings
# Errors with HIGH/CRITICAL severity are auto-forwarded
```

---

## Step 7 — Deploy

```bash
npm run deploy
# equivalent to: npx wrangler deploy --config config/wrangler.toml
```

Verify:
```bash
curl https://visibility.yourdomain.com/health
# → {"status":"ok", ...}
```

---

## Step 8 — DNS (if not auto-configured)

In Cloudflare dashboard → DNS:

| Type | Name | Target | Proxy |
|---|---|---|---|
| CNAME | `visibility` | `visibility-analytics.YOUR-SUBDOMAIN.workers.dev` | Proxied |

---

## Step 9 — CI/CD (GitHub Actions)

### Repository Setup

```bash
# Create private repo on GitHub
# Push code:
git branch -M main
git push -u origin main
```

### GitHub Secrets

Add to Settings → Secrets → Actions:

| Secret | Value |
|---|---|
| `CLOUDFLARE_API_TOKEN` | API token with "Workers: Edit" permission |
| `CLOUDFLARE_ACCOUNT_ID` | Your Cloudflare Account ID |
| `ADMIN_TOKEN` | Admin dashboard access |
| `E2E_STORAGE_STATE` | Base64 storageState.json for E2E (optional) |

Every push to `main` runs: lint → test → deploy.

---

## Step 10 — Post-Deployment Verification

```bash
# Health check
curl https://visibility.yourdomain.com/health

# OAuth diagnostics
curl "https://visibility.yourdomain.com/admin/oauth/diagnostics" \
  -H "Authorization: Bearer YOUR_ADMIN_TOKEN"

# Manual analytics trigger
curl -X POST https://visibility.yourdomain.com/trigger \
  -H "Authorization: Bearer YOUR_ADMIN_TOKEN"

# Error dashboard
curl "https://visibility.yourdomain.com/admin/errors?format=json" \
  -H "Authorization: Bearer YOUR_ADMIN_TOKEN"

# Live logs
npx wrangler tail --config config/wrangler.toml
```

---

## Shopify App Deployment

### Deploy Shopify App Worker

```bash
cd shopify-app
npx wrangler deploy
```

### Verify

```bash
# OAuth status
curl https://shopify-app.<your-domain>/shopify/api/oauth/status

# OAuth initiate
curl -X POST https://shopify-app.<your-domain>/shopify/api/oauth/initiate \
  -H "Content-Type: application/json" \
  -d '{"provider":"gsc","shopId":"test-shop"}'
```

---

## Live Testing Checklist

### Pre-Flight
- Run D1 migrations (both 0001 and 0002)
- Deploy: `npx wrangler deploy --config config/wrangler.toml`
- Verify health: `curl https://visibility.yourdomain.com/health` → 200

### First-Time User Flow
1. Clear all cookies for the domain
2. Navigate to `/my` → auth gate page
3. Click "Connect with Google" → OAuth consent → loading interstitial → cockpit
4. Verify cockpit shows site URL, keywords, pages, trends
5. Check cookies: `__session` (30d) + `__remember` (90d)

### Session & Remember Cookie Flow
1. Close tab, reopen `/my` → lands on cockpit (session active)
2. Navigate to `/my/logout` → welcome-back page (masked email)
3. Click "Continue as [email]" → restores session, cockpit loads
4. Navigate to `/my/forget` → standard auth gate (all cookies cleared)
5. Re-connect via OAuth → full flow works again

### Admin Dashboards
```bash
# User journey dashboard
curl -H "Authorization: Bearer $ADMIN_TOKEN" \
  "https://visibility.yourdomain.com/admin/users?format=json"

# Error dashboard
curl -H "Authorization: Bearer $ADMIN_TOKEN" \
  "https://visibility.yourdomain.com/admin/errors"
```

---

## KV Corruption Recovery

If OAuth tokens become corrupted (double-stringification):

### Symptoms
```
Error: Unexpected token ''', "'{email:cl"... is not valid JSON
```

### Automatic Recovery
- Token manager detects double-stringification patterns
- Corrupted entries auto-delete on next access
- User re-authenticates to restore

### Manual Cleanup
```bash
npx wrangler kv:key delete "oauth-state:*" --namespace-id=<KV_ID>
npx wrangler kv:key delete "*:oauth:*:tokens" --namespace-id=<KV_ID>
```

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `Error: No account id found` | Run `npx wrangler login` again |
| `Error: KV namespace not found` | Check IDs in wrangler.toml match Step 3 output |
| Health returns 500 | Check `npx wrangler tail` for error details |
| OAuth redirects fail | Verify redirect URI in Google Console matches your domain |
| No emails received | Check `EMAIL_API_KEY` and `WEBMASTER_EMAIL` secrets |
| Cron not firing | Verify `[triggers]` section in wrangler.toml |
| D1 errors | Re-run migration files |
| Secrets not found | `npx wrangler secret list --config config/wrangler.toml` |
| Worker size too large | Check bundle with `npx wrangler deploy --dry-run` |
| Service binding not found | Verify service binding in wrangler.toml |
| OAuth routes return 404 | Check handler import in index-notification.mjs |

---

## Rollback

```bash
# Rollback to previous commit
git checkout HEAD~1 -- src/
npx wrangler deploy --config config/wrangler.toml
```

---

## Quick Reference — All Resources

| Resource | Type | Count |
|---|---|---|
| KV Namespaces | Storage | 5 (analytics, cache, notifications, history, errors) |
| D1 Database | SQL | 1 (credits, subscriptions, billing events, platform API usage) |
| R2 Bucket | Object Storage | 1 (time-series data) |
| Workers | Compute | 1 (main) + 1 optional (ai-engine) |
| Cron Triggers | Scheduled | 3 (hourly, weekly, monthly) |
| Custom Domain | Routing | 1 |
| Secrets | Auth/Config | 6 required + ~15 optional |
