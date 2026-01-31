# Visibility Analytics Worker Service

Automated weekly SEO recommendations delivered via Email, WhatsApp, and Slack. Built with Cloudflare Workers for global edge execution.

**Status:** ✅ Production-Ready | **Last Updated:** January 31, 2026

## 📚 Quick Start

**New to this?** Start here: [Notification Setup Guide](./docs/NOTIFICATION_SETUP.md)

**Already familiar?** Jump to: [Deployment Instructions](./docs/INTEGRATION.md)

## 🎯 What It Does

Every week (or daily), get AI-powered SEO recommendations delivered automatically:

```
✅ What's Working (Double Down)
- Blog ranking #2-3 for competitive keywords
- 45% higher engagement on technical docs
- CTR improved 12% this week

⚠️ What Needs Improvement (Act On)
- 5 pages with low CTR despite high impressions  
- Mobile load time degraded on /pricing
- Missing internal linking opportunities

💡 Quick Wins (Easy Fixes)
- Update 8 title tags (+15% CTR expected)
- Fix mobile CSS on product pages
- Add breadcrumb schema to posts
```

Delivered via:
- 📧 **Email** - Detailed HTML reports with action items
- 💬 **WhatsApp** - Quick mobile-friendly summaries
- 🔔 **Slack** - Threaded team notifications

## 🏗️ Architecture

### Data Flow

```
Scheduled Trigger (Daily/Weekly)
    ↓
Extract Data (GSC, Bing, Cloudflare)
    ↓
Consolidate (Multi-source merge)
    ↓
Analyze (AI recommendations)
    ↓
Notify (Email/WhatsApp/Slack)
    ↓
Archive (KV history)
```

### Key Components

| Component | Purpose | Status |
|-----------|---------|--------|
| **Extractors** | Pull data from Google, Bing, Cloudflare APIs | ✅ Ready |
| **Consolidator** | Merge multi-source data into unified structure | ✅ Ready |
| **AI Engine** | Generate recommendations (Anthropic/OpenAI) | ✅ Ready |
| **Notifications** | Format and send via Email/WhatsApp/Slack | ✅ Ready |
| **KV Storage** | Archive results and delivery history | ✅ Ready |

## 📊 Example Output

### Weekly Email Report

```
WEEKLY SEO & ANALYTICS RECOMMENDATIONS
Week of Jan 27 - Feb 02

📈 PERFORMANCE
• CTR: 3.4%  
• Avg Position: #5.2
• Trend: Increasing 📈

🚨 CRITICAL (Fix Now)
None - Great job!

⚠️ HIGH PRIORITY (This Week)
• Update title tags for 8 high-impression queries
  Action: Keyword "X" → "X + Long Tail"
  Expected: +15% CTR

• Optimize /pricing mobile load (200ms slow)
  Action: Minify CSS, enable Gzip
  Expected: Better mobile rankings

💡 QUICK WINS
→ 2 hour task, +15% CTR expected
→ 1 hour task, +8% engagement
→ 30 min task, improved mobile UX
```

## 🚀 Setup (5 Minutes)

### 1. Clone & Configure

```bash
cd visibility-analytics

# Copy environment template
cp .env.example .env.local

# Edit with your credentials
# - Google Search Console API key
# - Bing Webmaster API key  
# - Cloudflare API token
# - Email provider (Brevo/SendGrid/etc)
# - Webmaster contact emails
```

### 2. Install Dependencies

```bash
npm install
```

### 3. Deploy to Cloudflare

```bash
# Test locally
npm run dev

# Deploy to Cloudflare Workers
npm run deploy
```

### 4. Configure Notifications

See [Notification Setup Guide](./docs/NOTIFICATION_SETUP.md) for:
- Email (Brevo, SendGrid, Mailgun, Resend)
- WhatsApp (Twilio)
- Slack (Webhook or Bot)

### 5. Verify It Works

```bash
# Trigger manual execution
curl -X POST https://analytics.YOUR_DOMAIN/trigger \
  -H "Authorization: Bearer YOUR_ADMIN_TOKEN"
```

## 📁 Project Structure

