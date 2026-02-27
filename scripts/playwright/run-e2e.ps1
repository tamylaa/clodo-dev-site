# run-e2e.ps1
#
# Interactive Playwright E2E runner — prompts for credentials if not already set,
# then runs chart structure tests.
#
# Usage:
#   .\scripts\playwright\run-e2e.ps1
#

param(
    [string]$Email,
    [string]$Password,
    [switch]$SkipPrompt
)

$ErrorActionPreference = 'Stop'

# Check if creds are already in env
if (-not $Email -and -not $env:TEST_USER) {
    if ($SkipPrompt) {
        Write-Error "No email provided and -SkipPrompt is set."
        exit 2
    }
    $Email = Read-Host "Enter email (for visibility.clodo.dev)"
}

if (-not $Password -and -not $env:TEST_PASSWORD) {
    if ($SkipPrompt) {
        Write-Error "No password provided and -SkipPrompt is set."
        exit 2
    }
    # Read password securely
    $PasswordSecure = Read-Host "Enter password" -AsSecureString
    $BSTR = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($PasswordSecure)
    $Password = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($BSTR)
}

# Set env vars
if ($Email) { $env:TEST_USER = $Email }
if ($Password) { $env:TEST_PASSWORD = $Password }

Write-Host "Running E2E chart tests..." -ForegroundColor Green
npm run e2e:chart:ci

exit $LASTEXITCODE
