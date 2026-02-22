# OAuth Integration - Quick Start Guide

## 🚀 Deployment

### Step 1: Deploy Worker
```bash
cd g:\coding\clodo-dev-site\visibility-analytics\config

# Dry-run first (validate)
npx wrangler deploy --dry-run

# Deploy to production
npx wrangler deploy
```

### Step 2: Verify Deployment
```bash
# Check endpoints are active
curl https://visibility-analytics.workers.dev/health

# Check OAuth route is registered
curl https://visibility-analytics.workers.dev/api/oauth/google/initiate
```

---

## 🔧 Configuration

### 1. Add Wrangler Secrets
```bash
cd config

# Set Google OAuth credentials
wrangler secret put GOOGLE_CLIENT_ID
wrangler secret put GOOGLE_CLIENT_SECRET

# Generate and set encryption key (32 bytes, base64)
# Use this to generate: 
# node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
wrangler secret put OAUTH_ENCRYPTION_KEY

# Set admin token for diagnostics
wrangler secret put ADMIN_TOKEN
```

### 2. Configure OAuth Apps in Google Cloud
1. Go to [Google Cloud Console](https://console.cloud.google.com)
2. Create OAuth credentials (Web application)
3. Set redirect URI: `https://visibility-analytics.workers.dev/api/oauth/google/callback`
4. Copy Client ID and Secret → Wrangler Secrets

---

## 📱 Client Integration Examples

### JavaScript (Web)
```javascript
class OAuthClient {
  async initiateOAuth(provider = 'gsc') {
    const response = await fetch(
      `/api/oauth/google/initiate?provider=${provider}&returnUrl=${window.location.href}`
    );
    const { authUrl } = await response.json();
    
    // Open in popup
    const popup = window.open(authUrl, 'oauth', 'width=600,height=700');
    
    // Listen for success message
    window.addEventListener('message', (event) => {
      if (event.data.type === 'oauth:success') {
        popup.close();
        console.log('OAuth success:', event.data);
      }
    });
  }

  async checkStatus(provider = 'gsc') {
    const response = await fetch(`/api/oauth/google/status?provider=${provider}`);
    return await response.json();
  }

  async disconnect(provider = 'gsc') {
    const response = await fetch('/api/oauth/google/disconnect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider })
    });
    return await response.json();
  }
}
```

### HTML UI
```html
<div id="oauth-integration">
  <button id="connect-btn">🔑 Connect Google Account</button>
  <div id="status-display">Checking...</div>
  <button id="disconnect-btn" style="display:none;">❌ Disconnect</button>
</div>

<script type="module">
  const client = new OAuthClient();

  // Check status on load
  async function updateStatus() {
    const status = await client.checkStatus();
    const display = document.getElementById('status-display');
    const disconnectBtn = document.getElementById('disconnect-btn');
    
    if (status.connected) {
      display.textContent = `✓ Connected as ${status.userId}`;
      display.style.color = 'green';
      disconnectBtn.style.display = 'block';
    } else {
      display.textContent = '✗ Not connected';
      display.style.color = 'red';
      disconnectBtn.style.display = 'none';
    }
  }

  // Initiate OAuth
  document.getElementById('connect-btn').addEventListener('click', () => {
    client.initiateOAuth();
  });

  // Disconnect
  document.getElementById('disconnect-btn').addEventListener('click', async () => {
    await client.disconnect();
    updateStatus();
  });

  // Initial status check
  updateStatus();
  // Poll every 5 seconds
  setInterval(updateStatus, 5000);
</script>
```

---

## 🧪 Testing OAuth Flow

### Manual Flow Test
```bash
# 1. Start local worker
npm run dev

# 2. In another terminal, get auth URL
curl "http://localhost:8788/api/oauth/google/initiate?provider=gsc" | jq '.authUrl'

# 3. Visit the URL in browser (or curl with cookies enabled)
# 4. Complete consent screen
# 5. Google redirects to callback with code
# 6. Worker exchanges code for tokens

# 7. Check status
curl "http://localhost:8788/api/oauth/google/status?provider=gsc"

# 8. Check audit log
curl -H "Authorization: Bearer test-token" \
  "http://localhost:8788/admin/oauth/audit"
```

### Automated Test Suite
```bash
# Run all tests
WORKER_URL=http://localhost:8788 node tests/oauth-endpoints.mjs

# Expect output:
# ✓ PASSED (200) - Health Check
# ✓ PASSED (200) - OAuth Initiate
# ✓ PASSED (200) - OAuth Status
# ... etc
```

---

## 🐛 Troubleshooting

### Issue: "OAuth not configured or enabled"
**Solution:** Check `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set in Wrangler Secrets
```bash
wrangler secret list
```

### Issue: "Invalid state during callback"
**Solution:** State expires after 10 minutes. Restart the flow.

### Issue: "Failed to store tokens"
**Solution:** Check `OAUTH_ENCRYPTION_KEY` is valid (32 bytes, base64-encoded)
```bash
# Verify key is set
wrangler secret list | grep OAUTH_ENCRYPTION_KEY

# Check it's 44 characters (32 bytes base64)
wrangler secret get OAUTH_ENCRYPTION_KEY | wc -c
```

### Issue: Admin endpoints return 401
**Solution:** Ensure `Authorization: Bearer $ADMIN_TOKEN` header is set
```bash
ADMIN_TOKEN=$(wrangler secret get ADMIN_TOKEN)
curl -H "Authorization: Bearer $ADMIN_TOKEN" \
  http://localhost:8788/admin/oauth/diagnostics
```

---

## 📊 Monitoring

### Check Health Status
```bash
curl -H "Authorization: Bearer $ADMIN_TOKEN" \
  https://visibility-analytics.workers.dev/admin/oauth/diagnostics
```

Returns:
```json
{
  "status": "healthy",
  "oauth": {
    "google": {
      "configured": true,
      "apps": 1
    },
    "microsoft": {
      "configured": false,
      "apps": 0
    }
  },
  "tokens": {
    "active": 5,
    "expiring": 2,
    "expired": 0
  },
  "audit": {
    "events_today": 12,
    "errors_today": 0
  }
}
```

### View Recent Errors
```bash
curl -H "Authorization: Bearer $ADMIN_TOKEN" \
  https://visibility-analytics.workers.dev/admin/oauth/errors
```

### View Audit Trail
```bash
# Today's audit log
curl -H "Authorization: Bearer $ADMIN_TOKEN" \
  https://visibility-analytics.workers.dev/admin/oauth/audit

# Specific date
curl -H "Authorization: Bearer $ADMIN_TOKEN" \
  'https://visibility-analytics.workers.dev/admin/oauth/audit?date=2026-02-21'
```

---

## 🔐 Security Checklist

- [ ] `GOOGLE_CLIENT_SECRET` is stored in Wrangler Secrets (NOT in code)
- [ ] `OAUTH_ENCRYPTION_KEY` is stored in Wrangler Secrets
- [ ] `ADMIN_TOKEN` is stored in Wrangler Secrets
- [ ] Google redirect URI is set to production worker URL
- [ ] CORS headers are configured correctly
- [ ] All OAuth endpoints require HTTPS in production
- [ ] Admin endpoints require Authentication header

---

## 📈 Next Steps

### For Shopify Integration
1. Import `OAuthIntegration` in Shopify app
2. Call `oauth.initiate({ provider: 'gsc' })`
3. Display auth URL in UI
4. Handle callback response

### For Cockpit Dashboard
1. Add "Connect OAuth" button to UI
2. Call `/api/oauth/google/initiate`
3. Open in popup
4. Check status on page load

### For Public Dashboard
Similar to Cockpit - add OAuth connection UI

---

## 📞 Support

- **Issue Tracker:** Check logs in `~/.wrangler/logs/`
- **Admin Diagnostics:** `/admin/oauth/diagnostics`
- **Error History:** `/admin/oauth/errors`
- **Documentation:** `OAUTH_INTEGRATION_COMPLETE.md`

---

**Last Updated:** 2026-02-21
