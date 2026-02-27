# run-e2e.ps1
#
# Interactive Playwright E2E runner for chart tests.
# Prompts for credentials to create storageState, then runs tests.
#
# Usage:
#   .\scripts\playwright\run-e2e.ps1
#

$ErrorActionPreference = 'Stop'

$storageFile = 'tests/e2e/storageState.json'

# Check if we need fresh credentials
if (Test-Path $storageFile) {
    $prompt = Read-Host "Storage state exists. Create fresh auth session? (y/n)"
    if ($prompt -eq 'n') {
        Write-Host "Using existing storage state" -ForegroundColor Cyan
    } else {
        Remove-Item $storageFile -Force
    }
}

# If storage doesn't exist, create it
if (-not (Test-Path $storageFile)) {
    $email = Read-Host "Enter email (for visibility.clodo.dev)"
    $secPassword = Read-Host "Enter password" -AsSecureString
    $password = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto([System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secPassword))
    
    Write-Host "Creating storage state via login..." -ForegroundColor Cyan
    $env:TEST_USER = $email
    $env:TEST_PASSWORD = $password
    node scripts/playwright/save-storage.mjs
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Failed to create storage state"
        exit 1
    }
}

Write-Host "Running chart structure tests..." -ForegroundColor Green
npm run test:e2e:chart

exit $LASTEXITCODE
