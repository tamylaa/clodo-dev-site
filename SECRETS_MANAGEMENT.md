# Secrets Management Strategy — Complete Ecosystem

**Scope**: visibility-analytics, visibility-marketing (analytics + marketer packages), admin-dashboard, shopify-app

**Last Updated**: 2026-03-24

## Overview

This document provides a unified secrets management approach for all workers in the Clodo ecosystem. It addresses creation, validation, rotation, and maintenance across dev/staging/production environments.

### Key Principle

**Single source of truth**: Each secret is defined once in a central checklist. Environment-specific values are deployed to Cloudflare via `wrangler secret put`, never committed to source control.

## Secrets Inventory

### Shared Secrets (Cross-Worker Dependencies)

These must be **identical** across both analytics and marketing workers:

| Secret | Type | Required | Purpose | Used By |
|--------|------|----------|---------|---------|
| `ADMIN_TOKEN` | Bearer Token | ✅ REQUIRED | Admin API access, orchestration | analytics, marketing, shopify-app |
| `ADMIN_TOKEN_ROLLOVER` | Bearer Token | ⚠️ Optional | Previous admin token during rotation | marketing only |
| `SYSTEM_TOKEN` | Bearer Token | ✅ REQUIRED | Inter-service calls (analytics ↔ marketing) | analytics, marketing |
| `SYSTEM_TOKEN_ROLLOVER` | Bearer Token | ⚠️ Optional | Previous system token during rotation | marketing only |
| `INTERNAL_SECRET` | String | ⚠️ Optional | Cross-worker X-Internal-Secret auth | analytics service binding calls |
| `INTERNAL_SECRET_ROLLOVER` | String | ⚠️ Optional | Previous internal secret | analytics during rotation |

### Analytics-Exclusive Secrets

| Secret | Type | Required | Purpose |
|--------|------|----------|---------|
| `OAUTH_ENCRYPTION_KEY` | AES-256 Key (hex) | ✅ REQUIRED | Encrypt OAuth tokens at rest (D1) |
| `GOOGLE_CLIENT_ID` | OAuth Credentials | ✅ REQUIRED | Google OAuth flow |
| `GOOGLE_CLIENT_SECRET` | OAuth Credentials | ✅ REQUIRED | Google OAuth token exchange |
| `GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_KEY` | JSON (service account) | ⚠️ Optional | GSC API access via service account |
| `GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET` | OAuth | ⚠️ Optional | GSC OAuth fall-back |
| `GOOGLE_SEARCH_CONSOLE_REFRESH_TOKEN` | String | ⚠️ Optional | Pre-authorized GSC refresh token |
| `PAGESPEED_API_KEY` | API Key | ⚠️ Optional | PageSpeed Insights API (increases quota) |
| `EMAIL_API_KEY` | API Key | ⚠️ Optional | Brevo/SendGrid for transactional email |
| `SENDGRID_API_KEY` | API Key | ⚠️ Optional | SendGrid API (fallback email provider) |
| `BREVO_API_KEY` | API Key | ⚠️ Optional | Brevo API (fallback email provider) |
| `TWILIO_ACCOUNT_SID` | String | ⚠️ Optional | Twilio SMS notifications |
| `TWILIO_AUTH_TOKEN` | Token | ⚠️ Optional | Twilio authentication |
| `SLACK_WEBHOOK_URL` | Webhook URL | ⚠️ Optional | Slack alerts/notifications |
| `STRIPE_SECRET_KEY` | API Key | ⚠️ Optional | Stripe billing (if Stripe enabled) |
| `STRIPE_WEBHOOK_SECRET` | String | ⚠️ Optional | Stripe webhook signature verification |
| `RAZORPAY_KEY_ID` | String | ⚠️ Optional | Razorpay billing (if Razorpay enabled) |
| `RAZORPAY_KEY_SECRET` | String | ⚠️ Optional | Razorpay API secret |
| `RAZORPAY_WEBHOOK_SECRET` | String | ⚠️ Optional | Razorpay webhook signatures |
| `AI_ENGINE_TOKEN` | Bearer Token | ⚠️ Optional | AI Engine service binding auth |
| `ANTHROPIC_API_KEY` | API Key | ⚠️ Optional | Anthropic Claude API (if AI provider = anthropic) |
| `OPENAI_API_KEY` | API Key | ⚠️ Optional | OpenAI API (if AI provider = openai) |
| `CLOUDFLARE_API_TOKEN` | API Token | ⚠️ Optional | Cloudflare Analytics API |
| `CLOUDFLARE_ZONE_ID` | String | ⚠️ Optional | Cloudflare zone for DNS ops |
| `AHREFS_API_TOKEN` | API Token | ⚠️ Optional | Ahrefs backlink data |
| `MOZ_API_KEY` | API Key | ⚠️ Optional | Moz backlink data |
| `BING_WEBMASTER_API_KEY` | API Key | ⚠️ Optional | Bing Webmaster Tools |
| `APOLLO_API_KEY` | API Key | ⚠️ Optional | Apollo prospect database |
| `SHOPIFY_ACCESS_TOKEN` | Bearer Token | ⚠️ Optional | Shopify Admin API (per-store) |
| `TEST_KEY` | String | ⚠️ Dev Only | Test endpoint access (development only) |

