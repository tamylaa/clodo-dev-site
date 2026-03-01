# run-e2e.ps1
#
# Playwright E2E runner for chart tests.
# Uses inject-test-user.mjs to create a session in KV (Google OAuth app,
# no login page to automate).
#
# Usage:
#   .\scripts\playwright\run-e2e.ps1
#   .\scripts\playwright\run-e2e.ps1 -Email clodoprod@gmail.com
#

param(
    [string]$Email
)

$ErrorActionPreference = 'Stop'

$storageFile = 'tests/e2e/storageState.json'

# Check if we need a fresh session
if (Test-Path $storageFile) {
    $prompt = Read-Host "Storage state exists. Create fresh session? (y/n)"
    if ($prompt -eq 'n') {
        Write-Host "Using existing storage state" -ForegroundColor Cyan
    } else {
        Remove-Item $storageFile -Force
    }
}

# If storage doesn't exist, create it
if (-not (Test-Path $storageFile)) {
    if (-not $Email) {
        $Email = Read-Host "Enter email (for visibility.clodo.dev session)"
    }
    Write-Host "Creating test session for $Email ..." -ForegroundColor Cyan
    node scripts/playwright/save-storage.mjs $Email
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Failed to create storage state"
        exit 1
    }
}

Write-Host "Running chart structure E2E tests..." -ForegroundColor Green
npm run test:e2e:chart

exit $LASTEXITCODE
