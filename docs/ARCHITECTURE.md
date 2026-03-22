# Architecture

## 1. System Overview

Visibility Analytics is an AI-powered SEO analytics and recommendation system built on Cloudflare Workers (with an optional Shopify embedded app front-end).
It ingests multi-source signals (GSC, Bing, Cloudflare Analytics, PageSpeed, backlinks, content signals), consolidates and normalizes them, runs AI/deterministic analytics and recommendation scoring, and provides a 4-tab cockpit + multi-channel notification workflow for growth and operations teams.

## 2. Data Flow

1. Data ingestion from upstream sources:
   - `src/extractors/gsc.mjs`, `.../bing.mjs`, `.../cloudflare.mjs`, `.../pagespeed.mjs`, `.../backlinks.mjs`, `.../content-analyzer.mjs`, etc.
   - Scheduled sync and/or on-demand refresh in worker routes (`src/workers/*`).
2. Normalization/consolidation:
   - `src/consolidation/consolidator.mjs` builds unified records; pulls in auditing, page signal ratios, and content health.
   - Result writes to Cloudflare KV / D1 via `src/storage/` / `src/database/` modules.
3. AI analysis and recommendations:
   - `src/ai/*` orchestrates provider selection and prompt creation via `ai-engine-client.mjs` and `prompt-builder.mjs`.
   - Produces intents, anomalies, forecasts, content briefs, and prioritization scores.
4. Presentation and persistence:
   - `src/visualization/` and `src/workers/index-notification.mjs` serve the cockpit UI and API endpoints.
   - Notifications via `src/notifications/*`; metric feedback in `src/feedback/*` for 7/14/28-day loops.
5. Output and lifecycle:
   - User action triggers new runs; feedback updates opportunity state.
   - Backfill/historical jobs via scheduled tasks and `src/workflows/*` (if present).

## 3. Key Modules

- `src/workers/`: entry points and API routes (most critical, highest coupling). Routes: `/api/*`, `/cockpit`, `/health`, `/trigger`, etc.
- `src/extractors/`: source connectors (GSC, Bing, Cloudflare, PageSpeed, backlink, content). Must be guarded for API rate limits.
- `src/consolidation/`: core data merge/normalize pipeline.
- `src/ai/`: orchestrates Claude/OpenAI/Gemini/Mistral/DeepSeek/Cloudflare AI, config routing, prompt ops, model selection.
- `src/analysis/`: quality scoring, clustering, opportunity detection, trend analytics.
- `src/feedback/`: 7/14/28-day impact loop, quality adaptations, anomaly logic.
- `src/storage/` + `src/database/`: persistence (KV/D1), key names, TTL semantics.
- `src/oauth/`: OAuth token lifecycle, encrypted session token storage, Google/Shopify auth flows.
- `src/notifications/`: email, WhatsApp, Slack message formatting + dispatch + retry.
- `src/visualization/`: dashboard SSR renderer, UI component views, client-side hydration.
- `shopify-app/`: optional embedded Shopify app worker with billing+shop session router.
- `src/platform*/`: platform-specific API/usage tracking and multi-tenant adaptation.

## 4. External Dependencies

- AI Providers:
  - Claude (`@anthropic-ai/sdk`) via `AI_ENGINE_TOKEN` / env var.
  - OpenAI (`openai`), Google Gemini (`GOOGLE_AI_API_KEY`), Mistral (`MISTRAL_API_KEY`), DeepSeek (`DEEPSEEK_API_KEY`), Cloudflare Workers AI.
- Data sources: Google Search Console, Bing Webmaster APIs, Cloudflare GraphQL, PageSpeed Insights, backlinks providers.
- Notification engines: SendGrid/Brevo/Mailgun/Resend email, Twilio WhatsApp, Slack webhooks/bots.
- Datastore: Cloudflare KV (`KV_*` namespaces), Cloudflare D1 (SQL migrations), R2 for snapshots, possibly D1 + KV for tenant state.
- Authentication: Google OAuth, Shopify OAuth, JWT/bearer tokens (`AI_ENGINE_TOKEN`).
- Runtime and toolchain: Cloudflare Workers, Wrangler CLI, Node >= 18, TypeScript, ESLint, Prettier, Vitest, Playwright.