### Marketing-Exclusive Secrets

| Secret | Type | Required | Purpose |
|--------|------|----------|---------|
| `AGENT_TOKEN` | Bearer Token | ✅ REQUIRED | Agent lane (recommendations, drip campaigns) |
| `AGENT_TOKEN_ROLLOVER` | Bearer Token | ⚠️ Optional | Previous agent token during rotation |
| `WEBHOOK_TOKEN` | Bearer Token | ✅ REQUIRED | Inbound webhook authentication |
| `WEBHOOK_TOKEN_ROLLOVER` | Bearer Token | ⚠️ Optional | Previous webhook token during rotation |
| `AFFILIATE_AUTH_SECRET` | String | ✅ REQUIRED | Affiliate session/auth signing |
| `WEBHOOK_SIGNING_SECRET` | String | ✅ REQUIRED | Brevo/inbound webhook signature validation |
| `EMAIL_API_KEY` | API Key | ✅ REQUIRED | Brevo transactional email |
| `SLACK_WEBHOOK_URL` | Webhook URL | ✅ REQUIRED | Slack alerts for conversions/errors |
| `DISCORD_WEBHOOK_URL` | Webhook URL | ✅ REQUIRED | Discord alerts for conversions/errors |

### Shopify App Exclusive Secrets

| Secret | Type | Required | Purpose |
|--------|------|----------|---------|
| `SHOPIFY_API_KEY` | String | ✅ REQUIRED | Shopify API credentials |
| `SHOPIFY_API_SECRET` | String | ✅ REQUIRED | Shopify app secret |
| `SHOPIFY_SCOPES` | String | ⚠️ Config | Shopify app scopes (may be in wrangler.toml) |

## Validation Checklist

### Development Environment

**Before running `npm run dev` or `wrangler dev`**:

- [ ] `ADMIN_TOKEN` is set (at least 32 characters)
- [ ] `OAUTH_ENCRYPTION_KEY` is set (32-byte hex string for AES-256)
- [ ] `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` are set
- [ ] One email provider key is set (`EMAIL_API_KEY` or `SENDGRID_API_KEY` or `BREVO_API_KEY`)
- [ ] `STRIPE_SECRET_KEY` or `RAZORPAY_KEY_ID`/`RAZORPAY_KEY_SECRET` is set (or both)
- [ ] `.dev.vars` file exists and is in `.gitignore`

**Commands to verify**:

```bash
# Check .dev.vars file exists
ls config/.dev.vars

# Verify it's in .gitignore
grep ".dev.vars" .gitignore

# Run startup validation
npm run validate:env    # custom script to check critical secrets
```

### Staging Environment

**Before deploying to staging**:

```bash
# List all secrets set in Cloudflare (staging environment)
wrangler secret list --env staging

# Compare against REQUIRED_SECRETS list (should be complete)
```

### Production Environment

**Before deploying to production**:

```bash
# Full audit of all required + recommended secrets
./scripts/secrets-audit.ps1 -Environment production -CheckAll

# Deployment checklist
- [ ] All REQUIRED secrets are set (list above)
- [ ] All recommended secrets are set (optional ones should be too)
- [ ] Rollover tokens are empty (no stale rotation state)
- [ ] Previous secrets have been cleared from old rotations
- [ ] Deployment approved by security/ops team
```

## Deployment Procedure

### Create Secrets (New Environment)

#### Automated (Recommended)

```powershell
# From visibility-marketing root
cd d:\coding\clodo-dev-site\visibility-marketing

# Show planned secrets (dry-run)
.\scripts\setup-secrets.ps1 -Environment production -Worker both -ShowPlan

# Interactive provisioning (prompts for each value)
.\scripts\setup-secrets.ps1 -Environment production -Worker both
```

#### Manual (Per-Secret)

