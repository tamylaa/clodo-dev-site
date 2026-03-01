Playwright E2E — chart structure tests

This app uses Google OAuth (no email/password login page).
Test sessions are created by injecting directly into production KV
via `scripts/inject-test-user.mjs`.

## Quick local run

PowerShell (interactive prompt for email):

```powershell
.\scripts\playwright\run-e2e.ps1
```

Or with email as argument:

```powershell
.\scripts\playwright\run-e2e.ps1 -Email clodoprod@gmail.com
```

## What happens under the hood

1. `save-storage.mjs` calls `inject-test-user.mjs` to create a session in KV
2. The `__session` cookie UUID is written to `tests/e2e/storageState.json`
3. `playwright.config.mjs` auto-loads `storageState.json` if it exists
4. Tests navigate to `/my` — session cookie is sent — cockpit loads

## CI-friendly run

```yaml
# GitHub Actions sample
- name: Run chart E2E
  env:
    EMAIL: ${{ secrets.TEST_EMAIL }}
  run: |
    npm ci
    npx playwright install --with-deps chromium
    npm run e2e:chart:ci
```

## Refresh session

Sessions last 30 days. To force a fresh one:

```powershell
Remove-Item tests/e2e/storageState.json -ErrorAction SilentlyContinue
.\scripts\playwright\run-e2e.ps1
```

## Notes

- `storageState.json` is gitignored (contains session secret)
- Test tokens are dummy values — GSC API calls won't return real data,
  but the cockpit UI and charts render with whatever data exists in KV
