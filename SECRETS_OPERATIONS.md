# Secrets Operations Quick-Start Guide

This guide covers the day-to-day operations for managing secrets across the Clodo worker ecosystem.

## Prerequisites

- PowerShell 5.0+ (for `.ps1` scripts)
- `wrangler` CLI installed and authenticated: `wrangler whoami`
- Access to Cloudflare dashboard for your account

## Choose Your Path

### Path A: New Environment Setup (First Time)

**Example**: Setting up production for the first time

```bash
# Navigate to visibility-marketing (has the unified setup script)
cd d:\coding\clodo-dev-site\visibility-marketing

# Dry-run: see all secrets that will be created
.\scripts\setup-secrets.ps1 -Environment production -Worker both -ShowPlan

# Interactive setup (will prompt for each secret value)
.\scripts\setup-secrets.ps1 -Environment production -Worker both

# Verify all secrets were created correctly
cd ..\visibility-analytics\scripts
.\secrets-validate.ps1 -Environment production -Full -CheckSharedSecrets
```

### Path B: Update a Single Secret (No Rotation)

**Example**: Google Client Secret changed

```bash
# Analytics worker
cd d:\coding\clodo-dev-site\visibility-analytics\config
wrangler secret put GOOGLE_CLIENT_SECRET --env production
# [Paste new value, press Enter, confirm]

# Deploy the worker (should be automatic, but explicit is safer)
wrangler deploy

# Test health endpoint
curl https://visibility-analytics.workers.dev/health
```

### Path C: Rotate a Shared Secret (Zero-Downtime)

**Scenario**: Rotating `ADMIN_TOKEN` (used by both analytics and marketing)

```bash
# Step 1: Save the current value (from Cloudflare dashboard, or skip if you're setting entirely new)
# You'll need this for ADMIN_TOKEN_ROLLOVER

# Step 2: Update Analytics with new primary + old as rollover
cd d:\coding\clodo-dev-site\visibility-analytics\config

wrangler secret put ADMIN_TOKEN --env production
# [Paste: new-admin-token-value]

wrangler secret put ADMIN_TOKEN_ROLLOVER --env production
# [Paste: old-admin-token-value-1,old-admin-token-value-2]

wrangler deploy

# Step 3: Update Marketing workers (they use the same token)
cd d:\coding\clodo-dev-site\visibility-marketing\packages\marketer

wrangler secret put ADMIN_TOKEN --env production
# [Paste: new-admin-token-value]  (SAME as analytics)

wrangler secret put ADMIN_TOKEN_ROLLOVER --env production
# [Paste: old-admin-token-value-1,old-admin-token-value-2]  (SAME as analytics)

wrangler deploy

# Step 4: Update Analytics dashboard package (if it has separate config)
cd ../analytics
# Check if it has its own wrangler.toml and secrets
grep -A 5 "ADMIN_TOKEN" wrangler.toml
# If yes, repeat secret updates here

# Step 5: Monitor transition (1-2 hours typically)
# Check Cloudflare logs for 401 errors with old token value
# Once none appear, proceed to step 6

# Step 6: Clear rollover (cleanup old tokens)
cd d:\coding\clodo-dev-site\visibility-analytics\config
wrangler secret put ADMIN_TOKEN_ROLLOVER --env production
# [Paste: (leave empty)]

cd d:\coding\clodo-dev-site\visibility-marketing\packages\marketer
wrangler secret put ADMIN_TOKEN_ROLLOVER --env production
# [Paste: (leave empty)]

# Step 7: Verify transition complete
.\scripts\secrets-validate.ps1 -Environment production -Full -CheckSharedSecrets
```

### Path D: Verify Cross-Worker Sync

**Checks that shared secrets are synchronized**:

```bash
cd d:\coding\clodo-dev-site\visibility-analytics\scripts

.\secrets-validate.ps1 -Environment production -CheckSharedSecrets

# Output should show:
#   ✓ ADMIN_TOKEN (both workers)
#   ✓ SYSTEM_TOKEN (both workers)
```

### Path E: Recover from Desync

**If analytics and marketing have different values for ADMIN_TOKEN**:

