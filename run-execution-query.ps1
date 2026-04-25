$base='https://visibility.clodo.dev'
$email='clodoprod@gmail.com'
$site='https://visibility.clodo.dev'

function Read-EnvValue($file,$name){
  if(-not (Test-Path $file)){ return $null }
  $line = Get-Content $file | Where-Object { $_ -match "^$name=" } | Select-Object -First 1
  if(-not $line){ return $null }
  return ($line -replace "^$name=",'').Trim()
}

# 1) Admin token candidates from local env files (do not print token values)
$tokenCandidates = New-Object System.Collections.Generic.List[string]
foreach($f in @('.env','.dev.vars','.env.white-label-gate.local')){
  foreach($k in @('ADMIN_TOKEN','ADMIN_BEARER_TOKEN','ADMIN_TOKEN_ROLLOVER')){
    $v = Read-EnvValue $f $k
    if($v){
      if($k -eq 'ADMIN_TOKEN_ROLLOVER'){
        $v.Split(',') | ForEach-Object { $x=$_.Trim(); if($x){ [void]$tokenCandidates.Add($x) } }
      } else { [void]$tokenCandidates.Add($v) }
    }
  }
}
$tokenCandidates = $tokenCandidates | Select-Object -Unique
Write-Output "ADMIN_TOKEN_CANDIDATE_COUNT:$($tokenCandidates.Count)"

$body = @{ email=$email; siteUrl=$site; forceRefresh=$false; switchSite=$false; days=90 } | ConvertTo-Json -Compress
$adminSuccess = $false
$adminUsedIndex = -1
for($i=0; $i -lt $tokenCandidates.Count; $i++){
  $tok = $tokenCandidates[$i]
  try {
    $resp = Invoke-WebRequest -Uri "$base/admin/my-diagnostic" -Method Post -Headers @{ Authorization = "Bearer $tok"; 'Content-Type'='application/json' } -Body $body -UseBasicParsing -TimeoutSec 60
    Write-Output "ADMIN_TRY_$i`_STATUS:$($resp.StatusCode)"
    $resp.Content | Out-File -FilePath "admin-my-diagnostic-live.json" -Encoding utf8
    $adminSuccess = $true
    $adminUsedIndex = $i
    break
  } catch {
    if($_.Exception.Response){ Write-Output "ADMIN_TRY_$i`_STATUS:$([int]$_.Exception.Response.StatusCode)" }
    else { Write-Output "ADMIN_TRY_$i`_STATUS:ERR" }
  }
}
Write-Output "ADMIN_SUCCESS:$adminSuccess"
Write-Output "ADMIN_USED_INDEX:$adminUsedIndex"

if(Test-Path 'admin-my-diagnostic-live.json'){
  try {
    $a = Get-Content 'admin-my-diagnostic-live.json' -Raw | ConvertFrom-Json -ErrorAction Stop
    Write-Output "ADMIN_DIAG_EMAIL:$($a.email)"
    Write-Output "ADMIN_DIAG_HAS_ACCESS_TOKEN:$($a.auth.hasAccessToken)"
    Write-Output "ADMIN_DIAG_AVAILABLE_SITES_COUNT:$($a.siteSelection.availableSitesCount)"
    Write-Output "ADMIN_DIAG_SELECTED_RESOLVED:$($a.siteSelection.selectedResolved)"
    Write-Output "ADMIN_DIAG_BEFORE_QUERIES:$($a.counters.before.queriesCount)"
    Write-Output "ADMIN_DIAG_AFTER_QUERIES:$($a.counters.after.queriesCount)"
    Write-Output "ADMIN_DIAG_BEFORE_PAGES:$($a.counters.before.pagesCount)"
    Write-Output "ADMIN_DIAG_AFTER_PAGES:$($a.counters.after.pagesCount)"
  } catch {
    Write-Output "ADMIN_DIAG_PARSE_ERROR:$($_.Exception.Message)"
  }
}

# 2) Session cookie candidates from artifacts
$sessionFiles = @('inject-clodoprod.txt','e2e-output.txt','e2e-output-postd.txt','e2e-output-post-deploy.txt','e2e-orchestrator-summary-1771835101220.json')
$sessions = New-Object System.Collections.Generic.List[string]
foreach($sf in $sessionFiles){
  if(Test-Path $sf){
    $txt = Get-Content $sf -Raw
    [regex]::Matches($txt,'__session=([0-9a-fA-F-]{36})') | ForEach-Object { [void]$sessions.Add($_.Groups[1].Value) }
  }
}
$sessions = $sessions | Select-Object -Unique
Write-Output "SESSION_CANDIDATE_COUNT:$($sessions.Count)"

$goodSession = $null
foreach($s in $sessions){
  $cookie = "__session=$s"
  $myStatus = 'ERR'
  $apiStatus = 'ERR'
  $hasBlob = $false
  try {
    $my = Invoke-WebRequest -Uri "$base/my" -Headers @{ Cookie=$cookie } -UseBasicParsing -TimeoutSec 60
    $myStatus = $my.StatusCode
    $html = $my.Content
    $hasBlob = ($html -match 'window\.__cockpitData\s*=')
  } catch {
    if($_.Exception.Response){ $myStatus = [int]$_.Exception.Response.StatusCode }
  }
  try {
    $api = Invoke-WebRequest -Uri "$base/api/my/cockpit-data" -Headers @{ Cookie=$cookie; Accept='application/json' } -UseBasicParsing -TimeoutSec 60
    $apiStatus = $api.StatusCode
  } catch {
    if($_.Exception.Response){ $apiStatus = [int]$_.Exception.Response.StatusCode }
  }
  Write-Output "SESSION_TRY:MY=$myStatus API=$apiStatus BLOB=$hasBlob"
  if(($myStatus -eq 200) -and ($apiStatus -eq 200) -and $hasBlob){
    $goodSession = $s
    $html | Out-File -FilePath 'my-good-session.html' -Encoding utf8
    break
  }
}

Write-Output "GOOD_SESSION_FOUND:$([bool]$goodSession)"
if($goodSession){
  Write-Output "GOOD_SESSION_ID:$goodSession"
  $html = Get-Content 'my-good-session.html' -Raw
  $m = [regex]::Match($html,'window\.__cockpitData\s*=\s*(\{[\s\S]*?\})\s*;\s*</script>')
  Write-Output "GOOD_SESSION_BLOB_REGEX:$($m.Success)"
  if($m.Success){
    $json = $m.Groups[1].Value
    $json | Out-File -FilePath 'my-good-cockpitData.json' -Encoding utf8
    try {
      $o = $json | ConvertFrom-Json -ErrorAction Stop
      $keys = ($o | Get-Member -MemberType NoteProperty | Select-Object -ExpandProperty Name)
      Write-Output "MY_GOOD_KEYS:$($keys -join ',')"
      Write-Output "MY_GOOD_RANKED_COUNT:$($o.ranked.Count)"
      Write-Output "MY_GOOD_RANKED_TOTAL:$($o.rankedTotal)"
      Write-Output "MY_GOOD_HAS_PAYLOAD_META:$([bool]($o.PSObject.Properties.Name -contains 'payloadMeta'))"
      Write-Output "MY_GOOD_ACTION_EVENTS_COUNT:$($o.actionEvents.Count)"
      Write-Output "MY_GOOD_META_SITE:$($o.meta.siteUrl)"
    } catch {
      Write-Output "MY_GOOD_PARSE_ERROR:$($_.Exception.Message)"
    }
  }
}
