# Deployment Runbook — Visibility Analytics

> **Goal**: Replicate this project on a fresh Cloudflare account with zero guesswork.
> Follow these steps in order. Each step depends on the previous one.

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

Verify it compiles:
```bash
npm run type-check   # should print nothing (0 errors)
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

You'll get output like:
```
✅ Created namespace "KV_ANALYTICS" with id "abc123..."
✅ Created database "visibility-analytics-db" with id "def456..."
```

---

## Step 4 — Update `config/wrangler.toml`

Open `config/wrangler.toml` and replace every `id = "..."` with the IDs from Step 3:

```toml
# Fill in YOUR namespace IDs
[[kv_namespaces]]
binding = "KV_ANALYTICS"
id = "YOUR_KV_ANALYTICS_ID"

[[kv_namespaces]]
binding = "KV_CACHE"
id = "YOUR_KV_CACHE_ID"       # can be same as KV_ANALYTICS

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

Also update these in `[vars]`:
```toml
[vars]
SITE_URL = "sc-domain:yourdomain.com"        # your GSC property
APP_URL  = "https://visibility.yourdomain.com" # your public URL
```

And the route:
```toml
routes = [
  { pattern = "visibility.yourdomain.com/*", zone_name = "yourdomain.com" }
]
```

---

## Step 5 — Run D1 Migration

This creates the database tables (credits, subscriptions, billing events, etc.):

```bash
npx wrangler d1 execute visibility-analytics-db --file=migrations/0001_initial.sql --remote
```

Expected: `14 queries executed successfully`.

---

## Step 6 — Set Secrets

Secrets are stored encrypted in Cloudflare — never in code or config files.
Each command prompts you to paste the value interactively.

### Required (app won't work without these)

```bash
# Admin access
npx wrangler secret put ADMIN_TOKEN -c config/wrangler.toml
# → pick any strong random string, e.g.: openssl rand -hex 32

# Google OAuth (get from Google Cloud Console → APIs & Services → Credentials)
npx wrangler secret put GOOGLE_CLIENT_ID -c config/wrangler.toml
npx wrangler secret put GOOGLE_CLIENT_SECRET -c config/wrangler.toml

# Encryption key for OAuth tokens at rest (exactly 32 characters)
npx wrangler secret put OAUTH_ENCRYPTION_KEY -c config/wrangler.toml
# → generate: node -e "console.log(require('crypto').randomBytes(16).toString('hex'))"

# Email sending (get from your email provider dashboard)
npx wrangler secret put EMAIL_API_KEY -c config/wrangler.toml
npx wrangler secret put WEBMASTER_EMAIL -c config/wrangler.toml
# → your email address to receive notifications
```

### Google Search Console (pick one method)

**Method A — Service Account (recommended for server-to-server):**
```bash
npx wrangler secret put GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_KEY -c config/wrangler.toml
# → paste the entire JSON key file content
```

**Method B — OAuth Refresh Token:**
```bash
npx wrangler secret put GOOGLE_SEARCH_CONSOLE_CLIENT_ID -c config/wrangler.toml
npx wrangler secret put GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET -c config/wrangler.toml
npx wrangler secret put GOOGLE_SEARCH_CONSOLE_REFRESH_TOKEN -c config/wrangler.toml
# Generate refresh token: node scripts/get-gsc-refresh-token.mjs
```

### AI Provider (at least one required)

```bash
npx wrangler secret put ANTHROPIC_API_KEY -c config/wrangler.toml
# OR
npx wrangler secret put OPENAI_API_KEY -c config/wrangler.toml

# If using the ai-engine service binding:
npx wrangler secret put AI_ENGINE_TOKEN -c config/wrangler.toml
```

### Payment (optional — skip if you don't need paid plans yet)

```bash
# Razorpay (India)
npx wrangler secret put RAZORPAY_KEY_ID -c config/wrangler.toml
npx wrangler secret put RAZORPAY_KEY_SECRET -c config/wrangler.toml
npx wrangler secret put RAZORPAY_WEBHOOK_SECRET -c config/wrangler.toml

# Stripe (Global)
npx wrangler secret put STRIPE_SECRET_KEY -c config/wrangler.toml
npx wrangler secret put STRIPE_WEBHOOK_SECRET -c config/wrangler.toml
npx wrangler secret put STRIPE_PRICE_ID_USD -c config/wrangler.toml
```

### Error Monitoring (optional — errors still log to KV without this)