```bash
# Analytics worker
cd d:\coding\clodo-dev-site\visibility-analytics\config

wrangler secret put ADMIN_TOKEN --env production
wrangler secret put OAUTH_ENCRYPTION_KEY --env production
wrangler secret put GOOGLE_CLIENT_ID --env production
wrangler secret put GOOGLE_CLIENT_SECRET --env production
# ... (repeat for all required secrets)

# Marketing marketer package
cd d:\coding\clodo-dev-site\visibility-marketing\packages\marketer

wrangler secret put ADMIN_TOKEN --env production
wrangler secret put SYSTEM_TOKEN --env production
wrangler secret put AGENT_TOKEN --env production
# ... (repeat for all required secrets)

# Marketing analytics dashboard package
cd d:\coding\clodo-dev-site\visibility-marketing\packages\analytics

wrangler secret put SYSTEM_TOKEN --env production
wrangler secret put ADMIN_TOKEN --env production
# ... (if analytics package has its own secrets)
```

### Update Secrets (No Rotation)

Simply set the new value — it overwrites the old one **immediately** across all edge locations.

```bash
wrangler secret put ADMIN_TOKEN --env production
# [Paste new value]
# [Confirm]
```

**Impact**: Any request currently in-flight using the old token will fail. Best done during low-traffic window.

### Rotate Secrets (Zero-Downtime)

#### Step 1: Set Rollover Token (Analytics)

For analytics, `ADMIN_TOKEN` and `INTERNAL_SECRET` now support rollover:

```bash
cd d:\coding\clodo-dev-site\visibility-analytics\config

# Set the NEW admin token value as primary
wrangler secret put ADMIN_TOKEN --env production
# [Paste: new-admin-token-value]

# Set OLD token(s) as rollover (comma-separated for multiple old tokens)
wrangler secret put ADMIN_TOKEN_ROLLOVER --env production
# [Paste: old-admin-token-1,old-admin-token-2]

# Deploy worker (picks up new secrets immediately)
wrangler deploy
```

During transition window, the worker accepts both old and new tokens via timing-safe comparison.

#### Step 2: Update Callers

Update all clients/callers to use the new token value:
- Marketing worker → analytics: update service binding calls to send `Authorization: Bearer {new-token}`
- External integrations: update API calls to send new token

```bash
# Monitor transition window (e.g., 24-48 hours)
# Check logs for failed 401s on old token value
```

#### Step 3: Clear Rollover

Once all callers have updated (zero old-token failures):

```bash
cd d:\coding\clodo-dev-site\visibility-analytics\config

wrangler secret put ADMIN_TOKEN_ROLLOVER --env production
# [Paste: (empty)]
# Or delete entirely

wrangler deploy
```

#### Step 4: Document and Monitor

Log the rotation:
- Old token value (masked or hashed)
- Rotation timestamp
- Rollover window duration
- Callers updated

## Cross-Worker Synchronization

### Shared Secret Sync Procedure

When rotating **shared secrets** (`ADMIN_TOKEN`, `SYSTEM_TOKEN`, `INTERNAL_SECRET`), both analytics and marketing must be updated **within minutes** to avoid authentication failures between workers.

```bash
# 1. Update analytics
cd d:\coding\clodo-dev-site\visibility-analytics\config
wrangler secret put ADMIN_TOKEN --env production
# [New value]

# 2. Deploy analytics immediately
wrangler deploy

# 3. Update marketing (both packages)
cd d:\coding\clodo-dev-site\visibility-marketing
.\scripts\setup-secrets.ps1 -Environment production -Worker both -UpdateSharedSecrets

# 4. Deploy marketing
cd packages/marketer && wrangler deploy
cd ../analytics && wrangler deploy

# 5. Verify service binding communication
curl https://visibility-analytics.workers.dev/health
curl https://visibility-marketing.workers.dev/health
```

### Verification Checklist

```bash
# 1. Verify analytics accepts inbound events from marketing
curl -X POST https://visibility-analytics.workers.dev/api/events \
  -H "Authorization: Bearer ${ADMIN_TOKEN}" \
  -H "cf-worker: visibility-marketing" \
  -d '{"type":"test.event","source":"visibility-marketing"}'
# Expected: 200 OK

# 2. Verify marketing receives event forwardings from analytics
curl -X POST https://visibility-marketing.workers.dev/events \
  -H "cf-worker: visibility-analytics" \
  -H "Content-Type: application/json" \
  -d '{"type":"user.signup","email":"test@example.com"}'
# Expected: 200 OK or appropriate response

# 3. Check analytics logs for service binding detection
curl https://visibility-analytics.workers.dev/admin/health?admin \
  -H "Authorization: Bearer ${ADMIN_TOKEN}" \
  | grep -i "service_binding\|cf-worker"
```

