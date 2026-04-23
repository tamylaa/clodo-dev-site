$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
  $cfTok = (Get-Content config/.dev.vars | Select-String '^CLOUDFLARE_API_TOKEN=').ToString().Split('=', 2)[1].Trim()
  $acct  = (Get-Content config/.dev.vars | Select-String '^CLOUDFLARE_ACCOUNT_ID=').ToString().Split('=', 2)[1].Trim()
  $env:CLOUDFLARE_API_TOKEN  = $cfTok
  $env:CLOUDFLARE_ACCOUNT_ID = $acct
  Write-Host ("CF token: ***{0}  account: {1}" -f $cfTok.Substring($cfTok.Length - 4), $acct)

  $tok = [System.IO.File]::ReadAllText((Join-Path $env:TEMP 'shopify-admin-token.txt')).Trim()
  Write-Host ("Uploading ADMIN_TOKEN (len {0}, suffix ***{1}) to shopify-seo-app" -f $tok.Length, $tok.Substring($tok.Length - 4))

  # Build JSON payload: { "ADMIN_TOKEN": "<value>" }
  $payload = @{ ADMIN_TOKEN = $tok } | ConvertTo-Json -Compress
  $jsonPath = Join-Path $env:TEMP 'shopify-secrets.json'
  [System.IO.File]::WriteAllText($jsonPath, $payload, (New-Object System.Text.UTF8Encoding $false))
  Write-Host "Wrote secrets payload to $jsonPath"

  Push-Location shopify-app
  try {
    & npx --no-install wrangler secret bulk $jsonPath
    $exit = $LASTEXITCODE
  } finally {
    Pop-Location
  }
  Remove-Item $jsonPath -Force -ErrorAction SilentlyContinue
  Write-Host "wrangler exit code: $exit"
  exit $exit
} finally {
  Pop-Location
}
