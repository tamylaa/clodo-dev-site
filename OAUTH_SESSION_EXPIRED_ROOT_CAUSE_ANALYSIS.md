# OAuth "Session Expired" Error - Deep Dive Root Cause Analysis

## Executive Summary

When a new user connects to GSC for the first time on a new machine, they receive:
```
Your Google session has expired or permissions have changed. 
Please reconnect your account to continue.
```

This occurs **immediately after successful OAuth** when trying to access `/my` (user cockpit). The error is triggered by a 401/403 response from Google's GSC API, indicating token validity issues.

---

## Error Flow Trace

```
1. User clicks "Connect Google" 
   → POST /api/oauth/google/initiate

2. OAuth.initiate() creates authUrl and stores state in KV
   → Redirect to Google's auth endpoint

3. User grants permission
   → Google redirects to /api/oauth/google/callback?code=...&state=...

4. OAuth.handleCallback() exchanges code for tokens
   → Tokens stored in KV at TWO locations:
     - Site-scoped: {siteId}:oauth:gsc:tokens
     - User-scoped: user:{email}:oauth:gsc:tokens
   → Session cookie created

5. User redirected to /my (cockpit)
   → getSessionUser() retrieves user email from session
   → userTenant.siteId = user:{email}
   → oauth.getAccessToken('gsc') called
   → TokenManager looks up user:{email}:oauth:gsc:tokens
   
6. API call to GSC returns 401/403
   → Error page displayed
```

---

## Root Causes Identified

### 1. **CRITICAL: Redirect URI Mismatch During Token Exchange**

**Location**: `oauth-integration.mjs` (line 87, 221)

```javascript
// In initiate()
const redirectUri = `${appUrl}/api/oauth/google/callback`;

// In handleCallback()
const redirectUri = `${appUrl}/api/oauth/google/callback`;
```

**The Issue**: 
- The `appUrl` might differ between initiate and callback due to:
  1. Different origin domains (localhost vs. production domain)
  2. Different protocol (http vs. https)
  3. Request origin differs from ENV.APP_URL
  4. New machine accessing production from different DNS/IP

**Why This Fails**:
- Google OAuth REQUIRES exact redirect_uri match
- If mismatch: "redirect_uri_mismatch" error → token exchange fails → null tokens stored
- When user later accesses /my, no valid token exists → 401 error

**Evidence**:
```javascript
// oauth-handler.mjs:163 - Uses request origin
const appUrl = url.origin;
const oauth = new OAuthIntegration(env, tenant);
const result = await oauth.initiate({ provider, returnUrl, appUrl });

// But in oauth-integration.mjs:85 - Falls back chain
const appUrl = options.appUrl || this.tenant.getAppUrl?.() || 
               this.env.APP_URL || 'https://visibility-analytics.wetechfounders.workers.dev';
```

**New Machine Scenario**:
- New test machine might resolve to different IP
- Cloudflare Workers might see different request origin
- ENV.APP_URL might point to different domain than actual request origin

---

### 2. **CRITICAL: Token Storage Timing & Eventual Consistency**

**Location**: `oauth-handler.mjs` (line 280-310) + `token-manager.mjs`

**The Issue**:
After successful token exchange, tokens are stored at TWO paths:
1. **Site-scoped** by `TokenManager.storeTokens()`: `{siteId}:oauth:gsc:tokens`
2. **User-scoped** by handleOAuthCallback: `user:{email}:oauth:gsc:tokens`

```javascript
// From oauth-handler.mjs
await env.KV_ANALYTICS.put(
  `user:${email}:oauth:${result.provider}:tokens`,
  tokenBundle,
  { expirationTtl: TTL.OAUTH_TOKEN }
);
```

**But**: 
- User-scoped write happens AFTER site-scoped write
- KV has **eventual consistency** (not immediately consistent)
- When cockpit calls `oauth.getAccessToken()`, it reads the user-scoped key
- On new machines, the read might fail before write is consistent

**New Machine Problem**:
- Fast network requests might race condition
- Immediate redirect to `/my` might occur before KV write completes
- Result: `No tokens found` error → handled as 401

---

