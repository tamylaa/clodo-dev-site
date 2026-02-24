Playwright OAuth Automation — Best Practices

Purpose
- Automate the Google OAuth connect flow for the `visibility-analytics` app so CI can verify end-to-end onboarding.

Options (ranked by reliability)

1) Recommended — Interactive login -> save `storageState.json` (stable)
   - Open a local Playwright browser, perform Google login + consent manually, then save the authenticated storage state.
   - Use this file in CI (encrypted secret or fetched from secure storage) and pass it as `TEST_GOOGLE_STORAGE`.
   - Pros: Very reliable, no password in CI, avoids CAPTCHA/2FA problems.
   - Cons: Initial manual step.

   Steps (local):
   ```bash
   # start node REPL script to produce storageState
   node -e "(async()=>{const { chromium } = require('@playwright/test'); const browser = await chromium.launch({ headless:false }); const context = await browser.newContext(); const page = await context.newPage(); await page.goto('https://visibility.clodo.dev/my'); console.log('Login manually in the new browser window. When done, press ENTER.'); process.stdin.once('data', async ()=>{ await context.storageState({ path: 'tests/e2e/storageState.json' }); console.log('Saved storageState.json'); await browser.close(); process.exit(0); }); })()"
   ```

   Then in CI or locally:
   ```bash
   TEST_GOOGLE_STORAGE=tests/e2e/storageState.json npm run test:e2e
   ```

2) Alternative — Automated credentials (less reliable)
   - Provide `TEST_GOOGLE_EMAIL` and `TEST_GOOGLE_PASSWORD` as CI secrets.
   - The `tests/e2e/oauth.spec.mjs` will attempt to drive Google sign-in.
   - Risk: Google may present CAPTCHA/2FA and block sign-in; fragile across UI changes.

   CI usage example (not recommended for public repos):
   ```bash
   TEST_GOOGLE_EMAIL=your@test.email TEST_GOOGLE_PASSWORD='p@ssw0rd' npm run test:e2e
   ```

Security
- Never commit credentials or storageState to the repository.
- Use your CI secret manager (GitHub Actions secrets, GitLab CI variables, etc.) to inject them at runtime.
- Limit the test account's access and do not use a personal account.

Notes about Search Console
- If you plan to run tests that actually read GSC data, ensure the test Google account owns or has verified access to the test site (visibility.clodo.dev) in Search Console, or mock the GSC endpoints.

If you want, I can:
- Add a small helper script that launches an interactive Playwright browser and saves `storageState.json` for you, or
- Add a GitHub Actions workflow that runs E2E using secret-injected `storageState.json`.

Which would you like me to implement next?