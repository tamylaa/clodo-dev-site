import { test, expect } from '@playwright/test';

const BASE = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:8000';

// The chat added 400 KB to every page view and was removed. This keeps it, and anything like it, out
test('a page loads nothing from other companies except the page view count', async ({ page }) => {
    const other = [];
    page.on('request', request => {
        const { protocol, hostname } = new URL(request.url());
        if (protocol.startsWith('http') && hostname !== new URL(BASE).hostname) other.push(hostname);
    });
    await page.goto(`${BASE}/index.html`);
    await page.keyboard.press('Tab');
    await page.mouse.wheel(0, 500);
    await page.waitForTimeout(2000);
    expect(other.filter(host => host !== 'static.cloudflareinsights.com')).toEqual([]);
});