```bash
# 1. Decide which value is "source of truth" (usually the most recently updated one)
# 2. Note the correct value

# 3. Update all workers to use the correct value (analytics first, then marketing)
cd d:\coding\clodo-dev-site\visibility-analytics\config
wrangler secret put ADMIN_TOKEN --env production
# [Paste: correct-value]
wrangler deploy

cd d:\coding\clodo-dev-site\visibility-marketing\packages\marketer
wrangler secret put ADMIN_TOKEN --env production
# [Paste: correct-value]
wrangler deploy

# 4. Verify sync
cd d:\coding\clodo-dev-site\visibility-analytics\scripts
.\secrets-validate.ps1 -Environment production -CheckSharedSecrets
```

## Common Commands Reference

### List All Secrets for a Worker

```bash
# Analytics
cd d:\coding\clodo-dev-site\visibility-analytics\config
wrangler secret list --env production

# Marketing marketer
cd d:\coding\clodo-dev-site\visibility-marketing\packages\marketer
wrangler secret list --env production
```

### Set a Secret

```bash
wrangler secret put SECRET_NAME --env production
# Paste value and press Enter
```

### Delete/Clear a Secret

```bash
# Cloudflare doesn't have native delete — we "clear" by setting to empty
wrangler secret put SECRET_NAME --env production
# [Paste empty line]
# Or just set a new value
```

### Validate All Secrets (Quick Check)

```bash
cd d:\coding\clodo-dev-site\visibility-analytics\scripts
.\secrets-validate.ps1 -Environment production
```

### Validate All Secrets (Full Check + Sync)

```bash
cd d:\coding\clodo-dev-site\visibility-analytics\scripts
.\secrets-validate.ps1 -Environment production -Full -CheckSharedSecrets
```

## Secrets by Environment

### Development (`development`)

- Use `.dev.vars` file in each worker directory
- Sourced automatically by `wrangler dev`
- Never commit to git (already in `.gitignore`)
- Can be unique per developer (local testing)

**File locations**:
- `d:\coding\clodo-dev-site\visibility-analytics\config\.dev.vars`
- `d:\coding\clodo-dev-site\visibility-marketing\packages\marketer\.dev.vars`
- `d:\coding\clodo-dev-site\visibility-marketing\packages\analytics\.dev.vars` (if exists)

### Staging (`staging`)

- Set via `wrangler secret put SECRET_NAME --env staging`
- Shared across team members
- Used for pre-production testing
- Should match production except for non-critical values (e.g., TEST_KEY)

### Production (`production`)

- Set via `wrangler secret put SECRET_NAME --env production`
- Must be reviewed/approved before setting
- Never store in `.dev.vars` or source control
- Requires careful rotation procedure (see Path C)

## Trouble Diagnosis

### "401 Unauthorized" errors after secret update

1. **Restart the worker**:
   ```bash
   cd <worker-config-dir>
   wrangler deploy
   ```

2. **Verify secret is set**:
   ```bash
   wrangler secret list --env production | grep TOKEN_NAME
   ```

3. **Check logs**:
   - Go to Cloudflare Dashboard → Analytics → Logs
   - Filter by worker and status code 401
   - Check timestamp of request vs. secret update

### "Unauthorized — service binding or admin required" after rotation

This means `INTERNAL_SECRET` or service binding auth is failing.

1. **Verify shared secrets match** (see Path D)
2. **Check that both workers deployed** after secret update
3. **Test service binding call**:
   ```bash
   curl -X POST https://visibility-analytics.workers.dev/api/events \
     -H "Authorization: Bearer your-admin-token" \
     -H "Content-Type: application/json" \
     -d '{"type":"test","source":"visibility-marketing"}'
   ```
   Should return `200` or structured error, not `403`.

### "ADMIN_TOKEN_MISSING" or 403 on `/admin/*` checks

Common causes:
- Using the wrong local env variable name (`ADMIN_API_TOKEN` instead of `ADMIN_TOKEN`/`ADMIN_TOKEN_ROLLOVER`)
- Token rotation in progress where rollover is still the active accepted token

