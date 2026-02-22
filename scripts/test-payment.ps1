$ErrorActionPreference = "Continue"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$base = "https://visibility-analytics.wetechfounders.workers.dev"

function DoTest($name, $method, $path, $jsonBody) {
    $url = "$base$path"
    try {
        $w = [System.Net.HttpWebRequest]::Create($url)
        $w.Method = $method
        $w.Timeout = 15000
        if ($jsonBody) {
            $w.ContentType = "application/json"
            $bytes = [System.Text.Encoding]::UTF8.GetBytes($jsonBody)
            $w.ContentLength = $bytes.Length
            $s = $w.GetRequestStream()
            $s.Write($bytes, 0, $bytes.Length)
            $s.Close()
        }
        $resp = $w.GetResponse()
        $code = [int]$resp.StatusCode
        $sr = [System.IO.StreamReader]::new($resp.GetResponseStream())
        $body = $sr.ReadToEnd()
        $preview = $body.Substring(0, [Math]::Min(120, $body.Length))
        Write-Output "PASS $name => $code | $preview"
    } catch [System.Net.WebException] {
        $code = $_.Exception.Response.StatusCode.value__
        try {
            $sr2 = [System.IO.StreamReader]::new($_.Exception.Response.GetResponseStream())
            $errBody = $sr2.ReadToEnd()
            $preview2 = $errBody.Substring(0, [Math]::Min(120, $errBody.Length))
            Write-Output "RESP $name => $code | $preview2"
        } catch {
            Write-Output "RESP $name => $code"
        }
    } catch {
        Write-Output "FAIL $name => $($_.Exception.Message)"
    }
}

Write-Output "===== PAYMENT SYSTEM TEST SUITE ====="
Write-Output ""

DoTest "Billing Page" "GET" "/my/billing" $null
DoTest "Billing Status API" "GET" "/api/billing/status" $null
DoTest "Checkout Trial" "POST" "/my/billing/checkout" '{"gateway":"razorpay","purchaseType":"trial","currency":"INR"}'
DoTest "Checkout Base Monthly" "POST" "/my/billing/checkout" '{"gateway":"razorpay","purchaseType":"base","period":"monthly","currency":"INR"}'
DoTest "Checkout Base Annual" "POST" "/my/billing/checkout" '{"gateway":"razorpay","purchaseType":"base","period":"annual","currency":"INR"}'
DoTest "Checkout Credits Starter" "POST" "/my/billing/checkout" '{"gateway":"razorpay","purchaseType":"credits","pack":"starter","currency":"INR"}'
DoTest "Checkout Credits Pro" "POST" "/my/billing/checkout" '{"gateway":"razorpay","purchaseType":"credits","pack":"pro","currency":"INR"}'
DoTest "Valid Coupon LAUNCH50" "POST" "/my/billing/coupon" '{"code":"LAUNCH50","purchaseType":"base"}'
DoTest "Valid Coupon BONUS50" "POST" "/my/billing/coupon" '{"code":"BONUS50","purchaseType":"credits"}'
DoTest "Invalid Coupon" "POST" "/my/billing/coupon" '{"code":"BADCODE","purchaseType":"base"}'
DoTest "Wrong Coupon Target" "POST" "/my/billing/coupon" '{"code":"BONUS50","purchaseType":"base"}'
DoTest "Webhook /webhook/razorpay" "POST" "/webhook/razorpay" '{"event":"test"}'
DoTest "Webhook /api/webhooks/razorpay" "POST" "/api/webhooks/razorpay" '{"event":"test"}'
DoTest "Invalid PurchaseType" "POST" "/my/billing/checkout" '{"gateway":"razorpay","purchaseType":"invalid"}'

Write-Output ""
Write-Output "===== TESTS COMPLETE ====="
