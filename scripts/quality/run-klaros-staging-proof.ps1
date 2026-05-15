param(
    [string]$GrowthAgentBaseUrl = $env:GROWTH_AGENT_BASE_URL,
    [string]$GrowthAgentInternalSecret = $env:GROWTH_AGENT_INTERNAL_SECRET,
    [switch]$PlanOnly,
    [switch]$RunSyntheticCycle,
    [switch]$SkipSkripDbProbe
)

$ErrorActionPreference = "Stop"

$AnalyticsRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$MarketingRoot = (Resolve-Path (Join-Path $AnalyticsRoot "..\visibility-marketing")).Path
$MatrikzRoot = (Resolve-Path (Join-Path $AnalyticsRoot "..\..\matrikz")).Path
$SkripRoot = (Resolve-Path (Join-Path $AnalyticsRoot "..\..\skrip")).Path
$ReportPath = Join-Path $AnalyticsRoot "_klaros-staging-proof-report.json"
$Results = New-Object System.Collections.Generic.List[object]

function Add-ProofResult {
    param(
        [string]$Name,
        [string]$Status,
        [string]$Command,
        [string]$Detail = ""
    )

    $Results.Add([pscustomobject]@{
            name        = $Name
            status      = $Status
            command     = $Command
            detail      = $Detail
            completedAt = (Get-Date).ToUniversalTime().ToString("o")
        }) | Out-Null
}

function Write-ProofReport {
    $summary = [ordered]@{ pass = 0; planned = 0; skipped = 0; fail = 0 }
    foreach ($result in $Results) {
        $key = $result.status.ToLowerInvariant()
        if ($summary.Contains($key)) {
            $summary[$key] = [int]$summary[$key] + 1
        }
    }

    $report = [pscustomobject]@{
        schemaVersion     = "klaros-staging-proof.v1"
        generatedAt       = (Get-Date).ToUniversalTime().ToString("o")
        planOnly          = [bool]$PlanOnly
        runSyntheticCycle = [bool]$RunSyntheticCycle
        roots             = [pscustomobject]@{
            analytics = $AnalyticsRoot
            marketing = $MarketingRoot
            matrikz   = $MatrikzRoot
            skrip     = $SkripRoot
        }
        summary           = $summary
        results           = $Results
    }

    $json = $report | ConvertTo-Json -Depth 12
    [System.IO.File]::WriteAllText($ReportPath, $json, (New-Object System.Text.UTF8Encoding $false))
    Write-Host "Wrote proof report: $ReportPath" -ForegroundColor Cyan
}

function Invoke-ProofStep {
    param(
        [string]$Name,
        [string]$WorkingDirectory,
        [string]$Command,
        [string[]]$Arguments = @(),
        [string]$DisplayCommand = "",
        [switch]$RequiresGrowthSecret,
        [switch]$MutatesStaging
    )

    $display = if ($DisplayCommand) { $DisplayCommand } else { "$Command $($Arguments -join ' ')" }

    if ($PlanOnly) {
        Write-Host "PLAN  $Name -> $display" -ForegroundColor Yellow
        Add-ProofResult -Name $Name -Status "PLANNED" -Command $display
        return
    }

    if ($RequiresGrowthSecret -and (-not $GrowthAgentBaseUrl -or -not $GrowthAgentInternalSecret)) {
        Write-Host "SKIP  $Name -> missing GROWTH_AGENT_BASE_URL or GROWTH_AGENT_INTERNAL_SECRET" -ForegroundColor Yellow
        Add-ProofResult -Name $Name -Status "SKIPPED" -Command $display -Detail "missing_growth_agent_secret"
        return
    }

    if ($MutatesStaging -and -not $RunSyntheticCycle) {
        Write-Host "SKIP  $Name -> pass -RunSyntheticCycle to execute staging mutation" -ForegroundColor Yellow
        Add-ProofResult -Name $Name -Status "SKIPPED" -Command $display -Detail "synthetic_cycle_not_enabled"
        return
    }

    Push-Location $WorkingDirectory
    try {
        Write-Host "RUN   $Name" -ForegroundColor Cyan
        & $Command @Arguments
        if ($LASTEXITCODE -ne 0) {
            throw "$Name exited with code $LASTEXITCODE"
        }
        Add-ProofResult -Name $Name -Status "PASS" -Command $display
    }
    catch {
        Add-ProofResult -Name $Name -Status "FAIL" -Command $display -Detail ($_.Exception.Message)
        throw
    }
    finally {
        Pop-Location
    }
}

