$base='https://visibility.clodo.dev'
try {
  $resp = Invoke-WebRequest -Uri "$base/cockpit" -UseBasicParsing -TimeoutSec 60
  Write-Output "COCKPIT_STATUS:$($resp.StatusCode)"
  $resp.Content | Out-File -FilePath "cockpit-live-fetch.html" -Encoding utf8
  Write-Output "COCKPIT_SAVED:cockpit-live-fetch.html"
} catch {
  if($_.Exception.Response){ Write-Output "COCKPIT_STATUS:$([int]$_.Exception.Response.StatusCode)" }
  Write-Output "COCKPIT_ERROR:$($_.Exception.Message)"
}

if(Test-Path 'cockpit-live-fetch.html'){
  $html = Get-Content 'cockpit-live-fetch.html' -Raw
  $hasBlob = $html -match 'window\.__cockpitData\s*='
  Write-Output "COCKPIT_HAS_BLOB:$hasBlob"
  if($hasBlob){
    $m = [regex]::Match($html, 'window\.__cockpitData\s*=\s*(\{[\s\S]*?\})\s*;\s*</script>')
    Write-Output "COCKPIT_REGEX_MATCH:$($m.Success)"
    if($m.Success){
      $json = $m.Groups[1].Value
      $json | Out-File -FilePath 'cockpit-cockpitData.json' -Encoding utf8
      Write-Output 'COCKPIT_JSON_SAVED:cockpit-cockpitData.json'
      try {
        $obj = $json | ConvertFrom-Json -ErrorAction Stop
        $keys = ($obj | Get-Member -MemberType NoteProperty | Select-Object -ExpandProperty Name)
        Write-Output "COCKPIT_KEYS:$($keys -join ',')"
        if($obj.payloadMeta){
          $families = ($obj.payloadMeta.families | Get-Member -MemberType NoteProperty | Select-Object -ExpandProperty Name)
          Write-Output "COCKPIT_PAYLOAD_FAMILIES:$($families -join ',')"
          if($obj.payloadMeta.missingByFamily){
            $missingFamilies = ($obj.payloadMeta.missingByFamily | Get-Member -MemberType NoteProperty | Select-Object -ExpandProperty Name)
            Write-Output "COCKPIT_MISSING_FAMILIES:$($missingFamilies -join ',')"
          }
        }
        if($obj.meta){ Write-Output "COCKPIT_META_SITE:$($obj.meta.siteUrl)" }
        if($obj.ranked){ Write-Output "COCKPIT_RANKED_COUNT:$($obj.ranked.Count)" }
        if($obj.rankedTotal -ne $null){ Write-Output "COCKPIT_RANKED_TOTAL:$($obj.rankedTotal)" }
      } catch {
        Write-Output "COCKPIT_PARSE_ERROR:$($_.Exception.Message)"
      }
    }
  }
}

if(Test-Path 'cockpit-cockpitData.json'){
  $obj = Get-Content 'cockpit-cockpitData.json' -Raw | ConvertFrom-Json
  $coverage = [ordered]@{}
  $coverage.RawData = [bool]($obj.consolidatedData)
  $coverage.MetricsAndKPIs = [bool]($obj.kpis)
  $coverage.Signals = [bool]($obj.siteStats -or $obj.keywordTrends -or $obj.scatter -or $obj.geo -or $obj.sparklines)
  $coverage.Insights = [bool]($obj.opportunities)
  $coverage.Diagnosis = [bool]($obj.diagnosis)
  $coverage.Narrative = [bool]($obj.aiForecasts)
  $coverage.Priorities = [bool]($obj.ranked -and $obj.ranked.Count -gt 0)
  $coverage.RecommendationsAndActions = [bool](($obj.ranked -and $obj.ranked.Count -gt 0) -or ($obj.actionEvents -and $obj.actionEvents.Count -gt 0))
  $coverage.ProgressAndImpact = [bool]($obj.actionEvents -and $obj.actionEvents.Count -gt 0)
  $coverage.ForecastAndBriefing = [bool]($obj.aiForecasts)
  Write-Output '---VOCAB_COVERAGE---'
  $coverage.GetEnumerator() | ForEach-Object { Write-Output ("{0}:{1}" -f $_.Key, $_.Value) }
}
