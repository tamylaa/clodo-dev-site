# White-Label Live Smoke Runbook

## Purpose

This runbook executes the **deployment-grade smoke checks** for staged or live white-label tenants without mutating tenant state.

It complements:

- `npm run test:white-label` — local/integration coverage
- `npm run test:e2e:white-label` — rendered local surface coverage
- `npm run test:e2e:white-label:live` — staging/live smoke checks

---

## Coverage

The live smoke suite checks:

1. **Public auth surface**
   - branded title / copy
   - support email visibility
   - optional vendor-leak assertions

2. **Pricing / billing surface**
   - branded pricing page renders
   - optional partner billing URL is present
   - support email remains partner-safe

3. **Authenticated admin JSON**
   - reseller guidance endpoint responds
   - white-label admin payload shape is still intact

---

## Required environment variables

### Minimum

- `WHITE_LABEL_LIVE_SMOKE=1`
- `BASE_URL=https://<your-staging-or-live-host>`

### Recommended brand assertions

- `WHITE_LABEL_EXPECTED_BRAND=ClientBrand`
- `WHITE_LABEL_EXPECTED_SUPPORT_EMAIL=support@clientbrand.com`
- `WHITE_LABEL_EXPECTED_BILLING_URL=https://billing.clientbrand.com`

### Optional strict leakage gate

- `WHITE_LABEL_ASSERT_NO_VENDOR_LEAKS=1`

### Optional authenticated admin validation

One of:

- `ADMIN_BEARER_TOKEN=<admin token>`
- `COOKIE_SESSION=<authenticated __session cookie value>`

---

## Commands

### Windows PowerShell

```powershell
$env:WHITE_LABEL_LIVE_SMOKE='1'
$env:BASE_URL='https://staging.clientbrand.com'
$env:WHITE_LABEL_EXPECTED_BRAND='ClientBrand'
$env:WHITE_LABEL_EXPECTED_SUPPORT_EMAIL='support@clientbrand.com'
$env:WHITE_LABEL_EXPECTED_BILLING_URL='https://billing.clientbrand.com'
npm run test:e2e:white-label:live
```

### GitHub setup automation (preferred)

This repo now includes a GitHub CLI bootstrap so the required Actions `vars` / `secrets` can be synced without opening repository settings manually.

```powershell
Copy-Item .env.white-label-gate.example .env.white-label-gate.local
# Fill in the real values locally, then preview and apply:
npm run setup:white-label-gate -- --dry-run --from-file .env.white-label-gate.local --env production
npm run setup:white-label-gate -- --from-file .env.white-label-gate.local --env production
```

> The command uses `gh variable set` / `gh secret set` under the hood. Run `gh auth login` first, and keep the local `.env.white-label-gate.local` file out of source control.

### With strict vendor-leak checks

```powershell
$env:WHITE_LABEL_ASSERT_NO_VENDOR_LEAKS='1'
npm run test:e2e:white-label:live
```

### With authenticated admin validation

```powershell
$env:ADMIN_BEARER_TOKEN='<token>'
npm run test:e2e:white-label:live
```

---

## GitHub Actions setup checklist

Use **Settings → Secrets and variables → Actions** and populate these values for the production environment used by `.github/workflows/deploy.yml`.

| Type     | Name                                 | Example                           | Purpose                                                 |
| -------- | ------------------------------------ | --------------------------------- | ------------------------------------------------------- |
| Variable | `WHITE_LABEL_EXPECTED_BRAND`         | `ClientBrand`                     | Confirms the deployed white-label brand text is present |
| Variable | `WHITE_LABEL_EXPECTED_SUPPORT_EMAIL` | `support@clientbrand.com`         | Verifies partner-safe support contact surfaces          |
| Variable | `WHITE_LABEL_EXPECTED_BILLING_URL`   | `https://billing.clientbrand.com` | Confirms branded billing CTA/links                      |
| Variable | `WHITE_LABEL_ASSERT_NO_VENDOR_LEAKS` | `1`                               | Turns on strict vendor-leak assertions explicitly       |
| Variable | `WHITE_LABEL_GATE_BASE_URL`          | `https://staging.clientbrand.com` | Lets the reusable preflight workflow target the right host |
| Secret   | `ADMIN_TOKEN`                        | `<bearer token>`                  | Enables authenticated admin JSON checks                 |
| Secret   | `COOKIE_SESSION`                     | `<__session cookie>`              | Alternate auth path when bearer token is not used       |

> You can still set these manually, but the repo now includes `npm run setup:white-label-gate` and `.env.white-label-gate.example` to automate the sync via GitHub CLI.
>
> After populating the values, the deploy workflow now runs `npm run validate:white-label-gate-config` before the live smoke suite so any missing repo configuration fails with a clear message.

## Expected result

Successful output should report:

- all smoke tests passing, or
- explicit skips for admin-only checks when auth credentials were not supplied

---

## CI / release-gate note

The production deploy workflow now runs this suite automatically after deployment via `.github/workflows/deploy.yml`.

Before the smoke test runs, CI now executes `npm run validate:white-label-gate-config` to fail fast when the expected repository `vars` / `secrets` are missing or incomplete.

A manual GitHub Actions workflow, `.github/workflows/white-label-gate-preflight.yml`, is also available to run the same smoke gate against either `staging` or `production` using environment-scoped values.

## Operational note

This suite is intentionally **read-mostly** and safe for staging validation. Use it before or just after deployment to confirm white-label user and business-critical surfaces still behave correctly.
