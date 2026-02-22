# Payment Secrets Setup - Stripe + Razorpay
# Run from project root:  .\scripts\setup-payment-secrets.ps1

$configPath = "config/wrangler.toml"
if (-not (Test-Path $configPath)) {
    Write-Host "Error: Run this from the project root" -ForegroundColor Red
    exit 1
}

Write-Host ""
Write-Host "  Payment Secrets Setup" -ForegroundColor Cyan
Write-Host "  =====================" -ForegroundColor Cyan
Write-Host "  Sets Wrangler secrets for Stripe and Razorpay." -ForegroundColor Gray
Write-Host "  Press Enter to skip any secret you do not have yet." -ForegroundColor Gray
Write-Host ""

$secrets = @(
    @{ Name = "RAZORPAY_KEY_ID";         Prompt = "Razorpay Key ID";          Hint = "rzp_live_... or rzp_test_..." },
    @{ Name = "RAZORPAY_KEY_SECRET";     Prompt = "Razorpay Key Secret";      Hint = "Dashboard > Settings > API Keys" },
    @{ Name = "RAZORPAY_PLAN_ID";        Prompt = "Razorpay Plan ID";         Hint = "plan_... (Dashboard > Subscriptions > Plans)" },
    @{ Name = "RAZORPAY_WEBHOOK_SECRET"; Prompt = "Razorpay Webhook Secret";  Hint = "Dashboard > Webhooks (optional)" },
    @{ Name = "STRIPE_SECRET_KEY";       Prompt = "Stripe Secret Key";        Hint = "sk_live_... or sk_test_..." },
    @{ Name = "STRIPE_WEBHOOK_SECRET";   Prompt = "Stripe Webhook Secret";    Hint = "whsec_... (Stripe Dashboard > Webhooks)" },
    @{ Name = "STRIPE_PRICE_ID_USD";     Prompt = "Stripe Price ID (USD)";    Hint = "price_... (optional)" },
    @{ Name = "STRIPE_PRICE_ID_INR";     Prompt = "Stripe Price ID (INR)";    Hint = "price_... (optional)" }
)

$setCount = 0
$skipCount = 0

foreach ($s in $secrets) {
    Write-Host ""
    Write-Host "  $($s.Prompt)" -ForegroundColor Yellow -NoNewline
    Write-Host "  ($($s.Hint))" -ForegroundColor DarkGray
    $value = Read-Host "  $($s.Name)"

    if ([string]::IsNullOrWhiteSpace($value)) {
        Write-Host "  Skipped" -ForegroundColor DarkGray
        $skipCount++
        continue
    }

    $value | npx wrangler secret put $s.Name --config $configPath 2>&1 | Out-Null
    if ($LASTEXITCODE -eq 0) {
        Write-Host "  Set" -ForegroundColor Green
        $setCount++
    } else {
        Write-Host "  Failed - check wrangler auth" -ForegroundColor Red
    }
}

Write-Host ""
Write-Host "  Done: $setCount set, $skipCount skipped" -ForegroundColor Cyan
Write-Host ""

if ($setCount -gt 0) {
    Write-Host '  Next steps:' -ForegroundColor White
    Write-Host '  1. Deploy: npx wrangler deploy --config config/wrangler.toml' -ForegroundColor Gray
    Write-Host '  2. Configure webhooks:' -ForegroundColor Gray
    $base = 'https://visibility-analytics.wetechfounders.workers.dev'
    Write-Host "     Stripe:   $base/api/webhooks/stripe" -ForegroundColor Gray
    Write-Host "     Razorpay: $base/api/webhooks/razorpay" -ForegroundColor Gray
    Write-Host ''
}
