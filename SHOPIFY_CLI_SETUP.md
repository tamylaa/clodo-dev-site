# Shopify CLI Setup Guide

Configuration-driven app creation using Shopify CLI instead of manual Partner dashboard clicks.

## Setup (One-Time)

```bash
# 1. Install Shopify CLI and app package
npm install

# 2. Authenticate with Shopify Partners
shopify auth logout  # (if already logged in)
shopify auth login

# You'll be prompted to:
# - Select your Shopify Partners organization
# - Grant CLI access to manage your apps
# - Confirm the authentication
```

## Create the App

Replace `my-org-name` with your actual Partners organization name:

```bash
# From the root workspace directory
cd shopify-app

# Create fresh app (if this is first time)
shopify app create

# CLI will automatically:
# ✓ Use shopify.app.toml as manifest
# ✓ Create app in Partners dashboard
# ✓ Register OAuth redirect URIs
# ✓ Set up GDPR webhook subscriptions
# ✓ Generate SHOPIFY_API_KEY and SHOPIFY_API_SECRET
```

## Update Existing App Configuration

If the app already exists in Partners and you want to update it:

```bash
# Sync all config from shopify.app.toml to Partners dashboard
shopify app config link

# This updates:
# ✓ App name and description
# ✓ Scopes
# ✓ OAuth redirect URIs
# ✓ GDPR webhooks
# ✓ Admin preferences URL
# ✓ Embedded admin app setting
```

## Store Secrets Locally After Creation

Once the CLI creates the app, it generates credentials. Store them:

```bash
# Set Shopify API credentials (obtained from Partners app page)
wrangler secret put SHOPIFY_API_KEY
# Paste the client ID from Partners dashboard

wrangler secret put SHOPIFY_API_SECRET
# Paste the client secret from Partners dashboard

# Optional: if using Google Search Console integration
wrangler secret put GOOGLE_CLIENT_ID
wrangler secret put GOOGLE_CLIENT_SECRET
```

## Verify Configuration

```bash
# Check that shopify.app.toml is valid
shopify app validate

# Show current app info and configuration
shopify app info
```

## Development Workflow

```bash
# Start local dev server with CLI integration
shopify app dev

# This automatically:
# ✓ Starts wrangler dev at http://localhost:8788
# ✓ Exposes tunnel to Partners dashboard
# ✓ Enables real-time webhook testing

# In separate terminal, run tests:
npm run test:watch
```

## Deploy to Production

```bash
# 1. First ensure all KV namespaces are created (replace PLACEHOLDER_* in wrangler.toml)
wrangler kv:namespace create SESSIONS
wrangler kv:namespace create SHOP_DATA

# 2. Deploy both workers
wrangler deploy --config config/wrangler.toml        # visibility-analytics
cd shopify-app && wrangler deploy                     # shopify-seo-app

# 3. (Optional but recommended) Use CLI to sync any final config changes
shopify app config link

# 4. Test on Shopify dev store:
#    - Install the app from Partners dashboard
#    - Complete OAuth flow
#    - Verify extraction triggers
#    - Check dashboard renders properly
```

## Manifest Structure Reference

**shopify.app.toml** controls:
- `scopes` — OAuth permission requests
- `title` — App name in admin and Partners
- `api_version` — Must match wrangler.toml `SHOPIFY_API_VERSION`
- `[app]` section:
  - `url` — Base app URL (links to wrangler.toml `APP_URL`)
  - `auth.redirect_urls` — OAuth callback endpoints
  - `embedded` — Whether to embed in Shopify admin
  - `preferences_url` — Settings page URL
- `[[webhooks]]` — GDPR + event subscriptions
- `[pos]` — Billing/payment configuration

**All values derived from**:
- `wrangler.toml [vars]` for APP_URL and SHOPIFY_API_VERSION
- `src/config/constants.mjs` for APP_NAME and feature flags
- `src/billing/plans.mjs` for billing config

## Troubleshooting

```bash
# If auth fails or expires
shopify auth logout
shopify auth login

# If you can't find the app option to link/update
shopify app list        # Shows all apps you can manage

# If webhooks aren't registering
shopify app config link --reset    # Force re-sync

# Debug mode for detailed output
shopify app dev --verbose
```

## Key Differences from Manual Setup

| Step | Manual Dashboard | Shopify CLI |
|------|-----------------|------------|
| Create app | 1. Partners → Apps → Create → Fill 10 fields | 1. `shopify app create` |
| Update config | 2. Edit each field in Partners UI | 2. Edit .toml + `shopify app config link` |
| Register webhooks | 3. Manually paste 3 webhook URLs | 3. Automatic via [[webhooks]] in .toml |
| Store credentials | 4. Copy/paste to wrangler secret | 4. CLI guides you with `wrangler secret put` |
| Deploy to prod | 5. Run wrangler deploy commands | 5. Same (CLI doesn't deploy, just configures) |

---

**Current Status**:
- ✅ shopify.app.toml created with all config
- ✅ Shopify CLI installed in package.json
- ✅ Ready for `shopify auth login` → `shopify app create`
- ⏳ Pending: Run CLI commands to create/link app
