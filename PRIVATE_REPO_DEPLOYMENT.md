# Private Repository Deployment Guide

**Complete walkthrough for setting up visibility-analytics as a private GitHub repository**

## Overview

We're moving visibility-analytics to a **private GitHub repository** so you can:

✅ Deploy independently from clodo-dev-site  
✅ Manage it as a standalone service  
✅ Enable automated CI/CD  
✅ Share with team members securely  
✅ Version control the Worker code  

## Step-by-Step Setup

### Prerequisites

Before starting, make sure you have:

- GitHub account (free or paid)
- Node.js 18+ installed
- `wrangler` CLI installed
- Cloudflare account with Workers enabled
- API credentials (GSC, Bing, Cloudflare, AI providers)

### Step 1: Create GitHub Repository

#### Via GitHub Web UI

1. Go to **https://github.com/new**
2. Fill in:
   - **Repository name:** `visibility-analytics`
   - **Description:** `AI-powered SEO notifications for Cloudflare Workers`
   - **Visibility:** `Private` ⭐ (important!)
   - **Initialize this repository with:** Leave unchecked
3. Click **Create repository**

#### Via GitHub CLI

```bash
gh repo create visibility-analytics \
  --private \
  --description "AI-powered SEO notifications for Cloudflare Workers" \
  --source=. \
  --push \
  --remote=origin
```

### Step 2: Clone Code to Repository

You now have a **new, empty GitHub repository** and a **local copy** at:

```
g:\coding\clodo-dev-site\visibility-analytics\
```

Option A: **Move entire folder**
```powershell
# Backup first
Copy-Item -Path "visibility-analytics" -Destination "visibility-analytics-backup" -Recurse

# Initialize as git repo
cd visibility-analytics
git init
git add .
git commit -m "Initial commit: AI-powered notification system"
git branch -M main
git remote add origin https://github.com/YOUR-ORG/visibility-analytics.git
git push -u origin main
```

Option B: **Use setup script** (automatic)
```powershell
cd visibility-analytics
./setup-repo.ps1 "https://github.com/YOUR-ORG/visibility-analytics.git"
```

### Step 3: Configure GitHub for Deployment

#### Add Branch Protection

1. Go to repository **Settings** → **Branches**
2. Click **Add rule** under "Branch protection rules"
3. Configure:
   - **Branch name pattern:** `main`
   - ✅ **Require pull request reviews:** 1
   - ✅ **Require status checks:** Enable after first push
   - ✅ **Dismiss stale reviews:** Enable
   - ✅ **Require branches to be up to date:** Enable
4. Save

#### Add Secrets for Deployment

1. Go to **Settings** → **Secrets and variables** → **Actions**
2. Click **New repository secret** and add:

```
CLOUDFLARE_API_TOKEN: <your-token-here>
CLOUDFLARE_ACCOUNT_ID: <your-account-id-here>
ANTHROPIC_API_KEY: <your-api-key-here>
EMAIL_API_KEY: <your-email-provider-key>
ADMIN_TOKEN: <your-secure-token>
```

### Step 4: Deploy to Cloudflare

#### Automatic (GitHub Actions)

```bash
# Simply push to main
git push origin main

# Watch deployment
# Go to repository → Actions tab
# Click on "Deploy to Cloudflare Workers" workflow
```

**Deployment happens automatically on every push to main!**

#### Manual (Local)

```powershell
# Configure wrangler
cd visibility-analytics
wrangler login

# Edit config/wrangler.toml with your settings
# Update .env with credentials

# Deploy
npm install
npm run deploy
```

### Step 5: Configure Cloudflare Worker

#### Set Secrets in Cloudflare

```bash
# Configure all credentials as secrets
wrangler secret put ANTHROPIC_API_KEY
# Enter your key, press Ctrl+D

wrangler secret put EMAIL_API_KEY
# Enter key...

wrangler secret put WEBMASTER_EMAIL
# Enter email...

# ... repeat for all secrets
```

Or use environment variables in `wrangler.toml`:

```toml
[env.production]
vars = {
  EMAIL_PROVIDER = "brevo"
  NOTIFY_EMAIL = "true"
  NOTIFICATION_FREQUENCY = "weekly"
}
```

#### Create KV Namespaces

```bash
# Create namespaces
wrangler kv:namespace create "ANALYTICS"
wrangler kv:namespace create "NOTIFICATIONS"
wrangler kv:namespace create "HISTORY"

# Update wrangler.toml with returned IDs
# [[kv_namespaces]]
# binding = "KV_ANALYTICS"
# id = "<returned-id>"
```

### Step 6: Verify Deployment

#### Check Worker Status

```bash
# View logs
wrangler tail

# Health check
curl https://analytics.clodo.dev/health

# Should return:
# {
#   "status": "healthy",
#   "service": "visibility-analytics",
#   "timestamp": "2026-01-31T..."
# }
```

#### Trigger Manual Execution

```bash
curl -X POST https://analytics.clodo.dev/trigger \
  -H "Authorization: Bearer YOUR_ADMIN_TOKEN" \
  -H "Content-Type: application/json"

# Should return:
# {
#   "success": true,
#   "message": "Analytics cycle triggered manually",
#   "timestamp": "..."
# }
```

#### Check Scheduled Job

```bash
# View recent executions
wrangler tail --format json | jq '.'

# Should see cron job logs every day at 9 AM UTC
# (or on your configured schedule)
```

## Repository Structure

```
visibility-analytics/
├── .github/
│   └── workflows/
│       ├── deploy.yml       ← Auto-deploys on push
│       └── test.yml         ← Scheduled tests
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
├── .env.example
├── .gitignore
├── package.json
├── setup-repo.ps1
├── setup-repo.sh
├── PRIVATE_REPO_SETUP.md
├── REFACTOR_SUMMARY.md
└── README.md
```