```bash
npx wrangler secret put SENTRY_DSN -c config/wrangler.toml
# → paste DSN from Sentry project settings (see "What is Sentry?" below)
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

In your Cloudflare dashboard → DNS → add:

| Type | Name | Target | Proxy |
|---|---|---|---|
| CNAME | `visibility` | `visibility-analytics.YOUR-SUBDOMAIN.workers.dev` | Proxied (orange cloud) |

Usually Wrangler handles this automatically via the `routes` config, but verify the record exists.

---

## Step 9 — CI/CD (GitHub Actions)

Add these two secrets to your GitHub repo (Settings → Secrets → Actions):

| Secret | Value |
|---|---|
| `CLOUDFLARE_API_TOKEN` | API token with "Workers: Edit" permission |
| `CLOUDFLARE_ACCOUNT_ID` | Your Cloudflare Account ID (found in dashboard URL) |

Now every push to `main` will: lint → test → deploy automatically.

---

## Step 10 — Verify Everything Works

```bash
# 1. Health check
curl https://visibility.yourdomain.com/health

# 2. OAuth diagnostics
curl "https://visibility.yourdomain.com/admin/oauth/diagnostics" \
  -H "Authorization: Bearer YOUR_ADMIN_TOKEN"

# 3. Trigger a manual analytics run
curl -X POST https://visibility.yourdomain.com/trigger \
  -H "Authorization: Bearer YOUR_ADMIN_TOKEN"

# 4. Check error dashboard
curl "https://visibility.yourdomain.com/admin/errors?format=json" \
  -H "Authorization: Bearer YOUR_ADMIN_TOKEN"

# 5. Tail live logs
npx wrangler tail --config config/wrangler.toml
```

---

## What is Sentry?

**Sentry is a crash reporting service.** When your worker hits an unexpected error in production, Sentry:

1. Catches the error with its full stack trace
2. Groups duplicate errors together
3. Sends you an email/Slack alert
4. Shows a dashboard with error trends over time

**Why it's useful:** Without Sentry, errors disappear into Cloudflare's 1-hour log retention. With it, you get a permanent record + instant alerts.

**Sentry is 100% optional.** Your `/admin/errors` dashboard already logs errors to KV (kept for 7 days). Sentry just adds external persistence and alerting on top.

### How to set up Sentry (5 minutes)

1. Go to [sentry.io](https://sentry.io) → create free account
2. Create a new project → choose **JavaScript** as platform
3. Copy the **DSN** from project settings (looks like `https://abc123@o456.ingest.sentry.io/789`)
4. Set it as a secret:
   ```bash
   npx wrangler secret put SENTRY_DSN -c config/wrangler.toml
   # paste: https://abc123@o456.ingest.sentry.io/789
   ```
5. Done. Errors with HIGH or CRITICAL severity are auto-forwarded to Sentry.

**If you don't want Sentry:** Skip it entirely. The app works fine without it — errors still show up at `/admin/errors`.

---

## Quick Reference — All Resources

| Resource | Type | Count |
|---|---|---|
| KV Namespaces | Storage | 5 (analytics, cache, notifications, history, errors) |
| D1 Database | SQL | 1 (credits, subscriptions, billing events) |
| R2 Bucket | Object Storage | 1 (time-series data) |
| Workers | Compute | 1 (main) + 1 optional (ai-engine service binding) |
| Cron Triggers | Scheduled | 3 (hourly, weekly, monthly) |
| Custom Domain | Routing | 1 |
| Secrets | Auth/Config | 6 required + ~15 optional |

## Cron Schedules (auto-configured on deploy)

| Schedule | When | Purpose |
|---|---|---|
| `0 * * * *` | Every hour | Check tenant daily schedule (timezone-aware) |
| `0 3 * * 7` | Sunday 3 AM UTC | Lifecycle rollups, re-validation |
| `0 4 1 * *` | 1st of month, 4 AM UTC | Deep cleanup, archive old data |

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `Error: No account id found` | Run `npx wrangler login` again |
| `Error: KV namespace not found` | Check IDs in wrangler.toml match Step 3 output |
| Health returns 500 | Check `npx wrangler tail` for error details |
| OAuth redirects fail | Verify `GOOGLE_CLIENT_ID` and redirect URI in Google Console matches `https://yourdomain.com/api/oauth/callback` |
| No emails received | Check `EMAIL_API_KEY` is set and `WEBMASTER_EMAIL` has your address |
| Cron not firing | Verify `[triggers]` section exists in wrangler.toml |
| D1 errors | Re-run migration: `npx wrangler d1 execute ... --file=migrations/0001_initial.sql --remote` |
