# OAuth Integration - Worker-by-Worker Deployment Guide

## 📋 Deployment Overview

This guide walks you through deploying OAuth changes to both workers in order.

```
┌─────────────────────────────────┐
│  Main Cloudflare Worker         │
│  (visibility-analytics)         │
│  - OAuth handler routes         │
│  - Token manager                │
│  - Admin diagnostics            │
└──────────────┬──────────────────┘
               │ Service Binding
               ▼
┌─────────────────────────────────┐
│  Shopify App Service            │
│  (shopify-app)                  │
│  - OAuth client                 │
│  - OAuth routes                 │
└─────────────────────────────────┘
```

---

## 🔑 Prerequisites

### 1. Set Wrangler Secrets (One-Time Setup)

Run the following commands from the config directory:

```bash
cd config

# Set OAuth secrets (replace with your actual values)
wrangler secret put GOOGLE_CLIENT_ID
# Paste: <your-google-client-id>

wrangler secret put GOOGLE_CLIENT_SECRET
# Paste: <your-google-client-secret>

wrangler secret put OAUTH_ENCRYPTION_KEY
# Paste: <32-byte random string, e.g., from: openssl rand -hex 16>

wrangler secret put ADMIN_TOKEN
# Paste: <random-admin-token>
```

### 2. Verify Secrets Are Set

```bash
cd config
wrangler secret list
```

Should show:
```
GOOGLE_CLIENT_ID
GOOGLE_CLIENT_SECRET
OAUTH_ENCRYPTION_KEY
ADMIN_TOKEN
```

---

## 🚀 Step 1: Deploy Main Cloudflare Worker

### 1a. Navigate to Config Directory
```bash
cd g:\coding\clodo-dev-site\visibility-analytics\config
```

### 1b. Run Final Pre-Deployment Validation
```bash
npx wrangler deploy --dry-run
```

Expected output:
```
Total Upload: 1,971.69 KiB / gzip: 409.74 KiB
✓ All bindings accessible
✓ No compilation errors
--dry-run: exiting now.
```

### 1c. Deploy Main Worker
```bash
npx wrangler deploy
```

Expected output:
```
✓ Uploading service worker...
✓ Published visibility-analytics worker
  Target: https://visibility-analytics.<your-domain>/
  Deployed at: <timestamp>
```

### 1d. Verify Main Worker Deployment

Test OAuth health check:
```bash
curl https://visibility-analytics.<your-domain>/admin/oauth/diagnostics?token=<ADMIN_TOKEN>
```

Should return:
```json
{
  "timestamp": "2026-02-21T...",
  "status": "healthy",
  "checks": {
    "oauthEnabled": true,
    "tokensStored": false,
    "auditLogging": "enabled",
    "encryption": "configured"
  }
}
```

---

## 🛍️ Step 2: Deploy Shopify App Service

### 2a. Navigate to Shopify App Directory
```bash
cd g:\coding\clodo-dev-site\visibility-analytics\shopify-app
```

### 2b. Check if Shopify App Has Wrangler Config
```bash
ls wrangler.toml
```

If missing, create it:
```bash
# Copy from parent config or create new
cp ../config/wrangler.toml wrangler.toml
# Edit to point to shopify app entry point
```

### 2c. Deploy Shopify App Service
```bash
npx wrangler deploy
```

Expected output:
```
✓ Uploading service worker...
✓ Published shopify-app worker
  Target: https://shopify-app.<your-domain>/
  Deployed at: <timestamp>
```

### 2d. Verify Shopify App Deployment

Test OAuth initiate endpoint:
```bash
curl -X POST https://shopify-app.<your-domain>/shopify/api/oauth/initiate \
  -H "Content-Type: application/json" \
  -d '{"provider":"gsc","shopId":"test-shop"}'
```

Should return:
```json
{
  "authUrl": "https://accounts.google.com/o/oauth2/v2/auth?...",
  "state": "<state-token>",
  "expiresIn": 300
}
```

---

## ✅ Post-Deployment Verification

### 1. Check Main Worker Routes
```bash
# OAuth initiate
curl https://visibility-analytics.<your-domain>/api/oauth/google/initiate

# OAuth status
curl https://visibility-analytics.<your-domain>/api/oauth/google/status

# Admin diagnostics
curl https://visibility-analytics.<your-domain>/admin/oauth/diagnostics?token=<ADMIN_TOKEN>
```

### 2. Check Shopify Service Routes
```bash
# OAuth status
curl https://shopify-app.<your-domain>/shopify/api/oauth/status

# OAuth initiate
curl -X POST https://shopify-app.<your-domain>/shopify/api/oauth/initiate
```

### 3. Check Cockpit OAuth Protection
```bash
# Visit the protected dashboard
open https://visibility-analytics.<your-domain>/cockpit-oauth-protected.html
# Or from Shopify app
open https://shopify-app.<your-domain>/cockpit
```

### 4. Monitor Logs
```bash
# Monitor main worker logs
wrangler tail visibility-analytics

# Monitor shopify app logs
wrangler tail shopify-app
```

