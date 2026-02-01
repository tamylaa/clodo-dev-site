# 🔄 Site Configuration Template

## Overview

This guide helps you configure `visibility-analytics` for **any website**. The system is designed to be **100% reusable** across different sites with minimal configuration changes.

## ✅ What's Already Generic

- **Data Extractors**: GSC, Bing, Cloudflare - all configurable via environment variables
- **AI Engine**: Works with any site's data, generates contextual recommendations
- **Notification System**: Email, WhatsApp, Slack - fully configurable
- **Storage**: KV namespaces are generic and account-independent
- **Scheduling**: Cron jobs work the same for any site

## 🔧 Site-Specific Configuration Required

### 1. Environment Variables (.env)

```bash
# Copy .env.example to .env and configure:

# Site Information
SITE_URL=https://your-site.com
SITE_NAME=Your Site Name
SITE_DESCRIPTION=Brief description

# API Credentials (get from respective services)
GOOGLE_SEARCH_CONSOLE_CLIENT_ID=...
GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET=...
BING_WEBMASTER_API_KEY=...
CLOUDFLARE_API_TOKEN=...
CLOUDFLARE_ACCOUNT_ID=...
CLOUDFLARE_ZONE_ID=...

# AI Provider
ANTHROPIC_API_KEY=...  # or OPENAI_API_KEY

# Notification Contacts
WEBMASTER_EMAIL=webmaster@your-site.com
WEBMASTER_WHATSAPP=whatsapp:+1234567890
SLACK_WEBHOOK_URL=...
EMAIL_API_KEY=...
```

### 2. Cloudflare Worker Routes (config/wrangler.toml)

```toml
[env.production]
name = "visibility-analytics-prod"
routes = [
  { pattern = "analytics.your-site.com/*", zone_name = "your-site.com" }
]
```

### 3. GitHub Secrets (for CI/CD)

Add these to your repository secrets:
- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`
- `ANTHROPIC_API_KEY` (or `OPENAI_API_KEY`)
- `EMAIL_API_KEY`
- `ADMIN_TOKEN`

## 🚀 Deployment Steps for New Site

### Step 1: Fork/Clone Repository
```bash
git clone https://github.com/your-org/visibility-analytics.git
cd visibility-analytics
```

### Step 2: Configure Environment
```bash
cp .env.example .env
# Edit .env with your site-specific values
```

### Step 3: Configure Cloudflare Routes
```bash
# Edit config/wrangler.toml
# Uncomment and modify the routes section for your domain
```

### Step 4: Deploy
```bash
npm install
npm run deploy
```

## 📊 Data Sources Configuration

### Google Search Console
1. Go to [Google Cloud Console](https://console.cloud.google.com)
2. Create OAuth 2.0 credentials
3. Add your site URL to GSC property
4. Get refresh token using OAuth flow

### Bing Webmaster Tools
1. Go to [Bing Webmaster Tools](https://www.bing.com/webmasters)
2. Add your site
3. Get API key from settings

### Cloudflare Analytics
1. Go to [Cloudflare Dashboard](https://dash.cloudflare.com)
2. Get API token with Zone Analytics Read permission
3. Get Account ID and Zone ID from domain settings

## 📧 Notification Setup

### Email Providers
Choose one and configure:
- **Brevo**: Get API key from [brevo.com](https://brevo.com)
- **SendGrid**: Get API key from [sendgrid.com](https://sendgrid.com)
- **Mailgun**: Get API key from [mailgun.com](https://mailgun.com)
- **Resend**: Get API key from [resend.com](https://resend.com)

### WhatsApp (Optional)
1. Get Twilio account at [twilio.com](https://twilio.com)
2. Purchase WhatsApp-enabled number
3. Configure webhook URL

### Slack (Optional)
1. Create Slack app at [api.slack.com](https://api.slack.com)
2. Add webhook URL to incoming webhooks
3. Configure channel and permissions

## 🔄 Reusability Verification

After configuration, your site should receive:
- **Daily traffic reports** (9 AM UTC)
- **Weekly SEO recommendations** (Sunday 6 AM UTC)
- **AI-powered insights** based on your specific data
- **Notifications** via your configured channels

## 🎯 Expected Output

The system will analyze:
- Search console data (queries, clicks, impressions)
- Website traffic patterns
- Content performance
- Technical SEO issues
- Competitive insights

And generate recommendations like:
- "Optimize for high-volume queries: 'keyword1', 'keyword2'"
- "Fix broken internal links on /page-url"
- "Improve page speed for mobile users"
- "Add structured data for better rich snippets"

## 🆘 Troubleshooting

### Common Issues:
1. **"No data extracted"**: Check API credentials and permissions
2. **"AI analysis failed"**: Verify Anthropic/OpenAI API key
3. **"Notifications not sent"**: Check email provider configuration
4. **"Worker deployment failed"**: Verify Cloudflare account permissions

### Logs:
Check Cloudflare Workers logs in dashboard for detailed error messages.

## 📈 Scaling

The system is designed to handle:
- **Multiple sites**: Deploy separate workers per site
- **High traffic**: Serverless scaling via Cloudflare
- **Large datasets**: Efficient KV storage with TTL
- **Custom integrations**: Extensible extractor architecture

---

**Status**: ✅ **100% Reusable** - Just change the configuration!</content>
<parameter name="filePath">g:\coding\clodo-dev-site\visibility-analytics\SITE_CONFIGURATION_TEMPLATE.md