# Documentation Index

> Navigation guide for visibility-analytics documentation.

---

## Root Documentation

| Document | Purpose |
|----------|---------|
| [README.md](./README.md) | Project overview, features, quick start |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | System design, directory structure, multi-site patterns, Shopify integration |
| [DEPLOYMENT.md](./DEPLOYMENT.md) | Full deployment guide: infrastructure, secrets, CI/CD, testing checklist |
| [OAUTH.md](./OAUTH.md) | OAuth architecture, setup, endpoints, client integration, troubleshooting |
| [IMPLEMENTATION.md](./IMPLEMENTATION.md) | Strategic assessment, resilience strategy, roadmap, remaining work |
| [SAFETY_HARDENING_EXECUTION_BOARD_2026-04-27.md](./SAFETY_HARDENING_EXECUTION_BOARD_2026-04-27.md) | 48-hour safety hardening execution board with phase gates |
| [DOCUMENTATION_INDEX.md](./DOCUMENTATION_INDEX.md) | This file — documentation navigation |

---

## Detailed Documentation (`docs/`)

| Document | Purpose |
|----------|---------|
| [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) | Deep system design & patterns |
| [docs/QUICKSTART.md](./docs/QUICKSTART.md) | 10-minute setup guide |
| [docs/INTEGRATION.md](./docs/INTEGRATION.md) | Production integration guide |
| [docs/NOTIFICATION_SETUP.md](./docs/NOTIFICATION_SETUP.md) | Email, WhatsApp, Slack setup |
| [docs/DATA_STRATEGY.md](./docs/DATA_STRATEGY.md) | Data pipeline & strategy |
| [docs/AI_ENGINE_INTEGRATION.md](./docs/AI_ENGINE_INTEGRATION.md) | AI engine reference |
| [docs/TESTING.md](./docs/TESTING.md) | Test documentation |
| [docs/SCHEMA_PIPELINE.md](./docs/SCHEMA_PIPELINE.md) | Schema pipeline |
| [docs/SITE_CONFIGURATION_TEMPLATE.md](./docs/SITE_CONFIGURATION_TEMPLATE.md) | Site config template |
| [docs/DOMAIN_CONTROL_AUTOMATION_EXPLAINER.md](./docs/DOMAIN_CONTROL_AUTOMATION_EXPLAINER.md) | Explains custom hostname, SSL, and branded email-domain automation |
| [docs/MULTI_TENANCY_ISOLATION_RESEARCH_TODO.md](./docs/MULTI_TENANCY_ISOLATION_RESEARCH_TODO.md) | Research-backed assessment of the 5 multi-tenancy/isolation prompts |
| [docs/WHITE_LABEL_PLATFORM_PROGRESS_2026-04-09.md](./docs/WHITE_LABEL_PLATFORM_PROGRESS_2026-04-09.md) | Progress snapshot for the white-label, domain-control, and tenancy hardening work |
| [docs/WHITE_LABEL_IMPLEMENTATION_BACKLOG.md](./docs/WHITE_LABEL_IMPLEMENTATION_BACKLOG.md) | Master execution backlog for the white-label, domain-control, and tenancy hardening program |

---

## Strategy Documents (`docs/strategy/`)

| Document | Purpose |
|----------|---------|
| [01_PRODUCT_ASSESSMENT.md](./docs/strategy/01_PRODUCT_ASSESSMENT.md) | Product assessment |
| [02_DEFENSIBILITY_AND_MOAT.md](./docs/strategy/02_DEFENSIBILITY_AND_MOAT.md) | Competitive moat |
| [03_PLATFORM_STRATEGY.md](./docs/strategy/03_PLATFORM_STRATEGY.md) | Platform strategy |
| [04_MASS_CUSTOMIZATION_ARCHITECTURE.md](./docs/strategy/04_MASS_CUSTOMIZATION_ARCHITECTURE.md) | Mass customization |
| [05_SHOPIFY_PRODUCT_ROADMAP.md](./docs/strategy/05_SHOPIFY_PRODUCT_ROADMAP.md) | Shopify roadmap |
| [06_IMPROVEMENT_RECORDS_SPEC.md](./docs/strategy/06_IMPROVEMENT_RECORDS_SPEC.md) | Improvement records |
| [07_REVENUE_AND_COMMERCIALIZATION.md](./docs/strategy/07_REVENUE_AND_COMMERCIALIZATION.md) | Revenue strategy |
| [08_TACTICAL_IMPLEMENTATION_CHECKLIST.md](./docs/strategy/08_TACTICAL_IMPLEMENTATION_CHECKLIST.md) | Implementation checklist |
| [09_IMPLEMENTATION_PLAN.md](./docs/strategy/09_IMPLEMENTATION_PLAN.md) | Implementation plan |
| [10_PRODUCTIZATION_MASTER_TODO.md](./docs/strategy/10_PRODUCTIZATION_MASTER_TODO.md) | Master TODO |

---

## Reading Paths

### "I want to deploy this right now"
1. [DEPLOYMENT.md](./DEPLOYMENT.md) — Full step-by-step guide

