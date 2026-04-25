$dirs = 'src\extractors','src\billing','src\feedback','src\observability','src\analysis','src\notifications','src\visualization\shared','src\cli'
$rows = foreach ($d in $dirs) {
  $exists = Test-Path $d
  $files = if ($exists) { (Get-ChildItem -Path $d -Filter *.mjs -File -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Name) -join ', ' } else { '' }
  [PSCustomObject]@{Path=$d; Exists=$exists; MjsFiles=$files}
}
$rows | Format-Table -AutoSize -Wrap
Write-Host "---"
Write-Host ("src\workers\kv-telemetry.mjs exists: " + (Test-Path 'src\workers\kv-telemetry.mjs'))