## 5. Known Sharp Edges

- AI provider failover logic in `src/ai/` is complex and sensitive to API changes, costs, token limits, and prompt drift.
- Data normalization in `src/consolidation/` + `src/analysis/` contains transformation heuristics that can break silently when input schema changes.
- `src/workers/index-notification.mjs` as router + scheduled job has wide impact; bug here is cross-cutting.
- OAuth session/token management in `src/oauth/` and `shopify-app/` is security-critical; incorrect key storage or algorithm drift risks account compromise.
- D1 schema migrations (`migrations/`) and query code in `src/database/` have destructive potential in production.
- Notification retry and error handling in `src/notifications/` is fragile when external services are rate-limited or unavailable.
- Stored KV key patterns across modules (`src/storage/`, `src/platforms/`) are implicit contract points and can break cache and isolation.
- Test coverage gaps likely in `src/analysis/`, `src/consolidation/`, and cross-worker service bindings.

## 6. What NOT to touch without a human review

- Any hub in `src/workers/` routing (index, api routes, scheduled tasks).
- `src/ai/*` provider client, ranking engine, provider fallback policies.
- `src/consolidation/*`, `src/analysis/*`, and `src/feedback/*` scoring/metric logic.
- `src/database/*` and `migrations/*` schema/data migration queries.
- OAuth and session flows in `src/oauth/*` and `shopify-app/*`.
- Notification channel dispatch in `src/notifications/*`.
- `src/storage/*` key naming, TTL semantics, and storage partitioning.
- `config/wrangler.toml` and other deployment configs affecting env and bindings.
- `.gitignore` rules regarding secrets, plus check in `google secrets/` policy.


### 1. **Separation of Concerns**
- **Server-side (Worker):** Data extraction, consolidation, AI analysis
- **Client-side (Browser):** Visualization, filtering, interactivity
- **Data layer (KV):** Caching, persistence, reusability

### 2. **Scalability**
- Cloudflare edge network for global distribution
- KV storage for unlimited data access
- Scheduled processing prevents request timeouts
- Caching strategy minimizes API calls

### 3. **Security**
- Credentials stored only on Worker
- APIs never exposed to client
- Cloudflare's DDoS and rate limiting
- CORS restricted to clodo.dev

### 4. **Cost Efficiency**
- Extraction runs on schedule (not per-request)
- Results cached for 30 days
- AI analysis batched for efficiency
- Free tier fits most use cases

## CLAUDE module docs status

- Each high-risk directory has a dedicated `CLAUDE.md` in place:
  - `src/oauth/CLAUDE.md`
  - `src/billing/CLAUDE.md`
  - `migrations/CLAUDE.md`
  - `src/consolidation/CLAUDE.md`
  - `src/extractors/CLAUDE.md`
- Update cadence:
  - edit: module CLAUDE must be updated in the same commit as code changes.
  - review: newly created modules must be added to this status section.
  - audit: every release branch should confirm this section in code review.
- Naming convention:
  - `CLAUDE.md` at module root, exactly uppercase, no extension variants.

## Components

### Server-Side (Worker Service)

#### 1. **Main Handler** (`src/workers/index.mjs`)
- Routes requests to appropriate handlers
- Manages CORS and security headers
- Handles scheduled tasks (cron)
- Provides health check endpoint

#### 2. **Data Extractors** (`src/extractors/`)

**Google Search Console** (`gsc.mjs`)
- Fetches search analytics (queries, pages)
- Uses OAuth 2.0 for authentication
- 28-day historical data
- Top queries and pages metrics