## CI/CD Pipeline

### What Happens on Push

```
git push origin main
    ↓
GitHub Actions triggered (.github/workflows/deploy.yml)
    ↓
1. Install dependencies (npm ci)
2. Lint code (npm run lint)
3. Run tests (npm run test)
    ↓
If all pass:
4. Build (npm run build)
5. Deploy to Cloudflare (npm run deploy)
    ↓
Worker updated globally in ~30 seconds
```

### View Workflow Runs

1. Go to repository → **Actions** tab
2. Click on workflow run to see details
3. View logs for each step

## Local Development

### Setup Local Environment

```powershell
# Clone the private repo
git clone https://github.com/YOUR-ORG/visibility-analytics.git
cd visibility-analytics

# Install dependencies
npm install

# Create local .env (never commit!)
cp .env.example .env

# Edit .env with YOUR credentials
notepad .env
```

### Develop Locally

```bash
# Start dev server
npm run dev

# In another terminal, test the endpoint
curl http://localhost:8788/health

# Tail logs
wrangler tail
```

### Push Changes

```bash
# Make changes, test locally
# ...

# Commit and push
git add .
git commit -m "Fix: notification formatting"
git push origin main

# Automatic deployment starts
# Check Actions tab to monitor
```

## Team Collaboration

### Add Team Members

1. Go to repository **Settings** → **Collaborators**
2. Click **Add people**
3. Search for GitHub username
4. Grant appropriate role:
   - **Admin** - Full access
   - **Maintain** - Deploy and manage
   - **Write** - Develop and test
   - **Read** - View only

### Code Review Process

For maximum safety:

1. Create feature branch: `git checkout -b feature/your-feature`
2. Make changes and push: `git push origin feature/your-feature`
3. Create Pull Request on GitHub
4. Team reviews code
5. Approve and merge to main
6. CI/CD automatically deploys

```bash
# Feature branch workflow
git checkout -b feature/improve-emails
# Make changes...
git push origin feature/improve-emails
# Create PR on GitHub UI
# After approval:
git checkout main
git merge feature/improve-emails
git push origin main
```

## Monitoring & Maintenance

### Regular Tasks

**Daily:**
```bash
wrangler tail          # Check for errors
```

**Weekly:**
```bash
wrangler analytics --since 7d    # View metrics
```

**Monthly:**
```bash
npm update              # Update dependencies
npm audit fix          # Fix vulnerabilities
git push origin        # Deploy updates
```

### View Logs

```bash
# Real-time logs
wrangler tail

# JSON format
wrangler tail --format json | jq '.'

# Filter by errors
wrangler tail --format json | jq 'select(.level == "error")'

# Export to file
wrangler tail > logs.txt
```

### Monitor Performance

```bash
# View analytics
wrangler analytics --since 7d --granularity hourly

# Worker stats
wrangler analytics worker-invocations
wrangler analytics worker-performance
```

## Troubleshooting

### "Authentication failed"

**Problem:** GitHub CLI login failed

**Solution:**
```bash
gh auth login
# Select GitHub.com
# Select HTTPS
# Paste personal access token
```

### "Permission denied: public key"

**Problem:** SSH keys not configured

**Solution:**
```bash
# Use HTTPS instead of SSH
git remote set-url origin https://github.com/YOUR-ORG/visibility-analytics.git
```

### Deployment failed in GitHub Actions

**Check:**
1. Go to repository → **Actions**
2. Click failing workflow
3. Check logs for specific error
4. Common issues:
   - Missing secrets (add to Settings → Secrets)
   - Invalid wrangler.toml
   - NPM install failed (check package.json)

**Fix and retry:**
```bash
# Fix locally, test
npm run build

# Commit and push
git push origin main

# Automatic redeploy
```

### Worker endpoint not responding

**Check:**
```bash
# Verify deployment
wrangler publish --dry-run

# Check KV namespaces
wrangler kv:namespace list

# View logs
wrangler tail
```

## Security Best Practices

✅ **Do:**
- Keep repository Private
- Never commit `.env` file
- Use GitHub secrets for credentials
- Enable branch protection on main
- Require PR reviews before merge
- Rotate API keys regularly
- Monitor access logs

❌ **Don't:**
- Share credentials in code
- Commit `.env` files
- Give unnecessary permissions to team members
- Use the same token for multiple services
- Ignore security warnings

## Deployment Checklist

- [ ] Repository created and private
- [ ] Code pushed to main branch
- [ ] GitHub secrets configured
- [ ] Branch protection enabled
- [ ] Cloudflare API token stored
- [ ] KV namespaces created
- [ ] wrangler.toml configured with correct IDs
- [ ] `.env.example` has all required variables
- [ ] `npm run deploy` successful
- [ ] `/health` endpoint responding
- [ ] Cron jobs showing in logs
- [ ] Notifications being sent
- [ ] Team members added as collaborators

## Next Steps

1. ✅ Create private repository on GitHub
2. ✅ Push visibility-analytics code
3. ✅ Configure GitHub secrets
4. ✅ Deploy to Cloudflare Workers
5. ✅ Set up notifications
6. ✅ Add team collaborators
7. ✅ Monitor in production

## Resources

- **GitHub:** https://github.com/YOUR-ORG/visibility-analytics
- **Cloudflare Docs:** https://developers.cloudflare.com/workers/
- **Wrangler CLI:** https://developers.cloudflare.com/workers/wrangler/
- **Setup Guide:** `docs/NOTIFICATION_SETUP.md`
- **Architecture:** `docs/ARCHITECTURE.md`

---

**Status:** ✅ Ready for Production

**Support:** Check logs with `wrangler tail` or review GitHub Actions workflow runs.
