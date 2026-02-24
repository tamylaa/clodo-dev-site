# Private Repository Setup & Deployment

## Quick Start

This is a **private repository** for the visibility-analytics Cloudflare Worker service.

### Prerequisites

- GitHub account (or GitLab/Gitea)
- Cloudflare account with Workers enabled
- Node.js 18+
- `wrangler` CLI

### Step 1: Create Private Repository

#### Option A: GitHub

```bash
# Create on GitHub
# - Go to https://github.com/new
# - Name: visibility-analytics
# - Description: AI-powered SEO analytics notifications
# - Private: ✅ YES
# - Add .gitignore for Node
# - Create repository

# Clone locally
git clone https://github.com/YOUR-ORG/visibility-analytics.git
cd visibility-analytics
```

#### Option B: GitLab

```bash
# Create on GitLab
# - Go to https://gitlab.com/projects/new
# - Name: visibility-analytics
# - Visibility: Private
# - Create project

git clone https://gitlab.com/YOUR-ORG/visibility-analytics.git
cd visibility-analytics
```

### Step 2: Initialize Repository

**Windows (PowerShell):**
```powershell
./setup-repo.ps1 "https://github.com/YOUR-ORG/visibility-analytics.git"
```

**macOS/Linux:**
```bash
chmod +x setup-repo.sh
./setup-repo.sh "https://github.com/YOUR-ORG/visibility-analytics.git"
```

### Step 3: Push to Remote

```bash
git branch -M main
git push -u origin main
```

### Step 4: Configure Cloudflare Deployment

#### Create Cloudflare API Token

1. Go to https://dash.cloudflare.com/account/api-tokens
2. Create token with permissions:
   - Account Services → Cloudflare Workers Accounts → Edit
   - Zone → Workers KV Storage → Edit
3. Copy token

#### Add GitHub Secrets

**For GitHub Actions deployment:**

```bash
# Via GitHub CLI
gh secret set CLOUDFLARE_API_TOKEN --body "YOUR_TOKEN"
gh secret set CLOUDFLARE_ACCOUNT_ID --body "YOUR_ACCOUNT_ID"

# Or via GitHub UI:
# Settings → Secrets → New repository secret
```

**For local deployment:**

```bash
# Create .env file (never commit!)
cp .env.example .env

# Edit .env with your credentials
CLOUDFLARE_API_TOKEN=your-token-here
CLOUDFLARE_ACCOUNT_ID=your-account-id-here
ANTHROPIC_API_KEY=your-key-here
EMAIL_API_KEY=your-key-here
# ... other credentials
```

### Step 5: Deploy

#### Option A: Automatic (GitHub Actions)

Push to main branch - deployment runs automatically:

```bash
git push origin main
# Watch workflow: https://github.com/YOUR-ORG/visibility-analytics/actions
```

#### Option B: Manual

```bash
# Local deployment
npm install
npm run deploy
```

Check deployment:

```bash
# View Worker
wrangler publish

# Tail logs
wrangler tail

# Manual trigger
curl -X POST https://visibility.clodo.dev/trigger \
  -H "Authorization: Bearer YOUR_ADMIN_TOKEN"
```

## Repository Structure

```
visibility-analytics/
├── .github/
│   └── workflows/
│       ├── deploy.yml         # Auto-deploy on push to main
│       └── test.yml           # Scheduled tests
│
├── src/
│   ├── workers/
│   ├── extractors/
│   ├── consolidation/
│   ├── ai/
│   ├── notifications/
│   ├── storage/
│   └── types/
│
├── docs/
│   ├── NOTIFICATION_SETUP.md
│   ├── INTEGRATION.md
│   ├── ARCHITECTURE.md
│   └── VISUAL_GUIDES.md
│
├── config/
│   └── wrangler.toml
│
├── package.json
├── .env.example
├── setup-repo.ps1
├── setup-repo.sh
└── README.md
```

## Configuration Management

### Environment Variables

Store in Cloudflare Worker settings:

```bash
# API Credentials
wrangler secret put GOOGLE_SEARCH_CONSOLE_CLIENT_ID
wrangler secret put BING_WEBMASTER_API_KEY
wrangler secret put CLOUDFLARE_API_TOKEN
wrangler secret put ANTHROPIC_API_KEY

# Email
wrangler secret put EMAIL_API_KEY

# Notifications
wrangler secret put WEBMASTER_EMAIL
wrangler secret put TWILIO_ACCOUNT_SID
wrangler secret put SLACK_WEBHOOK_URL

# Admin
wrangler secret put ADMIN_TOKEN
```

### wrangler.toml Configuration

Edit `config/wrangler.toml`:

```toml
# Cron schedules
[[triggers.crons]]
cron = "0 9 * * *"      # Daily 9 AM UTC

[[triggers.crons]]
cron = "0 6 * * 0"      # Weekly Sunday 6 AM UTC

# KV namespaces
[[kv_namespaces]]
binding = "KV_ANALYTICS"
id = "your-kv-id"
```

## Deployment Checklist

- [ ] Repository created and private
- [ ] Code pushed to main branch
- [ ] Cloudflare API token created
- [ ] GitHub secrets configured
- [ ] wrangler.toml updated with correct KV IDs
- [ ] .env with credentials (local only)
- [ ] `npm install` completed
- [ ] `npm run deploy` successful
- [ ] Worker endpoint responding (`/health`)
- [ ] KV namespaces accessible
- [ ] Notification provider credentials set
- [ ] Test notification sent and received
- [ ] Cron job scheduled

## Troubleshooting

### Deployment fails: "Unauthorized"

**Issue:** Cloudflare API token invalid or insufficient permissions

**Solution:**
```bash
# Verify token
wrangler whoami

# Regenerate token with correct permissions
# https://dash.cloudflare.com/account/api-tokens
```

### Worker not responding

**Issue:** Deployment succeeded but endpoint times out

**Solution:**
```bash
# Check logs
wrangler tail

# Verify KV namespace IDs in wrangler.toml
wrangler kv:namespace list

# Test locally
npm run dev
curl http://localhost:8788/health
```

### Cron job not triggering

**Issue:** Scheduled jobs not running

**Solution:**
```bash
# Verify cron syntax
# https://crontab.guru/

# Check in wrangler.toml
cat config/wrangler.toml | grep -A2 "crons"

# Redeploy
npm run deploy

# Check execution logs
wrangler tail --format json | jq '.logs'
```

### Notifications not sending

**Issue:** Email/WhatsApp/Slack messages not received

**Solution:**
```bash
# Test manually
curl -X POST https://visibility.clodo.dev/trigger \
  -H "Authorization: Bearer YOUR_ADMIN_TOKEN" \
  -H "Content-Type: application/json"

# Check logs for errors
wrangler tail

# Verify credentials
wrangler secret list
```

## Maintenance

### Regular Tasks

- **Weekly:** Monitor logs for errors
- **Monthly:** Review KV storage usage
- **Quarterly:** Update dependencies (`npm update`)
- **As needed:** Rotate API keys

### Monitoring

```bash
# View real-time logs
wrangler tail --format json

# Filter by level
wrangler tail --format json | jq 'select(.level == "error")'

# View analytics
wrangler analytics --since 7d
```

### Backup & Recovery

```bash
# Backup KV data
wrangler kv:key list --namespace-id=YOUR_ID | jq '.[].name'

# Export configuration
git log --oneline --all

# Restore from git
git checkout <commit-hash> -- .
```

## Production Considerations

### Security

- ✅ Private repository (not public)
- ✅ Branch protection on main
- ✅ Secrets never in code
- ✅ Regular secret rotation
- ✅ Admin token protection

### Performance

- ✅ KV cache for results (30 days)
- ✅ Scheduled cron (not on-demand)
- ✅ Efficient data extraction
- ✅ Timeout handling

### Reliability

- ✅ Error logging
- ✅ Retry logic
- ✅ Notification fallback
- ✅ Manual trigger endpoint

## Next Steps

1. ✅ Create private repository
2. ✅ Set up GitHub secrets
3. ✅ Deploy Worker
4. ✅ Configure notifications
5. ✅ Monitor execution

See [NOTIFICATION_SETUP.md](./docs/NOTIFICATION_SETUP.md) for notification configuration.

---

**Ready to deploy?** Start with Step 1: [Create Private Repository](#step-1-create-private-repository)
