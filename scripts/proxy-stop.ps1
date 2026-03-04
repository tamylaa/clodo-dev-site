<#
.SYNOPSIS
  Stop the Admin Browser Proxy

.DESCRIPTION
  Stops the proxy background job started by proxy-start.ps1.
  Can also show status of the running proxy.

.PARAMETER Status
  Show proxy status instead of stopping it.

.PARAMETER Force
  Kill any process on the proxy port, even if not started by proxy-start.ps1

.PARAMETER Port
  Port to check/stop. Default: reads from .proxy-pid or 9090

.EXAMPLE
  .\scripts\proxy-stop.ps1           # stop the proxy
  .\scripts\proxy-stop.ps1 -Status   # check if running
  .\scripts\proxy-stop.ps1 -Force    # force-kill whatever is on port 9090
#>

param(
    [switch]$Status,
    [switch]$Force,
    [int]$Port = 0
)

$ErrorActionPreference = 'Stop'
$pidFile = Join-Path $PSScriptRoot '.proxy-pid'

# Load saved state
$saved = $null
if (Test-Path $pidFile) {
    $saved = Get-Content $pidFile -Raw | ConvertFrom-Json
    if ($Port -eq 0) { $Port = $saved.Port }
}
if ($Port -eq 0) { $Port = 9090 }

# Status mode
if ($Status) {
    $listener = Get-NetTCPConnection -LocalPort $Port -ErrorAction SilentlyContinue |
        Where-Object { $_.State -eq 'Listen' }

    if ($listener) {
        $procId = ($listener.OwningProcess | Select-Object -First 1)
        $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue

        Write-Host ''
        Write-Host '  Admin Proxy is RUNNING' -ForegroundColor Green
        Write-Host '  --------------------------------------' -ForegroundColor DarkGray
        $url = 'http://localhost:' + $Port + '/__proxy'
        Write-Host ('  URL:      ' + $url) -ForegroundColor Cyan
        Write-Host ('  PID:      ' + $procId + ' (' + $proc.ProcessName + ')') -ForegroundColor DarkGray
        if ($saved) {
            Write-Host ('  Target:   ' + $saved.Target) -ForegroundColor DarkGray
            Write-Host ('  Token:    ' + $saved.Token) -ForegroundColor DarkGray
            Write-Host ('  Started:  ' + $saved.Started) -ForegroundColor DarkGray
            Write-Host ('  Job ID:   ' + $saved.JobId) -ForegroundColor DarkGray
        }
        Write-Host ''

        # Quick health check
        try {
            $healthUrl = 'http://localhost:' + $Port + '/health'
            $r = Invoke-WebRequest -Uri $healthUrl -UseBasicParsing -TimeoutSec 3
            Write-Host ('  Health:   ' + $r.StatusCode + ' OK') -ForegroundColor Green
        }
        catch {
            Write-Host '  Health:   Not responding' -ForegroundColor Yellow
        }
        Write-Host ''
    }
    else {
        Write-Host ''
        Write-Host ('  Admin Proxy is NOT running on port ' + $Port) -ForegroundColor Yellow
        if ($saved) {
            Write-Host ('  Last run: ' + $saved.Started) -ForegroundColor DarkGray
        }
        Write-Host '  Start:    .\scripts\proxy-start.ps1 -Token YOUR_TOKEN' -ForegroundColor DarkGray
        Write-Host ''
    }
    exit 0
}

# Stop mode
$stopped = $false

# Method 1: Stop the PowerShell background job
if ($saved -and $saved.JobId) {
    $job = Get-Job -Id $saved.JobId -ErrorAction SilentlyContinue
    if ($job) {
        Receive-Job $job -ErrorAction SilentlyContinue | Out-Null
        Stop-Job $job -ErrorAction SilentlyContinue
        Remove-Job $job -Force -ErrorAction SilentlyContinue
        Write-Host ''
        Write-Host ('  Stopped proxy job (ID: ' + $saved.JobId + ')') -ForegroundColor Green
        $stopped = $true
    }
}

# Method 2: Kill process on port (always do this as cleanup)
$listener = Get-NetTCPConnection -LocalPort $Port -ErrorAction SilentlyContinue |
    Where-Object { $_.State -eq 'Listen' }

if ($listener) {
    $pids = $listener.OwningProcess | Select-Object -Unique
    foreach ($p in $pids) {
        $proc = Get-Process -Id $p -ErrorAction SilentlyContinue
        if ($proc -and ($Force -or $proc.ProcessName -eq 'node')) {
            Stop-Process -Id $p -Force -ErrorAction SilentlyContinue
            Write-Host ('  Killed ' + $proc.ProcessName + ' (PID: ' + $p + ') on port ' + $Port) -ForegroundColor Green
            $stopped = $true
        }
        elseif ($proc) {
            Write-Host ('  Port ' + $Port + ' held by ' + $proc.ProcessName + ' (PID: ' + $p + '). Use -Force to kill.') -ForegroundColor Yellow
        }
    }
}

if (-not $stopped) {
    Write-Host ''
    Write-Host ('  No proxy found running on port ' + $Port) -ForegroundColor Yellow
}

# Cleanup pid file
if (Test-Path $pidFile) {
    Remove-Item $pidFile -Force
}

if ($stopped) {
    Write-Host ''
    Write-Host '  Restart:  .\scripts\proxy-start.ps1 -Token YOUR_TOKEN' -ForegroundColor DarkGray
    Write-Host ''
}
