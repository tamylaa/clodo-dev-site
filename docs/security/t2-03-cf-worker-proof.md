# T2-03 Proof: cf-worker Trust Surface

## Objective
Determine whether external cf-worker spoof attempts are blocked by application logic or by Cloudflare edge behavior.

## Endpoint Used
- GET /admin/insights
- Reason: guarded by isServiceBindingOrAdmin in middleware path.

## Probe 1: External spoof attempt against deployed worker
Command:
- curl.exe -s -o NUL -w "status=%{http_code}" -H "cf-worker: visibility-analytics" "https://visibility.clodo.dev/admin/insights"

Observed result:
- status=403

Interpretation:
- External spoof did not authorize.

## Probe 2: Local baseline with strict mode OFF
Local worker command:
- npx wrangler dev --config config/wrangler.toml --port 8787 --ip 127.0.0.1

Request command:
- curl.exe -s -o NUL -w "status=%{http_code}" -H "Host: visibility.clodo.dev" -H "cf-worker: visibility-analytics" "http://127.0.0.1:8787/admin/insights"

Observed result:
- status=200

Interpretation:
- When header reaches app code and FF_STRICT_INTERNAL_AUTH is OFF, trusted cf-worker is accepted by code path.

## Probe 3: Local strict mode ON
Local worker command:
- npx wrangler dev --config config/wrangler.toml --port 8787 --ip 127.0.0.1 --var FF_STRICT_INTERNAL_AUTH:true

Forged header command:
- curl.exe -s -o NUL -w "status=%{http_code}" -H "Host: visibility.clodo.dev" -H "cf-worker: visibility-analytics" "http://127.0.0.1:8787/admin/insights"

Observed result:
- status=403

Valid internal secret command:
- curl.exe -s -o NUL -w "status=%{http_code}" -H "Host: visibility.clodo.dev" -H "X-Internal-Secret: <valid INTERNAL_SECRET token>" "http://127.0.0.1:8787/admin/insights"

Observed result:
- status=200

Interpretation:
- With FF_STRICT_INTERNAL_AUTH ON, cf-worker-only trust is rejected and X-Internal-Secret path is accepted.

## Conclusion
- External spoof protection currently observed in production (403) is consistent with Cloudflare edge/header behavior, not solely with application-level rejection.
- Application code still accepts trusted cf-worker when FF_STRICT_INTERNAL_AUTH is OFF (confirmed locally).
- Therefore, hard security property must rely on strict mode + X-Internal-Secret everywhere before enabling the flag globally.
