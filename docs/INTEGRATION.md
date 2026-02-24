# Integration Guide: Visibility Analytics Worker

## Overview

The Visibility Analytics Worker is a production-ready Cloudflare Worker service that consolidates analytics data from multiple sources and provides AI-powered recommendations. This guide covers integration with the clodo.dev website.

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│         Cloudflare Worker (visibility-analytics)        │
├─────────────────────────────────────────────────────────┤
│ • Scheduled Extraction (every 6 hours)                  │
│ • Data Consolidation                                    │
│ • AI Analysis (Anthropic/OpenAI)                        │
│ • KV Storage & Caching                                  │
│ • REST API Endpoints                                    │
└─────────────────────────────────────────────────────────┘
         ↑                              ↓
    Data Sources                   Client Dashboard
    • GSC                          • React Component
    • Bing                         • Web Component
    • Cloudflare                   • Interactive UI
```

## Prerequisites

- Cloudflare account with Workers enabled
- Google Search Console credentials (OAuth tokens)
- Bing Webmaster Tools API key (optional)
- Cloudflare API token and zone ID
- Anthropic or OpenAI API key
- Node.js 18+ and npm

## Setup Steps

### 1. Install Dependencies

```bash
cd visibility-analytics
npm install
```

### 2. Configure Credentials

Create `.env` file from template:

```bash
cp .env.example .env
```

Fill in the following credentials:

**Google Search Console:**
```
GOOGLE_SEARCH_CONSOLE_CLIENT_ID=your-client-id
GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET=your-client-secret
GOOGLE_SEARCH_CONSOLE_REFRESH_TOKEN=your-refresh-token
```

Get these from [Google Cloud Console](https://console.cloud.google.com/):
1. Create OAuth 2.0 desktop app
2. Download credentials JSON
3. Use Google OAuth flow to get refresh token

**Bing Webmaster Tools:**
```
BING_WEBMASTER_API_KEY=your-api-key
```

Get from [Bing Webmaster Tools](https://www.bing.com/webmasters/) dashboard.

**Cloudflare:**
```
CLOUDFLARE_API_TOKEN=your-api-token
CLOUDFLARE_ACCOUNT_ID=your-account-id
CLOUDFLARE_ZONE_ID=your-zone-id
```

Generate from [Cloudflare API Tokens page](https://dash.cloudflare.com/profile/api-tokens).

**AI Provider:**
```
AI_PROVIDER=anthropic
ANTHROPIC_API_KEY=your-api-key
```

Or for OpenAI:
```
AI_PROVIDER=openai
OPENAI_API_KEY=your-api-key
```

### 3. Create KV Namespaces

```bash
# Login to Cloudflare
wrangler login

# Create namespaces
wrangler kv:namespace create "analytics-consolidated-data"
wrangler kv:namespace create "analytics-cache"
wrangler kv:namespace create "analytics-config"

# For preview/development
wrangler kv:namespace create "analytics-consolidated-data" --preview
wrangler kv:namespace create "analytics-cache" --preview
wrangler kv:namespace create "analytics-config" --preview
```

Note the IDs and update `config/wrangler.toml` with the namespace IDs.

### 4. Local Development

```bash
npm run dev
```

This starts a local server at `http://localhost:8787`.

Test endpoints:
- `GET http://localhost:8787/health` - Health check
- `POST http://localhost:8787/extract` - Trigger extraction
- `POST http://localhost:8787/analyze` - Trigger AI analysis
- `GET http://localhost:8787/api/analytics-consolidated` - Get latest data

### 5. Deploy to Cloudflare

```bash
npm run deploy
```

This deploys the worker to your Cloudflare account.

### 6. Set Environment Variables

In Cloudflare Dashboard:

1. Navigate to Workers > Your Service > Settings > Variables
2. Add all variables from `.env`:
   - `GOOGLE_SEARCH_CONSOLE_CLIENT_ID`
   - `GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET`
   - etc.

### 7. Configure Custom Domain (Optional)

In Cloudflare Dashboard:

1. Go to Workers > Routes
2. Add route: `visibility.clodo.dev/*` → visibility-analytics
3. Set zone to `clodo.dev`

## Client Integration

### Option 1: Web Component (Recommended)

Add to your HTML page:

```html
<div id="analytics-dashboard"></div>

<script src="https://visibility.clodo.dev/dashboard.js"></script>
<link rel="stylesheet" href="https://visibility.clodo.dev/dashboard.css">

<script>
  const dashboard = new AnalyticsDashboard({
    workerUrl: 'https://visibility.clodo.dev',
    containerId: 'analytics-dashboard',
    refreshInterval: 3600000, // 1 hour
    theme: 'auto'
  });
</script>
```

### Option 2: Vanilla JavaScript

```javascript
import { AnalyticsDashboard } from './visibility-analytics/client/components/Dashboard.js';

const dashboard = new AnalyticsDashboard({
  workerUrl: 'https://visibility.clodo.dev',
  containerId: 'analytics-dashboard'
});
```

### Option 3: React Component

Create a wrapper component:

```javascript
import React, { useEffect, useRef } from 'react';
import { AnalyticsDashboard } from './visibility-analytics/client/components/Dashboard.js';

export function AnalyticsPage() {
  const containerRef = useRef(null);

  useEffect(() => {
    const dashboard = new AnalyticsDashboard({
      workerUrl: 'https://visibility.clodo.dev',
      containerId: containerRef.current.id
    });

    return () => dashboard.destroy();
  }, []);

  return <div id="analytics-dashboard" ref={containerRef} />;
}
```

