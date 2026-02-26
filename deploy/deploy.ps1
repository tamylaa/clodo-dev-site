<#
.SYNOPSIS
    Deploy a customer instance from a config JSON file.
.DESCRIPTION
    Reads a customer config JSON, provisions Cloudflare infrastructure
    (KV namespaces, R2 bucket), generates a wrangler.toml from the template,
    and deploys the Worker.
.PARAMETER ConfigFile
    Path to the customer config JSON (e.g. configs/clodo-dev.json)
.PARAMETER DryRun
    If specified, shows what would be done without actually deploying.
.PARAMETER SkipInfra
    If specified, skips KV/R2 creation (useful for redeployment).
.EXAMPLE
    .\deploy\deploy.ps1 -ConfigFile configs\clodo-dev.json
    .\deploy\deploy.ps1 -ConfigFile configs\my-store.json -DryRun
#>

param(
    [Parameter(Mandatory=$true, Position=0)]
    [string]$ConfigFile,

    [switch]$DryRun,
    [switch]$SkipInfra
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# ── Load Config ──────────────────────────────────────────────────────────────

if (-not (Test-Path $ConfigFile)) {
    Write-Host "Config file not found: $ConfigFile" -ForegroundColor Red
    exit 1
}

$config = Get-Content $ConfigFile -Raw | ConvertFrom-Json
$siteId = $config.site.id
$domain = $config.site.domain
$siteUrl = $config.site.siteUrl

Write-Host "═══════════════════════════════════════════════════════" -ForegroundColor Cyan
Write-Host " Deploying: $($config.site.name) ($siteId)" -ForegroundColor Cyan
Write-Host " Domain:    $domain" -ForegroundColor Cyan
Write-Host " GSC:       $siteUrl" -ForegroundColor Cyan
Write-Host "═══════════════════════════════════════════════════════" -ForegroundColor Cyan
Write-Host ""

$workerName = "visibility-analytics-$siteId"
$r2BucketName = "vis-analytics-$siteId"

# ── Infrastructure Provisioning ──────────────────────────────────────────────

if (-not $SkipInfra) {
    Write-Host "Provisioning infrastructure..." -ForegroundColor Yellow

    if ($DryRun) {
        Write-Host "[DRY RUN] Would create KV namespaces and R2 bucket" -ForegroundColor Gray
        $kvAnalyticsId = "PLACEHOLDER_KV_ANALYTICS"
        $kvCacheId = "PLACEHOLDER_KV_CACHE"
        $kvNotificationsId = "PLACEHOLDER_KV_NOTIFICATIONS"
        $kvHistoryId = "PLACEHOLDER_KV_HISTORY"
    } else {
        # Create KV namespaces
        Write-Host "  Creating KV namespace: $workerName-analytics..." -ForegroundColor Gray
        $kvAnalytics = npx wrangler kv namespace create "KV_ANALYTICS" --preview false 2>&1
        $kvAnalyticsId = ($kvAnalytics | Select-String -Pattern 'id = "([^"]+)"').Matches.Groups[1].Value

        Write-Host "  Creating KV namespace: $workerName-cache..." -ForegroundColor Gray
        $kvCache = npx wrangler kv namespace create "KV_CACHE" --preview false 2>&1
        $kvCacheId = ($kvCache | Select-String -Pattern 'id = "([^"]+)"').Matches.Groups[1].Value

        Write-Host "  Creating KV namespace: $workerName-notifications..." -ForegroundColor Gray
        $kvNotifications = npx wrangler kv namespace create "KV_NOTIFICATIONS" --preview false 2>&1
        $kvNotificationsId = ($kvNotifications | Select-String -Pattern 'id = "([^"]+)"').Matches.Groups[1].Value

        Write-Host "  Creating KV namespace: $workerName-history..." -ForegroundColor Gray
        $kvHistory = npx wrangler kv namespace create "KV_HISTORY" --preview false 2>&1
        $kvHistoryId = ($kvHistory | Select-String -Pattern 'id = "([^"]+)"').Matches.Groups[1].Value

        # Create R2 bucket
        Write-Host "  Creating R2 bucket: $r2BucketName..." -ForegroundColor Gray
        npx wrangler r2 bucket create $r2BucketName 2>&1 | Out-Null

        Write-Host "  Infrastructure provisioned." -ForegroundColor Green
    }
} else {
    Write-Host "Skipping infrastructure provisioning (--SkipInfra)" -ForegroundColor Gray
    # You'd need to supply these IDs or read them from a state file
    Write-Host "WARNING: KV/R2 IDs must be in wrangler.toml already" -ForegroundColor Yellow
}

# ── Generate wrangler.toml ───────────────────────────────────────────────────

Write-Host "Generating wrangler.toml..." -ForegroundColor Yellow

$template = Get-Content "deploy\wrangler.template.toml" -Raw

# Build replacement map from config
$replacements = @{
    '${WORKER_NAME}' = $workerName
    '${SITE_URL}' = $siteUrl
    '${SITE_ID}' = $siteId
    '${DOMAIN}' = $domain
    '${AI_ENGINE_URL}' = $config.ai.engineUrl
    '${AI_ENGINE_SERVICE}' = 'ai-engine'
    '${AI_ANALYSIS_ENABLED}' = if ($config.pipeline.aiAnalysisEnabled) { 'true' } else { 'false' }
    '${RETENTION_DAYS}' = [string]$config.pipeline.retentionDays
    '${CACHE_TTL}' = [string]$config.pipeline.cacheTtlSeconds
    '${EXTRACTION_TIMEOUT}' = [string]$config.pipeline.extractionTimeout
    '${NOTIFICATION_FREQUENCY}' = $config.notifications.frequency
    '${NOTIFY_EMAIL}' = if ($config.notifications.channels.email.enabled) { 'true' } else { 'false' }
    '${NOTIFY_WHATSAPP}' = if ($config.notifications.channels.whatsapp.enabled) { 'true' } else { 'false' }
    '${NOTIFY_SLACK}' = if ($config.notifications.channels.slack.enabled) { 'true' } else { 'false' }
    '${EMAIL_PROVIDER}' = $config.email.provider
    '${MARKETING_SERVICE}' = if ($config.marketing.service) { $config.marketing.service } else { 'visibility-marketing' }
    '${R2_BUCKET_NAME}' = $r2BucketName
    '${DAILY_CRON}' = $config.schedule.dailyCron
    '${WEEKLY_CRON}' = $config.schedule.weeklyCron
    '${MONTHLY_CRON}' = $config.schedule.monthlyCron
}

# If infra was provisioned, add KV IDs
if (-not $SkipInfra) {
    $replacements['${KV_ANALYTICS_ID}'] = $kvAnalyticsId
    $replacements['${KV_CACHE_ID}'] = $kvCacheId
    $replacements['${KV_NOTIFICATIONS_ID}'] = $kvNotificationsId
    $replacements['${KV_HISTORY_ID}'] = $kvHistoryId
}

$generated = $template
foreach ($key in $replacements.Keys) {
    $generated = $generated.Replace($key, $replacements[$key])
}

$outputPath = "config\wrangler.toml"
if ($DryRun) {
    Write-Host "[DRY RUN] Would write to $outputPath" -ForegroundColor Gray
    Write-Host $generated -ForegroundColor DarkGray
} else {
    $generated | Set-Content $outputPath -Encoding UTF8
    Write-Host "  Written: $outputPath" -ForegroundColor Green
}

# ── Upload Customer Config to KV ─────────────────────────────────────────────

Write-Host "Uploading customer config to KV..." -ForegroundColor Yellow

$configKey = "customer-config:$siteId"
if ($DryRun) {
    Write-Host "[DRY RUN] Would upload config to KV key: $configKey" -ForegroundColor Gray
} else {
    $configJson = Get-Content $ConfigFile -Raw
    # Write to KV using the analytics namespace
    npx wrangler kv key put $configKey $configJson --namespace-id $kvAnalyticsId 2>&1 | Out-Null
    Write-Host "  Config uploaded to KV: $configKey" -ForegroundColor Green
}

# ── Deploy Worker ─────────────────────────────────────────────────────────────

Write-Host "Deploying Worker..." -ForegroundColor Yellow

if ($DryRun) {
    Write-Host "[DRY RUN] Would run: npx wrangler deploy -c $outputPath" -ForegroundColor Gray
} else {
    npx wrangler deploy -c $outputPath
    Write-Host ""
    Write-Host "  Worker deployed: $workerName" -ForegroundColor Green
}

# ── Summary ───────────────────────────────────────────────────────────────────

Write-Host ""
Write-Host "═══════════════════════════════════════════════════════" -ForegroundColor Green
Write-Host " Deployment Complete" -ForegroundColor Green
Write-Host "═══════════════════════════════════════════════════════" -ForegroundColor Green
Write-Host " Worker:  $workerName" -ForegroundColor White
Write-Host " Domain:  $domain" -ForegroundColor White
Write-Host " Config:  $configKey (in KV)" -ForegroundColor White
Write-Host ""
Write-Host " Next steps:" -ForegroundColor Yellow
Write-Host "   1. Set secrets: npx wrangler secret put ADMIN_TOKEN -c $outputPath" -ForegroundColor Gray
Write-Host "   2. Set GSC key:  npx wrangler secret put GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_KEY -c $outputPath" -ForegroundColor Gray
Write-Host "   3. Set email:    npx wrangler secret put EMAIL_API_KEY -c $outputPath" -ForegroundColor Gray
Write-Host "   4. Verify:       curl https://$workerName.<your-subdomain>.workers.dev/health" -ForegroundColor Gray
