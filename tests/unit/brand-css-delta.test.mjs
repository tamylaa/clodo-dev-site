import { describe, it, expect } from 'vitest';
import { extractBrandTokenDeltaCSS } from '../../src/visualization/cockpit/utils/brand-css-delta.mjs';

describe('extractBrandTokenDeltaCSS', () => {
    it('returns empty string for invalid input', () => {
        expect(extractBrandTokenDeltaCSS('')).toBe('');
        expect(extractBrandTokenDeltaCSS(null)).toBe('');
        expect(extractBrandTokenDeltaCSS(undefined)).toBe('');
    });

    it('keeps only CSS custom property declarations', () => {
        const css = `
      :root { --brand-primary: #112233; --brand-accent: #ffcc00; }
      .header { color: var(--brand-primary); padding: 8px; }
      .btn { border-radius: 8px; --brand-accent: #ffdd00; }
    `;

        const delta = extractBrandTokenDeltaCSS(css);
        expect(delta.startsWith(':root{')).toBe(true);
        expect(delta).toContain('--brand-primary:#112233;');
        expect(delta).toContain('--brand-accent:#ffdd00;');
        expect(delta).not.toContain('padding');
        expect(delta).not.toContain('border-radius');
    });
});
