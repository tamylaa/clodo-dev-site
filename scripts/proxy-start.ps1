<#
.SYNOPSIS
  Start the Admin Browser Proxy (background process)

.DESCRIPTION
  Launches admin-browser-proxy.mjs as a background job so you can continue
  using the terminal. The proxy injects Bearer auth and forwards to production.

.PARAMETER Token
  The ADMIN_TOKEN for Bearer authentication.
  Default: reads from $env:ADMIN_TOKEN

.PARAMETER Port
  Local port to listen on. Default: 9090

.PARAMETER Target
  Production worker URL to proxy to.
  Default: https://visibility-analytics.wetechfounders.workers.dev

.EXAMPLE
  .\scripts\proxy-start.ps1 -Token YOUR_TOKEN_HERE
  .\scripts\proxy-start.ps1                         # uses $env:ADMIN_TOKEN
  .\scripts\proxy-start.ps1 -Port 3333 -Token abc   # custom port
#>

param(
    [string]$Token = $env:ADMIN_TOKEN,
    [int]$Port = 9090,
    [string]$Target = ''
)

$ErrorActionPreference = 'Stop'

# Resolve node
$nodePath = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $nodePath) {
    $candidates = @('D:\coding\nodejs\node.exe', (Join-Path $env:ProgramFiles 'nodejs\node.exe'))
    foreach ($c in $candidates) {
        if (Test-Path $c) { $nodePath = $c; break }
    }
}
if (-not $nodePath) {
    Write-Host ''
    Write-Host '  Node.exe not found. Install Node.js or add it to PATH.' -ForegroundColor Red
    Write-Host ''
    exit 1
}

# Validate token
if (-not $Token) {
    Write-Host ''
    Write-Host '  Token required. Pass -Token or set $env:ADMIN_TOKEN' -ForegroundColor Red
    Write-Host '  Example: .\scripts\proxy-start.ps1 -Token YOUR_TOKEN_HERE' -ForegroundColor DarkGray
    Write-Host ''
    exit 1
}

# Check if already running
$existing = Get-NetTCPConnection -LocalPort $Port -ErrorAction SilentlyContinue |
    Where-Object { $_.State -eq 'Listen' }
if ($existing) {
    $procId = ($existing.OwningProcess | Select-Object -First 1)
    $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
    Write-Host ''
    Write-Host ('  Port ' + $Port + ' is already in use by PID ' + $procId + ' (' + $proc.ProcessName + ')') -ForegroundColor Yellow
    Write-Host ('  Run .\scripts\proxy-stop.ps1 to stop it, or use -Port ' + ($Port + 1)) -ForegroundColor DarkGray
    Write-Host ''
    exit 1
}

# Build arguments
$scriptPath = Join-Path $PSScriptRoot 'admin-browser-proxy.mjs'
$nodeArgs = @($scriptPath, '--no-open', '--token', $Token, '--port', $Port)
if ($Target) { $nodeArgs += @('--target', $Target) }

# Launch as background job
$job = Start-Job -ScriptBlock {
    param($node, $argsList)
    & $node @argsList 2>&1
} -ArgumentList $nodePath, $nodeArgs

# Wait briefly and verify
Start-Sleep -Milliseconds 1500

if ($job.State -ne 'Running') {
    $output = Receive-Job $job
    Write-Host ''
    Write-Host '  Proxy failed to start:' -ForegroundColor Red
    Write-Host ('  ' + $output) -ForegroundColor DarkGray
    Write-Host ''
    Remove-Job $job -Force
    exit 1
}

# Save state for proxy-stop.ps1
$tokenSuffix = $Token.Substring([Math]::Max(0, $Token.Length - 4))
$targetUrl = if ($Target) { $Target } else { 'https://visibility-analytics.wetechfounders.workers.dev' }
$pidFile = Join-Path $PSScriptRoot '.proxy-pid'
@{
    JobId   = $job.Id
    JobName = $job.Name
    Port    = $Port
    Target  = $targetUrl
    Token   = ('***' + $tokenSuffix)
    Started = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
} | ConvertTo-Json | Set-Content $pidFile

$url = 'http://localhost:' + $Port + '/__proxy'

Write-Host ''
Write-Host '  Admin Browser Proxy started' -ForegroundColor Green
Write-Host '  --------------------------------------' -ForegroundColor DarkGray
Write-Host ('  URL:     ' + $url) -ForegroundColor Cyan
Write-Host ('  Port:    ' + $Port) -ForegroundColor DarkGray
Write-Host ('  Job ID:  ' + $job.Id) -ForegroundColor DarkGray
Write-Host ('  Token:   ***' + $tokenSuffix) -ForegroundColor DarkGray
Write-Host ''
Write-Host '  Stop:    .\scripts\proxy-stop.ps1' -ForegroundColor DarkGray
Write-Host '  Status:  .\scripts\proxy-stop.ps1 -Status' -ForegroundColor DarkGray
Write-Host ('  Logs:    Receive-Job ' + $job.Id) -ForegroundColor DarkGray
Write-Host ''