**Bing Webmaster Tools** (`bing.mjs`)
- Search analytics and traffic data
- API key authentication
- Traffic breakdown (organic, referral, direct)

**Cloudflare Analytics** (`cloudflare.mjs`)
- GraphQL API integration
- Real-time analytics
- Traffic, performance, cache stats
- Geographic and referrer data

#### 3. **Data Consolidation** (`src/consolidation/`)

**Consolidator** (`consolidator.mjs`)
- Normalizes data from all sources
- Extracts key metrics
- Builds unified summary
- Creates consistent data structure

**Output Structure:**
```json
{
  "summary": {
    "topPerformingPages": [...],
    "lowPerformingPages": [...],
    "topQueries": [...],
    "avgCTR": 0.042,
    "avgPosition": 12.5,
    "trafficTrend": "increasing"
  },
  "gsc": {...},
  "bing": {...},
  "cloudflare": {...}
}
```

#### 4. **AI Engine** (`src/ai/`)

**Recommendation Engine** (`recommendation-engine.mjs`)
- Processes consolidated data
- Calls Anthropic Claude or OpenAI GPT
- Generates structured recommendations
- Returns actionable insights

**Recommendation Structure:**
```json
{
  "type": "content|seo|technical|visual|performance|ux|messaging",
  "priority": "critical|high|medium|low",
  "title": "Action title",
  "description": "Detailed description",
  "recommendations": [
    {
      "action": "Specific action",
      "rationale": "Why it matters",
      "expectedImpact": "How it helps",
      "complexity": "low|medium|high"
    }
  ]
}
```

### Data Layer (Cloudflare KV)

**Three Namespaces:**

1. **KV_ANALYTICS** - Long-term storage
   - Consolidated data (30-day retention)
   - Historical metrics
   - Audit trail

2. **KV_CACHE** - Short-term cache
   - Latest recommendations (1-hour TTL)
   - Analysis status
   - API responses

3. **KV_CONFIG** - Configuration
   - Service configuration
   - User preferences
   - Feature flags

### Client-Side (Dashboard)

#### 1. **Dashboard Component** (`client/components/Dashboard.js`)

**Features:**
- Real-time data visualization
- Filter recommendations by type/priority
- Auto-refresh on interval
- Error handling and loading states
- Mobile-responsive design

**API:**
```javascript
const dashboard = new AnalyticsDashboard({
  workerUrl: 'https://visibility.clodo.dev',
  containerId: 'analytics-dashboard',
  refreshInterval: 3600000,
  theme: 'auto'
});
```

#### 2. **Styles** (`client/components/Dashboard.css`)
- Professional card-based layout
- Priority-color coding
- Metric visualization
- Dark mode support
- Responsive design

## Data Flow

### 1. **Scheduled Extraction** (Every 6 hours)

```
Worker Scheduled Trigger (cron: 0 */6 * * *)
    ↓
Check last extraction time (avoid redundant extractions)
    ↓
Extract from enabled sources in parallel:
├── GSC: Top queries, pages, CTR, position
├── Bing: Search analytics, traffic breakdown
└── Cloudflare: Traffic, performance, cache stats
    ↓
Store raw extraction (KV_ANALYTICS)
    ↓
Consolidate data from all sources
    ↓
Store consolidated data (KV_ANALYTICS)
    ↓
Trigger AI analysis
```

### 2. **AI Analysis**

```
Get latest consolidated data
    ↓
Build AI prompt with:
├── Current metrics (CTR, position, traffic)
├── Low-performing pages
├── Top queries
└── Traffic trends
    ↓
Call AI provider (Anthropic/OpenAI)
    ↓
Parse structured recommendations
    ↓
Calculate metrics:
├── Recommendation count by type
├── Priority distribution
└── Expected impact scores
    ↓
Store analysis results (KV_CACHE, 1-hour TTL)
    ↓
Update analysis status
```

### 3. **Client Request**

