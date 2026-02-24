# Quick Start Guide

## 🚀 Get Running in 10 Minutes

### Prerequisites
- Cloudflare account
- Node.js 18+
- npm/yarn
- API credentials (see below)

### Step 1: Setup (2 min)

```bash
cd visibility-analytics
npm install
```

### Step 2: Get Credentials (5 min)

#### Google Search Console
1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create OAuth 2.0 desktop credentials
3. Get refresh token (use your preferred method)

#### Cloudflare
1. Get API token from [Cloudflare Dashboard](https://dash.cloudflare.com/profile/api-tokens)
2. Note your Account ID and Zone ID

#### AI Provider (choose one)
- **Anthropic:** Get key from [console.anthropic.com](https://console.anthropic.com)
- **OpenAI:** Get key from [platform.openai.com](https://platform.openai.com)

### Step 3: Configure (1 min)

```bash
cp .env.example .env
# Edit .env with your credentials
```

**Required variables:**
```
CLOUDFLARE_API_TOKEN=...
CLOUDFLARE_ACCOUNT_ID=...
CLOUDFLARE_ZONE_ID=...
ANTHROPIC_API_KEY=... (or OPENAI_API_KEY)
GOOGLE_SEARCH_CONSOLE_CLIENT_ID=...
GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET=...
GOOGLE_SEARCH_CONSOLE_REFRESH_TOKEN=...
```

### Step 4: Create KV Namespaces (1 min)

```bash
wrangler login
wrangler kv:namespace create "analytics-consolidated-data"
wrangler kv:namespace create "analytics-cache"
wrangler kv:namespace create "analytics-config"

# For preview
wrangler kv:namespace create "analytics-consolidated-data" --preview
wrangler kv:namespace create "analytics-cache" --preview
wrangler kv:namespace create "analytics-config" --preview
```

Copy the namespace IDs and update `config/wrangler.toml`.

### Step 5: Test Locally (1 min)

```bash
npm run dev
```

Test in another terminal:
```bash
curl http://localhost:8787/health
curl http://localhost:8787/api/analytics-consolidated
```

### Step 6: Deploy (1 min)

```bash
npm run deploy
```

Set environment variables in Cloudflare Dashboard:
- Workers > visibility-analytics > Settings > Variables
- Add all variables from `.env`

## ✅ You're Done!

Your system is now:
- ✅ Extracting analytics data every 6 hours
- ✅ Analyzing with AI
- ✅ Serving recommendations via API
- ✅ Ready for dashboard integration

## 📊 Next Steps

1. **Verify deployment:** `curl https://visibility.clodo.dev/health`
2. **Check extraction:** `curl https://visibility.clodo.dev/api/analytics-consolidated`
3. **Add to clodo.dev:**
   ```html
   <div id="analytics-dashboard"></div>
   <script src="https://visibility.clodo.dev/dashboard.js"></script>
   <script>
     new AnalyticsDashboard({
       workerUrl: 'https://visibility.clodo.dev',
       containerId: 'analytics-dashboard'
     });
   </script>
   ```

4. **Monitor:** `wrangler tail --config config/wrangler.toml`

## 🆘 Troubleshooting

**No data?**
```bash
# Check logs
wrangler tail --config config/wrangler.toml

# Trigger extraction
curl -X POST https://visibility.clodo.dev/extract \
  -H "Authorization: Bearer YOUR_ADMIN_TOKEN"
```

**401 Unauthorized?**
- Set `ADMIN_TOKEN` in Cloudflare environment variables

**Credentials not found?**
- Ensure all variables are in Cloudflare Dashboard environment settings

## 📚 Learn More

- [Full Integration Guide](./INTEGRATION.md)
- [Architecture Overview](./ARCHITECTURE.md)
- [Visual Diagrams](./VISUAL_GUIDES.md)

---

**Questions?** Check the [main README](../README.md) or [Integration Guide](./INTEGRATION.md)
