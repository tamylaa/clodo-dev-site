# Notification Setup Guide

## Overview

Visibility Analytics is now an **automated notification system** that sends weekly SEO recommendations to your webmaster team via **Email**, **WhatsApp**, and **Slack**.

## What You'll Receive

Every week (configurable frequency), your team receives:

- **📊 Performance Metrics**: CTR, average position, traffic trend
- **🚨 Critical Issues**: Act-now problems with immediate impact
- **⚠️ High Priority Items**: This week's top action items  
- **💡 Quick Wins**: Low-effort, high-impact recommendations
- **📋 Detailed Actions**: Step-by-step implementation guides

## Setup

### 1. Email Notifications (Recommended)

#### Using Brevo (formerly Sendinblue)

```bash
# .env or Cloudflare environment variables
EMAIL_PROVIDER=brevo
EMAIL_API_KEY=xxxxxxxxxxx
WEBMASTER_EMAIL=webmaster@yoursite.com
NOTIFY_EMAIL=true
```

**Sign up:** https://www.brevo.com/

#### Using SendGrid

```bash
EMAIL_PROVIDER=sendgrid
EMAIL_API_KEY=xxxxxxxxxxx
WEBMASTER_EMAIL=webmaster@yoursite.com
NOTIFY_EMAIL=true
```

**Sign up:** https://sendgrid.com/

#### Using Mailgun

```bash
EMAIL_PROVIDER=mailgun
EMAIL_API_KEY=xxxxxxxxxxx
WEBMASTER_EMAIL=webmaster@yoursite.com
NOTIFY_EMAIL=true
```

**Sign up:** https://www.mailgun.com/

### 2. WhatsApp Notifications

Using **Twilio WhatsApp API**:

```bash
# Twilio credentials
TWILIO_ACCOUNT_SID=ACxxxxxxxxxxxxxxxx
TWILIO_AUTH_TOKEN=xxxxxxxxxxxxxxxxxxx
TWILIO_WHATSAPP_NUMBER=whatsapp:+14155552671

# Webmaster contact (must have WhatsApp)
WEBMASTER_WHATSAPP=whatsapp:+1234567890
NOTIFY_WHATSAPP=true
```

**Sign up:** https://www.twilio.com/en-us/messaging/whatsapp

### 3. Slack Notifications

#### Option A: Incoming Webhook (Simple)

```bash
SLACK_WEBHOOK_URL=https://hooks.slack.com/services/YOUR/WEBHOOK/URL
SLACK_CHANNEL=#analytics
NOTIFY_SLACK=true
```

**Create webhook:** https://api.slack.com/messaging/webhooks

#### Option B: Slack App with Bot Token

```bash
SLACK_BOT_TOKEN=xoxb-xxxxxxxxxxxx
SLACK_CHANNEL=#analytics
NOTIFY_SLACK=true
```

## Configuration

### Notification Frequency

```bash
# Weekly (default)
NOTIFICATION_FREQUENCY=weekly

# Daily
NOTIFICATION_FREQUENCY=daily

# Bi-weekly
NOTIFICATION_FREQUENCY=biweekly
```

### Scheduled Execution

Edit `config/wrangler.toml`:

```toml
# Daily at 9 AM UTC
[[triggers.crons]]
cron = "0 9 * * *"

# Weekly on Sunday at 6 AM UTC
[[triggers.crons]]
cron = "0 6 * * 0"
```

### Multiple Recipients

#### Multiple Email Addresses

```bash
WEBMASTER_EMAIL=admin@example.com,seo-team@example.com,marketing@example.com
```

#### Multiple Slack Channels

```bash
SLACK_CHANNELS=#analytics,#seo,#marketing
```

#### Multiple WhatsApp Numbers

```bash
WEBMASTER_WHATSAPP=whatsapp:+11234567890,whatsapp:+14155552671
```

## Testing

### Send Test Notification

```bash
curl -X POST https://visibility.clodo.dev/trigger \
  -H "Authorization: Bearer YOUR_ADMIN_TOKEN" \
  -H "Content-Type: application/json"
```

### Manual Local Testing

```bash
npm install
npm run dev

# In another terminal
curl http://localhost:8788/trigger \
  -H "Authorization: Bearer test-token"
```

## Example Notifications

### Email

```
WEEKLY SEO & ANALYTICS RECOMMENDATIONS
Week of 2026-01-27 to 2026-02-02

CURRENT PERFORMANCE
-------------------
Top Performing Pages: /blog/cloudflare-workers, /docs/api
Average CTR: 3.4%
Average Position: #5.2
Traffic Trend: 📈 Increasing

CRITICAL ISSUES (ACT IMMEDIATELY)
- None - Great job maintaining site health!

HIGH PRIORITY (THIS WEEK)
- Update title tags for 8 high-impression queries
- Optimize mobile load time on /pricing page
- Add internal links from high-performers to low-CTR pages

QUICK WINS THIS WEEK
→ Update title tag: "Cloudflare Workers Guide" → "Complete Cloudflare Workers Tutorial 2026"
→ Fix mobile CSS on product pages (affects 3K visitors)
→ Add breadcrumb schema to blog posts
```

### WhatsApp

```
📊 Weekly SEO Report

📈 Performance
CTR: 3.4% | Position: #5.2
Trend: 📈 Increasing

⚠️ High Priority
• Update title tags for 8 high-impression queries
• Optimize mobile load time on /pricing

👉 Check email for full details & action items
```

### Slack

```
📊 Weekly SEO Recommendations

📈 Current Metrics
CTR: 3.4% | Avg Position: #5.2 | Trend: 📈 Increasing

⚠️ High Priority (8 items)
• Update title tags for high-impression queries
• Optimize mobile load time on /pricing
• Improve internal linking strategy

+5 more high priority items

💡 Check your email for detailed recommendations and action items.
```

## Troubleshooting

### Email not sending

1. Verify API key is correct
2. Check WEBMASTER_EMAIL is valid
3. Confirm EMAIL_PROVIDER is set
4. Test with: `curl https://visibility.clodo.dev/trigger`

### WhatsApp not working

1. Verify Twilio credentials
2. Recipient must have WhatsApp account
3. Phone format: `whatsapp:+1234567890`
4. Twilio account must be in good standing

### Slack notifications failing

1. Test webhook URL in browser
2. Verify channel exists and bot has permissions
3. Check SLACK_WEBHOOK_URL format

### No notifications sent

1. Check wrangler.toml cron schedule
2. Verify at least one NOTIFY_* is enabled
3. Check cloudflare worker logs: `wrangler tail`
4. Test manual trigger with admin token

## Architecture

```
Scheduled Cron Job (Daily/Weekly)
    ↓
Extract (GSC, Bing, Cloudflare)
    ↓
Consolidate (Merge & normalize)
    ↓
Analyze (AI recommendations)
    ↓
Dispatch (Email, WhatsApp, Slack)
    ↓
Store (KV history)
```

## Performance

- **Execution Time**: ~10-30 seconds per cycle
- **Data Retention**: 90 days (configurable)
- **Cost**: Minimal (Cloudflare Workers + email provider)
- **Reliability**: 99.9% uptime (Cloudflare infrastructure)

## Next Steps

1. ✅ Deploy visibility-analytics to Cloudflare Workers
2. ✅ Set up notification provider (Email/WhatsApp/Slack)
3. ✅ Configure .env with credentials
4. ✅ Test with `/trigger` endpoint
5. ✅ Verify weekly notifications arrive

---

For support, see [TROUBLESHOOTING.md](./TROUBLESHOOTING.md) or check logs:

```bash
wrangler tail --format json | jq '.'
```