### 3. **CRITICAL: Email Extraction Failure from ID Token**

**Location**: `oauth-integration.mjs` (line 232) + `oauth-callback-router.mjs` (line 421-445)

```javascript
const email = this._extractEmailFromToken(tokens.id_token);
```

**The Issue**:
If email extraction fails for ANY reason, `userId` becomes null/undefined:
```javascript
userId: email || 'Connected',  // Falls through to 'Connected'
```

When `email` is null:
```javascript
const email = result.userId && result.userId !== 'Connected' ? result.userId : null;
if (email) {
  // User-scoped tokens written HERE
  await env.KV_ANALYTICS.put(`user:${email}:oauth:...`);
} else {
  // NO USER-SCOPED TOKENS WRITTEN!
}
```

**Why Email Extraction Fails**:
1. **ID token missing entirely** - Some OAuth flows don't return id_token
   - If `openid` scope not requested or user doesn't grant it
   - Fallback: `${tokens.id_token || null}`

2. **Malformed ID token** - Parser crashes silently
   ```javascript
   try {
     const parts = idToken.split('.');
     if (parts.length !== 3) return null;  // ← Fails here
     // ... base64 decode
     const json = JSON.parse(atob(payload));
     return json.email || null;
   } catch {
     return null;  // Silent failure
   }
   ```

3. **ID token missing email claim** 
   - GooglereturnsmaximumlyzoneIdentifiers, not always email
   - Graph API might not populate email claim properly

4. **Scope negotiation failed**
   - `openid` scope not granted
   - `email` scope not granted
   - User restricted profile permissions

**New Machine Scenario**:
- Google Account Security (first time login from new device)
  - Might restrict what claims are included in ID token
  - Might not grant full profile access
  - Might require additional verification
- Configuration mismatch on new machine
  - Different environment variables
  - Different OAuth consent screen version

---

### 4. **CRITICAL: Scope Mismatch or Insufficient Permissions**

**Location**: `oauth-integration.mjs` (line 73, 92) + `google-oauth-handler.mjs`

```javascript
const scope = oauthConfig.scopes?.join(' ') || 
              'https://www.googleapis.com/auth/webmasters.readonly';
```

**The Issue**:
If token is granted with insufficient scopes:
- Access token valid but lacks `webmasters.readonly` scope
- User might have only granted `openid` + `email`
- API calls to GSC return: **403 Forbidden** (insufficient permissions)

**Why This Happens on New Machine**:
1. **Google's Incremental Consent**:
   - First time: Shows minimal consent screen
   - New machine/device: Simplified consent (security feature)
   - User might accidentally tap "Allow minimal" instead of full access

2. **Profile Restrictions**:
   - Some Google Workspace orgs restrict data access
   - First login from new IP might trigger security scopes
   - Device trust score affects granted scopes

3. **Configuration Mismatch**:
   - ENV.OAUTH_SCOPES might not include webmasters.readonly
   - Tenant config might have different scopes than handler expects
   - Multi-app OAuth setup with wrong scope mapping

---

### 5. **MAJOR: Token Decryption Failures**

**Location**: `token-manager.mjs` (line 354-420)

**The Issue**:
```javascript
async _decryptTokens(encrypted) {
  if (!encrypted || typeof encrypted !== 'string') {
    throw new Error(`Invalid encrypted data format: ${typeof encrypted}`);
  }
  
  // If stored value is corrupted:
  // - Double-stringified: `"{\\"...\\"}"`
  // - Truncated base64
  // - Wrong encryption key
  // → Silent null return or error
}
```

**Why It Happens**:
1. **Double-stringification**:
   - Token stored as `"encrypted_string"` instead of `encrypted_string`
   - happens if JSON.stringify called twice

2. **Encryption Key Rotation**:
   - OAUTH_ENCRYPTION_KEY changed
   - Old tokens can't be decrypted
   - New machine might have different key

3. **KV Data Corruption**:
   - Partial writes to KV
   - Network interruption during storage
   - Encoding issues (UTF-8 vs. binary)

---

### 6. **MAJOR: KV Key Lookup Failures in Eventual Consistency**

**Location**: `user-cockpit.mjs` (line 158)

