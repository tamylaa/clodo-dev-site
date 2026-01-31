# Private Repository Setup - Quick Summary

**Complete guide to deploying visibility-analytics as a private GitHub repository**

## 📋 Quick Reference

| Step | Action | Time | Status |
|------|--------|------|--------|
| 1 | Create GitHub repo | 2 min | ✅ Doc ready |
| 2 | Push code to main | 5 min | ✅ Scripts ready |
| 3 | Add GitHub secrets | 5 min | ✅ Doc ready |
| 4 | Deploy Worker | 5 min | ✅ CI/CD ready |
| 5 | Configure notifications | 10 min | ✅ Doc ready |
| **Total** | **End-to-end setup** | **~30 min** | ✅ Ready |

## 🚀 Get Started

### Complete Setup in 30 Minutes

```powershell
# Step 1: Create repository
# Go to https://github.com/new
# - Name: visibility-analytics
# - Visibility: Private
# - Create

# Step 2: Initialize local repo
cd g:\coding\clodo-dev-site\visibility-analytics
./setup-repo.ps1 "https://github.com/YOUR-ORG/visibility-analytics.git"

# Step 3: Push code
git branch -M main
git push -u origin main

# Step 4: Add GitHub secrets
# Go to repository Settings → Secrets → Add:
# - CLOUDFLARE_API_TOKEN
# - CLOUDFLARE_ACCOUNT_ID
# - ANTHROPIC_API_KEY
# - EMAIL_API_KEY

# Step 5: Deploy
# Push to main triggers automatic deployment
# Watch: Repository → Actions tab

# Step 6: Verify
curl https://analytics.clodo.dev/health
```

## 📚 Documentation Files

Created for you in `visibility-analytics/`:

| File | Purpose | Read Time |
|------|---------|-----------|
| **PRIVATE_REPO_SETUP.md** | Step-by-step GitHub setup | 5 min |
| **PRIVATE_REPO_DEPLOYMENT.md** | Complete deployment guide | 15 min |
| **NOTIFICATION_SETUP.md** | Email/WhatsApp/Slack config | 10 min |
| **REFACTOR_SUMMARY.md** | Architecture changes | 5 min |

## ✅ What's Prepared

### Setup Scripts
- ✅ `setup-repo.ps1` - PowerShell setup
- ✅ `setup-repo.sh` - Bash setup
- ✅ `.gitignore` - Git configuration
- ✅ `.gitattributes` - Line endings

### CI/CD Workflows
- ✅ `.github/workflows/deploy.yml` - Auto-deploy on push
- ✅ `.github/workflows/test.yml` - Scheduled tests

### Configuration
- ✅ `config/wrangler.toml` - Worker config
- ✅ `.env.example` - Credentials template
- ✅ `package.json` - Dependencies

### Source Code (Ready)
- ✅ `src/workers/` - Cloudflare handlers
- ✅ `src/extractors/` - Data collection
- ✅ `src/consolidation/` - Data merging
- ✅ `src/ai/` - Recommendations
- ✅ `src/notifications/` - Email/WhatsApp/Slack
- ✅ `src/storage/` - KV managers

## 🔑 GitHub Secrets You'll Need

Before first deployment, add these secrets to GitHub:

```
CLOUDFLARE_API_TOKEN          ← Your Cloudflare API token
CLOUDFLARE_ACCOUNT_ID         ← Your Cloudflare account ID
ANTHROPIC_API_KEY             ← Your Anthropic/OpenAI key
EMAIL_API_KEY                 ← Your email provider key (Brevo, SendGrid, etc)
ADMIN_TOKEN                   ← Your secure admin token
```

**How to add secrets:**
1. Go to repository → Settings → Secrets and variables → Actions
2. Click "New repository secret"
3. Enter name and value
4. Repeat for all 5 secrets

## 🌍 Production Endpoints

After deployment:

```
Health check:
GET https://analytics.clodo.dev/health

Manual trigger (admin only):
POST https://analytics.clodo.dev/trigger
Header: Authorization: Bearer YOUR_ADMIN_TOKEN

Automatic triggers:
- Daily at 9 AM UTC (cron: 0 9 * * *)
- Weekly Sunday 6 AM UTC (cron: 0 6 * * 0)
```

## 🎯 Local vs Production

### Local (scripts/analytics/)
- For testing and development
- Run manually with Node.js
- No automatic execution
- Files only (no notifications)
- **Keep in clodo-dev-site repo**