---

## 🧪 E2E Testing

### 1. Test Full OAuth Flow

1. Visit Cockpit OAuth protected dashboard
2. Click "Connect Google Account" button
3. Complete Google OAuth authentication
4. Verify tokens encrypted in KV
5. Check audit logs

### 2. Monitor Audit Logs
```bash
curl https://visibility-analytics.<your-domain>/admin/oauth/audit \
  ?token=<ADMIN_TOKEN> \
  &provider=gsc \
  &days=1
```

Should show:
```json
{
  "timestamp": "2026-02-21T...",
  "entries": [
    {
      "action": "initiate",
      "provider": "gsc",
      "userId": "unknown",
      "success": true
    },
    {
      "action": "exchange",
      "provider": "gsc",
      "userId": "user@example.com",
      "success": true
    }
  ]
}
```

### 3. Check Token Storage
```bash
curl https://visibility-analytics.<your-domain>/admin/oauth/tokens \
  ?token=<ADMIN_TOKEN>
```

Should show:
```json
{
  "providers": ["gsc"],
  "gsc": {
    "stored": true,
    "expiresAt": "2026-02-28T14:30:00Z",
    "encrypted": true,
    "userId": "user@example.com"
  }
}
```

---

## 🚨 Troubleshooting

### Issue: Secrets Not Found
```
Error: [OAuth] Missing GOOGLE_CLIENT_ID in secrets
```

**Solution:**
```bash
cd config
wrangler secret list
wrangler secret put GOOGLE_CLIENT_ID
```

### Issue: Worker Size Too Large
```
Error: Worker size exceeds limit
```

**Solution:**
```bash
# Check bundle size
wrangler publish --dry-run
# If > 10MB, minify or split code
```

### Issue: Service Binding Not Found
```
Error: Cannot find service binding 'MAIN_WORKER'
```

**Solution:**
```bash
# Check shopify-app wrangler.toml has correct service binding
grep -A5 "services =" wrangler.toml
```

### Issue: OAuth Routes Returning 404
```
404: /api/oauth/google/initiate not found
```

**Solution:**
```bash
# Verify routes are registered in oauth-handler.mjs
grep "POST.*oauth.*initiate" src/workers/oauth-handler.mjs
# Verify handler is imported in main worker
grep "oauth-handler" src/workers/index-notification.mjs
```

---

## 📊 Deployment Checklist

```
Pre-Deployment:
  [ ] Secrets set in Wrangler (4 required)
  [ ] Code audit passes (85/85 checks)
  [ ] Dry-run passes with no errors
  [ ] All OAuth files exist
  [ ] Routes registered

Main Worker Deployment:
  [ ] Run: cd config && npx wrangler deploy
  [ ] Verify: curl /admin/oauth/diagnostics
  [ ] Check logs: wrangler tail

Shopify App Deployment:
  [ ] Run: cd shopify-app && npx wrangler deploy
  [ ] Verify: curl /shopify/api/oauth/status
  [ ] Check logs: wrangler tail shopify-app

Post-Deployment:
  [ ] Test OAuth initiate endpoint
  [ ] Test OAuth status endpoint
  [ ] Test Cockpit protected dashboard
  [ ] Verify tokens encrypted in KV
  [ ] Check audit logs
  [ ] Monitor error logs

Rollback (if needed):
  [ ] Previous version saved
  [ ] Can redeploy previous version
  [ ] Monitor for issues
```

---

## 🔄 Rollback Plan

If deployment has issues, rollback to previous version:

```bash
# Main worker
cd config
git checkout HEAD~1 -- wrangler.toml src/
npx wrangler deploy

# Shopify app
cd ../shopify-app
git checkout HEAD~1 -- src/
npx wrangler deploy
```

---

## 📈 Post-Deployment Monitoring

### 1. Check Worker Performance
```bash
# Access Cloudflare Workers dashboard
# Monitor:
# - Request count
# - Error rate
# - Latency
# - CPU time
```

### 2. Monitor Audit Logs
```bash
curl https://visibility-analytics.<your-domain>/admin/oauth/audit \
  ?token=<ADMIN_TOKEN>
```

### 3. Check Token Health
```bash
curl https://visibility-analytics.<your-domain>/admin/oauth/diagnostics \
  ?token=<ADMIN_TOKEN>
```

---

## ✨ Success Criteria

✅ **Deployment is successful if:**
1. Main worker deployed without errors
2. Shopify app deployed without errors
3. All OAuth routes responding
4. Secrets properly configured
5. Tokens storing encrypted in KV
6. Audit logging all events
7. Cockpit OAuth flow working end-to-end
8. No error logs in worker tail

---

## 📞 Support

If you encounter issues:
1. Check logs: `wrangler tail <worker-name>`
2. Review: `OAUTH_AUDIT_REPORT.md`
3. Verify secrets: `wrangler secret list`
4. Test endpoint: `curl /admin/oauth/diagnostics?token=<TOKEN>`

---

**Deployment Date:** February 21, 2026  
**Status:** READY TO DEPLOY ✅