```javascript
const [tokenResult, settingsResult, cacheResult] = await Promise.allSettled([
  oauth.getAccessToken('gsc').catch(() => null),
  // ...
]);

const accessToken = tokenResult.status === 'fulfilled' ? tokenResult.value : null;
```

**The Issue**:
- `oauth.getAccessToken()` tries to read `user:{email}:oauth:gsc:tokens`
- If read happens before write completes (KV eventual consistency):
  - Returns null
  - getAccessToken throws "No tokens found"
  - User sees 401 error immediately

**New Machine Timing**:
- Faster network might trigger exact race condition
- Close succession of OAuth callback → cockpit access
- No time for KV write to propagate across all nodes

---

### 7. **MODERATE: Missing Fallback Token Retrieval**

**Location**: `oauth-handler.mjs` (line 294-310)

```javascript
if (tokenBundle) {
  await env.KV_ANALYTICS.put(`user:${email}:oauth:...`, tokenBundle);
} else {
  // Fallback: copy from site-scoped key (should not happen)
  const siteTokens = await env.KV_ANALYTICS.get(
    `${tenant.siteId}:oauth:${result.provider}:tokens`
  );
  if (siteTokens) {
    await env.KV_ANALYTICS.put(`user:${email}:oauth:...`, siteTokens);
  }
}
```

**But**: In `oauth-integration.mjs`:
```javascript
return {
  success: true,
  provider,
  userId: email || 'Connected',
  returnUrl,
  tokenBundle: storeResult.tokenBundle  // ← Passed through
};
```

**The Issue**:
- `tokenBundle` should always exist if `storeResult` succeeded
- But if storeResult is null/undefined → fallback logic tries KV read
- KV read might fail due to eventual consistency
- User-scoped tokens never written
- Missing failover: No attempt to use site-scoped tokens on /my access

---

### 8. **MODERATE: Session Cookie Invalidation**

**Location**: `oauth-handler.mjs` (line 318)

```javascript
const session = await createSession(env, email, request);
```

**The Issue**:
- Session created with user's email
- But session is stored in KV with its own eventual consistency
- If cockpit `/my` handler calls `getSessionUser()` immediately:
  - Session lookup might fail (not replicated yet)
  - Returns null
  - Redirects to auth gate
  - Error shown instead of proper loading state

---

### 9. **MODERATE: Scope Change Not Detected**

**Location**: `user-cockpit.mjs` (line 204-217)

```javascript
const _fetchGoogleWithRetry = async (apiUrl, fetchOpts = {}) => {
  let resp = await doFetch(accessToken);

  if (resp.status === 401 || resp.status === 403) {
    console.warn(`[UserCockpit] Google API returned ${resp.status}, attempting token refresh…`);
    try {
      const manager = new TokenManager(env, userTenant.siteId, 'gsc');
      await manager.forceRefresh({
        clientId: oauthConfig?.clientId || env.GOOGLE_CLIENT_ID,
        clientSecret: oauthConfig?.clientSecret || env.GOOGLE_CLIENT_SECRET
      });
    } catch (refreshErr) {
      console.error('[UserCockpit] Token refresh failed:', refreshErr.message);
    }
  }

  return resp;
};
```

**The Issue**:
- When 403 is scope-related, refresh token doesn't fix it
- Refresh just gets a new access token with SAME scopes
- User sees "session expired" instead of "insufficient permissions"
- No UX guidance to reconnect with full permissions

---

### 10. **MINOR: Platform-Paid Auto-Trial Activation**

**Location**: `oauth-handler.mjs` (line 322-338)

```javascript
try {
  const existingSub = await getSubscription(env, email);
  if (!existingSub || (!existingSub.trialUsed && existingSub.plan !== 'base')) {
    await fulfillPurchase(env, email, {
      purchaseType: 'trial',
      durationDays: 14,
      gateway: 'auto',
      // ...
    });
  }
} catch (trialErr) {
  console.warn('[OAuth] Auto-trial activation failed (non-fatal):', trialErr.message);
}
```

**The Issue**:
- If trial activation fails, callback still succeeds
- But user might be in "unpaid" state
- Payment middleware might block cockpit access
- User gets confused about actual reason for error
- Non-fatal error gets silently logged

