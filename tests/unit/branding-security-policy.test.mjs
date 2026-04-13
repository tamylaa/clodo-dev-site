import { describe, expect, it } from 'vitest';

import { enforceBrandingSecurityPolicy } from '../../src/config/branding-security-policy.mjs';

function svgDataUri(svgText) {
    return `data:image/svg+xml;base64,${Buffer.from(svgText).toString('base64')}`;
}

describe('branding security policy', () => {
    it('accepts safe svg logo payloads in save mode', () => {
        const result = enforceBrandingSecurityPolicy(
            {
                logoUrl: svgDataUri("<svg xmlns='http://www.w3.org/2000/svg'><rect width='10' height='10'/></svg>"),
            },
            { mode: 'save' }
        );

        expect(result.errors).toHaveLength(0);
    });

    it('rejects active-content svg payloads in save mode', () => {
        const result = enforceBrandingSecurityPolicy(
            {
                logoUrl: svgDataUri(
                    "<svg xmlns='http://www.w3.org/2000/svg'><script>alert('x')</script><rect width='10' height='10'/></svg>"
                ),
            },
            { mode: 'save' }
        );

        expect(result.errors.some((entry) => entry.field === 'logoUrl')).toBe(true);
    });

    it('downgrades blocking issues to warnings in config validation mode', () => {
        const result = enforceBrandingSecurityPolicy(
            {
                customJs: "eval('unsafe')",
                allowUnsafeCustomJs: true,
            },
            { mode: 'config' }
        );

        expect(result.errors).toHaveLength(0);
        expect(result.warnings.some((entry) => entry.field === 'customJs')).toBe(true);
    });

    it('flags watermark indicators in svg assets', () => {
        const result = enforceBrandingSecurityPolicy(
            {
                logoUrl: svgDataUri(
                    "<svg xmlns='http://www.w3.org/2000/svg'><text>Powered by Shopify</text></svg>"
                ),
            },
            { mode: 'save' }
        );

        expect(result.warnings.some((entry) => entry.field === 'logoUrl')).toBe(true);
    });
});
