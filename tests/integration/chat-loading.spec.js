import { test, expect } from '@playwright/test';

const BASE = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:8000';

test('the chat widget loads only after the visitor does something', async ({ page }) => {
    const requests = [];
    // Answer for Brevo, so the test does not depend on it or open real chats
    await page.route('**/*brevo.com/**', route => {
        requests.push(route.request().url());
        return route.fulfill({ contentType: 'application/javascript', body: '' });
    });

    await page.goto(`${BASE}/index.html`);
    await page.waitForTimeout(2000);
    expect(requests).toEqual([]);

    // The listener is added by a module that may still be loading, so keep trying
    await expect(async () => {
        await page.keyboard.press('Tab');
        expect(requests.length).toBeGreaterThan(0);
    }).toPass({ timeout: 8000 });
    expect(requests.filter(url => url.includes('brevo-conversations.js'))).toHaveLength(1);
});