## API Endpoints

### GET `/api/analytics-consolidated`
Returns consolidated data and latest recommendations.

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

**Cache:** 1 hour

### GET `/api/recommendations?type=content&priority=high`

Filter recommendations by type and priority.

**Query Parameters:**
- `type`: content|seo|technical|visual|performance|ux|messaging
- `priority`: critical|high|medium|low
- `limit`: Max results (default: 20, max: 100)

**Cache:** 1 hour

### GET `/api/metrics`

Get summary metrics from consolidated data.

**Response:**
```json
{
  "timestamp": "2024-01-31T12:00:00Z",
  "metrics": {
    "topPerformingPages": [...],
    "lowPerformingPages": [...],
    "avgCTR": 0.042,
    "avgPosition": 12.5
  },
  "sources": {
    "gsc": true,
    "bing": false,
    "cloudflare": true
  }
}
```

### GET `/api/insights`

Get high-level insights and recommendation summaries.

**Response:**
```json
{
  "timestamp": "2024-01-31T12:00:00Z",
  "insights": {
    "topOpportunities": [...],
    "riskAreas": [...],
    "successMetrics": [...]
  },
  "recommendationCounts": {
    "critical": 2,
    "high": 5,
    "medium": 8,
    "low": 3
  },
  "totalRecommendations": 18
}
```

### POST `/extract`

Manually trigger data extraction.

**Request Body:**
```json
{
  "source": "all",  // or "gsc", "bing", "cloudflare"
  "forceRefresh": false
}
```

**Admin Only:** Requires `Authorization: Bearer <ADMIN_TOKEN>` header

### POST `/analyze`

Manually trigger AI analysis.

**Admin Only:** Requires `Authorization: Bearer <ADMIN_TOKEN>` header

### GET `/health`

Health check endpoint.

**Response:**
```json
{
  "status": "healthy",
  "service": "visibility-analytics",
  "timestamp": "2024-01-31T12:00:00Z",
  "version": "1.0.0"
}
```

## Monitoring

### Check Logs

```bash
wrangler tail --config config/wrangler.toml
```

### Check KV Data

```bash
# List keys
wrangler kv:key list --namespace-id=<ID> --config config/wrangler.toml

# Get value
wrangler kv:key get "<KEY>" --namespace-id=<ID> --config config/wrangler.toml
```

### Cloudflare Dashboard

1. Go to Workers > Analytics
2. Monitor:
   - Request count
   - CPU time
   - Error rates
   - Cron execution

## Troubleshooting

### No Data Available

**Problem:** Dashboard shows "No data available"

**Solution:**
1. Check logs: `wrangler tail`
2. Trigger extraction: `curl -X POST http://localhost:8787/extract`
3. Check credentials in `.env`
4. Verify KV namespaces are created

### Authentication Failed

**Problem:** "Unauthorized" error on admin endpoints

**Solution:**
1. Set `ADMIN_TOKEN` in Cloudflare environment
2. Send correct token: `Authorization: Bearer <YOUR_TOKEN>`

### Low Cache Hit Rate

**Problem:** APIs returning 404 for latest data

**Solution:**
1. Manually trigger extraction: `POST /extract`
2. Wait for data to be cached
3. Check cache TTL settings in config

### AI Analysis Errors

**Problem:** "Failed to generate recommendations"

**Solution:**
1. Check API key (Anthropic/OpenAI)
2. Check rate limits
3. Verify API is enabled
4. Check `wrangler tail` logs for details

## Performance Optimization

### Caching Strategy

- **Consolidated Data:** 30 days in KV_ANALYTICS
- **Recommendations:** 1 hour in KV_CACHE (configurable)
- **API Responses:** 1 hour HTTP cache headers

### Improve Response Time

```javascript
// In client code, implement local caching
const cache = new Map();
const TTL = 3600000; // 1 hour

async function getCachedData() {
  const cacheKey = 'latest-data';
  const now = Date.now();
  
  if (cache.has(cacheKey)) {
    const { data, timestamp } = cache.get(cacheKey);
    if (now - timestamp < TTL) {
      return data;
    }
  }
  
  const data = await fetch('/api/analytics-consolidated').then(r => r.json());
  cache.set(cacheKey, { data, timestamp: now });
  return data;
}
```

## Security Best Practices

1. **Credentials:** Never commit `.env` to git
2. **API Keys:** Rotate regularly
3. **Admin Token:** Use strong, random token
4. **CORS:** Configure for clodo.dev domain only
5. **Rate Limiting:** Implement for production
6. **Data Privacy:** Don't log sensitive data

## Scaling Considerations

### For High Traffic

1. Use Cloudflare's Smart Routing
2. Implement request queuing
3. Optimize AI model selection (faster models for scale)
4. Monitor KV namespace quotas

### Cost Optimization

1. Adjust extraction frequency (less often = lower cost)
2. Use Anthropic Claude 3 Haiku instead of Sonnet
3. Cache aggressively
4. Compress stored data

## Next Steps

1. ✅ Deploy Worker
2. ✅ Integrate Dashboard
3. ⏭️ Monitor metrics
4. ⏭️ Fine-tune AI prompts
5. ⏭️ Optimize caching
6. ⏭️ Scale infrastructure

## Support

- **Docs:** See [README.md](./README.md)
- **Issues:** Check [Troubleshooting](./docs/TROUBLESHOOTING.md)
- **Logs:** Run `wrangler tail` for real-time logs
- **API Reference:** See [API.md](./docs/API.md)

---

**Built with Clodo Framework** | **Powered by Cloudflare Workers**