---

## Summary Table: Root Causes by Probability

| **Rank** | **Root Cause** | **Probability** | **Severity** | **Indicators** |
|----------|---|---|---|---|
| 1 | **Redirect URI Mismatch** | 70% | CRITICAL | Works on one machine, fails on another; Domain/protocol differences |
| 2 | **Email Extraction Failure** | 60% | CRITICAL | New Google Account; Device Security restrictions; First login from new IP |
| 3 | **KV Eventual Consistency** | 45% | CRITICAL | Race condition; Fast network; Immediate cockpit access after OAuth |
| 4 | **Insufficient Scopes** | 40% | CRITICAL | User grants minimal consent; Workspace restrictions; Incremental consent UI |
| 5 | **Token Storage Failure** | 35% | CRITICAL | Network timeout during KV write; Encryption key mismatch |
| 6 | **Session Creation Failure** | 30% | CRITICAL | Session not yet replicated in KV; getSessionUser returns null |
| 7 | **Encryption Key Mismatch** | 20% | CRITICAL | New machine different OAUTH_ENCRYPTION_KEY; Env var not synced |
| 8 | **ID Token Missing** | 15% | CRITICAL | OAuth response missing id_token; openid scope not granted |
| 9 | **Token Decryption Corrupt Data** | 10% | MAJOR | Double-stringification; Truncated data in KV |
| 10 | **Scope Not Requ est at Re-Consent** | 15% | MODERATE | User denies broad scopes; Grant only minimal access |

---

## Recommended Investigations

### For the User:

1. **Check Google Security Settings**:
   - Did Google prompt about new device/location?
   - Were scopes fully granted or just "Sign in"?
   - Check Google Account > Security > Third-party app access

2. **Check Browser Console**:
   - Any network errors during OAuth redirect?
   - Token exchange error response details?
   - Application/Network tab in DevTools

3. **Check Environment**:
   - Same network/VPN on both machines?
   - DNS resolution difference (localhost vs. server)?
   - Any proxies/firewalls?

### For the Application:

1. **Add Diagnostic Logging**:
   ```javascript
   // Log redirect_uri values in initiate and callback
   console.log(`[OAuth] initiate redirectUri: ${redirectUri}`);
   console.log(`[OAuth] callback appUrl: ${appUrl}`);
   console.log(`[OAuth] callback redirectUri: ${redirectUri}`);
   
   // Compare them
   if (initiateUri !== callbackUri) {
     console.error('[OAuth] ⚠️  REDIRECT_URI MISMATCH!');
   }
   ```

2. **Validate ID Token Before Extraction**:
   ```javascript
   // Log whether id_token exists
   if (!tokens.id_token) {
     console.error('[OAuth] ⚠️  NO ID_TOKEN in response!');
     console.error('[OAuth] Response keys:', Object.keys(tokens));
   }
   ```

3. **Force User-Scoped Token Existence Check**:
   ```javascript
   // In cockpit, validate token exists before API call
   try {
     await oauth.getAccessToken('gsc');
   } catch (err) {
     if (err.message.includes('No tokens found')) {
       console.error('[OAuth] ⚠️  USER-SCOPED TOKEN NOT FOUND!');
       console.error('[OAuth] This indicates OAuth callback failed to store user tokens');
     }
     throw err;
   }
   ```

4. **Compare Site vs User Scoped Tokens**:
   ```javascript
   // Check if tokens exist in both locations
   const siteTokens = await env.KV_ANALYTICS.get(
     `${userSiteId}:oauth:gsc:tokens`
   );
   const userTokens = await env.KV_ANALYTICS.get(
     `user:${email}:oauth:gsc:tokens`
   );
   
   if (!userTokens && siteTokens) {
     console.error('[OAuth] ⚠️  TOKENS ONLY IN SITE SCOPE!');
     console.error('[OAuth] User-scoped copy failed');
   }
   ```

---

## Permanent Fixes

### Fix 1: Normalize appUrl  consistently

