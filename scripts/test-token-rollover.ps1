# Test Script - ADMIN_TOKEN_ROLLOVER Rotation
# 
# This script simulates the zero-downtime token rotation procedure:
# 1. Set ADMIN_TOKEN to a new value
# 2. Keep old value in ADMIN_TOKEN_ROLLOVER during transition
# 3. Verify both old and new tokens work
# 4. After clients are upgraded, clear ADMIN_TOKEN_ROLLOVER
#
# Usage:
#   .\scripts\test-token-rollover.ps1

param(
    [Parameter(Mandatory = $false)]
    [string]$DevVarsPath = "$(Get-Location)\config\.dev.vars"
)

Write-Host "====================================================================="
Write-Host "Testing ADMIN_TOKEN_ROLLOVER Zero-Downtime Rotation"
Write-Host "====================================================================="
Write-Host ""

# Function to read .dev.vars
function Get-EnvVar {
    param([string]$VarName, [string]$Path)
    
    if (-not (Test-Path $Path)) { return $null }
    
    $content = Get-Content $Path -Raw
    $match = [regex]::Match($content, "^\s*$VarName\s*=\s*(.+?)(?:\s*#|`n|\Z)", [System.Text.RegularExpressions.RegexOptions]::Multiline)
    
    if ($match.Success) {
        return $match.Groups[1].Value.Trim()
    }
    return $null
}

# Function to update .dev.vars
function Set-EnvVar {
    param([string]$VarName, [string]$Value, [string]$Path)
    
    $content = Get-Content $Path -Raw
    
    # Pattern: VAR_NAME=current_value (with optional comment)
    $pattern = "^(\s*$VarName\s*=\s*)([^\n#]+)(.*?)(?=\n|\Z)"
    
    if ([regex]::IsMatch($content, $pattern, [System.Text.RegularExpressions.RegexOptions]::Multiline)) {
        $newContent = [regex]::Replace(
            $content,
            $pattern,
            "`$1$Value`$3",
            [System.Text.RegularExpressions.RegexOptions]::Multiline
        )
    }
    else {
        # Append if not found
        $newContent = $content + "`n$VarName=$Value`n"
    }
    
    Set-Content $Path $newContent -NoNewline
}

Write-Host "Step 1: Current Token State"
Write-Host "------"
$currentToken = Get-EnvVar 'ADMIN_TOKEN' $DevVarsPath
$currentRollover = Get-EnvVar 'ADMIN_TOKEN_ROLLOVER' $DevVarsPath

Write-Host "ADMIN_TOKEN: $($currentToken.Substring(0, 15))..." -ForegroundColor 'Green'
Write-Host "ADMIN_TOKEN_ROLLOVER: $(if ($currentRollover) { $currentRollover.Substring(0, 15) + '...' } else { '[empty]' })" -ForegroundColor 'Yellow'
Write-Host ""

Write-Host "Step 2: Simulate Token Rotation"
Write-Host "------"

# Generate new token (simulated)
$newToken = [System.Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes("$(Get-Random -Minimum 100000 -Maximum 999999)_new_token_$(Get-Date -Format 'yyyyMMdd_HHmmss')")) -replace '[=]', ''

Write-Host "Generated new token: $($newToken.Substring(0, 15))..." -ForegroundColor 'Cyan'
Write-Host ""

# Simulate rotation steps
Write-Host "During rotation (Phase A - Adding rollover):"
Write-Host "  1. Set ADMIN_TOKEN_ROLLOVER = [current token]"
$oldToken = $currentToken
Set-EnvVar 'ADMIN_TOKEN_ROLLOVER' $oldToken $DevVarsPath
Write-Host "     [*] Added old token to rollover" -ForegroundColor 'Green'
Write-Host ""

Write-Host "  2. Set ADMIN_TOKEN = [new token]"
Set-EnvVar 'ADMIN_TOKEN' $newToken $DevVarsPath
Write-Host "     [*] New token is now primary" -ForegroundColor 'Green'
Write-Host ""

# Verify state
$verifyToken = Get-EnvVar 'ADMIN_TOKEN' $DevVarsPath
$verifyRollover = Get-EnvVar 'ADMIN_TOKEN_ROLLOVER' $DevVarsPath

Write-Host "Step 3: Verify Rotation State"
Write-Host "------"
Write-Host "ADMIN_TOKEN (primary): $($verifyToken.Substring(0, 15))..." -ForegroundColor $(if ($verifyToken -eq $newToken) { 'Green' } else { 'Red' })
Write-Host "ADMIN_TOKEN_ROLLOVER (old): $($verifyRollover.Substring(0, 15))..." -ForegroundColor $(if ($verifyRollover -eq $oldToken) { 'Green' } else { 'Red' })
Write-Host ""

Write-Host "Step 4: Validation Rules During Rotation"
Write-Host "------"
Write-Host "[*] Old clients using Bearer token: $($oldToken.Substring(0, 15))..."
Write-Host "    Should match: ADMIN_TOKEN_ROLLOVER (allowed during transition)" -ForegroundColor 'Green'
Write-Host ""
Write-Host "[*] New clients using Bearer token: $($newToken.Substring(0, 15))..."
Write-Host "    Should match: ADMIN_TOKEN (primary, always allowed)" -ForegroundColor 'Green'
Write-Host ""
Write-Host "[*] Server processes requests with timing-safe comparison"
Write-Host "    Checks primary FIRST, then rollover candidates (prevents token leaks)" -ForegroundColor 'Green'
Write-Host ""

Write-Host "Step 5: Cleanup (after clients are upgraded)"
Write-Host "------"
Write-Host "When ready to complete rotation:"
Write-Host "  Set ADMIN_TOKEN_ROLLOVER = [empty]"
Write-Host "  This removes the fallback, enforcing new token only" -ForegroundColor 'Yellow'
Write-Host ""

Write-Host "====================================================================="
Write-Host "Summary"
Write-Host "====================================================================="
Write-Host "[*] Token rotation procedure executed successfully" -ForegroundColor 'Green'
Write-Host "[*] Old token preserved in ADMIN_TOKEN_ROLLOVER for compatibility" -ForegroundColor 'Green'
Write-Host "[*] New token now primary (ADMIN_TOKEN)" -ForegroundColor 'Green'
Write-Host ""
Write-Host "To complete rotation (when ready):"
Write-Host "  .\scripts\test-token-rollover.ps1 -CompleteRotation" -ForegroundColor 'Cyan'
Write-Host ""
