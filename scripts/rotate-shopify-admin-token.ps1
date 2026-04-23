#Requires -Version 5.1
<#
.SYNOPSIS
  Rotate the shopify-seo-app worker ADMIN_TOKEN and keep the local proxy in sync.

.DESCRIPTION
  1. Generates a fresh 32-byte URL-safe token.
  2. Writes it to the live `shopify-seo-app` worker via `wrangler secret bulk`
     (reads CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID from config/.dev.vars).
  3. Mirrors the value into config/.dev.vars as SHOPIFY_ADMIN_TOKEN so
     scripts/admin-browser-proxy.mjs can inject it on /shopify/* requests.
#>
$ErrorActionPreference = 'Stop'

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot '..')
Push-Location $repoRoot
try {
  $devVars = Join-Path $repoRoot 'config/.dev.vars'
  if (-not (Test-Path $devVars)) { throw "Missing $devVars" }

  $cfTok = (Get-Content $devVars | Select-String '^CLOUDFLARE_API_TOKEN=').ToString().Split('=', 2)[1].Trim()
  $acct  = (Get-Content $devVars | Select-String '^CLOUDFLARE_ACCOUNT_ID=').ToString().Split('=', 2)[1].Trim()
  if (-not $cfTok) { throw 'CLOUDFLARE_API_TOKEN missing in config/.dev.vars' }
  if (-not $acct)  { throw 'CLOUDFLARE_ACCOUNT_ID missing in config/.dev.vars' }
  $env:CLOUDFLARE_API_TOKEN  = $cfTok
  $env:CLOUDFLARE_ACCOUNT_ID = $acct
  Write-Host ("CF auth: token ***{0}  account {1}" -f $cfTok.Substring($cfTok.Length - 4), $acct)

  # Generate token
  $bytes = New-Object byte[] 32
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $tok = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
  Write-Host ("Generated ADMIN_TOKEN (len {0}, suffix ***{1})" -f $tok.Length, $tok.Substring($tok.Length - 4))

  # Push to Cloudflare (wrangler secret bulk accepts a JSON file path)
  $jsonPath = Join-Path $env:TEMP 'shopify-secrets.json'
  $payload  = @{ ADMIN_TOKEN = $tok } | ConvertTo-Json -Compress
  [System.IO.File]::WriteAllText($jsonPath, $payload, (New-Object System.Text.UTF8Encoding $false))
  try {
    Push-Location (Join-Path $repoRoot 'shopify-app')
    try {
      & npx --no-install wrangler secret bulk $jsonPath
      $wranglerExit = $LASTEXITCODE
    } finally {
      Pop-Location
    }
  } finally {
    Remove-Item $jsonPath -Force -ErrorAction SilentlyContinue
  }
  if ($wranglerExit -ne 0) { throw "wrangler secret bulk failed with exit code $wranglerExit" }

  # Mirror locally
  $raw = [System.IO.File]::ReadAllText($devVars)
  if ($raw -match '(?m)^SHOPIFY_ADMIN_TOKEN=') {
    $new = [regex]::Replace($raw, '(?m)^SHOPIFY_ADMIN_TOKEN=.*$', "SHOPIFY_ADMIN_TOKEN=$tok")
    Write-Host 'Replaced existing SHOPIFY_ADMIN_TOKEN entry in config/.dev.vars'
  } else {
    $block = @"

# Shopify worker dedicated admin token (proxy-only; mirrors secret stored in
# shopify-seo-app Cloudflare Worker). Rotate via scripts/rotate-shopify-admin-token.ps1.
SHOPIFY_ADMIN_TOKEN=$tok
"@
    $new = $raw.TrimEnd("`r", "`n") + $block + "`n"
    Write-Host 'Appended SHOPIFY_ADMIN_TOKEN to config/.dev.vars'
  }
  [System.IO.File]::WriteAllText($devVars, $new, (New-Object System.Text.UTF8Encoding $false))

  Write-Host ''
  Write-Host 'Summary:' -ForegroundColor Cyan
  Write-Host ('  live worker "shopify-seo-app" ADMIN_TOKEN = ***{0}' -f $tok.Substring($tok.Length - 4))
  Write-Host ('  config/.dev.vars SHOPIFY_ADMIN_TOKEN      = ***{0}' -f $tok.Substring($tok.Length - 4))
  Write-Host 'Restart scripts/admin-browser-proxy.mjs to pick up the new value.'
} finally {
  Pop-Location
}
