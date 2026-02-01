# 🌐 Multi-Site Architecture for Cloudflare Workers

## The Challenge

Cloudflare Workers are stateless, so how do we handle multiple sites with different configurations in a single worker instance?

## Current Architecture (Single Site per Worker)

```javascript
// Each worker deployment has its own env vars
export async function scheduled(event, env, ctx) {
  // env.SITE_URL = "https://site1.com"
  // env.GOOGLE_SEARCH_CONSOLE_CLIENT_ID = "site1-creds"
  const data = await extractData(env); // Uses env.SITE_URL
}
```

**Pros**: Simple, isolated, secure  
**Cons**: Multiple deployments to manage

## Solution: Multi-Site Worker Architecture

### Approach 1: Hostname-Based Routing

```javascript
export default {
  async fetch(request, env, ctx) {
    const hostname = new URL(request.url).hostname;

    // Route to site-specific configuration
    const siteConfig = await getSiteConfig(hostname, env);

    if (request.url.pathname === '/health') {
      return handleHealthCheck(request, siteConfig);
    }

    if (request.url.pathname === '/trigger') {
      return handleManualTrigger(request, siteConfig);
    }
  },

  async scheduled(event, env, ctx) {
    // For scheduled jobs, we need a different approach
    // since there's no request context
  }
}
```

### Approach 2: Configuration Store

Store site configurations in KV or D1:

```javascript
// KV structure: site-configs/{hostname}
const siteConfigs = {
  "site1.com": {
    SITE_URL: "https://site1.com",
    GSC_CLIENT_ID: "...",
    BING_API_KEY: "...",
    // ... all env vars
  },
  "site2.com": {
    SITE_URL: "https://site2.com",
    // ... different config
  }
}
```

### Approach 3: Scheduled Job per Site

For cron jobs, run multiple times with different contexts:

```javascript
// wrangler.toml
[[triggers.crons]]
cron = "0 9 * * *"
cron = "0 10 * * *"  # Different time for each site
cron = "0 11 * * *"

export async function scheduled(event, env, ctx) {
  // Determine which site based on cron time
  const siteId = getSiteFromCronTime(event.cron);

  const siteConfig = await loadSiteConfig(siteId, env);
  await runAnalyticsCycle(siteConfig, env);
}
```

## Recommended Solution: Hybrid Approach

### 1. HTTP Requests: Hostname Routing

```javascript
export default {
  async fetch(request, env, ctx) {
    const hostname = new URL(request.url).hostname;

    // Load site-specific config from KV
    const siteConfig = await env.KV_CONFIG.get(`site:${hostname}`, 'json');

    if (!siteConfig) {
      return new Response('Site not configured', { status: 404 });
    }

    // Handle request with site-specific config
    return handleRequest(request, { ...env, ...siteConfig });
  }
}
```

### 2. Scheduled Jobs: Multi-Site Cron

```javascript
export async function scheduled(event, env, ctx) {
  // Get all configured sites
  const sites = await getAllSites(env);

  // Run analytics for each site in parallel
  const promises = sites.map(site =>
    runAnalyticsForSite(site, env)
  );

  await Promise.all(promises);
}

async function runAnalyticsForSite(siteConfig, env) {
  // Create site-specific environment
  const siteEnv = { ...env, ...siteConfig };

  // Run full analytics cycle
  const rawData = await extractData(siteEnv);
  const consolidated = consolidateData(rawData);
  const recommendations = await analyzeData(consolidated, siteEnv);
  await dispatchNotifications(recommendations, consolidated, siteEnv);
}
```

## Implementation

### Step 1: Configuration Storage

```javascript
// Store site configs in KV during deployment
export async function configureSite(hostname, config, env) {
  await env.KV_CONFIG.put(`site:${hostname}`, JSON.stringify(config));
}
```

### Step 2: Site Detection

```javascript
function getSiteFromRequest(request) {
  return new URL(request.url).hostname;
}

function getSiteFromCronTime(cron) {
  // Map cron times to sites
  const siteMap = {
    "0 9 * * *": "site1.com",
    "0 10 * * *": "site2.com"
  };
  return siteMap[cron];
}
```

### Step 3: Environment Merging

```javascript
function createSiteEnvironment(baseEnv, siteConfig) {
  return {
    ...baseEnv,
    SITE_URL: siteConfig.SITE_URL,
    GSC_CLIENT_ID: siteConfig.GSC_CLIENT_ID,
    // ... all site-specific vars
  };
}
```

## Benefits

✅ **Single Deployment**: One worker serves multiple sites  
✅ **Centralized Management**: All sites managed from one place  
✅ **Cost Effective**: Lower Cloudflare usage costs  
✅ **Easy Scaling**: Add new sites by adding config  

## Trade-offs

⚠️ **Complexity**: More complex routing logic  
⚠️ **Debugging**: Harder to debug site-specific issues  
⚠️ **Security**: All sites share the same worker context  

## Current System Design

The current system is designed for **one worker per site** (simpler approach). For multi-site support, we'd need to implement the configuration routing above.

Would you like me to implement multi-site support for the worker?</content>
<parameter name="filePath">g:\coding\clodo-dev-site\visibility-analytics\docs\MULTI_SITE_ARCHITECTURE.md