```
Browser requests dashboard load
    ↓
Dashboard component initializes
    ↓
Fetch `/api/analytics-consolidated` from Worker
    ↓
Worker returns cached data from KV:
├── Latest consolidated metrics
└── Latest recommendations
    ↓
Client renders dashboard
    ↓
User can:
├── View all recommendations
├── Filter by type/priority
├── Read detailed actions
└── Manually refresh
```

## API Endpoints

### Public Endpoints

**GET `/api/analytics-consolidated`**
- Returns consolidated data + recommendations
- Cache: 1 hour
- CORS: Enabled for clodo.dev

**GET `/api/recommendations`**
- Filter recommendations by type/priority
- Query params: `type`, `priority`, `limit`
- Cache: 1 hour

**GET `/api/metrics`**
- Summary metrics only
- Cache: 1 hour

**GET `/api/insights`**
- High-level insights and summaries
- Cache: 1 hour

**GET `/health`**
- Health check
- No cache
- Used for monitoring

### Admin Endpoints

**POST `/extract`**
- Trigger manual data extraction
- Requires: `Authorization: Bearer <ADMIN_TOKEN>`
- Body: `{ source: "all"|"gsc"|"bing"|"cloudflare", forceRefresh: boolean }`

**POST `/analyze`**
- Trigger manual AI analysis
- Requires: `Authorization: Bearer <ADMIN_TOKEN>`

**POST `/admin/cache/clear`**
- Clear all cache
- Requires: `Authorization: Bearer <ADMIN_TOKEN>`

## Configuration

### Environment Variables

**Data Sources:**
```
GOOGLE_SEARCH_CONSOLE_CLIENT_ID
GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET
GOOGLE_SEARCH_CONSOLE_REFRESH_TOKEN
BING_WEBMASTER_API_KEY
CLOUDFLARE_API_TOKEN
CLOUDFLARE_ACCOUNT_ID
CLOUDFLARE_ZONE_ID
SITE_URL
```

**AI:**
```
AI_PROVIDER=anthropic|openai
ANTHROPIC_API_KEY
ANTHROPIC_MODEL
OPENAI_API_KEY
OPENAI_MODEL
```

**System:**
```
ANALYTICS_RETENTION_DAYS=90
CACHE_TTL_SECONDS=3600
EXTRACTION_TIMEOUT=30000
AI_ANALYSIS_ENABLED=true
DEBUG=false
ADMIN_TOKEN=<secure-random-token>
```

## Deployment Architecture

```
┌────────────────────────────────────────────┐
│           clodo.dev Astro Site             │
├────────────────────────────────────────────┤
│  Dashboard Component (React/Vanilla JS)    │
│  Fetches from Worker → Displays Data       │
└────────────────────────────────────────────┘
                    ↓ HTTPS
┌────────────────────────────────────────────┐
│    Cloudflare Worker (Global Edge)         │
├────────────────────────────────────────────┤
│ • Routes API requests                      │
│ • Returns cached KV data                   │
│ • Handles admin operations                 │
└────────────────────────────────────────────┘
           ↓ Scheduled Job          ↓ Admin
┌────────────────────────────────────────────┐
│      Data Extraction & Processing          │
├────────────────────────────────────────────┤
│ • Extract from GSC, Bing, Cloudflare      │
│ • Consolidate data                         │
│ • Run AI analysis                          │
└────────────────────────────────────────────┘
           ↓ Store Results
┌────────────────────────────────────────────┐
│    Cloudflare KV Storage (Global)          │
├────────────────────────────────────────────┤
│ • KV_ANALYTICS (consolidated data)         │
│ • KV_CACHE (recommendations)               │
│ • KV_CONFIG (configuration)                │
└────────────────────────────────────────────┘
```

## Performance Characteristics

### Response Times

- **Dashboard Load:** ~200ms (cached KV data)
- **Filter Operations:** ~50ms (client-side)
- **Extract & Analyze:** ~5-10 seconds (background)
- **API Responses:** ~100ms (with caching)

