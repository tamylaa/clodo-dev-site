# Secrets Management - Validation & Verification Script
# 
# Usage:
#   .\scripts\secrets-validate.ps1 -Environment production -Mode full
#   .\scripts\secrets-validate.ps1 -Environment development -Mode quick
#
# Validates that all required/recommended secrets are set across workers

param(
    [Parameter(Mandatory = $false)]
    [ValidateSet('development', 'staging', 'production')]
    [string]$Environment = 'development',

    [Parameter(Mandatory = $false)]
    [ValidateSet('quick', 'full')]
    [string]$Mode = 'quick',

    [Parameter(Mandatory = $false)]
    [switch]$CheckSharedSecrets
)

$ErrorActionPreference = 'Stop'

# Color codes
$ColorError = 'Red'
$ColorWarn = 'Yellow'
$ColorOk = 'Green'

Write-Host "====================================================================="
Write-Host "Secrets Validation - $Environment environment ($Mode mode)"
Write-Host "====================================================================="
Write-Host ""

# Define secret categories
$REQUIRED_SECRETS = @(
    'ADMIN_TOKEN',
    'OAUTH_ENCRYPTION_KEY',
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET'
)

$RECOMMENDED_SECRETS = @(
    'EMAIL_API_KEY',
    'STRIPE_SECRET_KEY',
    'SLACK_WEBHOOK_URL',
    'PAGESPEED_API_KEY'
)

$MARKETING_REQUIRED = @(
    'ADMIN_TOKEN',
    'SYSTEM_TOKEN',
    'AGENT_TOKEN',
    'WEBHOOK_TOKEN',
    'AFFILIATE_AUTH_SECRET',
    'WEBHOOK_SIGNING_SECRET',
    'EMAIL_API_KEY',
    'SLACK_WEBHOOK_URL'
)

$OPTIONAL_SECRETS = @(
    'TEST_KEY',
    'INTERNAL_SECRET',
    'SYSTEM_TOKEN',
    'GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_KEY'
)

# Helper function: List secrets in Cloudflare
function Get-CloudflareSecrets {
    param([string]$Worker, [string]$Env)
  
    try {
        $output = wrangler secret list --env $Env 2>&1
        if ($LASTEXITCODE -eq 0) {
            # Parse wrangler output to extract secret names
            $secrets = $output | Where-Object { $_ -match '^\s*\w+\s*' } | ForEach-Object { $_.Trim().Split()[0] }
            return $secrets
        }
        else {
            Write-Host "Failed to list secrets for $Worker in $Env" -ForegroundColor $ColorError
            return @()
        }
    }
    catch {
        Write-Host "Error reading secrets: $_" -ForegroundColor $ColorError
        return @()
    }
}

# Helper function: Check local .dev.vars
function Test-DevVars {
    param([string]$Path)
  
    if (-not (Test-Path $Path)) {
        return @{ exists = $false; count = 0; secrets = @() }
    }
  
    $content = Get-Content $Path -Raw
    $secrets = [regex]::Matches($content, '^\s*(\w+)=', [System.Text.RegularExpressions.RegexOptions]::Multiline) | ForEach-Object { $_.Groups[1].Value }
  
    return @{ exists = $true; count = $secrets.Count; secrets = $secrets }
}

# =====================================================================
# Analytics Worker Validation
# =====================================================================

Write-Host "[ANALYTICS WORKER]" -ForegroundColor 'Cyan'
Write-Host "----------------------------------------------------------------------"

Push-Location "d:\coding\clodo-dev-site\visibility-analytics\config" -EA SilentlyContinue

if ($Environment -eq 'development') {
    # Check .dev.vars
    Write-Host ""
    Write-Host "Local Development (.dev.vars):"
    $devvars = Test-DevVars "$(Get-Location)\.dev.vars"
    if ($devvars.exists) {
        Write-Host "  [OK] .dev.vars exists ($($devvars.count) secrets)" -ForegroundColor $ColorOk
    
        foreach ($secret in $REQUIRED_SECRETS) {
            if ($secret -in $devvars.secrets) {
                Write-Host "    [+] $secret" -ForegroundColor $ColorOk
            }
            else {
                Write-Host "    [-] $secret (MISSING)" -ForegroundColor $ColorError
            }
        }
    }
    else {
        Write-Host "  [ERROR] .dev.vars NOT FOUND" -ForegroundColor $ColorError
        Write-Host "    Create: cp .dev.vars.example .dev.vars && edit .dev.vars" -ForegroundColor $ColorWarn
    }
}
else {
    # Check Cloudflare secrets
    Write-Host ""
    Write-Host "Cloudflare Secrets ($Environment):"
    $secrets = Get-CloudflareSecrets 'analytics' $Environment
  
    if ($secrets.Count -eq 0) {
        Write-Host "  [ERROR] No secrets found (worker may not exist or env is wrong)" -ForegroundColor $ColorError
    }
    else {
        Write-Host "  [OK] Found $($secrets.Count) secrets" -ForegroundColor $ColorOk
    
        # Check required
        $missing_required = @()
        foreach ($secret in $REQUIRED_SECRETS) {
            if ($secret -in $secrets) {
                Write-Host "    [+] $secret" -ForegroundColor $ColorOk
            }
            else {
                Write-Host "    [-] $secret (MISSING)" -ForegroundColor $ColorError
                $missing_required += $secret
            }
        }
    
        if ($Mode -eq 'full') {
            # Check recommended
            Write-Host ""
            Write-Host "  Recommended secrets:"
            foreach ($secret in $RECOMMENDED_SECRETS) {
                if ($secret -in $secrets) {
                    Write-Host "    [+] $secret" -ForegroundColor $ColorOk
                }
                else {
                    Write-Host "    [~] $secret (not set)" -ForegroundColor $ColorWarn
                }
            }
        }
    }
}