```
visibility-analytics/
├── src/
│   ├── workers/              # Cloudflare Worker handlers
│   │   ├── index-notification.mjs   # Main scheduled job
│   │   └── extract.mjs              # Data extraction
│   │
│   ├── extractors/           # Data source connectors
│   │   ├── gsc.mjs           # Google Search Console
│   │   ├── bing.mjs          # Bing Webmaster
│   │   └── cloudflare.mjs    # Cloudflare Analytics
│   │
│   ├── consolidation/        # Data normalization
│   │   └── consolidator.mjs
│   │
│   ├── ai/                   # Recommendation engine
│   │   └── recommendation-engine.mjs
│   │
│   ├── notifications/        # Notification system
│   │   ├── email-formatter.js
│   │   ├── email-sender.js
│   │   ├── whatsapp-sender.js
│   │   ├── slack-sender.js
│   │   └── index.js          # Dispatcher
│   │
│   ├── storage/              # KV managers
│   │   ├── history-manager.js
│   │   └── contact-manager.js
│   │
│   └── types/                # TypeScript definitions (JSDoc)
│       ├── data-sources.js
│       ├── analysis.js
│       └── config.js
│
├── docs/
│   ├── NOTIFICATION_SETUP.md # Setup guide
│   ├── INTEGRATION.md        # Deployment
│   ├── ARCHITECTURE.md       # Technical deep-dive
│   └── VISUAL_GUIDES.md      # Diagrams
│
├── config/
│   └── wrangler.toml         # Cloudflare Worker config
│
└── .env.example              # Environment template
```

## 🔧 Configuration

### Email Providers

**Brevo (Recommended - Free tier available)**
```bash
EMAIL_PROVIDER=brevo
EMAIL_API_KEY=xxx
```

**SendGrid**
```bash
EMAIL_PROVIDER=sendgrid
EMAIL_API_KEY=xxx
```

**Mailgun**
```bash
EMAIL_PROVIDER=mailgun
EMAIL_API_KEY=xxx
```

### Notification Channels

Enable via environment variables:

```bash
NOTIFY_EMAIL=true        # Email reports
NOTIFY_WHATSAPP=true     # WhatsApp summaries
NOTIFY_SLACK=true        # Slack notifications
NOTIFICATION_FREQUENCY=weekly  # daily, weekly, biweekly
```

### Scheduling

Edit `config/wrangler.toml`:

```toml
# Daily at 9 AM UTC
[[triggers.crons]]
cron = "0 9 * * *"

# Weekly on Sunday 6 AM UTC
[[triggers.crons]]
cron = "0 6 * * 0"
```

## 📖 Documentation

- **[Notification Setup](./docs/NOTIFICATION_SETUP.md)** - Configure email, WhatsApp, Slack
- **[Integration Guide](./docs/INTEGRATION.md)** - Deploy and integrate
- **[Architecture](./docs/ARCHITECTURE.md)** - System design and patterns
- **[Visual Guides](./docs/VISUAL_GUIDES.md)** - Diagrams and flows

## 🛠️ Development

### Local Testing

```bash
# Install dependencies
npm install

# Start local dev server
npm run dev

# In another terminal, manually trigger
curl http://localhost:8788/trigger \
  -H "Authorization: Bearer test-token"
```

### View Logs

```bash
# Real-time logs from production
wrangler tail

# With JSON formatting
wrangler tail --format json | jq '.'
```

### Run Tests

```bash
npm run test
npm run test:watch
```

## 🌐 APIs Used

- **Google Search Console** - Search performance, top queries, CTR
- **Bing Webmaster Tools** - Bing search analytics
- **Cloudflare Analytics** - Traffic, performance, cache stats
- **Anthropic Claude** or **OpenAI GPT** - Recommendation generation

## 💡 Key Features

- ✅ **Automated Weekly Reports** - No manual work needed
- ✅ **AI-Powered Recommendations** - Context-aware suggestions
- ✅ **Multi-Channel Delivery** - Email, WhatsApp, Slack
- ✅ **Global Edge Execution** - Runs on Cloudflare Workers
- ✅ **Secure & Scalable** - No server infrastructure needed
- ✅ **Complete History** - Archive all reports and actions
- ✅ **Manual Triggers** - Run analysis on-demand
- ✅ **Customizable Frequency** - Daily, weekly, or bi-weekly

## 🚨 Troubleshooting

### Issue: No notifications being sent

**Check:**
1. Verify at least one NOTIFY_* is enabled
2. Confirm notification provider credentials
3. View logs: `wrangler tail`
4. Test manually: `curl /trigger`

### Issue: Data extraction failing

**Check:**
1. API credentials (GSC, Bing, Cloudflare)
2. API key permissions and quotas
3. Network/firewall blocking APIs
4. Check wrangler logs for errors

### Issue: AI recommendations not generating

**Check:**
1. ANTHROPIC_API_KEY or OPENAI_API_KEY set
2. API quota and billing status
3. Consolidated data has content
4. Check error logs for API errors

