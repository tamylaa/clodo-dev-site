Playwright E2E Scaffold — Notes

This repository includes a scaffold for automating full browser-based flows (OAuth consent via headless browser). Because real Google OAuth involves CAPTCHA and 2FA and real user credentials, you must use a dedicated test account and ensure the account isn't protected by 2FA or CAPTCHA, or use a pre-authorized refresh token.

Options:
- Manual: follow `LIVE_TESTING_CHECKLIST.md` and use a human to complete OAuth.
- Semi-automated (recommended): use Playwright to automate login for a test account that has no 2FA and an allowed redirect. Store credentials in CI secrets and run tests in CI or a secure runner.

Minimal Playwright steps (not included as code here):
1. Navigate to `/my`.
2. Click "Connect with Google".
3. Complete Google sign-in UI (email/password) and consent screen.
4. Wait for redirect back to `visibility.clodo.dev` and detect loading interstitial.
5. Wait for cockpit to load.

Security: Keep test account credentials and tokens out of repo. Use CI secrets or local env vars.
