# OAuth Client Integration Guide

## 📌 Overview

Your system has **3 endpoints** that need OAuth integration:

| Endpoint | Current Status | OAuth Status | Priority |
|----------|---|---|---|
| **Shopify App** | Active (service binding) | Ready to integrate | IMMEDIATE |
| **Cockpit Dashboard** | Active (public, no auth) | Available (sample UI for now) | PHASE 2 |
| **Public Dashboard** | Available | Ready | PHASE 3 |

---

## 🔧 1. Shopify App Integration

### A. Current Situation
- Located at: `shopify-app/src/api/routes.mjs`
- Running as **service binding** to main worker
- Authenticated internally (no OAuth needed for service binding)
- Uses fetch to call main worker endpoints

### B. Integration Point
When Shopify app needs to authenticate with Google APIs:

```javascript
// File: shopify-app/src/api/routes.mjs
import { OAuthIntegration } from './src/oauth/oauth-integration.mjs';

// For GSC extraction:
const oauth = new OAuthIntegration(env, tenant);

// Initiate OAuth
const { authUrl, state } = await oauth.initiate({ 
  provider: 'gsc',
  returnUrl: 'https://shopify-app.com/callback'
});

// Store auth URL for user to visit
// User completes consent
// System automatically calls /api/oauth/google/callback

// Later, get access token for API calls
const token = await oauth.getAccessToken('gsc');

// Use token to call Google Search Console API
const response = await fetch('https://www.googleapis.com/webmasters/v3/sites', {
  headers: { Authorization: `Bearer ${token}` }
});
```

### C. Workflow in Shopify App
```
1. User clicks "Connect Google Account" in Shopify app
2. App calls /api/oauth/google/initiate via fetch
3. Gets authUrl
4. Redirects user to Google consent screen
5. Google redirects back to /api/oauth/google/callback
6. System exchanges code for tokens (automatic)
7. System stores encrypted tokens in KV
8. App can now call oauth.getAccessToken('gsc')
9. Tokens auto-refresh before expiry
```

### D. Code to Add

```javascript
// shopify-app/src/api/routes.mjs

import { OAuthIntegration } from './src/oauth/oauth-integration.mjs';

// Add OAuth route handler
export async function handleOAuthConnection(request, env, tenant) {
  const url = new URL(request.url);
  
  if (url.searchParams.get('action') === 'getAuthUrl') {
    const oauth = new OAuthIntegration(env, tenant);
    const { authUrl } = await oauth.initiate({ 
      provider: 'gsc',
      returnUrl: '/shopify/oauth-complete'
    });
    return jsonResponse({ authUrl });
  }

  if (url.searchParams.get('action') === 'checkStatus') {
    const oauth = new OAuthIntegration(env, tenant);
    const status = await oauth.getStatus('gsc');
    return jsonResponse(status);
  }

  if (url.searchParams.get('action') === 'disconnect') {
    const oauth = new OAuthIntegration(env, tenant);
    const result = await oauth.disconnect('gsc');
    return jsonResponse(result);
  }
}
```

---

## 🎨 2. Cockpit Dashboard Integration

### A. Current Situation
- Located at: `dashboard.html` and `src/visualization/cockpit.html`
- Accessed publicly without authentication
- Serves as **sample/reference UI** for now
- Will use OAuth in future for actual client scenarios

### B. Why Not OAuth Now?
> Plan: Cockpit is currently accessible without OAuth as a sample case. In future, actual client scenarios will be accessed via the OAuth gateway.

This means:
- **Now:** Keep cockpit public and free
- **Future:** OAuth will be optional for actual client instances

### C. When OAuth is Needed
If you want to make cockpit OAuth-protected in the future:

```html
<!-- dashboard.html -->

<button id="oauth-connect" style="display: none;">🔑 Connect Google Account</button>
<span id="oauth-status">Public access (no authentication)</span>

<script type="module">
import { OAuthClient } from './oauth-client.mjs';

const oauthClient = new OAuthClient();

// Check if OAuth is required for this cockpit instance
const isProtected = new URLSearchParams(location.search).get('protected') === '1';

if (isProtected) {
  document.getElementById('oauth-connect').style.display = 'block';
  document.getElementById('oauth-connect').addEventListener('click', async () => {
    const { authUrl } = await oauthClient.initiate('gsc');
    window.open(authUrl, 'oauth', 'width=600,height=700');
  });

  // Check status
  const status = await oauthClient.checkStatus('gsc');
  if (status.connected) {
    document.getElementById('oauth-status').textContent = `✓ Connected as ${status.userId}`;
  }
}
</script>
```

### D. URL Patterns
```
# Public cockpit (no OAuth)
https://visibility.clodo.dev/cockpit

# OAuth-protected cockpit (future)
https://visibility.clodo.dev/cockpit?protected=1

# With return URL
https://visibility.clodo.dev/cockpit?protected=1&returnUrl=/cockpit
```

---

## 🌐 3. Public Dashboard Integration

### A. Current Situation
- Status: Available but not yet created
- Purpose: Public-facing analytics dashboard
- Auth: Ready for OAuth when needed

### B. Implementation Pattern
Similar to Cockpit, but possibly more OAuth-focused:

```html
<!-- public-dashboard.html -->

<div id="auth-section">
  <h2>Connect Your Account</h2>
  <button id="oauth-button">Connect with Google</button>
  <div id="auth-status">Not authenticated</div>
</div>

<div id="dashboard" style="display: none;">
  <!-- Analytics content here -->
</div>

<script type="module">
import { OAuthClient } from './oauth-client.mjs';

const oauth = new OAuthClient();

// Check if already connected
const checkAuth = async () => {
  const status = await oauth.checkStatus('gsc');
  if (status.connected) {
    showDashboard(status.userId);
  }
};

const showDashboard = (userId) => {
  document.getElementById('auth-section').style.display = 'none';
  document.getElementById('dashboard').style.display = 'block';
  document.getElementById('auth-status').textContent = `Connected as ${userId}`;
};

document.getElementById('oauth-button').addEventListener('click', async () => {
  const { authUrl } = await oauth.initiate('gsc');
  
  const popup = window.open(authUrl, 'oauth', 'width=600,height=700');
  
  // Poll for completion
  const interval = setInterval(async () => {
    const status = await oauth.checkStatus('gsc');
    if (status.connected && popup?.closed) {
      clearInterval(interval);
      showDashboard(status.userId);
    }
  }, 1000);
};

checkAuth();
</script>
```

---

## 📚 OAuth Client Library

Create a reusable JavaScript client for your UIs:

### `src/visualization/oauth-client.mjs`

