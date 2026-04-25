$txt = Get-Content "inject-clodoprod.txt" -Raw
$session = [regex]::Match($txt, '__session=([0-9a-fA-F-]{36})').Groups[1].Value
Write-Output "SESSION_ID:$session"
if($session){
  $my = Invoke-WebRequest -Uri "https://visibility.clodo.dev/my" -Headers @{ Cookie = "__session=$session" } -UseBasicParsing -TimeoutSec 60
  Write-Output "MY_AUTH_STATUS:$($my.StatusCode)"
  $my.Content | Out-File -FilePath "my-auth-live.html" -Encoding utf8
  Write-Output "MY_AUTH_SAVED:my-auth-live.html"
}

if(Test-Path "my-auth-live.html"){
  $html = Get-Content "my-auth-live.html" -Raw
  $hasBlob = $html -match 'window\.__cockpitData\s*='
  Write-Output "MY_AUTH_HAS_BLOB:$hasBlob"
  if($hasBlob){
    $m=[regex]::Match($html,'window\.__cockpitData\s*=\s*(\{[\s\S]*?\})\s*;\s*</script>')
    Write-Output "MY_AUTH_REGEX_MATCH:$($m.Success)"
    if($m.Success){
      $json=$m.Groups[1].Value
      $json | Out-File -FilePath "my-auth-cockpitData.json" -Encoding utf8
      try{
        $obj=$json | ConvertFrom-Json -ErrorAction Stop
        $keys=($obj | Get-Member -MemberType NoteProperty | Select-Object -ExpandProperty Name)
        Write-Output "MY_AUTH_KEYS:$($keys -join ',')"
        if($obj.meta){Write-Output "MY_AUTH_META_SITE:$($obj.meta.siteUrl)"}
        if($obj.ranked){Write-Output "MY_AUTH_RANKED_COUNT:$($obj.ranked.Count)"}
        if($obj.rankedTotal -ne $null){Write-Output "MY_AUTH_RANKED_TOTAL:$($obj.rankedTotal)"}
      } catch { Write-Output "MY_AUTH_PARSE_ERROR:$($_.Exception.Message)" }
    }
  }
}

if(Test-Path "my-auth-cockpitData.json"){
  $obj = Get-Content "my-auth-cockpitData.json" -Raw | ConvertFrom-Json
  Write-Output '---MY_VOCAB_COVERAGE---'
  Write-Output ("RawData:{0}" -f [bool]($obj.consolidatedData))
  Write-Output ("MetricsAndKPIs:{0}" -f [bool]($obj.kpis))
  Write-Output ("Signals:{0}" -f [bool]($obj.siteStats -or $obj.keywordTrends -or $obj.scatter -or $obj.geo -or $obj.sparklines))
  Write-Output ("Insights:{0}" -f [bool]($obj.opportunities))
  Write-Output ("Diagnosis:{0}" -f [bool]($obj.diagnosis))
  Write-Output ("Narrative:{0}" -f [bool]($obj.aiForecasts))
  Write-Output ("Priorities:{0}" -f [bool]($obj.ranked -and $obj.ranked.Count -gt 0))
  Write-Output ("RecommendationsAndActions:{0}" -f [bool](($obj.ranked -and $obj.ranked.Count -gt 0) -or ($obj.actionEvents -and $obj.actionEvents.Count -gt 0)))
  Write-Output ("ProgressAndImpact:{0}" -f [bool]($obj.actionEvents -and $obj.actionEvents.Count -gt 0))
  Write-Output ("ForecastAndBriefing:{0}" -f [bool]($obj.aiForecasts))
}

$admin=$env:ADMIN_TOKEN; if(-not $admin){$admin=$env:ADMIN_BEARER_TOKEN}
Write-Output "ADMIN_TOKEN_SET:$([bool]$admin)"
if($admin){
  $body = @{ email='clodoprod@gmail.com'; siteUrl='https://visibility.clodo.dev'; forceRefresh=$false; switchSite=$false; days=90 } | ConvertTo-Json -Compress
  try {
    $resp = Invoke-WebRequest -Uri "https://visibility.clodo.dev/admin/my-diagnostic" -Method Post -Headers @{ Authorization = "Bearer $admin"; 'Content-Type'='application/json' } -Body $body -UseBasicParsing -TimeoutSec 60
    Write-Output "ADMIN_DIAG_STATUS:$($resp.StatusCode)"
    $resp.Content | Out-File -FilePath "admin-my-diagnostic.json" -Encoding utf8
  } catch {
    if($_.Exception.Response){ Write-Output "ADMIN_DIAG_STATUS:$([int]$_.Exception.Response.StatusCode)" }
    Write-Output "ADMIN_DIAG_ERROR:$($_.Exception.Message)"
  }
}
