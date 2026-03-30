import { describe, it, expect } from 'vitest';

import {
    OAUTH_DEFAULT_PROVIDER_LABEL,
    OAUTH_ERROR_FALLBACK_MESSAGE_KEY,
    OAUTH_ERROR_MESSAGE_KEY_BY_CODE,
} from '../../src/config/oauth-error-constants.mjs';
import { getMessage } from '../../src/config/i18n-messages.mjs';

describe('oauth error constants and i18n contract', () => {
    it('provides a non-empty default provider label', () => {
        expect(typeof OAUTH_DEFAULT_PROVIDER_LABEL).toBe('string');
        expect(OAUTH_DEFAULT_PROVIDER_LABEL.length).toBeGreaterThan(0);
    });

    it('maps all known oauth error codes to valid i18n keys', () => {
        const keys = Object.keys(OAUTH_ERROR_MESSAGE_KEY_BY_CODE);
        expect(keys.length).toBeGreaterThan(0);

        for (const code of keys) {
            const i18nKey = OAUTH_ERROR_MESSAGE_KEY_BY_CODE[code];
            expect(typeof i18nKey).toBe('string');
            expect(i18nKey.length).toBeGreaterThan(0);

            const message = getMessage(i18nKey, { provider: 'Search Console' }, 'en');
            expect(typeof message).toBe('string');
            expect(message.length).toBeGreaterThan(0);
        }
    });

    it('renders fallback message key with provider substitution', () => {
        const fallback = getMessage(
            OAUTH_ERROR_FALLBACK_MESSAGE_KEY,
            { provider: 'Search Console' },
            'en'
        );

        expect(fallback).toContain('Search Console');
        expect(fallback).toContain('connection');
    });
});
