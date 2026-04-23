#Requires -Version 5.1
[CmdletBinding()]
param(
    [string]$Proxy = 'http://localhost:9090'
)

$cases = @(
    # Analytics public
    @{ m = 'GET'; p = '/health'; tag = 'analytics/public'; expect = @(200) },
    @{ m = 'GET'; p = '/api/health'; tag = 'analytics/public'; expect = @(200) },
    @{ m = 'GET'; p = '/api/diagnostics/slo'; tag = 'analytics/public'; expect = @(200) },
    @{ m = 'GET'; p = '/api/openapi.json'; tag = 'analytics/public'; expect = @(200) },
    # Tenant-gated endpoints (400 'tenantId required' without ?tenantId=, 200 with it)
    @{ m = 'GET'; p = '/api/mobile/config'; tag = 'analytics/public'; expect = @(200, 400) },
    @{ m = 'GET'; p = '/api/mobile/push/public-key'; tag = 'analytics/public'; expect = @(200, 400, 404, 501) },
    @{ m = 'GET'; p = '/api/compliance/summary'; tag = 'analytics/public'; expect = @(200) },
    @{ m = 'GET'; p = '/api/compliance/dpa-status'; tag = 'analytics/public'; expect = @(200, 400) },
    @{ m = 'GET'; p = '/api/compliance/data-residency'; tag = 'analytics/public'; expect = @(200, 400) },
    @{ m = 'GET'; p = '/api/sla/status'; tag = 'analytics/public'; expect = @(200) },
    @{ m = 'GET'; p = '/api/tenants'; tag = 'analytics/public'; expect = @(200) },
    # Analytics admin
    @{ m = 'GET'; p = '/admin'; tag = 'analytics/admin'; expect = @(200) },
    @{ m = 'GET'; p = '/admin/shares'; tag = 'analytics/admin'; expect = @(200) },
    @{ m = 'GET'; p = '/admin/insights'; tag = 'analytics/admin'; expect = @(200) },
    @{ m = 'GET'; p = '/admin/errors'; tag = 'analytics/admin'; expect = @(200) },
    @{ m = 'GET'; p = '/admin/users'; tag = 'analytics/admin'; expect = @(200) },
    @{ m = 'GET'; p = '/admin/affiliates'; tag = 'analytics/admin'; expect = @(200) },
    @{ m = 'GET'; p = '/admin/outbound'; tag = 'analytics/admin'; expect = @(200) },
    @{ m = 'GET'; p = '/admin/outbound/health'; tag = 'analytics/admin'; expect = @(200) },
    @{ m = 'GET'; p = '/admin/pricing'; tag = 'analytics/admin'; expect = @(200) },
    @{ m = 'GET'; p = '/admin/pricing/config'; tag = 'analytics/admin'; expect = @(200) },
    @{ m = 'GET'; p = '/admin/migrations'; tag = 'analytics/admin'; expect = @(200) },
    @{ m = 'GET'; p = '/admin/ai-probe'; tag = 'analytics/admin'; expect = @(200) },
    @{ m = 'GET'; p = '/admin/cron-status?format=json'; tag = 'analytics/admin'; expect = @(200) },
    @{ m = 'GET'; p = '/admin/oauth/diagnostics'; tag = 'analytics/admin'; expect = @(200) },
    # kv-telemetry-worker is a separate worker not mounted in the main router (404 expected via proxy)
    @{ m = 'GET'; p = '/admin/kv-telemetry/summary'; tag = 'analytics/admin'; expect = @(200, 404) },
    @{ m = 'GET'; p = '/admin/kv-telemetry/keys'; tag = 'analytics/admin'; expect = @(200, 404) },
    @{ m = 'GET'; p = '/admin/kv-telemetry/sources'; tag = 'analytics/admin'; expect = @(200, 404) },
    @{ m = 'GET'; p = '/admin/kv-telemetry/latency'; tag = 'analytics/admin'; expect = @(200, 404) },
    @{ m = 'GET'; p = '/admin/kv-telemetry/errors'; tag = 'analytics/admin'; expect = @(200, 404) },
    @{ m = 'GET'; p = '/admin/kv-telemetry/health'; tag = 'analytics/admin'; expect = @(200, 404) },
    @{ m = 'GET'; p = '/api/admin/mobile/audit'; tag = 'analytics/admin'; expect = @(200) },
    # Analytics HTML surfaces
    @{ m = 'GET'; p = '/cockpit'; tag = 'analytics/html'; expect = @(200) },
    @{ m = 'GET'; p = '/dashboard'; tag = 'analytics/html'; expect = @(200) },
    @{ m = 'GET'; p = '/marketing-dashboard'; tag = 'analytics/html'; expect = @(200) },
    @{ m = 'GET'; p = '/kv-telemetry-dashboard'; tag = 'analytics/html'; expect = @(200, 404) },
    # Marketing admin (proxy-prefixed)
    @{ m = 'GET'; p = '/marketing/api/admin/dashboard'; tag = 'marketing/admin'; expect = @(200) },
    @{ m = 'GET'; p = '/marketing/api/admin/mrr?start=2026-03-23&end=2026-04-22'; tag = 'marketing/admin'; expect = @(200) },
    @{ m = 'GET'; p = '/marketing/api/admin/notifications?limit=15'; tag = 'marketing/admin'; expect = @(200) },
    @{ m = 'GET'; p = '/marketing/api/admin/emails/sends?limit=15'; tag = 'marketing/admin'; expect = @(200) },
    @{ m = 'GET'; p = '/marketing/api/admin/emails/sequences'; tag = 'marketing/admin'; expect = @(200) },
    @{ m = 'GET'; p = '/marketing/api/admin/share-owners?limit=20'; tag = 'marketing/admin'; expect = @(200) },
    @{ m = 'GET'; p = '/marketing/api/admin/pql-leads?limit=20'; tag = 'marketing/admin'; expect = @(200) },
    @{ m = 'GET'; p = '/marketing/api/admin/shares?limit=20'; tag = 'marketing/admin'; expect = @(200) },
    @{ m = 'GET'; p = '/marketing/api/admin/contacts?limit=20'; tag = 'marketing/admin'; expect = @(200) },
    # Shopify (protected + public)
    @{ m = 'GET'; p = '/shopify/health'; tag = 'shopify/public'; expect = @(200) },
    @{ m = 'GET'; p = '/shopify/admin/status'; tag = 'shopify/admin'; expect = @(200) }
)