function Invoke-MatrikzOutcomeSmoke {
    $display = "GROWTH_AGENT_BASE_URL=<set> GROWTH_AGENT_INTERNAL_SECRET=<set> node scripts/smoke-outcome-feedback-contract.mjs"
    if ($PlanOnly) {
        Write-Host "PLAN  matrikz-outcome-feedback-smoke -> $display" -ForegroundColor Yellow
        Add-ProofResult -Name "matrikz-outcome-feedback-smoke" -Status "PLANNED" -Command $display
        return
    }
    if (-not $GrowthAgentBaseUrl -or -not $GrowthAgentInternalSecret) {
        Write-Host "SKIP  matrikz-outcome-feedback-smoke -> missing GROWTH_AGENT_BASE_URL or GROWTH_AGENT_INTERNAL_SECRET" -ForegroundColor Yellow
        Add-ProofResult -Name "matrikz-outcome-feedback-smoke" -Status "SKIPPED" -Command $display -Detail "missing_growth_agent_secret"
        return
    }

    Push-Location $MatrikzRoot
    $oldBaseUrl = $env:GROWTH_AGENT_BASE_URL
    $oldSecret = $env:GROWTH_AGENT_INTERNAL_SECRET
    try {
        $env:GROWTH_AGENT_BASE_URL = $GrowthAgentBaseUrl
        $env:GROWTH_AGENT_INTERNAL_SECRET = $GrowthAgentInternalSecret
        Write-Host "RUN   matrikz-outcome-feedback-smoke" -ForegroundColor Cyan
        & node scripts/smoke-outcome-feedback-contract.mjs
        if ($LASTEXITCODE -ne 0) {
            throw "matrikz-outcome-feedback-smoke exited with code $LASTEXITCODE"
        }
        Add-ProofResult -Name "matrikz-outcome-feedback-smoke" -Status "PASS" -Command $display
    }
    catch {
        Add-ProofResult -Name "matrikz-outcome-feedback-smoke" -Status "FAIL" -Command $display -Detail ($_.Exception.Message)
        throw
    }
    finally {
        $env:GROWTH_AGENT_BASE_URL = $oldBaseUrl
        $env:GROWTH_AGENT_INTERNAL_SECRET = $oldSecret
        Pop-Location
    }
}

try {
    Invoke-ProofStep -Name "analytics-readiness" -WorkingDirectory $AnalyticsRoot -Command "npm" -Arguments @("run", "klaros:readiness")

    Invoke-ProofStep `
        -Name "visibility-marketing-closed-loop-test" `
        -WorkingDirectory $MarketingRoot `
        -Command "npm" `
        -Arguments @("--prefix", "packages/marketer", "run", "test:closed-loop")

    Invoke-MatrikzOutcomeSmoke

    $skripSmokeArgs = @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ".\scripts\smoke-staging-closed-loop.ps1", "-GrowthAgentBaseUrl", $GrowthAgentBaseUrl, "-InternalSecret", $GrowthAgentInternalSecret)
    if ($SkipSkripDbProbe) {
        $skripSmokeArgs += "-SkipDbProbe"
    }
    Invoke-ProofStep `
        -Name "skrip-staging-closed-loop-smoke" `
        -WorkingDirectory $SkripRoot `
        -Command "powershell" `
        -Arguments $skripSmokeArgs `
        -DisplayCommand "powershell -File scripts/smoke-staging-closed-loop.ps1 -GrowthAgentBaseUrl <set> -InternalSecret <set>" `
        -RequiresGrowthSecret

    Invoke-ProofStep `
        -Name "skrip-staging-synthetic-cycle" `
        -WorkingDirectory $SkripRoot `
        -Command "powershell" `
        -Arguments @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ".\scripts\run-staging-synthetic-cycle.ps1", "-GrowthAgentBaseUrl", $GrowthAgentBaseUrl, "-InternalSecret", $GrowthAgentInternalSecret, "-DrainAfterWebhook") `
        -DisplayCommand "powershell -File scripts/run-staging-synthetic-cycle.ps1 -GrowthAgentBaseUrl <set> -InternalSecret <set> -DrainAfterWebhook" `
        -RequiresGrowthSecret `
        -MutatesStaging
}
finally {
    Write-ProofReport
}