Quick check command:

```bash
npm run check:admin-token
```

This reads `config/.dev.vars`, probes `/admin/insights`, and prints which token source is currently active without printing secret values.

Use this PowerShell check (safe: does not print token values):

```powershell
$lines = Get-Content 'config/.dev.vars'
$admin = (($lines | Where-Object { $_ -match '^ADMIN_TOKEN=' } | Select-Object -First 1) -replace '^ADMIN_TOKEN=', '').Trim()
$roll = (($lines | Where-Object { $_ -match '^ADMIN_TOKEN_ROLLOVER=' } | Select-Object -First 1) -replace '^ADMIN_TOKEN_ROLLOVER=', '').Trim()

function Test-AdminToken([string]$name, [string]$token) {
   if (-not $token) { Write-Output ("$name=MISSING"); return }
   try {
      $resp = Invoke-WebRequest -UseBasicParsing -Headers @{ Authorization = "Bearer $token" } -Uri 'https://visibility.clodo.dev/admin/insights' -Method GET -TimeoutSec 30
      Write-Output ("$name=" + [int]$resp.StatusCode)
   } catch {
      if ($_.Exception.Response) {
         Write-Output ("$name=" + [int]$_.Exception.Response.StatusCode)
      } else {
         Write-Output ("$name=ERROR")
      }
   }
}

Test-AdminToken 'ADMIN_TOKEN_STATUS' $admin
Test-AdminToken 'ADMIN_TOKEN_ROLLOVER_STATUS' $roll
```

Interpretation:
- `ADMIN_TOKEN_STATUS=200`: primary token is active
- `ADMIN_TOKEN_STATUS=403` and `ADMIN_TOKEN_ROLLOVER_STATUS=200`: rotation window is active; use rollover token for checks until rotation finalization

If a local script expects `ADMIN_API_TOKEN`, set it from the active value before running:

```powershell
$env:ADMIN_API_TOKEN = $roll   # or $admin, whichever returned 200
```

### "Server misconfiguration: required secrets missing" at startup

1. **Check startup validation in logs**:
   - Worker won't start if `ADMIN_TOKEN` is missing
   - Go to Cloudflare Dashboard → Workers → visibility-analytics → Logs

2. **Set the missing secret**:
   ```bash
   cd d:\coding\clodo-dev-site\visibility-analytics\config
   wrangler secret put ADMIN_TOKEN --env production
   # [Paste value]
   wrangler deploy
   ```

3. **Verify**:
   ```bash
   curl https://visibility-analytics.workers.dev/health
   ```
   Should return `200 OK`.

## Monthly Maintenance Checklist

- [ ] **Week 1**: Review SECRETS_MANAGEMENT.md for upcoming rotations
- [ ] **Week 2**: Run `secrets-validate.ps1 -Full` on all environments
- [ ] **Week 3**: Check rotation calendar (see SECRETS_MANAGEMENT.md)
  - Any secrets due for rotation in the next 30 days?
  - Schedule rotation windows (preferably low-traffic times)
- [ ] **Week 4**: Document any secret updates in your security log
  - Old token value (hashed)
  - New token value (hashed)
  - Rotation date/time
  - Owner/approver

## Related Documents

- **[SECRETS_MANAGEMENT.md](../SECRETS_MANAGEMENT.md)** — Comprehensive secrets strategy, rotation procedures
- **[SECRETS_RUNBOOK.md](../../visibility-marketing/SECRETS_RUNBOOK.md)** — Marketing-specific setup
- **[config/wrangler.toml](../config/wrangler.toml)** — Current required/optional secrets
- **[script: setup-secrets.ps1](../../visibility-marketing/scripts/setup-secrets.ps1)** — Interactive setup
- **[script: secrets-validate.ps1](./secrets-validate.ps1)** — Validation and verification

## Support

For questions or issues:
1. Check SECRETS_MANAGEMENT.md (Troubleshooting section)
2. Review worker logs in Cloudflare Dashboard
3. Run `secrets-validate.ps1 -Full` to check for configuration errors
4. Contact the Security or Ops team if rotation is needed
