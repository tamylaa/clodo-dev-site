$bytes = New-Object byte[] 32
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$b64 = [Convert]::ToBase64String($bytes)
$tok = $b64.TrimEnd('=').Replace('+','-').Replace('/','_')
Write-Host ("Generated token length: {0}" -f $tok.Length)
Write-Host ("Suffix: ***{0}" -f $tok.Substring($tok.Length - 4))
$path = Join-Path $env:TEMP 'shopify-admin-token.txt'
[System.IO.File]::WriteAllText($path, $tok, (New-Object System.Text.ASCIIEncoding))
Write-Host "Written to $path"