See full troubleshooting in [NOTIFICATION_SETUP.md](./docs/NOTIFICATION_SETUP.md)

## 📊 Performance

- **Execution:** 10-30 seconds per cycle
- **Cost:** ~$0.50/week (mostly email provider)
- **Reliability:** 99.9% uptime (Cloudflare)
- **Latency:** <100ms response time (global edge)

## 📝 License

MIT - See LICENSE file

## 🤝 Contributing

Contributions welcome! Please:

1. Fork the repository
2. Create a feature branch
3. Submit a pull request

---

**Ready?** Start with [Notification Setup Guide](./docs/NOTIFICATION_SETUP.md) or [Deployment Instructions](./docs/INTEGRATION.md).

**Questions?** Check [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) for technical details.
### 2. Configure Credentials
Copy and update `.env`:
```bash
cp .env.example .env
```

Fill in:
- **Google Search Console**: Client ID, Secret, Refresh Token
- **Bing Webmaster**: API Key
- **Cloudflare**: API Token, Account ID, Zone ID
- **AI Provider**: Anthropic or OpenAI API keys

### 3. Local Development
```bash
npm run dev
```

Starts local Worker on `http://localhost:8787`

### 4. Deploy
```bash
npm run deploy
```

Deploys to Cloudflare production environment

## 📁 Project Structure

```
visibility-analytics/
├── src/
│   ├── workers/
│   │   ├── index.mjs              # Main Worker handler
│   │   ├── extract.mjs            # Data extraction handler
│   │   ├── analyze.mjs            # AI analysis handler
│   │   └── api.mjs                # REST API routes
│   ├── extractors/
│   │   ├── gsc.mjs                # Google Search Console
│   │   ├── bing.mjs               # Bing Webmaster Tools
│   │   └── cloudflare.mjs         # Cloudflare Analytics
│   ├── consolidation/
│   │   ├── consolidator.mjs       # Data consolidation
│   │   ├── normalizer.mjs         # Data normalization
│   │   └── aggregator.mjs         # Metric aggregation
│   ├── ai/
│   │   ├── anthropic.mjs          # Anthropic integration
│   │   ├── openai.mjs             # OpenAI integration
│   │   └── prompts/               # AI prompt templates
│   ├── types/                     # TypeScript definitions
│   ├── utils/                     # Shared utilities
│   └── cli/                       # CLI tools
├── client/
│   ├── components/                # Dashboard UI components
│   └── utils/                     # Client utilities
├── config/
│   ├── wrangler.toml              # Wrangler config
│   └── schemas/                   # Config validation schemas
├── tests/                         # Test suites
├── docs/                          # Documentation
├── package.json                   # Dependencies
├── .env.example                   # Credentials template
└── generate-service.mjs           # Clodo service generator
```

## 🔄 Data Flow

### Extraction Cycle (Every 6 hours)
```
Scheduled Trigger
    ↓
Extract GSC Data → Extract Bing Data → Extract Cloudflare Data
    ↓
Consolidate Into Single Dataset
    ↓
Store in KV (analytics-consolidated-data)
    ↓
Trigger AI Analysis
```

### AI Analysis
```
Consolidated Data
    ↓
AI Prompt (Context + Current Metrics)
    ↓
Generate Recommendations
    ↓
Structure Results
    ↓
Store in KV (analytics-cache)
    ↓
Ready for Client Dashboard
```

### Client Request
```
Dashboard Load → Request Latest Data → Worker API
    ↓
Return Cached Recommendations + Metrics
    ↓
User Interacts → Filter/Drill-Down
    ↓
Local Processing → No Additional API Calls (until refresh)
```

## 🔐 Security

- **KV Encryption**: All sensitive data encrypted at rest in Cloudflare KV
- **API Keys**: Never exposed to client, only on Worker
- **CORS**: Restricted to clodo.dev domain
- **Authentication**: Optional API token validation for remote access
- **Rate Limiting**: Implemented per client to prevent abuse

## 📊 Recommendation Types

### Content
- Topics with declining search interest
- Pages with high bounce rates
- Content update opportunities
- Gap analysis vs competitors

### SEO
- Keywords with declining CTR
- Pages below target average position
- Internal linking improvements
- Schema markup recommendations

### Technical
- Page load performance issues
- Core Web Vitals problems
- Cache hit rate optimization
- CDN configuration suggestions

### Visual & UX
- Video recommendations for top pages
- Image optimization opportunities
- Mobile usability issues
- Interactive content suggestions

