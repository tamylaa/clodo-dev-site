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

Full OAuth automation:
- Use a dedicated Google test account without 2FA.
- Store credentials in CI secrets and use Playwright to drive the OAuth consent screens.
- Prefer re-using `storageState` or refresh tokens so tests are stable.