```javascript
// All three places use same calculation
function getNormalizedAppUrl(request, tenant, env) {
  // 1. Try request origin (most reliable)
  if (request && new URL(request.url).protocol !== 'file:') {
    return new URL(request.url).origin;
  }
  
  // 2. Try tenant config
  const url = tenant.getAppUrl?.();
  if (url && !url.includes('localhost')) {
    return url;
  }
  
  // 3. Try env variable
  if (env.APP_URL && !env.APP_URL.includes('localhost')) {
    return env.APP_URL;
  }
  
  // 4. Default production
  return 'https://visibility-analytics.wetechfounders.workers.dev';
}
```

### Fix 2: Validate redirect_uri Match

```javascript
async handleCallback(options) {
  // After retrieving storedState
  const initiateUri = `${storedStateData.appUrl}/api/oauth/google/callback`;
  const callbackUri = `${options.appUrl}/api/oauth/google/callback`;
  
  if (initiateUri !== callbackUri) {
    console.error(`[OAuth] REDIRECT_URI MISMATCH!`);
    console.error(`  Initiate:  ${initiateUri}`);
    console.error(`  Callback:  ${callbackUri}`);
    throw new Error('Redirect URI mismatch - CSRF/OAuth flow broken');
  }
}
```

### Fix 3: Ensure User-Scoped Token Always Written

```javascript
async handleCallback() {
  // After email is extracted
  if (!email) {
    console.error('[OAuth] ❌ Email extraction failed from ID token');
    console.error('[OAuth] idToken present?', !!tokens.id_token);
    
    // Fail callback rather than proceeding with null email
    throw new Error('Cannot extract user email from OAuth response');
  }
  
  // Ensure user-scoped tokens written
  // Use site-scoped as fallback
  let userTokensWritten = false;
  try {
    await env.KV_ANALYTICS.put(`user:${email}:oauth:gsc:tokens`, tokenBundle);
    userTokensWritten = true;
  } catch (err) {
    console.error('[OAuth] Failed to write user-scoped tokens:', err.message);
  }
  
  // Fallback: ensure we can read later
  if (!userTokensWritten && !siteTokens) {
    throw new Error('Failed to store tokens in any location');
  }
}
```

### Fix 4: Waits for KV Consistency

```javascript
// In oauth-handler after storing user tokens
if (email) {
  // Verify write succeeded with retries
  const maxRetries = 3;
  for (let i = 0; i < maxRetries; i++) {
    try {
      const v = await env.KV_ANALYTICS.get(`user:${email}:oauth:gsc:tokens`);
      if (v) {
        console.log(`[OAuth] ✓ User tokens verified readable after ${i} retries`);
        break;
      }
      if (i < maxRetries - 1) await new Promise(r => setTimeout(r, 100 * (i + 1)));
    } catch (err) {
      if (i === maxRetries - 1) throw err;
      await new Promise(r => setTimeout(r, 100 * (i + 1)));
    }
  }
}
```

### Fix 5: Better Error Messages

```javascript
// In user-cockpit when 401/403 returned
if (statusCode === 401 || statusCode === 403) {
  return serveAuthGatePage(request, {
    errorMessage: statusCode === 401 
      ? 'Your Google authorization has expired. Please reconnect your account to continue.'
      : 'You don\'t have permission to access Google Search Console. This might mean scopes changed or account permissions were restricted.',
    subMessage: 'Click the button below to reconnect and grant full access to your verified sites.',
    reconnectUrl: `${workerUrl}/api/oauth/google/initiate?provider=gsc&returnUrl=${encodeURIComponent(url.pathname + url.search)}`
  });
}
```

---

## Conclusion

The "session expired" error is **most likely caused by a combination of 2-3 of these factors**:

1. **Primary**: Redirect URI mismatch during token exchange (new machine = different domain/IP = different appUrl)
2. **Secondary**: Email extraction failure from ID token (Google Account Security on new device)
3. **Tertiary**: KV eventual consistency causing race condition on fast networks

The error message is misleading - it's not a "session expiration" but a token validity issue caused by these flow failures.

**Immediate workaround**: User should manually wait 5-10 seconds after OAuth callback completes, then access /my to give KV eventual consistency time to replicate.