```javascript
/**
 * OAuth Client Library
 * For use in dashboard, cockpit, and public UIs
 */

export class OAuthClient {
  constructor(workerUrl = '') {
    this.workerUrl = workerUrl || '';
  }

  /**
   * Initiate OAuth flow
   * @param {string} provider - 'gsc', 'gmail', etc.
   * @param {string} returnUrl - Where to redirect after auth
   * @returns {Promise<{authUrl: string, state: string}>}
   */
  async initiate(provider = 'gsc', returnUrl = window.location.href) {
    const url = new URL(`${this.workerUrl}/api/oauth/google/initiate`);
    url.searchParams.set('provider', provider);
    url.searchParams.set('returnUrl', returnUrl);

    const response = await fetch(url.toString());
    if (!response.ok) throw new Error('Failed to initiate OAuth');
    return response.json();
  }

  /**
   * Check OAuth connection status
   * @param {string} provider - 'gsc', 'gmail', etc.
   * @returns {Promise<{connected: boolean, userId?: string, ...}>}
   */
  async checkStatus(provider = 'gsc') {
    const url = new URL(`${this.workerUrl}/api/oauth/google/status`);
    url.searchParams.set('provider', provider);

    const response = await fetch(url.toString());
    if (!response.ok) return { connected: false, error: 'Status check failed' };
    return response.json();
  }

  /**
   * Disconnect OAuth account
   * @param {string} provider - 'gsc', 'gmail', etc.
   * @returns {Promise<{success: boolean}>}
   */
  async disconnect(provider = 'gsc') {
    const response = await fetch(`${this.workerUrl}/api/oauth/google/disconnect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider })
    });

    if (!response.ok) return { success: false, error: 'Disconnect failed' };
    return response.json();
  }

  /**
   * Open OAuth flow in popup and wait for completion
   * @param {string} provider - 'gsc', 'gmail', etc.
   * @returns {Promise<{success: boolean, userId?: string}>}
   */
  async openPopup(provider = 'gsc') {
    const { authUrl } = await this.initiate(provider);
    
    return new Promise((resolve) => {
      const popup = window.open(authUrl, 'oauth', 'width=600,height=700');

      // Poll for connection status
      const checkInterval = setInterval(async () => {
        try {
          const status = await this.checkStatus(provider);
          if (status.connected) {
            clearInterval(checkInterval);
            popup?.close();
            resolve({ success: true, userId: status.userId });
          }
        } catch (err) {
          // Still loading
        }
      }, 1000);

      // Timeout after 5 minutes
      setTimeout(() => {
        clearInterval(checkInterval);
        resolve({ success: false, error: 'Timeout' });
      }, 300000);
    });
  }
}
```

---

## 🔄 Integration Checklist

### For Shopify App
- [ ] Decide if OAuth needed (for GSC access without user providing credentials)
- [ ] If yes, import OAuthIntegration
- [ ] Call oauth.initiate() when user clicks "Connect"
- [ ] Store returned authUrl
- [ ] After consent, call oauth.getAccessToken() for API calls
- [ ] Test with real Google API calls

### For Cockpit
- [ ] Decide if OAuth protection needed (probably not for sample UI)
- [ ] If yes in future, add button + client library
- [ ] Test OAuth popup flow
- [ ] Verify status check works

### For Public Dashboard
- [ ] Create basic structure
- [ ] Integrate OAuthClient
- [ ] Add connect button
- [ ] Test full flow
- [ ] Verify token refresh works

---

## 🧪 Testing OAuth Integration

### Test 1: Initiate Flow
```bash
curl "http://localhost:8788/api/oauth/google/initiate?provider=gsc&returnUrl=%2Fdashboard"
```

### Test 2: Check Status
```bash
curl "http://localhost:8788/api/oauth/google/status?provider=gsc"
```

### Test 3: In Browser
```javascript
// Open browser console
const client = new OAuthClient();
const { authUrl } = await client.initiate('gsc');
console.log(authUrl);
// Copy URL and visit in new tab
// Complete consent flow
// Then check status:
const status = await client.checkStatus('gsc');
console.log(status); // Should show connected: true
```

---

## 🚀 Next Steps

1. **Immediate (This Week)**
   - [ ] Review Shopify app OAuth needs
   - [ ] Decide if Shopify app needs OAuth for GSC access
   - [ ] If yes, integrate OAuthIntegration

2. **Short Term (This Month)**
   - [ ] Deploy main worker with OAuth
   - [ ] Test OAuth flow end-to-end
   - [ ] Add to Shopify app if needed

3. **Medium Term (Q1)**
   - [ ] Add OAuth UI to Cockpit (optional)
   - [ ] Create Public Dashboard with OAuth support
   - [ ] Document for end-users

4. **Long Term**
   - [ ] Multi-app switching (test/prod OAuth apps)
   - [ ] Microsoft OAuth (Bing Webmaster Tools)
   - [ ] Advanced audit queries

---

**Status:** Architecture complete, ready for client integration  
**Deployment:** Passes dry-run, ready for production  
**Configuration:** Uses customer-config.schema.mjs + Wrangler Secrets ✅
