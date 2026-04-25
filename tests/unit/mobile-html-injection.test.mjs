import { describe, it, expect } from 'vitest';
import { injectMobileHeadElements } from '../../src/visualization/shared/mobile-html-injection.mjs';

describe('injectMobileHeadElements', () => {
    it('injects missing mobile meta tags and PWA registration script', () => {
        const html = '<!doctype html><html><head><meta charset="utf-8"></head><body><h1>Hi</h1></body></html>';
        const tags = [
            { name: 'viewport', content: 'width=device-width, initial-scale=1' },
            { name: 'x-partner-origin', content: 'https://app.partner.com' },
            { rel: 'manifest', href: '/manifest.webmanifest' },
        ];

        const out = injectMobileHeadElements(html, tags, { pwaEnabled: true });

        expect(out).toContain('name="x-partner-origin" content="https://app.partner.com"');
        expect(out).toContain('rel="manifest" href="/manifest.webmanifest"');
        expect(out).toContain('src="/mobile-pwa-register.js"');
    });

    it('does not duplicate existing tags', () => {
        const html =
            '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="x-partner-origin" content="https://app.partner.com"></head><body></body></html>';
        const tags = [
            { name: 'viewport', content: 'width=device-width, initial-scale=1' },
            { name: 'x-partner-origin', content: 'https://app.partner.com' },
        ];

        const out = injectMobileHeadElements(html, tags, { pwaEnabled: false });
        const viewportCount = (out.match(/name="viewport"/g) || []).length;
        const originCount = (out.match(/name="x-partner-origin"/g) || []).length;

        expect(viewportCount).toBe(1);
        expect(originCount).toBe(1);
        expect(out).not.toContain('/mobile-pwa-register.js');
    });
});
