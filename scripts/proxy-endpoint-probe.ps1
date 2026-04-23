$paths = @(
  '/api/mobile/config',
  '/api/mobile/push/public-key',
  '/api/compliance/dpa-status',
  '/api/compliance/data-residency',
  '/admin/kv-telemetry/summary',
  '/admin/kv-telemetry/health',
  '/shopify/admin/status'
)
foreach ($p in $paths) {
  try {
    $req = [System.Net.HttpWebRequest]::Create("http://localhost:9090$p")
    $req.Method = 'GET'
    $req.AllowAutoRedirect = $false
    $req.Timeout = 15000
    $resp = $req.GetResponse()
    $code = [int]$resp.StatusCode
    $body = (New-Object System.IO.StreamReader($resp.GetResponseStream())).ReadToEnd()
    $resp.Close()
  } catch [System.Net.WebException] {
    if ($_.Exception.Response) {
      $code = [int]$_.Exception.Response.StatusCode
      $body = (New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())).ReadToEnd()
      $_.Exception.Response.Close()
    } else { $code = 0; $body = '(no response)' }
  }
  if ($body.Length -gt 240) { $body = $body.Substring(0, 240) + '...' }
  "[$code] $p -> $body"
}