$results = @()
foreach ($case in $cases) {
    $url = $Proxy + $case.p
    try {
        $req = [System.Net.HttpWebRequest]::Create($url)
        $req.Method = $case.m
        $req.AllowAutoRedirect = $false
        $req.Timeout = 25000
        $resp = $req.GetResponse()
        $code = [int]$resp.StatusCode
        $resp.Close()
    }
    catch [System.Net.WebException] {
        if ($_.Exception.Response) {
            $code = [int]$_.Exception.Response.StatusCode
            $_.Exception.Response.Close()
        }
        else {
            $code = 0
        }
    }
    $ok = if ($case.expect -contains $code) { 'OK' } else { 'FAIL' }
    $results += [pscustomobject]@{
        Tag    = $case.tag
        Method = $case.m
        Path   = $case.p
        Code   = $code
        Expect = ($case.expect -join ',')
        Status = $ok
    }
}

Write-Host ''
Write-Host '=== SUMMARY (OK / FAIL per tag) ===' -ForegroundColor Cyan
$results | Group-Object Tag, Status | ForEach-Object {
    "{0,-22} {1}" -f $_.Name, $_.Count
} | Sort-Object

Write-Host ''
Write-Host '=== FAILURES ===' -ForegroundColor Red
$fails = $results | Where-Object { $_.Status -eq 'FAIL' }
if ($fails) {
    $fails | Format-Table Tag, Method, Path, Code, Expect -AutoSize | Out-String | Write-Host
}
else {
    Write-Host '(none)' -ForegroundColor Green
}

Write-Host ''
Write-Host '=== FULL RESULTS ===' -ForegroundColor Cyan
$results | Format-Table Tag, Method, Path, Code, Expect, Status -AutoSize | Out-String | Write-Host

# Exit code
if ($fails) { exit 1 } else { exit 0 }