### Production (visibility-analytics/)
- Deployed to Cloudflare Workers
- Automatic daily/weekly execution
- Email, WhatsApp, Slack notifications
- Global edge servers
- **Private GitHub repository**

## 📊 Architecture

```
┌─────────────────────────────────────┐
│     clodo-dev-site (Main Repo)      │
├─────────────────────────────────────┤
│                                     │
│  scripts/analytics/ (LOCAL DEV)     │
│  └─ For testing & reference         │
│                                     │
│  .github/                           │
│  └─ Website CI/CD                   │
│                                     │
│  src/, public/, etc.                │
│  └─ Website code                    │
│                                     │
└─────────────────────────────────────┘
                  ↕
      ┌───────────────────────┐
      │   Git Submodule or    │
      │   Reference Link      │
      └───────────────────────┘
                  ↕
┌─────────────────────────────────────┐
│   visibility-analytics              │
│   (PRIVATE GitHub Repository)       │
├─────────────────────────────────────┤
│                                     │
│  CI/CD:  Deploy on every push       │
│  Runtime: Cloudflare Workers        │
│  Schedule: Daily/Weekly             │
│  Output: Email, WhatsApp, Slack     │
│                                     │
└─────────────────────────────────────┘
```

## 🔄 Development Workflow

### Local Development

```bash
# 1. Make changes in local folder
cd g:\coding\clodo-dev-site\visibility-analytics
# Edit files...

# 2. Test locally
npm run dev
curl http://localhost:8788/health

# 3. Commit and push
git add .
git commit -m "feat: improve notification formatting"
git push origin main

# 4. Automatic deployment
# GitHub Actions runs tests and deploys
# Check Actions tab for progress
```

### Code Review Process (Team)

```bash
# 1. Create feature branch
git checkout -b feature/new-feature

# 2. Push and create PR
git push origin feature/new-feature
# Create Pull Request on GitHub

# 3. Team reviews
# Someone reviews code
# Required: 1 approval

# 4. Merge and deploy
git merge main
git push origin main
# Automatic deployment
```

## 📈 Monitoring

### View Logs

```bash
# Real-time logs
wrangler tail

# Filter errors
wrangler tail --format json | jq 'select(.level == "error")'

# Export to file
wrangler tail > logs.txt
```

### GitHub Actions Dashboard

1. Go to repository → Actions
2. Click on workflow run
3. View step-by-step logs
4. See deployment status

### Cloudflare Dashboard

1. Go to https://dash.cloudflare.com
2. Select account → Workers
3. Click visibility-analytics
4. View metrics and logs

## 🛡️ Security Checklist

- [ ] Repository is Private
- [ ] GitHub secrets configured (5 items)
- [ ] Branch protection enabled on main
- [ ] Admin token is secure
- [ ] API keys not in code/docs
- [ ] Team members have minimal required permissions
- [ ] Secrets never logged or visible

## 🚨 Troubleshooting

**Deployment fails?**
→ Check GitHub Actions logs

**Notifications not sending?**
→ Check credentials in GitHub secrets

**Worker not responding?**
→ Run `wrangler tail` to see logs

**Can't push to main?**
→ Requires PR with approval (branch protection)

See `PRIVATE_REPO_DEPLOYMENT.md` for detailed troubleshooting.

## ⏱️ Next Steps

1. **Now:** Read `PRIVATE_REPO_SETUP.md` (5 min)
2. **Next:** Create GitHub repository (2 min)
3. **Then:** Run setup script (5 min)
4. **Finally:** Configure and deploy (10 min)

**Total time:** ~30 minutes from start to production

## 📞 Support

**Questions?** Check these files in order:

1. `PRIVATE_REPO_SETUP.md` - GitHub setup
2. `PRIVATE_REPO_DEPLOYMENT.md` - Deployment process
3. `NOTIFICATION_SETUP.md` - Notifications
4. `docs/ARCHITECTURE.md` - Technical details

---

## Summary

✅ **visibility-analytics is ready for private repository deployment**

All scripts, documentation, and CI/CD workflows are prepared. You can now:

1. Create a private GitHub repository
2. Push the code
3. Configure secrets
4. Deploy to Cloudflare Workers
5. Receive automated weekly notifications

**Estimated setup time:** 30 minutes  
**Estimated deployment:** 5 minutes  
**Status:** Production-Ready ✅