Pop-Location

# =====================================================================
# Marketing Worker (marketer package)
# =====================================================================

Write-Host ""
Write-Host "[MARKETING WORKER (marketer package)]" -ForegroundColor 'Cyan'
Write-Host "----------------------------------------------------------------------"

Push-Location "d:\coding\clodo-dev-site\visibility-marketing\packages\marketer" -EA SilentlyContinue

if ($Environment -eq 'development') {
    # Check .dev.vars
    Write-Host ""
    Write-Host "Local Development (.dev.vars):"
    $devvars = Test-DevVars "$(Get-Location)\.dev.vars"
    if ($devvars.exists) {
        Write-Host "  [OK] .dev.vars exists ($($devvars.count) secrets)" -ForegroundColor $ColorOk
    
        foreach ($secret in $MARKETING_REQUIRED) {
            if ($secret -in $devvars.secrets) {
                Write-Host "    [+] $secret" -ForegroundColor $ColorOk
            }
            else {
                Write-Host "    [-] $secret (MISSING)" -ForegroundColor $ColorError
            }
        }
    }
    else {
        Write-Host "  [ERROR] .dev.vars NOT FOUND" -ForegroundColor $ColorError
    }
}
else {
    # Check Cloudflare secrets
    Write-Host ""
    Write-Host "Cloudflare Secrets ($Environment):"
    $secrets = Get-CloudflareSecrets 'marketer' $Environment
  
    if ($secrets.Count -eq 0) {
        Write-Host "  [ERROR] No secrets found (worker may not exist or env is wrong)" -ForegroundColor $ColorError
    }
    else {
        Write-Host "  [OK] Found $($secrets.Count) secrets" -ForegroundColor $ColorOk
    
        # Check required
        foreach ($secret in $MARKETING_REQUIRED) {
            if ($secret -in $secrets) {
                Write-Host "    [+] $secret" -ForegroundColor $ColorOk
            }
            else {
                Write-Host "    [-] $secret (MISSING)" -ForegroundColor $ColorError
            }
        }
    }
}

Pop-Location

# =====================================================================
# Shared Secrets Sync Check
# =====================================================================

if ($Environment -ne 'development' -and $CheckSharedSecrets) {
    Write-Host ""
    Write-Host "[SHARED SECRETS SYNC CHECK]" -ForegroundColor 'Cyan'
    Write-Host "----------------------------------------------------------------------"
  
    $SHARED = @('ADMIN_TOKEN', 'SYSTEM_TOKEN')
  
    Push-Location "d:\coding\clodo-dev-site\visibility-analytics\config"
    $analytics_secrets = Get-CloudflareSecrets 'analytics' $Environment
    Pop-Location
  
    Push-Location "d:\coding\clodo-dev-site\visibility-marketing\packages\marketer"
    $marketing_secrets = Get-CloudflareSecrets 'marketer' $Environment
    Pop-Location
  
    foreach ($secret in $SHARED) {
        $in_analytics = $secret -in $analytics_secrets
        $in_marketing = $secret -in $marketing_secrets
    
        if ($in_analytics -and $in_marketing) {
            Write-Host "  [+] $secret (both workers)" -ForegroundColor $ColorOk
        }
        elseif ($in_analytics -and -not $in_marketing) {
            Write-Host "  [-] $secret (MISSING in marketing)" -ForegroundColor $ColorError
        }
        elseif ($in_marketing -and -not $in_analytics) {
            Write-Host "  [-] $secret (MISSING in analytics)" -ForegroundColor $ColorError
        }
        else {
            Write-Host "  [-] $secret (MISSING in both)" -ForegroundColor $ColorError
        }
    }
}

# =====================================================================
# Summary & Recommendations
# =====================================================================

Write-Host ""
Write-Host "====================================================================="
Write-Host "Summary" -ForegroundColor 'Cyan'
Write-Host "====================================================================="
Write-Host ""

if ($Environment -eq 'development') {
    Write-Host "[DEV MODE]"
    Write-Host "  * Ensure .dev.vars files contain all required secrets"
    Write-Host "  * Use: wrangler dev (picks up .dev.vars automatically)"
    Write-Host "  * Never commit .dev.vars to version control"
    Write-Host ""
}
else {
    Write-Host "[$([char]::ToUpper($Environment)) MODE]"
    Write-Host "  * All required secrets must be set in Cloudflare dashboard"
    Write-Host "  * Use: wrangler secret put SECRET_NAME --env $Environment"
    Write-Host "  * Verify: wrangler secret list --env $Environment"
    Write-Host ""
}

Write-Host "[TOKEN ROTATION]"
Write-Host "  * Shared tokens (ADMIN_TOKEN, SYSTEM_TOKEN) require sync between workers"
Write-Host "  * Update analytics FIRST, then marketing"
Write-Host "  * Use rollover tokens for zero-downtime rotation"
Write-Host ""

Write-Host "[QUICK REFERENCE]"
Write-Host "  * Setup both workers: .\scripts\setup-secrets.ps1 -Environment $Environment -Worker both"
Write-Host "  * Validate again: .\scripts\secrets-validate.ps1 -Environment $Environment -Mode full"
Write-Host "  * Check sync: .\scripts\secrets-validate.ps1 -Environment $Environment -CheckSharedSecrets"