## Secret Rotation Calendar

Maintain a rotation schedule to ensure tokens don't become stale:

| Secret | Frequency | Last Rotated | Next Rotation | Owner |
|--------|-----------|--------------|---------------|-------|
| `ADMIN_TOKEN` | 90 days | 2026-01-15 | 2026-04-15 | Security Team |
| `SYSTEM_TOKEN` | 90 days | 2026-01-15 | 2026-04-15 | Security Team |
| `AGENT_TOKEN` | 90 days | 2026-01-18 | 2026-04-18 | Ops Team |
| `WEBHOOK_TOKEN` | 180 days | 2025-09-01 | 2026-09-01 | Ops Team |
| `OAUTH_ENCRYPTION_KEY` | 365 days | 2025-03-24 | 2026-03-24 | Security Team |
| `EMAIL_API_KEY` | 365 days | 2025-03-15 | 2026-03-15 | Ops Team |
| API keys (Google, Stripe, etc.) | 365 days | As set | TBD | Respective Team |

## Troubleshooting

### "Unauthorized" Errors After Rotation

**Symptom**: `401 Unauthorized` or `403 Forbidden` after updating a token.

**Diagnosis**:
1. Verify the new token was set: `wrangler secret list --env production | grep TOKEN_NAME`
2. Verify the worker re-deployed: Check Cloudflare dashboard for recent deployment timestamp
3. Check logs for the specific secret that failed

**Fix**:
```bash
# Re-read the secret from Cloudflare to confirm it's correct
wrangler secret list --env production

# Restart the worker/purge edge cache
wrangler publish

# Or revert to old token temporarily as a safety fallback
wrangler secret put TOKEN_NAME --env production
# [Paste old value]
wrangler publish
```

### Service Binding Calls Failing (Analytics ↔ Marketing)

**Symptom**: `502 Bad Gateway` or `500 Internal Server Error` on service binding calls.

**Diagnosis**:
1. Check that both workers have the **same** `ADMIN_TOKEN` and `SYSTEM_TOKEN` values
2. Verify the calling worker has the correct `cf-worker` header value
3. Check if one worker is in a bad deployment state

**Fix**:
```bash
# 1. Verify tokens match
echo "Analytics ADMIN_TOKEN:" && wrangler secret list --env production | grep ADMIN_TOKEN
cd ../../visibility-marketing/packages/marketer
echo "Marketing ADMIN_TOKEN:" && wrangler secret list --env production | grep ADMIN_TOKEN

# 2. If mismatch, re-sync
cd ../../visibility-analytics/config
wrangler secret put ADMIN_TOKEN --env production
# [Get the value from visibility-marketing, paste it]

# 3. Re-deploy both
wrangler deploy
cd ../../../visibility-marketing/packages/marketer
wrangler deploy
```

### "ADMIN_TOKEN not set" Error at Startup

**Symptom**: Worker fails to start, supervisor logs show `Server misconfiguration: required secrets missing`.

**Diagnosis**: The `validateRequiredSecrets()` check in `index-notification.mjs` detected a missing token.

**Fix**:
```bash
# Verify the secret is set
wrangler secret list --env production

# If missing, set it
wrangler secret put ADMIN_TOKEN --env production
# [Paste value]

# Redeploy
wrangler deploy

# Verify deployment succeeded
curl https://visibility-analytics.workers.dev/health
# Should return 200 OK
```

## Backup & Recovery

### Export Secrets (for Disaster Recovery)

⚠️ **CONFIDENTIAL**: Export only for backup purposes. Encrypt and store securely.

```bash
# Export all secrets (Cloudflare does NOT allow direct export — use your vault)
# Use your secrets manager (Vault, LastPass, 1Password, etc.) to document:
# - Worker name
# - Environment
# - Secret key names (values should never be in version control)
# - Rotation policy
```

### Incident Response: Compromised Token

If a token is compromised:

1. **Immediately rotate it** using the zero-downtime procedure above
2. **Invalidate the old token** on the provider side (e.g., revoke in Google Cloud, Stripe, etc.)
3. **Review access logs** for the compromised token (last 24-48 hours)
4. **Notify affected teams** and update documentation
5. **Document** the incident in your security log

## Related Documents

- `SECRETS_RUNBOOK.md` (visibility-marketing) — Marketing-specific setup
- [wrangler.toml](config/wrangler.toml) — Current secrets inventory (comments)
- `.dev.vars` — Local development secrets (in .gitignore)
- `scripts/secrets-audit.ps1` — Validation script (to-be-created)