### Performance
- Cloudflare cache optimization
- Request optimization
- Bandwidth reduction strategies
- Global performance insights

### Messaging
- Title/meta optimization
- CTA improvements
- Messaging clarity based on search intent
- Conversion-focused recommendations

## 🛠️ Configuration

### Environment Variables (`.env`)

**Required:**
- `GOOGLE_SEARCH_CONSOLE_CLIENT_ID`
- `GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET`
- `GOOGLE_SEARCH_CONSOLE_REFRESH_TOKEN`
- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_ZONE_ID`
- `ANTHROPIC_API_KEY` (or `OPENAI_API_KEY`)

**Optional:**
- `BING_WEBMASTER_API_KEY` (for Bing integration)
- `AI_PROVIDER` (default: 'anthropic')
- `DEBUG` (default: false)

### Wrangler Configuration (`config/wrangler.toml`)

Key settings:
- **Scheduled**: Every 6 hours (`0 */6 * * *`)
- **KV Namespaces**: 3 namespaces for data, cache, config
- **Environments**: Development and production

## 🧪 Testing

```bash
# Run all tests
npm test

# Run with watch mode
npm test:watch

# Run specific test file
npm test tests/unit/consolidator.test.mjs
```

## 📝 API Endpoints

### GET `/api/latest`
Get the most recent consolidated data and recommendations.

**Response:**
```json
{
  "timestamp": "2024-01-31T12:00:00Z",
  "consolidated": {
    "summary": {...},
    "gsc": {...},
    "bing": {...},
    "cloudflare": {...}
  },
  "analysis": {
    "recommendations": [...],
    "insights": {...}
  }
}
```

### GET `/api/recommendations?type=content&priority=high`
Filter recommendations by type and priority.

### POST `/api/extract`
Trigger manual data extraction (admin only).

### GET `/api/health`
Health check endpoint.

## 🚀 Deployment

### Prerequisites
- Wrangler CLI installed (`npm install -g wrangler`)
- Cloudflare account with API token
- Google Search Console, Bing, and Cloudflare credentials

### Steps

1. **Configure credentials:**
   ```bash
   cp .env.example .env
   # Edit .env with your credentials
   ```

2. **Set Cloudflare credentials:**
   ```bash
   wrangler login
   ```

3. **Create KV namespaces:**
   ```bash
   wrangler kv:namespace create "analytics-consolidated-data"
   wrangler kv:namespace create "analytics-cache"
   wrangler kv:namespace create "analytics-config"
   ```

4. **Deploy:**
   ```bash
   npm run deploy
   ```

5. **Set environment variables in Cloudflare Dashboard:**
   - Pages > Functions > Environment Variables
   - Add all variables from `.env`

## 📚 Documentation

- [API Reference](./docs/API.md)
- [Data Schema](./docs/SCHEMA.md)
- [AI Prompts](./docs/AI_PROMPTS.md)
- [Integration Guide](./docs/INTEGRATION.md)
- [Troubleshooting](./docs/TROUBLESHOOTING.md)

## 🤝 Integration with clodo.dev

The dashboard component integrates with the main clodo.dev site:

```javascript
import { AnalyticsDashboard } from './visibility-analytics/client/components/Dashboard.jsx';

// In your page
<AnalyticsDashboard 
  workerUrl="https://analytics.clodo.dev"
  refreshInterval={3600000}
  theme="auto"
/>
```

## 📊 Monitoring

- **Logs**: View in Cloudflare Workers dashboard
- **Metrics**: Cloudflare analytics for Worker performance
- **Errors**: Stored in KV with timestamp for debugging
- **Health**: `/api/health` endpoint returns service status

## 🔄 Scheduled Extraction

Worker runs every 6 hours:
1. Check last successful extraction
2. Extract from each enabled source
3. Consolidate data
4. Run AI analysis
5. Cache results for 12 hours
6. Log results and errors

Manual trigger available via `/api/extract` endpoint.

## 🎓 Learning Resources

- [Clodo Framework Docs](https://clodo.dev/docs)
- [Cloudflare Workers Guide](https://developers.cloudflare.com/workers/)
- [KV Storage Docs](https://developers.cloudflare.com/workers/runtime-apis/kv/)
- [Anthropic API Reference](https://docs.anthropic.com/)

## 📄 License

MIT - See LICENSE file

## 🤝 Support

For issues or questions:
1. Check [Troubleshooting](./docs/TROUBLESHOOTING.md)
2. Review Cloudflare Workers logs
3. Open an issue on GitHub

---

**Built with Clodo Framework** | **Powered by Cloudflare Workers**
