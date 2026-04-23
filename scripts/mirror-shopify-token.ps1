$ErrorActionPreference = 'Stop'
$repoRoot = Join-Path $PSScriptRoot '..'
$tokFile = Join-Path $env:TEMP 'shopify-admin-token.txt'
if (-not (Test-Path $tokFile)) { throw "Token file missing at $tokFile" }
$tok = [System.IO.File]::ReadAllText($tokFile).Trim()

$devVars = Resolve-Path (Join-Path $repoRoot 'config/.dev.vars')
$raw = [System.IO.File]::ReadAllText($devVars)

if ($raw -match '(?m)^SHOPIFY_ADMIN_TOKEN=') {
  $new = [regex]::Replace($raw, '(?m)^SHOPIFY_ADMIN_TOKEN=.*$', "SHOPIFY_ADMIN_TOKEN=$tok")
  Write-Host "Replaced existing SHOPIFY_ADMIN_TOKEN entry"
} else {
  $block = @"

# Shopify worker dedicated admin token (proxy-only; mirrors secret stored in
# shopify-seo-app Cloudflare Worker). Rotate via scripts/put-shopify-admin-token.ps1.
SHOPIFY_ADMIN_TOKEN=$tok
"@
  $new = $raw.TrimEnd("`r", "`n") + $block + "`n"
  Write-Host "Appended SHOPIFY_ADMIN_TOKEN entry"
}

[System.IO.File]::WriteAllText($devVars, $new, (New-Object System.Text.UTF8Encoding $false))

Get-Content $devVars | Select-String '^SHOPIFY_ADMIN_TOKEN=' | ForEach-Object {
  $v = ($_.Line -split '=', 2)[1]
  "mirrored: SHOPIFY_ADMIN_TOKEN=***" + $v.Substring($v.Length - 4)
}

Remove-Item $tokFile -Force -ErrorAction SilentlyContinue
Write-Host "Cleaned up $tokFile"