### "I need to understand the architecture"
1. [ARCHITECTURE.md](./ARCHITECTURE.md) — System overview + directory structure
2. [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — Deep dive

### "I need to set up OAuth"
1. [OAUTH.md](./OAUTH.md) — Setup, endpoints, troubleshooting

### "I need to configure notifications"
1. [docs/NOTIFICATION_SETUP.md](./docs/NOTIFICATION_SETUP.md) — Provider setup

### "I want to understand the roadmap"
1. [IMPLEMENTATION.md](./IMPLEMENTATION.md) — Strategic assessment + prioritized TODO

### "I need the current white-label / tenancy status"
1. [docs/WHITE_LABEL_PLATFORM_PROGRESS_2026-04-09.md](./docs/WHITE_LABEL_PLATFORM_PROGRESS_2026-04-09.md) — current progress snapshot
2. [docs/WHITE_LABEL_IMPLEMENTATION_BACKLOG.md](./docs/WHITE_LABEL_IMPLEMENTATION_BACKLOG.md) — prioritized execution plan and next coding targets
3. [docs/DOMAIN_CONTROL_AUTOMATION_EXPLAINER.md](./docs/DOMAIN_CONTROL_AUTOMATION_EXPLAINER.md) — domain automation constraints and architecture
4. [docs/MULTI_TENANCY_ISOLATION_RESEARCH_TODO.md](./docs/MULTI_TENANCY_ISOLATION_RESEARCH_TODO.md) — research findings and implementation TODOs

---

## Quick Commands

```bash
# Deploy
npm run deploy

# Run tests
npm test

# Live logs
npx wrangler tail --config config/wrangler.toml

# Health check
curl https://visibility.clodo.dev/health

# OAuth diagnostics
curl -H "Authorization: Bearer $ADMIN_TOKEN" \
  https://visibility.clodo.dev/admin/oauth/diagnostics

# Manual trigger
curl -X POST https://visibility.clodo.dev/trigger \
  -H "Authorization: Bearer $ADMIN_TOKEN"
```
- [ ] Cloudflare API token created

### During Deployment ✓
- [ ] Ran setup script successfully
- [ ] Code pushed to main branch
- [ ] GitHub secrets configured (5 items)
- [ ] wrangler.toml updated with KV IDs
- [ ] npm run deploy successful

### After Deployment ✓
- [ ] Health endpoint responding
- [ ] Cron jobs in logs
- [ ] Notification provider configured
- [ ] Test notification received
- [ ] Team members added as collaborators

## 🏆 Key Features

✅ **Automated** - Daily/weekly automatic execution  
✅ **Multi-channel** - Email, WhatsApp, Slack  
✅ **AI-powered** - 6 AI providers (Claude, OpenAI, Gemini, Mistral, DeepSeek, Cloudflare)  
✅ **Visibility Cockpit** - 4-tab dashboard (Pulse, Action, Explore, AI)  
✅ **Feedback Loop** - 7/14/28-day impact measurement after task completion  
✅ **56 Test Files** - 1,099 tests passing  
✅ **Scalable** - Cloudflare Workers global distribution  
✅ **Serverless** - No infrastructure to manage  
✅ **Private** - Secure GitHub repository  
✅ **CI/CD** - Automatic deployment on push  

## 📞 Support

**If you get stuck:**

1. Check the relevant documentation file
2. Review troubleshooting section in PRIVATE_REPO_DEPLOYMENT.md
3. Check GitHub Actions logs
4. Review wrangler logs: `wrangler tail`

**Common issues:**

- **"Can't push to main"** → PR required (branch protection enabled)
- **"Deployment failed"** → Check GitHub Actions logs
- **"No notifications"** → Verify secrets in GitHub Settings
- **"Worker not responding"** → Run `wrangler tail` to debug

## 📊 Documentation Stats

| Category | Files | Pages | Total Read Time |
|----------|-------|-------|-----------------|
| **Setup & Deploy** | 3 | 45 | 45 min |
| **Configuration** | 4 | 35 | 35 min |
| **Architecture** | 2 | 25 | 15 min |
| **Audit & Tracking** | 3 | 50 | 45 min |
| **Reference** | 2 | 20 | 15 min |
| **Total** | 14 | 175 | 155 min |

**Quick paths available** (30-60 min depending on needs)

## 🎓 Learning Resources

### External Resources
- **Cloudflare Workers:** https://developers.cloudflare.com/workers/
- **Wrangler CLI:** https://developers.cloudflare.com/workers/wrangler/
- **GitHub Actions:** https://docs.github.com/en/actions
- **Anthropic Claude:** https://docs.anthropic.com/
- **Notification Providers:**
  - Brevo: https://www.brevo.com/
  - SendGrid: https://sendgrid.com/
  - Twilio: https://www.twilio.com/
  - Slack: https://api.slack.com/

## ✨ What You'll Get

After completing this setup, you'll have:

✅ Private GitHub repository  
✅ Automated Cloudflare Worker deployment  
✅ AI-powered SEO recommendation engine  
✅ Multi-channel notification system  
✅ Execution history and reporting  
✅ Team collaboration setup  
✅ CI/CD pipeline  
✅ Production-grade monitoring  

## 🚀 Ready?

**Start here:** [QUICK_START_PRIVATE_REPO.md](./QUICK_START_PRIVATE_REPO.md)

---

**Last Updated:** February 14, 2026  
**Status:** ✅ Production-Ready  
**Version:** 3.0.0 (Visibility Cockpit + Feedback Loop)
