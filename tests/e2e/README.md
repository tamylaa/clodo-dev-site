Playwright E2E Scaffold

Purpose: Provide a minimal Playwright scaffold that verifies the cockpit loads when a valid `__session` cookie is present. Full OAuth automation requires a test Google account and careful CI secret management; these notes show both approaches.

Quick run (after installing Playwright):

1. Install Playwright and browsers:

```bash
npm install --no-save @playwright/test
npx playwright install --with-deps
```

2. Inject a test session cookie (use `scripts/inject-test-user.mjs`):

```bash
node scripts/inject-test-user.mjs clodoprod@gmail.com
# copy the printed __session value
```

3. Run the Playwright test (pass session cookie via env):

```bash
COOKIE_SESSION=<session-value> npm run test:e2e
```

Playwright E2E — chart tests

Quick local run (interactive credentials):

PowerShell:

```powershell
$env:TEST_USER = "you@example.com"
$env:TEST_PASSWORD = "secret"
node scripts/playwright/save-storage.mjs
npx playwright test tests/e2e/chart-structure.spec.mjs --storage-state=tests/e2e/storageState.json
```

CI-friendly run (no interactive steps — provide secrets in CI):

```yaml
# GitHub Actions sample
- name: Run chart E2E
	env:
		TEST_USER: ${{ secrets.TEST_USER }}
		TEST_PASSWORD: ${{ secrets.TEST_PASSWORD }}
	run: |
		npm ci
		npm run e2e:chart:ci
```

Notes:
- `save-storage.mjs` is best-effort: it attempts multiple selectors and fallbacks.
- You can override selectors and URLs via env vars: `LOGIN_URL`, `EMAIL_SELECTOR`, `PASSWORD_SELECTOR`, `SUCCESS_SELECTOR`.
