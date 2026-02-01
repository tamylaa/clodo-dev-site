# 🌐 Multi-Site Deployment Guide

## Overview

The visibility-analytics system supports **two deployment architectures**:

1. **Single-Site**: One worker per site (current, simpler)
2. **Multi-Site**: One worker serves multiple sites (advanced)

## Architecture Comparison

| Aspect | Single-Site Worker | Multi-Site Worker |
|--------|-------------------|-------------------|
| **Deployment** | 1 worker per site | 1 worker for all sites |
| **Configuration** | Environment variables | KV-based config store |
| **Routing** | Hostname-based | Hostname-based |
| **Management** | Separate repos/deployments | Single deployment |
| **Cost** | Higher (multiple workers) | Lower (shared worker) |
| **Complexity** | Simple | Moderate |

## Single-Site Deployment (Recommended)

**Current Architecture** - Each site gets its own worker:

```
site1.com → Worker 1 (env: SITE_URL=site1.com)
site2.com → Worker 2 (env: SITE_URL=site2.com)
```

**Pros**: Isolated, secure, simple debugging  
**Cons**: Multiple deployments to manage

## Multi-Site Deployment (Advanced)

**New Architecture** - One worker serves multiple sites:

```
site1.com → Multi-Site Worker → Config Router → Site 1 Config
site2.com → Multi-Site Worker → Config Router → Site 2 Config
```

**Pros**: Single deployment, centralized management  
**Cons**: More complex configuration

## Multi-Site Setup Steps

### Step 1: Switch to Multi-Site Worker

```toml
# wrangler.toml
name = "visibility-analytics-multi-site"
main = "src/workers/index-notification-multi-site.mjs"
```

### Step 2: Configure Site Routes

```toml
[env.production]
routes = [
  { pattern = "analytics.site1.com/*", zone_name = "site1.com" },
  { pattern = "analytics.site2.com/*", zone_name = "site2.com" }
]
```

### Step 3: Set Up Site Configurations

In the multi-site worker, configure the `SITE_CONFIGS` object:

```javascript
const SITE_CONFIGS = {
  'analytics.site1.com': {
    SITE_URL: 'https://site1.com',
    SITE_NAME: 'Site One',
    GSC_CLIENT_ID: 'site1-gsc-client-id',
    // ... all site-specific config
  },
  'analytics.site2.com': {
    SITE_URL: 'https://site2.com',
    SITE_NAME: 'Site Two',
    // ... different config
  }
};
```

### Step 4: Deploy

```bash
npm run deploy
```

## How Multi-Site Routing Works

### HTTP Requests

```
Request: GET https://analytics.site1.com/health
↓
Worker extracts hostname: "analytics.site1.com"
↓
Looks up config: SITE_CONFIGS["analytics.site1.com"]
↓
Merges config with base env
↓
Handles request with site-specific config
```

### Scheduled Jobs

```
Cron Trigger → Multi-Site Worker
↓
Gets ALL configured sites from SITE_CONFIGS
↓
Runs analytics cycle for EACH site in parallel
↓
Each cycle uses site-specific configuration
```

## Configuration Storage Options

### Option 1: Hardcoded (Development)

```javascript
const SITE_CONFIGS = { /* configs */ };
```

### Option 2: KV Store (Production)

```javascript
// During deployment/setup
await env.KV_CONFIG.put('site:analytics.site1.com', JSON.stringify(site1Config));

// During runtime
const siteConfig = await env.KV_CONFIG.get(`site:${hostname}`, 'json');
```

### Option 3: D1 Database (Enterprise)

```javascript
const siteConfig = await env.DB.prepare(
  "SELECT * FROM site_configs WHERE hostname = ?"
).bind(hostname).first();
```

## Security Considerations

### Multi-Site Security
- ✅ Each site has isolated configuration
- ✅ API keys are site-specific
- ✅ Notifications go to correct recipients
- ⚠️ Shared worker context (audit carefully)

### Best Practices
- Use different API keys per site
- Separate notification channels
- Monitor per-site usage
- Implement rate limiting per hostname

## Migration Path

### From Single-Site to Multi-Site

1. **Backup** current single-site deployments
2. **Create** multi-site configuration
3. **Test** multi-site worker locally
4. **Deploy** multi-site worker
5. **Update** DNS to point to multi-site worker
6. **Decommission** old single-site workers

### Hybrid Approach

Run both architectures simultaneously:
- Critical sites: Single-site workers
- New sites: Multi-site worker
- Gradually migrate as confidence grows

## Monitoring Multi-Site Deployments

### Per-Site Metrics

```javascript
// Log site-specific metrics
console.log(`[${hostname}] Processing ${dataPoints} data points`);

// Store per-site analytics
await env.KV_ANALYTICS.put(`site:${hostname}:latest`, JSON.stringify(data));
```

### Health Checks

```bash
# Check all sites
curl https://analytics.site1.com/health
curl https://analytics.site2.com/health

# Manual trigger per site
curl -X POST https://analytics.site1.com/trigger -H "Authorization: Bearer $TOKEN"
```

## Current System Status

The system currently supports **single-site deployments** (one worker per site).

**Multi-site support** is implemented in `index-notification-multi-site.mjs` but requires:
- Configuration of `SITE_CONFIGS` object
- Route setup in `wrangler.toml`
- Testing and validation

Would you like me to activate multi-site support?</content>
<parameter name="filePath">g:\coding\clodo-dev-site\visibility-analytics\docs\MULTI_SITE_DEPLOYMENT.md