### Scalability

- **Daily Active Users:** Unlimited (cached reads)
- **Concurrent Requests:** 10,000+ (Cloudflare Worker limits)
- **Data Retention:** 90 days (configurable)
- **Extraction Frequency:** Every 6 hours (adjustable)

### Cost

**Free Tier (Cloudflare):**
- 100,000 requests/day
- 50ms CPU time per request
- 100GB KV storage

**Estimated Monthly Cost:**
- Worker requests: ~100K/day × 30 = 3M requests (free tier)
- KV operations: Well within free tier
- AI API: ~$2-5 per month (1 analysis per 6 hours)
- **Total:** ~$50/month for AI + hosting

## Extension Points

### 1. **Additional Data Sources**
Add new extractors in `src/extractors/`:
- SEMrush, Ahrefs data
- Social media analytics
- Customer data platforms

### 2. **Custom AI Prompts**
Modify AI prompts in `src/ai/recommendation-engine.mjs`:
- Domain-specific insights
- Custom recommendation types
- Multi-language support

### 3. **Enhanced Dashboard**
Extend client component:
- Export reports (PDF/CSV)
- Slack/email notifications
- Historical trend charts
- Team collaboration

### 4. **Integrations**
Create new integration modules:
- Slack bot for alerts
- Google Sheets sync
- Salesforce CRM integration
- Zapier webhook

## Monitoring & Observability

### Metrics to Track

- **Extraction Success Rate:** Should be >95%
- **AI Analysis Duration:** Should be <10 seconds
- **Cache Hit Rate:** Target >80%
- **API Response Time:** Target <200ms

### Logging

All operations logged with level:
- `[Extract]` - Data extraction events
- `[AI]` - AI analysis events
- `[API]` - Client API requests
- `[Error]` - Errors and failures

View with: `wrangler tail --config config/wrangler.toml`

### Alerts

Set up alerts for:
- Extraction failures
- AI API errors
- High error rates
- Cache misses

## Security Considerations

1. **API Key Management**
   - Never log full keys
   - Rotate regularly
   - Use Cloudflare Secrets

2. **Data Protection**
   - Encrypt PII in KV
   - Audit extraction logs
   - Sanitize AI prompts

3. **Access Control**
   - Admin token required for sensitive operations
   - CORS limited to clodo.dev
   - Rate limiting per IP

4. **Compliance**
   - GDPR: Data retention policies
   - CCPA: User data access rights
   - SOC 2: Monitoring and logging

## Future Enhancements

### Short Term (1-2 months)
- [ ] Historical trend charts
- [ ] Export recommendations as PDF
- [ ] Email weekly summaries
- [ ] Mobile app dashboard

### Medium Term (2-3 months)
- [ ] Additional data sources (SEMrush, GA4)
- [ ] Custom recommendation rules
- [ ] Team collaboration features
- [ ] Slack integration

### Long Term (3-6 months)
- [ ] Predictive analytics
- [ ] Automated implementation suggestions
- [ ] ROI tracking per recommendation
- [ ] Multi-site support

## Getting Started

1. **Setup:** Follow [INTEGRATION.md](./docs/INTEGRATION.md)
2. **Deploy:** Run `npm run deploy`
3. **Verify:** Check `/health` endpoint
4. **Integrate:** Add dashboard to clodo.dev
5. **Monitor:** Use `wrangler tail` for logs

## References

- [Clodo Framework Documentation](https://clodo.dev/docs)
- [Cloudflare Workers Guide](https://developers.cloudflare.com/workers/)
- [Cloudflare KV Storage](https://developers.cloudflare.com/workers/runtime-apis/kv/)
- [Anthropic API Reference](https://docs.anthropic.com/)
- [OpenAI API Reference](https://platform.openai.com/docs/)

---

**Built with Clodo Framework** | **Powered by Cloudflare Workers**
